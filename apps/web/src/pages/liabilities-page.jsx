import { useCallback, useEffect, useRef, useState } from "react";
import {
  formatPaiseToInr,
  getTodayInIst,
  rupeesToPaiseString
} from "@my-finance/shared";
import { AlertCircle, CreditCard, Loader2, Plus } from "lucide-react";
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
import {
  createLiability,
  listLiabilities,
  recordLiabilityPayment
} from "@/services/liabilities-api.js";

const LIB_TYPES = [
  ["LOAN", "Loan"],
  ["CREDIT_CARD", "Credit Card"],
  ["PERSONAL_DEBT", "Personal Debt"],
  ["EDUCATION_LOAN", "Education Loan"],
  ["VEHICLE_LOAN", "Vehicle Loan"],
  ["OTHER", "Other"]
];

const LIB_LABELS = Object.fromEntries(LIB_TYPES);

export function LiabilitiesPage() {
  const { refreshPendingSyncCount } = useAuth();
  const [data, setData] = useState({ items: [], summary: { activeCount: 0, totalPrincipalPaise: "0", totalOutstandingPaise: "0", totalRepaidPaise: "0" } });
  const [accounts, setAccounts] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [payTarget, setPayTarget] = useState(null);

  const [name, setName] = useState("");
  const [type, setType] = useState("LOAN");
  const [principal, setPrincipal] = useState("");
  const [outstanding, setOutstanding] = useState("");
  const [ratePercent, setRatePercent] = useState("9");
  const [rateType, setRateType] = useState("FIXED");
  const [dueDay, setDueDay] = useState("5");
  const [startDate, setStartDate] = useState(getTodayInIst());

  const [payAmount, setPayAmount] = useState("");
  const [payAccountId, setPayAccountId] = useState("");
  const [isCreateSubmitting, setIsCreateSubmitting] = useState(false);
  const [isPaySubmitting, setIsPaySubmitting] = useState(false);
  const createLockRef = useRef(false);
  const payLockRef = useRef(false);

  const refresh = useCallback(async (signal) => {
    const [lib, acc] = await Promise.all([
      listLiabilities(signal),
      listAccounts({ includeArchived: false, signal })
    ]);
    if (signal?.aborted) return;
    setData(lib);
    setAccounts(acc.items);
    void refreshPendingSyncCount?.();
  }, [refreshPendingSyncCount]);

  useEffect(() => {
    const c = new AbortController();
    Promise.all([
      listLiabilities(c.signal),
      listAccounts({ includeArchived: false, signal: c.signal })
    ])
      .then(([lib, acc]) => { if (!c.signal.aborted) { setData(lib); setAccounts(acc.items); } })
      .catch((err) => { if (!c.signal.aborted) setError(err instanceof Error ? err.message : "Failed to load liabilities."); })
      .finally(() => { if (!c.signal.aborted) setIsLoading(false); });
    return () => c.abort();
  }, []);

  const handleCreate = async (e) => {
    e.preventDefault();
    if (createLockRef.current) return;
    setError("");
    createLockRef.current = true;
    setIsCreateSubmitting(true);
    try {
      const principalPaise = rupeesToPaiseString(principal);
      const outstandingPaise = rupeesToPaiseString(outstanding || principal, { allowZero: true });
      const interestRateBps = Math.round(Number(ratePercent || 0) * 100);
      await createLiability(
        {
          name: name.trim(),
          type,
          principalPaise,
          outstandingPaise,
          interestRateBps,
          rateType,
          dueDayOfMonth: dueDay ? Number(dueDay) : null,
          startDate
        },
        null
      );
      setName("");
      setPrincipal("");
      setOutstanding("");
      setFormOpen(false);
      void refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add liability.");
    } finally {
      createLockRef.current = false;
      setIsCreateSubmitting(false);
    }
  };

  const handlePayment = async (e) => {
    e.preventDefault();
    if (!payTarget || payLockRef.current) return;
    setError("");
    payLockRef.current = true;
    setIsPaySubmitting(true);
    try {
      const amountPaise = rupeesToPaiseString(payAmount);
      await recordLiabilityPayment(
        payTarget.id,
        {
          amountPaise,
          date: getTodayInIst(),
          accountId: payAccountId || null
        },
        null
      );
      setPayTarget(null);
      setPayAmount("");
      setPayAccountId("");
      void refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Payment failed.");
    } finally {
      payLockRef.current = false;
      setIsPaySubmitting(false);
    }
  };

  const isOfflineSource = data?.source === "local-indexeddb";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-2xl font-semibold tracking-tight text-foreground">Liabilities &amp; Debt</h2>
            {isOfflineSource && <Badge variant="outline">Offline cache</Badge>}
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Monitor loans, credit cards, repayment progress, and atomic account-linked debt payments.
          </p>
        </div>
        <Button onClick={() => setFormOpen(true)}>
          <Plus aria-hidden="true" /> Add Liability
        </Button>
      </div>

      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-200">
          <AlertCircle className="h-4 w-4 shrink-0" /> <span>{error}</span>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <Card><CardHeader className="pb-2"><CardDescription>Total Outstanding</CardDescription><CardTitle className="text-xl tabular-nums text-red-700 dark:text-red-400">{formatPaiseToInr(data.summary.totalOutstandingPaise)}</CardTitle></CardHeader></Card>
        <Card><CardHeader className="pb-2"><CardDescription>Total Repaid</CardDescription><CardTitle className="text-xl tabular-nums text-emerald-700 dark:text-emerald-400">{formatPaiseToInr(data.summary.totalRepaidPaise)}</CardTitle></CardHeader></Card>
        <Card><CardHeader className="pb-2"><CardDescription>Active Liabilities</CardDescription><CardTitle className="text-xl tabular-nums">{data.summary.activeCount}</CardTitle></CardHeader></Card>
      </div>

      {isLoading ? (
        <Card><CardContent className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading liabilities...</CardContent></Card>
      ) : data.items.length === 0 ? (
        <Card className="border-dashed"><CardHeader className="items-center text-center"><CreditCard className="h-6 w-6 text-muted-foreground" /><CardTitle>No liabilities tracked</CardTitle><CardDescription>Add loans or credit card balances to calculate accurate Net Worth.</CardDescription></CardHeader></Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {data.items.map((lib) => {
            const pct = Math.min(100, Math.max(0, Math.round(lib.repaymentProgressBps / 100)));
            return (
              <Card key={lib.id}>
                <CardHeader className="flex flex-row items-start justify-between gap-2 pb-2">
                  <div>
                    <CardTitle>{lib.name}</CardTitle>
                    <CardDescription>{LIB_LABELS[lib.type] ?? lib.type} · {lib.interestRateDisplay} {lib.rateType}{lib.dueDayOfMonth ? ` · Due day ${lib.dueDayOfMonth}` : ""}</CardDescription>
                  </div>
                  <Badge variant={lib.outstandingPaise === "0" ? "success" : "destructive"}>
                    {lib.outstandingPaise === "0" ? "Paid Off" : "Active"}
                  </Badge>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex items-baseline justify-between tabular-nums">
                    <span className="text-xl font-semibold text-red-700 dark:text-red-400">{formatPaiseToInr(lib.outstandingPaise)}</span>
                    <span className="text-xs text-muted-foreground">of {formatPaiseToInr(lib.principalPaise)} principal</span>
                  </div>
                  <div role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className="h-2.5 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-emerald-600" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>{lib.repaymentProgressDisplay} repaid ({lib.payments.length} payment(s))</span>
                    {lib.outstandingPaise !== "0" && (
                      <Button size="sm" variant="outline" onClick={() => { setPayTarget(lib); setPayAmount(""); }}>Record Payment</Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Add Liability</DialogTitle><DialogDescription>Record loan or debt terms. Variable-rate payoffs are never guessed.</DialogDescription></DialogHeader>
          <form onSubmit={handleCreate} className="space-y-4">
            <div className="space-y-1.5"><Label htmlFor="lib-name">Name</Label><Input id="lib-name" value={name} onChange={(e) => setName(e.target.value)} required placeholder="e.g. Education Loan" /></div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5"><Label htmlFor="lib-type">Type</Label><Select id="lib-type" value={type} onChange={(e) => setType(e.target.value)}>{LIB_TYPES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></div>
              <div className="space-y-1.5"><Label htmlFor="lib-rate-type">Rate type</Label><Select id="lib-rate-type" value={rateType} onChange={(e) => setRateType(e.target.value)}><option value="FIXED">Fixed</option><option value="VARIABLE">Variable</option></Select></div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5"><Label htmlFor="lib-prin">Principal (₹)</Label><Input id="lib-prin" inputMode="decimal" value={principal} onChange={(e) => setPrincipal(e.target.value)} required /></div>
              <div className="space-y-1.5"><Label htmlFor="lib-out">Outstanding (₹)</Label><Input id="lib-out" inputMode="decimal" value={outstanding} onChange={(e) => setOutstanding(e.target.value)} placeholder="Same as principal" /></div>
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5"><Label htmlFor="lib-rate">Interest (%)</Label><Input id="lib-rate" inputMode="decimal" value={ratePercent} onChange={(e) => setRatePercent(e.target.value)} /></div>
              <div className="space-y-1.5"><Label htmlFor="lib-due">Due day</Label><Input id="lib-due" type="number" min={1} max={31} value={dueDay} onChange={(e) => setDueDay(e.target.value)} /></div>
              <div className="space-y-1.5"><Label htmlFor="lib-start">Start date</Label><Input id="lib-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} /></div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)} disabled={isCreateSubmitting}>Cancel</Button>
              <Button type="submit" disabled={isCreateSubmitting}>
                {isCreateSubmitting && <Loader2 className="animate-spin" aria-hidden="true" />}
                Save Liability
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(payTarget)} onOpenChange={(o) => !o && setPayTarget(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Record Payment</DialogTitle><DialogDescription>{payTarget ? `Outstanding: ${formatPaiseToInr(payTarget.outstandingPaise)}` : ""}</DialogDescription></DialogHeader>
          <form onSubmit={handlePayment} className="space-y-4">
            <div className="space-y-1.5"><Label htmlFor="pay-amt">Payment amount (₹)</Label><Input id="pay-amt" inputMode="decimal" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} required disabled={isPaySubmitting} /></div>
            <div className="space-y-1.5">
              <Label htmlFor="pay-acc">Deduct from account (optional)</Label>
              <Select id="pay-acc" value={payAccountId} onChange={(e) => setPayAccountId(e.target.value)} disabled={isPaySubmitting}>
                <option value="">Record payment only</option>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </Select>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setPayTarget(null)} disabled={isPaySubmitting}>Cancel</Button>
              <Button type="submit" disabled={isPaySubmitting}>
                {isPaySubmitting && <Loader2 className="animate-spin" aria-hidden="true" />}
                Record Payment
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
