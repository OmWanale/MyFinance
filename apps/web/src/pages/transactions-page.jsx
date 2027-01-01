import { TransactionsLedger } from "@/components/finance/transactions-ledger.jsx";

export function TransactionsPage() {
  return (
    <TransactionsLedger
      title="Transactions"
      description="View, search, filter, add, edit, or safely reverse income, expense, and transfer records. Transfers never count as income or expense."
      defaultFormType="EXPENSE"
      defaultCategoryType="EXPENSE"
    />
  );
}
