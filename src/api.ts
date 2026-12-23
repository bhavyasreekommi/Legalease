import type {
  ChatMessage,
  DashboardMetrics,
  DeadlineItem,
  DocumentAnalysis,
  DocumentPage,
  DocumentRecord,
  LegalClause,
  ObligationItem,
  PipelineStage,
  ReportSectionId,
  RiskItem,
  SettingsStatus,
} from '../shared/types';

const SESSION_KEY = 'legalease_workspace_session';

export function getWorkspaceSessionId(): string {
  try {
    const existing = window.localStorage.getItem(SESSION_KEY);
    if (existing && existing.length >= 6) return existing;
    const next = `ws-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
    window.localStorage.setItem(SESSION_KEY, next);
    return next;
  } catch {
    return 'default-workspace';
  }
}

async function apiFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('x-session-id', getWorkspaceSessionId());
  const res = await fetch(url, { ...init, headers });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    let payload: Record<string, unknown> | undefined;
    try {
      const json = (await res.json()) as Record<string, unknown>;
      payload = json;
      if (typeof json.error === 'string') message = json.error;
    } catch {
      // ignore non-json body
    }
    const err = new Error(message) as Error & { status?: number; payload?: Record<string, unknown> };
    err.status = res.status;
    err.payload = payload;
    throw err;
  }
  return res.json() as Promise<T>;
}

export async function fetchDashboard(): Promise<DashboardMetrics> {
  return apiFetch<DashboardMetrics>('/api/dashboard');
}

export async function fetchDocuments(): Promise<DocumentRecord[]> {
  const data = await apiFetch<{ documents: DocumentRecord[] }>('/api/documents');
  return data.documents;
}

export async function fetchDocumentDetails(id: string): Promise<{
  document: DocumentRecord;
  pages: DocumentPage[];
  clauses: LegalClause[];
  analysis: DocumentAnalysis | null;
}> {
  return apiFetch(`/api/documents/${encodeURIComponent(id)}`);
}

export async function uploadDocumentFile(
  file: File,
  opts: { replace?: boolean; autoAnalyze?: boolean } = {}
): Promise<{
  document: DocumentRecord;
  stages: PipelineStage[];
  analysisError?: string | null;
}> {
  const form = new FormData();
  form.append('file', file);
  if (opts.replace) form.append('replace', 'true');
  form.append('autoAnalyze', opts.autoAnalyze === false ? 'false' : 'true');

  return apiFetch('/api/documents/upload', {
    method: 'POST',
    body: form,
  });
}

export async function analyzeDocument(id: string): Promise<DocumentAnalysis> {
  const data = await apiFetch<{ analysis: DocumentAnalysis }>(
    `/api/documents/${encodeURIComponent(id)}/analyze`,
    { method: 'POST' }
  );
  return data.analysis;
}

export async function reindexDocument(id: string): Promise<DocumentRecord> {
  const data = await apiFetch<{ document: DocumentRecord }>(
    `/api/documents/${encodeURIComponent(id)}/reindex`,
    { method: 'POST' }
  );
  return data.document;
}

export async function deleteDocument(id: string): Promise<void> {
  await apiFetch(`/api/documents/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function fetchAllRisks(): Promise<Array<RiskItem & { documentName: string }>> {
  const data = await apiFetch<{ risks: Array<RiskItem & { documentName: string }> }>('/api/risks');
  return data.risks;
}

export async function fetchAllObligations(): Promise<
  Array<ObligationItem & { documentName: string }>
> {
  const data = await apiFetch<{ obligations: Array<ObligationItem & { documentName: string }> }>(
    '/api/obligations'
  );
  return data.obligations;
}

export async function fetchAllDeadlines(): Promise<
  Array<DeadlineItem & { documentName: string }>
> {
  const data = await apiFetch<{ deadlines: Array<DeadlineItem & { documentName: string }> }>(
    '/api/deadlines'
  );
  return data.deadlines;
}

export async function fetchChatHistory(documentId: string): Promise<ChatMessage[]> {
  const data = await apiFetch<{ messages: ChatMessage[] }>(
    `/api/chat/${encodeURIComponent(documentId)}`
  );
  return data.messages;
}

export async function sendChatQuestion(
  documentId: string,
  question: string,
  topK = 5
): Promise<{
  userMessage: ChatMessage;
  assistantMessage: ChatMessage;
  retrievedCount: number;
}> {
  return apiFetch(`/api/chat/${encodeURIComponent(documentId)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question, topK }),
  });
}

export async function clearChat(documentId: string): Promise<void> {
  await apiFetch(`/api/chat/${encodeURIComponent(documentId)}`, { method: 'DELETE' });
}

export async function downloadReport(
  documentId: string,
  format: 'pdf' | 'docx' | 'txt',
  sections: ReportSectionId[]
): Promise<string> {
  const headers = new Headers({
    'Content-Type': 'application/json',
    'x-session-id': getWorkspaceSessionId(),
  });
  const res = await fetch(`/api/reports/${encodeURIComponent(documentId)}`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ format, sections }),
  });

  if (!res.ok) {
    let msg = `Report export failed (${res.status})`;
    try {
      const json = (await res.json()) as { error?: string };
      if (json.error) msg = json.error;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }

  const blob = await res.blob();
  const disposition = res.headers.get('Content-Disposition') || '';
  const match = disposition.match(/filename="([^"]+)"/i);
  const filename = match?.[1] || `LegalEase_Report.${format}`;

  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  return filename;
}

export async function fetchSettings(): Promise<SettingsStatus> {
  return apiFetch<SettingsStatus>('/api/settings');
}

export async function downloadSampleDocument(filename: string): Promise<void> {
  const res = await fetch(`/api/sample-documents/${encodeURIComponent(filename)}`, {
    headers: { 'x-session-id': getWorkspaceSessionId() },
  });
  if (!res.ok) {
    throw new Error(`Unable to download sample file (${res.status}).`);
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

export async function loadSampleDocument(
  filename: string,
  replace = false
): Promise<{
  document: DocumentRecord;
  stages: PipelineStage[];
  analysisError?: string | null;
}> {
  return apiFetch(`/api/sample-documents/${encodeURIComponent(filename)}/load`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ replace, autoAnalyze: true }),
  });
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatDateShort(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return iso.slice(0, 10);
  }
}
