export interface AuthUser {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  organization: string | null;
  role: 'member' | 'admin';
  createdAt: string;
  lastLoginAt: string | null;
}

export type DocumentFormat = 'pdf' | 'docx' | 'txt';

export type PipelineStageKey =
  | 'upload_received'
  | 'file_validation'
  | 'text_extraction'
  | 'ocr_if_needed'
  | 'preprocessing'
  | 'clause_segmentation'
  | 'embedding_generation'
  | 'vector_indexing'
  | 'analysis_ready';

export type PipelineStageStatus = 'pending' | 'running' | 'completed' | 'skipped' | 'failed';

export interface PipelineStage {
  key: PipelineStageKey;
  label: string;
  status: PipelineStageStatus;
  detail?: string;
}

export type RiskSeverity = 'High' | 'Medium' | 'Low' | 'Informational';

export const RISK_CATEGORIES = [
  'Payment, penalties and deposits',
  'Termination and renewal',
  'Liability and indemnity',
  'Restrictions (including confidentiality and non-compete)',
  'One-sided terms and rights waivers',
  'Broad, ambiguous or missing terms and obligations',
  'Dispute resolution and governing law',
] as const;

export type RiskCategory = (typeof RISK_CATEGORIES)[number];

export interface DocumentRecord {
  id: string;
  sessionId: string;
  filename: string;
  displayName: string;
  format: DocumentFormat;
  sizeBytes: number;
  sha256: string;
  pageCount: number | null; // null for DOCX/TXT (no reliable pages)
  clauseCount: number;
  chunkCount: number;
  ocrPagesCount: number;
  ocrUsed: boolean;
  embeddingModel: string;
  status: 'processing' | 'ready' | 'failed';
  errorMessage: string | null;
  documentType: string | null;
  isSample: boolean;
  processingMs: number;
  stages: PipelineStage[];
  createdAt: string;
  updatedAt: string;
}

export interface DocumentPage {
  id: string;
  documentId: string;
  pageNumber: number; // 1-based for PDF; 1 logical section stream for DOCX/TXT
  text: string;
  ocrUsed: boolean;
  charCount: number;
}

export interface LegalClause {
  id: string;
  documentId: string;
  clauseIndex: number;
  clauseNumber: string;
  sectionHeading: string;
  pageNumber: number | null; // Real page for PDF only; null for DOCX/TXT
  originalText: string;
  sourceLabel: string; // e.g., "Page 2 · Clause 4.1" or "Section 4 · Clause 4.1"
}

export interface DocumentChunk {
  id: string;
  documentId: string;
  clauseId: string;
  chunkIndex: number;
  clauseNumber: string;
  sectionHeading: string;
  pageNumber: number | null; // strictly null for DOCX/TXT
  sourceLabel: string;
  text: string;
}

export interface Citation {
  chunkId: string;
  clauseRef: string;
  sectionHeading: string;
  pageNumber: number | null;
  sourceLabel: string;
  quotedText: string;
  verified: boolean;
  verificationNote?: string;
}

export interface ExecutiveSummary {
  documentType: string;
  parties: string[];
  purpose: string;
  governingLaw: string;
  importantTerms: string[];
  paymentConditions: string[];
  keyObligations: string[];
  terminationSummary: string;
  keyDatesSummary: string[];
  majorClauses: string[];
  concerns: string[];
  jurisdictionNotice: string;
  aiGeneratedAt: string;
  promptVersion: string;
  modelUsed: string;
}

export interface ClauseExplanation {
  clauseId: string;
  clauseNumber: string;
  sectionHeading: string;
  pageNumber: number | null;
  sourceLabel: string;
  originalText: string;
  plainExplanation: string;
  practicalMeaning: string;
  whoIsAffected: string;
  actionOrResponsibility: string;
  conditionsAndExceptions: string;
  implications: string;
  uncertaintyFlag: string | null;
  verified: boolean;
}

export interface GlossaryTerm {
  id: string;
  term: string;
  plainDefinition: string;
  documentMeaning: string;
  clauseRef: string;
  sourceLabel: string;
  verified: boolean;
}

export interface ObligationItem {
  id: string;
  documentId: string;
  party: string;
  category: 'Obligation' | 'Right' | 'Payment' | 'Restriction' | 'Condition' | 'Exception' | 'Deadline';
  title: string;
  description: string;
  deadlineRef: string | null;
  clauseRef: string;
  sourceLabel: string;
  verified: boolean;
}

export type DeadlineType = 'explicit' | 'relative' | 'calculated';

