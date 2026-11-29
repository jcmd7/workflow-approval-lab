import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canonical,
  digest,
  snapshot,
  validateIntent,
  receiptMatches,
} from "../web/lib/domain.js";

const context = { workspace: "northstar", actor: "demo-operator" };
const proposal = () => ({
  id: "synthetic-proposal",
  workspace: "northstar",
  version: 1,
  intent: {
    title: "Review demo onboarding",
    description: "A fictional local follow-up.",
    priority: "normal",
  },
});

test("canonical approval hashes ignore object key order but preserve payload changes", async () => {
  assert.equal(
    await digest({ z: 1, a: { y: 2, x: 3 } }),
    await digest({ a: { x: 3, y: 2 }, z: 1 }),
  );
  assert.notEqual(
    await digest({ title: "First" }),
    await digest({ title: "Second" }),
  );
});
test("unsupported JSON values cannot be included in an approval", () => {
  for (const value of [
    NaN,
    Infinity,
    undefined,
    () => {},
    { missing: undefined },
  ])
    assert.throws(() => canonical(value));
});
test("proposal fields are allowlisted and priority is constrained", () => {
  assert.throws(
    () =>
      validateIntent({
        ...proposal().intent,
        providerUrl: "https://example.test",
      }),
    /Unexpected/,
  );
  assert.throws(
    () => validateIntent({ ...proposal().intent, priority: "admin" }),
    /priority/,
  );
  assert.throws(
    () => validateIntent({ ...proposal().intent, title: " " }),
    /Title/,
  );
  assert.throws(
    () =>
      validateIntent({ ...proposal().intent, description: "a".repeat(501) }),
    /Description/,
  );
});
test("workspace and simulated operator context are explicit", () => {
  assert.throws(
    () => snapshot(proposal(), { ...context, workspace: "fieldnote" }),
    /Workspace/,
  );
  assert.throws(
    () => snapshot(proposal(), { ...context, actor: "another-actor" }),
    /operator/,
  );
});
test("proposal and capability versions change the approval identity", async () => {
  const base = await digest(snapshot(proposal(), context, 1));
  assert.notEqual(
    base,
    await digest(snapshot({ ...proposal(), version: 2 }, context, 1)),
  );
  assert.notEqual(base, await digest(snapshot(proposal(), context, 2)));
});
test("the snapshot owns its payload and fixes the simulator/environment", () => {
  const original = proposal();
  const bound = snapshot(
    { ...original, provider: "untrusted", extra: "discard" },
    context,
  );
  original.intent.title = "Changed later";
  assert.equal(bound.intent.title, "Review demo onboarding");
  assert.equal(bound.provider, "local-simulator");
  assert.equal(bound.environment, "browser-lab");
  assert.equal("extra" in bound, false);
});
test("a matching correlation ID does not excuse receipt payload or scope mismatch", () => {
  const bound = snapshot(proposal(), context);
  const approval = {
    snapshot: bound,
    hash: "fixture-hash",
    operation: "fixture-operation",
  };
  const receipt = {
    id: "SIM-fixture",
    workspace: "northstar",
    operation: approval.operation,
    hash: approval.hash,
    intent: { ...bound.intent },
  };
  assert.equal(receiptMatches(receipt, approval), true);
  assert.equal(
    receiptMatches(
      { ...receipt, intent: { ...receipt.intent, title: "Wrong content" } },
      approval,
    ),
    false,
  );
  assert.equal(
    receiptMatches({ ...receipt, workspace: "fieldnote" }, approval),
    false,
  );
  assert.equal(receiptMatches({ ...receipt, hash: "other" }, approval), false);
});
