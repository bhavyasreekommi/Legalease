import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import { DB_PATH, ensureDataDirs } from '../config';
import type {
  ActivityEntry,
  AuthUser,
  ChatMessage,
  DashboardMetrics,
  DeadlineItem,
  DocumentAnalysis,
  DocumentChunk,
  DocumentPage,
  DocumentRecord,
  LegalClause,
  ObligationItem,
  PipelineStage,
  RiskItem,
} from '../../shared/types';
import type { StoredVector } from '../rag/vectorStore';

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  ensureDataDirs();
  dbInstance = new DatabaseSync(DB_PATH);
  dbInstance.exec('PRAGMA journal_mode = WAL;');
  dbInstance.exec('PRAGMA foreign_keys = ON;');
  initSchema(dbInstance);
  return dbInstance;
}

function initSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS documents (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      filename TEXT NOT NULL,
      display_name TEXT NOT NULL,
      format TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      sha256 TEXT NOT NULL,
      page_count INTEGER,
      clause_count INTEGER NOT NULL DEFAULT 0,
      chunk_count INTEGER NOT NULL DEFAULT 0,
      ocr_pages_count INTEGER NOT NULL DEFAULT 0,
      ocr_used INTEGER NOT NULL DEFAULT 0,
      embedding_model TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'processing',
      error_message TEXT,
      document_type TEXT,
      is_sample INTEGER NOT NULL DEFAULT 0,
      processing_ms INTEGER NOT NULL DEFAULT 0,
      stages_json TEXT NOT NULL DEFAULT '[]',
      stored_file_path TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_docs_session ON documents(session_id);
    CREATE INDEX IF NOT EXISTS idx_docs_sha ON documents(session_id, sha256);

    CREATE TABLE IF NOT EXISTS pages (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL,
      page_number INTEGER NOT NULL,
      text TEXT NOT NULL,
      ocr_used INTEGER NOT NULL DEFAULT 0,
      char_count INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS clauses (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL,
      clause_index INTEGER NOT NULL,
      clause_number TEXT NOT NULL,
      section_heading TEXT NOT NULL,
      page_number INTEGER,
      original_text TEXT NOT NULL,
      source_label TEXT NOT NULL,
      FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS chunks (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL,
      clause_id TEXT NOT NULL,
      chunk_index INTEGER NOT NULL,
      clause_number TEXT NOT NULL,
      section_heading TEXT NOT NULL,
      page_number INTEGER,
      source_label TEXT NOT NULL,
      text TEXT NOT NULL,
      FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS vectors (
      chunk_id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL,
      model TEXT NOT NULL,
      values_json TEXT NOT NULL,
      FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS analyses (
      document_id TEXT PRIMARY KEY,
      analysis_json TEXT NOT NULL,
      generated_at TEXT NOT NULL,
      provider_used TEXT NOT NULL,
      model_used TEXT NOT NULL,
      FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS obligations (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL,
      party TEXT NOT NULL,
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      deadline_ref TEXT,
      clause_ref TEXT NOT NULL,
      source_label TEXT NOT NULL,
      verified INTEGER NOT NULL DEFAULT 1,
      FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS deadlines (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL,
      event TEXT NOT NULL,
      date_or_duration TEXT NOT NULL,
      iso_date TEXT,
      deadline_type TEXT NOT NULL,
      responsible_party TEXT NOT NULL,
      clause_ref TEXT NOT NULL,
      source_label TEXT NOT NULL,
      verified INTEGER NOT NULL DEFAULT 1,
      FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS risks (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      severity TEXT NOT NULL,
      original_clause TEXT NOT NULL,
      plain_explanation TEXT NOT NULL,
      why_it_matters TEXT NOT NULL,
      practical_implications TEXT NOT NULL,
      clause_ref TEXT NOT NULL,
      page_number INTEGER,
      source_label TEXT NOT NULL,
      verified INTEGER NOT NULL DEFAULT 1,
      FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      citations_json TEXT NOT NULL DEFAULT '[]',
      insufficient_evidence INTEGER NOT NULL DEFAULT 0,
      conflicting_clauses_note TEXT,
      model_used TEXT,
      error TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS activity_log (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      document_id TEXT,
      action TEXT NOT NULL,
      detail TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS reports_history (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL,
      format TEXT NOT NULL,
      sections_json TEXT NOT NULL,
      filename TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      full_name TEXT NOT NULL,
      email TEXT UNIQUE,
      phone TEXT UNIQUE,
      organization TEXT,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'member',
      created_at TEXT NOT NULL,
      last_login_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
    CREATE INDEX IF NOT EXISTS idx_users_phone ON users(phone);

    CREATE TABLE IF NOT EXISTS auth_sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      user_agent TEXT,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_auth_sessions_user ON auth_sessions(user_id);
  `);
}

function mapDocRow(row: Record<string, unknown>): DocumentRecord {
  return {
    id: String(row.id),
    sessionId: String(row.session_id),
    filename: String(row.filename),
    displayName: String(row.display_name),
    format: String(row.format) as DocumentRecord['format'],
    sizeBytes: Number(row.size_bytes),
    sha256: String(row.sha256),
    pageCount: row.page_count === null || row.page_count === undefined ? null : Number(row.page_count),
    clauseCount: Number(row.clause_count),
    chunkCount: Number(row.chunk_count),
    ocrPagesCount: Number(row.ocr_pages_count),
    ocrUsed: Boolean(row.ocr_used),
    embeddingModel: String(row.embedding_model || ''),
    status: String(row.status) as DocumentRecord['status'],
    errorMessage: row.error_message ? String(row.error_message) : null,
    documentType: row.document_type ? String(row.document_type) : null,
    isSample: Boolean(row.is_sample),
    processingMs: Number(row.processing_ms || 0),
    stages: safeParseJson<PipelineStage[]>(String(row.stages_json || '[]'), []),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function safeParseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function upsertDocument(doc: DocumentRecord, storedFilePath: string | null = null): void {
  const db = getDb();
  db.prepare(`
    INSERT INTO documents (
      id, session_id, filename, display_name, format, size_bytes, sha256,
      page_count, clause_count, chunk_count, ocr_pages_count, ocr_used,
      embedding_model, status, error_message, document_type, is_sample,
      processing_ms, stages_json, stored_file_path, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      display_name=excluded.display_name,
      page_count=excluded.page_count,
      clause_count=excluded.clause_count,
      chunk_count=excluded.chunk_count,
      ocr_pages_count=excluded.ocr_pages_count,
      ocr_used=excluded.ocr_used,
      embedding_model=excluded.embedding_model,
      status=excluded.status,
      error_message=excluded.error_message,
      document_type=excluded.document_type,
      processing_ms=excluded.processing_ms,
      stages_json=excluded.stages_json,
      stored_file_path=COALESCE(excluded.stored_file_path, documents.stored_file_path),
      updated_at=excluded.updated_at
  `).run(
    doc.id,
    doc.sessionId,
    doc.filename,
    doc.displayName,
    doc.format,
    doc.sizeBytes,
    doc.sha256,
    doc.pageCount,
    doc.clauseCount,
    doc.chunkCount,
    doc.ocrPagesCount,
    doc.ocrUsed ? 1 : 0,
    doc.embeddingModel,
    doc.status,
    doc.errorMessage,
    doc.documentType,
    doc.isSample ? 1 : 0,
    doc.processingMs,
    JSON.stringify(doc.stages),
    storedFilePath,
    doc.createdAt,
    doc.updatedAt
  );
}

export function listDocuments(sessionId: string): DocumentRecord[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM documents WHERE session_id = ? ORDER BY created_at DESC')
    .all(sessionId) as Array<Record<string, unknown>>;
  return rows.map(mapDocRow);
}

export function getDocumentById(sessionId: string, id: string): DocumentRecord | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM documents WHERE id = ? AND session_id = ?')
    .get(id, sessionId) as Record<string, unknown> | undefined;
  return row ? mapDocRow(row) : null;
}

export function findDuplicateByHash(sessionId: string, sha256: string): DocumentRecord | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM documents WHERE session_id = ? AND sha256 = ? AND status = ? LIMIT 1')
    .get(sessionId, sha256, 'ready') as Record<string, unknown> | undefined;
  return row ? mapDocRow(row) : null;
}

export function getStoredFilePath(sessionId: string, id: string): string | null {
  const db = getDb();
  const row = db
    .prepare('SELECT stored_file_path FROM documents WHERE id = ? AND session_id = ?')
    .get(id, sessionId) as { stored_file_path?: string | null } | undefined;
  return row?.stored_file_path || null;
}

export function deleteDocumentCascade(sessionId: string, id: string): boolean {
  const db = getDb();
  const row = db
    .prepare('SELECT stored_file_path, display_name FROM documents WHERE id = ? AND session_id = ?')
    .get(id, sessionId) as { stored_file_path?: string | null; display_name?: string } | undefined;
  if (!row) return false;

  // Delete stored file from disk safely
  if (row.stored_file_path && fs.existsSync(row.stored_file_path)) {
    try {
      fs.unlinkSync(row.stored_file_path);
    } catch {
      // Continue DB deletion even if disk file already absent
    }
  }

  db.prepare('DELETE FROM documents WHERE id = ? AND session_id = ?').run(id, sessionId);
  logActivity(sessionId, null, 'Document deleted', `Removed "${row.display_name || id}" and its vectors, clauses, and analysis.`);
  return true;
}

export function savePagesClausesChunksVectors(
  documentId: string,
  pages: DocumentPage[],
  clauses: LegalClause[],
  chunks: DocumentChunk[],
  vectors: StoredVector[]
): void {
  const db = getDb();
  db.exec('BEGIN TRANSACTION;');
  try {
    db.prepare('DELETE FROM pages WHERE document_id = ?').run(documentId);
    db.prepare('DELETE FROM clauses WHERE document_id = ?').run(documentId);
    db.prepare('DELETE FROM chunks WHERE document_id = ?').run(documentId);
    db.prepare('DELETE FROM vectors WHERE document_id = ?').run(documentId);

    const insPage = db.prepare(
      'INSERT INTO pages (id, document_id, page_number, text, ocr_used, char_count) VALUES (?, ?, ?, ?, ?, ?)'
    );
    for (const p of pages) {
      insPage.run(p.id, documentId, p.pageNumber, p.text, p.ocrUsed ? 1 : 0, p.charCount);
    }

    const insClause = db.prepare(
      'INSERT INTO clauses (id, document_id, clause_index, clause_number, section_heading, page_number, original_text, source_label) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const c of clauses) {
      insClause.run(
        c.id,
        documentId,
        c.clauseIndex,
        c.clauseNumber,
        c.sectionHeading,
        c.pageNumber,
        c.originalText,
        c.sourceLabel
      );
    }

    const insChunk = db.prepare(
      'INSERT INTO chunks (id, document_id, clause_id, chunk_index, clause_number, section_heading, page_number, source_label, text) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const ch of chunks) {
      insChunk.run(
        ch.id,
        documentId,
        ch.clauseId,
        ch.chunkIndex,
        ch.clauseNumber,
        ch.sectionHeading,
        ch.pageNumber,
        ch.sourceLabel,
        ch.text
      );
    }

    const insVec = db.prepare(
      'INSERT INTO vectors (chunk_id, document_id, model, values_json) VALUES (?, ?, ?, ?)'
    );
    for (const v of vectors) {
      insVec.run(v.chunkId, documentId, v.model, JSON.stringify(v.values));
    }

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

export function getPages(documentId: string): DocumentPage[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM pages WHERE document_id = ? ORDER BY page_number ASC')
    .all(documentId) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    documentId: String(r.document_id),
    pageNumber: Number(r.page_number),
    text: String(r.text),
    ocrUsed: Boolean(r.ocr_used),
    charCount: Number(r.char_count),
  }));
}

export function getClauses(documentId: string): LegalClause[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM clauses WHERE document_id = ? ORDER BY clause_index ASC')
    .all(documentId) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    documentId: String(r.document_id),
    clauseIndex: Number(r.clause_index),
    clauseNumber: String(r.clause_number),
    sectionHeading: String(r.section_heading),
    pageNumber: r.page_number === null ? null : Number(r.page_number),
    originalText: String(r.original_text),
    sourceLabel: String(r.source_label),
  }));
}

export function getChunks(documentId: string): DocumentChunk[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM chunks WHERE document_id = ? ORDER BY chunk_index ASC')
    .all(documentId) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    documentId: String(r.document_id),
    clauseId: String(r.clause_id),
    chunkIndex: Number(r.chunk_index),
    clauseNumber: String(r.clause_number),
    sectionHeading: String(r.section_heading),
    pageNumber: r.page_number === null ? null : Number(r.page_number),
    sourceLabel: String(r.source_label),
    text: String(r.text),
  }));
}

export function getVectors(documentId: string): StoredVector[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT chunk_id, document_id, model, values_json FROM vectors WHERE document_id = ?')
    .all(documentId) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    chunkId: String(r.chunk_id),
    documentId: String(r.document_id),
    model: String(r.model),
    values: safeParseJson<number[]>(String(r.values_json), []),
  }));
}

export function saveAnalysis(analysis: DocumentAnalysis): void {
  const db = getDb();
  db.exec('BEGIN TRANSACTION;');
  try {
    db.prepare(`
      INSERT INTO analyses (document_id, analysis_json, generated_at, provider_used, model_used)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(document_id) DO UPDATE SET
        analysis_json=excluded.analysis_json,
        generated_at=excluded.generated_at,
        provider_used=excluded.provider_used,
        model_used=excluded.model_used
    `).run(
      analysis.documentId,
      JSON.stringify(analysis),
      analysis.generatedAt,
      analysis.providerUsed,
      analysis.modelUsed
    );

    db.prepare('DELETE FROM obligations WHERE document_id = ?').run(analysis.documentId);
    const insOb = db.prepare(
      'INSERT INTO obligations (id, document_id, party, category, title, description, deadline_ref, clause_ref, source_label, verified) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const o of analysis.obligations) {
      insOb.run(
        o.id,
        analysis.documentId,
        o.party,
        o.category,
        o.title,
        o.description,
        o.deadlineRef,
        o.clauseRef,
        o.sourceLabel,
        o.verified ? 1 : 0
      );
    }

    db.prepare('DELETE FROM deadlines WHERE document_id = ?').run(analysis.documentId);
    const insDl = db.prepare(
      'INSERT INTO deadlines (id, document_id, event, date_or_duration, iso_date, deadline_type, responsible_party, clause_ref, source_label, verified) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const d of analysis.deadlines) {
      insDl.run(
        d.id,
        analysis.documentId,
        d.event,
        d.dateOrDuration,
        d.isoDate,
        d.deadlineType,
        d.responsibleParty,
        d.clauseRef,
        d.sourceLabel,
        d.verified ? 1 : 0
      );
    }

    db.prepare('DELETE FROM risks WHERE document_id = ?').run(analysis.documentId);
    const insRisk = db.prepare(
      'INSERT INTO risks (id, document_id, title, category, severity, original_clause, plain_explanation, why_it_matters, practical_implications, clause_ref, page_number, source_label, verified) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const r of analysis.risks) {
      insRisk.run(
        r.id,
        analysis.documentId,
        r.title,
        r.category,
        r.severity,
        r.originalClause,
        r.plainExplanation,
        r.whyItMatters,
        r.practicalImplications,
        r.clauseRef,
        r.pageNumber,
        r.sourceLabel,
        r.verified ? 1 : 0
      );
    }

    db.prepare('UPDATE documents SET document_type = ?, updated_at = ? WHERE id = ?').run(
      analysis.summary.documentType,
      analysis.generatedAt,
      analysis.documentId
    );

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

export function getAnalysis(documentId: string): DocumentAnalysis | null {
  const db = getDb();
  const row = db
    .prepare('SELECT analysis_json FROM analyses WHERE document_id = ?')
    .get(documentId) as { analysis_json?: string } | undefined;
  if (!row?.analysis_json) return null;
  return safeParseJson<DocumentAnalysis | null>(row.analysis_json, null);
}

export function getAllRisksForSession(sessionId: string): Array<RiskItem & { documentName: string }> {
  const db = getDb();
  const rows = db
    .prepare(`
      SELECT r.*, d.display_name AS document_name
      FROM risks r
      JOIN documents d ON d.id = r.document_id
      WHERE d.session_id = ?
      ORDER BY CASE r.severity
        WHEN 'High' THEN 1
        WHEN 'Medium' THEN 2
        WHEN 'Low' THEN 3
        ELSE 4 END, r.id ASC
    `)
    .all(sessionId) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: String(r.id),
    documentId: String(r.document_id),
    documentName: String(r.document_name),
    title: String(r.title),
    category: String(r.category) as RiskItem['category'],
    severity: String(r.severity) as RiskItem['severity'],
    originalClause: String(r.original_clause),
    plainExplanation: String(r.plain_explanation),
    whyItMatters: String(r.why_it_matters),
    practicalImplications: String(r.practical_implications),
    clauseRef: String(r.clause_ref),
    pageNumber: r.page_number === null ? null : Number(r.page_number),
    sourceLabel: String(r.source_label),
    verified: Boolean(r.verified),
  }));
}

export function getAllObligationsForSession(sessionId: string): Array<ObligationItem & { documentName: string }> {
  const db = getDb();
  const rows = db
    .prepare(`
      SELECT o.*, d.display_name AS document_name
      FROM obligations o
      JOIN documents d ON d.id = o.document_id
      WHERE d.session_id = ?
      ORDER BY o.party ASC, o.category ASC
    `)
    .all(sessionId) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: String(r.id),
    documentId: String(r.document_id),
    documentName: String(r.document_name),
    party: String(r.party),
    category: String(r.category) as ObligationItem['category'],
    title: String(r.title),
    description: String(r.description),
    deadlineRef: r.deadline_ref ? String(r.deadline_ref) : null,
    clauseRef: String(r.clause_ref),
    sourceLabel: String(r.source_label),
    verified: Boolean(r.verified),
  }));
}

export function getAllDeadlinesForSession(sessionId: string): Array<DeadlineItem & { documentName: string }> {
  const db = getDb();
  const rows = db
    .prepare(`
      SELECT dl.*, d.display_name AS document_name
      FROM deadlines dl
      JOIN documents d ON d.id = dl.document_id
      WHERE d.session_id = ?
      ORDER BY CASE WHEN dl.iso_date IS NULL THEN 1 ELSE 0 END, dl.iso_date ASC
    `)
    .all(sessionId) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: String(r.id),
    documentId: String(r.document_id),
    documentName: String(r.document_name),
    event: String(r.event),
    dateOrDuration: String(r.date_or_duration),
    isoDate: r.iso_date ? String(r.iso_date) : null,
    deadlineType: String(r.deadline_type) as DeadlineItem['deadlineType'],
    responsibleParty: String(r.responsible_party),
    clauseRef: String(r.clause_ref),
    sourceLabel: String(r.source_label),
    verified: Boolean(r.verified),
  }));
}

export function saveChatMessage(msg: ChatMessage): void {
  const db = getDb();
  db.prepare(`
    INSERT INTO messages (id, document_id, role, content, citations_json, insufficient_evidence, conflicting_clauses_note, model_used, error, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    msg.id,
    msg.documentId,
    msg.role,
    msg.content,
    JSON.stringify(msg.citations || []),
    msg.insufficientEvidence ? 1 : 0,
    msg.conflictingClausesNote ?? null,
    msg.modelUsed ?? null,
    msg.error ?? null,
    msg.createdAt
  );
}

export function getChatHistory(documentId: string): ChatMessage[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM messages WHERE document_id = ? ORDER BY created_at ASC')
    .all(documentId) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    documentId: String(r.document_id),
    role: String(r.role) as 'user' | 'assistant',
    content: String(r.content),
    citations: safeParseJson(String(r.citations_json || '[]'), []),
    insufficientEvidence: Boolean(r.insufficient_evidence),
    conflictingClausesNote: r.conflicting_clauses_note ? String(r.conflicting_clauses_note) : null,
    modelUsed: r.model_used ? String(r.model_used) : undefined,
    error: r.error ? String(r.error) : null,
    createdAt: String(r.created_at),
  }));
}

export function clearChatHistory(documentId: string): void {
  const db = getDb();
  db.prepare('DELETE FROM messages WHERE document_id = ?').run(documentId);
}

export function logActivity(
  sessionId: string,
  documentId: string | null,
  action: string,
  detail: string
): void {
  const db = getDb();
  db.prepare(
    'INSERT INTO activity_log (id, session_id, document_id, action, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(
    `act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    sessionId,
    documentId,
    action,
    detail,
    new Date().toISOString()
  );
}

export function recordReportExport(
  documentId: string,
  format: string,
  sections: string[],
  filename: string
): void {
  const db = getDb();
  db.prepare(
    'INSERT INTO reports_history (id, document_id, format, sections_json, filename, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(
    `rep-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    documentId,
    format,
    JSON.stringify(sections),
    filename,
    new Date().toISOString()
  );
}

export function getDashboardMetrics(sessionId: string): DashboardMetrics {
  const db = getDb();
  const docs = listDocuments(sessionId);
  const risks = getAllRisksForSession(sessionId);
  const obligations = getAllObligationsForSession(sessionId);
  const deadlines = getAllDeadlinesForSession(sessionId);

  const actRows = db
    .prepare('SELECT * FROM activity_log WHERE session_id = ? ORDER BY created_at DESC LIMIT 8')
    .all(sessionId) as Array<Record<string, unknown>>;

  const recentActivity: ActivityEntry[] = actRows.map((r) => ({
    id: String(r.id),
    sessionId: String(r.session_id),
    documentId: r.document_id ? String(r.document_id) : null,
    action: String(r.action),
    detail: String(r.detail),
    createdAt: String(r.created_at),
  }));

  const processed = docs.filter((d) => d.status === 'ready');
  const avgProcessingMs =
    processed.length > 0
      ? Math.round(processed.reduce((sum, d) => sum + d.processingMs, 0) / processed.length)
      : 0;

  return {
    totalDocuments: docs.length,
    processedDocuments: processed.length,
    processingOrPending: docs.filter((d) => d.status === 'processing').length,
    failedDocuments: docs.filter((d) => d.status === 'failed').length,
    totalClauses: docs.reduce((s, d) => s + d.clauseCount, 0),
    totalChunks: docs.reduce((s, d) => s + d.chunkCount, 0),
    highRisks: risks.filter((r) => r.severity === 'High').length,
    mediumRisks: risks.filter((r) => r.severity === 'Medium').length,
    lowRisks: risks.filter((r) => r.severity === 'Low').length,
    infoRisks: risks.filter((r) => r.severity === 'Informational').length,
    totalRisks: risks.length,
    totalObligations: obligations.length,
    totalDeadlines: deadlines.length,
    avgProcessingMs,
    recentDocuments: docs.slice(0, 6),
    recentActivity,
    attentionRisks: risks.filter((r) => r.severity === 'High' || r.severity === 'Medium').slice(0, 6),
  };
}

export function getStorageStats(sessionId: string): {
  storedDocuments: number;
  storedChunks: number;
  storageSizeBytes: number;
} {
  const docs = listDocuments(sessionId);
  let dbSize = 0;
  try {
    if (fs.existsSync(DB_PATH)) {
      dbSize = fs.statSync(DB_PATH).size;
    }
  } catch {
    dbSize = 0;
  }
  return {
    storedDocuments: docs.length,
    storedChunks: docs.reduce((s, d) => s + d.chunkCount, 0),
    storageSizeBytes: docs.reduce((s, d) => s + d.sizeBytes, 0) + dbSize,
  };
}

// ============================================================
// Enterprise User Accounts & Persistent Auth Sessions
// ============================================================

export interface UserDbRow extends AuthUser {
  passwordHash: string;
}

function mapUserRow(row: Record<string, unknown>): UserDbRow {
  return {
    id: String(row.id),
    fullName: String(row.full_name),
    email: row.email ? String(row.email) : null,
    phone: row.phone ? String(row.phone) : null,
    organization: row.organization ? String(row.organization) : null,
    passwordHash: String(row.password_hash),
    role: row.role === 'admin' ? 'admin' : 'member',
    createdAt: String(row.created_at),
    lastLoginAt: row.last_login_at ? String(row.last_login_at) : null,
  };
}

export function toPublicUser(row: UserDbRow): AuthUser {
  return {
    id: row.id,
    fullName: row.fullName,
    email: row.email,
    phone: row.phone,
    organization: row.organization,
    role: row.role,
    createdAt: row.createdAt,
    lastLoginAt: row.lastLoginAt,
  };
}

export function createUserRecord(params: {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  organization: string | null;
  passwordHash: string;
  role?: 'member' | 'admin';
}): AuthUser {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO users (id, full_name, email, phone, organization, password_hash, role, created_at, last_login_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    params.id,
    params.fullName,
    params.email,
    params.phone,
    params.organization,
    params.passwordHash,
    params.role || 'member',
    now,
    now
  );
  return {
    id: params.id,
    fullName: params.fullName,
    email: params.email,
    phone: params.phone,
    organization: params.organization,
    role: params.role || 'member',
    createdAt: now,
    lastLoginAt: now,
  };
}

export function findUserByEmail(email: string): UserDbRow | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM users WHERE email = ? LIMIT 1')
    .get(email) as Record<string, unknown> | undefined;
  return row ? mapUserRow(row) : null;
}

export function findUserByPhone(phone: string): UserDbRow | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM users WHERE phone = ? LIMIT 1')
    .get(phone) as Record<string, unknown> | undefined;
  return row ? mapUserRow(row) : null;
}

export function findUserById(userId: string): UserDbRow | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM users WHERE id = ? LIMIT 1')
    .get(userId) as Record<string, unknown> | undefined;
  return row ? mapUserRow(row) : null;
}

export function updateUserLastLogin(userId: string): void {
  const db = getDb();
  db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(
    new Date().toISOString(),
    userId
  );
}

export function updateUserProfile(
  userId: string,
  updates: {
    fullName: string;
    organization: string | null;
    email: string | null;
    phone: string | null;
  }
): AuthUser {
  const db = getDb();
  db.prepare(
    'UPDATE users SET full_name = ?, organization = ?, email = ?, phone = ? WHERE id = ?'
  ).run(updates.fullName, updates.organization, updates.email, updates.phone, userId);
  const updated = findUserById(userId);
  if (!updated) throw new Error('User not found.');
  return toPublicUser(updated);
}

export function updateUserPassword(userId: string, newPasswordHash: string): void {
  const db = getDb();
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(newPasswordHash, userId);
}

export function createAuthSession(params: {
  tokenHash: string;
  userId: string;
  userAgent: string | null;
  expiresAt: string;
}): void {
  const db = getDb();
  const now = new Date().toISOString();
  // Prune expired sessions lazily
  db.prepare('DELETE FROM auth_sessions WHERE expires_at <= ?').run(now);
  db.prepare(`
    INSERT INTO auth_sessions (token_hash, user_id, user_agent, created_at, expires_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(params.tokenHash, params.userId, params.userAgent, now, params.expiresAt);
}

export function getAuthSessionUser(tokenHash: string): AuthUser | null {
  const db = getDb();
  const now = new Date().toISOString();
  const row = db
    .prepare(`
      SELECT u.*
      FROM auth_sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ? AND s.expires_at > ?
      LIMIT 1
    `)
    .get(tokenHash, now) as Record<string, unknown> | undefined;
  return row ? toPublicUser(mapUserRow(row)) : null;
}

export function deleteAuthSession(tokenHash: string): void {
  const db = getDb();
  db.prepare('DELETE FROM auth_sessions WHERE token_hash = ?').run(tokenHash);
}

export function revokeOtherAuthSessions(userId: string, keepTokenHash: string): void {
  const db = getDb();
  db.prepare('DELETE FROM auth_sessions WHERE user_id = ? AND token_hash != ?').run(
    userId,
    keepTokenHash
  );
}

