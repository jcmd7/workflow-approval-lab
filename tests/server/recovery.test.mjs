import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { DatabaseSync } from "node:sqlite";
import { fixture, propose, request, intent } from "./harness.mjs";
const receipts = async (provider) =>
  (await request(provider.url, "/tickets", null, "GET")).body.receipts;

test("two independent API processes share one SQLite fence and make one HTTP create", async (t) => {
  const lab = await fixture();
  t.after(() => lab.close());
  const second = await lab.apiWorker();
  const p = await propose(lab.api);
  const results = await Promise.all([
    request(lab.api.url, p.path + "/execute", { workspace: "northstar" }),
    request(second.url, p.path + "/execute", { workspace: "northstar" }),
  ]);
  assert.ok(results.every((r) => [200, 202].includes(r.status)));
  assert.equal((await receipts(lab.provider)).length, 1);
  const result = await request(second.url, p.path + "/execute", {
    workspace: "northstar",
  });
  assert.equal(result.body.status, "succeeded");
  assert.equal((await receipts(lab.provider)).length, 1);
});
test("provider commits then drops TCP response; API restart and discovery recover without a new create", async (t) => {
  const lab = await fixture();
  t.after(() => lab.close());
  const p = await propose(lab.api);
  const first = await request(lab.api.url, p.path + "/execute", {
    workspace: "northstar",
    fault: "disconnect-after-commit",
  });
  assert.equal(first.status, 202);
  assert.equal(first.body.status, "uncertain");
  assert.equal((await receipts(lab.provider)).length, 1);
  await lab.api.stop();
  const restarted = await lab.apiWorker();
  const replay = await request(restarted.url, p.path + "/execute", {
    workspace: "northstar",
  });
  assert.equal(replay.body.status, "uncertain");
  assert.equal((await receipts(lab.provider)).length, 1);
  const recovered = await request(restarted.url, p.path + "/reconcile", {
    workspace: "northstar",
  });
  assert.equal(recovered.body.status, "succeeded");
  assert.equal(recovered.body.receiptId, (await receipts(lab.provider))[0].id);
  assert.equal((await receipts(lab.provider)).length, 1);
});
test("actual API process exit after commit leaves a durable fence and zero provider writes", async (t) => {
  const lab = await fixture();
  t.after(() => lab.close());
  const p = await propose(lab.api);
  const exited = once(lab.api.child, "exit");
  await assert.rejects(
    request(lab.api.url, p.path + "/execute", {
      workspace: "northstar",
      fault: "exit-after-fence",
    }),
  );
  assert.equal((await exited)[0], 86);
  assert.equal((await receipts(lab.provider)).length, 0);
  const restarted = await lab.apiWorker();
  const replay = await request(restarted.url, p.path + "/execute", {
    workspace: "northstar",
  });
  assert.equal(replay.body.status, "fenced");
  const recovered = await request(restarted.url, p.path + "/reconcile", {
    workspace: "northstar",
  });
  assert.equal(recovered.body.status, "uncertain");
  assert.equal((await receipts(lab.provider)).length, 0);
});
test("stale proposals, wrong workspace, unexpected fields and foreign origins are denied before provider access", async (t) => {
  const lab = await fixture();
  t.after(() => lab.close());
  const p = await propose(lab.api);
  await request(
    lab.api.url,
    `/proposals/${p.proposal.id}`,
    {
      workspace: "northstar",
      intent: { ...intent, title: "Changed after approval" },
    },
    "PATCH",
  );
  assert.equal(
    (
      await request(lab.api.url, p.path + "/execute", {
        workspace: "northstar",
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await request(lab.api.url, p.path + "/execute", {
        workspace: "fieldnote",
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await request(lab.api.url, p.path + "/execute", {
        workspace: "northstar",
        provider: "https://example.test",
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await request(
        lab.api.url,
        "/proposals",
        { workspace: "northstar", intent },
        "POST",
        { Origin: "https://example.test" },
      )
    ).status,
    403,
  );
  assert.equal((await receipts(lab.provider)).length, 0);
});
test("mismatched or ambiguous provider receipts cannot acknowledge success", async (t) => {
  const lab = await fixture();
  t.after(() => lab.close());
  const p = await propose(lab.api);
  const mismatched = await request(lab.api.url, p.path + "/execute", {
    workspace: "northstar",
    fault: "receipt-mismatch",
  });
  assert.equal(mismatched.status, 409);
  assert.equal(mismatched.body.status, "held");
  assert.equal(
    (
      await request(lab.api.url, p.path + "/reconcile", {
        workspace: "northstar",
      })
    ).body.status,
    "held",
  );
  // The provider deliberately allows duplicate correlations; recovery must observe ambiguity.
  await request(lab.provider.url, "/tickets", {
    operation: p.approval.operation,
    workspace: "northstar",
    hash: p.approval.hash,
    intent,
  });
  const ambiguous = await request(lab.api.url, p.path + "/reconcile", {
    workspace: "northstar",
  });
  assert.equal(ambiguous.body.status, "uncertain");
  assert.equal((await receipts(lab.provider)).length, 2);
});
test("SQLite evidence remains inspectable and a succeeded action stays acknowledged after later edits", async (t) => {
  const lab = await fixture();
  t.after(() => lab.close());
  const p = await propose(lab.api);
  await request(lab.api.url, p.path + "/execute", { workspace: "northstar" });
  await request(
    lab.api.url,
    `/proposals/${p.proposal.id}`,
    {
      workspace: "northstar",
      intent: { ...intent, title: "A later proposal edit" },
    },
    "PATCH",
  );
  assert.equal(
    (
      await request(lab.api.url, p.path + "/execute", {
        workspace: "northstar",
      })
    ).body.status,
    "succeeded",
  );
  const evidence = await request(
    lab.api.url,
    `/actions/${p.approval.operation}?workspace=northstar`,
    null,
    "GET",
  );
  assert.deepEqual(
    evidence.body.events.map((e) => e.kind),
    ["approved", "fenced", "succeeded", "replay"],
  );
  const db = new DatabaseSync(lab.actionDb);
  try {
    assert.equal(db.prepare("SELECT count(*) AS n FROM actions").get().n, 1);
  } finally {
    db.close();
  }
});

test("local transport rejects non-loopback provider configuration and oversized request bodies", async (t) => {
  const { providerUrl } = await import("../../server/http.mjs");
  assert.throws(() => providerUrl("https://example.test/"));
  assert.throws(() => providerUrl("http://name:password@127.0.0.1:8095/"));
  const lab = await fixture();
  t.after(() => lab.close());
  const response = await request(lab.api.url, "/proposals", {
    workspace: "northstar",
    intent: { ...intent, description: "x".repeat(20000) },
  });
  assert.equal(response.status, 413);
  assert.equal((await receipts(lab.provider)).length, 0);
});

// A redirect must not turn a fixed local provider into an arbitrary outbound fetch.
test("provider redirects are not followed", async (t) => {
  const { createServer } = await import("node:http");
  const { start } = await import("./harness.mjs");
  const lab = await fixture();
  t.after(() => lab.close());
  let targetRequests = 0;
  const target = createServer((req, res) => {
    targetRequests++;
    res.end("{}");
  });
  await new Promise((resolve) => target.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => target.close(resolve)));
  const redirect = createServer((req, res) => {
    res.writeHead(302, {
      Location: `http://127.0.0.1:${target.address().port}/tickets`,
    });
    res.end();
  });
  await new Promise((resolve) => redirect.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => redirect.close(resolve)));
  const api = await start(
    "api",
    lab.dir + "/redirect.sqlite",
    `http://127.0.0.1:${redirect.address().port}`,
  );
  t.after(() => api.stop());
  const p = await propose(api);
  const result = await request(api.url, p.path + "/execute", {
    workspace: "northstar",
  });
  assert.equal(result.body.status, "uncertain");
  assert.equal(targetRequests, 0);
});
