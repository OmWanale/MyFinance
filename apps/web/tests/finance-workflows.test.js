import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  formatPaiseToInr,
  paiseToRupeesInput,
  rupeesToPaiseString
} from "@my-finance/shared";

describe("Frontend monetary & integer-paise workflows", () => {
  test("converts decimal rupee strings to exact integer paise without floats", () => {
    assert.equal(rupeesToPaiseString("0.10"), "10");
    assert.equal(rupeesToPaiseString("0.20"), "20");
    assert.equal(
      (
        BigInt(rupeesToPaiseString("0.10")) + BigInt(rupeesToPaiseString("0.20"))
      ).toString(),
      "30"
    );
    assert.equal(rupeesToPaiseString("1,250.5"), "125050");
    assert.equal(rupeesToPaiseString("100"), "10000");
    assert.equal(rupeesToPaiseString("0", { allowZero: true }), "0");
    assert.equal(
      rupeesToPaiseString("9999999999999999.99"),
      "999999999999999999"
    );
  });

  test("rejects zero, negative, and invalid decimal precision inputs", () => {
    assert.throws(() => rupeesToPaiseString("0"));
    assert.throws(() => rupeesToPaiseString("-50"));
    assert.throws(() => rupeesToPaiseString("12.345"));
    assert.throws(() => rupeesToPaiseString("abc"));
    assert.throws(() => rupeesToPaiseString(""));
  });

  test("round-trips paise to input string and formatted INR display", () => {
    assert.equal(paiseToRupeesInput("125050"), "1250.50");
    assert.equal(paiseToRupeesInput("5"), "0.05");
    assert.equal(formatPaiseToInr("125050"), "₹1,250.50");
    assert.equal(formatPaiseToInr("10000000"), "₹1,00,000.00");
    assert.equal(formatPaiseToInr("-505"), "-₹5.05");
  });
});

describe("Frontend API validation contracts", () => {
  test("createTransactionSchema accepts valid transfers and rejects invalid shapes", async () => {
    const { createTransactionSchema } = await import("@my-finance/shared");

    const validTransfer = createTransactionSchema.safeParse({
      type: "TRANSFER",
      amountPaise: "50000",
      accountId: "acc_1",
      toAccountId: "acc_2",
      categoryId: null,
      date: "2027-01-01",
      description: "Savings move",
      paymentMethod: "BANK_TRANSFER"
    });
    assert.equal(validTransfer.success, true);

    const sameAccountTransfer = createTransactionSchema.safeParse({
      type: "TRANSFER",
      amountPaise: "50000",
      accountId: "acc_1",
      toAccountId: "acc_1",
      date: "2027-01-01",
      description: "Invalid self move"
    });
    assert.equal(sameAccountTransfer.success, false);

    const missingCategoryExpense = createTransactionSchema.safeParse({
      type: "EXPENSE",
      amountPaise: "1500",
      accountId: "acc_1",
      date: "2027-01-01",
      description: "Coffee"
    });
    assert.equal(missingCategoryExpense.success, false);
  });
});
