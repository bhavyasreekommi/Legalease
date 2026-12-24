import { useCallback, useEffect, useState } from 'react';
import { Loader2, LogOut, Menu, Scale } from 'lucide-react';
import type {
  AuthUser,
  DashboardMetrics,
  DeadlineItem,
  DocumentRecord,
  ObligationItem,
  RiskItem,
} from '../shared/types';
import {
  fetchAllDeadlines,
  fetchAllObligations,
  fetchAllRisks,
  fetchCurrentUser,
  fetchDashboard,
  fetchDocuments,
  logoutAccount,
  setUnauthorizedHandler,
} from './api';
import { Sidebar, type ViewId } from './components/Sidebar';
import { AuthView } from './views/AuthView';
import { DashboardView } from './views/DashboardView';
import { DocumentsView } from './views/DocumentsView';
import { AnalysisView } from './views/AnalysisView';
import { AssistantView } from './views/AssistantView';
import { RisksView } from './views/RisksView';
import { ObligationsView } from './views/ObligationsView';
import { DeadlinesView } from './views/DeadlinesView';
import { ReportsView } from './views/ReportsView';
import { SettingsView } from './views/SettingsView';

export default function App() {
  const [authChecking, setAuthChecking] = useState(true);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);

  const [activeView, setActiveView] = useState<ViewId>('dashboard');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [selectedDocumentId, setSelectedDocumentId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [risks, setRisks] = useState<Array<RiskItem & { documentName: string }>>([]);
  const [obligations, setObligations] = useState<Array<ObligationItem & { documentName: string }>>([]);
  const [deadlines, setDeadlines] = useState<Array<DeadlineItem & { documentName: string }>>([]);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const notify = useCallback((msg: string, type: 'success' | 'error' = 'success') => {
    setToast({ msg, type });
    setTimeout(() => {
      setToast((curr) => (curr?.msg === msg ? null : curr));
    }, 4500);
  }, []);

  const resetWorkspaceState = useCallback(() => {
    setMetrics(null);
    setDocuments([]);
    setRisks([]);
    setObligations([]);
    setDeadlines([]);
    setSelectedDocumentId(null);
    setActiveView('dashboard');
    setMobileOpen(false);
  }, []);

  // Register global 401 handler so expired sessions smoothly return to login
  useEffect(() => {
    setUnauthorizedHandler(() => {
      setCurrentUser(null);
      resetWorkspaceState();
    });
    return () => setUnauthorizedHandler(null);
  }, [resetWorkspaceState]);

  // Check for existing HttpOnly cookie session on initial load
  useEffect(() => {
    let active = true;
    fetchCurrentUser()
      .then((user) => {
        if (active) setCurrentUser(user);
      })
      .finally(() => {
        if (active) setAuthChecking(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    try {
      const [m, docs, r, ob, dl] = await Promise.all([
        fetchDashboard(),
        fetchDocuments(),
        fetchAllRisks(),
        fetchAllObligations(),
        fetchAllDeadlines(),
      ]);
      setMetrics(m);
      setDocuments(docs);
      setRisks(r);
      setObligations(ob);
      setDeadlines(dl);
      setSelectedDocumentId((curr) => {
        if (curr && docs.some((d) => d.id === curr)) return curr;
        return docs.find((d) => d.status === 'ready')?.id || docs[0]?.id || null;
      });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to load workspace.', 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    if (currentUser) {
      loadWorkspace();
    }
  }, [currentUser, loadWorkspace]);

  const handleLogout = async () => {
    await logoutAccount();
    setCurrentUser(null);
    resetWorkspaceState();
  };

  const openDocumentInView = (docId: string, view: ViewId = 'analysis') => {
    setSelectedDocumentId(docId);
    setActiveView(view);
  };

  if (authChecking) {
    return (
      <div className="relative min-h-screen flex items-center justify-center bg-[#120f0c] text-slate-200">
        <div className="liquid-ambient" aria-hidden="true">
          <div className="liquid-orb liquid-orb-amber" />
          <div className="liquid-orb liquid-orb-sage" />
        </div>
        <div className="relative z-10 flex items-center gap-3 glass-panel rounded-2xl px-6 py-4 text-sm">
          <Loader2 className="h-4 w-4 animate-spin text-sky-300" aria-hidden="true" />
          <span>Opening LegalEase AI…</span>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <AuthView
        onAuthenticated={(user) => {
          setCurrentUser(user);
          notify(`Welcome, ${user.fullName.split(' ')[0]}.`, 'success');
        }}
      />
    );
  }

  return (
    <div className="relative min-h-screen flex text-slate-100">
      {/* Ambient living light refracting through Liquid Glass surfaces */}
      <div className="liquid-ambient" aria-hidden="true">
        <div className="liquid-orb liquid-orb-amber" />
        <div className="liquid-orb liquid-orb-terracotta" />
        <div className="liquid-orb liquid-orb-sage" />
      </div>

      <Sidebar
        user={currentUser}
        activeView={activeView}
        onNavigate={setActiveView}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
        documentCount={documents.length}
        highRiskCount={metrics?.highRisks || 0}
        onLogout={handleLogout}
      />

      <div className="relative z-10 flex-1 flex flex-col min-w-0 lg:pl-[264px]">
        {/* Compact liquid glass mobile header bar */}
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-[#f2dcc0]/12 bg-[#16120e]/75 backdrop-blur-2xl px-4 py-3 lg:hidden">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-lg p-1.5 text-slate-300 hover:bg-[#f2dcc0]/10"
            >
              <Menu className="h-5 w-5" />
            </button>
            <Scale className="h-4 w-4 text-sky-300 shrink-0" aria-hidden="true" />
            <span className="text-sm font-semibold text-slate-50 whitespace-nowrap truncate">
              LegalEase AI
            </span>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            aria-label="Sign out"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#f2dcc0]/14 bg-[#f2dcc0]/6 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 hover:bg-[#f2dcc0]/12 shrink-0"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </header>

        <main className="flex-1 w-full max-w-[1380px] mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-7">
          {toast && (
            <div
              role="status"
              className={`mb-5 glass-panel rounded-xl px-4 py-2.5 text-xs ${
                toast.type === 'error'
                  ? 'border-rose-400/35 bg-rose-500/14 text-rose-200'
                  : 'border-emerald-400/35 bg-emerald-500/14 text-emerald-200'
              }`}
            >
              {toast.msg}
            </div>
          )}

          {activeView === 'dashboard' && (
            <DashboardView
              user={currentUser}
              metrics={metrics}
              loading={loading}
              onNavigate={setActiveView}
              onOpenDocument={openDocumentInView}
              onDocumentUploaded={async (doc) => {
                await loadWorkspace();
                setSelectedDocumentId(doc.id);
                notify(`Processed "${doc.displayName}".`, 'success');
              }}
            />
          )}

          {activeView === 'documents' && (
            <DocumentsView
              documents={documents}
              selectedDocumentId={selectedDocumentId}
              onSelectAndOpen={openDocumentInView}
              onRefresh={loadWorkspace}
              onNotify={notify}
            />
          )}

          {activeView === 'analysis' && (
            <AnalysisView
              documents={documents}
              selectedDocumentId={selectedDocumentId}
              onSelectDocument={setSelectedDocumentId}
              onNotify={notify}
            />
          )}

          {activeView === 'assistant' && (
            <AssistantView
              documents={documents}
              selectedDocumentId={selectedDocumentId}
              onSelectDocument={setSelectedDocumentId}
              onNotify={notify}
            />
          )}

          {activeView === 'risks' && (
            <RisksView
              documents={documents}
              risks={risks}
              selectedDocumentId={selectedDocumentId}
            />
          )}

          {activeView === 'obligations' && (
            <ObligationsView
              documents={documents}
              obligations={obligations}
              selectedDocumentId={selectedDocumentId}
            />
          )}

          {activeView === 'deadlines' && (
            <DeadlinesView
              documents={documents}
              deadlines={deadlines}
              selectedDocumentId={selectedDocumentId}
            />
          )}

          {activeView === 'reports' && (
            <ReportsView
              documents={documents}
              selectedDocumentId={selectedDocumentId}
              onSelectDocument={setSelectedDocumentId}
              onNotify={notify}
            />
          )}

          {activeView === 'settings' && (
            <SettingsView
              user={currentUser}
              onUserUpdated={setCurrentUser}
              onNotify={notify}
            />
          )}
        </main>
      </div>
    </div>
  );
}
