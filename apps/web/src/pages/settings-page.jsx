import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, Loader2, ShieldAlert } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { useAuth } from "@/hooks/use-auth.js";
import { saveAndApplyTheme } from "@/lib/theme.js";
import { listAccounts } from "@/services/accounts-api.js";
import { listCategories } from "@/services/categories-api.js";
import {
  changePassword,
  getSettings,
  logoutAllSessions,
  updatePreferences,
  updateProfile
} from "@/services/settings-api.js";

export function SettingsPage() {
  const { user, getCsrfToken, logout, refreshUser, refreshPendingSyncCount } = useAuth();
  const navigate = useNavigate();

  const [name, setName] = useState(user?.name ?? "");
  const [prefs, setPrefs] = useState({
    currency: "INR",
    dateFormat: "YYYY-MM-DD",
    timezone: "Asia/Kolkata",
    theme: "light",
    defaultAccountId: "",
    defaultIncomeCategoryId: "",
    defaultExpenseCategoryId: "",
    trackingStartDate: "",
    notificationPrefs: { budgetWarnings: true, recurringReminders: true }
  });
  const [sessions, setSessions] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [curPassword, setCurPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [isOfflineSource, setIsOfflineSource] = useState(false);

  const [isLoading, setIsLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const userId = user?.id ?? null;

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      getSettings({ fallbackUser: userId ? { id: userId, name: user?.name ?? "", email: user?.email ?? "" } : null, signal: controller.signal }),
      listAccounts({ includeArchived: false, signal: controller.signal }),
      listCategories({ includeArchived: false, signal: controller.signal }).catch(() => [])
    ])
      .then(([sData, accData, catData]) => {
        if (controller.signal.aborted) return;
        setIsOfflineSource(sData.source === "local-indexeddb");
        setName(sData.profile.name);
        setPrefs({
          ...sData.preferences,
          defaultAccountId: sData.preferences.defaultAccountId ?? "",
          defaultIncomeCategoryId: sData.preferences.defaultIncomeCategoryId ?? "",
          defaultExpenseCategoryId: sData.preferences.defaultExpenseCategoryId ?? "",
          trackingStartDate: sData.preferences.trackingStartDate ?? "",
          notificationPrefs: sData.preferences.notificationPrefs ?? {
            budgetWarnings: true,
            recurringReminders: true
          }
        });
        saveAndApplyTheme(sData.preferences.theme);
        setSessions(sData.sessions);
        setAccounts(accData.items);
        setCategories(catData);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Failed to load settings.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });
    return () => controller.abort();
    // Only re-fetch settings when the authenticated user ID changes, never on
    // harmless profile object reference updates that would overwrite unsaved edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const flash = (msg) => {
    setError("");
    setMessage(msg);
  };

  const handleProfileSave = async (e) => {
    e.preventDefault();
    try {
      const token = await getCsrfToken();
      await updateProfile({ name }, token);
      await refreshUser?.();
      flash("Profile updated.");
    } catch (err) {
      setMessage("");
      setError(err instanceof Error ? err.message : "Failed to update profile.");
    }
  };

  const handlePrefsSave = async (e) => {
    e.preventDefault();
    try {
      const token = await getCsrfToken().catch(() => null);
      const res = await updatePreferences(
        {
          currency: prefs.currency,
          dateFormat: prefs.dateFormat,
          timezone: prefs.timezone,
          theme: prefs.theme,
          notificationPrefs: prefs.notificationPrefs,
          defaultAccountId: prefs.defaultAccountId || null,
          defaultIncomeCategoryId: prefs.defaultIncomeCategoryId || null,
          defaultExpenseCategoryId: prefs.defaultExpenseCategoryId || null,
          trackingStartDate: prefs.trackingStartDate || null
        },
        token
      );
      saveAndApplyTheme(prefs.theme);
      void refreshPendingSyncCount?.();
      if (res?.source === "local-indexeddb") {
        setIsOfflineSource(true);
        flash("Preferences saved locally and queued for sync.");
      } else {
        flash("Preferences saved.");
      }
    } catch (err) {
      setMessage("");
      setError(err instanceof Error ? err.message : "Failed to save preferences.");
    }
  };

  const handlePasswordChange = async (e) => {
    e.preventDefault();
    try {
      const token = await getCsrfToken();
      await changePassword({ currentPassword: curPassword, newPassword }, token);
      setCurPassword("");
      setNewPassword("");
      flash("Password updated and all other sessions revoked.");
    } catch (err) {
      setMessage("");
      setError(err instanceof Error ? err.message : "Password change failed.");
    }
  };

  const handleLogoutAll = async () => {
    try {
      const token = await getCsrfToken();
      await logoutAllSessions(token);
      await logout().catch(() => {});
      navigate("/login", { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to revoke sessions.");
    }
  };

  if (isLoading) {
    return (
      <Card><CardContent className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading settings...</CardContent></Card>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-2xl font-semibold tracking-tight text-foreground">Settings &amp; Personalization</h2>
          {isOfflineSource && <Badge variant="outline">Offline cache</Badge>}
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          Manage your profile, display preferences, theme, security, and active sessions. Integer-paise storage is always preserved.
        </p>
      </div>

      {message && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0" /> <span>{message}</span>
        </div>
      )}
      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-200">
          <AlertCircle className="h-4 w-4 shrink-0" /> <span>{error}</span>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Profile</CardTitle><CardDescription>Your account identity</CardDescription></CardHeader>
          <CardContent>
            <form onSubmit={handleProfileSave} className="space-y-4">
              <div className="space-y-1.5"><Label htmlFor="set-name">Full name</Label><Input id="set-name" value={name} onChange={(e) => setName(e.target.value)} /></div>
              <div className="space-y-1.5"><Label htmlFor="set-email">Email</Label><Input id="set-email" type="email" autoComplete="email" value={user?.email ?? ""} disabled /></div>
              <Button type="submit" disabled={isOfflineSource}>Save Profile</Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Change Password</CardTitle><CardDescription>{isOfflineSource ? "Requires internet connection" : "Protected with Argon2id hashing"}</CardDescription></CardHeader>
          <CardContent>
            <form onSubmit={handlePasswordChange} className="space-y-4">
              <div className="space-y-1.5"><Label htmlFor="cur-pw">Current password</Label><Input id="cur-pw" type="password" autoComplete="current-password" value={curPassword} onChange={(e) => setCurPassword(e.target.value)} disabled={isOfflineSource} /></div>
              <div className="space-y-1.5"><Label htmlFor="new-pw">New password</Label><Input id="new-pw" type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} disabled={isOfflineSource} /></div>
              <Button type="submit" disabled={isOfflineSource}>Update Password</Button>
            </form>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle>Preferences</CardTitle><CardDescription>Display formatting, theme, defaults, and reminders</CardDescription></CardHeader>
        <CardContent>
          <form onSubmit={handlePrefsSave} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="space-y-1.5"><Label htmlFor="pref-cur">Currency</Label><Select id="pref-cur" value={prefs.currency} onChange={(e) => setPrefs((p) => ({ ...p, currency: e.target.value }))}><option value="INR">INR (₹)</option></Select></div>
            <div className="space-y-1.5"><Label htmlFor="pref-date">Date format</Label><Select id="pref-date" value={prefs.dateFormat} onChange={(e) => setPrefs((p) => ({ ...p, dateFormat: e.target.value }))}><option value="YYYY-MM-DD">YYYY-MM-DD</option><option value="DD/MM/YYYY">DD/MM/YYYY</option><option value="DD MMM YYYY">DD MMM YYYY</option></Select></div>
            <div className="space-y-1.5"><Label htmlFor="pref-tz">Timezone</Label><Input id="pref-tz" value={prefs.timezone} onChange={(e) => setPrefs((p) => ({ ...p, timezone: e.target.value }))} /></div>
            <div className="space-y-1.5"><Label htmlFor="pref-theme">Theme</Label><Select id="pref-theme" value={prefs.theme} onChange={(e) => setPrefs((p) => ({ ...p, theme: e.target.value }))}><option value="light">Light (Default)</option><option value="dark">Dark</option><option value="system">System</option></Select></div>
            <div className="space-y-1.5"><Label htmlFor="pref-acc">Default account</Label><Select id="pref-acc" value={prefs.defaultAccountId} onChange={(e) => setPrefs((p) => ({ ...p, defaultAccountId: e.target.value }))}><option value="">None</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select></div>
            <div className="space-y-1.5"><Label htmlFor="pref-start">Tracking start date</Label><Input id="pref-start" type="date" value={prefs.trackingStartDate} onChange={(e) => setPrefs((p) => ({ ...p, trackingStartDate: e.target.value }))} /></div>
            <div className="space-y-1.5"><Label htmlFor="pref-inc">Default income category</Label><Select id="pref-inc" value={prefs.defaultIncomeCategoryId} onChange={(e) => setPrefs((p) => ({ ...p, defaultIncomeCategoryId: e.target.value }))}><option value="">None</option>{categories.filter((c) => c.type === "INCOME").map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></div>
            <div className="space-y-1.5"><Label htmlFor="pref-exp">Default expense category</Label><Select id="pref-exp" value={prefs.defaultExpenseCategoryId} onChange={(e) => setPrefs((p) => ({ ...p, defaultExpenseCategoryId: e.target.value }))}><option value="">None</option>{categories.filter((c) => c.type === "EXPENSE").map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></div>
            <div className="flex flex-col justify-end gap-2 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={Boolean(prefs.notificationPrefs?.budgetWarnings)} onChange={(e) => setPrefs((p) => ({ ...p, notificationPrefs: { ...p.notificationPrefs, budgetWarnings: e.target.checked } }))} />
                Budget near-limit warnings
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={Boolean(prefs.notificationPrefs?.recurringReminders)} onChange={(e) => setPrefs((p) => ({ ...p, notificationPrefs: { ...p.notificationPrefs, recurringReminders: e.target.checked } }))} />
                Recurring reminders
              </label>
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <Button type="submit">Save Preferences</Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
          <div><CardTitle>Active Sessions</CardTitle><CardDescription>Signed-in browsers and devices</CardDescription></div>
          <Button variant="destructive" size="sm" onClick={handleLogoutAll} disabled={isOfflineSource}>
            <ShieldAlert className="h-4 w-4" /> Logout All Sessions
          </Button>
        </CardHeader>
        <CardContent>
          <ul className="divide-y divide-border text-sm">
            {sessions.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="min-w-0">
                  <p className="truncate font-medium">{s.userAgent || "Unknown device"}</p>
                  <p className="text-xs text-muted-foreground">IP: {s.ipAddress || "—"} · Last active: {String(s.lastActiveAt).slice(0, 19).replace("T", " ")}</p>
                </div>
                {s.isCurrent && <Badge variant="success">Current</Badge>}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
