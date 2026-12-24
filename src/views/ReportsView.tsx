import { useState } from 'react';
import { AlertCircle, CheckCircle2, FileDown, Loader2 } from 'lucide-react';
import {
  REPORT_SECTIONS,
  type DocumentRecord,
  type ReportSectionId,
} from '../../shared/types';
import { downloadReport } from '../api';

interface ReportsViewProps {
  documents: DocumentRecord[];
  selectedDocumentId: string | null;
  onSelectDocument: (id: string) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export function ReportsView({
  documents,
  selectedDocumentId,
  onSelectDocument,
  onNotify,
}: ReportsViewProps) {
  const [selectedSections, setSelectedSections] = useState<ReportSectionId[]>(
    REPORT_SECTIONS.map((s) => s.id)
  );
  const [exportingFormat, setExportingFormat] = useState<'pdf' | 'docx' | 'txt' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastDownload, setLastDownload] = useState<string | null>(null);

  const toggleSection = (id: ReportSectionId) => {
    setSelectedSections((prev) =>
      prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id]
    );
  };

  const handleExport = async (format: 'pdf' | 'docx' | 'txt') => {
    if (!selectedDocumentId) {
      setError('Select a document before generating a report.');
      return;
    }
    if (selectedSections.length === 0) {
      setError('Select at least one section to include in the report.');
      return;
    }

    setError(null);
    setExportingFormat(format);
    try {
      const filename = await downloadReport(selectedDocumentId, format, selectedSections);
      setLastDownload(filename);
      onNotify(`Downloaded ${filename}.`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Report export failed.';
      setError(msg);
      onNotify(msg, 'error');
    } finally {
      setExportingFormat(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-editorial text-2xl sm:text-[1.8rem] font-normal tracking-tight text-slate-50">
            Automated Reports
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Export a structured 12-section plain-language legal analysis report in PDF, editable DOCX, or plain TXT.
          </p>
        </div>

        <select
          value={selectedDocumentId || ''}
          onChange={(e) => onSelectDocument(e.target.value)}
          aria-label="Select document for report export"
          className="rounded-lg border border-slate-700/80 bg-slate-900/80 px-3 py-2 text-xs text-slate-100 focus:border-sky-400 focus:outline-none max-w-[260px]"
        >
          {documents.map((d) => (
            <option key={d.id} value={d.id}>
              {d.displayName}
            </option>
          ))}
        </select>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
        >
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-300" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {lastDownload && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-300" aria-hidden="true" />
          <span>Exported successfully: {lastDownload}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <section className="lg:col-span-2 glass-panel rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-100">
              Included sections ({selectedSections.length} / {REPORT_SECTIONS.length})
            </h2>
            <div className="flex items-center gap-3 text-xs">
              <button
                type="button"
                onClick={() => setSelectedSections(REPORT_SECTIONS.map((s) => s.id))}
                className="text-sky-300 hover:text-sky-200"
              >
                Select all
              </button>
              <button
                type="button"
                onClick={() => setSelectedSections([])}
                className="text-slate-400 hover:text-slate-200"
              >
                Clear
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {REPORT_SECTIONS.map((sec) => {
              const checked = selectedSections.includes(sec.id);
              return (
                <label
                  key={sec.id}
                  className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs cursor-pointer transition-colors ${
                    checked
                      ? 'border-sky-400/30 bg-sky-500/8 text-slate-100'
                      : 'border-slate-800 bg-slate-950/35 text-slate-400 hover:border-slate-700'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleSection(sec.id)}
                    className="mt-0.5 rounded border-slate-600 accent-sky-500"
                  />
                  <span>{sec.label}</span>
                </label>
              );
            })}
          </div>
        </section>

        <section className="glass-panel rounded-2xl p-5 sm:p-6 space-y-4">
          <h2 className="text-sm font-semibold text-slate-100">Download format</h2>
          <p className="text-xs text-slate-400 leading-relaxed">
            Every export is generated dynamically from verified SQLite records and includes a source-reference audit and legal disclaimer.
          </p>

          <div className="space-y-2.5">
            {(
              [
                { format: 'pdf' as const, label: 'Download PDF Report', desc: 'Title page, typography, page numbers & print layout' },
                { format: 'docx' as const, label: 'Download DOCX Report', desc: 'Editable Word document with structured tables' },
                { format: 'txt' as const, label: 'Download TXT Report', desc: 'Clean, portable plain-text summary' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.format}
                type="button"
                onClick={() => handleExport(opt.format)}
                disabled={exportingFormat !== null || !selectedDocumentId}
                className="flex w-full items-center justify-between gap-3 rounded-xl border border-slate-700/80 bg-slate-900/70 px-4 py-3 text-left hover:border-sky-400/45 hover:bg-slate-800/70 transition-colors disabled:opacity-50"
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-100">{opt.label}</p>
                  <p className="text-[11px] text-slate-400 mt-0.5">{opt.desc}</p>
                </div>
                {exportingFormat === opt.format ? (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-sky-400" />
                ) : (
                  <FileDown className="h-4 w-4 shrink-0 text-sky-300" />
                )}
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
