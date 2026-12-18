import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw, RotateCcw } from 'lucide-react';

export interface ErrorBoundaryProps {
  children: ReactNode;
  fallback?: ReactNode;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

/**
 * Top-level React error boundary preventing unhandled rendering errors
 * from blanking NIGHTCORE STUDIO, with recovery actions to reset or reload.
 */
export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  public state: ErrorBoundaryState = {
    hasError: false,
    error: null,
  };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      error,
    };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error('Nightcore Studio UI error boundary caught:', error, errorInfo);
  }

  private handleReset = () => {
    this.setState({ hasError: false, error: null });
    this.props.onReset?.();
  };

  private handleReload = () => {
    if (typeof window !== 'undefined' && typeof window.location?.reload === 'function') {
      window.location.reload();
    }
  };

  public render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    if (this.props.fallback) {
      return this.props.fallback;
    }

    const message =
      this.state.error?.message?.trim() ||
      'An unexpected error occurred while rendering the studio.';

    return (
      <div className="flex min-h-screen items-center justify-center bg-[#050811] px-4 py-10 text-[#F1F5F9]">
        <div
          role="alert"
          className="w-full max-w-lg rounded-2xl border border-[rgba(56,189,248,0.18)] bg-[#0B1222] p-6 shadow-[0_24px_64px_rgba(5,8,17,0.85)] sm:p-8"
        >
          <div className="flex items-start gap-4">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-amber-400/35 bg-amber-500/15 text-amber-300">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-mono-tech text-[11px] font-semibold uppercase tracking-widest text-[#22D3EE]">
                NIGHTCORE STUDIO · RECOVERY
              </p>
              <h1 className="font-display mt-1 text-xl font-bold tracking-tight text-[#F1F5F9]">
                Something went wrong
              </h1>
              <p className="mt-1.5 text-sm leading-relaxed text-[#94A3B8]">
                The studio hit an unexpected UI error. Your saved projects and
                library exports remain safely stored in local IndexedDB.
              </p>
            </div>
          </div>

          <div className="font-mono-tech mt-5 max-h-32 overflow-y-auto rounded-xl border border-[rgba(56,189,248,0.14)] bg-[#111B30] px-3.5 py-2.5 text-xs text-red-300">
            {message}
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={this.handleReset}
              className="inline-flex items-center gap-2 rounded-xl border border-[rgba(56,189,248,0.18)] bg-[#111B30] px-4 py-2.5 text-sm font-medium text-[#F1F5F9] transition hover:border-[#3B82F6]/60 hover:bg-[#111B30]/90"
            >
              <RotateCcw className="h-4 w-4 text-[#22D3EE]" />
              <span>Try Again</span>
            </button>

            <button
              type="button"
              onClick={this.handleReload}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#06B6D4] px-4 py-2.5 text-sm font-semibold text-[#F1F5F9] shadow-[0_0_20px_rgba(37,99,235,0.35)] transition hover:brightness-110"
            >
              <RefreshCw className="h-4 w-4" />
              <span>Reload Studio</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
