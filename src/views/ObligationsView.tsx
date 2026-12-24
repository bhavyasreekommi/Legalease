import { useMemo, useState } from 'react';
import type { DocumentRecord, ObligationItem } from '../../shared/types';

interface ObligationsViewProps {
  documents: DocumentRecord[];
  obligations: Array<ObligationItem & { documentName: string }>;
  selectedDocumentId: string | null;
}

const CATEGORIES = [
  'Obligation',
  'Right',
  'Payment',
  'Restriction',
  'Condition',
  'Exception',
  'Deadline',
];

export function ObligationsView({
  documents,
  obligations,
  selectedDocumentId,
}: ObligationsViewProps) {
  const [docFilter, setDocFilter] = useState<string>(selectedDocumentId || 'all');
  const [partyFilter, setPartyFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');

  const scoped = useMemo(
    () => (docFilter === 'all' ? obligations : obligations.filter((o) => o.documentId === docFilter)),
    [obligations, docFilter]
  );

  const parties = useMemo(
    () => Array.from(new Set(scoped.map((o) => o.party))).sort(),
    [scoped]
  );

  const filtered = useMemo(
    () =>
      scoped.filter((o) => {
        if (partyFilter !== 'all' && o.party !== partyFilter) return false;
        if (categoryFilter !== 'all' && o.category !== categoryFilter) return false;
        return true;
      }),
    [scoped, partyFilter, categoryFilter]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="font-editorial text-2xl sm:text-[1.8rem] font-normal tracking-tight text-slate-50">
            Party-Wise Obligations
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Responsibilities, rights, payments, conditions, and restrictions assigned strictly from document text.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={docFilter}
            onChange={(e) => {
              setDocFilter(e.target.value);
              setPartyFilter('all');
            }}
            aria-label="Filter obligations by document"
            className="rounded-lg border border-slate-700/80 bg-slate-900/80 px-3 py-2 text-xs text-slate-100 focus:border-sky-400 focus:outline-none max-w-[230px]"
          >
            <option value="all">All documents</option>
            {documents.map((d) => (
              <option key={d.id} value={d.id}>
                {d.displayName}
              </option>
            ))}
          </select>

          <select
            value={partyFilter}
            onChange={(e) => setPartyFilter(e.target.value)}
            aria-label="Filter obligations by party"
            className="rounded-lg border border-slate-700/80 bg-slate-900/80 px-3 py-2 text-xs text-slate-100 focus:border-sky-400 focus:outline-none max-w-[230px]"
          >
            <option value="all">All parties ({parties.length})</option>
            {parties.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter obligations by category"
            className="rounded-lg border border-slate-700/80 bg-slate-900/80 px-3 py-2 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
          >
            <option value="all">All categories</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </div>

      <section className="glass-panel rounded-2xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-400">
            No party obligations match the selected filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800/70 text-slate-400 bg-slate-950/35">
                <tr>
                  <th className="px-5 py-3.5 font-medium">Party</th>
                  <th className="px-4 py-3.5 font-medium">Type</th>
                  <th className="px-4 py-3.5 font-medium">Obligation / Right</th>
                  <th className="px-4 py-3.5 font-medium">Timing</th>
                  <th className="px-5 py-3.5 font-medium">Source</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/50">
                {filtered.map((ob) => (
                  <tr key={ob.id} className="hover:bg-slate-800/25 align-top">
                    <td className="px-5 py-4 font-medium text-slate-100 min-w-[170px]">
                      {ob.party}
                    </td>
                    <td className="px-4 py-4 text-slate-300 whitespace-nowrap">
                      {ob.category}
                    </td>
                    <td className="px-4 py-4 min-w-[260px]">
                      <p className="font-semibold text-slate-100">{ob.title}</p>
                      <p className="mt-1 text-slate-300 leading-relaxed">{ob.description}</p>
                    </td>
                    <td className="px-4 py-4 text-slate-300 whitespace-nowrap">
                      {ob.deadlineRef || '—'}
                    </td>
                    <td className="px-5 py-4 font-mono text-[11px] text-sky-300 whitespace-nowrap">
                      {ob.sourceLabel}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
