import { useCallback, useEffect, useState } from 'react';
import { Menu, Scale } from 'lucide-react';
import type {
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
  fetchDashboard,
  fetchDocuments,
} from './api';
import { Sidebar, type ViewId } from './components/Sidebar';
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
  const [activeView, setActiveView] = useState<ViewId>('dashboard');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [selectedDocumentId, setSelectedDocumentId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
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

  const loadWorkspace = useCallback(async () => {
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
    loadWorkspace();
  }, [loadWorkspace]);

  const openDocumentInView = (docId: string, view: ViewId = 'analysis') => {
    setSelectedDocumentId(docId);
    setActiveView(view);
  };

  return (
    <div className="min-h-screen flex bg-[#070b14] text-slate-100">
      <Sidebar
        activeView={activeView}
        onNavigate={setActiveView}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
        documentCount={documents.length}
        highRiskCount={metrics?.highRisks || 0}
      />

      <div className="flex-1 flex flex-col min-w-0 lg:pl-64">
        {/* Compact mobile-only header bar (keeps mobile sticky height well under 15%) */}
        <header className="sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-slate-800/70 bg-[#070b14]/88 backdrop-blur-md px-4 py-3 lg:hidden">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-md p-1.5 text-slate-300 hover:bg-slate-800"
            >
              <Menu className="h-5 w-5" />
            </button>
            <Scale className="h-4 w-4 text-sky-300 shrink-0" aria-hidden="true" />
            <span className="text-sm font-semibold text-slate-100 whitespace-nowrap truncate">
              LegalEase AI
            </span>
          </div>
        </header>

        <main className="flex-1 w-full max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-6">
          {toast && (
            <div
              role="status"
              className={`mb-4 rounded-xl border px-4 py-2.5 text-xs ${
                toast.type === 'error'
                  ? 'border-rose-500/35 bg-rose-500/12 text-rose-200'
                  : 'border-emerald-500/35 bg-emerald-500/12 text-emerald-200'
              }`}
            >
              {toast.msg}
            </div>
          )}

          {activeView === 'dashboard' && (
            <DashboardView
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

          {activeView === 'settings' && <SettingsView />}
        </main>
      </div>
    </div>
  );
}
