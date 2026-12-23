import { useState } from 'react';
import { ArrowRight, FileText, ShieldAlert, Upload } from 'lucide-react';
import type { DashboardMetrics, DocumentRecord } from '../../shared/types';
import { formatBytes, formatDateShort } from '../api';
import type { ViewId } from '../components/Sidebar';
import { UploadPanel } from '../components/UploadPanel';

interface DashboardViewProps {
  metrics: DashboardMetrics | null;
  loading: boolean;
  onNavigate: (view: ViewId) => void;
  onOpenDocument: (docId: string, view?: ViewId) => void;
  onDocumentUploaded: (doc: DocumentRecord) => void;
}

const BACKDROP_IMG = '/src/assets/images/legal_glass_backdrop_1798041114237.jpg';

export function DashboardView({
  metrics,
  loading,
  onNavigate,
  onOpenDocument,
  onDocumentUploaded,
}: DashboardViewProps) {
  const [imgError, setImgError] = useState(false);
  const [showUpload, setShowUpload] = useState(false);

  return (
    <div className="space-y-5">
      {/* Welcome hero banner with generated architectural backdrop */}
      <section className="relative overflow-hidden rounded-2xl border border-slate-800/80 min-h-[168px] flex items-end">
        {!imgError ? (
          <img
            src={BACKDROP_IMG}
            alt="Glass architectural facade representing LegalEase AI"
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="absolute inset-0 h-full w-full object-cover object-center opacity-55"
          />
        ) : (
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-br from-slate-900 via-sky-950/50 to-indigo-950/40"
          />
        )}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-r from-[#070b14]/95 via-[#070b14]/82 to-[#070b14]/45"
        />
        <div className="relative z-10 flex w-full flex-col lg:flex-row lg:items-end justify-between gap-5 p-5 sm:p-7">
          <div className="max-w-2xl">
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-50 [text-wrap:balance]">
              Plain-language legal review, grounded in source evidence.
            </h1>
            <p className="mt-2.5 text-sm leading-relaxed text-slate-300 max-w-xl">
              Upload contracts, leases, or notices to extract structured clauses, verify citations against original pages or sections, map obligations, track deadlines, and export 12-section reports.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setShowUpload((v) => !v)}
              className="inline-flex items-center gap-2 rounded-lg bg-sky-500 px-4 py-2.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 transition-colors whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              {showUpload ? 'Hide Upload Panel' : 'Upload Document'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('assistant')}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-600/80 bg-slate-900/70 px-4 py-2.5 text-xs font-medium text-slate-100 hover:bg-slate-800/80 transition-colors whitespace-nowrap"
            >
              Ask AI Assistant
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>

      {showUpload && (
        <section className="glass-panel rounded-2xl p-5 sm:p-6">
          <UploadPanel
            onUploaded={(doc) => {
              onDocumentUploaded(doc);
              setShowUpload(false);
            }}
          />
        </section>
      )}

      {/* Real SQLite KPI strip */}
      <section aria-label="Workspace metrics" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            label: 'Documents processed',
            value: loading || !metrics ? '—' : `${metrics.processedDocuments}`,
            sub:
              metrics && metrics.processingOrPending > 0
                ? `${metrics.processingOrPending} processing`
                : metrics
                  ? `${metrics.totalDocuments} total stored`
                  : 'Loading…',
          },
          {
            label: 'Clauses identified',
            value: loading || !metrics ? '—' : `${metrics.totalClauses}`,
            sub: metrics ? `${metrics.totalChunks} indexed chunks` : 'Loading…',
          },
          {
            label: 'Issues needing attention',
            value:
              loading || !metrics
                ? '—'
                : `${metrics.highRisks + metrics.mediumRisks}`,
            sub: metrics
              ? `${metrics.highRisks} high · ${metrics.mediumRisks} medium`
              : 'Loading…',
          },
          {
            label: 'Avg. ingestion time',
            value:
              loading || !metrics
                ? '—'
                : metrics.avgProcessingMs >= 1000
                  ? `${(metrics.avgProcessingMs / 1000).toFixed(1)}s`
                  : `${metrics.avgProcessingMs} ms`,
            sub: metrics
              ? `${metrics.totalObligations} obligations · ${metrics.totalDeadlines} deadlines`
              : 'Loading…',
          },
        ].map((kpi) => (
          <div key={kpi.label} className="glass-panel rounded-xl px-5 py-4">
            <p className="text-xs font-medium text-slate-400">{kpi.label}</p>
            <p className="mt-2 text-2xl font-semibold text-slate-50 font-mono tabular-nums">
              {kpi.value}
            </p>
            <p className="mt-1 text-xs text-slate-400 tabular-nums">{kpi.sub}</p>
          </div>
        ))}
      </section>

      {/* Main two-column dashboard content */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start">
        {/* Recent Documents */}
        <section className="xl:col-span-2 glass-panel rounded-2xl overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800/70">
            <h2 className="text-sm font-semibold text-slate-100">Recent documents</h2>
            <button
              type="button"
              onClick={() => onNavigate('documents')}
              className="text-xs font-medium text-sky-300 hover:text-sky-200 transition-colors whitespace-nowrap"
            >
              View all
            </button>
          </div>

          {!metrics || metrics.recentDocuments.length === 0 ? (
            <div className="px-5 py-10 text-center">
              <p className="text-sm text-slate-300">No documents in this workspace yet.</p>
              <button
                type="button"
                onClick={() => setShowUpload(true)}
                className="mt-3 rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400"
              >
                Upload first document
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800/70 text-slate-400">
                  <tr>
                    <th className="px-5 py-3 font-medium">Document</th>
                    <th className="px-4 py-3 font-medium">Format</th>
                    <th className="px-4 py-3 font-medium text-right">Clauses</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-5 py-3 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/50">
                  {metrics.recentDocuments.map((doc) => (
                    <tr key={doc.id} className="hover:bg-slate-800/30 transition-colors">
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-2.5 min-w-[200px]">
                          <FileText className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                          <div className="min-w-0">
                            <p className="font-medium text-slate-100 truncate">{doc.displayName}</p>
                            <p className="text-[11px] text-slate-400">
                              {doc.documentType || 'Legal Document'} · {formatBytes(doc.sizeBytes)} · {formatDateShort(doc.createdAt)}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 font-mono text-slate-300 uppercase">
                        {doc.format}
                      </td>
                      <td className="px-4 py-3.5 font-mono text-slate-200 text-right tabular-nums">
                        {doc.clauseCount}
                      </td>
                      <td className="px-4 py-3.5 text-slate-300 capitalize">
                        {doc.status}
                        {doc.ocrUsed ? ' · OCR' : ''}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <button
                          type="button"
                          onClick={() => onOpenDocument(doc.id, 'analysis')}
                          className="font-medium text-sky-300 hover:text-sky-200 whitespace-nowrap"
                        >
                          Open
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Issues needing attention */}
        <section className="glass-panel rounded-2xl overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800/70">
            <h2 className="text-sm font-semibold text-slate-100">Issues needing attention</h2>
            <button
              type="button"
              onClick={() => onNavigate('risks')}
              className="text-xs font-medium text-sky-300 hover:text-sky-200 whitespace-nowrap"
            >
              All risks
            </button>
          </div>

          {!metrics || metrics.attentionRisks.length === 0 ? (
            <div className="px-5 py-8 text-xs text-slate-400">
              No high or medium review-priority issues flagged across current documents.
            </div>
          ) : (
            <ul className="divide-y divide-slate-800/50">
              {metrics.attentionRisks.slice(0, 4).map((risk) => (
                <li key={risk.id} className="px-5 py-3.5">
                  <button
                    type="button"
                    onClick={() => onOpenDocument(risk.documentId, 'risks')}
                    className="w-full text-left group"
                  >
                    <div className="flex items-center gap-2 text-[11px] font-medium">
                      <ShieldAlert
                        className={`h-3.5 w-3.5 shrink-0 ${
                          risk.severity === 'High' ? 'text-rose-400' : 'text-amber-400'
                        }`}
                        aria-hidden="true"
                      />
                      <span
                        className={
                          risk.severity === 'High' ? 'text-rose-300' : 'text-amber-300'
                        }
                      >
                        {risk.severity} priority
                      </span>
                      <span className="text-slate-500">·</span>
                      <span className="text-slate-400 truncate">{risk.sourceLabel}</span>
                    </div>
                    <p className="mt-1 text-xs font-medium text-slate-100 group-hover:text-sky-200 transition-colors">
                      {risk.title}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-400 truncate">
                      {risk.documentName}
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Recent Activity */}
      <section className="glass-panel rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800/70">
          <h2 className="text-sm font-semibold text-slate-100">Recent activity</h2>
        </div>
        {!metrics || metrics.recentActivity.length === 0 ? (
          <p className="px-5 py-6 text-xs text-slate-400">No workspace events recorded yet.</p>
        ) : (
          <ul className="divide-y divide-slate-800/50">
            {metrics.recentActivity.map((item) => (
              <li
                key={item.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 px-5 py-3 text-xs"
              >
                <div className="min-w-0">
                  <span className="font-medium text-slate-200">{item.action}</span>
                  <span className="mx-2 text-slate-600">·</span>
                  <span className="text-slate-400">{item.detail}</span>
                </div>
                <span className="shrink-0 font-mono text-[11px] text-slate-500 tabular-nums">
                  {formatDateShort(item.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
