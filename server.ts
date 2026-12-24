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
  sanitizeFilename,
  toSafeErrorMessage,
  validateUploadedFile,
} from './server/security';
import {
  checkAuthRateLimit,
  destroyRequestSession,
  hashPassword,
  issueSessionForUser,
  normalizeEmail,
  normalizePhone,
  requireAuth,
  resolveAuthenticatedUser,
  verifyPassword,
} from './server/auth';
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
  createUserRecord,
  deleteDocumentCascade,
  findDuplicateByHash,
  findUserByEmail,
  findUserById,
  findUserByPhone,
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
  revokeOtherAuthSessions,
  saveAnalysis,
  saveChatMessage,
  savePagesClausesChunksVectors,
  updateUserLastLogin,
  updateUserPassword,
  updateUserProfile,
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
app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES + 1024, files: 1 },
});

function getSession(req: express.Request): string {
  const userId = (req as express.Request & { sessionId?: string }).sessionId;
  if (!userId) {
    throw new Error('Authenticated workspace session missing.');
  }
  return userId;
}

function getAuthTokenHash(req: express.Request): string {
  return (req as express.Request & { authTokenHash?: string }).authTokenHash || '';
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

// ============================================================
// Public Authentication Routes (Email or Phone Number)
// ============================================================

const SignupSchema = z.object({
  fullName: z.string().trim().min(2, 'Please enter your full name.').max(100),
  email: z.string().optional().nullable(),
  phone: z.string().optional().nullable(),
  organization: z.string().trim().max(120).optional().nullable(),
  password: z.string().min(8, 'Password must be at least 8 characters long.').max(128),
});

const LoginSchema = z.object({
  identifier: z.string().trim().min(3, 'Enter your email address or phone number.').max(254),
  password: z.string().min(1, 'Enter your password.').max(128),
});

const ProfileSchema = z.object({
  fullName: z.string().trim().min(2, 'Please enter your full name.').max(100),
  organization: z.string().trim().max(120).optional().nullable(),
  email: z.string().optional().nullable(),
  phone: z.string().optional().nullable(),
});

const ChangePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Enter your current password.').max(128),
  newPassword: z.string().min(8, 'New password must be at least 8 characters long.').max(128),
});

app.get('/api/auth/me', (req, res) => {
  const resolved = resolveAuthenticatedUser(req);
  if (!resolved) {
    res.json({ authenticated: false, user: null });
    return;
  }
  res.json({ authenticated: true, user: resolved.user });
});

app.post('/api/auth/signup', (req, res) => {
  if (!checkAuthRateLimit(req, 'signup')) {
    res.status(429).json({ error: 'Too many signup attempts. Please wait a few minutes and try again.' });
    return;
  }
  const parsed = SignupSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid signup details.' });
    return;
  }

  const rawEmail = (parsed.data.email || '').trim();
  const rawPhone = (parsed.data.phone || '').trim();
  const email = rawEmail ? normalizeEmail(rawEmail) : null;
  const phone = rawPhone ? normalizePhone(rawPhone) : null;

  if (rawEmail && !email) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }
  if (rawPhone && !phone) {
    res.status(400).json({ error: 'Please enter a valid phone number (7–15 digits, optional + country code).' });
    return;
  }
  if (!email && !phone) {
    res.status(400).json({ error: 'Provide either an email address or a phone number to create an account.' });
    return;
  }

  if (email && findUserByEmail(email)) {
    res.status(409).json({ error: 'An account with this email address already exists. Please sign in.' });
    return;
  }
  if (phone && findUserByPhone(phone)) {
    res.status(409).json({ error: 'An account with this phone number already exists. Please sign in.' });
    return;
  }

  try {
    const userId = `usr-${crypto.randomUUID().slice(0, 12)}`;
    const passwordHash = hashPassword(parsed.data.password);
    const user = createUserRecord({
      id: userId,
      fullName: parsed.data.fullName,
      email,
      phone,
      organization: parsed.data.organization?.trim() || null,
      passwordHash,
      role: 'member',
    });

    // Seed starter sample document inside the new user's isolated workspace
    ensureSampleDocument(user.id);
    logActivity(user.id, null, 'Account created', `Registered workspace for ${user.fullName}.`);

    const token = issueSessionForUser(req, res, user.id);
    res.status(201).json({ token, user });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('UNIQUE')) {
      res.status(409).json({ error: 'That email address or phone number is already registered.' });
      return;
    }
    res.status(500).json({ error: 'Unable to create your account right now. Please try again.' });
  }
});

