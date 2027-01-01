import { useEffect, useState } from "react";
import { API_ROUTES } from "@my-finance/shared";
import { CheckCircle2, Loader2, RefreshCw, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle
} from "@/components/ui/card";
import { fetchApiHealth } from "@/lib/api-client.js";
import { webEnv } from "@/lib/env.js";

export function ApiStatusCard() {
  const [state, setState] = useState({ status: "checking" });
  const [retryToken, setRetryToken] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    fetchApiHealth(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) {
          setState({ status: "connected", data });
        }
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          const message =
            error instanceof Error
              ? error.message
              : "Unable to reach the backend API.";
          setState({ status: "error", message });
        }
      });

    return () => controller.abort();
  }, [retryToken]);

  const handleRefresh = () => {
    setState({ status: "checking" });
    setRetryToken((prev) => prev + 1);
  };

  const isChecking = state.status === "checking";

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4 space-y-0">
        <div className="space-y-1.5">
          <CardTitle>Backend API Connection</CardTitle>
          <CardDescription className="min-w-0">
            Live health check against{" "}
            <code className="break-all rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
              {webEnv.apiUrl}
              {API_ROUTES.HEALTH}
            </code>
          </CardDescription>
        </div>
        <div className="flex items-center gap-2">
          {state.status === "checking" && (
            <Badge variant="secondary">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              Checking
            </Badge>
          )}
          {state.status === "connected" && (
            <Badge variant="success">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              Connected
            </Badge>
          )}
          {state.status === "error" && (
            <Badge variant="destructive">
              <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
              Offline
            </Badge>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            disabled={isChecking}
          >
            <RefreshCw
              className={isChecking ? "animate-spin" : undefined}
              aria-hidden="true"
            />
            Retry
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {state.status === "checking" && (
          <p className="text-sm text-muted-foreground">
            Contacting the Express backend health endpoint...
          </p>
        )}
        {state.status === "connected" && (
          <dl className="grid gap-4 rounded-lg border border-border bg-muted/30 p-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <dt className="text-xs font-medium text-muted-foreground">
                Service
              </dt>
              <dd className="mt-1 font-medium text-foreground">
                {state.data.service}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-muted-foreground">
                Status
              </dt>
              <dd className="mt-1 font-medium capitalize text-foreground">
                {state.data.status}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-muted-foreground">
                Environment
              </dt>
              <dd className="mt-1 font-medium capitalize text-foreground">
                {state.data.environment}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-muted-foreground">
                Version
              </dt>
              <dd className="mt-1 font-medium text-foreground">
                {state.data.version}
              </dd>
            </div>
          </dl>
        )}
        {state.status === "error" && (
          <div className="rounded-lg border border-red-200 bg-red-50/70 p-4 text-sm text-red-800 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-200">
            <p className="font-medium">Could not verify backend connectivity</p>
            <p className="mt-1 text-red-700 dark:text-red-300">{state.message}</p>
            <p className="mt-2 text-xs text-red-700 dark:text-red-300">
              Ensure the API server is running with{" "}
              <code className="rounded bg-red-100 px-1 py-0.5 font-mono dark:bg-red-900/60">
                pnpm dev:api
              </code>{" "}
              and that{" "}
              <code className="rounded bg-red-100 px-1 py-0.5 font-mono dark:bg-red-900/60">
                CORS_ORIGIN
              </code>{" "}
              allows this origin.
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
