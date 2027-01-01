import { useMemo, useRef, useState } from "react";
import {
  BUDGET_PERIODS,
  BUDGET_PERIOD_LABELS,
  DEFAULT_BUDGET_WARNING_THRESHOLD_BPS,
  computeBudgetEndDate,
  getTodayInIst,
  paiseToRupeesInput,
  rupeesToPaiseString
} from "@my-finance/shared";
import { AlertCircle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  percentInputToThresholdBps,
  thresholdBpsToPercentInput
} from "@/lib/budget-helpers.js";

function getDefaultMonthStart() {
  const today = getTodayInIst();
  return `${today.slice(0, 7)}-01`;
}

function BudgetFormFields({ budget, categories, onCancel, onSubmit }) {
  const isEditing = Boolean(budget);
  const defaultStart = getDefaultMonthStart();

  const [name, setName] = useState(budget?.name ?? "");
  const [amount, setAmount] = useState(
    budget ? paiseToRupeesInput(budget.amountPaise) : ""
  );
  const [period, setPeriod] = useState(budget?.period ?? "MONTHLY");
  const [startDate, setStartDate] = useState(budget?.startDate ?? defaultStart);
  const [endDate, setEndDate] = useState(
    budget?.endDate ?? computeBudgetEndDate("MONTHLY", defaultStart)
  );
  const [categoryId, setCategoryId] = useState(budget?.categoryId ?? "");
  const [warningPercent, setWarningPercent] = useState(
    thresholdBpsToPercentInput(
      budget?.warningThresholdBps ?? DEFAULT_BUDGET_WARNING_THRESHOLD_BPS
    )
  );
  const [description, setDescription] = useState(budget?.description ?? "");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);

  const expenseCategories = useMemo(
    () =>
      categories.filter(
        (category) =>
          category.type === "EXPENSE" &&
          (!category.isArchived || category.id === budget?.categoryId)
      ),
    [categories, budget]
  );

  const computedEndDate = useMemo(() => {
    if (!startDate) return "";
    if (period === "CUSTOM") return endDate;
    try {
      return computeBudgetEndDate(period, startDate, endDate);
    } catch {
      return "";
    }
  }, [period, startDate, endDate]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submittingRef.current) return;
    setError("");

    const trimmedName = name.trim();
    if (!trimmedName) {
      setError("Budget name is required.");
      return;
    }

    let amountPaise;
    try {
      amountPaise = rupeesToPaiseString(amount === "" ? "0" : amount, {
        allowZero: true
      });
    } catch (err) {
      setError(err.message);
      return;
    }

    let warningThresholdBps;
    try {
      warningThresholdBps = percentInputToThresholdBps(warningPercent);
    } catch (err) {
      setError(err.message);
      return;
    }

    if (!startDate) {
      setError("Start date is required.");
      return;
    }

    if (period === "CUSTOM") {
      if (!endDate) {
        setError("End date is required for custom date-range budgets.");
        return;
      }
      if (endDate < startDate) {
        setError("End date cannot be earlier than start date.");
        return;
      }
    }

    const payload = {
      name: trimmedName,
      amountPaise,
      period,
      startDate,
      endDate: period === "CUSTOM" ? endDate : computedEndDate,
      categoryId: categoryId || null,
      warningThresholdBps,
      description: description.trim() ? description.trim() : null
    };

    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      await onSubmit(payload);
      onCancel();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save budget.");
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>{isEditing ? "Edit budget" : "Create budget"}</DialogTitle>
        <DialogDescription>
          Track spending against an overall or category-specific limit. Only
          non-deleted expense transactions count toward budgets.
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="budget-name">Budget name</Label>
          <Input
            id="budget-name"
            placeholder="e.g. Monthly Groceries"
            value={name}
            onChange={(event) => setName(event.target.value)}
            disabled={isSubmitting}
            maxLength={100}
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="budget-amount">Budget amount (₹)</Label>
            <Input
              id="budget-amount"
              inputMode="decimal"
              placeholder="0.00"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              disabled={isSubmitting}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="budget-period">Period</Label>
            <Select
              id="budget-period"
              value={period}
              onChange={(event) => setPeriod(event.target.value)}
              disabled={isSubmitting}
            >
              {BUDGET_PERIODS.map((option) => (
                <option key={option} value={option}>
                  {BUDGET_PERIOD_LABELS[option]}
                </option>
              ))}
            </Select>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="budget-start-date">Start date</Label>
            <Input
              id="budget-start-date"
              type="date"
              value={startDate}
              onChange={(event) => setStartDate(event.target.value)}
              disabled={isSubmitting}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="budget-end-date">End date</Label>
            <Input
              id="budget-end-date"
              type="date"
              value={computedEndDate}
              onChange={(event) => setEndDate(event.target.value)}
              disabled={isSubmitting || period !== "CUSTOM"}
            />
            {period !== "CUSTOM" && (
              <p className="text-[11px] text-muted-foreground">
                Calculated automatically from period.
              </p>
            )}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="budget-category">Scope / Category</Label>
            <Select
              id="budget-category"
              value={categoryId}
              onChange={(event) => setCategoryId(event.target.value)}
              disabled={isSubmitting}
            >
              <option value="">All expenses (Overall budget)</option>
              {expenseCategories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                  {category.isArchived ? " (Archived)" : ""}
                </option>
              ))}
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="budget-threshold">Near-limit alert (%)</Label>
            <Input
              id="budget-threshold"
              type="number"
              min={1}
              max={100}
              value={warningPercent}
              onChange={(event) => setWarningPercent(event.target.value)}
              disabled={isSubmitting}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="budget-description">Description (optional)</Label>
          <Textarea
            id="budget-description"
            placeholder="Optional notes about this spending goal..."
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            disabled={isSubmitting}
            maxLength={500}
          />
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={onCancel}
            disabled={isSubmitting}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting && (
              <Loader2 className="animate-spin" aria-hidden="true" />
            )}
            {isEditing ? "Save changes" : "Create budget"}
          </Button>
        </DialogFooter>
      </form>
    </>
  );
}

export function BudgetFormDialog({
  open,
  onOpenChange,
  budget = null,
  categories,
  onSubmit
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        {open && (
          <BudgetFormFields
            key={budget?.id ?? "new-budget"}
            budget={budget}
            categories={categories}
            onCancel={() => onOpenChange(false)}
            onSubmit={onSubmit}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
