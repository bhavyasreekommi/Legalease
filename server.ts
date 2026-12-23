import express from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createServer as createViteServer } from 'vite';
import { z } from 'zod';
import {
  DEFAULT_GEMINI_EMBEDDING_MODEL,
  ensureDataDirs,
  getConfig,
  hasActiveAiKey,
  hasGeminiKey,
  hasOpenAiKey,
  MAX_UPLOAD_BYTES,
  UPLOADS_DIR,
} from './server/config';
import {
  resolveSafePath,
  resolveSessionId,
  sanitizeFilename,
  toSafeErrorMessage,
  validateUploadedFile,
} from './server/security';
import { extractDocumentContent } from './server/document/extractor';
import { buildChunksFromClauses, segmentClauses } from './server/document/chunking';
import {
  embedTexts,
  LOCAL_EMBEDDING_MODEL,
  rankChunksHybrid,
} from './server/rag/vectorStore';
import { PROMPT_VERSIONS } from './server/ai/prompts';
import { runFullDocumentAnalysis, runGroundedQa } from './server/ai/analyzer';
import {
  clearChatHistory,
  deleteDocumentCascade,
  findDuplicateByHash,
  getAllDeadlinesForSession,
  getAllObligationsForSession,
  getAllRisksForSession,
  getAnalysis,
  getChatHistory,
  getChunks,
  getClauses,
  getDashboardMetrics,
  getDb,
  getDocumentById,
  getPages,
  getStorageStats,
  getVectors,
  listDocuments,
  logActivity,
  recordReportExport,
  saveAnalysis,
  saveChatMessage,
  savePagesClausesChunksVectors,
  upsertDocument,
} from './server/db/database';
import { ensureSampleDocument } from './server/db/seed';
import {
  buildReportFilename,
  generateDocxReport,
  generatePdfReport,
  generateTxtReport,
} from './server/reports/generator';
import {
  PIPELINE_STAGES_TEMPLATE,
  REPORT_SECTIONS,
  type DocumentRecord,
  type PipelineStage,
  type ReportSectionId,
} from './shared/types';

ensureDataDirs();
getDb();

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '2mb' }));

// Attach safe session isolation key
app.use((req, _res, next) => {
  (req as express.Request & { sessionId: string }).sessionId = resolveSessionId(
    req.headers['x-session-id']
  );
  next();
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES + 1024, files: 1 },
});

function getSession(req: express.Request): string {
  return (req as express.Request & { sessionId?: string }).sessionId || 'default-workspace';
}

function makeInitialStages(): PipelineStage[] {
  return PIPELINE_STAGES_TEMPLATE.map((s) => ({
    key: s.key,
    label: s.label,
    status: 'pending',
  }));
}

function setStage(
  stages: PipelineStage[],
  key: PipelineStage['key'],
  status: PipelineStage['status'],
  detail?: string
) {
  const target = stages.find((s) => s.key === key);
  if (target) {
    target.status = status;
    if (detail !== undefined) target.detail = detail;
  }
}

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'LegalEase AI' });
});

const SAMPLE_FILES: Record<string, { mime: string; label: string }> = {
  'Mutual_NDA_Agreement.pdf': { mime: 'application/pdf', label: 'Mutual NDA Agreement' },
  'Freelance_Services_Contract.docx': {
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    label: 'Freelance Services Contract',
  },
  'Software_Employment_Offer_Letter.txt': {
    mime: 'text/plain; charset=utf-8',
    label: 'Software Employment Offer Letter',
  },
};

function getSampleFilePath(filename: string): string | null {
  if (!Object.prototype.hasOwnProperty.call(SAMPLE_FILES, filename)) return null;
  const sampleDir = path.resolve(process.cwd(), 'public', 'sample-documents');
  const candidate = resolveSafePath(sampleDir, filename);
  return fs.existsSync(candidate) ? candidate : null;
}

app.get('/api/sample-documents/:filename', (req, res) => {
  const filename = req.params.filename;
  const meta = SAMPLE_FILES[filename];
  const filePath = meta ? getSampleFilePath(filename) : null;
  if (!meta || !filePath) {
    res.status(404).json({ error: 'Sample document not found.' });
    return;
  }
  const buffer = fs.readFileSync(filePath);
  res.setHeader('Content-Type', meta.mime);
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Length', String(buffer.length));
  res.send(buffer);
});

