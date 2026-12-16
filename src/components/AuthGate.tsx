import { Loader2, ShieldCheck, X } from 'lucide-react';

interface AuthGateProps {
  onSignInGoogle: () => void;
  onContinueGuest: () => void;
  onCloseModal?: () => void;
  isSigningIn: boolean;
  authError: string | null;
  isModal?: boolean;
}

export function AuthGate({
  onSignInGoogle,
  onContinueGuest,
  onCloseModal,
  isSigningIn,
  authError,
  isModal = false,
}: AuthGateProps) {
  const card = (
    <div
      role={isModal ? 'dialog' : 'region'}
      aria-modal={isModal ? true : undefined}
      aria-labelledby="auth-gate-title"
      className="relative w-full max-w-md rounded-xl border border-slate-800 bg-[#111827] p-6 sm:p-7 shadow-2xl"
    >
      {isModal && onCloseModal && (
        <button
          type="button"
          onClick={onCloseModal}
          aria-label="Close sign in dialog"
          className="absolute right-4 top-4 rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      )}

      <div className="space-y-2">
        <div className="font-display text-lg font-bold tracking-tight text-slate-50">
          Studio FX
        </div>
        <h1
          id="auth-gate-title"
          className="font-display text-xl font-semibold text-slate-100"
        >
          {isModal ? 'Sign in to sync your account' : 'Sign in to your trading desk'}
        </h1>
        <p className="text-sm text-slate-400 leading-relaxed">
          Connect your Google account to save your paper equity, open positions, trade journal, and AI strategy mandate across devices.
        </p>
      </div>

      <ul className="mt-5 space-y-2.5 border-y border-slate-800/80 py-4 text-xs text-slate-300">
        <li className="flex items-start gap-2.5">
          <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
          <span>Private account sync for balances, positions, and closed trade logs</span>
        </li>
        <li className="flex items-start gap-2.5">
          <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
          <span>Live Spot FX, Gold (XAU/USD), and Deriv Synthetic Indices feeds</span>
        </li>
        <li className="flex items-start gap-2.5">
          <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
          <span>Price Action, Smart Money Concept, and Candlestick Pattern AI setups</span>
        </li>
      </ul>

      {authError && (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
        >
          {authError}
        </div>
      )}

      <div className="mt-5 space-y-2.5">
        <button
          type="button"
          onClick={onSignInGoogle}
          disabled={isSigningIn}
          className="w-full inline-flex items-center justify-center gap-2.5 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-500 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
        >
          {isSigningIn ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="currentColor"
                d="M21.35 11.1H12v2.98h5.35c-.24 1.4-1.64 4.1-5.35 4.1-3.22 0-5.84-2.66-5.84-5.95s2.62-5.95 5.84-5.95c1.83 0 3.06.78 3.76 1.45l2.56-2.47C16.68 3.7 14.55 2.75 12 2.75 6.89 2.75 2.75 6.89 2.75 12s4.14 9.25 9.25 9.25c5.34 0 8.88-3.75 8.88-9.03 0-.61-.07-1.08-.15-1.12z"
              />
            </svg>
          )}
          <span>{isSigningIn ? 'Signing in...' : 'Sign in with Google'}</span>
        </button>

        {!isModal && (
          <button
            type="button"
            onClick={onContinueGuest}
            disabled={isSigningIn}
            className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-4 py-2.5 text-sm font-medium text-slate-200 transition-colors hover:bg-slate-800 hover:text-white disabled:opacity-60 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            Continue in Guest Paper Mode
          </button>
        )}
      </div>

      <p className="mt-4 text-[11px] text-slate-500 text-center">
        Guest mode stores trades in this browser only. Sign in anytime to sync to the cloud.
      </p>
    </div>
  );

  if (isModal) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4">
        {card}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex items-center justify-center p-4 sm:p-6">
      {card}
    </div>
  );
}
