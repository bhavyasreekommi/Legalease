import { useMemo, useState } from 'react';
import { CalendarClock, Clock } from 'lucide-react';
import type { DeadlineItem, DocumentRecord } from '../../shared/types';

interface DeadlinesViewProps {
  documents: DocumentRecord[];
  deadlines: Array<DeadlineItem & { documentName: string }>;
  selectedDocumentId: string | null;
}

export function DeadlinesView({
  documents,
  deadlines,
  selectedDocumentId,
}: DeadlinesViewProps) {
  const [docFilter, setDocFilter] = useState<string>(selectedDocumentId || 'all');

  const scoped = useMemo(
    () => (docFilter === 'all' ? deadlines : deadlines.filter((d) => d.documentId === docFilter)),
    [deadlines, docFilter]
  );

  const calendarDates = useMemo(
    () =>
      scoped
        .filter((d) => d.deadlineType !== 'relative' && d.isoDate)
        .sort((a, b) => (a.isoDate || '').localeCompare(b.isoDate || '')),
    [scoped]
  );

  const relativeDurations = useMemo(
    () => scoped.filter((d) => d.deadlineType === 'relative' || !d.isoDate),
    [scoped]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-editorial text-2xl sm:text-[1.8rem] font-normal tracking-tight text-slate-50">
            Deadlines & Time Conditions
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Explicit and calculated dates appear chronologically. Relative windows are listed separately without assuming a signing or current date.
          </p>
        </div>

        <select
          value={docFilter}
          onChange={(e) => setDocFilter(e.target.value)}
          aria-label="Filter deadlines by document"
          className="rounded-lg border border-slate-700/80 bg-slate-900/80 px-3 py-2 text-xs text-slate-100 focus:border-sky-400 focus:outline-none max-w-[260px]"
        >
          <option value="all">All documents</option>
          {documents.map((d) => (
            <option key={d.id} value={d.id}>
              {d.displayName}
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
        {/* Chronological Explicit & Calculated Dates */}
        <section className="glass-panel rounded-2xl overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800/70">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <CalendarClock className="h-4 w-4 text-sky-300" aria-hidden="true" />
              Chronological calendar dates ({calendarDates.length})
            </h2>
          </div>

          {calendarDates.length === 0 ? (
            <p className="px-5 py-8 text-xs text-slate-400">
              No explicit or calculable calendar dates found in the selected document(s).
            </p>
          ) : (
            <ol className="divide-y divide-slate-800/60">
              {calendarDates.map((d) => (
                <li key={d.id} className="px-5 py-4 flex items-start gap-4">
                  <div className="shrink-0 w-28 font-mono text-xs text-sky-200 tabular-nums">
                    {d.isoDate}
                    <p className="text-[11px] text-slate-400 capitalize mt-0.5 font-sans">
                      {d.deadlineType}
                    </p>
                  </div>
                  <div className="min-w-0 space-y-1">
                    <p className="text-xs font-semibold text-slate-100">{d.event}</p>
                    <p className="text-xs text-slate-300">{d.dateOrDuration}</p>
                    <p className="text-[11px] text-slate-400">
                      {d.responsibleParty} · <span className="font-mono text-sky-300">{d.sourceLabel}</span>
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>

        {/* Relative / Duration-Based Conditions */}
        <section className="glass-panel rounded-2xl overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800/70">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <Clock className="h-4 w-4 text-amber-300" aria-hidden="true" />
              Relative & trigger-based windows ({relativeDurations.length})
            </h2>
          </div>

          {relativeDurations.length === 0 ? (
            <p className="px-5 py-8 text-xs text-slate-400">
              No relative notice periods or trigger-based windows extracted.
            </p>
          ) : (
            <ul className="divide-y divide-slate-800/60">
              {relativeDurations.map((d) => (
                <li key={d.id} className="px-5 py-4 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-slate-100">{d.event}</p>
                    <span className="font-mono text-[11px] text-sky-300">{d.sourceLabel}</span>
                  </div>
                  <p className="text-xs text-slate-300">{d.dateOrDuration}</p>
                  <p className="text-[11px] text-slate-400">
                    Responsible: {d.responsibleParty} · Relative duration
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
