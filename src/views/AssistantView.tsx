import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  Send,
  Trash2,
} from 'lucide-react';
import type { ChatMessage, Citation, DocumentRecord } from '../../shared/types';
import { clearChat, fetchChatHistory, sendChatQuestion } from '../api';

interface AssistantViewProps {
  documents: DocumentRecord[];
  selectedDocumentId: string | null;
  onSelectDocument: (id: string) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

const SUGGESTED_QUESTIONS = [
  'What is this agreement about?',
  'Can it be terminated early and what is the fee?',
  'What happens if payment is delayed?',
  'Who handles maintenance and repairs?',
  'Which clauses should I review closely before signing?',
  'What are the key notice deadlines?',
];

function CitationCard({ citation }: { citation: Citation }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="rounded-lg border border-slate-700/80 bg-slate-950/60 overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[11px] hover:bg-slate-800/50 transition-colors"
      >
        <div className="flex items-center gap-2 min-w-0">
          {citation.verified ? (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-300" aria-hidden="true" />
          ) : (
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />
          )}
          <span className="font-mono text-sky-300 truncate">{citation.sourceLabel}</span>
          <span className="text-slate-500">·</span>
          <span className={citation.verified ? 'text-slate-300' : 'text-amber-300'}>
            {citation.verified ? 'Verified quote' : 'Unverified'}
          </span>
        </div>
        {expanded ? (
          <ChevronUp className="h-3.5 w-3.5 shrink-0 text-slate-400" />
        ) : (
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
        )}
      </button>
      {expanded && (
        <div className="border-t border-slate-800 px-3 py-2.5 text-xs text-slate-300 space-y-1">
          <p className="italic leading-relaxed">“{citation.quotedText}”</p>
          {citation.verificationNote && (
            <p className="text-[11px] text-amber-300">{citation.verificationNote}</p>
          )}
        </div>
      )}
    </div>
  );
}