async function ingestUploadedBuffer(params: {
  sessionId: string;
  originalName: string;
  buffer: Buffer;
  forceReplace: boolean;
  autoAnalyze: boolean;
}): Promise<{
  status: number;
  body: Record<string, unknown>;
}> {
  const { sessionId, originalName, buffer, forceReplace, autoAnalyze } = params;
  const stages = makeInitialStages();
  const startMs = Date.now();

  setStage(
    stages,
    'upload_received',
    'completed',
    `Received ${originalName} (${(buffer.length / 1024).toFixed(1)} KB).`
  );

  // Stage 2: Validation
  const validation = validateUploadedFile(originalName, buffer);
  if (!validation.valid || !validation.format || !validation.sha256) {
    setStage(stages, 'file_validation', 'failed', validation.error || 'Validation failed.');
    return { status: 400, body: { error: validation.error || 'Invalid file.', stages } };
  }

  // Check duplicates unless replace=true requested
  const existingDup = findDuplicateByHash(sessionId, validation.sha256);
  if (existingDup && !forceReplace) {
    setStage(stages, 'file_validation', 'completed', 'Duplicate document detected.');
    return {
      status: 409,
      body: {
        error: `This file matches an existing document: "${existingDup.displayName}".`,
        duplicateId: existingDup.id,
        stages,
      },
    };
  }

  setStage(
    stages,
    'file_validation',
    'completed',
    `Verified ${validation.format.toUpperCase()} signature and size limit.`
  );

  const docId = existingDup && forceReplace ? existingDup.id : `doc-${crypto.randomUUID().slice(0, 12)}`;
  const safeName = sanitizeFilename(originalName);
  const storedName = `${docId}_${safeName}`;
  const storedPath = resolveSafePath(UPLOADS_DIR, storedName);
  const displayName = path.basename(safeName, path.extname(safeName)).replace(/[_-]+/g, ' ').trim() || safeName;
  const now = new Date().toISOString();

  const docRecord: DocumentRecord = {
    id: docId,
    sessionId,
    filename: safeName,
    displayName,
    format: validation.format,
    sizeBytes: buffer.length,
    sha256: validation.sha256,
    pageCount: null,
    clauseCount: 0,
    chunkCount: 0,
    ocrPagesCount: 0,
    ocrUsed: false,
    embeddingModel: '',
    status: 'processing',
    errorMessage: null,
    documentType: null,
    isSample: false,
    processingMs: 0,
    stages,
    createdAt: existingDup?.createdAt || now,
    updatedAt: now,
  };

  try {
    fs.writeFileSync(storedPath, buffer);
    upsertDocument(docRecord, storedPath);

    const extraction = await extractDocumentContent(docId, validation.format, buffer);
    docRecord.pageCount = extraction.pageCount;
    docRecord.ocrUsed = extraction.ocrUsed;
    docRecord.ocrPagesCount = extraction.ocrPagesCount;

    setStage(
      stages,
      'text_extraction',
      'completed',
      validation.format === 'pdf'
        ? `Extracted ${extraction.pageCount} PDF page(s).`
        : `Extracted structured ${validation.format.toUpperCase()} content (no fixed pages).`
    );

    if (extraction.ocrUsed) {
      setStage(
        stages,
        'ocr_if_needed',
        'completed',
        `OCR extracted text from ${extraction.ocrPagesCount} scanned page(s).`
      );
    } else if (extraction.ocrWarning) {
      setStage(stages, 'ocr_if_needed', 'failed', extraction.ocrWarning);
    } else {
      setStage(
        stages,
        'ocr_if_needed',
        'skipped',
        validation.format === 'pdf'
          ? 'Digital text detected on all pages; OCR not required.'
          : 'Not applicable for DOCX/TXT formats.'
      );
    }

    const totalChars = extraction.pages.reduce((sum, p) => sum + p.charCount, 0);
    setStage(
      stages,
      'preprocessing',
      'completed',
      `Normalized whitespace and paragraph boundaries (${totalChars.toLocaleString()} chars).`
    );

    const clauses = segmentClauses(docId, validation.format, extraction.pages);
    const chunks = buildChunksFromClauses(docId, validation.format, clauses);
    docRecord.clauseCount = clauses.length;
    docRecord.chunkCount = chunks.length;
    setStage(
      stages,
      'clause_segmentation',
      'completed',
      `Segmented ${clauses.length} clause(s) into ${chunks.length} retrieval chunk(s).`
    );

    const textsToEmbed = chunks.map((c) => `${c.sectionHeading} ${c.clauseNumber} ${c.text}`);
    const { vectors: embValues, model: embModel } = await embedTexts(textsToEmbed);
    docRecord.embeddingModel = embModel;
    setStage(
      stages,
      'embedding_generation',
      'completed',
      `Generated ${embValues.length} vectors using ${embModel}.`
    );

    const storedVectors = chunks.map((c, idx) => ({
      chunkId: c.id,
      documentId: docId,
      model: embModel,
      values: embValues[idx],
    }));
    savePagesClausesChunksVectors(docId, extraction.pages, clauses, chunks, storedVectors);
    setStage(
      stages,
      'vector_indexing',
      'completed',
      `Persisted ${storedVectors.length} vectors isolated to document ${docId}.`
    );

    let analysisError: string | null = null;
    if (autoAnalyze && hasActiveAiKey()) {
      try {
        const analysis = await runFullDocumentAnalysis({
          documentId: docId,
          documentName: displayName,
          format: validation.format,
          clauses,
          chunks,
        });
        saveAnalysis(analysis);
        docRecord.documentType = analysis.summary.documentType;
        setStage(stages, 'analysis_ready', 'completed', `AI analysis completed via ${analysis.modelUsed}.`);
      } catch (aiErr) {
        analysisError = toSafeErrorMessage(aiErr);
        setStage(
          stages,
          'analysis_ready',
          'completed',
          `Document indexed and searchable. Live AI summary pending: ${analysisError}`
        );
      }
    } else {
      setStage(
        stages,
        'analysis_ready',
        'completed',
        hasActiveAiKey()
          ? 'Document indexed and ready for on-demand AI analysis.'
          : 'Document indexed and searchable. Configure GEMINI_API_KEY to run AI legal analysis.'
      );
    }

    docRecord.status = 'ready';
    docRecord.processingMs = Date.now() - startMs;
    docRecord.updatedAt = new Date().toISOString();
    upsertDocument(docRecord, storedPath);

    logActivity(
      sessionId,
      docId,
      'Document processed',
      `Uploaded "${displayName}" (${validation.format.toUpperCase()}, ${clauses.length} clauses, ${chunks.length} chunks).`
    );

    return { status: 201, body: { document: docRecord, stages, analysisError } };
  } catch (err) {
    const msg = toSafeErrorMessage(err);
    if (fs.existsSync(storedPath)) {
      try {
        fs.unlinkSync(storedPath);
      } catch {
        // ignore cleanup failure
      }
    }
    setStage(stages, 'text_extraction', 'failed', msg);
    docRecord.status = 'failed';
    docRecord.errorMessage = msg;
    docRecord.processingMs = Date.now() - startMs;
    docRecord.updatedAt = new Date().toISOString();
    upsertDocument(docRecord, null);
    logActivity(sessionId, docId, 'Processing failed', `"${displayName}": ${msg}`);
    return { status: 422, body: { error: msg, document: docRecord, stages } };
  }
}

