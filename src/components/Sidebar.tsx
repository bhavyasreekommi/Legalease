import {
  CalendarClock,
  CheckSquare,
  FileDown,
  FileSearch,
  FolderOpen,
  LayoutDashboard,
  LogOut,
  MessageSquareText,
  Scale,
  Settings,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { AuthUser } from '../../shared/types';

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
  user: AuthUser;
  activeView: ViewId;
  onNavigate: (view: ViewId) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  documentCount: number;
  highRiskCount: number;
  onLogout: () => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function Sidebar({
  user,
  activeView,
  onNavigate,
  mobileOpen,
  onCloseMobile,
  documentCount,
  highRiskCount,
  onLogout,
}: SidebarProps) {
  const handleSelect = (id: ViewId) => {
    onNavigate(id);
    onCloseMobile();
  };

  const contactLabel = user.email || user.phone || 'Verified member';

  return (
    <>
      {mobileOpen && (
        <button
          type="button"
          aria-label="Close navigation menu"
          className="fixed inset-0 z-40 bg-[#0d0a07]/70 backdrop-blur-md lg:hidden"
          onClick={onCloseMobile}
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-[264px] max-w-[82vw] flex-col glass-panel-strong border-r border-[#f2dcc0]/12 transition-transform duration-200 ease-out lg:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
        aria-label="Main navigation"
      >
        {/* Brand */}
        <div className="flex items-center justify-between px-5 py-5 border-b border-[#f2dcc0]/10">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-400/14 border border-sky-300/28 text-sky-200 shadow-[inset_0_1px_0_rgba(255,248,232,0.22)]">
              <Scale className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <span className="block text-[15px] font-semibold tracking-tight text-slate-50 whitespace-nowrap truncate">
                LegalEase AI
              </span>
              <span className="block text-[10px] text-slate-400 truncate">
                Document Atelier
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close sidebar"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800/70 hover:text-slate-100 lg:hidden"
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
                className={`group flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition-all whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60 ${
                  isActive
                    ? 'bg-sky-400/14 text-sky-100 border border-sky-300/25 shadow-[inset_0_1px_0_rgba(255,247,232,0.18)]'
                    : 'text-slate-400 hover:bg-[#f2dcc0]/6 hover:text-slate-100 border border-transparent'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      isActive ? 'text-sky-300' : 'text-slate-500 group-hover:text-slate-200'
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

        {/* Signed-in user card */}
        <div className="px-3.5 py-3.5 border-t border-[#f2dcc0]/10 space-y-3">
          <div className="flex items-center gap-2.5 rounded-xl bg-[#f5e3c8]/6 border border-[#f2dcc0]/12 px-2.5 py-2">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[#e8c382] to-[#b87b34] text-[#1c140d] text-xs font-semibold shadow-inner">
              {getInitials(user.fullName)}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-slate-100 truncate">{user.fullName}</p>
              <p className="text-[11px] text-slate-400 truncate">{contactLabel}</p>
            </div>
            <button
              type="button"
              onClick={onLogout}
              aria-label="Sign out"
              title="Sign out"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-200 transition-colors shrink-0"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <p className="px-1.5 text-[11px] leading-relaxed text-slate-500">
            Informational analysis only — not a substitute for a qualified attorney.
          </p>
        </div>
      </aside>
    </>
  );
}
