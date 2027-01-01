import { getBudgetStatusMeta } from "@/lib/budget-helpers.js";
import { cn } from "@/lib/utils";

export function BudgetProgressBar({
  percent = 0,
  status = "ON_TRACK",
  label = "Budget spending progress",
  className
}) {
  const clamped = Math.min(100, Math.max(0, Number(percent) || 0));
  const meta = getBudgetStatusMeta(status);

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={clamped}
      className={cn("h-2.5 w-full overflow-hidden rounded-full bg-muted", className)}
    >
      <div
        className={cn(
          "h-full rounded-full transition-all duration-300",
          meta.barColorClass
        )}
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
}
