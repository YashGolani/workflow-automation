import { Component, type ReactNode } from "react";

type ErrorBoundaryProps = { children?: ReactNode };
type ErrorBoundaryState = { hasError: boolean; message: string };

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : "Unexpected UI error.",
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="error-boundary">
          <div className="panel error-boundary-card">
            <p className="eyebrow">APPLICATION RECOVERY</p>
            <h2>Something went wrong in the interface</h2>
            <p className="subheading">{this.state.message}</p>
            <button
              type="button"
              className="button primary"
              onClick={() => window.location.reload()}
            >
              Reload workspace
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
