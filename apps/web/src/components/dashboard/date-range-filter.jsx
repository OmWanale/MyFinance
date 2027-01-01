import {
  APP_TIMEZONE,
  DASHBOARD_PRESETS,
  DASHBOARD_PRESET_LABELS
} from "@my-finance/shared";
import { CalendarDays } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export function DateRangeFilter({
  preset,
  startDate,
  endDate,
  onPresetChange,
  onCustomChange,
  customError
}) {
  return (
    <div className="space-y-3 rounded-xl border border-border bg-card p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="group"
          aria-label="Dashboard date range"
          className="flex flex-wrap items-center gap-1.5"
        >
          {DASHBOARD_PRESETS.map((option) => {
            const isActive = preset === option;
            return (
              <Button
                key={option}
                type="button"
                size="sm"
                variant={isActive ? "default" : "ghost"}
                aria-pressed={isActive}
                onClick={() => onPresetChange(option)}
                className={cn(
                  "h-8 rounded-full px-3 text-xs",
                  !isActive && "text-muted-foreground hover:text-foreground"
                )}
              >
                {DASHBOARD_PRESET_LABELS[option]}
              </Button>
            );
          })}
        </div>
        <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{APP_TIMEZONE}</span>
        </div>
      </div>

      {preset === "custom" && (
        <div className="flex flex-col gap-2 border-t border-border pt-3 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="flex min-w-0 items-center gap-2">
            <label
              htmlFor="dashboard-start-date"
              className="w-10 shrink-0 text-xs font-medium text-muted-foreground sm:w-auto"
            >
              From
            </label>
            <Input
              id="dashboard-start-date"
              type="date"
              value={startDate}
              onChange={(event) =>
                onCustomChange({ startDate: event.target.value, endDate })
              }
              className="h-9 min-w-0 flex-1 text-xs sm:h-8 sm:w-auto sm:flex-none"
            />
          </div>
          <div className="flex min-w-0 items-center gap-2">
            <label
              htmlFor="dashboard-end-date"
              className="w-10 shrink-0 text-xs font-medium text-muted-foreground sm:w-auto"
            >
              To
            </label>
            <Input
              id="dashboard-end-date"
              type="date"
              value={endDate}
              onChange={(event) =>
                onCustomChange({ startDate, endDate: event.target.value })
              }
              className="h-9 min-w-0 flex-1 text-xs sm:h-8 sm:w-auto sm:flex-none"
            />
          </div>
          {customError && (
            <p role="alert" className="text-xs text-destructive">
              {customError}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
