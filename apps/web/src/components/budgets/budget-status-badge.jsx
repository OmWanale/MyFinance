import { BUDGET_STATUS_LABELS } from "@my-finance/shared";
import { AlertTriangle, CheckCircle2, OctagonAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { getBudgetStatusMeta } from "@/lib/budget-helpers.js";
import { cn } from "@/lib/utils";

export function BudgetStatusBadge({ status, className }) {
  const meta = getBudgetStatusMeta(status);
  const Icon =
    status === "EXCEEDED"
      ? OctagonAlert
      : status === "NEAR_LIMIT"
        ? AlertTriangle
        : CheckCircle2;

  return (
    <Badge
      variant={meta.variant}
      className={cn(meta.badgeClass, className)}
    >
      <Icon className="h-3 w-3" aria-hidden="true" />
      <span>{BUDGET_STATUS_LABELS[status] ?? status}</span>
    </Badge>
  );
}
