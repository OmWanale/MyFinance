/**
 * Computes derived balance breakdown for an account using pure integer BigInt paise math.
 * Transfers decrease the source account and increase the destination account,
 * and NEVER count as income or expense.
 */
export function computeAccountBalance(account, activeTransactions) {
  let incomePaise = 0n;
  let expensePaise = 0n;
  let transferInPaise = 0n;
  let transferOutPaise = 0n;
  let transactionCount = 0;

  for (const tx of activeTransactions) {
    const amount = BigInt(tx.amountPaise);
    if (tx.type === "INCOME" && tx.accountId === account.id) {
      incomePaise += amount;
      transactionCount += 1;
    } else if (tx.type === "EXPENSE" && tx.accountId === account.id) {
      expensePaise += amount;
      transactionCount += 1;
    } else if (tx.type === "TRANSFER") {
      if (tx.accountId === account.id) {
        transferOutPaise += amount;
        transactionCount += 1;
      }
      if (tx.toAccountId === account.id) {
        transferInPaise += amount;
        transactionCount += 1;
      }
    }
  }

  const opening = BigInt(account.openingBalancePaise);
  const currentBalancePaise =
    opening + incomePaise - expensePaise + transferInPaise - transferOutPaise;

  return {
    openingBalancePaise: opening,
    currentBalancePaise,
    incomePaise,
    expensePaise,
    transferInPaise,
    transferOutPaise,
    transactionCount
  };
}

/**
 * Returns the signed balance delta (in integer paise BigInt) that a transaction
 * applies to a given account ID.
 */
export function getTransactionDeltaForAccount(tx, accountId) {
  const amount = BigInt(tx.amountPaise);
  if (tx.type === "INCOME") {
    return tx.accountId === accountId ? amount : 0n;
  }
  if (tx.type === "EXPENSE") {
    return tx.accountId === accountId ? -amount : 0n;
  }
  if (tx.type === "TRANSFER") {
    let delta = 0n;
    if (tx.accountId === accountId) delta -= amount;
    if (tx.toAccountId === accountId) delta += amount;
    return delta;
  }
  return 0n;
}