app.post('/api/sample-documents/:filename/load', async (req, res) => {
  const sessionId = getSession(req);
  const filename = req.params.filename;
  const meta = SAMPLE_FILES[filename];
  const filePath = meta ? getSampleFilePath(filename) : null;
  if (!meta || !filePath) {
    res.status(404).json({ error: 'Sample document not found.' });
    return;
  }
  const buffer = fs.readFileSync(filePath);
  const result = await ingestUploadedBuffer({
    sessionId,
    originalName: filename,
    buffer,
    forceReplace: req.body?.replace === true,
    autoAnalyze: req.body?.autoAnalyze !== false,
  });
  res.status(result.status).json(result.body);
});

app.get('/api/dashboard', (req, res) => {
  const sessionId = getSession(req);
  ensureSampleDocument(sessionId);
  res.json(getDashboardMetrics(sessionId));
});

app.get('/api/documents', (req, res) => {
  const sessionId = getSession(req);
  ensureSampleDocument(sessionId);
  res.json({ documents: listDocuments(sessionId) });
});

app.get('/api/documents/:id', (req, res) => {
  const sessionId = getSession(req);
  const doc = getDocumentById(sessionId, req.params.id);
  if (!doc) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }
  const pages = getPages(doc.id);
  const clauses = getClauses(doc.id);
  const analysis = getAnalysis(doc.id);
  res.json({ document: doc, pages, clauses, analysis });
});

