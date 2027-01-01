import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { API_ROUTES } from "@my-finance/shared";
import { AuthContext } from "@/hooks/use-auth.js";
import {
  fetchCsrfToken,
  fetchCurrentUser,
  loginUser,
  logoutUser,
  registerUser,
  requestJson
} from "@/lib/api-client.js";
import { clearAllFormDraftsForUser } from "@/lib/form-drafts.js";
import {
  OPERATION_STATUSES,
  abortUserSync,
  closeActiveDatabase,
  createLocalRepositories,
  isBrowserOffline,
  isNetworkError,
  openUserDatabase,
  resolveSyncConflict,
  runBidirectionalSync,
  subscribeSyncStateChange,
  tryRegisterBackgroundSync
} from "@/lib/local-db/index.js";
import {
  clearOfflineSessionProfile,
  loadOfflineSessionProfile,
  saveOfflineSessionProfile
} from "@/lib/offline-session.js";
import { recordDiagnosticEvent } from "@/lib/reload-diagnostics.js";
import { saveAndApplyTheme } from "@/lib/theme.js";

const VISIBILITY_SYNC_COOLDOWN_MS = 15_000;
const LOCAL_WRITE_SYNC_DEBOUNCE_MS = 350;
const PERIODIC_SYNC_INTERVAL_MS = 90_000;

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [csrfToken, setCsrfToken] = useState(null);
  const [isOfflineSession, setIsOfflineSession] = useState(false);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [failedSyncCount, setFailedSyncCount] = useState(0);
  const [conflicts, setConflicts] = useState([]);
  const [syncStatus, setSyncStatus] = useState("idle");
  const [syncError, setSyncError] = useState("");
  const [lastSyncedAt, setLastSyncedAt] = useState(null);
  const [isLoading, setIsLoading] = useState(true);

  const userRef = useRef(user);
  const csrfTokenRef = useRef(csrfToken);
  const isOfflineSessionRef = useRef(isOfflineSession);
  const conflictsSigRef = useRef("");
  const lastAutoSyncMsRef = useRef(0);
  const debouncedSyncTimerRef = useRef(null);
  const syncedToastTimerRef = useRef(null);

  useEffect(() => {
    userRef.current = user;
  }, [user]);
  useEffect(() => {
    csrfTokenRef.current = csrfToken;
  }, [csrfToken]);
  useEffect(() => {
    isOfflineSessionRef.current = isOfflineSession;
  }, [isOfflineSession]);

  const loadLocalSyncState = useCallback(async (userId) => {
    const db = await openUserDatabase(userId);
    const repos = createLocalRepositories(db, userId);
    const [pendingCount, failedOps, unresolvedConflicts, cursorMeta] =
      await Promise.all([
        repos.pendingOperations.countPending(),
        repos.pendingOperations.listByStatus(OPERATION_STATUSES.FAILED),
        repos.syncConflicts.listUnresolved(),
        repos.syncMetadata.get("global_pull_cursor")
      ]);

    const nextConflictSig = unresolvedConflicts
      .map((c) => c.conflictId)
      .join(",");

    setPendingSyncCount((prev) => (prev === pendingCount ? prev : pendingCount));
    setFailedSyncCount((prev) =>
      prev === failedOps.length ? prev : failedOps.length
    );
    if (conflictsSigRef.current !== nextConflictSig) {
      conflictsSigRef.current = nextConflictSig;
      setConflicts(unresolvedConflicts);
    }
    if (cursorMeta?.lastSyncedAt) {
      setLastSyncedAt((prev) =>
        prev === cursorMeta.lastSyncedAt ? prev : cursorMeta.lastSyncedAt
      );
    }

    return {
      db,
      repos,
      pendingCount,
      failedCount: failedOps.length,
      unresolvedConflicts
    };
  }, []);

  const initLocalDbForUser = useCallback(
    async (userId) => {
      try {
        await loadLocalSyncState(userId);
        tryRegisterBackgroundSync();
      } catch {
        // Never block authentication if IndexedDB is restricted in a browsing context.
      }
    },
    [loadLocalSyncState]
  );

  const refreshPendingSyncCount = useCallback(async () => {
    try {
      const uid = userRef.current?.id;
      if (!uid) {
        setPendingSyncCount((prev) => (prev === 0 ? prev : 0));
        if (conflictsSigRef.current !== "") {
          conflictsSigRef.current = "";
          setConflicts([]);
        }
        return 0;
      }
      const { pendingCount } = await loadLocalSyncState(uid);
      return pendingCount;
    } catch {
      return 0;
    }
  }, [loadLocalSyncState]);

  const getCsrfToken = useCallback(async () => {
    if (csrfTokenRef.current) return csrfTokenRef.current;
    if (isBrowserOffline()) return null;
    const token = await fetchCsrfToken();
    csrfTokenRef.current = token;
    setCsrfToken(token);
    return token;
  }, []);

  const syncNow = useCallback(
    async (overrideUserId = null, options = {}) => {
      const silent = Boolean(options?.silent);
      const targetUserId = overrideUserId ?? userRef.current?.id;
      if (!targetUserId) return { skipped: true };
      if (isBrowserOffline()) {
        if (!silent) setSyncStatus((prev) => (prev === "idle" ? prev : "idle"));
        return { skipped: true, offline: true };
      }

      if (!silent) {
        setSyncStatus("syncing");
        setSyncError("");
      }

      try {
        const db = await openUserDatabase(targetUserId);
        const repos = createLocalRepositories(db, targetUserId);
        const result = await runBidirectionalSync(targetUserId, {
          repos,
          fetchJson: requestJson,
          getCsrfToken
        });
        await loadLocalSyncState(targetUserId);

        if (result.aborted) {
          return result;
        }
        if (result.syncedAt) {
          setLastSyncedAt((prev) =>
            prev === result.syncedAt ? prev : result.syncedAt
          );
        }

        const hadChanges =
          (result.push?.pushed ?? 0) > 0 || (result.pull?.applied ?? 0) > 0;

        if (result.conflictCount > 0) {
          setSyncStatus("conflict");
        } else if (result.push?.failed > 0) {
          setSyncStatus("error");
          setSyncError(
            `${result.push.failed} operation(s) failed validation and were preserved locally.`
          );
        } else if (!silent || hadChanges) {
          setSyncStatus("synced");
          setSyncError("");
          if (syncedToastTimerRef.current) {
            window.clearTimeout(syncedToastTimerRef.current);
          }
          syncedToastTimerRef.current = window.setTimeout(() => {
            setSyncStatus((prev) => (prev === "synced" ? "idle" : prev));
            syncedToastTimerRef.current = null;
          }, 3000);
        } else {
          setSyncStatus((prev) => (prev === "idle" ? prev : "idle"));
        }

        return result;
      } catch (error) {
        if (error?.status === 401) {
          recordDiagnosticEvent("sync_401_session_expired", silent ? "background" : "manual");
          // During background sync, NEVER unmount active forms or kick the user
          // to /login mid-entry. Preserve pending ops and mark session offline.
          abortUserSync(targetUserId);
          setCsrfToken(null);
          csrfTokenRef.current = null;
          setIsOfflineSession(true);
          setSyncStatus("error");
          setSyncError(
            "Server session expired. Your local entries are safe — reconnect and sign in again to sync."
          );
          return { skipped: true, reason: "Session expired." };
        }
        if (!silent || !isNetworkError(error)) {
          setSyncStatus("error");
          setSyncError(
            error instanceof Error ? error.message : "Synchronization failed."
          );
        }
        await loadLocalSyncState(targetUserId).catch(() => {});
        return { skipped: false, error };
      }
    },
    [getCsrfToken, loadLocalSyncState]
  );

  const scheduleBackgroundSync = useCallback(
    (userId) => {
      if (!userId || isBrowserOffline()) return;
      if (debouncedSyncTimerRef.current) {
        window.clearTimeout(debouncedSyncTimerRef.current);
      }
      debouncedSyncTimerRef.current = window.setTimeout(() => {
        debouncedSyncTimerRef.current = null;
        if (userRef.current?.id === userId && !isBrowserOffline()) {
          void syncNow(userId, { silent: true });
        }
      }, LOCAL_WRITE_SYNC_DEBOUNCE_MS);
    },
    [syncNow]
  );

  const resolveConflict = useCallback(
    async (conflictId, choice) => {
      const uid = userRef.current?.id;
      if (!uid) return;
      const db = await openUserDatabase(uid);
      const repos = createLocalRepositories(db, uid);
      await resolveSyncConflict(repos, conflictId, choice);
      await loadLocalSyncState(uid);
      if (choice === "keep_local") {
        void syncNow(uid, { silent: false });
      }
    },
    [loadLocalSyncState, syncNow]
  );

  useEffect(() => {
    const controller = new AbortController();

    async function hydrateSession() {
      // Short-circuit offline startup: restore previously authenticated local
      // profile and open their isolated Dexie DB without calling /auth/me.
      if (isBrowserOffline()) {
        const cachedUser = loadOfflineSessionProfile();
        if (!controller.signal.aborted) {
          if (cachedUser) {
            recordDiagnosticEvent("auth_offline_restore", "cached_profile");
            // Open per-user Dexie BEFORE clearing isLoading so mounted pages
            // never see getActiveLocalRepos() === null and fall back to slow network calls.
            await initLocalDbForUser(cachedUser.id);
            if (controller.signal.aborted) return;
            setUser(cachedUser);
            setIsOfflineSession(true);
          } else {
            setUser(null);
            setIsOfflineSession(false);
          }
          setCsrfToken(null);
          setIsLoading(false);
        }
        return;
      }

      try {
        const currentUser = await fetchCurrentUser(controller.signal);
        if (controller.signal.aborted) return;

        const token = await fetchCsrfToken(controller.signal);
        if (controller.signal.aborted) return;

        saveOfflineSessionProfile(currentUser);
        await initLocalDbForUser(currentUser.id);
        if (controller.signal.aborted) return;
        setUser(currentUser);
        setCsrfToken(token);
        setIsOfflineSession(false);

        requestJson(API_ROUTES.SETTINGS, {
          method: "GET",
          signal: controller.signal
        })
          .then((settingsData) => {
            if (!controller.signal.aborted && settingsData?.preferences?.theme) {
              saveAndApplyTheme(settingsData.preferences.theme);
            }
          })
          .catch(() => {
            // Non-blocking theme hydration
          });
      } catch (error) {
        if (controller.signal.aborted) return;
        if (isNetworkError(error)) {
          const cachedUser = loadOfflineSessionProfile();
          if (cachedUser) {
            recordDiagnosticEvent("auth_network_error_fallback", "cached_profile");
            await initLocalDbForUser(cachedUser.id);
            if (controller.signal.aborted) return;
            setUser(cachedUser);
            setCsrfToken(null);
            setIsOfflineSession(true);
            return;
          }
        }
        if (error?.status === 401 || error?.status === 403) {
          recordDiagnosticEvent("auth_hydrate_rejected", String(error.status));
          clearOfflineSessionProfile();
        }
        setUser(null);
        setCsrfToken(null);
        setIsOfflineSession(false);
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    }

    void hydrateSession();

    return () => {
      controller.abort();
      if (debouncedSyncTimerRef.current) {
        window.clearTimeout(debouncedSyncTimerRef.current);
      }
      if (syncedToastTimerRef.current) {
        window.clearTimeout(syncedToastTimerRef.current);
      }
    };
  }, [initLocalDbForUser]);

  const login = useCallback(
    async (credentials) => {
      const data = await loginUser(credentials);
      saveOfflineSessionProfile(data.user);
      await initLocalDbForUser(data.user.id);
      setUser(data.user);
      setCsrfToken(data.csrfToken);
      setIsOfflineSession(false);
      setSyncError("");
      setSyncStatus("idle");
      return data.user;
    },
    [initLocalDbForUser]
  );

  const register = useCallback(
    async (payload) => {
      const data = await registerUser(payload);
      saveOfflineSessionProfile(data.user);
      await initLocalDbForUser(data.user.id);
      setUser(data.user);
      setCsrfToken(data.csrfToken);
      setIsOfflineSession(false);
      setSyncError("");
      setSyncStatus("idle");
      return data.user;
    },
    [initLocalDbForUser]
  );

  const logout = useCallback(async () => {
    const uid = userRef.current?.id;
    try {
      if (!isBrowserOffline()) {
        let activeToken = csrfTokenRef.current;
        if (!activeToken) {
          activeToken = await fetchCsrfToken();
        }
        await logoutUser(activeToken);
      }
    } catch (error) {
      if (error?.status !== 401 && !isNetworkError(error)) {
        throw error;
      }
    } finally {
      if (debouncedSyncTimerRef.current) {
        window.clearTimeout(debouncedSyncTimerRef.current);
        debouncedSyncTimerRef.current = null;
      }
      if (uid) {
        abortUserSync(uid);
        clearAllFormDraftsForUser(uid);
      }
      recordDiagnosticEvent("auth_explicit_logout", "user_initiated");
      clearOfflineSessionProfile();
      await closeActiveDatabase().catch(() => {});
      conflictsSigRef.current = "";
      setUser(null);
      setCsrfToken(null);
      setIsOfflineSession(false);
      setPendingSyncCount(0);
      setFailedSyncCount(0);
      setConflicts([]);
      setSyncStatus("idle");
      setSyncError("");
      setLastSyncedAt(null);
    }
  }, []);

  // Reactive Dexie sync queue / conflict listener: updates counters immediately
  // and schedules a debounced silent background push when new ops are queued online.
  const activeUserId = user?.id ?? null;

  useEffect(() => {
    if (!activeUserId) return undefined;
    return subscribeSyncStateChange((detail) => {
      if (!detail?.userId || detail.userId === activeUserId) {
        if (detail?.kind === "op_enqueued") {
          tryRegisterBackgroundSync();
          if (!isBrowserOffline() && !isOfflineSessionRef.current) {
            scheduleBackgroundSync(activeUserId);
          }
        }
        void loadLocalSyncState(activeUserId).catch(() => {});
      }
    });
  }, [activeUserId, loadLocalSyncState, scheduleBackgroundSync]);

  // Automatic foreground sync on reconnect, cooled-down visibility return, and interval.
  // Depends strictly on primitive `activeUserId` so listeners stay stable across renders.
  useEffect(() => {
    if (!activeUserId) return undefined;

    const onOnline = async () => {
      if (isOfflineSessionRef.current) {
        try {
          const verifiedUser = await fetchCurrentUser();
          const token = await fetchCsrfToken();
          saveOfflineSessionProfile(verifiedUser);
          setUser(verifiedUser);
          setCsrfToken(token);
          setIsOfflineSession(false);
          setSyncError("");
        } catch (err) {
          if (err?.status === 401) {
            recordDiagnosticEvent("reconnect_401_expired", "preserved_local_state");
            setSyncStatus("error");
            setSyncError(
              "Server session expired. Your local entries are safe — please sign in again to sync."
            );
            return;
          }
          return;
        }
      }
      lastAutoSyncMsRef.current = Date.now();
      void syncNow(activeUserId, { silent: true });
    };

    const onVisibility = () => {
      if (document.visibilityState !== "visible" || isBrowserOffline()) return;
      const now = Date.now();
      if (now - lastAutoSyncMsRef.current < VISIBILITY_SYNC_COOLDOWN_MS) {
        return;
      }
      lastAutoSyncMsRef.current = now;
      void syncNow(activeUserId, { silent: true });
    };

    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisibility);
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible" && !isBrowserOffline()) {
        lastAutoSyncMsRef.current = Date.now();
        void syncNow(activeUserId, { silent: true });
      }
    }, PERIODIC_SYNC_INTERVAL_MS);

    return () => {
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisibility);
      window.clearInterval(interval);
    };
  }, [activeUserId, syncNow]);

  const refreshUser = useCallback(async () => {
    const currentUser = await fetchCurrentUser();
    saveOfflineSessionProfile(currentUser);
    setUser(currentUser);
    setIsOfflineSession(false);
    return currentUser;
  }, []);

  const value = useMemo(
    () => ({
      user,
      csrfToken,
      isAuthenticated: Boolean(user),
      isOfflineSession,
      isLoading,
      pendingSyncCount,
      failedSyncCount,
      conflictCount: conflicts.length,
      conflicts,
      syncStatus,
      syncError,
      lastSyncedAt,
      syncNow,
      resolveConflict,
      refreshPendingSyncCount,
      login,
      register,
      logout,
      getCsrfToken,
      refreshUser
    }),
    [
      user,
      csrfToken,
      isOfflineSession,
      isLoading,
      pendingSyncCount,
      failedSyncCount,
      conflicts,
      syncStatus,
      syncError,
      lastSyncedAt,
      syncNow,
      resolveConflict,
      refreshPendingSyncCount,
      login,
      register,
      logout,
      getCsrfToken,
      refreshUser
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
