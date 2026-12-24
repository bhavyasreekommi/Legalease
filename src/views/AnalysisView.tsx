import { useEffect, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  FileSearch,
  HelpCircle,
  Loader2,
  Sparkles,
} from 'lucide-react';
import type {
  DocumentAnalysis,
  DocumentPage,
  DocumentRecord,
  LegalClause,
} from '../../shared/types';
import { analyzeDocument, fetchDocumentDetails } from '../api';

interface AnalysisViewProps {
  documents: DocumentRecord[];
  selectedDocumentId: string | null;
  onSelectDocument: (id: string) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

type AnalysisTab = 'summary' | 'clauses' | 'glossary' | 'counsel';

export function AnalysisView({
  documents,
  selectedDocumentId,
  onSelectDocument,
  onNotify,
}: AnalysisViewProps) {
  const [tab, setTab] = useState<AnalysisTab>('summary');
  const [loading, setLoading] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [doc, setDoc] = useState<DocumentRecord | null>(null);
  const [clauses, setClauses] = useState<LegalClause[]>([]);
  const [pages, setPages] = useState<DocumentPage[]>([]);
  const [analysis, setAnalysis] = useState<DocumentAnalysis | null>(null);
  const [activeClauseId, setActiveClauseId] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedDocumentId) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchDocumentDetails(selectedDocumentId)
      .then((res) => {
        if (cancelled) return;
        setDoc(res.document);
        setClauses(res.clauses);
        setPages(res.pages);
        setAnalysis(res.analysis);
        setActiveClauseId(res.clauses[0]?.id || null);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load document.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedDocumentId]);

