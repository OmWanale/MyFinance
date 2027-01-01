import {
  PAYMENT_METHOD_LABELS,
  TRANSACTION_TYPE_LABELS,
  formatPaiseToInr
} from "@my-finance/shared";
import { ArrowRight, Pencil, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

function getTypeBadgeVariant(type) {
  if (type === "INCOME") return "success";
  if (type === "EXPENSE") return "destructive";
  return "secondary";
}

function getAmountPresentation(tx) {
  const formatted = formatPaiseToInr(tx.amountPaise);
  if (tx.type === "INCOME") {
    return { text: `+${formatted}`, className: "text-emerald-700 dark:text-emerald-400" };
  }
  if (tx.type === "EXPENSE") {
    return { text: `-${formatted}`, className: "text-red-700 dark:text-red-400" };
  }
  return { text: formatted, className: "text-foreground" };
}

export function TransactionTable({
  transactions,
  onEdit,
  onDelete,
  showActions = true
}) {
  return (
    <div className="w-full overflow-x-auto rounded-xl border border-border bg-card">
      <table className="w-full min-w-[680px] border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-border bg-muted/40 text-xs font-medium text-muted-foreground">
            <th className="px-4 py-3">Date</th>
            <th className="px-4 py-3">Description</th>
            <th className="px-4 py-3">Type</th>
            <th className="px-4 py-3">Account / Transfer</th>
            <th className="px-4 py-3">Category</th>
            <th className="px-4 py-3">Method</th>
            <th className="px-4 py-3 text-right">Amount</th>
            {showActions && <th className="px-4 py-3 text-right">Actions</th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {transactions.map((tx) => {
            const amount = getAmountPresentation(tx);
            return (
              <tr
                key={tx.id}
                className="transition-colors hover:bg-muted/20"
              >
                <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">
                  {tx.date}
                </td>
                <td className="px-4 py-3">
                  <div className="font-medium text-foreground">
                    {tx.description}
                  </div>
                  {tx.notes && (
                    <div className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">
                      {tx.notes}
                    </div>
                  )}
                </td>
                <td className="whitespace-nowrap px-4 py-3">
                  <Badge variant={getTypeBadgeVariant(tx.type)}>
                    {TRANSACTION_TYPE_LABELS[tx.type]}
                  </Badge>
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-foreground">
                  {tx.type === "TRANSFER" ? (
                    <span className="inline-flex items-center gap-1.5">
                      <span>{tx.account?.name ?? "Source"}</span>
                      <ArrowRight
                        className="h-3.5 w-3.5 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <span>{tx.toAccount?.name ?? "Destination"}</span>
                    </span>
                  ) : (
                    <span>{tx.account?.name ?? "—"}</span>
                  )}
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">
                  {tx.type === "TRANSFER"
                    ? "Internal Transfer"
                    : (tx.category?.name ?? "—")}
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">
                  {PAYMENT_METHOD_LABELS[tx.paymentMethod] ?? tx.paymentMethod}
                </td>
                <td
                  className={`whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums ${amount.className}`}
                >
                  {amount.text}
                </td>
                {showActions && (
                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Edit ${tx.description}`}
                        onClick={() => onEdit(tx)}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Delete ${tx.description}`}
                        onClick={() => onDelete(tx)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    </div>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
