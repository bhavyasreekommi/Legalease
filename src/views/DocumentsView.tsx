import { useMemo, useState } from 'react';
import {
  Download,
  FileSearch,
  FileText,
  Loader2,
  MessageSquareText,
  RefreshCw,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import type { DocumentRecord } from '../../shared/types';
import {
  deleteDocument,
  downloadSampleDocument,
  formatBytes,
  formatDateShort,
  loadSampleDocument,
  reindexDocument,
} from '../api';
import { UploadPanel } from '../components/UploadPanel';
import type { ViewId } from '../components/Sidebar';

const SAMPLE_DOCUMENTS: Array<{
  filename: string;
  label: string;
  format: string;
}> = [
  { filename: 'Mutual_NDA_Agreement.pdf', label: 'Mutual NDA', format: 'PDF' },
  { filename: 'Freelance_Services_Contract.docx', label: 'Freelance Services Contract', format: 'DOCX' },
  { filename: 'Software_Employment_Offer_Letter.txt', label: 'Employment Offer Letter', format: 'TXT' },
];

interface DocumentsViewProps {
  documents: DocumentRecord[];
  selectedDocumentId: string | null;
  onSelectAndOpen: (docId: string, view: ViewId) => void;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export function DocumentsView({
  documents,
  selectedDocumentId,
  onSelectAndOpen,
  onRefresh,
  onNotify,
}: DocumentsViewProps) {
  const [search, setSearch] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [sampleBusy, setSampleBusy] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return documents;
    return documents.filter(
      (d) =>
        d.displayName.toLowerCase().includes(q) ||
        d.filename.toLowerCase().includes(q) ||
        (d.documentType || '').toLowerCase().includes(q)
    );
  }, [documents, search]);

  const handleDelete = async (doc: DocumentRecord) => {
    setBusyId(doc.id);
    try {
      await deleteDocument(doc.id);
      setConfirmDeleteId(null);
      onNotify(`Deleted "${doc.displayName}" along with its vectors and analysis.`, 'success');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Delete failed.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleReindex = async (doc: DocumentRecord) => {
    setBusyId(doc.id);
    try {
      await reindexDocument(doc.id);
      onNotify(`Re-indexed "${doc.displayName}" vectors successfully.`, 'success');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Re-indexing failed.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleLoadSample = async (filename: string, label: string) => {
    setSampleBusy(`load:${filename}`);
    try {
      const res = await loadSampleDocument(filename, false);
      await onRefresh();
      if (res.analysisError) {
        onNotify(`Loaded "${res.document.displayName}", but AI analysis needs attention.`, 'error');
      } else {
        onNotify(`Loaded and analyzed "${res.document.displayName}".`, 'success');
      }
      onSelectAndOpen(res.document.id, 'analysis');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : `Unable to load ${label}.`,
        'error'
      );
    } finally {
      setSampleBusy(null);
    }
  };

  const handleDownloadSample = async (filename: string, label: string) => {
    setSampleBusy(`dl:${filename}`);
    try {
      await downloadSampleDocument(filename);
      onNotify(`Downloaded ${filename}.`, 'success');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : `Unable to download ${label}.`,
        'error'
      );
    } finally {
      setSampleBusy(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-editorial text-2xl sm:text-[1.8rem] font-normal tracking-tight text-slate-50">
            My Documents
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Upload, validate, segment, and manage legal documents isolated inside your workspace.
          </p>
        </div>
        <div className="relative w-full sm:w-64">
          <Search
            className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-500"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter documents…"
            aria-label="Filter documents"
            className="w-full rounded-lg border border-slate-700/80 bg-slate-900/60 pl-9 pr-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
          />
        </div>
      </div>

      <section className="glass-panel rounded-2xl p-5 sm:p-6 space-y-4">
        <UploadPanel
          onUploaded={async (doc, analysisError) => {
            await onRefresh();
            if (analysisError) {
              onNotify(`Uploaded "${doc.displayName}", but AI analysis needs attention.`, 'error');
            } else {
              onNotify(`Uploaded and indexed "${doc.displayName}".`, 'success');
            }
          }}
        />
        <div className="pt-3 border-t border-slate-800/70 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-medium text-slate-300">Sample files to test</span>
            <span className="text-slate-500">
              Load directly into your workspace or download a verified copy.
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {SAMPLE_DOCUMENTS.map((sample) => {
              const existing = documents.find(
                (d) => d.filename.toLowerCase() === sample.filename.toLowerCase()
              );
              const isLoadingSample = sampleBusy === `load:${sample.filename}`;
              const isDownloadingSample = sampleBusy === `dl:${sample.filename}`;
              return (
                <div
                  key={sample.filename}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-800/80 bg-slate-900/45 px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-200 truncate">
                      {sample.label}
                    </p>
                    <p className="font-mono text-[10px] uppercase text-slate-500">
                      {sample.format}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {existing ? (
                      <button
                        type="button"
                        onClick={() => onSelectAndOpen(existing.id, 'analysis')}
                        disabled={existing.status !== 'ready'}
                        className="inline-flex items-center gap-1 rounded-md border border-sky-400/25 bg-sky-500/15 px-2.5 py-1 text-[11px] font-medium text-sky-200 hover:bg-sky-500/25 disabled:opacity-40 whitespace-nowrap"
                      >
                        <FileSearch className="h-3 w-3" aria-hidden="true" />
                        Open
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleLoadSample(sample.filename, sample.label)}
                        disabled={sampleBusy !== null}
                        className="inline-flex items-center gap-1 rounded-md border border-sky-400/25 bg-sky-500/15 px-2.5 py-1 text-[11px] font-medium text-sky-200 hover:bg-sky-500/25 disabled:opacity-40 whitespace-nowrap"
                      >
                        {isLoadingSample ? (
                          <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                        ) : (
                          <Upload className="h-3 w-3" aria-hidden="true" />
                        )}
                        Load
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDownloadSample(sample.filename, sample.label)}
                      disabled={sampleBusy !== null}
                      aria-label={`Download ${sample.filename}`}
                      title={`Download ${sample.filename}`}
                      className="inline-flex items-center justify-center rounded-md border border-slate-700/80 bg-slate-800/60 p-1.5 text-slate-300 hover:bg-slate-700/70 hover:text-slate-100 disabled:opacity-40"
                    >
                      {isDownloadingSample ? (
                        <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                      ) : (
                        <Download className="h-3 w-3" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-200">
            Stored library ({filtered.length})
          </h2>
          <p className="text-xs text-slate-400">
            Deleting a document removes its file, clauses, vectors, analysis, and chat history.
          </p>
        </div>

        {filtered.length === 0 ? (
          <div className="glass-panel rounded-2xl p-10 text-center text-sm text-slate-400">
            {search ? 'No documents match your filter.' : 'No documents uploaded yet.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {filtered.map((doc) => {
              const isSelected = doc.id === selectedDocumentId;
              const isBusy = busyId === doc.id;
              return (
                <article
                  key={doc.id}
                  className={`glass-panel rounded-2xl p-5 transition-colors ${
                    isSelected ? 'border-sky-400/40' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-800/80 border border-slate-700/70 text-sky-300">
                        <FileText className="h-4 w-4" aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-slate-100 truncate">
                          {doc.displayName}
                        </h3>
                        <p className="mt-0.5 text-xs text-slate-400 truncate">
                          {doc.documentType || 'Legal Document'}
                          {doc.isSample ? ' · Pre-loaded sample' : ''}
                        </p>
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] uppercase text-slate-400">
                      {doc.format}
                    </span>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400 font-mono tabular-nums">
                    <span>{formatBytes(doc.sizeBytes)}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {doc.pageCount !== null ? `${doc.pageCount} pages` : 'Section-based'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{doc.clauseCount} clauses</span>
                    <span aria-hidden="true">·</span>
                    <span>{doc.chunkCount} chunks</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatDateShort(doc.createdAt)}</span>
                  </div>

                  {doc.errorMessage && (
                    <p className="mt-3 rounded-lg bg-rose-500/10 border border-rose-500/25 px-3 py-2 text-xs text-rose-200">
                      {doc.errorMessage}
                    </p>
                  )}

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-800/60">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectAndOpen(doc.id, 'analysis')}
                        disabled={doc.status !== 'ready'}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500/15 border border-sky-400/25 px-3 py-1.5 text-xs font-medium text-sky-200 hover:bg-sky-500/25 disabled:opacity-40 whitespace-nowrap"
                      >
                        <FileSearch className="h-3.5 w-3.5" aria-hidden="true" />
                        Analyze
                      </button>
                      <button
                        type="button"
                        onClick={() => onSelectAndOpen(doc.id, 'assistant')}
                        disabled={doc.status !== 'ready'}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-800/60 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700/60 disabled:opacity-40 whitespace-nowrap"
                      >
                        <MessageSquareText className="h-3.5 w-3.5" aria-hidden="true" />
                        Ask AI
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleReindex(doc)}
                        disabled={isBusy || doc.status !== 'ready'}
                        aria-label={`Re-index ${doc.displayName}`}
                        title="Re-index embeddings and clauses"
                        className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-slate-100 disabled:opacity-40"
                      >
                        {isBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="h-3.5 w-3.5" />
                        )}
                      </button>

                      {confirmDeleteId === doc.id ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleDelete(doc)}
                            disabled={isBusy}
                            className="rounded-md bg-rose-500/90 px-2.5 py-1 text-xs font-medium text-white hover:bg-rose-400"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded-md border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(doc.id)}
                          aria-label={`Delete ${doc.displayName}`}
                          title="Delete document"
                          className="rounded-lg p-2 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
