import { test } from "node:test";
import assert from "node:assert/strict";
import { gatherContext, propose, requests } from "../web/lib/orchestration.js";
test("request topic selects the relevant policy and changes the actual proposal and routing", () => {
  const access = gatherContext(requests[0]),
    billing = gatherContext(requests[1]);
  assert.equal(access.id, "KB-ACCESS");
  assert.equal(billing.id, "KB-BILLING");
  const a = propose(requests[0], access),
    b = propose(requests[1], billing);
  assert.equal(a.priority, "high");
  assert.equal(b.priority, "normal");
  assert.match(a.description, /Support operations/);
  assert.match(b.description, /Billing operations/);
  assert.notEqual(a.title, b.title);
});
