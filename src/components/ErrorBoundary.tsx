import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Application error boundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex items-center justify-center p-6">
          <div className="w-full max-w-md rounded-xl border border-slate-800 bg-[#111827] p-6 space-y-4">
            <h1 className="font-display text-lg font-bold text-slate-50">
              Account Sync Error
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed">
              Unable to complete a database request. Please reload the workspace or sign in again.
            </p>
            <div className="rounded-lg border border-slate-800 bg-[#0B0F17] p-3 text-xs font-mono text-rose-300 break-all max-h-32 overflow-y-auto">
              {this.state.message}
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-500 transition-colors cursor-pointer"
            >
              Reload Desk
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
