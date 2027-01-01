import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, test } from "node:test";

describe("UI Responsiveness & Animation Performance Regressions", () => {
  test("AuthProvider opens per-user Dexie BEFORE clearing isLoading", async () => {
    const src = await readFile(
      new URL("../src/context/auth-provider.jsx", import.meta.url),
      "utf8"
    );
    const offlineBlock = src.indexOf("if (isBrowserOffline())");
    const offlineInit = src.indexOf("await initLocalDbForUser(cachedUser.id)", offlineBlock);
    const offlineDone = src.indexOf("setIsLoading(false)", offlineBlock);
    assert.ok(offlineInit > offlineBlock && offlineInit < offlineDone);
    assert.ok(src.includes("await initLocalDbForUser(currentUser.id)"));
  });

  test("TransactionsLedger never disables action buttons while accounts are still loading", async () => {
    const src = await readFile(
      new URL("../src/components/finance/transactions-ledger.jsx", import.meta.url),
      "utf8"
    );
    assert.ok(src.includes("readOfflineAccounts(repos)"));
    assert.ok(src.includes("const disableSingleAccountAction = !isLoadingAccounts && !hasActiveAccounts;"));
    assert.ok(src.includes("const disableTransferAction = !isLoadingAccounts && activeAccountCount < 2;"));
    assert.ok(src.includes("void Promise.all([refreshTransactions(), refreshMetadata()])"));
  });

  test("Investments and Liabilities isolate per-dialog submit locks and release without awaiting refresh", async () => {
    const invSrc = await readFile(
      new URL("../src/pages/investments-page.jsx", import.meta.url),
      "utf8"
    );
    const libSrc = await readFile(
      new URL("../src/pages/liabilities-page.jsx", import.meta.url),
      "utf8"
    );
    assert.ok(invSrc.includes("createLockRef"));
    assert.ok(invSrc.includes("valLockRef"));
    assert.ok(invSrc.includes("void refresh()"));
    assert.equal(invSrc.includes("await refresh()"), false);

    assert.ok(libSrc.includes("createLockRef"));
    assert.ok(libSrc.includes("payLockRef"));
    assert.ok(libSrc.includes("void refresh()"));
    assert.equal(libSrc.includes("await refresh()"), false);
  });

  test("Mobile drawer uses GPU-only translate3d without overlay blur or stagger storms", async () => {
    const sheetSrc = await readFile(
      new URL("../src/components/ui/sheet.jsx", import.meta.url),
      "utf8"
    );
    const cssSrc = await readFile(
      new URL("../src/index.css", import.meta.url),
      "utf8"
    );
    const navSrc = await readFile(
      new URL("../src/components/layout/mobile-nav.jsx", import.meta.url),
      "utf8"
    );

    assert.equal(sheetSrc.includes("backdrop-blur"), false);
    assert.equal(cssSrc.includes("mf-nav-icon-pop"), false);
    assert.equal(cssSrc.includes("mf-nav-item-in"), false);
    assert.ok(cssSrc.includes("translate3d(-100%, 0, 0)"));
    assert.ok(cssSrc.includes(".mf-drawer[data-state=\"open\"] .mf-nav-list"));
    assert.ok(cssSrc.includes("prefers-reduced-motion: reduce"));
    assert.ok(navSrc.includes("cubic-bezier(0.32,0.72,0,1)"));
  });
});