export function AssistantView({
  documents,
  selectedDocumentId,
  onSelectDocument,
  onNotify,
}: AssistantViewProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [sending, setSending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  const activeDoc = documents.find((d) => d.id === selectedDocumentId) || null;

  useEffect(() => {
    if (!selectedDocumentId) return;
    let cancelled = false;
    setLoadingHistory(true);
    fetchChatHistory(selectedDocumentId)
      .then((msgs) => {
        if (!cancelled) setMessages(msgs);
      })
      .catch(() => {
        if (!cancelled) setMessages([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingHistory(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedDocumentId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending]);

  const submitQuestion = async (rawQuestion: string) => {
    const q = rawQuestion.trim();
    if (!q) {
      setFormError('Please enter a question grounded in the selected document.');
      return;
    }
    if (!selectedDocumentId) {
      setFormError('Select a document first.');
      return;
    }
    setFormError(null);
    setSending(true);
    setInput('');

    try {
      const res = await sendChatQuestion(selectedDocumentId, q);
      setMessages((prev) => [...prev, res.userMessage, res.assistantMessage]);
    } catch (err) {
      const e = err as Error & { payload?: Record<string, unknown> };
      if (e.payload?.userMessage && e.payload?.assistantMessage) {
        setMessages((prev) => [
          ...prev,
          e.payload!.userMessage as ChatMessage,
          e.payload!.assistantMessage as ChatMessage,
        ]);
      } else {
        setFormError(e.message || 'Unable to reach AI assistant.');
      }
    } finally {
      setSending(false);
    }
  };

  const handleClear = async () => {
    if (!selectedDocumentId) return;
    try {
      await clearChat(selectedDocumentId);
      setMessages([]);
      onNotify('Cleared conversation history for this document.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to clear chat.', 'error');
    }
  };

  return (
    <div className="flex flex-col h-[calc(100vh-5.5rem)] space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-editorial text-2xl sm:text-[1.8rem] font-normal tracking-tight text-slate-50">
            Grounded AI Assistant
          </h1>
          <p className="mt-0.5 text-xs sm:text-sm text-slate-400">
            Answers strictly from retrieved evidence inside the selected document. Citations are verified in code.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <select
            value={selectedDocumentId || ''}
            onChange={(e) => onSelectDocument(e.target.value)}
            aria-label="Select document context"
            className="rounded-lg border border-slate-700/80 bg-slate-900/80 px-3 py-2 text-xs text-slate-100 focus:border-sky-400 focus:outline-none max-w-[230px]"
          >
            {documents.map((d) => (
              <option key={d.id} value={d.id}>
                {d.displayName}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleClear}
            disabled={messages.length === 0 || sending}
            aria-label="Clear chat history"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/60 px-3 py-2 text-xs text-slate-300 hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            Clear
          </button>
        </div>
      </div>

      <section className="glass-panel rounded-2xl flex-1 flex flex-col overflow-hidden min-h-0">
        {/* Message feed */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {loadingHistory ? (
            <p className="text-xs text-slate-400">Loading conversation history…</p>
          ) : messages.length === 0 ? (
            <div className="max-w-2xl mx-auto py-8 text-center space-y-5">
              <div>
                <p className="text-sm font-medium text-slate-200">
                  Ask anything inside “{activeDoc?.displayName || 'your document'}”
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Isolated retrieval ensures no cross-document contamination. If a detail is absent, LegalEase AI will say so instead of guessing.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-left">
                {SUGGESTED_QUESTIONS.map((sq) => (
                  <button
                    key={sq}
                    type="button"
                    onClick={() => submitQuestion(sq)}
                    disabled={sending || !selectedDocumentId}
                    className="rounded-xl border border-slate-800 bg-slate-950/50 px-3.5 py-2.5 text-xs text-slate-300 hover:border-sky-400/35 hover:text-sky-100 transition-colors disabled:opacity-40"
                  >
                    {sq}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((m) => (
              <div
                key={m.id}
                className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-3 text-xs leading-relaxed space-y-3 ${
                    m.role === 'user'
                      ? 'bg-sky-500/20 border border-sky-400/25 text-slate-50'
                      : m.error
                        ? 'bg-rose-500/10 border border-rose-500/30 text-rose-100'
                        : 'bg-slate-950/60 border border-slate-800/80 text-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-4 text-[11px] text-slate-400">
                    <span className="font-medium">
                      {m.role === 'user' ? 'You' : 'LegalEase AI'}
                    </span>
                    {m.modelUsed && <span className="font-mono">{m.modelUsed}</span>}
                  </div>

                  <div className="whitespace-pre-wrap">{m.content}</div>

                  {m.insufficientEvidence && (
                    <p className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                      Insufficient evidence found in this document to confirm the requested detail.
                    </p>
                  )}

                  {m.conflictingClausesNote && (
                    <p className="rounded-lg border border-amber-400/28 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                      Possible clause tension: {m.conflictingClausesNote}
                    </p>
                  )}

                  {m.citations && m.citations.length > 0 && (
                    <div className="space-y-1.5 pt-2 border-t border-slate-800/70">
                      <p className="text-[11px] font-medium text-slate-400">
                        Source evidence ({m.citations.length})
                      </p>
                      {m.citations.map((cit, i) => (
                        <CitationCard key={`${m.id}-cit-${i}`} citation={cit} />
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))
          )}

          {sending && (
            <div className="flex justify-start">
              <div className="inline-flex items-center gap-2 rounded-2xl border border-slate-800 bg-slate-950/60 px-4 py-3 text-xs text-slate-300">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400" aria-hidden="true" />
                Retrieving clauses and verifying citations…
              </div>
            </div>
          )}
          <div ref={endRef} />
        </div>

        {/* Input composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitQuestion(input);
          }}
          className="border-t border-slate-800/70 p-4 space-y-2 bg-slate-950/40"
        >
          {formError && (
            <p role="alert" className="text-xs text-rose-300">
              {formError}
            </p>
          )}
          <div className="flex items-center gap-2.5">
            <input
              type="text"
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                if (formError) setFormError(null);
              }}
              placeholder="Ask a question about obligations, deadlines, penalties, or clauses…"
              aria-label="Ask a grounded legal question"
              disabled={sending || !selectedDocumentId}
              className="flex-1 rounded-xl border border-slate-700/80 bg-slate-900/70 px-4 py-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={sending || !selectedDocumentId}
              className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-4 py-2.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 transition-colors disabled:opacity-50 whitespace-nowrap"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              Send
            </button>
          </div>
          <p className="text-[11px] text-slate-500">
            Excerpts are sent to the configured AI provider when generating live answers. Verify legal conclusions with a qualified attorney.
          </p>
        </form>
      </section>
    </div>
  );
}
