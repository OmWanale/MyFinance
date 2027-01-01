import { Component } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { recordDiagnosticEvent } from "@/lib/reload-diagnostics.js";

/**
 * Prevents unexpected runtime errors in any lazy view or chart from blanking
 * out the entire React tree or causing Android Chrome to restart the tab.
 * Never logs financial data or credentials.
 */
export class AppErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      message:
        error instanceof Error
          ? error.message
          : "An unexpected interface error occurred."
    };
  }

  componentDidCatch(error) {
    recordDiagnosticEvent(
      "react_error_boundary",
      error instanceof Error ? error.name : "UnknownError"
    );
  }

  handleRecover = () => {
    this.setState({ hasError: false, message: "" });
  };

  handleReload = () => {
    recordDiagnosticEvent("manual_error_boundary_reload", "user_clicked");
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        role="alert"
        className="flex min-h-[50vh] flex-col items-center justify-center gap-4 px-6 py-12 text-center"
      >
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
          <AlertTriangle className="h-6 w-6" aria-hidden="true" />
        </div>
        <div className="max-w-md space-y-1.5">
          <h2 className="text-lg font-semibold text-foreground">
            Something went wrong in this view
          </h2>
          <p className="text-sm text-muted-foreground">
            Your saved local records and pending sync queue are safe in
            IndexedDB. Try recovering the view without reloading.
          </p>
          {this.state.message && (
            <p className="rounded-md bg-muted px-3 py-1.5 text-xs text-muted-foreground">
              {this.state.message}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button type="button" onClick={this.handleRecover}>
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            Try Again
          </Button>
          <Button type="button" variant="outline" onClick={this.handleReload}>
            Reload App
          </Button>
        </div>
      </div>
    );
  }
}