app.post('/api/documents/upload', (req, res) => {
  upload.single('file')(req, res, async (multerErr) => {
    const sessionId = getSession(req);
    const stages = makeInitialStages();

    if (multerErr) {
      const msg =
        multerErr instanceof multer.MulterError && multerErr.code === 'LIMIT_FILE_SIZE'
          ? `File exceeds the ${(MAX_UPLOAD_BYTES / (1024 * 1024)).toFixed(0)} MB upload limit.`
          : toSafeErrorMessage(multerErr);
      setStage(stages, 'upload_received', 'failed', msg);
      res.status(400).json({ error: msg, stages });
      return;
    }

    const file = req.file;
    if (!file) {
      setStage(stages, 'upload_received', 'failed', 'No file received.');
      res.status(400).json({ error: 'Please select a PDF, DOCX, or TXT file to upload.', stages });
      return;
    }

    const result = await ingestUploadedBuffer({
      sessionId,
      originalName: file.originalname,
      buffer: file.buffer,
      forceReplace: req.body?.replace === 'true',
      autoAnalyze: req.body?.autoAnalyze !== 'false',
    });
    res.status(result.status).json(result.body);
  });
});

app.post('/api/documents/:id/analyze', async (req, res) => {
  const sessionId = getSession(req);
  const doc = getDocumentById(sessionId, req.params.id);
  if (!doc) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }

  const clauses = getClauses(doc.id);
  const chunks = getChunks(doc.id);
  if (clauses.length === 0) {
    res.status(400).json({ error: 'Document has no extracted clauses to analyze.' });
    return;
  }

  try {
    const analysis = await runFullDocumentAnalysis({
      documentId: doc.id,
      documentName: doc.displayName,
      format: doc.format,
      clauses,
      chunks,
    });
    saveAnalysis(analysis);
    logActivity(
      sessionId,
      doc.id,
      'AI analysis completed',
      `Generated summary, ${analysis.risks.length} risk item(s), and ${analysis.obligations.length} obligation(s) using ${analysis.modelUsed}.`
    );
    res.json({ analysis });
  } catch (err) {
    res.status(502).json({ error: toSafeErrorMessage(err) });
  }
});

app.post('/api/documents/:id/reindex', async (req, res) => {
  const sessionId = getSession(req);
  const doc = getDocumentById(sessionId, req.params.id);
  if (!doc) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }
  try {
    const pages = getPages(doc.id);
    const clauses = segmentClauses(doc.id, doc.format, pages);
    const chunks = buildChunksFromClauses(doc.id, doc.format, clauses);
    const { vectors: embValues, model: embModel } = await embedTexts(
      chunks.map((c) => `${c.sectionHeading} ${c.clauseNumber} ${c.text}`)
    );
    const storedVectors = chunks.map((c, idx) => ({
      chunkId: c.id,
      documentId: doc.id,
      model: embModel,
      values: embValues[idx],
    }));
    savePagesClausesChunksVectors(doc.id, pages, clauses, chunks, storedVectors);
    doc.clauseCount = clauses.length;
    doc.chunkCount = chunks.length;
    doc.embeddingModel = embModel;
    doc.updatedAt = new Date().toISOString();
    upsertDocument(doc, null);
    logActivity(sessionId, doc.id, 'Document re-indexed', `Rebuilt ${chunks.length} vector chunks with ${embModel}.`);
    res.json({ document: doc });
  } catch (err) {
    res.status(500).json({ error: toSafeErrorMessage(err) });
  }
});

