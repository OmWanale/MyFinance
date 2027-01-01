import { useEffect, useMemo, useRef, useState } from "react";
import {
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  TRANSACTION_TYPES,
  TRANSACTION_TYPE_LABELS,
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
import { useAuth } from "@/hooks/use-auth.js";
import {
  clearFormDraft,
  loadFormDraft,
  saveFormDraft
} from "@/lib/form-drafts.js";

function getTodayIso() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function TransactionFormFields({
  accounts,
  categories,
  transaction,
  initialType,
  lockType,
  onCancel,
  onSubmit
}) {
  const { user } = useAuth();
  const isEditing = Boolean(transaction);
  const draftKey = isEditing ? null : `tx_${initialType}`;
  const [initialDraft] = useState(() =>
    draftKey ? loadFormDraft(draftKey, { userId: user?.id }) : null
  );

  const [type, setType] = useState(
    transaction?.type ?? initialDraft?.type ?? initialType
  );
  const [amount, setAmount] = useState(
    transaction
      ? paiseToRupeesInput(transaction.amountPaise)
      : (initialDraft?.amount ?? "")
  );
  const [accountId, setAccountId] = useState(
    transaction?.accountId ??
      initialDraft?.accountId ??
      accounts.find((account) => !account.isArchived)?.id ??
      ""
  );
  const [toAccountId, setToAccountId] = useState(
    transaction?.toAccountId ?? initialDraft?.toAccountId ?? ""
  );
  const [categoryId, setCategoryId] = useState(
    transaction?.categoryId ?? initialDraft?.categoryId ?? ""
  );
  const [date, setDate] = useState(
    transaction?.date ?? initialDraft?.date ?? getTodayIso()
  );
  const [description, setDescription] = useState(
    transaction?.description ?? initialDraft?.description ?? ""
  );
  const [notes, setNotes] = useState(
    transaction?.notes ?? initialDraft?.notes ?? ""
  );
  const [paymentMethod, setPaymentMethod] = useState(
    transaction?.paymentMethod ?? initialDraft?.paymentMethod ?? "UPI"
  );
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);

  // Persist non-secret draft for new transactions so entered values survive
  // harmless remounts, route changes, or Android tab suspension.
  useEffect(() => {
    if (!draftKey) return;
    if (!amount && !description && !notes) return;
    saveFormDraft(
      draftKey,
      { type, amount, accountId, toAccountId, categoryId, date, description, notes, paymentMethod },
      { userId: user?.id }
    );
  }, [draftKey, user?.id, type, amount, accountId, toAccountId, categoryId, date, description, notes, paymentMethod]);

  const selectableAccounts = useMemo(
    () =>
      accounts.filter(
        (account) =>
          !account.isArchived ||
          account.id === transaction?.accountId ||
          account.id === transaction?.toAccountId
      ),
    [accounts, transaction]
  );

  const selectableCategories = useMemo(
    () =>
      categories.filter(
        (category) =>
          category.type === type &&
          (!category.isArchived || category.id === transaction?.categoryId)
      ),
    [categories, type, transaction]
  );

  const handleTypeChange = (nextType) => {
    setType(nextType);
    setCategoryId("");
    setToAccountId("");
    setError("");
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submittingRef.current) return;
    setError("");

    let amountPaise;
    try {
      amountPaise = rupeesToPaiseString(amount, { allowZero: false });
    } catch (conversionError) {
      setError(conversionError.message);
      return;
    }

    if (!accountId) {
      setError(
        type === "TRANSFER"
          ? "Please select a source account."
          : "Please select an account."
      );
      return;
    }

    if (type === "TRANSFER") {
      if (!toAccountId) {
        setError("Please select a destination account.");
        return;
      }
      if (toAccountId === accountId) {
        setError("Source and destination accounts must be different.");
        return;
      }
    } else if (!categoryId) {
      setError("Please select a category.");
      return;
    }

    if (!description.trim()) {
      setError("Description is required.");
      return;
    }

    const payload = {
      type,
      amountPaise,
      accountId,
      toAccountId: type === "TRANSFER" ? toAccountId : null,
      categoryId: type === "TRANSFER" ? null : categoryId,
      date,
      description: description.trim(),
      notes: notes.trim() ? notes.trim() : null,
      paymentMethod
    };

    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      await onSubmit(payload);
      if (draftKey) clearFormDraft(draftKey, { userId: user?.id });
      onCancel();
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "Unable to save transaction."
      );
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {isEditing
            ? "Edit transaction"
            : `Add ${TRANSACTION_TYPE_LABELS[type].toLowerCase()}`}
        </DialogTitle>
        <DialogDescription>
          {type === "TRANSFER"
            ? "Transfers move money between accounts atomically and never count as income or expense."
            : "All monetary values are validated and stored as integer paise."}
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

        {!lockType && (
          <div className="grid grid-cols-3 gap-2 rounded-lg bg-muted p-1">
            {TRANSACTION_TYPES.map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => handleTypeChange(option)}
                disabled={isSubmitting}
                className={
                  type === option
                    ? "rounded-md bg-card px-3 py-1.5 text-xs font-semibold text-foreground shadow-xs"
                    : "rounded-md px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
                }
              >
                {TRANSACTION_TYPE_LABELS[option]}
              </button>
            ))}
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="tx-amount">Amount (₹)</Label>
            <Input
              id="tx-amount"
              inputMode="decimal"
              placeholder="0.00"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              disabled={isSubmitting}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="tx-date">Date</Label>
            <Input
              id="tx-date"
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
              disabled={isSubmitting}
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="tx-account">
              {type === "TRANSFER" ? "From account" : "Account"}
            </Label>
            <Select
              id="tx-account"
              value={accountId}
              onChange={(event) => setAccountId(event.target.value)}
              disabled={isSubmitting}
            >
              <option value="">Select account</option>
              {selectableAccounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                  {account.isArchived ? " (Archived)" : ""}
                </option>
              ))}
            </Select>
          </div>

          {type === "TRANSFER" ? (
            <div className="space-y-1.5">
              <Label htmlFor="tx-to-account">To account</Label>
              <Select
                id="tx-to-account"
                value={toAccountId}
                onChange={(event) => setToAccountId(event.target.value)}
                disabled={isSubmitting}
              >
                <option value="">Select destination</option>
                {selectableAccounts
                  .filter((account) => account.id !== accountId)
                  .map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.name}
                      {account.isArchived ? " (Archived)" : ""}
                    </option>
                  ))}
              </Select>
            </div>
          ) : (
            <div className="space-y-1.5">
              <Label htmlFor="tx-category">Category</Label>
              <Select
                id="tx-category"
                value={categoryId}
                onChange={(event) => setCategoryId(event.target.value)}
                disabled={isSubmitting}
              >
                <option value="">Select category</option>
                {selectableCategories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                    {category.isArchived ? " (Archived)" : ""}
                  </option>
                ))}
              </Select>
            </div>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="tx-description">Description</Label>
            <Input
              id="tx-description"
              placeholder={
                type === "TRANSFER"
                  ? "e.g. Monthly savings transfer"
                  : "e.g. Groceries or Monthly Salary"
              }
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              disabled={isSubmitting}
              maxLength={200}
            />
          </div>

          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="tx-payment-method">Payment method</Label>
            <Select
              id="tx-payment-method"
              value={paymentMethod}
              onChange={(event) => setPaymentMethod(event.target.value)}
              disabled={isSubmitting}
            >
              {PAYMENT_METHODS.map((method) => (
                <option key={method} value={method}>
                  {PAYMENT_METHOD_LABELS[method]}
                </option>
              ))}
            </Select>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="tx-notes">Notes (optional)</Label>
          <Textarea
            id="tx-notes"
            placeholder="Add any extra context..."
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            disabled={isSubmitting}
            maxLength={1000}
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
            {isEditing ? "Save changes" : "Save transaction"}
          </Button>
        </DialogFooter>
      </form>
    </>
  );
}

export function TransactionFormDialog({
  open,
  onOpenChange,
  accounts,
  categories,
  transaction = null,
  initialType = "EXPENSE",
  lockType = false,
  onSubmit
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        {open && (
          <TransactionFormFields
            key={transaction?.id ?? `new-${initialType}`}
            accounts={accounts}
            categories={categories}
            transaction={transaction}
            initialType={initialType}
            lockType={lockType}
            onCancel={() => onOpenChange(false)}
            onSubmit={onSubmit}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
