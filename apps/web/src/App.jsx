import { lazy, Suspense } from "react";
import { Loader2 } from "lucide-react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import {
  ProtectedRoute,
  PublicOnlyRoute
} from "@/components/auth/route-guards.jsx";
import { AppShell } from "@/components/layout/app-shell.jsx";
import { PLACEHOLDER_MODULE_ITEMS } from "@/components/layout/nav-items.js";
import { AuthProvider } from "@/context/auth-provider.jsx";
import { PwaStatusBanner } from "@/components/pwa/pwa-status-banner.jsx";
import { AppErrorBoundary } from "@/components/system/app-error-boundary.jsx";

const LoginPage = lazy(() =>
  import("@/pages/login-page.jsx").then((m) => ({ default: m.LoginPage }))
);
const RegisterPage = lazy(() =>
  import("@/pages/register-page.jsx").then((m) => ({ default: m.RegisterPage }))
);
const DashboardPage = lazy(() =>
  import("@/pages/dashboard-page.jsx").then((m) => ({ default: m.DashboardPage }))
);
const AccountsPage = lazy(() =>
  import("@/pages/accounts-page.jsx").then((m) => ({ default: m.AccountsPage }))
);
const TransactionsPage = lazy(() =>
  import("@/pages/transactions-page.jsx").then((m) => ({
    default: m.TransactionsPage
  }))
);
const IncomePage = lazy(() =>
  import("@/pages/income-page.jsx").then((m) => ({ default: m.IncomePage }))
);
const ExpensesPage = lazy(() =>
  import("@/pages/expenses-page.jsx").then((m) => ({ default: m.ExpensesPage }))
);
const BudgetsPage = lazy(() =>
  import("@/pages/budgets-page.jsx").then((m) => ({ default: m.BudgetsPage }))
);
const SavingsPage = lazy(() =>
  import("@/pages/savings-page.jsx").then((m) => ({ default: m.SavingsPage }))
);
const RecurringPage = lazy(() =>
  import("@/pages/recurring-page.jsx").then((m) => ({ default: m.RecurringPage }))
);
const AnalyticsPage = lazy(() =>
  import("@/pages/analytics-page.jsx").then((m) => ({ default: m.AnalyticsPage }))
);
const InvestmentsPage = lazy(() =>
  import("@/pages/investments-page.jsx").then((m) => ({
    default: m.InvestmentsPage
  }))
);
const LiabilitiesPage = lazy(() =>
  import("@/pages/liabilities-page.jsx").then((m) => ({
    default: m.LiabilitiesPage
  }))
);
const AssistantPage = lazy(() =>
  import("@/pages/assistant-page.jsx").then((m) => ({ default: m.AssistantPage }))
);
const SettingsPage = lazy(() =>
  import("@/pages/settings-page.jsx").then((m) => ({ default: m.SettingsPage }))
);
const ModulePage = lazy(() =>
  import("@/pages/module-page.jsx").then((m) => ({ default: m.ModulePage }))
);
const NotFoundPage = lazy(() =>
  import("@/pages/not-found-page.jsx").then((m) => ({ default: m.NotFoundPage }))
);

const IMPLEMENTED_MODULE_PAGES = {
  accounts: AccountsPage,
  budgets: BudgetsPage,
  savings: SavingsPage,
  recurring: RecurringPage,
  analytics: AnalyticsPage,
  investments: InvestmentsPage,
  liabilities: LiabilitiesPage,
  assistant: AssistantPage,
  settings: SettingsPage,
  transactions: TransactionsPage,
  income: IncomePage,
  expenses: ExpensesPage
};

function PageFallback() {
  return (
    <div className="flex min-h-[40vh] items-center justify-center gap-2 text-sm text-muted-foreground">
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
      Loading view...
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppErrorBoundary>
          <Suspense fallback={<PageFallback />}>
            <Routes>
              <Route element={<PublicOnlyRoute />}>
                <Route path="/login" element={<LoginPage />} />
                <Route path="/register" element={<RegisterPage />} />
              </Route>

              <Route element={<ProtectedRoute />}>
                <Route element={<AppShell />}>
                  <Route index element={<DashboardPage />} />
                  {PLACEHOLDER_MODULE_ITEMS.map((item) => {
                    const PageComponent = IMPLEMENTED_MODULE_PAGES[item.slug];
                    return (
                      <Route
                        key={item.slug}
                        path={item.href}
                        element={
                          PageComponent ? (
                            <PageComponent />
                          ) : (
                            <ModulePage item={item} />
                          )
                        }
                      />
                    );
                  })}
                  <Route path="*" element={<NotFoundPage />} />
                </Route>
              </Route>
            </Routes>
          </Suspense>
        </AppErrorBoundary>
        <PwaStatusBanner />
      </AuthProvider>
    </BrowserRouter>
  );
}
