import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, ShieldAlert } from 'lucide-react';
import {
  RISK_CATEGORIES,
  type DocumentRecord,
  type RiskItem,
  type RiskSeverity,
} from '../../shared/types';

interface RisksViewProps {
  documents: DocumentRecord[];
  risks: Array<RiskItem & { documentName: string }>;
  selectedDocumentId: string | null;
}

const SEVERITIES: RiskSeverity[] = ['High', 'Medium', 'Low', 'Informational'];

function severityTextClass(sev: RiskSeverity): string {
  switch (sev) {
    case 'High':
      return 'text-rose-300';
    case 'Medium':
      return 'text-amber-300';
    case 'Low':
      return 'text-sky-300';
    default:
      return 'text-slate-300';
  }
}

export function RisksView({ documents, risks, selectedDocumentId }: RisksViewProps) {
  const [docFilter, setDocFilter] = useState<string>(selectedDocumentId || 'all');
  const [severityFilter, setSeverityFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [expandedId, setExpandedId] = useState<string | null>(risks[0]?.id || null);

  const scopedRisks = useMemo(() => {
    return docFilter === 'all' ? risks : risks.filter((r) => r.documentId === docFilter);
  }, [risks, docFilter]);

  const filtered = useMemo(() => {
    return scopedRisks.filter((r) => {
      if (severityFilter !== 'all' && r.severity !== severityFilter) return false;
      if (categoryFilter !== 'all' && r.category !== categoryFilter) return false;
      return true;
    });
  }, [scopedRisks, severityFilter, categoryFilter]);

  const counts = useMemo(() => {
    const map: Record<RiskSeverity, number> = { High: 0, Medium: 0, Low: 0, Informational: 0 };
    for (const r of scopedRisks) map[r.severity]++;
    return map;
  }, [scopedRisks]);

  const total = scopedRisks.length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="font-editorial text-2xl sm:text-[1.8rem] font-normal tracking-tight text-slate-50">
            Risk Analysis
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Seven-category review priority classification. Severity indicates review priority, not a legal determination of enforceability.
          </p>
        </div>

        <select
          value={docFilter}
          onChange={(e) => setDocFilter(e.target.value)}
          aria-label="Filter risks by document"
          className="rounded-lg border border-slate-700/80 bg-slate-900/80 pl-3 pr-8 py-2 text-xs text-slate-100 focus:border-sky-400 focus:outline-none max-w-[320px]"
        >
          <option value="all">All documents ({documents.length})</option>
          {documents.map((d) => (
            <option key={d.id} value={d.id}>
              {d.displayName}
            </option>
          ))}
        </select>
      </div>

      {/* Real severity distribution */}
      <section className="glass-panel rounded-2xl p-5 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {SEVERITIES.map((sev) => (
            <div key={sev}>
              <p className={`text-xs font-medium ${severityTextClass(sev)}`}>{sev}</p>
              <p className="mt-1 text-2xl font-mono font-semibold text-slate-50 tabular-nums">
                {counts[sev]}
              </p>
            </div>
          ))}
        </div>
        {total > 0 && (
          <div className="flex h-2 w-full overflow-hidden rounded-full bg-slate-800" aria-label="Severity distribution bar">
            {counts.High > 0 && (
              <div
                style={{ width: `${(counts.High / total) * 100}%` }}
                className="bg-rose-500/85"
                title={`High: ${counts.High}`}
              />
            )}
            {counts.Medium > 0 && (
              <div
                style={{ width: `${(counts.Medium / total) * 100}%` }}
                className="bg-amber-400/85"
                title={`Medium: ${counts.Medium}`}
              />
            )}
            {counts.Low > 0 && (
              <div
                style={{ width: `${(counts.Low / total) * 100}%` }}
                className="bg-sky-400/85"
                title={`Low: ${counts.Low}`}
              />
            )}
            {counts.Informational > 0 && (
              <div
                style={{ width: `${(counts.Informational / total) * 100}%` }}
                className="bg-slate-400/75"
                title={`Informational: ${counts.Informational}`}
              />
            )}
          </div>
        )}
      </section>

      {/* Filters */}
      <div className="flex flex-col md:flex-row gap-3 md:items-center justify-between">
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-900/70 border border-slate-800 w-fit">
          {['all', ...SEVERITIES].map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setSeverityFilter(s)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                severityFilter === s
                  ? 'bg-slate-800 text-slate-50 border border-slate-700'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              {s === 'all' ? 'All severities' : s}
            </button>
          ))}
        </div>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          aria-label="Filter risks by category"
          className="rounded-lg border border-slate-700/80 bg-slate-900/80 px-3 py-2 text-xs text-slate-100 focus:border-sky-400 focus:outline-none max-w-full md:max-w-[360px]"
        >
          <option value="all">All 7 categories</option>
          {RISK_CATEGORIES.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>
      </div>

      {/* Risk findings */}
      {filtered.length === 0 ? (
        <div className="glass-panel rounded-2xl p-10 text-center text-sm text-slate-400">
          {total === 0
            ? 'No risks identified in the selected document(s).'
            : 'No risks match the current severity or category filters.'}
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((risk) => {
            const open = expandedId === risk.id;
            return (
              <article key={risk.id} className="glass-panel rounded-2xl overflow-hidden">
                <button
                  type="button"
                  onClick={() => setExpandedId(open ? null : risk.id)}
                  aria-expanded={open}
                  className="flex w-full items-start justify-between gap-4 p-5 text-left hover:bg-slate-800/25 transition-colors"
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
                      <ShieldAlert
                        className={`h-3.5 w-3.5 shrink-0 ${severityTextClass(risk.severity)}`}
                        aria-hidden="true"
                      />
                      <span className={`font-semibold ${severityTextClass(risk.severity)}`}>
                        {risk.severity} priority
                      </span>
                      <span className="text-slate-600">·</span>
                      <span className="text-slate-400">{risk.category}</span>
                      <span className="text-slate-600">·</span>
                      <span className="font-mono text-sky-300">{risk.sourceLabel}</span>
                    </div>
                    <h2 className="text-sm font-semibold text-slate-100">{risk.title}</h2>
                    <p className="text-xs text-slate-400 line-clamp-2">{risk.plainExplanation}</p>
                  </div>
                  {open ? (
                    <ChevronUp className="h-4 w-4 shrink-0 text-slate-400 mt-1" />
                  ) : (
                    <ChevronDown className="h-4 w-4 shrink-0 text-slate-400 mt-1" />
                  )}
                </button>

                {open && (
                  <div className="border-t border-slate-800/70 p-5 space-y-4 text-xs leading-relaxed">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <h3 className="font-semibold text-slate-200 mb-1">Why it matters</h3>
                        <p className="text-slate-300">{risk.whyItMatters}</p>
                      </div>
                      <div>
                        <h3 className="font-semibold text-slate-200 mb-1">Practical implications</h3>
                        <p className="text-slate-300">{risk.practicalImplications}</p>
                      </div>
                    </div>
                    <div>
                      <h3 className="font-semibold text-slate-200 mb-1.5">
                        Original clause ({risk.documentName} · {risk.sourceLabel})
                      </h3>
                      <pre className="whitespace-pre-wrap font-sans text-xs text-slate-300 bg-slate-950/60 border border-slate-800 rounded-xl p-3.5">
                        {risk.originalClause}
                      </pre>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