  const handleRunAnalysis = async () => {
    if (!doc) return;
    setAnalyzing(true);
    setError(null);
    try {
      const updated = await analyzeDocument(doc.id);
      setAnalysis(updated);
      onNotify(`Completed live AI analysis using ${updated.modelUsed}.`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI analysis failed.';
      setError(msg);
      onNotify(msg, 'error');
    } finally {
      setAnalyzing(false);
    }
  };

  const activeClause = clauses.find((c) => c.id === activeClauseId) || clauses[0] || null;

  return (
    <div className="space-y-5">
      {/* Header bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="font-editorial text-2xl sm:text-[1.8rem] font-normal tracking-tight text-slate-50">
            Document Analysis
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Split-view source inspection alongside plain-language explanations, glossary, and counsel questions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={selectedDocumentId || ''}
            onChange={(e) => onSelectDocument(e.target.value)}
            aria-label="Select document to analyze"
            className="rounded-lg border border-slate-700/80 bg-slate-900/80 pl-3 pr-8 py-2 text-xs text-slate-100 focus:border-sky-400 focus:outline-none max-w-[320px]"
          >
            {documents.map((d) => (
              <option key={d.id} value={d.id}>
                {d.displayName} ({d.format.toUpperCase()})
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleRunAnalysis}
            disabled={!doc || analyzing}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            {analyzing ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                Analyzing…
              </>
            ) : (
              <>
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                {analysis ? 'Refresh AI Analysis' : 'Run AI Analysis'}
              </>
            )}
          </button>
        </div>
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

      {loading ? (
        <div className="glass-panel rounded-2xl p-12 text-center text-sm text-slate-400">
          Loading document structure and analysis…
        </div>
      ) : !doc ? (
        <div className="glass-panel rounded-2xl p-12 text-center text-sm text-slate-400">
          Select or upload a document to inspect clauses and plain-language explanations.
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
          {/* Left: Document metadata, clause navigation & extracted text */}
          <section className="xl:col-span-5 glass-panel rounded-2xl overflow-hidden flex flex-col xl:h-[calc(100vh-10rem)]">
            <div className="px-5 py-4 border-b border-slate-800/70 shrink-0">
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <FileSearch className="h-3.5 w-3.5 text-sky-300" aria-hidden="true" />
                <span className="font-mono uppercase">{doc.format}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {doc.pageCount !== null ? `${doc.pageCount} pages` : 'Section-based (no fixed pages)'}
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{clauses.length} clauses</span>
              </div>
              <h2 className="mt-1 text-sm font-semibold text-slate-100 truncate">
                {doc.displayName}
              </h2>
              {doc.ocrUsed && (
                <p className="mt-1 text-[11px] text-amber-300">
                  OCR extracted text from {doc.ocrPagesCount} scanned page(s) — verify critical figures against the original scan.
                </p>
              )}
            </div>

            {/* Active source clause text + clause outline */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5 min-h-0">
              {activeClause ? (
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                    <span className="font-mono text-sky-300">{activeClause.sourceLabel}</span>
                    <span>Extracted source text</span>
                  </div>
                  <h3 className="mt-1.5 text-sm font-semibold text-slate-100">
                    {activeClause.sectionHeading}
                  </h3>
                  <pre className="mt-3 whitespace-pre-wrap font-sans text-xs leading-relaxed text-slate-200 bg-slate-950/55 border border-slate-800/80 rounded-xl p-4">
                    {activeClause.originalText}
                  </pre>
                </div>
              ) : (
                <p className="text-xs text-slate-400">No clauses detected.</p>
              )}

              <div>
                <p className="text-[11px] font-medium text-slate-400 mb-2">
                  Clause index ({clauses.length})
                </p>
                <div className="divide-y divide-slate-800/60 rounded-xl border border-slate-800/70 bg-slate-950/35 overflow-hidden">
                  {clauses.map((c) => {
                    const active = c.id === activeClause?.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setActiveClauseId(c.id)}
                        className={`flex w-full items-center justify-between gap-3 px-3.5 py-2 text-left text-xs transition-colors ${
                          active
                            ? 'bg-sky-500/14 text-sky-100'
                            : 'text-slate-300 hover:bg-slate-800/45'
                        }`}
                      >
                        <span className="truncate font-medium">
                          <span className="font-mono text-[11px] text-slate-400 mr-2">
                            {c.clauseNumber}
                          </span>
                          {c.sectionHeading}
                        </span>
                        {doc.format === 'pdf' && c.pageNumber !== null && (
                          <span className="shrink-0 font-mono text-[11px] text-slate-500 tabular-nums">
                            p.{c.pageNumber}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {pages.length > 0 && (
                <details className="rounded-xl border border-slate-800/70 bg-slate-950/35">
                  <summary className="cursor-pointer px-4 py-2.5 text-xs font-medium text-slate-300 hover:text-slate-100">
                    View full extracted stream ({pages.length} segment{pages.length === 1 ? '' : 's'})
                  </summary>
                  <div className="border-t border-slate-800/70 px-4 py-3 space-y-4 max-h-72 overflow-y-auto">
                    {pages.map((p) => (
                      <div key={p.id}>
                        <p className="text-[11px] font-mono text-slate-400 mb-1">
                          {doc.format === 'pdf' ? `Page ${p.pageNumber}` : 'Extracted document text'}
                          {p.ocrUsed ? ' · OCR' : ''}
                        </p>
                        <p className="whitespace-pre-wrap text-xs text-slate-300 leading-relaxed">
                          {p.text}
                        </p>
                      </div>
                    ))}
                  </div>
                </details>
              )}
            </div>
          </section>

          {/* Right: Structured analysis tabs */}
          <section className="xl:col-span-7 glass-panel rounded-2xl overflow-hidden flex flex-col xl:h-[calc(100vh-10rem)]">
            <div className="flex items-center gap-1 p-2 border-b border-slate-800/70 overflow-x-auto">
              {[
                { id: 'summary' as const, label: 'Executive Summary' },
                { id: 'clauses' as const, label: `Clauses (${analysis?.clauseExplanations.length || 0})` },
                { id: 'glossary' as const, label: `Glossary (${analysis?.glossary.length || 0})` },
                { id: 'counsel' as const, label: `Counsel Questions (${analysis?.counselQuestions.length || 0})` },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`rounded-lg px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    tab === t.id
                      ? 'bg-slate-800 text-slate-50 border border-slate-700'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {!analysis ? (
                <div className="py-12 text-center space-y-3">
                  <p className="text-sm font-medium text-slate-200">
                    This document is indexed and searchable, but AI analysis has not been run yet.
                  </p>
                  <p className="text-xs text-slate-400 max-w-md mx-auto">
                    Click “Run AI Analysis” above to generate plain-language clause explanations, glossary definitions, obligations, deadlines, 7-category risks, and counsel questions.
                  </p>
                </div>
              ) : tab === 'summary' ? (
                <div className="space-y-5 text-xs leading-relaxed">
                  <div>
                    <p className="text-[11px] font-medium text-slate-400">Document type · Governing law</p>
                    <p className="mt-1 text-sm font-semibold text-slate-100">
                      {analysis.summary.documentType}
                    </p>
                    <p className="mt-0.5 text-slate-300">{analysis.summary.governingLaw}</p>
                  </div>

                  <div>
                    <h3 className="font-semibold text-slate-200 mb-1.5">Purpose</h3>
                    <p className="text-slate-300">{analysis.summary.purpose}</p>
                  </div>

                  {analysis.summary.parties.length > 0 && (
                    <div>
                      <h3 className="font-semibold text-slate-200 mb-1.5">Parties involved</h3>
                      <ul className="space-y-1 text-slate-300 list-disc pl-4">
                        {analysis.summary.parties.map((p) => (
                          <li key={p}>{p}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                    <div>
                      <h3 className="font-semibold text-slate-200 mb-1.5">Payment conditions</h3>
                      <ul className="space-y-1 text-slate-300 list-disc pl-4">
                        {analysis.summary.paymentConditions.map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <h3 className="font-semibold text-slate-200 mb-1.5">Key dates</h3>
                      <ul className="space-y-1 text-slate-300 list-disc pl-4">
                        {analysis.summary.keyDatesSummary.map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  <div>
                    <h3 className="font-semibold text-slate-200 mb-1.5">Termination & renewal</h3>
                    <p className="text-slate-300">{analysis.summary.terminationSummary}</p>
                  </div>

                  {analysis.summary.concerns.length > 0 && (
                    <div className="rounded-xl border border-amber-500/25 bg-amber-500/8 p-4">
                      <h3 className="font-semibold text-amber-200 mb-1.5">Key concerns to review</h3>
                      <ul className="space-y-1 text-amber-100/90 list-disc pl-4">
                        {analysis.summary.concerns.map((c) => (
                          <li key={c}>{c}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <p className="text-[11px] text-slate-400 border-t border-slate-800/70 pt-3">
                    {analysis.summary.jurisdictionNotice} · Analyzed with{' '}
                    <span className="font-mono text-slate-300">{analysis.modelUsed}</span>
                  </p>
                </div>
              ) : tab === 'clauses' ? (
                <div className="space-y-4">
                  {analysis.clauseExplanations.map((ce) => (
                    <article
                      key={ce.clauseId}
                      className="rounded-xl border border-slate-800/80 bg-slate-950/40 p-4 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold text-slate-100">
                          {ce.sectionHeading}
                        </h3>
                        <button
                          type="button"
                          onClick={() => setActiveClauseId(ce.clauseId)}
                          className="font-mono text-[11px] text-sky-300 hover:text-sky-200"
                        >
                          {ce.sourceLabel}
                        </button>
                      </div>
                      <p className="text-xs leading-relaxed text-slate-200">
                        <span className="font-semibold text-slate-100">Plain meaning: </span>
                        {ce.plainExplanation}
                      </p>
                      <p className="text-xs leading-relaxed text-slate-300">
                        <span className="font-semibold text-slate-200">Practical impact: </span>
                        {ce.practicalMeaning}
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-slate-800/60 text-xs text-slate-300">
                        <div>
                          <span className="text-slate-400">Affected: </span>
                          {ce.whoIsAffected}
                        </div>
                        <div>
                          <span className="text-slate-400">Action: </span>
                          {ce.actionOrResponsibility}
                        </div>
                        <div className="sm:col-span-2">
                          <span className="text-slate-400">Conditions / exceptions: </span>
                          {ce.conditionsAndExceptions}
                        </div>
                      </div>
                      {ce.uncertaintyFlag && (
                        <p className="text-[11px] text-amber-300">
                          Note: {ce.uncertaintyFlag}
                        </p>
                      )}
                    </article>
                  ))}
                </div>
              ) : tab === 'glossary' ? (
                <div className="space-y-3">
                  {analysis.glossary.length === 0 ? (
                    <p className="text-xs text-slate-400">No document-specific legal terms extracted.</p>
                  ) : (
                    analysis.glossary.map((g) => (
                      <article
                        key={g.id}
                        className="rounded-xl border border-slate-800/80 bg-slate-950/40 p-4 space-y-1.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                            <BookOpen className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
                            {g.term}
                          </h3>
                          <span className="font-mono text-[11px] text-sky-300">{g.sourceLabel}</span>
                        </div>
                        <p className="text-xs text-slate-400">
                          <span className="font-medium text-slate-300">General definition: </span>
                          {g.plainDefinition}
                        </p>
                        <p className="text-xs text-slate-200 leading-relaxed">
                          <span className="font-medium text-sky-200">In this document: </span>
                          {g.documentMeaning}
                        </p>
                      </article>
                    ))
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  {analysis.counselQuestions.length === 0 ? (
                    <p className="text-xs text-slate-400">No counsel clarification questions generated.</p>
                  ) : (
                    analysis.counselQuestions.map((q) => (
                      <article
                        key={q.id}
                        className="rounded-xl border border-slate-800/80 bg-slate-950/40 p-4 space-y-1.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <span
                            className={`font-medium ${
                              q.priority === 'High'
                                ? 'text-rose-300'
                                : q.priority === 'Medium'
                                  ? 'text-amber-300'
                                  : 'text-slate-300'
                            }`}
                          >
                            {q.priority} priority
                          </span>
                          <span className="font-mono text-sky-300">{q.sourceLabel}</span>
                        </div>
                        <h3 className="flex items-start gap-2 text-xs font-semibold text-slate-100 leading-relaxed">
                          <HelpCircle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-sky-300" aria-hidden="true" />
                          <span>{q.question}</span>
                        </h3>
                        <p className="text-xs text-slate-400 pl-5">{q.rationale}</p>
                      </article>
                    ))
                  )}
                </div>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
