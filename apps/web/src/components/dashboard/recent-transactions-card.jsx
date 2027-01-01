import {
  TRANSACTION_TYPE_LABELS,
  formatPaiseToInr
} from "@my-finance/shared";
import {
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  Receipt,
  TrendingDown,
  TrendingUp
} from "lucide-react";
import { Link } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle
} from "@/components/ui/card";

function getTransactionVisual(type) {
  if (type === "INCOME") {
    return {
      icon: TrendingUp,
      iconWrap: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400",
      badgeVariant: "success",
      amountClass: "text-emerald-700 dark:text-emerald-400",
      prefix: "+"
    };
  }
  if (type === "EXPENSE") {
    return {
      icon: TrendingDown,
      iconWrap: "bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-400",
      badgeVariant: "destructive",
      amountClass: "text-red-700 dark:text-red-400",
      prefix: "-"
    };
  }
  return {
    icon: ArrowLeftRight,
    iconWrap: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
    badgeVariant: "secondary",
    amountClass: "text-foreground",
    prefix: ""
  };
}

export function RecentTransactionsCard({ transactions, onSelectTransaction }) {
  return (
    <Card className="flex min-w-0 flex-col overflow-hidden">
      <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0 pb-3">
        <div>
          <CardTitle>Recent Transactions</CardTitle>
          <CardDescription>
            Latest activity across all accounts
          </CardDescription>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link to="/transactions">
            View all
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </Button>
      </CardHeader>
      <CardContent className="flex-1">
        {transactions.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border bg-muted/20 px-4 py-10 text-center">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <Receipt className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-medium text-foreground">
                No transactions yet
              </p>
              <p className="max-w-xs text-xs text-muted-foreground">
                Add your first income, expense, or transfer to see it appear
                here.
              </p>
            </div>
            <Button asChild size="sm" variant="outline">
              <Link to="/transactions">Record Transaction</Link>
            </Button>
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {transactions.map((tx) => {
              const visual = getTransactionVisual(tx.type);
              const Icon = visual.icon;
              return (
                <li key={tx.id}>
                  <button
                    type="button"
                    onClick={() => onSelectTransaction?.(tx)}
                    className="flex w-full min-w-0 items-center justify-between gap-3 rounded-lg px-2 py-3 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <div
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${visual.iconWrap}`}
                      >
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="truncate text-sm font-medium text-foreground">
                            {tx.description}
                          </span>
                          <Badge
                            variant={visual.badgeVariant}
                            className="px-1.5 py-0 text-[10px]"
                          >
                            {TRANSACTION_TYPE_LABELS[tx.type]}
                          </Badge>
                        </div>
                        <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
                          <span>{tx.date}</span>
                          <span>&middot;</span>
                          <span>
                            {tx.type === "TRANSFER"
                              ? "Internal Transfer"
                              : (tx.category?.name ?? "Uncategorized")}
                          </span>
                          <span>&middot;</span>
                          {tx.type === "TRANSFER" ? (
                            <span className="inline-flex items-center gap-1">
                              <span>{tx.account?.name ?? "Source"}</span>
                              <ArrowRight
                                className="h-3 w-3"
                                aria-hidden="true"
                              />
                              <span>{tx.toAccount?.name ?? "Destination"}</span>
                            </span>
                          ) : (
                            <span>{tx.account?.name ?? "Account"}</span>
                          )}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`shrink-0 text-sm font-semibold tabular-nums ${visual.amountClass}`}
                    >
                      {visual.prefix}
                      {formatPaiseToInr(tx.amountPaise)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
