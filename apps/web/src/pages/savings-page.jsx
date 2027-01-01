import { useCallback, useEffect, useState } from "react";
import {
  GOAL_STATUS_LABELS,
  formatPaiseToInr,
  getTodayInIst,
  paiseToRupeesInput,
  rupeesToPaiseString
} from "@my-finance/shared";
import {
  AlertCircle,
  Archive,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Pencil,
  PiggyBank,
  Plus,
  RotateCcw,
  Trash2
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";
import { ConfirmDialog } from "@/components/finance/confirm-dialog.jsx";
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
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/use-auth.js";
import { formatCompactInrTick, paiseToChartNumber } from "@/lib/dashboard-helpers.js";
import { listAccounts } from "@/services/accounts-api.js";
import {
  archiveSavingsGoal,
  createSavingsGoal,
  getSavingsGoal,
  listSavingsGoals,
  recordGoalEntry,
  updateSavingsGoal
} from "@/services/planning-api.js";

function statusVariant(status) {
  if (status === "COMPLETED") return "success";
  if (status === "ARCHIVED") return "secondary";
  return "outline";
}

function GoalFormFields({ goal, accounts, onCancel, onSubmit }) {
  const [name, setName] = useState(goal?.name ?? "");
  const [category, setCategory] = useState(goal?.category ?? "");
  const [targetAmount, setTargetAmount] = useState(
    goal ? paiseToRupeesInput(goal.targetAmountPaise) : ""
  );
  const [targetDate, setTargetDate] = useState(goal?.targetDate ?? "");
  const [linkedAccountId, setLinkedAccountId] = useState(
    goal?.linkedAccountId ?? ""
  );
  const [description, setDescription] = useState(goal?.description ?? "");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    if (!name.trim()) {
      setError("Goal name is required.");
      return;
    }
    let targetAmountPaise;
    try {
      targetAmountPaise = rupeesToPaiseString(targetAmount);
    } catch (err) {
      setError(err.message);
      return;
    }
    setIsSubmitting(true);
    try {
      await onSubmit({
        name: name.trim(),
        category: category.trim() || null,
        targetAmountPaise,
        targetDate: targetDate || null,
        linkedAccountId: linkedAccountId || null,
        description: description.trim() || null
      });
      onCancel();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save goal.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-200">
          {error}
        </div>
      )}
      <div className="space-y-1.5">
        <Label htmlFor="goal-name">Goal name</Label>
        <Input id="goal-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Emergency Fund" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="goal-target">Target amount (₹)</Label>
          <Input id="goal-target" inputMode="decimal" value={targetAmount} onChange={(e) => setTargetAmount(e.target.value)} placeholder="100000" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="goal-date">Target date</Label>
          <Input id="goal-date" type="date" value={targetDate} onChange={(e) => setTargetDate(e.target.value)} />
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="goal-cat">Category (optional)</Label>
          <Input id="goal-cat" value={category} onChange={(e) => setCategory(e.target.value)} placeholder="e.g. Safety Net" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="goal-account">Linked account (optional)</Label>
          <Select id="goal-account" value={linkedAccountId} onChange={(e) => setLinkedAccountId(e.target.value)}>
            <option value="">None (virtual earmark)</option>
            {accounts.filter((a) => !a.isArchived).map((a) => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </Select>
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="goal-desc">Description (optional)</Label>
        <Textarea id="goal-desc" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Notes about this goal..." />
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel} disabled={isSubmitting}>Cancel</Button>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting && <Loader2 className="animate-spin" aria-hidden="true" />}
          {goal ? "Save changes" : "Create goal"}
        </Button>
      </DialogFooter>
    </form>
  );
}