app.delete('/api/documents/:id', (req, res) => {
  const sessionId = getSession(req);
  const deleted = deleteDocumentCascade(sessionId, req.params.id);
  if (!deleted) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }
  res.json({ deleted: true });
});

app.get('/api/risks', (req, res) => {
  const sessionId = getSession(req);
  ensureSampleDocument(sessionId);
  res.json({ risks: getAllRisksForSession(sessionId) });
});

app.get('/api/obligations', (req, res) => {
  const sessionId = getSession(req);
  ensureSampleDocument(sessionId);
  res.json({ obligations: getAllObligationsForSession(sessionId) });
});

app.get('/api/deadlines', (req, res) => {
  const sessionId = getSession(req);
  ensureSampleDocument(sessionId);
  res.json({ deadlines: getAllDeadlinesForSession(sessionId) });
});

app.get('/api/chat/:documentId', (req, res) => {
  const sessionId = getSession(req);
  const doc = getDocumentById(sessionId, req.params.documentId);
  if (!doc) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }
  res.json({ messages: getChatHistory(doc.id) });
});

const ChatRequestSchema = z.object({
  question: z.string().trim().min(1, 'Please enter a question.').max(1500),
  topK: z.number().int().min(1).max(12).optional(),
});

app.post('/api/chat/:documentId', async (req, res) => {
  const sessionId = getSession(req);
  const doc = getDocumentById(sessionId, req.params.documentId);
  if (!doc) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }

  const parsedBody = ChatRequestSchema.safeParse(req.body);
  if (!parsedBody.success) {
    res.status(400).json({ error: parsedBody.error.issues[0]?.message || 'Invalid question.' });
    return;
  }

  const { question, topK = 5 } = parsedBody.data;
  const userMsg = {
    id: `msg-${crypto.randomUUID().slice(0, 10)}`,
    documentId: doc.id,
    role: 'user' as const,
    content: question,
    citations: [],
    createdAt: new Date().toISOString(),
  };
  saveChatMessage(userMsg);

  try {
    const allChunks = getChunks(doc.id);
    const allVectors = getVectors(doc.id);
    const useRemoteEmbedding = doc.embeddingModel === DEFAULT_GEMINI_EMBEDDING_MODEL;
    const { vectors: qVecs, model: qModel } = await embedTexts([question], {
      allowRemote: useRemoteEmbedding,
    });
    const retrieved = rankChunksHybrid(question, qVecs[0], qModel, allChunks, allVectors, topK);

    const history = getChatHistory(doc.id);
    const qaResult = await runGroundedQa({
      question,
      documentName: doc.displayName,
      format: doc.format,
      retrieved,
      allChunks,
      history,
    });

    const assistantMsg = {
      id: `msg-${crypto.randomUUID().slice(0, 10)}`,
      documentId: doc.id,
      role: 'assistant' as const,
      content: qaResult.answer,
      citations: qaResult.citations,
      insufficientEvidence: qaResult.insufficientEvidence,
      conflictingClausesNote: qaResult.conflictingClausesNote,
      modelUsed: qaResult.modelUsed,
      error: null,
      createdAt: new Date().toISOString(),
    };
    saveChatMessage(assistantMsg);

    res.json({ userMessage: userMsg, assistantMessage: assistantMsg, retrievedCount: retrieved.length });
  } catch (err) {
    const errMsg = toSafeErrorMessage(err);
    const assistantMsg = {
      id: `msg-${crypto.randomUUID().slice(0, 10)}`,
      documentId: doc.id,
      role: 'assistant' as const,
      content: `Unable to generate a grounded AI answer right now: ${errMsg}`,
      citations: [],
      insufficientEvidence: false,
      error: errMsg,
      createdAt: new Date().toISOString(),
    };
    saveChatMessage(assistantMsg);
    res.status(502).json({ error: errMsg, userMessage: userMsg, assistantMessage: assistantMsg });
  }
});

