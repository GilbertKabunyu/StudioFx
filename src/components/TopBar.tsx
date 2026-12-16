import { Loader2, LogIn, LogOut, Sparkles } from 'lucide-react';

export type NavSection = 'desk' | 'scanner' | 'backtest' | 'agent' | 'positions' | 'journal';

export interface TopBarUser {
  displayName: string | null;
  email: string | null;
  photoURL: string | null;
}

interface TopBarProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  onAnalyzePair: () => void;
  isAnalyzing: boolean;
  openCount: number;
  user: TopBarUser | null;
  isSyncingAccount: boolean;
  onOpenSignIn: () => void;
  onSignOut: () => void;
}

const NAV_ITEMS: Array<{ id: NavSection; label: string }> = [
  { id: 'desk', label: 'Desk' },
  { id: 'scanner', label: 'Scanner' },
  { id: 'backtest', label: 'Backtest' },
  { id: 'agent', label: 'Agent' },
  { id: 'positions', label: 'Positions' },
  { id: 'journal', label: 'Journal' },
];

export function TopBar({
  activeSection,
  onSelectSection,
  onAnalyzePair,
  isAnalyzing,
  openCount,
  user,
  isSyncingAccount,
  onOpenSignIn,
  onSignOut,
}: TopBarProps) {
  const userLabel =
    user?.displayName?.split(' ')[0] ||
    user?.email?.split('@')[0] ||
    'Account';
  const initials = userLabel.slice(0, 2).toUpperCase();

  return (
    <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-[#0B0F17]/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-[1600px] items-center justify-between gap-4 sm:gap-8 px-4 py-2.5 sm:px-6">
        <a
          href="#desk"
          onClick={(e) => {
            e.preventDefault();
            onSelectSection('desk');
          }}
          className="font-display text-lg font-bold tracking-tight text-slate-50 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-sm"
        >
          Studio FX
        </a>

        <nav
          aria-label="Primary navigation"
          className="hidden md:flex items-center gap-5 lg:gap-6"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeSection === item.id;
            const label =
              item.id === 'positions' && openCount > 0
                ? `${item.label} (${openCount})`
                : item.label;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectSection(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative py-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-sm ${
                  isActive
                    ? 'text-slate-50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 -bottom-[11px] h-0.5 bg-blue-500"
                  />
                )}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2.5 shrink-0">
          {user ? (
            <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-[#111827] px-2.5 py-1.5">
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={userLabel}
                  referrerPolicy="no-referrer"
                  className="h-5 w-5 rounded-full object-cover shrink-0"
                />
              ) : (
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-blue-600/20 text-[10px] font-semibold text-blue-300 shrink-0">
                  {initials}
                </span>
              )}
              <span className="hidden sm:inline text-xs font-medium text-slate-200 max-w-[110px] truncate">
                {isSyncingAccount ? 'Syncing...' : userLabel}
              </span>
              <button
                type="button"
                onClick={onSignOut}
                aria-label="Sign out"
                title="Sign out"
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium text-slate-400 hover:bg-slate-800 hover:text-slate-100 transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden lg:inline">Sign Out</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onOpenSignIn}
              aria-label="Sign in with Google"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#111827] px-3 py-2 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-800 hover:text-white whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              <LogIn className="h-3.5 w-3.5 text-blue-400" aria-hidden="true" />
              <span>Sign In</span>
            </button>
          )}

          <button
            type="button"
            onClick={onAnalyzePair}
            disabled={isAnalyzing}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3.5 sm:px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-500 disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
          >
            {isAnalyzing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{isAnalyzing ? 'Analyzing...' : 'Analyze Pair'}</span>
          </button>
        </div>
      </div>

      {/* Mobile navigation strip kept compact to preserve <=15% sticky height */}
      <nav
        aria-label="Mobile navigation"
        className="flex md:hidden items-center justify-between gap-0.5 border-t border-slate-800/80 px-2 py-1 overflow-x-auto"
      >
        {NAV_ITEMS.map((item) => {
          const isActive = activeSection === item.id;
          const label =
            item.id === 'positions' && openCount > 0
              ? `${item.label} (${openCount})`
              : item.label;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectSection(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`px-2 py-1 text-[11px] sm:text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isActive
                  ? 'bg-slate-800 text-slate-50'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          );
        })}
      </nav>
    </header>
  );
}