export interface DeadlineItem {
  id: string;
  documentId: string;
  event: string;
  dateOrDuration: string;
  isoDate: string | null; // only populated when explicitly stated in document
  deadlineType: DeadlineType;
  responsibleParty: string;
  clauseRef: string;
  sourceLabel: string;
  verified: boolean;
}

export interface RiskItem {
  id: string;
  documentId: string;
  title: string;
  category: RiskCategory;
  severity: RiskSeverity;
  originalClause: string;
  plainExplanation: string;
  whyItMatters: string;
  practicalImplications: string;
  clauseRef: string;
  pageNumber: number | null;
  sourceLabel: string;
  verified: boolean;
}

export interface CounselQuestion {
  id: string;
  question: string;
  relatedClauseRef: string;
  rationale: string;
  priority: 'High' | 'Medium' | 'Low';
  sourceLabel: string;
}

export interface DocumentAnalysis {
  documentId: string;
  summary: ExecutiveSummary;
  clauseExplanations: ClauseExplanation[];
  glossary: GlossaryTerm[];
  obligations: ObligationItem[];
  deadlines: DeadlineItem[];
  risks: RiskItem[];
  counselQuestions: CounselQuestion[];
  generatedAt: string;
  providerUsed: string;
  modelUsed: string;
  limitationsNote: string;
}

export interface ChatMessage {
  id: string;
  documentId: string;
  role: 'user' | 'assistant';
  content: string;
  citations: Citation[];
  insufficientEvidence?: boolean;
  conflictingClausesNote?: string | null;
  modelUsed?: string;
  error?: string | null;
  createdAt: string;
}

export interface ActivityEntry {
  id: string;
  sessionId: string;
  documentId: string | null;
  action: string;
  detail: string;
  createdAt: string;
}

export interface DashboardMetrics {
  totalDocuments: number;
  processedDocuments: number;
  processingOrPending: number;
  failedDocuments: number;
  totalClauses: number;
  totalChunks: number;
  highRisks: number;
  mediumRisks: number;
  lowRisks: number;
  infoRisks: number;
  totalRisks: number;
  totalObligations: number;
  totalDeadlines: number;
  avgProcessingMs: number;
  recentDocuments: DocumentRecord[];
  recentActivity: ActivityEntry[];
  attentionRisks: Array<RiskItem & { documentName: string }>;
}

export const REPORT_SECTIONS = [
  { id: 'doc_info', label: '1. Document information' },
  { id: 'exec_summary', label: '2. Executive summary' },
  { id: 'doc_overview', label: '3. Document overview' },
  { id: 'parties', label: '4. Parties involved' },
  { id: 'clauses', label: '5. Important clauses with plain-language explanations' },
  { id: 'obligations', label: '6. Party-wise obligations' },
  { id: 'deadlines', label: '7. Important deadlines' },
  { id: 'risks', label: '8. Potential risk analysis' },
  { id: 'counsel_questions', label: '9. Counsel clarification questions' },
  { id: 'terminology', label: '10. Legal terminology' },
  { id: 'sources', label: '11. Source references' },
  { id: 'disclaimer', label: '12. Analysis limitations and legal disclaimer' },
] as const;

export type ReportSectionId = (typeof REPORT_SECTIONS)[number]['id'];

export interface SettingsStatus {
  provider: 'gemini' | 'openai';
  geminiConfigured: boolean;
  geminiModel: string;
  embeddingModel: string;
  vertexProjectConfigured: boolean;
  vertexLocation: string;
  openaiConfigured: boolean;
  openaiModel: string;
  ocrEngine: string;
  storageBackend: string;
  vectorBackend: string;
  maxUploadMb: number;
  storedDocuments: number;
  storedChunks: number;
  storageSizeBytes: number;
  promptVersions: Record<string, string>;
  disclosureText: string;
}

export const PIPELINE_STAGES_TEMPLATE: Array<{ key: PipelineStageKey; label: string }> = [
  { key: 'upload_received', label: 'Upload received' },
  { key: 'file_validation', label: 'File validation' },
  { key: 'text_extraction', label: 'Text extraction' },
  { key: 'ocr_if_needed', label: 'OCR if needed' },
  { key: 'preprocessing', label: 'Preprocessing' },
  { key: 'clause_segmentation', label: 'Clause segmentation' },
  { key: 'embedding_generation', label: 'Embedding generation' },
  { key: 'vector_indexing', label: 'Vector indexing' },
  { key: 'analysis_ready', label: 'Analysis ready' },
];
