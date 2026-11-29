import { test, expect } from "@playwright/test";

async function ready(page) {
  await page.goto("/approval-lab.html");
  await expect(page.locator("#approve")).toBeEnabled();
  await expect(page.locator("#fatal-error")).toBeHidden();
}

test("approve, execute, replay and refresh retain one provider create", async ({
  page,
}, info) => {
  const errors = [],
    external = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => {
    if (new URL(request.url()).hostname !== "127.0.0.1")
      external.push(request.url());
  });
  await ready(page);
  await page.getByRole("button", { name: "Approve this snapshot" }).click();
  await expect(page.locator("#action-status")).toHaveText("APPROVED");
  await page
    .getByRole("button", { name: "Execute approved action", exact: true })
    .click();
  await expect(page.locator("#action-status")).toHaveText("SUCCEEDED");
  await expect(page.locator("#create-count")).toHaveText("1");
  const receipt = await page.locator("#receipt-id").innerText();
  await page.getByRole("button", { name: "Replay same request" }).click();
  await expect(page.locator("#create-count")).toHaveText("1");
  await expect(page.locator("#receipt-id")).toHaveText(receipt);
  await page.reload();
  await expect(page.locator("#action-status")).toHaveText("SUCCEEDED");
  await expect(page.locator("#create-count")).toHaveText("1");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(errors).toEqual([]);
  expect(external).toEqual([]);
  await page.screenshot({
    path: info.outputPath("approved-run.png"),
    fullPage: true,
  });
});

test("a changed proposal is denied before acquiring a fence", async ({
  page,
}) => {
  await ready(page);
  await page.selectOption("#scenario", "edited");
  await page.getByRole("button", { name: "Approve this snapshot" }).click();
  await page.getByRole("button", { name: "Simulate a proposal edit" }).click();
  await expect(page.locator("#proposal-version")).toHaveText("v2");
  await page
    .getByRole("button", { name: "Execute approved action", exact: true })
    .click();
  await expect(page.locator("#action-detail")).toContainText(
    "Proposal changed after approval",
  );
  await expect(page.locator("#fence-status")).toHaveText("Not acquired");
  await expect(page.locator("#create-count")).toHaveText("0");
});

test("a timeout after write survives refresh and discovery recovers without another create", async ({
  page,
}, info) => {
  await ready(page);
  await page.selectOption("#scenario", "timeout");
  await page.getByRole("button", { name: "Approve this snapshot" }).click();
  await page
    .getByRole("button", { name: "Execute approved action", exact: true })
    .click();
  await expect(page.locator("#action-status")).toHaveText("UNCERTAIN");
  await expect(page.locator("#create-count")).toHaveText("1");
  await page.reload();
  await expect(page.locator("#action-status")).toHaveText("UNCERTAIN");
  await page.getByRole("button", { name: "Replay same request" }).click();
  await expect(page.locator("#create-count")).toHaveText("1");
  await page.getByRole("button", { name: "Discover existing outcome" }).click();
  await expect(page.locator("#action-status")).toHaveText("SUCCEEDED");
  await expect(page.locator("#action-detail")).toContainText(
    "without another create",
  );
  await expect(page.locator("#create-count")).toHaveText("1");
  await page.screenshot({
    path: info.outputPath("recovered-run.png"),
    fullPage: true,
  });
});

test("interruption before provider call retains the fence and does not turn no match into retry", async ({
  page,
}) => {
  await ready(page);
  await page.selectOption("#scenario", "interrupted");
  await page.getByRole("button", { name: "Approve this snapshot" }).click();
  await page
    .getByRole("button", { name: "Execute approved action", exact: true })
    .click();
  await expect(page.locator("#action-status")).toHaveText("UNCERTAIN");
  await page.reload();
  await expect(page.locator("#fence-status")).toHaveText("Committed");
  await page.getByRole("button", { name: "Replay same request" }).click();
  await page.getByRole("button", { name: "Discover existing outcome" }).click();
  await expect(page.locator("#action-detail")).toContainText(
    "No provider match",
  );
  await expect(page.locator("#create-count")).toHaveText("0");
  await expect(page.locator("#action-status")).toHaveText("UNCERTAIN");
});

