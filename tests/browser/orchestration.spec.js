import { test, expect } from "@playwright/test";
async function begin(page, scenario = "none") {
  await page.goto("/");
  await page.locator("#scenario").selectOption(scenario);
  await page.getByRole("button", { name: "Start workflow" }).click();
  await expect(page.locator("#run-status")).toHaveText("Waiting for review");
}
async function approve(page) {
  await page
    .getByRole("button", { name: "Approve proposal", exact: true })
    .click();
  await expect(page.locator("#execute")).toBeVisible();
}
test("complete workflow has real step inputs, verified output and durable history", async ({
  page,
}, info) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await begin(page);
  await page
    .getByRole("button", { name: "Gather context: Completed", exact: true })
    .click();
  await expect(page.locator("#step-content")).toContainText(
    "Never change permissions automatically",
  );
  await approve(page);
  await page.locator("#execute").click();
  await expect(page.locator("#calls")).toHaveText("1");
  await page.locator("#verify").click();
  await page.locator("#record").click();
  await expect(page.locator("#run-status")).toHaveText("Completed");
  await expect(page.locator("#completed")).toHaveText("7 / 7");
  await expect(page.locator("#outcome")).toContainText("SIM-");
  const location = page.url();
  await page.reload();
  await expect(page.locator("#run-status")).toHaveText("Completed");
  await expect(page.locator("#calls")).toHaveText("1");
  expect(page.url()).toBe(location);
  await expect(page.locator("#timeline li")).toHaveCount(10);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(errors).toEqual([]);
  await page.screenshot({
    path: info.outputPath("orchestration.png"),
    fullPage: true,
  });
});
test("lost provider response blocks dependents, then recovers without creating another ticket", async ({
  page,
}) => {
  await begin(page, "timeout-after-create");
  await approve(page);
  await page.locator("#execute").click();
  await expect(page.locator("#run-status")).toHaveText("Needs recovery");
  await expect(page.locator("#map li[data-state=blocked]")).toHaveCount(2);
  await expect(page.locator("#verify")).toBeHidden();
  await expect(page.locator("#calls")).toHaveText("1");
  await page.reload();
  await expect(page.locator("#recover")).toBeVisible();
  await page.locator("#recover").click();
  await expect(page.locator("#verify")).toBeVisible();
  await expect(page.locator("#calls")).toHaveText("1");
  await page.locator("#verify").click();
  await page.locator("#record").click();
  await expect(page.locator("#completed")).toHaveText("7 / 7");
});
test("rejection records a reason, prevents execution, and survives refresh", async ({
  page,
}) => {
  await begin(page);
  await page
    .locator("#reject-reason")
    .fill("Confirm the workspace owner first.");
  await page.locator("#reject").click();
  await expect(page.locator("#run-status")).toHaveText("Rejected");
  await expect(page.locator("#calls")).toHaveText("0");
  await expect(page.locator("#map li[data-state=blocked]")).toHaveCount(3);
  await page.reload();
  await expect(page.locator("#step-reason")).toContainText(
    "Confirm the workspace owner first.",
  );
  const errors = await page.evaluate(async () => {
    const { SupportWorkflow } = await import("/lib/orchestration.js");
    const app = await SupportWorkflow.open(),
      id = new URL(location.href).searchParams.get("run");
    try {
      return await app.execute(id).then(
        () => "",
        (e) => e.message,
      );
    } finally {
      app.close();
    }
  });
  expect(errors).toContain("Human approval");
});
test("mismatched receipt stays held and never releases dependent steps", async ({
  page,
}) => {
  await begin(page, "receipt-mismatch");
  await approve(page);
  await page.locator("#execute").click();
  await expect(page.locator("#run-status")).toHaveText("Held for review");
  await page.locator("#recover").click();
  await expect(page.locator("#verify")).toBeHidden();
  await expect(page.locator("#calls")).toHaveText("1");
  await expect(page.locator("#step-reason")).toContainText("differs");
});
test("two tabs share a workflow; concurrent execution creates one ticket", async ({
  page,
  context,
}) => {
  await begin(page);
  await approve(page);
  const other = await context.newPage();
  await other.goto(page.url());
  const execute = () => {
    return page.evaluate(async () => {
      const { SupportWorkflow } = await import("/lib/orchestration.js");
      const app = await SupportWorkflow.open(),
        id = new URL(location.href).searchParams.get("run");
      try {
        return await app.execute(id);
      } finally {
        app.close();
      }
    });
  };
  await Promise.all([
    execute(),
    other.evaluate(async () => {
      const { SupportWorkflow } = await import("/lib/orchestration.js");
      const app = await SupportWorkflow.open(),
        id = new URL(location.href).searchParams.get("run");
      try {
        return await app.execute(id);
      } finally {
        app.close();
      }
    }),
  ]);
  await page.reload();
  await expect(page.locator("#calls")).toHaveText("1");
  await page.locator("#verify").click();
  await page.locator("#record").click();
  await expect(page.locator("#run-status")).toHaveText("Completed");
  await other.reload();
  await expect(other.locator("#run-status")).toHaveText("Completed");
  await expect(other.locator("#calls")).toHaveText("1");
});
test("dependency gates hold before approval and changed proposal cannot silently execute", async ({
  page,
}) => {
  await begin(page);
  const gates = await page.evaluate(async () => {
    const { SupportWorkflow } = await import("/lib/orchestration.js");
    const app = await SupportWorkflow.open(),
      id = new URL(location.href).searchParams.get("run");
    try {
      return await Promise.all(
        ["execute", "verify", "record"].map((method) =>
          app[method](id).then(
            () => false,
            () => true,
          ),
        ),
      );
    } finally {
      app.close();
    }
  });
  expect(gates).toEqual([true, true, true]);
  await approve(page);
  await page.evaluate(async () => {
    const { SupportWorkflow } = await import("/lib/orchestration.js");
    const app = await SupportWorkflow.open(),
      run = await app.get(new URL(location.href).searchParams.get("run")),
      proposal = await app.lab.proposal(run.proposalId);
    await app.lab.edit(
      proposal.id,
      { workspace: "northstar", actor: "demo-operator" },
      { ...proposal.intent, title: "Changed after approval" },
    );
    app.close();
  });
  await page.locator("#execute").click();
  await expect(page.locator("#calls")).toHaveText("0");
  await expect(page.locator("#step-reason")).toContainText(
    "changed after approval",
  );
});
test("second request changes context, priority and output; early approval change is held", async ({
  page,
}) => {
  await page.goto("/");
  await page.locator("#request").selectOption("REQ-1043");
  await page.locator("#start").click();
  await expect(page.locator("#step-content")).toContainText(
    "Billing operations",
  );
  await expect(page.locator("#step-content")).toContainText("normal");
  await page.evaluate(async () => {
    const { SupportWorkflow } = await import("/lib/orchestration.js");
    const app = await SupportWorkflow.open(),
      run = await app.get(new URL(location.href).searchParams.get("run")),
      proposal = await app.lab.proposal(run.proposalId);
    await app.lab.edit(
      proposal.id,
      { workspace: "northstar", actor: "demo-operator" },
      { ...proposal.intent, title: "Unexpected change" },
    );
    app.close();
  });
  await page.locator("#approve").click();
  await expect(page.locator("#notice")).toContainText("Proposal changed");
  await expect(page.locator("#calls")).toHaveText("0");
});
test("a saved running step resumes through the durable action fence after UI interruption", async ({
  page,
}) => {
  await begin(page);
  await approve(page);
  await page.evaluate(async () => {
    const { SupportWorkflow } = await import("/lib/orchestration.js");
    const app = await SupportWorkflow.open(),
      id = new URL(location.href).searchParams.get("run"),
      run = await app.get(id);
    await app.lab.execute(run.approvalId, {
      workspace: "northstar",
      actor: "demo-operator",
    });
    run.nodes.execute.status = "running";
    const tx = app.lab.db.transaction("runs", "readwrite");
    tx.objectStore("runs").put(run);
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onerror = reject;
    });
    app.close();
  });
  await page.reload();
  await expect(page.locator("#resume")).toBeVisible();
  await page.locator("#resume").click();
  await expect(page.locator("#verify")).toBeVisible();
  await expect(page.locator("#calls")).toHaveText("1");
});
test("database migration preserves prior proposals while adding workflow run storage", async ({
  page,
}) => {
  await page.goto("/showcase-base.css");
  await page.evaluate(async () => {
    const name = "automation-lab-actions-v1";
    await new Promise((resolve, reject) => {
      const req = indexedDB.deleteDatabase(name);
      req.onsuccess = resolve;
      req.onerror = reject;
    });
    await new Promise((resolve, reject) => {
      const req = indexedDB.open(name, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const store of ["proposals", "approvals", "actions"])
          db.createObjectStore(store, { keyPath: "id" });
        db.createObjectStore("events", { keyPath: "id", autoIncrement: true });
        const bindings = db.createObjectStore("bindings", {
          keyPath: "workspace",
        });
        bindings.add({ workspace: "northstar", version: 1, enabled: true });
        bindings.add({ workspace: "fieldnote", version: 1, enabled: true });
        req.transaction.objectStore("proposals").add({
          id: "legacy-proposal",
          workspace: "northstar",
          version: 1,
          intent: {
            title: "Existing local proposal",
            description: "Retain this record across the schema migration.",
            priority: "normal",
          },
        });
      };
      req.onsuccess = () => {
        req.result.close();
        resolve();
      };
      req.onerror = reject;
    });
  });
  await begin(page);
  const state = await page.evaluate(async () => {
    const { SupportWorkflow } = await import("/lib/orchestration.js");
    const app = await SupportWorkflow.open();
    try {
      return {
        title: (await app.lab.proposal("legacy-proposal")).intent.title,
        version: app.lab.db.version,
        runs: (await app.list()).length,
      };
    } finally {
      app.close();
    }
  });
  expect(state).toEqual({
    title: "Existing local proposal",
    version: 2,
    runs: 1,
  });
});

