import type {
  AuthUser,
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

// Hold opaque session token strictly in memory (never localStorage/sessionStorage).
// Reload persistence uses the server's HttpOnly; SameSite=None; Secure; Partitioned cookie.
let inMemoryToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

function buildAuthHeaders(existing?: HeadersInit): Headers {
  const headers = new Headers(existing);
  headers.set('X-Requested-With', 'LegalEase');
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  return headers;
}

async function apiFetch<T>(url: string, init: RequestInit = {}, skipAuthRedirect = false): Promise<T> {
  const headers = buildAuthHeaders(init.headers);
  const res = await fetch(url, {
    ...init,
    headers,
    credentials: 'include',
  });

  if (res.status === 401 && !skipAuthRedirect && unauthorizedHandler) {
    inMemoryToken = null;
    unauthorizedHandler();
  }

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

export async function fetchCurrentUser(): Promise<AuthUser | null> {
  try {
    const data = await apiFetch<{ user: AuthUser | null }>('/api/auth/me', {}, true);
    return data.user ?? null;
  } catch {
    return null;
  }
}

export async function signupAccount(payload: {
  fullName: string;
  email?: string;
  phone?: string;
  organization?: string;
  password: string;
}): Promise<AuthUser> {
  const data = await apiFetch<{ token: string; user: AuthUser }>(
    '/api/auth/signup',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
    true
  );
  setAuthToken(data.token);
  return data.user;
}

export async function loginAccount(identifier: string, password: string): Promise<AuthUser> {
  const data = await apiFetch<{ token: string; user: AuthUser }>(
    '/api/auth/login',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, password }),
    },
    true
  );
  setAuthToken(data.token);
  return data.user;
}

export async function logoutAccount(): Promise<void> {
  try {
    await apiFetch('/api/auth/logout', { method: 'POST' }, true);
  } finally {
    setAuthToken(null);
  }
}

export async function updateAccountProfile(payload: {
  fullName: string;
  organization?: string;
  email?: string;
  phone?: string;
}): Promise<AuthUser> {
  const data = await apiFetch<{ user: AuthUser }>('/api/auth/profile', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return data.user;
}

export async function changeAccountPassword(
  currentPassword: string,
  newPassword: string
): Promise<void> {
  await apiFetch('/api/auth/change-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ currentPassword, newPassword }),
  });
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
  const headers = buildAuthHeaders({ 'Content-Type': 'application/json' });
  const res = await fetch(`/api/reports/${encodeURIComponent(documentId)}`, {
    method: 'POST',
    headers,
    credentials: 'include',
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
    headers: buildAuthHeaders(),
    credentials: 'include',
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
