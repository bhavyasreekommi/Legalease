import {
  CalendarClock,
  CheckSquare,
  FileDown,
  FileSearch,
  FolderOpen,
  LayoutDashboard,
  MessageSquareText,
  Scale,
  Settings,
  ShieldAlert,
  X,
} from 'lucide-react';

export type ViewId =
  | 'dashboard'
  | 'documents'
  | 'analysis'
  | 'assistant'
  | 'risks'
  | 'obligations'
  | 'deadlines'
  | 'reports'
  | 'settings';

const NAV_ITEMS: Array<{ id: ViewId; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'documents', label: 'My Documents', icon: FolderOpen },
  { id: 'analysis', label: 'Document Analysis', icon: FileSearch },
  { id: 'assistant', label: 'AI Assistant', icon: MessageSquareText },
  { id: 'risks', label: 'Risk Analysis', icon: ShieldAlert },
  { id: 'obligations', label: 'Obligations', icon: CheckSquare },
  { id: 'deadlines', label: 'Deadlines', icon: CalendarClock },
  { id: 'reports', label: 'Reports', icon: FileDown },
  { id: 'settings', label: 'Settings', icon: Settings },
];

interface SidebarProps {
  activeView: ViewId;
  onNavigate: (view: ViewId) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  documentCount: number;
  highRiskCount: number;
}

export function Sidebar({
  activeView,
  onNavigate,
  mobileOpen,
  onCloseMobile,
  documentCount,
  highRiskCount,
}: SidebarProps) {
  const handleSelect = (id: ViewId) => {
    onNavigate(id);
    onCloseMobile();
  };

  return (
    <>
      {mobileOpen && (
        <button
          type="button"
          aria-label="Close navigation menu"
          className="fixed inset-0 z-40 bg-slate-950/70 backdrop-blur-sm lg:hidden"
          onClick={onCloseMobile}
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-col glass-panel-strong border-r border-slate-800/70 transition-transform duration-200 ease-out lg:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
        aria-label="Main navigation"
      >
        {/* Brand */}
        <div className="flex items-center justify-between px-5 py-5 border-b border-slate-800/60">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-500/15 border border-sky-400/25 text-sky-300">
              <Scale className="h-4 w-4" aria-hidden="true" />
            </div>
            <span className="text-[15px] font-semibold tracking-tight text-slate-100 whitespace-nowrap truncate">
              LegalEase AI
            </span>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close sidebar"
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800/70 hover:text-slate-100 lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Navigation links */}
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const isActive = activeView === id;
            const count =
              id === 'documents'
                ? documentCount
                : id === 'risks' && highRiskCount > 0
                  ? highRiskCount
                  : null;
            return (
              <button
                key={id}
                type="button"
                onClick={() => handleSelect(id)}
                aria-current={isActive ? 'page' : undefined}
                className={`group flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60 ${
                  isActive
                    ? 'bg-sky-500/14 text-sky-200 border border-sky-400/20'
                    : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-100 border border-transparent'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      isActive ? 'text-sky-300' : 'text-slate-500 group-hover:text-slate-300'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="truncate">{label}</span>
                </span>
                {count !== null && (
                  <span
                    className={`text-xs font-mono tabular-nums shrink-0 ${
                      id === 'risks' ? 'text-rose-300' : 'text-slate-500'
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Quiet disclaimer */}
        <div className="px-5 py-4 border-t border-slate-800/60 text-xs leading-relaxed text-slate-400">
          <p className="font-medium text-slate-300">Informational Tool</p>
          <p className="mt-1">
            Plain-language analysis only. Not legal advice or a substitute for a qualified attorney.
          </p>
        </div>
      </aside>
    </>
  );
}
