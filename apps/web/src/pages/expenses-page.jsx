import { TransactionsLedger } from "@/components/finance/transactions-ledger.jsx";

export function ExpensesPage() {
  return (
    <TransactionsLedger
      title="Expenses"
      description="Record and categorize everyday spending. Transfers between accounts are excluded."
      fixedType="EXPENSE"
      defaultFormType="EXPENSE"
      defaultCategoryType="EXPENSE"
    />
  );
}
