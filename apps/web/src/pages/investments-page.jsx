import { useCallback, useEffect, useRef, useState } from "react";
import {
  formatPaiseToInr,
  getTodayInIst,
  rupeesToPaiseString
} from "@my-finance/shared";
import { AlertCircle, Loader2, Pencil, Plus, Trash2, TrendingUp } from "lucide-react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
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
import { EXPENSE_CHART_COLORS, paiseToChartNumber } from "@/lib/dashboard-helpers.js";
import {
  createInvestment,
  deleteInvestment,
  getNetWorth,
  listInvestments,
  updateInvestment
} from "@/services/investments-api.js";

const INV_TYPES = [
  ["STOCK", "Stocks"],
  ["MUTUAL_FUND", "Mutual Funds"],
  ["FIXED_DEPOSIT", "Fixed Deposit"],
  ["GOLD", "Gold"],
  ["BOND", "Bonds"],
  ["OTHER", "Other"]
];

const INV_LABELS = Object.fromEntries(INV_TYPES);

export function InvestmentsPage() {
  const { refreshPendingSyncCount } = useAuth();
  const [data, setData] = useState({ items: [], allocation: [], summary: { activeCount: 0, totalInvestedPaise: "0", totalValuePaise: "0", gainLossPaise: "0", gainLossDisplay: "—" } });
  const [netWorth, setNetWorth] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [valTarget, setValTarget] = useState(null);
  const [newValuation, setNewValuation] = useState("");

  const [name, setName] = useState("");
  const [type, setType] = useState("MUTUAL_FUND");
  const [invested, setInvested] = useState("");
  const [currentVal, setCurrentVal] = useState("");
  const [purchaseDate, setPurchaseDate] = useState(getTodayInIst());
  const [isCreateSubmitting, setIsCreateSubmitting] = useState(false);
  const [isValSubmitting, setIsValSubmitting] = useState(false);
  const createLockRef = useRef(false);
  const valLockRef = useRef(false);
  const deleteLockRef = useRef(false);

  const refresh = useCallback(async (signal) => {
    const [inv, nw] = await Promise.all([
      listInvestments(signal),
      getNetWorth(signal)
    ]);
    if (signal?.aborted) return;
    setData(inv);
    setNetWorth(nw);
    void refreshPendingSyncCount?.();
  }, [refreshPendingSyncCount]);

  useEffect(() => {
    const c = new AbortController();
    Promise.all([
      listInvestments(c.signal),
      getNetWorth(c.signal)
    ])
      .then(([inv, nw]) => { if (!c.signal.aborted) { setData(inv); setNetWorth(nw); } })
      .catch((err) => { if (!c.signal.aborted) setError(err instanceof Error ? err.message : "Failed to load investments."); })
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
      const investedAmountPaise = rupeesToPaiseString(invested || "0", { allowZero: true });
      const currentValuePaise = rupeesToPaiseString(currentVal || "0", { allowZero: true });
      await createInvestment(
        { name: name.trim(), type, investedAmountPaise, currentValuePaise, purchaseDate },
        null
      );
      setName("");
      setInvested("");
      setCurrentVal("");
      setFormOpen(false);
      void refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add holding.");
    } finally {
      createLockRef.current = false;
      setIsCreateSubmitting(false);
    }
  };

  const handleUpdateValuation = async (e) => {
    e.preventDefault();
    if (!valTarget || valLockRef.current) return;
    setError("");
    valLockRef.current = true;
    setIsValSubmitting(true);
    try {
      const currentValuePaise = rupeesToPaiseString(newValuation, { allowZero: true });
      await updateInvestment(
        valTarget.id,
        { currentValuePaise, valuationDate: getTodayInIst() },
        null
      );
      setValTarget(null);
      setNewValuation("");
      void refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update valuation.");
    } finally {
      valLockRef.current = false;
      setIsValSubmitting(false);
    }
  };

  const handleDelete = async (inv) => {
    if (deleteLockRef.current) return;
    setError("");
    deleteLockRef.current = true;
    try {
      await deleteInvestment(inv.id, null);
      void refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to archive holding.");
    } finally {
      deleteLockRef.current = false;
    }
  };

  const allocData = data.allocation.map((a, idx) => ({
    ...a,
    label: INV_LABELS[a.type] ?? a.type,
    value: paiseToChartNumber(a.valuePaise),
    color: EXPENSE_CHART_COLORS[idx % EXPENSE_CHART_COLORS.length]
  }));

  const gainNegative = BigInt(data.summary.gainLossPaise) < 0n;
  const isOfflineSource = data?.source === "local-indexeddb";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-2xl font-semibold tracking-tight text-foreground">Investments</h2>
            {isOfflineSource && <Badge variant="outline">Offline cache</Badge>}
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Track manual valuations across stocks, mutual funds, FDs, gold, and bonds in integer paise. No live market prices invented.
          </p>
        </div>
        <Button onClick={() => setFormOpen(true)}>
          <Plus aria-hidden="true" /> Add Holding
        </Button>
      </div>

      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-200">
          <AlertCircle className="h-4 w-4 shrink-0" /> <span>{error}</span>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card><CardHeader className="pb-2"><CardDescription>Current Portfolio Value</CardDescription><CardTitle className="text-xl tabular-nums">{formatPaiseToInr(data.summary.totalValuePaise)}</CardTitle></CardHeader></Card>
        <Card><CardHeader className="pb-2"><CardDescription>Total Invested</CardDescription><CardTitle className="text-xl tabular-nums">{formatPaiseToInr(data.summary.totalInvestedPaise)}</CardTitle></CardHeader></Card>
        <Card><CardHeader className="pb-2"><CardDescription>Gain / Loss</CardDescription><CardTitle className={`text-xl tabular-nums ${gainNegative ? "text-red-700 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400"}`}>{formatPaiseToInr(data.summary.gainLossPaise)} <span className="text-xs font-normal">({data.summary.gainLossDisplay})</span></CardTitle></CardHeader></Card>
        <Card><CardHeader className="pb-2"><CardDescription>Net Worth (Assets − Debt)</CardDescription><CardTitle className="text-xl tabular-nums text-primary">{formatPaiseToInr(netWorth?.netWorthPaise ?? "0")}</CardTitle></CardHeader></Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>Holdings</CardTitle></CardHeader>
          <CardContent>
            {isLoading ? (
              <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading holdings...</div>
            ) : data.items.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-10 text-center text-sm text-muted-foreground">
                <TrendingUp className="h-6 w-6" /> No investments recorded yet.
              </div>
            ) : (
              <ul className="divide-y divide-border text-sm">
                {data.items.map((inv) => {
                  const neg = BigInt(inv.gainLossPaise) < 0n;
                  return (
                    <li key={inv.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-foreground">{inv.name}</span>
                          <Badge variant="outline">{INV_LABELS[inv.type] ?? inv.type}</Badge>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          Invested: {formatPaiseToInr(inv.investedAmountPaise)} · Since {inv.purchaseDate} · {inv.valuations.length} valuation(s)
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="text-right tabular-nums">
                          <p className="font-semibold">{formatPaiseToInr(inv.currentValuePaise)}</p>
                          <p className={`text-xs ${neg ? "text-red-700 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400"}`}>
                            {neg ? "" : "+"}{formatPaiseToInr(inv.gainLossPaise)} ({inv.gainLossDisplay})
                          </p>
                        </div>
                        <Button variant="outline" size="sm" onClick={() => { setValTarget(inv); setNewValuation(""); }}>
                          <Pencil className="h-3.5 w-3.5" /> Value
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-muted-foreground hover:text-red-700 dark:hover:text-red-400"
                          aria-label={`Archive ${inv.name}`}
                          onClick={() => void handleDelete(inv)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Asset Allocation</CardTitle></CardHeader>
          <CardContent>
            {allocData.length === 0 ? (
              <p className="py-10 text-center text-sm text-muted-foreground">No allocation data.</p>
            ) : (
              <div className="space-y-4">
                <div className="mx-auto h-48 w-full max-w-[220px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={allocData} dataKey="value" nameKey="label" cx="50%" cy="50%" innerRadius={48} outerRadius={72} strokeWidth={0}>
                        {allocData.map((a) => <Cell key={a.type} fill={a.color} />)}
                      </Pie>
                      <Tooltip formatter={(_v, _n, p) => formatPaiseToInr(p.payload.valuePaise)} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <ul className="space-y-1.5 text-sm">
                  {allocData.map((a) => (
                    <li key={a.type} className="flex items-center justify-between">
                      <span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: a.color }} />{a.label}</span>
                      <span className="tabular-nums text-xs">{formatPaiseToInr(a.valuePaise)} ({a.percentageDisplay})</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Add Investment Holding</DialogTitle><DialogDescription>Enter invested amount and current manual valuation.</DialogDescription></DialogHeader>
          <form onSubmit={handleCreate} className="space-y-4">
            <div className="space-y-1.5"><Label htmlFor="inv-name">Name</Label><Input id="inv-name" value={name} onChange={(e) => setName(e.target.value)} required placeholder="e.g. Nifty 50 Index Fund" /></div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5"><Label htmlFor="inv-type">Type</Label><Select id="inv-type" value={type} onChange={(e) => setType(e.target.value)}>{INV_TYPES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></div>
              <div className="space-y-1.5"><Label htmlFor="inv-date">Purchase date</Label><Input id="inv-date" type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} /></div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5"><Label htmlFor="inv-cost">Invested amount (₹)</Label><Input id="inv-cost" inputMode="decimal" value={invested} onChange={(e) => setInvested(e.target.value)} placeholder="50000" /></div>
              <div className="space-y-1.5"><Label htmlFor="inv-val">Current value (₹)</Label><Input id="inv-val" inputMode="decimal" value={currentVal} onChange={(e) => setCurrentVal(e.target.value)} placeholder="55000" /></div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)} disabled={isCreateSubmitting}>Cancel</Button>
              <Button type="submit" disabled={isCreateSubmitting}>
                {isCreateSubmitting && <Loader2 className="animate-spin" aria-hidden="true" />}
                Save Holding
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(valTarget)} onOpenChange={(o) => !o && setValTarget(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Update Manual Valuation</DialogTitle><DialogDescription>{valTarget?.name}</DialogDescription></DialogHeader>
          <form onSubmit={handleUpdateValuation} className="space-y-4">
            <div className="space-y-1.5"><Label htmlFor="new-val">Current value (₹)</Label><Input id="new-val" inputMode="decimal" value={newValuation} onChange={(e) => setNewValuation(e.target.value)} required placeholder="60000" disabled={isValSubmitting} /></div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setValTarget(null)} disabled={isValSubmitting}>Cancel</Button>
              <Button type="submit" disabled={isValSubmitting}>
                {isValSubmitting && <Loader2 className="animate-spin" aria-hidden="true" />}
                Update Valuation
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
