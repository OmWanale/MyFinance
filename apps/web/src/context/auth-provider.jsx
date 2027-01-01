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
import { saveAndApplyTheme } from "@/lib/theme.js";

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [csrfToken, setCsrfToken] = useState(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();

    async function hydrateSession() {
      try {
        const currentUser = await fetchCurrentUser(controller.signal);
        if (controller.signal.aborted) return;

        const token = await fetchCsrfToken(controller.signal);
        if (controller.signal.aborted) return;

        setUser(currentUser);
        setCsrfToken(token);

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
      } catch {
        if (!controller.signal.aborted) {
          setUser(null);
          setCsrfToken(null);
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    }

    void hydrateSession();

    return () => controller.abort();
  }, []);

  const login = useCallback(async (credentials) => {
    const data = await loginUser(credentials);
    setUser(data.user);
    setCsrfToken(data.csrfToken);
    return data.user;
  }, []);

  const register = useCallback(async (payload) => {
    const data = await registerUser(payload);
    setUser(data.user);
    setCsrfToken(data.csrfToken);
    return data.user;
  }, []);

  const logout = useCallback(async () => {
    let activeToken = csrfToken;

    if (!activeToken) {
      activeToken = await fetchCsrfToken();
    }

    try {
      await logoutUser(activeToken);
    } catch (error) {
      // If the session is already gone/expired, still clear local auth state.
      if (error?.status !== 401) {
        throw error;
      }
    } finally {
      setUser(null);
      setCsrfToken(null);
    }
  }, [csrfToken]);

  const getCsrfToken = useCallback(async () => {
    if (csrfToken) return csrfToken;
    const token = await fetchCsrfToken();
    setCsrfToken(token);
    return token;
  }, [csrfToken]);

  const refreshUser = useCallback(async () => {
    const currentUser = await fetchCurrentUser();
    setUser(currentUser);
    return currentUser;
  }, []);

  const value = useMemo(
    () => ({
      user,
      csrfToken,
      isAuthenticated: Boolean(user),
      isLoading,
      login,
      register,
      logout,
      getCsrfToken,
      refreshUser
    }),
    [user, csrfToken, isLoading, login, register, logout, getCsrfToken, refreshUser]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