test("re-enabled capability does not resurrect an approval for an old binding version", async ({
  page,
}) => {
  await ready(page);
  await page.selectOption("#scenario", "policy");
  await page.getByRole("button", { name: "Approve this snapshot" }).click();
  await page.getByRole("button", { name: "Pause create capability" }).click();
  await page
    .getByRole("button", { name: "Execute approved action", exact: true })
    .click();
  await expect(page.locator("#action-detail")).toContainText(
    "capability changed after approval",
  );
  await page.getByRole("button", { name: "Re-enable capability" }).click();
  await page
    .getByRole("button", { name: "Execute approved action", exact: true })
    .click();
  await expect(page.locator("#create-count")).toHaveText("0");
  await expect(page.locator("#fence-status")).toHaveText("Not acquired");
  await page.getByRole("button", { name: "Approve this snapshot" }).click();
  await page
    .getByRole("button", { name: "Execute approved action", exact: true })
    .click();
  await expect(page.locator("#action-status")).toHaveText("SUCCEEDED");
});

test("wrong workspace is rejected and mismatched receipt remains held", async ({
  page,
}) => {
  await ready(page);
  await page.selectOption("#scenario", "scope");
  await page.getByRole("button", { name: "Approve this snapshot" }).click();
  await page
    .getByRole("button", { name: "Execute approved action", exact: true })
    .click();
  await expect(page.locator("#action-detail")).toContainText("Workspace scope");
  await expect(page.locator("#create-count")).toHaveText("0");
  await page.selectOption("#scenario", "mismatch");
  await page.getByRole("button", { name: "Approve this snapshot" }).click();
  await page
    .getByRole("button", { name: "Execute approved action", exact: true })
    .click();
  await expect(page.locator("#action-status")).toHaveText("HELD");
  await page.getByRole("button", { name: "Discover existing outcome" }).click();
  await expect(page.locator("#action-status")).toHaveText("HELD");
  await expect(page.locator("#create-count")).toHaveText("1");
});

test("two tabs race for the same operation and only one durable fence/provider create wins", async ({
  page,
  context,
}) => {
  await ready(page);
  const approvalId = await page.evaluate(async () => {
    const { ApprovalLab } = await import("/lib/kernel.js");
    const lab = await ApprovalLab.open(),
      ctx = { workspace: "northstar", actor: "demo-operator" };
    try {
      const p = await lab.createProposal(ctx);
      return (await lab.approve(p.id, ctx)).id;
    } finally {
      lab.close();
    }
  });
  const other = await context.newPage();
  await ready(other);
  const execute = (id) => async (approvalId) => {
    const { ApprovalLab } = await import("/lib/kernel.js");
    const lab = await ApprovalLab.open();
    try {
      return await lab.execute(approvalId, {
        workspace: "northstar",
        actor: "demo-operator",
      });
    } finally {
      lab.close();
    }
  };
  await Promise.all([
    page.evaluate(execute(), approvalId),
    other.evaluate(execute(), approvalId),
  ]);
  const state = await page.evaluate(async () => {
    const { ApprovalLab } = await import("/lib/kernel.js");
    const lab = await ApprovalLab.open();
    try {
      return {
        actions: await lab.actions("northstar"),
        calls: await lab.provider.calls(),
        receipts: await lab.provider.receipts(),
        otherWorkspace: await lab.actions("fieldnote"),
      };
    } finally {
      lab.close();
    }
  });
  expect(state.actions).toHaveLength(1);
  expect(state.actions[0].status).toBe("succeeded");
  expect(state.calls).toBe(1);
  expect(state.receipts).toHaveLength(1);
  expect(state.otherWorkspace).toHaveLength(0);
  await other.close();
});

test("storage tampering is detected; a completed operation stays acknowledged after a later edit", async ({
  page,
}) => {
  await ready(page);
  const state = await page.evaluate(async () => {
    const { ApprovalLab } = await import("/lib/kernel.js");
    const { committed } = await import("/lib/storage.js");
    const lab = await ApprovalLab.open(),
      ctx = { workspace: "northstar", actor: "demo-operator" };
    try {
      const p = await lab.createProposal(ctx),
        a = await lab.approve(p.id, ctx);
      const tx = lab.db.transaction("approvals", "readwrite"),
        done = committed(tx);
      tx.objectStore("approvals").put({
        ...a,
        snapshot: { ...a.snapshot, environment: "changed" },
      });
      await done;
      let denied = false;
      try {
        await lab.execute(a.id, ctx);
      } catch {
        denied = true;
      }
      const before = await lab.provider.calls();
      const valid = await lab.approve(p.id, ctx),
        first = await lab.execute(valid.id, ctx);
      await lab.edit(p.id, ctx, { ...p.intent, title: "A later revision" });
      const replay = await lab.execute(valid.id, ctx);
      return {
        denied,
        before,
        first: first.receiptId,
        replay: replay.receiptId,
        calls: await lab.provider.calls(),
      };
    } finally {
      lab.close();
    }
  });
  expect(state.denied).toBe(true);
  expect(state.before).toBe(0);
  expect(state.first).toBe(state.replay);
  expect(state.calls).toBe(1);
});

