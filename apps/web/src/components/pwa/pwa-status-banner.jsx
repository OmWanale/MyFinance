import { useEffect, useRef, useState } from "react";
import { formatPaiseToInr } from "@my-finance/shared";
import { AlertTriangle, CheckCircle2, CloudOff, Loader2, RefreshCw, WifiOff, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from "@/components/ui/dialog";
import { useAuth } from "@/hooks/use-auth.js";
import { hasActiveFormDrafts } from "@/lib/form-drafts.js";
import { recordDiagnosticEvent } from "@/lib/reload-diagnostics.js";

function formatSyncTime(iso) {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

export function PwaStatusBanner() {
  const {
    isOfflineSession = false,
    pendingSyncCount = 0,
    failedSyncCount = 0,
    conflictCount = 0,
    conflicts = [],
    syncStatus = "idle",
    syncError = "",
    lastSyncedAt = null,
    syncNow,
    resolveConflict
  } = useAuth();
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== "undefined" ? !navigator.onLine : false
  );
  const [waitingWorker, setWaitingWorker] = useState(null);
  const [dismissedUpdate, setDismissedUpdate] = useState(false);
  const [conflictDialogOpen, setConflictDialogOpen] = useState(false);
  const refreshingRef = useRef(false);

  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  useEffect(() => {
    if (
      !import.meta.env.PROD ||
      typeof window === "undefined" ||
      !("serviceWorker" in navigator)
    ) {
      return undefined;
    }

    let isMounted = true;
    const handleControllerChange = () => {
      if (refreshingRef.current) {
        recordDiagnosticEvent("sw_manual_update_reload", "user_accepted");
        window.location.reload();
      } else {
        // Never force a reload while the user is actively using the app.
        recordDiagnosticEvent("sw_controllerchange_ignored", "active_session");
      }
    };

    navigator.serviceWorker.addEventListener(
      "controllerchange",
      handleControllerChange
    );

    navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then((registration) => {
        if (!isMounted) return;
        if (registration.waiting) {
          setWaitingWorker(registration.waiting);
          setDismissedUpdate(false);
        }

        registration.addEventListener("updatefound", () => {
          const newWorker = registration.installing;
          if (!newWorker) return;
          newWorker.addEventListener("statechange", () => {
            if (
              newWorker.state === "installed" &&
              navigator.serviceWorker.controller &&
              isMounted
            ) {
              setWaitingWorker(newWorker);
              setDismissedUpdate(false);
            }
          });
        });
      })
      .catch((error) => {
        console.warn("Service worker registration skipped:", error);
      });

    return () => {
      isMounted = false;
      navigator.serviceWorker.removeEventListener(
        "controllerchange",
        handleControllerChange
      );
    };
  }, []);

  const handleUpdate = () => {
    if (!waitingWorker) return;
    if (syncStatus === "syncing") {
      // Do not interrupt active synchronization writes.
      return;
    }
    if (hasActiveFormDrafts()) {
      const ok = window.confirm(
        "You have an active unsaved form draft. Updating will reload the page (drafts are kept in this tab when possible). Update now?"
      );
      if (!ok) return;
    }
    recordDiagnosticEvent("sw_update_clicked", "skip_waiting_sent");
    refreshingRef.current = true;
    waitingWorker.postMessage({ type: "SKIP_WAITING" });
  };

  const showUpdate = Boolean(waitingWorker) && !dismissedUpdate;
  const showPending = pendingSyncCount > 0;
  const showSyncing = syncStatus === "syncing";
  const showSyncedToast = syncStatus === "synced" && !isOffline && !showPending && !showConflicts;
  const showError = (syncStatus === "error" && Boolean(syncError)) || failedSyncCount > 0;
  const showConflicts = conflictCount > 0;
  const showRevalidating = isOfflineSession && !isOffline;

  if (!isOffline && !showRevalidating && !showUpdate && !showPending && !showSyncing && !showError && !showConflicts && !showSyncedToast) {
    return null;
  }

  return (
    <>
      <div
        aria-live="polite"
        className="no-print fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-40 flex flex-col gap-2 sm:inset-x-auto sm:right-4 sm:w-full sm:max-w-sm"
      >
        {isOffline && (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950 shadow-lg dark:border-amber-700/70 dark:bg-amber-950/90 dark:text-amber-100"
          >
            <WifiOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div className="min-w-0 leading-snug">
              <p className="font-medium">You&rsquo;re offline</p>
              <p>
                {pendingSyncCount > 0
                  ? `${pendingSyncCount} local change${pendingSyncCount === 1 ? "" : "s"} saved locally and waiting to sync.`
                  : "Changes are saved locally in IndexedDB and marked pending sync."}
              </p>
            </div>
          </div>
        )}

        {showRevalidating && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs text-amber-950 shadow-lg dark:border-amber-700/70 dark:bg-amber-950/90 dark:text-amber-100"
          >
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
            <span>Reconnecting to verify your server session&hellip;</span>
          </div>
        )}

        {showSyncedToast && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs text-emerald-950 shadow-lg dark:border-emerald-800 dark:bg-emerald-950/90 dark:text-emerald-100"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              Synced with server{lastSyncedAt ? ` · ${formatSyncTime(lastSyncedAt)}` : ""}.
            </span>
          </div>
        )}

        {showConflicts && (
          <div
            role="alert"
            className="flex items-center justify-between gap-2.5 rounded-xl border border-amber-400 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950 shadow-lg dark:border-amber-700 dark:bg-amber-950/90 dark:text-amber-100"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <p className="leading-snug">
                <strong className="tabular-nums">{conflictCount}</strong> sync
                conflict{conflictCount === 1 ? "" : "s"} need review.
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 shrink-0 px-2 text-xs"
              onClick={() => setConflictDialogOpen(true)}
            >
              Resolve
            </Button>
          </div>
        )}

        {!isOffline && (showPending || showSyncing || showError) && (
          <div
            role="status"
            className="flex items-center justify-between gap-2.5 rounded-xl border border-border bg-card px-3.5 py-2 text-xs text-card-foreground shadow-lg"
          >
            <div className="flex items-center gap-2 min-w-0">
              {showSyncing ? (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary" aria-hidden="true" />
              ) : (
                <CloudOff className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
              )}
              <div className="min-w-0 leading-snug">
                {showSyncing ? (
                  <p>Synchronizing changes...</p>
                ) : showError ? (
                  <p className="text-red-700 dark:text-red-400">
                    {syncError || `${failedSyncCount} operation${failedSyncCount === 1 ? "" : "s"} failed sync.`}
                  </p>
                ) : (
                  <p>
                    <strong className="tabular-nums">{pendingSyncCount}</strong> local
                    change{pendingSyncCount === 1 ? "" : "s"} pending sync.
                    {lastSyncedAt ? ` Last sync ${formatSyncTime(lastSyncedAt)}.` : ""}
                  </p>
                )}
              </div>
            </div>
            {syncNow && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={showSyncing}
                className="h-7 shrink-0 px-2 text-xs"
                onClick={() => void syncNow()}
              >
                <RefreshCw className={`h-3 w-3 ${showSyncing ? "animate-spin" : ""}`} aria-hidden="true" />
                {showError ? "Retry" : "Sync Now"}
              </Button>
            )}
          </div>
        )}

        {showUpdate && (
          <div
            role="status"
            className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card px-3.5 py-2.5 text-xs text-card-foreground shadow-lg"
          >
            <div className="min-w-0">
              <p className="font-medium text-foreground">Update available</p>
              <p className="text-muted-foreground">
                Reload when you&rsquo;re ready for the latest version.
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <Button
                type="button"
                size="sm"
                className="h-8 px-2.5 text-xs"
                onClick={handleUpdate}
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Update
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                aria-label="Dismiss update notification"
                onClick={() => setDismissedUpdate(true)}
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </div>
          </div>
        )}
      </div>

      <Dialog open={conflictDialogOpen} onOpenChange={setConflictDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Resolve Sync Conflicts</DialogTitle>
            <DialogDescription>
              Both local and server versions were preserved so no financial data is silently overwritten.
            </DialogDescription>
          </DialogHeader>
          <ul className="max-h-64 space-y-3 overflow-y-auto text-xs">
            {conflicts.map((c) => (
              <li key={c.conflictId} className="space-y-2 rounded-lg border border-border p-3">
                <p className="font-medium text-foreground">
                  {c.entityType} · {c.message}
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <div className="rounded bg-muted/50 p-2 space-y-0.5">
                    <p className="font-medium text-foreground">Local version</p>
                    <p className="truncate text-muted-foreground">
                      {c.localVersion?.name ?? c.localVersion?.description ?? c.localId}
                    </p>
                    {(c.localVersion?.amountPaise ?? c.localVersion?.currentValuePaise ?? c.localVersion?.outstandingPaise) && (
                      <p className="tabular-nums font-medium text-foreground">
                        {formatPaiseToInr(c.localVersion?.amountPaise ?? c.localVersion?.currentValuePaise ?? c.localVersion?.outstandingPaise)}
                      </p>
                    )}
                    {c.localVersion?.status && (
                      <p className="text-[11px] text-muted-foreground">Status: {c.localVersion.status}</p>
                    )}
                  </div>
                  <div className="rounded bg-muted/50 p-2 space-y-0.5">
                    <p className="font-medium text-foreground">Server version</p>
                    <p className="truncate text-muted-foreground">
                      {c.serverVersion?.name ?? c.serverVersion?.description ?? c.serverId}
                    </p>
                    {(c.serverVersion?.amountPaise ?? c.serverVersion?.currentValuePaise ?? c.serverVersion?.outstandingPaise) && (
                      <p className="tabular-nums font-medium text-foreground">
                        {formatPaiseToInr(c.serverVersion?.amountPaise ?? c.serverVersion?.currentValuePaise ?? c.serverVersion?.outstandingPaise)}
                      </p>
                    )}
                    {c.serverVersion?.status && (
                      <p className="text-[11px] text-muted-foreground">Status: {c.serverVersion.status}</p>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void resolveConflict?.(c.conflictId, "keep_local")}
                  >
                    Keep Local
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => void resolveConflict?.(c.conflictId, "keep_server")}
                  >
                    Keep Server
                  </Button>
                </div>
              </li>
            ))}
          </ul>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setConflictDialogOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