function GoalEntryFields({ goal, accounts, onCancel, onSubmit }) {
  const [type, setType] = useState("CONTRIBUTION");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(getTodayInIst());
  const [fromAccountId, setFromAccountId] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const otherAccounts = accounts.filter(
    (a) => !a.isArchived && a.id !== goal.linkedAccountId
  );

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    let amountPaise;
    try {
      amountPaise = rupeesToPaiseString(amount);
    } catch (err) {
      setError(err.message);
      return;
    }
    setIsSubmitting(true);
    try {
      await onSubmit({
        type,
        amountPaise,
        date,
        notes: notes.trim() || null,
        fromAccountId: fromAccountId || null
      });
      onCancel();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save entry.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-200">
          {error}
        </div>
      )}
      <div className="grid grid-cols-2 gap-2 rounded-lg bg-muted p-1">
        {["CONTRIBUTION", "WITHDRAWAL"].map((opt) => (
          <button
            key={opt}
            type="button"
            onClick={() => setType(opt)}
            className={type === opt ? "rounded-md bg-card px-3 py-1.5 text-xs font-semibold text-foreground shadow-xs" : "rounded-md px-3 py-1.5 text-xs text-muted-foreground"}
          >
            {opt === "CONTRIBUTION" ? "Contribution" : "Withdrawal"}
          </button>
        ))}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="entry-amt">Amount (₹)</Label>
          <Input id="entry-amt" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="5000" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="entry-date">Date</Label>
          <Input id="entry-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
      </div>
      {goal.linkedAccountId && otherAccounts.length > 0 && (
        <div className="space-y-1.5">
          <Label htmlFor="entry-transfer-acc">
            {type === "CONTRIBUTION" ? "Move money from account (optional)" : "Move money back to account (optional)"}
          </Label>
          <Select id="entry-transfer-acc" value={fromAccountId} onChange={(e) => setFromAccountId(e.target.value)}>
            <option value="">Earmark only (no bank transfer)</option>
            {otherAccounts.map((a) => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </Select>
        </div>
      )}
      <div className="space-y-1.5">
        <Label htmlFor="entry-notes">Notes (optional)</Label>
        <Input id="entry-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Monthly set-aside" />
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel} disabled={isSubmitting}>Cancel</Button>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting && <Loader2 className="animate-spin" aria-hidden="true" />}
          Record {type === "CONTRIBUTION" ? "Contribution" : "Withdrawal"}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function SavingsPage() {
  const { getCsrfToken } = useAuth();
  const [goals, setGoals] = useState([]);
  const [summary, setSummary] = useState({
    activeCount: 0,
    completedCount: 0,
    archivedCount: 0,
    totalTargetPaise: "0",
    totalSavedPaise: "0",
    totalRemainingPaise: "0"
  });
  const [accounts, setAccounts] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState(null);
  const [selectedGoal, setSelectedGoal] = useState(null);
  const [entryGoal, setEntryGoal] = useState(null);
  const [archivingGoal, setArchivingGoal] = useState(null);
  const [deletingGoal, setDeletingGoal] = useState(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async (signal) => {
    const [goalsData, accountsData] = await Promise.all([
      listSavingsGoals({ includeArchived: true, signal }),
      listAccounts({ includeArchived: true, signal })
    ]);
    if (signal?.aborted) return;
    setGoals(goalsData.items);
    setSummary(goalsData.summary);
    setAccounts(accountsData.items);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      listSavingsGoals({ includeArchived: true, signal: controller.signal }),
      listAccounts({ includeArchived: true, signal: controller.signal })
    ])
      .then(([goalsData, accountsData]) => {
        if (controller.signal.aborted) return;
        setGoals(goalsData.items);
        setSummary(goalsData.summary);
        setAccounts(accountsData.items);
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : "Failed to load savings goals.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });
    return () => controller.abort();
  }, []);

  const handleSaveGoal = async (payload) => {
    const token = await getCsrfToken();
    if (editingGoal) {
      await updateSavingsGoal(editingGoal.id, payload, token);
    } else {
      await createSavingsGoal(payload, token);
    }
    await refresh();
    if (selectedGoal && editingGoal?.id === selectedGoal.id) {
      setSelectedGoal(await getSavingsGoal(selectedGoal.id));
    }
  };

  const handleRecordEntry = async (payload) => {
    const token = await getCsrfToken();
    const updated = await recordGoalEntry(entryGoal.id, payload, token);
    await refresh();
    if (selectedGoal?.id === updated.id) setSelectedGoal(updated);
  };

  const handleStatusChange = async (goal, status) => {
    const token = await getCsrfToken();
    const updated = await updateSavingsGoal(goal.id, { status }, token);
    await refresh();
    if (selectedGoal?.id === updated.id) setSelectedGoal(updated);
  };

  const handleArchiveConfirm = async () => {
    setBusy(true);
    try {
      const token = await getCsrfToken();
      await archiveSavingsGoal(archivingGoal.id, token);
      setArchivingGoal(null);
      await refresh();
      if (selectedGoal?.id === archivingGoal.id) {
        setSelectedGoal(await getSavingsGoal(archivingGoal.id));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to archive goal.");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteConfirm = async () => {
    setBusy(true);
    try {
      const token = await getCsrfToken();
      await archiveSavingsGoal(deletingGoal.id, token, { permanent: true });
      if (selectedGoal?.id === deletingGoal.id) setSelectedGoal(null);
      setDeletingGoal(null);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete goal.");
    } finally {
      setBusy(false);
    }
  };

  if (selectedGoal) {
    const chartData = (selectedGoal.timeline ?? []).map((pt) => ({
      date: pt.date,
      cumulativeValue: paiseToChartNumber(pt.cumulativePaise),
      cumulativePaise: pt.cumulativePaise
    }));

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="outline" size="sm" onClick={() => setSelectedGoal(null)}>
            <ArrowLeft aria-hidden="true" /> Back to Goals
          </Button>
          <div className="flex flex-wrap items-center gap-2">
            {selectedGoal.status === "ACTIVE" && (
              <>
                <Button size="sm" variant="outline" onClick={() => setEntryGoal(selectedGoal)}>
                  <Plus aria-hidden="true" /> Contribution / Withdrawal
                </Button>
                <Button size="sm" onClick={() => handleStatusChange(selectedGoal, "COMPLETED")}>
                  <CheckCircle2 aria-hidden="true" /> Mark Completed
                </Button>
              </>
            )}
          </div>
        </div>

        <Card>
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <CardTitle className="text-xl">{selectedGoal.name}</CardTitle>
                <Badge variant={statusVariant(selectedGoal.status)}>
                  {GOAL_STATUS_LABELS[selectedGoal.status]}
                </Badge>
              </div>
              <CardDescription className="mt-1">
                {selectedGoal.category ?? "General"}
                {selectedGoal.targetDate ? ` · Target: ${selectedGoal.targetDate}` : ""}
                {selectedGoal.linkedAccount ? ` · Linked: ${selectedGoal.linkedAccount.name}` : " · Virtual earmark"}
              </CardDescription>
            </div>
            <div className="text-right tabular-nums">
              <p className="text-xs text-muted-foreground">Saved of {formatPaiseToInr(selectedGoal.targetAmountPaise)}</p>
              <p className="text-2xl font-semibold">{formatPaiseToInr(selectedGoal.savedAmountPaise)}</p>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <div role="progressbar" aria-valuenow={selectedGoal.progressBarPercent} aria-valuemin={0} aria-valuemax={100} className="h-3 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-emerald-600 transition-all" style={{ width: `${selectedGoal.progressBarPercent}%` }} />
            </div>
            <div className="flex justify-between text-xs text-muted-foreground tabular-nums">
              <span>{selectedGoal.percentageDisplay} completed</span>
              <span>{formatPaiseToInr(selectedGoal.remainingAmountPaise)} remaining</span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle>Progress Timeline</CardTitle>
          </CardHeader>
          <CardContent>
            {chartData.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">No contributions recorded yet.</p>
            ) : (
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--chart-grid)" />
                    <XAxis dataKey="date" tick={{ fontSize: 11, fill: "var(--chart-axis)" }} />
                    <YAxis tickFormatter={formatCompactInrTick} tick={{ fontSize: 11, fill: "var(--chart-axis)" }} width={56} />
                    <Tooltip formatter={(val, _name, props) => formatPaiseToInr(props.payload.cumulativePaise)} />
                    <Area type="monotone" dataKey="cumulativeValue" stroke="#059669" fill="#059669" fillOpacity={0.15} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle>Contribution History</CardTitle>
          </CardHeader>
          <CardContent>
            {selectedGoal.entries.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">No entries recorded yet.</p>
            ) : (
              <ul className="divide-y divide-border text-sm">
                {selectedGoal.entries.map((entry) => (
                  <li key={entry.id} className="flex items-center justify-between py-2.5">
                    <div>
                      <p className="font-medium text-foreground">
                        {entry.type === "CONTRIBUTION" ? "Contribution" : "Withdrawal"}
                        {entry.transactionId ? " · Bank transfer linked" : ""}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {entry.date}{entry.notes ? ` · ${entry.notes}` : ""}
                      </p>
                    </div>
                    <span className={entry.type === "CONTRIBUTION" ? "font-semibold tabular-nums text-emerald-700 dark:text-emerald-400" : "font-semibold tabular-nums text-red-700 dark:text-red-400"}>
                      {entry.type === "CONTRIBUTION" ? "+" : "-"}
                      {formatPaiseToInr(entry.amountPaise)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Dialog open={Boolean(entryGoal)} onOpenChange={(o) => !o && setEntryGoal(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Record Goal Entry</DialogTitle>
              <DialogDescription>Add a contribution or withdrawal for {selectedGoal.name}.</DialogDescription>
            </DialogHeader>
            {entryGoal && (
              <GoalEntryFields goal={entryGoal} accounts={accounts} onCancel={() => setEntryGoal(null)} onSubmit={handleRecordEntry} />
            )}
          </DialogContent>
        </Dialog>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-foreground">Savings Goals</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Track earmarked savings targets without double-counting account balances or inflating net worth.
          </p>
        </div>
        <Button onClick={() => { setEditingGoal(null); setFormOpen(true); }}>
          <Plus aria-hidden="true" /> New Goal
        </Button>
      </div>

      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card><CardHeader className="pb-2"><CardDescription>Total Earmarked</CardDescription><CardTitle className="text-xl tabular-nums text-emerald-700 dark:text-emerald-400">{formatPaiseToInr(summary.totalSavedPaise)}</CardTitle></CardHeader></Card>
        <Card><CardHeader className="pb-2"><CardDescription>Total Target</CardDescription><CardTitle className="text-xl tabular-nums">{formatPaiseToInr(summary.totalTargetPaise)}</CardTitle></CardHeader></Card>
        <Card><CardHeader className="pb-2"><CardDescription>Remaining</CardDescription><CardTitle className="text-xl tabular-nums">{formatPaiseToInr(summary.totalRemainingPaise)}</CardTitle></CardHeader></Card>
        <Card><CardHeader className="pb-2"><CardDescription>Active / Completed</CardDescription><CardTitle className="text-xl tabular-nums">{summary.activeCount} / {summary.completedCount}</CardTitle></CardHeader></Card>
      </div>

      {isLoading ? (
        <Card><CardContent className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading goals...</CardContent></Card>
      ) : goals.length === 0 ? (
        <Card className="border-dashed">
          <CardHeader className="items-center text-center">
            <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-full bg-muted text-muted-foreground"><PiggyBank className="h-5 w-5" /></div>
            <CardTitle>No savings goals yet</CardTitle>
            <CardDescription>Create an emergency fund, vacation, or purchase goal to track progress.</CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {goals.map((goal) => (
            <Card key={goal.id} className={goal.status === "ARCHIVED" ? "opacity-75" : undefined}>
              <CardHeader className="space-y-2 pb-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <CardTitle className="truncate">{goal.name}</CardTitle>
                    <CardDescription>{goal.category ?? "General"}{goal.targetDate ? ` · Due ${goal.targetDate}` : ""}</CardDescription>
                  </div>
                  <Badge variant={statusVariant(goal.status)}>{GOAL_STATUS_LABELS[goal.status]}</Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex items-baseline justify-between tabular-nums">
                  <span className="text-lg font-semibold">{formatPaiseToInr(goal.savedAmountPaise)}</span>
                  <span className="text-xs text-muted-foreground">of {formatPaiseToInr(goal.targetAmountPaise)}</span>
                </div>
                <div role="progressbar" aria-valuenow={goal.progressBarPercent} aria-valuemin={0} aria-valuemax={100} className="h-2.5 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-emerald-600" style={{ width: `${goal.progressBarPercent}%` }} />
                </div>
                <div className="flex justify-between text-xs text-muted-foreground tabular-nums">
                  <span>{formatPaiseToInr(goal.remainingAmountPaise)} left</span>
                  <span>{goal.percentageDisplay}</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 border-t border-border pt-3">
                  <Button variant="outline" size="sm" onClick={() => setSelectedGoal(goal)}>Details</Button>
                  {goal.status === "ACTIVE" && (
                    <Button variant="ghost" size="sm" onClick={() => setEntryGoal(goal)}>+ Entry</Button>
                  )}
                  <Button variant="ghost" size="sm" aria-label={`Edit ${goal.name}`} onClick={() => { setEditingGoal(goal); setFormOpen(true); }}><Pencil className="h-3.5 w-3.5" aria-hidden="true" /></Button>
                  {goal.status === "ARCHIVED" ? (
                    <>
                      <Button variant="ghost" size="sm" aria-label={`Restore ${goal.name}`} onClick={() => handleStatusChange(goal, "ACTIVE")}><RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /></Button>
                      <Button variant="ghost" size="sm" aria-label={`Delete ${goal.name}`} onClick={() => setDeletingGoal(goal)}><Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" /></Button>
                    </>
                  ) : (
                    <Button variant="ghost" size="sm" aria-label={`Archive ${goal.name}`} onClick={() => setArchivingGoal(goal)}><Archive className="h-3.5 w-3.5" aria-hidden="true" /></Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingGoal ? "Edit savings goal" : "Create savings goal"}</DialogTitle>
            <DialogDescription>Set a clear savings target and optional linked account.</DialogDescription>
          </DialogHeader>
          {formOpen && (
            <GoalFormFields key={editingGoal?.id ?? "new-goal"} goal={editingGoal} accounts={accounts} onCancel={() => setFormOpen(false)} onSubmit={handleSaveGoal} />
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(entryGoal) && !selectedGoal} onOpenChange={(o) => !o && setEntryGoal(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Record Goal Entry</DialogTitle>
            <DialogDescription>{entryGoal ? `Add a contribution or withdrawal for ${entryGoal.name}.` : ""}</DialogDescription>
          </DialogHeader>
          {entryGoal && (
            <GoalEntryFields goal={entryGoal} accounts={accounts} onCancel={() => setEntryGoal(null)} onSubmit={handleRecordEntry} />
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog open={Boolean(archivingGoal)} onOpenChange={(o) => !o && setArchivingGoal(null)} title="Archive savings goal?" description={archivingGoal ? `Archive "${archivingGoal.name}"? Account balances and transactions stay untouched.` : ""} confirmLabel="Archive" confirmVariant="default" isLoading={busy} onConfirm={handleArchiveConfirm} />
      <ConfirmDialog open={Boolean(deletingGoal)} onOpenChange={(o) => !o && setDeletingGoal(null)} title="Delete archived goal?" description={deletingGoal ? `Permanently delete "${deletingGoal.name}"? Linked bank transactions will remain untouched.` : ""} confirmLabel="Delete" isLoading={busy} onConfirm={handleDeleteConfirm} />
    </div>
  );
}
