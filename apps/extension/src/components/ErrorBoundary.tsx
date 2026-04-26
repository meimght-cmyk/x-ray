import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { hasError: false, error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[xray] uncaught render error', error, info);
  }

  reset = (): void => {
    this.setState({ hasError: false, error: null });
  };

  override render(): ReactNode {
    if (this.state.hasError) {
      return (
        <main className="app">
          <div className="error-state">
            <p>
              <strong>Something went wrong rendering this view.</strong>
            </p>
            <pre>{this.state.error?.message ?? 'Unknown error'}</pre>
            <p>
              Your local data is unaffected. Click <strong>Try again</strong> to re-render the
              page, or reload the browser tab.
            </p>
            <button type="button" className="btn" onClick={this.reset}>
              Try again
            </button>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}
