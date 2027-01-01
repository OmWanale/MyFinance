import { ACCOUNT_TYPE_LABELS, formatPaiseToInr } from "@my-finance/shared";
import { ArrowUpRight, Wallet } from "lucide-react";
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

export function AccountsOverviewCard({ accounts, summary }) {
  return (
    <Card className="flex min-w-0 flex-col overflow-hidden">
      <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0 pb-3">
        <div>
          <CardTitle>Accounts</CardTitle>
          <CardDescription>
            {summary.activeAccountCount} active
            {summary.archivedAccountCount > 0
              ? ` · ${summary.archivedAccountCount} archived (excluded from total)`
              : ""}
          </CardDescription>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link to="/accounts">
            Manage
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </Button>
      </CardHeader>
      <CardContent className="flex-1">
        {accounts.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border bg-muted/20 px-4 py-10 text-center">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <Wallet className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-medium text-foreground">
                No accounts yet
              </p>
              <p className="max-w-xs text-xs text-muted-foreground">
                Create a cash, bank, or savings account to track balances.
              </p>
            </div>
            <Button asChild size="sm" variant="outline">
              <Link to="/accounts">Create Account</Link>
            </Button>
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {accounts.map((account) => (
              <li
                key={account.id}
                className={
                  account.isArchived
                    ? "flex items-center justify-between gap-3 py-3 opacity-65"
                    : "flex items-center justify-between gap-3 py-3"
                }
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">
                    {account.name}
                  </p>
                  <div className="mt-1 flex items-center gap-1.5">
                    <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                      {ACCOUNT_TYPE_LABELS[account.type]}
                    </Badge>
                    <Badge
                      variant={account.isArchived ? "secondary" : "success"}
                      className="px-1.5 py-0 text-[10px]"
                    >
                      {account.isArchived ? "Archived" : "Active"}
                    </Badge>
                  </div>
                </div>
                <p className="shrink-0 text-sm font-semibold tabular-nums text-foreground">
                  {formatPaiseToInr(account.currentBalancePaise)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
