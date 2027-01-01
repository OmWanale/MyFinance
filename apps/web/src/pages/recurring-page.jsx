import { useCallback, useEffect, useState } from "react";
import {
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  RECURRING_FREQUENCIES,
  RECURRING_FREQUENCY_LABELS,
  RECURRING_STATUS_LABELS,
  formatPaiseToInr,
  getTodayInIst,
  paiseToRupeesInput,
  rupeesToPaiseString
} from "@my-finance/shared";
import {
  AlertCircle,
  Loader2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  SkipForward,
  Trash2
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle
} from "@/components/ui/card";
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
import { useAuth } from "@/hooks/use-auth.js";
import { listAccounts } from "@/services/accounts-api.js";
import { listCategories } from "@/services/categories-api.js";
import {
  cancelRecurringSchedule,
  createRecurringSchedule,
  listRecurringSchedules,
  processDueRecurring,
  skipRecurringOccurrence,
  updateRecurringSchedule
} from "@/services/planning-api.js";

function RecurringFormFields({ schedule, accounts, categories, onCancel, onSubmit }) {
  const [name, setName] = useState(schedule?.name ?? "");
  const [type, setType] = useState(schedule?.type ?? "EXPENSE");
  const [amount, setAmount] = useState(
    schedule ? paiseToRupeesInput(schedule.amountPaise) : ""
  );
  const [accountId, setAccountId] = useState(
    schedule?.accountId ?? accounts.find((a) => !a.isArchived)?.id ?? ""
  );
  const [categoryId, setCategoryId] = useState(schedule?.categoryId ?? "");
  const [description, setDescription] = useState(schedule?.description ?? "");
  const [frequency, setFrequency] = useState(schedule?.frequency ?? "MONTHLY");
  const [paymentMethod, setPaymentMethod] = useState(
    schedule?.paymentMethod ?? "BANK_TRANSFER"
  );
  const [startDate, setStartDate] = useState(
    schedule?.startDate ?? getTodayInIst()
  );
  const [endDate, setEndDate] = useState(schedule?.endDate ?? "");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const filteredCats = categories.filter((c) => c.type === type && !c.isArchived);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    if (!name.trim() || !description.trim() || !accountId || !categoryId) {
      setError("Name, description, account, and category are required.");
      return;
    }
    let amountPaise;
    try {
      amountPaise = rupeesToPaiseString(amount);
    } catch (err) {
      setError(err.message);
      return;
    }
    setIsSubmitting(true);
    try {
      await onSubmit(
        schedule
          ? {
              name: name.trim(),
              amountPaise,
              accountId,
              categoryId,
              description: description.trim(),
              frequency,
              paymentMethod,
              endDate: endDate || null
            }
          : {
              name: name.trim(),
              type,
              amountPaise,
              accountId,
              categoryId,
              description: description.trim(),
              frequency,
              paymentMethod,
              startDate,
              endDate: endDate || null
            }
      );
      onCancel();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save schedule.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-200">{error}</div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="rec-name">Schedule name</Label>
          <Input id="rec-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Monthly Rent" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="rec-type">Type</Label>
          <Select id="rec-type" value={type} disabled={Boolean(schedule)} onChange={(e) => { setType(e.target.value); setCategoryId(""); }}>
            <option value="EXPENSE">Expense</option>
            <option value="INCOME">Income</option>
          </Select>
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="rec-amt">Amount (₹)</Label>
          <Input id="rec-amt" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="15000" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="rec-freq">Frequency</Label>
          <Select id="rec-freq" value={frequency} onChange={(e) => setFrequency(e.target.value)}>
            {RECURRING_FREQUENCIES.map((f) => <option key={f} value={f}>{RECURRING_FREQUENCY_LABELS[f]}</option>)}
          </Select>
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="rec-acc">Account</Label>
          <Select id="rec-acc" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="">Select account</option>
            {accounts.filter((a) => !a.isArchived).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="rec-cat">Category</Label>
          <Select id="rec-cat" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">Select category</option>
            {filteredCats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="rec-desc">Transaction description</Label>
        <Input id="rec-desc" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. Apartment Rent" />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="rec-method">Method</Label>
          <Select id="rec-method" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
            {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{PAYMENT_METHOD_LABELS[m]}</option>)}
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="rec-start">Start date</Label>
          <Input id="rec-start" type="date" value={startDate} disabled={Boolean(schedule)} onChange={(e) => setStartDate(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="rec-end">End date (optional)</Label>
          <Input id="rec-end" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
        </div>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel} disabled={isSubmitting}>Cancel</Button>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting && <Loader2 className="animate-spin" aria-hidden="true" />}
          {schedule ? "Save changes" : "Create schedule"}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function RecurringPage() {
  const { getCsrfToken } = useAuth();
  const [schedules, setSchedules] = useState([]);
  const [summary, setSummary] = useState({ activeCount: 0, pausedCount: 0, cancelledCount: 0, dueCount: 0 });
  const [accounts, setAccounts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isProcessing, setIsProcessing] = useState(false);
  const [processMessage, setProcessMessage] = useState("");
  const [error, setError] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);

  const refresh = useCallback(async (signal) => {
    const [rec, acc, cats] = await Promise.all([
      listRecurringSchedules(signal),
      listAccounts({ includeArchived: true, signal }),
      listCategories({ includeArchived: true, signal })
    ]);
    if (signal?.aborted) return;
    setSchedules(rec.items);
    setSummary(rec.summary);
    setAccounts(acc.items);
    setCategories(cats);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      listRecurringSchedules(controller.signal),
      listAccounts({ includeArchived: true, signal: controller.signal }),
      listCategories({ includeArchived: true, signal: controller.signal })
    ])
      .then(([rec, acc, cats]) => {
        if (controller.signal.aborted) return;
        setSchedules(rec.items);
        setSummary(rec.summary);
        setAccounts(acc.items);
        setCategories(cats);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Failed to load recurring schedules.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });
    return () => controller.abort();
  }, []);

  const handleSave = async (payload) => {
    const token = await getCsrfToken();
    if (editing) await updateRecurringSchedule(editing.id, payload, token);
    else await createRecurringSchedule(payload, token);
    await refresh();
  };

  const handleProcessDue = async () => {
    setIsProcessing(true);
    setProcessMessage("");
    setError("");
    try {
      const token = await getCsrfToken();
      const result = await processDueRecurring(token);
      setProcessMessage(`Processed ${result.processedSchedules} due schedule(s): generated ${result.generatedCount} transaction(s), skipped ${result.skippedDuplicates} duplicate(s).`);
      if (result.errors?.length) setError(result.errors.map((e) => e.message).join(" | "));
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to process due schedules.");
    } finally {
      setIsProcessing(false);
    }
  };

  const handleAction = async (fn) => {
    setError("");
    try {
      const token = await getCsrfToken();
      await fn(token);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed.");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1">
          <h2 className="text-2xl font-semibold tracking-tight text-foreground">Recurring Transactions</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Schedule repeating income and expenses with idempotent generation and missed-occurrence catch-up.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button variant="outline" onClick={handleProcessDue} disabled={isProcessing}>
            <RefreshCw className={isProcessing ? "animate-spin" : undefined} aria-hidden="true" />
            Run Due ({summary.dueCount})
          </Button>
          <Button onClick={() => { setEditing(null); setFormOpen(true); }}>
            <Plus aria-hidden="true" /> New Schedule
          </Button>
        </div>
      </div>

      {processMessage && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-200">{processMessage}</div>
      )}
      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> <span>{error}</span>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <Card><CardHeader className="pb-2"><CardDescription>Active Schedules</CardDescription><CardTitle className="text-2xl tabular-nums">{summary.activeCount}</CardTitle></CardHeader></Card>
        <Card><CardHeader className="pb-2"><CardDescription>Due Now</CardDescription><CardTitle className="text-2xl tabular-nums text-amber-700 dark:text-amber-400">{summary.dueCount}</CardTitle></CardHeader></Card>
        <Card><CardHeader className="pb-2"><CardDescription>Paused</CardDescription><CardTitle className="text-2xl tabular-nums">{summary.pausedCount}</CardTitle></CardHeader></Card>
      </div>

      {isLoading ? (
        <Card><CardContent className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading schedules...</CardContent></Card>
      ) : schedules.length === 0 ? (
        <Card className="border-dashed"><CardHeader className="items-center text-center"><CardTitle>No recurring schedules</CardTitle><CardDescription>Add rent, salary, subscriptions, or bills to generate transactions safely when due.</CardDescription></CardHeader></Card>
      ) : (
        <div className="space-y-3">
          {schedules.map((s) => (
            <Card key={s.id} className={s.status === "CANCELLED" ? "opacity-65" : undefined}>
              <CardContent className="flex flex-wrap items-center justify-between gap-4 p-5">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-foreground">{s.name}</span>
                    <Badge variant={s.type === "INCOME" ? "success" : "destructive"}>{s.type}</Badge>
                    <Badge variant="outline">{RECURRING_FREQUENCY_LABELS[s.frequency]}</Badge>
                    <Badge variant={s.status === "ACTIVE" ? "success" : "secondary"}>{RECURRING_STATUS_LABELS[s.status]}</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {s.description} &middot; {s.account?.name} &middot; {s.category?.name}
                    {" · "}Next: <strong className="whitespace-nowrap text-foreground">{s.nextOccurrenceDate}</strong>
                    {s.lastOccurrenceDate ? ` · Last: ${s.lastOccurrenceDate}` : ""}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <span className={s.type === "INCOME" ? "text-base font-semibold tabular-nums text-emerald-700 dark:text-emerald-400" : "text-base font-semibold tabular-nums text-red-700 dark:text-red-400"}>
                    {s.type === "INCOME" ? "+" : "-"}
                    {formatPaiseToInr(s.amountPaise)}
                  </span>
                  {s.status === "ACTIVE" && (
                    <>
                      <Button variant="outline" size="sm" onClick={() => handleAction((t) => skipRecurringOccurrence(s.id, t))}>
                        <SkipForward className="h-3.5 w-3.5" /> Skip
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => handleAction((t) => updateRecurringSchedule(s.id, { status: "PAUSED" }, t))}>
                        <Pause className="h-3.5 w-3.5" /> Pause
                      </Button>
                    </>
                  )}
                  {s.status === "PAUSED" && (
                    <Button variant="outline" size="sm" onClick={() => handleAction((t) => updateRecurringSchedule(s.id, { status: "ACTIVE" }, t))}>
                      <Play className="h-3.5 w-3.5" /> Resume
                    </Button>
                  )}
                  {s.status !== "CANCELLED" && s.status !== "COMPLETED" && (
                    <Button variant="ghost" size="sm" aria-label={`Cancel ${s.name}`} onClick={() => handleAction((t) => cancelRecurringSchedule(s.id, t))}>
                      <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit recurring schedule" : "New recurring schedule"}</DialogTitle>
            <DialogDescription>Scheduled items are distinct from completed transactions until generated when due.</DialogDescription>
          </DialogHeader>
          {formOpen && (
            <RecurringFormFields key={editing?.id ?? "new-rec"} schedule={editing} accounts={accounts} categories={categories} onCancel={() => setFormOpen(false)} onSubmit={handleSave} />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