test("mismatch can close for manual review without retries, and closure is durable and terminal", async ({
  page,
}) => {
  await begin(page, "receipt-mismatch");
  await approve(page);
  await page.locator("#execute").click();
  await expect(page.locator("#run-status")).toHaveText("Held for review");
  await page
    .locator("#escalation-reason")
    .fill("Compare the unexpected ticket with the approved request.");
  await page.locator("#escalate").click();
  await expect(page.locator("#run-status")).toHaveText("Escalated");
  await expect(page.locator("#outcome")).toContainText(
    "Saved for manual review",
  );
  await expect(page.locator("#calls")).toHaveText("1");
  await page.reload();
  await expect(page.locator("#run-status")).toHaveText("Escalated");
  await expect(page.locator("#recover")).toBeHidden();
  const result = await page.evaluate(async () => {
    const { SupportWorkflow } = await import("/lib/orchestration.js");
    const app = await SupportWorkflow.open(),
      id = new URL(location.href).searchParams.get("run");
    try {
      const before = await app.get(id);
      const denied = await Promise.all(
        ["execute", "recover", "verify", "record"].map((method) =>
          app[method](id).then(
            () => false,
            () => true,
          ),
        ),
      );
      const after = await app.escalate(
        id,
        "A second attempt must not replace the original reason.",
      );
      return {
        denied,
        reason: after.closure.reason,
        events: after.events.length === before.events.length,
        calls: await app.calls(after),
      };
    } finally {
      app.close();
    }
  });
  expect(result).toEqual({
    denied: [true, true, true, true],
    reason: "Compare the unexpected ticket with the approved request.",
    events: true,
    calls: 1,
  });
});

test("first visit highlights lost-response recovery and brings the review action into view", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator("#scenario")).toHaveValue("timeout-after-create");
  await page.locator("#start").click();
  await expect(page.locator("#approve")).toBeVisible();
  await expect(page.locator("#approve")).toBeInViewport();
  await expect(page.locator("#action-proposal")).toContainText("Cedar Studio");
});
