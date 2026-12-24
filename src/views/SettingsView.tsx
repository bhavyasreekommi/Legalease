import { useEffect, useState, type FormEvent } from 'react';
import { Loader2, Lock, ShieldCheck, UserCheck } from 'lucide-react';
import type { AuthUser, SettingsStatus } from '../../shared/types';
import {
  changeAccountPassword,
  fetchSettings,
  formatBytes,
  updateAccountProfile,
} from '../api';

interface SettingsViewProps {
  user: AuthUser;
  onUserUpdated: (user: AuthUser) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export function SettingsView({ user, onUserUpdated, onNotify }: SettingsViewProps) {
  const [settings, setSettings] = useState<SettingsStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Account profile state
  const [fullName, setFullName] = useState(user.fullName);
  const [organization, setOrganization] = useState(user.organization || '');
  const [email, setEmail] = useState(user.email || '');
  const [phone, setPhone] = useState(user.phone || '');
  const [savingProfile, setSavingProfile] = useState(false);

  // Password change state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  useEffect(() => {
    setFullName(user.fullName);
    setOrganization(user.organization || '');
    setEmail(user.email || '');
    setPhone(user.phone || '');
  }, [user]);

  useEffect(() => {
    fetchSettings()
      .then(setSettings)
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load settings.'));
  }, []);

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const updated = await updateAccountProfile({
        fullName: fullName.trim(),
        organization: organization.trim() || undefined,
        email: email.trim() || undefined,
        phone: phone.trim() || undefined,
      });
      onUserUpdated(updated);
      onNotify('Account profile saved.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save profile.', 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      onNotify('New password must be at least 8 characters long.', 'error');
      return;
    }
    setSavingPassword(true);
    try {
      await changeAccountPassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      onNotify('Password updated. Other active sessions were signed out.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to update password.', 'error');
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-editorial text-2xl sm:text-[1.75rem] font-normal tracking-tight text-slate-50">
          Settings & Account
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Manage your profile, sign-in credentials, storage summary, and responsible-AI disclosures.
        </p>
      </div>

      {/* Account & Security */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form onSubmit={handleSaveProfile} className="glass-panel rounded-2xl p-5 sm:p-6 space-y-4">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <UserCheck className="h-4 w-4 text-sky-300" aria-hidden="true" />
            Account profile
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="profile-name" className="block text-xs text-slate-400 mb-1">
                Full name
              </label>
              <input
                id="profile-name"
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="glass-input w-full rounded-xl px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label htmlFor="profile-org" className="block text-xs text-slate-400 mb-1">
                Organization
              </label>
              <input
                id="profile-org"
                type="text"
                value={organization}
                onChange={(e) => setOrganization(e.target.value)}
                placeholder="Optional"
                className="glass-input w-full rounded-xl px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label htmlFor="profile-email" className="block text-xs text-slate-400 mb-1">
                Email address
              </label>
              <input
                id="profile-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                className="glass-input w-full rounded-xl px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label htmlFor="profile-phone" className="block text-xs text-slate-400 mb-1">
                Phone number
              </label>
              <input
                id="profile-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+1 555 234 5678"
                className="glass-input w-full rounded-xl px-3 py-2 text-xs"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={savingProfile}
            className="liquid-btn-primary inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold"
          >
            {savingProfile && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
            Save profile
          </button>
        </form>

        <form onSubmit={handleChangePassword} className="glass-panel rounded-2xl p-5 sm:p-6 space-y-4">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Lock className="h-4 w-4 text-sky-300" aria-hidden="true" />
            Change password
          </h2>
          <div className="space-y-3">
            <div>
              <label htmlFor="pw-current" className="block text-xs text-slate-400 mb-1">
                Current password
              </label>
              <input
                id="pw-current"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="glass-input w-full rounded-xl px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label htmlFor="pw-new" className="block text-xs text-slate-400 mb-1">
                New password (min. 8 characters)
              </label>
              <input
                id="pw-new"
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="glass-input w-full rounded-xl px-3 py-2 text-xs"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={savingPassword || !currentPassword || !newPassword}
            className="inline-flex items-center gap-2 rounded-xl border border-[#f2dcc0]/22 bg-[#f2dcc0]/10 px-4 py-2 text-xs font-medium text-slate-100 hover:bg-[#f2dcc0]/16 disabled:opacity-40 transition-colors"
          >
            {savingPassword && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
            Update password
          </button>
        </form>
      </div>

      {error && (
        <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          {error}
        </p>
      )}

      {!settings ? (
        <div className="glass-panel rounded-2xl p-8 text-xs text-slate-400">Loading workspace details…</div>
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
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs font-mono">
                {Object.entries(settings.promptVersions).map(([name, ver]) => (
                  <div key={name} className="flex items-center justify-between rounded-lg bg-slate-950/50 border border-slate-800/70 px-3 py-1.5 gap-2">
                    <span className="text-slate-400 truncate">{name}</span>
                    <span className="text-sky-300 shrink-0">{ver}</span>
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