test("multiple discovered matches stay uncertain without a second create", async ({
  page,
}) => {
  await ready(page);
  const state = await page.evaluate(async () => {
    const { ApprovalLab } = await import("/lib/kernel.js");
    const { committed } = await import("/lib/storage.js");
    const lab = await ApprovalLab.open(),
      ctx = { workspace: "northstar", actor: "demo-operator" };
    try {
      const p = await lab.createProposal(ctx),
        a = await lab.approve(p.id, ctx);
      await lab.execute(a.id, ctx, "timeout-after-create");
      const receipt = (await lab.provider.discover(a.operation))[0];
      const tx = lab.provider.db.transaction("receipts", "readwrite"),
        done = committed(tx);
      tx.objectStore("receipts").add({
        ...receipt,
        id: "SIM-duplicate-fixture",
      });
      await done;
      const ambiguous = await lab.reconcile(a.id, ctx);
      return {
        ambiguous: ambiguous.status,
        reason: ambiguous.reason,
        calls: await lab.provider.calls(a.operation),
      };
    } finally {
      lab.close();
    }
  });
  expect(state.ambiguous).toBe("uncertain");
  expect(state.reason).toContain("Multiple");
  expect(state.calls).toBe(1);
});

test("a delayed negative discovery cannot downgrade a recorded success", async ({
  page,
}) => {
  await ready(page);
  const state = await page.evaluate(async () => {
    const { ApprovalLab } = await import("/lib/kernel.js");
    const lab = await ApprovalLab.open(),
      stale = await ApprovalLab.open();
    const ctx = { workspace: "northstar", actor: "demo-operator" };
    try {
      const p = await lab.createProposal(ctx),
        a = await lab.approve(p.id, ctx);
      await lab.execute(a.id, ctx, "timeout-after-create");
      let signal, release;
      const started = new Promise((resolve) => {
        signal = resolve;
      });
      const delayed = new Promise((resolve) => {
        release = resolve;
      });
      // An explicit simulated stale provider view; both execution-record commits are real IDB transactions.
      stale.provider.discover = async () => {
        signal();
        await delayed;
        return [];
      };
      const lateObservation = stale.reconcile(a.id, ctx);
      await started;
      const recovered = await lab.reconcile(a.id, ctx);
      release();
      const lateResult = await lateObservation;
      return {
        recovered: recovered.status,
        late: lateResult.status,
        receipt: lateResult.receiptId,
        calls: await lab.provider.calls(),
      };
    } finally {
      lab.close();
      stale.close();
    }
  });
  expect(state.recovered).toBe("succeeded");
  expect(state.late).toBe("succeeded");
  expect(state.receipt).toMatch(/^SIM-/);
  expect(state.calls).toBe(1);
});

test("reset clears both local systems and one browser context cannot see another visitor", async ({
  page,
  browser,
}) => {
  await ready(page);
  await page.getByRole("button", { name: "Approve this snapshot" }).click();
  await page
    .getByRole("button", { name: "Execute approved action", exact: true })
    .click();
  await expect(page.locator("#create-count")).toHaveText("1");
  const isolated = await browser.newContext();
  const visitor = await isolated.newPage();
  await ready(visitor);
  await expect(visitor.locator("#create-count")).toHaveText("0");
  const rows = await visitor.evaluate(async () => {
    const { ApprovalLab } = await import("/lib/kernel.js");
    const lab = await ApprovalLab.open();
    try {
      return await lab.actions("northstar");
    } finally {
      lab.close();
    }
  });
  expect(rows).toEqual([]);
  await isolated.close();
  await page.getByRole("button", { name: "Reset local lab" }).click();
  await expect(page.locator("#action-status")).toHaveText("DRAFT");
  await expect(page.locator("#create-count")).toHaveText("0");
  await page.reload();
  await expect(page.locator("#action-status")).toHaveText("DRAFT");
});
