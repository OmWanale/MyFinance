import { TransactionsLedger } from "@/components/finance/transactions-ledger.jsx";

export function IncomePage() {
  return (
    <TransactionsLedger
      title="Income"
      description="Track salary, freelance, business, and other income sources. Transfers between accounts are excluded."
      fixedType="INCOME"
      defaultFormType="INCOME"
      defaultCategoryType="INCOME"
    />
  );
}
