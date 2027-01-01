import { formatPaiseToInr } from "@my-finance/shared";
import {
  Percent,
  PiggyBank,
  TrendingDown,
  TrendingUp,
  Wallet
} from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader
} from "@/components/ui/card";

export function SummaryCards({ summary, rangeLabel }) {
  const netBigInt = BigInt(summary.netSavingsPaise);
  const incomeBigInt = BigInt(summary.totalIncomePaise);
  const isNetNegative = netBigInt < 0n;

  const cards = [
    {
      key: "total-balance",
      label: "Total Balance",
      value: formatPaiseToInr(summary.totalBalancePaise),
      caption: `${summary.activeAccountCount} active account${summary.activeAccountCount === 1 ? "" : "s"} · Live`,
      icon: Wallet,
      iconClass: "bg-primary/10 text-primary",
      valueClass: "text-foreground"
    },
    {
      key: "total-income",
      label: "Total Income",
      value: formatPaiseToInr(summary.totalIncomePaise),
      caption: rangeLabel,
      icon: TrendingUp,
      iconClass: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400",
      valueClass: "text-emerald-700 dark:text-emerald-400"
    },
    {
      key: "total-expenses",
      label: "Total Expenses",
      value: formatPaiseToInr(summary.totalExpensePaise),
      caption: rangeLabel,
      icon: TrendingDown,
      iconClass: "bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-400",
      valueClass: "text-red-700 dark:text-red-400"
    },
    {
      key: "net-savings",
      label: "Net Savings",
      value: formatPaiseToInr(summary.netSavingsPaise),
      caption: "Income − Expenses",
      icon: PiggyBank,
      iconClass: isNetNegative
        ? "bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-400"
        : "bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-400",
      valueClass: isNetNegative ? "text-red-700 dark:text-red-400" : "text-foreground"
    },
    {
      key: "savings-rate",
      label: "Savings Rate",
      value: summary.savingsRateDisplay,
      caption:
        incomeBigInt === 0n ? "No income in period" : "Net savings ÷ Income",
      icon: Percent,
      iconClass: "bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-400",
      valueClass:
        incomeBigInt === 0n
          ? "text-muted-foreground"
          : isNetNegative
            ? "text-red-700 dark:text-red-400"
            : "text-foreground"
    }
  ];

  return (
    <section
      aria-label="Financial summary"
      className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5"
    >
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <Card key={card.key} className="transition-shadow hover:shadow-sm">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardDescription className="text-xs font-medium">
                {card.label}
              </CardDescription>
              <div
                className={`flex h-8 w-8 items-center justify-center rounded-lg ${card.iconClass}`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
              </div>
            </CardHeader>
            <CardContent className="space-y-1">
              <p
                className={`truncate text-xl font-semibold tracking-tight tabular-nums ${card.valueClass}`}
              >
                {card.value}
              </p>
              <p className="text-[11px] leading-snug text-muted-foreground">
                {card.caption}
              </p>
            </CardContent>
          </Card>
        );
      })}
    </section>
  );
}
