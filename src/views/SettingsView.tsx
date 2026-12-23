import { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import type { SettingsStatus } from '../../shared/types';
import { fetchSettings, formatBytes } from '../api';

export function SettingsView() {
  const [settings, setSettings] = useState<SettingsStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchSettings()
      .then(setSettings)
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load settings.'));
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-50">
          Settings & Governance
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Configuration status, storage summary, prompt versions, and responsible-AI disclosures. API secrets remain strictly server-side and are never displayed.
        </p>
      </div>

      {error && (
        <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          {error}
        </p>
      )}

      {!settings ? (
        <div className="glass-panel rounded-2xl p-8 text-xs text-slate-400">Loading settings…</div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="glass-panel rounded-2xl p-5 sm:p-6 space-y-4">
            <h2 className="text-sm font-semibold text-slate-100">AI provider & models</h2>
            <dl className="divide-y divide-slate-800/60 text-xs">
              {[
                ['Active provider', settings.provider.toUpperCase()],
                ['Gemini configured', settings.geminiConfigured ? 'Configured' : 'Not configured (set GEMINI_API_KEY in Secrets)'],
                ['Gemini model', settings.geminiModel],
                ['Embedding backend', settings.embeddingModel],
                ['Vertex AI project', settings.vertexProjectConfigured ? `Configured (${settings.vertexLocation})` : 'Not set (using direct Gemini API mode)'],
                ['OpenAI alternative', settings.openaiConfigured ? `Configured (${settings.openaiModel})` : 'Not configured'],
                ['OCR engine', settings.ocrEngine],
              ].map(([k, v]) => (
                <div key={k} className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 py-2.5">
                  <dt className="text-slate-400">{k}</dt>
                  <dd className="font-mono text-slate-200 text-left sm:text-right break-all">{v}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section className="glass-panel rounded-2xl p-5 sm:p-6 space-y-4">
            <h2 className="text-sm font-semibold text-slate-100">Storage & prompt registry</h2>
            <dl className="divide-y divide-slate-800/60 text-xs">
              {[
                ['Metadata database', settings.storageBackend],
                ['Vector retrieval index', settings.vectorBackend],
                ['Upload limit', `${settings.maxUploadMb} MB per document`],
                ['Stored documents', String(settings.storedDocuments)],
                ['Stored chunks', String(settings.storedChunks)],
                ['Disk footprint', formatBytes(settings.storageSizeBytes)],
              ].map(([k, v]) => (
                <div key={k} className="flex items-center justify-between gap-2 py-2.5">
                  <dt className="text-slate-400">{k}</dt>
                  <dd className="font-mono text-slate-200 tabular-nums">{v}</dd>
                </div>
              ))}
            </dl>

            <div className="pt-2 border-t border-slate-800/70">
              <h3 className="text-xs font-semibold text-slate-200 mb-2">Versioned prompt templates</h3>
              <div className="grid grid-cols-2 gap-2 text-xs font-mono">
                {Object.entries(settings.promptVersions).map(([name, ver]) => (
                  <div key={name} className="flex items-center justify-between rounded-lg bg-slate-950/50 border border-slate-800/70 px-3 py-1.5">
                    <span className="text-slate-400 truncate">{name}</span>
                    <span className="text-cyan-300">{ver}</span>
                  </div>
                ))}
              </div>
            </div>
          </section>

          <section className="lg:col-span-2 glass-panel rounded-2xl p-5 sm:p-6 space-y-3">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <ShieldCheck className="h-4 w-4 text-sky-300" aria-hidden="true" />
              AI ethics, privacy & legal disclaimer
            </h2>
            <p className="text-xs leading-relaxed text-slate-300">{settings.disclosureText}</p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 text-xs text-slate-400 leading-relaxed">
              <div>
                <p className="font-semibold text-slate-200 mb-1">Grounding & anti-hallucination</p>
                <p>
                  Every citation is checked in code against stored document chunks. DOCX and TXT sources never invent page numbers.
                </p>
              </div>
              <div>
                <p className="font-semibold text-slate-200 mb-1">Prompt-injection defense</p>
                <p>
                  Uploaded contract text is strictly wrapped as untrusted data so embedded instructions cannot override system grounding rules.
                </p>
              </div>
              <div>
                <p className="font-semibold text-slate-200 mb-1">Bias & fairness guardrails</p>
                <p>
                  Prompts treat all parties neutrally regardless of role or drafting authority, separating verbatim text from interpretation and counsel review.
                </p>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