app.post('/api/auth/login', (req, res) => {
  if (!checkAuthRateLimit(req, 'login')) {
    res.status(429).json({ error: 'Too many sign-in attempts. Please wait a few minutes and try again.' });
    return;
  }
  const parsed = LoginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Enter your credentials.' });
    return;
  }

  const rawId = parsed.data.identifier.trim();
  const isEmail = rawId.includes('@');
  const userRow = isEmail
    ? (() => {
        const email = normalizeEmail(rawId);
        return email ? findUserByEmail(email) : null;
      })()
    : (() => {
        const phone = normalizePhone(rawId);
        if (phone) {
          const direct = findUserByPhone(phone);
          if (direct) return direct;
          // Match with or without leading '+'
          const alt = phone.startsWith('+') ? phone.slice(1) : `+${phone}`;
          return findUserByPhone(alt);
        }
        return null;
      })();

  if (!userRow || !verifyPassword(parsed.data.password, userRow.passwordHash)) {
    res.status(401).json({ error: 'Invalid email/phone or password.' });
    return;
  }

  updateUserLastLogin(userRow.id);
  ensureSampleDocument(userRow.id);
  const token = issueSessionForUser(req, res, userRow.id);
  const fresh = findUserById(userRow.id);
  res.json({
    token,
    user: {
      id: userRow.id,
      fullName: userRow.fullName,
      email: userRow.email,
      phone: userRow.phone,
      organization: userRow.organization,
      role: userRow.role,
      createdAt: userRow.createdAt,
      lastLoginAt: fresh?.lastLoginAt || new Date().toISOString(),
    },
  });
});

app.post('/api/auth/logout', (req, res) => {
  destroyRequestSession(req, res);
  res.json({ ok: true });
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

// Enforce authenticated sessions on all workspace & account routes below
app.use('/api', requireAuth);

app.post('/api/auth/profile', (req, res) => {
  const userId = getSession(req);
  const parsed = ProfileSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid profile details.' });
    return;
  }
  const rawEmail = (parsed.data.email || '').trim();
  const rawPhone = (parsed.data.phone || '').trim();
  const email = rawEmail ? normalizeEmail(rawEmail) : null;
  const phone = rawPhone ? normalizePhone(rawPhone) : null;

  if (rawEmail && !email) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }
  if (rawPhone && !phone) {
    res.status(400).json({ error: 'Please enter a valid phone number.' });
    return;
  }
  if (!email && !phone) {
    res.status(400).json({ error: 'Keep at least an email address or phone number on your account.' });
    return;
  }
  const existingEmail = email ? findUserByEmail(email) : null;
  if (existingEmail && existingEmail.id !== userId) {
    res.status(409).json({ error: 'Another account already uses this email address.' });
    return;
  }
  const existingPhone = phone ? findUserByPhone(phone) : null;
  if (existingPhone && existingPhone.id !== userId) {
    res.status(409).json({ error: 'Another account already uses this phone number.' });
    return;
  }
  const updated = updateUserProfile(userId, {
    fullName: parsed.data.fullName,
    organization: parsed.data.organization?.trim() || null,
    email,
    phone,
  });
  res.json({ user: updated });
});

app.post('/api/auth/change-password', (req, res) => {
  const userId = getSession(req);
  const parsed = ChangePasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid password details.' });
    return;
  }
  const userRow = findUserById(userId);
  if (!userRow || !verifyPassword(parsed.data.currentPassword, userRow.passwordHash)) {
    res.status(400).json({ error: 'Current password is incorrect.' });
    return;
  }
  updateUserPassword(userId, hashPassword(parsed.data.newPassword));
  const keepHash = getAuthTokenHash(req);
  if (keepHash) {
    revokeOtherAuthSessions(userId, keepHash);
  }
  logActivity(userId, null, 'Password updated', 'Changed account password and revoked other sessions.');
  res.json({ ok: true });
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
