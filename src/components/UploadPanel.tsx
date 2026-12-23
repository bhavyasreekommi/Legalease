import { useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Circle,
  FileText,
  Loader2,
  MinusCircle,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import { PIPELINE_STAGES_TEMPLATE, type DocumentRecord, type PipelineStage } from '../../shared/types';
import { formatBytes, uploadDocumentFile } from '../api';

interface UploadPanelProps {
  onUploaded: (doc: DocumentRecord, analysisError?: string | null) => void;
  compact?: boolean;
}

export function UploadPanel({ onUploaded, compact = false }: UploadPanelProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [duplicateId, setDuplicateId] = useState<string | null>(null);
  const [successNote, setSuccessNote] = useState<string | null>(null);
  const [stages, setStages] = useState<PipelineStage[]>(
    PIPELINE_STAGES_TEMPLATE.map((s) => ({ ...s, status: 'pending' }))
  );

  const pickFile = (file: File | null) => {
    setError(null);
    setDuplicateId(null);
    setSuccessNote(null);
    if (!file) {
      setSelectedFile(null);
      return;
    }
    const ext = file.name.toLowerCase().split('.').pop();
    if (!ext || !['pdf', 'docx', 'txt'].includes(ext)) {
      setSelectedFile(null);
      setError(`Unsupported format ".${ext || 'unknown'}". Please select a PDF, DOCX, or TXT file.`);
      return;
    }
    if (file.size === 0) {
      setSelectedFile(null);
      setError('The selected file is empty (0 bytes).');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setSelectedFile(null);
      setError('File exceeds the 15 MB maximum upload limit.');
      return;
    }
    setSelectedFile(file);
    setStages(PIPELINE_STAGES_TEMPLATE.map((s) => ({ ...s, status: 'pending' })));
  };

  const runUpload = async (replace = false) => {
    if (!selectedFile) return;
    setUploading(true);
    setError(null);
    setDuplicateId(null);
    setSuccessNote(null);
    setStages(
      PIPELINE_STAGES_TEMPLATE.map((s, idx) => ({
        ...s,
        status: idx === 0 ? 'running' : 'pending',
      }))
    );

    try {
      const result = await uploadDocumentFile(selectedFile, { replace, autoAnalyze: true });
      setStages(result.stages);
      setSuccessNote(
        result.analysisError
          ? `Indexed "${result.document.displayName}" (${result.document.clauseCount} clauses). Live AI analysis pending: ${result.analysisError}`
          : `Processed "${result.document.displayName}" — ${result.document.clauseCount} clauses and ${result.document.chunkCount} vector chunks ready.`
      );
      setSelectedFile(null);
      if (inputRef.current) inputRef.current.value = '';
      onUploaded(result.document, result.analysisError);
    } catch (err) {
      const e = err as Error & { status?: number; payload?: Record<string, unknown> };
      setError(e.message || 'Upload failed.');
      if (Array.isArray(e.payload?.stages)) {
        setStages(e.payload!.stages as PipelineStage[]);
      } else {
        setStages((prev) =>
          prev.map((s) => (s.status === 'running' ? { ...s, status: 'failed', detail: e.message } : s))
        );
      }
      if (e.status === 409 && typeof e.payload?.duplicateId === 'string') {
        setDuplicateId(e.payload.duplicateId);
      }
    } finally {
      setUploading(false);
    }
  };

  const hasActivity = stages.some((s) => s.status !== 'pending');

  return (
    <div className="space-y-4">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const f = e.dataTransfer.files?.[0] || null;
          pickFile(f);
        }}
        className={`rounded-xl border border-dashed transition-colors ${
          dragging
            ? 'border-sky-400 bg-sky-500/10'
            : 'border-slate-700/90 bg-slate-900/40 hover:border-slate-500'
        } ${compact ? 'p-5' : 'p-7'}`}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
          className="sr-only"
          id="legal-file-input"
          onChange={(e) => pickFile(e.target.files?.[0] || null)}
        />

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-sky-500/12 border border-sky-400/20 text-sky-300">
              <Upload className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-100">
                Upload a legal document
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Drag and drop or browse PDF, DOCX, or TXT files up to 15 MB. Scanned PDFs route automatically to OCR when AI credentials are available.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={uploading}
            className="shrink-0 rounded-lg border border-slate-600/80 bg-slate-800/80 px-4 py-2 text-xs font-medium text-slate-100 hover:bg-slate-700/80 transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            Browse files
          </button>
        </div>

        {selectedFile && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-950/60 border border-slate-800 px-3.5 py-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <FileText className="h-4 w-4 shrink-0 text-sky-300" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-100 truncate">{selectedFile.name}</p>
                <p className="text-[11px] font-mono text-slate-400 tabular-nums">
                  {selectedFile.name.split('.').pop()?.toUpperCase()} · {formatBytes(selectedFile.size)}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => pickFile(null)}
                disabled={uploading}
                aria-label="Remove selected file"
                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100 disabled:opacity-40"
              >
                <X className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => runUpload(false)}
                disabled={uploading}
                className="flex items-center gap-1.5 rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 transition-colors disabled:opacity-60 whitespace-nowrap"
              >
                {uploading ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    Processing…
                  </>
                ) : (
                  'Process & Index'
                )}
              </button>
            </div>
          </div>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-300" aria-hidden="true" />
            <span>{error}</span>
          </div>
          {duplicateId && selectedFile && (
            <button
              type="button"
              onClick={() => runUpload(true)}
              disabled={uploading}
              className="flex items-center gap-1.5 rounded-md border border-rose-400/40 bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-100 hover:bg-rose-500/25 whitespace-nowrap"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Replace & re-index
            </button>
          )}
        </div>
      )}

      {successNote && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-300" aria-hidden="true" />
          <span>{successNote}</span>
        </div>
      )}

      {/* 9-Stage Processing Stepper */}
      {(hasActivity || !compact) && (
        <div className="rounded-xl border border-slate-800/80 bg-slate-900/35 p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-xs font-semibold text-slate-200">
              Nine-stage ingestion pipeline
            </h3>
            <span className="text-[11px] font-mono text-slate-400 tabular-nums">
              {stages.filter((s) => s.status === 'completed' || s.status === 'skipped').length} / 9 completed
            </span>
          </div>
          <ol className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2">
            {stages.map((stage, idx) => (
              <li
                key={stage.key}
                className={`flex items-start gap-2 rounded-lg px-2.5 py-2 text-xs border ${
                  stage.status === 'completed'
                    ? 'border-emerald-500/20 bg-emerald-500/5 text-slate-200'
                    : stage.status === 'skipped'
                      ? 'border-slate-700/60 bg-slate-800/30 text-slate-400'
                      : stage.status === 'failed'
                        ? 'border-rose-500/30 bg-rose-500/10 text-rose-200'
                        : stage.status === 'running'
                          ? 'border-sky-400/35 bg-sky-500/10 text-sky-200'
                          : 'border-slate-800/70 bg-transparent text-slate-500'
                }`}
              >
                {stage.status === 'completed' ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 mt-0.5 text-emerald-400" aria-hidden="true" />
                ) : stage.status === 'skipped' ? (
                  <MinusCircle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-slate-400" aria-hidden="true" />
                ) : stage.status === 'failed' ? (
                  <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-rose-400" aria-hidden="true" />
                ) : stage.status === 'running' ? (
                  <Loader2 className="h-3.5 w-3.5 shrink-0 mt-0.5 text-sky-400 animate-spin" aria-hidden="true" />
                ) : (
                  <Circle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-slate-600" aria-hidden="true" />
                )}
                <div className="min-w-0">
                  <p className="font-medium leading-tight">
                    <span className="font-mono text-[11px] mr-1 opacity-70">{idx + 1}.</span>
                    {stage.label}
                  </p>
                  {stage.detail && (
                    <p className="mt-0.5 text-[11px] text-slate-400 leading-snug break-words">
                      {stage.detail}
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}
