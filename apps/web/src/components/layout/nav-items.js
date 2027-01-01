import {
  ArrowLeftRight,
  BarChart3,
  Bot,
  CreditCard,
  LayoutDashboard,
  LineChart,
  PiggyBank,
  Repeat,
  Settings,
  Target,
  TrendingDown,
  TrendingUp,
  Wallet
} from "lucide-react";

export const NAV_ITEMS = [
  {
    slug: "dashboard",
    label: "Dashboard",
    href: "/",
    description: "Live overview of balances, cash flow, budgets, and net worth.",
    icon: LayoutDashboard
  },
  {
    slug: "transactions",
    label: "Transactions",
    href: "/transactions",
    description: "Full ledger for income, expenses, and internal transfers.",
    icon: ArrowLeftRight
  },
  {
    slug: "income",
    label: "Income",
    href: "/income",
    description: "Track and manage income entries across your accounts.",
    icon: TrendingUp
  },
  {
    slug: "expenses",
    label: "Expenses",
    href: "/expenses",
    description: "Track, filter, and categorize everyday expenses.",
    icon: TrendingDown
  },
  {
    slug: "accounts",
    label: "Accounts",
    href: "/accounts",
    description: "Manage cash, bank, savings, and other accounts.",
    icon: Wallet
  },
  {
    slug: "budgets",
    label: "Budgets",
    href: "/budgets",
    description: "Plan spending limits and monitor budget status.",
    icon: Target
  },
  {
    slug: "savings",
    label: "Savings",
    href: "/savings",
    description: "Track earmarked savings goals and contribution history.",
    icon: PiggyBank
  },
  {
    slug: "recurring",
    label: "Recurring",
    href: "/recurring",
    description: "Scheduled repeating income and expenses.",
    icon: Repeat
  },
  {
    slug: "analytics",
    label: "Analytics",
    href: "/analytics",
    description: "Financial trends, category breakdowns, and CSV/print reports.",
    icon: BarChart3
  },
  {
    slug: "investments",
    label: "Investments",
    href: "/investments",
    description: "Manual investment portfolio valuations and asset allocation.",
    icon: LineChart
  },
  {
    slug: "liabilities",
    label: "Liabilities",
    href: "/liabilities",
    description: "Debts, loans, and repayment schedules.",
    icon: CreditCard
  },
  {
    slug: "assistant",
    label: "AI Assistant",
    href: "/assistant",
    description: "Personal finance Q&A grounded in verified records.",
    icon: Bot
  },
  {
    slug: "settings",
    label: "Settings",
    href: "/settings",
    description: "Profile, password, preferences, theme, and active sessions.",
    icon: Settings
  }
];

export const PLACEHOLDER_MODULE_ITEMS = NAV_ITEMS.filter(
  (item) => item.slug !== "dashboard"
);

export function getNavItemByPathname(pathname) {
  if (pathname === "/") {
    return NAV_ITEMS[0];
  }
  return NAV_ITEMS.find(
    (item) => item.href !== "/" && pathname.startsWith(item.href)
  );
}