app.delete('/api/chat/:documentId', (req, res) => {
  const sessionId = getSession(req);
  const doc = getDocumentById(sessionId, req.params.documentId);
  if (!doc) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }
  clearChatHistory(doc.id);
  res.json({ cleared: true });
});

const ReportRequestSchema = z.object({
  format: z.enum(['pdf', 'docx', 'txt']),
  sections: z.array(z.string()).min(1, 'Select at least one section to export.'),
});

app.post('/api/reports/:documentId', async (req, res) => {
  const sessionId = getSession(req);
  const doc = getDocumentById(sessionId, req.params.documentId);
  if (!doc) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }
  const analysis = getAnalysis(doc.id);
  if (!analysis) {
    res.status(400).json({
      error: 'Run AI analysis on this document before generating a full report.',
    });
    return;
  }

  const parsed = ReportRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid report options.' });
    return;
  }

  const validSectionIds = new Set(REPORT_SECTIONS.map((s) => s.id));
  const selectedSections = parsed.data.sections.filter((s): s is ReportSectionId =>
    validSectionIds.has(s as ReportSectionId)
  );
  if (selectedSections.length === 0) {
    res.status(400).json({ error: 'Please select at least one valid report section.' });
    return;
  }

  const clauses = getClauses(doc.id);
  const filename = buildReportFilename(doc, parsed.data.format);
  const payload = { document: doc, clauses, analysis, selectedSections };

  try {
    recordReportExport(doc.id, parsed.data.format, selectedSections, filename);
    logActivity(
      sessionId,
      doc.id,
      'Report exported',
      `Downloaded ${parsed.data.format.toUpperCase()} report for "${doc.displayName}" (${selectedSections.length} sections).`
    );

    if (parsed.data.format === 'txt') {
      const txt = generateTxtReport(payload);
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(txt);
      return;
    }

    if (parsed.data.format === 'pdf') {
      const pdfBuf = await generatePdfReport(payload);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(pdfBuf);
      return;
    }

    const docxBuf = await generateDocxReport(payload);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(docxBuf);
  } catch (err) {
    res.status(500).json({ error: `Report generation failed: ${toSafeErrorMessage(err)}` });
  }
});

app.get('/api/settings', (req, res) => {
  const sessionId = getSession(req);
  const cfg = getConfig();
  const storage = getStorageStats(sessionId);

  res.json({
    provider: cfg.aiProvider,
    geminiConfigured: hasGeminiKey(cfg),
    geminiModel: cfg.geminiModel,
    embeddingModel: hasGeminiKey(cfg) ? DEFAULT_GEMINI_EMBEDDING_MODEL : LOCAL_EMBEDDING_MODEL,
    vertexProjectConfigured: Boolean(cfg.googleCloudProject),
    vertexLocation: cfg.googleCloudLocation,
    openaiConfigured: hasOpenAiKey(cfg),
    openaiModel: cfg.openaiModel,
    ocrEngine: hasGeminiKey(cfg) ? `Gemini Multimodal OCR (${cfg.geminiModel})` : 'Requires GEMINI_API_KEY',
    storageBackend: 'SQLite (node:sqlite)',
    vectorBackend: 'Persistent SQLite Cosine + BM25 Hybrid Store',
    maxUploadMb: Math.round(MAX_UPLOAD_BYTES / (1024 * 1024)),
    ...storage,
    promptVersions: PROMPT_VERSIONS,
    disclosureText:
      'When live AI analysis, OCR, or grounded Q&A runs, relevant document excerpts are sent to the configured external AI provider (Google Gemini or OpenAI). LegalEase AI stores extracted text, chunks, vectors, and metadata locally inside the server SQLite database. Deleting a document removes its database rows, vectors, analysis, chat history, and uploaded file. Outputs are informational only and are not a substitute for qualified legal counsel.',
  });
});

async function startServer() {
  const cfg = getConfig();
  const isProd = process.env.NODE_ENV === 'production';

  if (isProd) {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API route not found.' });
        return;
      }
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(cfg.port, '0.0.0.0', () => {
    console.log(`LegalEase AI server running on http://localhost:${cfg.port}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
