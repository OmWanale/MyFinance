import { useCallback, useEffect, useMemo, useState } from "react";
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
import { saveAndApplyTheme } from "@/lib/theme.js";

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

  const loadLocalSyncState = useCallback(async (userId) => {
    const db = await openUserDatabase(userId);
    const repos = createLocalRepositories(db, userId);
    const [pendingCount, failedOps, unresolvedConflicts, cursorMeta] = await Promise.all([
      repos.pendingOperations.countPending(),
      repos.pendingOperations.listByStatus(OPERATION_STATUSES.FAILED),
      repos.syncConflicts.listUnresolved(),
      repos.syncMetadata.get("global_pull_cursor")
    ]);
    setPendingSyncCount(pendingCount);
    setFailedSyncCount(failedOps.length);
    setConflicts(unresolvedConflicts);
    if (cursorMeta?.lastSyncedAt) {
      setLastSyncedAt(cursorMeta.lastSyncedAt);
    }
    return { db, repos, pendingCount, failedCount: failedOps.length, unresolvedConflicts };
  }, []);

  const initLocalDbForUser = useCallback(async (userId) => {
    try {
      await loadLocalSyncState(userId);
      tryRegisterBackgroundSync();
    } catch {
      // Never block authentication if IndexedDB is restricted in a browsing context.
    }
  }, [loadLocalSyncState]);

  const refreshPendingSyncCount = useCallback(async () => {
    try {
      if (!user?.id) {
        setPendingSyncCount(0);
        setConflicts([]);
        return 0;
      }
      const { pendingCount } = await loadLocalSyncState(user.id);
      return pendingCount;
    } catch {
      return 0;
    }
  }, [user, loadLocalSyncState]);

  const getCsrfToken = useCallback(async () => {
    if (csrfToken) return csrfToken;
    const token = await fetchCsrfToken();
    setCsrfToken(token);
    return token;
  }, [csrfToken]);

  const syncNow = useCallback(async (overrideUserId = null) => {
    const targetUserId = overrideUserId ?? user?.id;
    if (!targetUserId) return { skipped: true };
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setSyncStatus("idle");
      return { skipped: true, offline: true };
    }

    setSyncStatus("syncing");
    setSyncError("");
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
        setLastSyncedAt(result.syncedAt);
      }
      if (result.conflictCount > 0) {
        setSyncStatus("conflict");
      } else if (result.push?.failed > 0) {
        setSyncStatus("error");
        setSyncError(`${result.push.failed} operation(s) failed validation and were preserved locally.`);
      } else {
        setSyncStatus("synced");
        window.setTimeout(() => {
          setSyncStatus((prev) => (prev === "synced" ? "idle" : prev));
        }, 4000);
      }
      return result;
    } catch (error) {
      if (error?.status === 401) {
        // Session expired/revoked: stop syncing, close DB handle without deleting
        // unsynced local operations, and clear private in-memory auth state.
        abortUserSync(targetUserId);
        await closeActiveDatabase().catch(() => {});
        setUser(null);
        setCsrfToken(null);
        setPendingSyncCount(0);
        setFailedSyncCount(0);
        setConflicts([]);
        setSyncStatus("idle");
        setSyncError("");
        return { skipped: true, reason: "Session expired." };
      }
      setSyncStatus("error");
      setSyncError(error instanceof Error ? error.message : "Synchronization failed.");
      await loadLocalSyncState(targetUserId).catch(() => {});
      return { skipped: false, error };
    }
  }, [user, getCsrfToken, loadLocalSyncState]);

  const resolveConflict = useCallback(async (conflictId, choice) => {
    if (!user?.id) return;
    const db = await openUserDatabase(user.id);
    const repos = createLocalRepositories(db, user.id);
    await resolveSyncConflict(repos, conflictId, choice);
    await loadLocalSyncState(user.id);
    if (choice === "keep_local") {
      void syncNow(user.id);
    }
  }, [user, loadLocalSyncState, syncNow]);

  useEffect(() => {
    const controller = new AbortController();

    async function hydrateSession() {
      // Short-circuit offline startup: restore previously authenticated local
      // profile and open their isolated Dexie DB without calling /auth/me.
      if (isBrowserOffline()) {
        const cachedUser = loadOfflineSessionProfile();
        if (!controller.signal.aborted) {
          if (cachedUser) {
            setUser(cachedUser);
            setIsOfflineSession(true);
            void initLocalDbForUser(cachedUser.id);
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
        setUser(currentUser);
        setCsrfToken(token);
        setIsOfflineSession(false);
        void initLocalDbForUser(currentUser.id);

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
          // Network unreachable even though navigator.onLine reported true.
          const cachedUser = loadOfflineSessionProfile();
          if (cachedUser) {
            setUser(cachedUser);
            setCsrfToken(null);
            setIsOfflineSession(true);
            void initLocalDbForUser(cachedUser.id);
            return;
          }
        }
        // Genuine 401/403 or no cached session: require online login.
        if (error?.status === 401 || error?.status === 403) {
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

    return () => controller.abort();
  }, [initLocalDbForUser]);

  const login = useCallback(async (credentials) => {
    const data = await loginUser(credentials);
    saveOfflineSessionProfile(data.user);
    await initLocalDbForUser(data.user.id);
    setUser(data.user);
    setCsrfToken(data.csrfToken);
    setIsOfflineSession(false);
    return data.user;
  }, [initLocalDbForUser]);

  const register = useCallback(async (payload) => {
    const data = await registerUser(payload);
    saveOfflineSessionProfile(data.user);
    await initLocalDbForUser(data.user.id);
    setUser(data.user);
    setCsrfToken(data.csrfToken);
    setIsOfflineSession(false);
    return data.user;
  }, [initLocalDbForUser]);

  const logout = useCallback(async () => {
    try {
      if (!isBrowserOffline()) {
        let activeToken = csrfToken;
        if (!activeToken) {
          activeToken = await fetchCsrfToken();
        }
        await logoutUser(activeToken);
      }
    } catch (error) {
      // Allow explicit logout cleanly when offline, unreachable, or already 401.
      if (error?.status !== 401 && !isNetworkError(error)) {
        throw error;
      }
    } finally {
      // Cancel any in-flight sync for this user, clear offline profile metadata,
      // and close DB handle WITHOUT deleting unsynced pending offline operations.
      if (user?.id) abortUserSync(user.id);
      clearOfflineSessionProfile();
      await closeActiveDatabase().catch(() => {});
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
  }, [csrfToken, user]);

  // Subscribe to reactive Dexie sync queue / conflict events so counters update
  // immediately after every local mutation across all financial modules.
  useEffect(() => {
    if (!user?.id) return undefined;
    return subscribeSyncStateChange((detail) => {
      if (!detail?.userId || detail.userId === user.id) {
        if (detail?.kind === "op_enqueued") {
          tryRegisterBackgroundSync();
        }
        void loadLocalSyncState(user.id).catch(() => {});
      }
    });
  }, [user, loadLocalSyncState]);

  // Automatic foreground sync on launch, reconnect, tab visibility, and interval.
  useEffect(() => {
    if (!user?.id) return undefined;
    const onOnline = async () => {
      if (isOfflineSession) {
        try {
          const verifiedUser = await fetchCurrentUser();
          const token = await fetchCsrfToken();
          saveOfflineSessionProfile(verifiedUser);
          setUser(verifiedUser);
          setCsrfToken(token);
          setIsOfflineSession(false);
        } catch (err) {
          if (err?.status === 401) {
            abortUserSync(user.id);
            clearOfflineSessionProfile();
            await closeActiveDatabase().catch(() => {});
            setUser(null);
            setCsrfToken(null);
            setIsOfflineSession(false);
            return;
          }
          return;
        }
      }
      void syncNow(user.id);
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible" && navigator.onLine !== false) {
        void syncNow(user.id);
      }
    };
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisibility);
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible" && navigator.onLine !== false) {
        void syncNow(user.id);
      }
    }, 60_000);
    return () => {
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisibility);
      window.clearInterval(interval);
    };
  }, [user, isOfflineSession, syncNow]);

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
