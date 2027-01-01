export const APP_NAME = "My Finance";

export const API_PREFIX = "/api/v1";

export const API_ROUTES = Object.freeze({
  HEALTH: `${API_PREFIX}/health`,
  AUTH_REGISTER: `${API_PREFIX}/auth/register`,
  AUTH_LOGIN: `${API_PREFIX}/auth/login`,
  AUTH_LOGOUT: `${API_PREFIX}/auth/logout`,
  AUTH_ME: `${API_PREFIX}/auth/me`,
  AUTH_CSRF: `${API_PREFIX}/auth/csrf`,
  ACCOUNTS: `${API_PREFIX}/accounts`,
  CATEGORIES: `${API_PREFIX}/categories`,
  TRANSACTIONS: `${API_PREFIX}/transactions`,
  DASHBOARD_OVERVIEW: `${API_PREFIX}/dashboard/overview`,
  BUDGETS: `${API_PREFIX}/budgets`,
  SAVINGS_GOALS: `${API_PREFIX}/savings-goals`,
  RECURRING: `${API_PREFIX}/recurring`,
  ANALYTICS_REPORT: `${API_PREFIX}/analytics/report`,
  ANALYTICS_EXPORT: `${API_PREFIX}/analytics/export.csv`,
  SETTINGS: `${API_PREFIX}/settings`,
  SETTINGS_PROFILE: `${API_PREFIX}/settings/profile`,
  SETTINGS_PASSWORD: `${API_PREFIX}/settings/password`,
  SETTINGS_PREFERENCES: `${API_PREFIX}/settings/preferences`,
  SETTINGS_LOGOUT_ALL: `${API_PREFIX}/settings/logout-all`,
  INVESTMENTS: `${API_PREFIX}/investments`,
  LIABILITIES: `${API_PREFIX}/liabilities`,
  NET_WORTH: `${API_PREFIX}/wealth/net-worth`,
  AI_STATUS: `${API_PREFIX}/assistant/status`,
  AI_CONVERSATIONS: `${API_PREFIX}/assistant/conversations`,
  AI_ASK: `${API_PREFIX}/assistant/ask`,
  SYNC_BATCH: `${API_PREFIX}/sync/transactions`,
  SYNC_PUSH: `${API_PREFIX}/sync/push`,
  SYNC_CHANGES: `${API_PREFIX}/sync/changes`
});

export const GOAL_STATUSES = Object.freeze(["ACTIVE", "COMPLETED", "ARCHIVED"]);
export const GOAL_STATUS_LABELS = Object.freeze({
  ACTIVE: "Active",
  COMPLETED: "Completed",
  ARCHIVED: "Archived"
});

export const GOAL_ENTRY_TYPES = Object.freeze(["CONTRIBUTION", "WITHDRAWAL"]);

export const RECURRING_FREQUENCIES = Object.freeze([
  "DAILY",
  "WEEKLY",
  "MONTHLY",
  "QUARTERLY",
  "YEARLY"
]);
export const RECURRING_FREQUENCY_LABELS = Object.freeze({
  DAILY: "Daily",
  WEEKLY: "Weekly",
  MONTHLY: "Monthly",
  QUARTERLY: "Quarterly",
  YEARLY: "Yearly"
});

export const RECURRING_STATUSES = Object.freeze([
  "ACTIVE",
  "PAUSED",
  "CANCELLED",
  "COMPLETED"
]);
export const RECURRING_STATUS_LABELS = Object.freeze({
  ACTIVE: "Active",
  PAUSED: "Paused",
  CANCELLED: "Cancelled",
  COMPLETED: "Completed"
});

export const BUDGET_PERIODS = Object.freeze([
  "WEEKLY",
  "MONTHLY",
  "QUARTERLY",
  "YEARLY",
  "CUSTOM"
]);

export const BUDGET_PERIOD_LABELS = Object.freeze({
  WEEKLY: "Weekly",
  MONTHLY: "Monthly",
  QUARTERLY: "Quarterly",
  YEARLY: "Yearly",
  CUSTOM: "Custom"
});

export const BUDGET_STATUSES = Object.freeze([
  "ON_TRACK",
  "NEAR_LIMIT",
  "EXCEEDED"
]);

export const BUDGET_STATUS_LABELS = Object.freeze({
  ON_TRACK: "On Track",
  NEAR_LIMIT: "Near Limit",
  EXCEEDED: "Exceeded"
});

export const DEFAULT_BUDGET_WARNING_THRESHOLD_BPS = 8000; // 80.0%

export const APP_TIMEZONE = "Asia/Kolkata";

export const DASHBOARD_PRESETS = Object.freeze([
  "this_month",
  "last_month",
  "last_3_months",
  "last_6_months",
  "this_year",
  "all_time",
  "custom"
]);

export const DASHBOARD_PRESET_LABELS = Object.freeze({
  this_month: "This month",
  last_month: "Last month",
  last_3_months: "Last 3 months",
  last_6_months: "Last 6 months",
  this_year: "This year",
  all_time: "All time",
  custom: "Custom"
});

export const CSRF_HEADER_NAME = "x-csrf-token";
export const SESSION_COOKIE_NAME = "mf_session";

export const ACCOUNT_TYPES = Object.freeze(["CASH", "BANK", "SAVINGS", "OTHER"]);
export const ACCOUNT_TYPE_LABELS = Object.freeze({
  CASH: "Cash",
  BANK: "Bank",
  SAVINGS: "Savings",
  OTHER: "Other"
});

export const CATEGORY_TYPES = Object.freeze(["INCOME", "EXPENSE"]);

export const TRANSACTION_TYPES = Object.freeze(["INCOME", "EXPENSE", "TRANSFER"]);
export const TRANSACTION_TYPE_LABELS = Object.freeze({
  INCOME: "Income",
  EXPENSE: "Expense",
  TRANSFER: "Transfer"
});

export const PAYMENT_METHODS = Object.freeze([
  "CASH",
  "UPI",
  "BANK_TRANSFER",
  "DEBIT_CARD",
  "CREDIT_CARD",
  "OTHER"
]);
export const PAYMENT_METHOD_LABELS = Object.freeze({
  CASH: "Cash",
  UPI: "UPI",
  BANK_TRANSFER: "Bank Transfer",
  DEBIT_CARD: "Debit Card",
  CREDIT_CARD: "Credit Card",
  OTHER: "Other"
});

export const DEFAULT_INCOME_CATEGORIES = Object.freeze([
  "Salary",
  "Freelance",
  "Business",
  "Bonus",
  "Gifts",
  "Other Income"
]);

export const DEFAULT_EXPENSE_CATEGORIES = Object.freeze([
  "Food",
  "Transport",
  "Shopping",
  "Education",
  "Rent",
  "Utilities",
  "Healthcare",
  "Entertainment",
  "Other Expenses"
]);

export const DEFAULT_API_PORT = 4000;
export const DEFAULT_WEB_ORIGIN = "http://localhost:5173";

/**
 * Monetary storage convention:
 * All monetary amounts are stored as integer paise (PostgreSQL BIGINT).
 * Never use floating-point arithmetic for financial values.
 */
export const CURRENCY_CODE = "INR";
export const CURRENCY_SYMBOL = "₹";
export const PAISE_PER_RUPEE = 100n;

export const APP_NAV_SLUGS = Object.freeze([
  "dashboard",
  "transactions",
  "income",
  "expenses",
  "accounts",
  "budgets",
  "savings",
  "analytics",
  "investments",
  "liabilities",
  "settings"
]);
