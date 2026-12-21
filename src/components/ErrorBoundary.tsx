import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    let message = 'Something went wrong while loading Study.';
    try {
      const parsed = JSON.parse(error.message) as { error?: string; path?: string };
      if (parsed.error && parsed.error.includes('Quota exceeded')) {
        message = 'Daily cloud sync quota was reached. Your cached local data is safe and quota resets tomorrow.';
      } else if (parsed.error && parsed.error.toLowerCase().includes('permission')) {
        message = 'Access to that cloud record was denied. Please sign in with the owning Google account.';
      }
    } catch {
      if (error.message) message = error.message;
    }
    return { hasError: true, message };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Study ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-dvh flex items-center justify-center p-6 bg-[var(--canvas)] text-[var(--ink)]">
          <div className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6">
            <h1 className="font-display text-2xl font-semibold tracking-tight">Something interrupted Study</h1>
            <p className="mt-2 text-sm text-[var(--ink-muted)] leading-relaxed">{this.state.message}</p>
            <button
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                window.location.hash = '#/';
                window.location.reload();
              }}
              className="mt-6 min-h-[44px] w-full rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-medium text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] transition-colors cursor-pointer"
            >
              Reload Study
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
