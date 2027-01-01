import { useRef, useState } from "react";
import {
  ACCOUNT_TYPES,
  ACCOUNT_TYPE_LABELS,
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

function AccountFormFields({ account, onCancel, onSubmit }) {
  const isEditing = Boolean(account);
  const [name, setName] = useState(account?.name ?? "");
  const [type, setType] = useState(account?.type ?? "BANK");
  const [openingBalance, setOpeningBalance] = useState(
    account ? paiseToRupeesInput(account.openingBalancePaise) : "0"
  );
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submittingRef.current) return;
    setError("");

    const trimmedName = name.trim();
    if (!trimmedName) {
      setError("Account name is required.");
      return;
    }

    let openingBalancePaise;
    try {
      openingBalancePaise = rupeesToPaiseString(openingBalance || "0", {
        allowZero: true
      });
    } catch (conversionError) {
      setError(conversionError.message);
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      await onSubmit({
        name: trimmedName,
        type,
        openingBalancePaise
      });
      onCancel();
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "Unable to save account."
      );
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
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

      <div className="space-y-2">
        <Label htmlFor="account-name">Account name</Label>
        <Input
          id="account-name"
          placeholder="e.g. Primary Checking"
          value={name}
          onChange={(event) => setName(event.target.value)}
          disabled={isSubmitting}
          maxLength={80}
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="account-type">Account type</Label>
        <Select
          id="account-type"
          value={type}
          onChange={(event) => setType(event.target.value)}
          disabled={isSubmitting}
        >
          {ACCOUNT_TYPES.map((option) => (
            <option key={option} value={option}>
              {ACCOUNT_TYPE_LABELS[option]}
            </option>
          ))}
        </Select>
      </div>

      <div className="space-y-2">
        <Label htmlFor="account-opening-balance">Opening balance (₹)</Label>
        <Input
          id="account-opening-balance"
          inputMode="decimal"
          placeholder="0.00"
          value={openingBalance}
          onChange={(event) => setOpeningBalance(event.target.value)}
          disabled={isSubmitting}
        />
        <p className="text-xs text-muted-foreground">
          Stored precisely as integer paise in PostgreSQL.
        </p>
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
          {isEditing ? "Save changes" : "Create account"}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function AccountFormDialog({
  open,
  onOpenChange,
  account = null,
  onSubmit
}) {
  const isEditing = Boolean(account);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            {isEditing ? "Edit account" : "Create account"}
          </DialogTitle>
          <DialogDescription>
            {isEditing
              ? "Update account details. Current balance recalculates automatically."
              : "Add a cash, bank, savings, or other account to track balances."}
          </DialogDescription>
        </DialogHeader>

        {open && (
          <AccountFormFields
            key={account?.id ?? "new-account"}
            account={account}
            onCancel={() => onOpenChange(false)}
            onSubmit={onSubmit}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
