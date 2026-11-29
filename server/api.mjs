// Local server companion; simulated operator context is not production authentication.
import { randomUUID } from "node:crypto";
import {
  open,
  initializeActions,
  transaction,
  audit,
  finish,
} from "./database.mjs";
import {
  fields,
  json,
  options,
  send,
  serve,
  providerUrl,
  HttpError,
} from "./http.mjs";
import {
  canonical,
  digest,
  snapshot,
  validateContext,
  validateIntent,
  receiptMatches,
} from "../web/lib/domain.js";
const config = options(8094),
  provider = providerUrl(config.provider),
  db = open(config.db);
initializeActions(db);
const context = (workspace) => {
  const value = { workspace, actor: "demo-operator" };
  validateContext(value);
  return value;
};
const proposal = (id) => {
  const row = db.prepare("SELECT * FROM proposals WHERE id=?").get(id);
  if (!row) throw new HttpError(404, "Unknown proposal.");
  return { ...row, intent: JSON.parse(row.intent) };
};
async function approval(id, ctx) {
  const row = db.prepare("SELECT * FROM approvals WHERE id=?").get(id);
  if (!row) throw new HttpError(404, "Unknown approval.");
  const value = { ...row, snapshot: JSON.parse(row.snapshot) };
  const bound = snapshot(value.snapshot, ctx, value.snapshot.bindingVersion);
  if (
    canonical(bound) !== canonical(value.snapshot) ||
    (await digest(bound)) !== value.hash ||
    value.operation !== value.hash
  )
    throw new HttpError(409, "Approval integrity check failed.");
  return value;
}
function matches(receipt, approved) {
  try {
    return receiptMatches(receipt, approved);
  } catch {
    return false;
  }
}
async function providerRequest(path, body) {
  // No automatic retry: a failed response can follow an already committed provider effect.
  const response = await fetch(provider + path, {
    method: body ? "POST" : "GET",
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(2000),
    redirect: "error",
  });
  if (!response.ok) throw new Error("Synthetic provider response failed.");
  return response.json();
}
await serve(
  async (request, response, url) => {
    if (request.method === "GET" && url.pathname === "/health")
      return send(response, 200, { ok: true, mode: "local-sqlite-companion" });
    if (request.method === "GET" && url.pathname.startsWith("/actions/")) {
      const row = db
        .prepare("SELECT * FROM actions WHERE id=? AND workspace=?")
        .get(
          url.pathname.slice(9),
          context(url.searchParams.get("workspace")).workspace,
        );
      if (!row) throw new HttpError(404, "No matching local action.");
      return send(response, 200, {
        action: row,
        events: db
          .prepare("SELECT * FROM events WHERE operation=? ORDER BY id")
          .all(row.id),
      });
    }
    if (request.method === "POST" && url.pathname === "/proposals") {
      const body = fields(await json(request), ["workspace", "intent"]),
        ctx = context(body.workspace);
      const value = {
        id: randomUUID(),
        workspace: ctx.workspace,
        version: 1,
        intent: validateIntent(body.intent),
      };
      db.prepare("INSERT INTO proposals VALUES(?,?,?,?)").run(
        value.id,
        value.workspace,
        value.version,
        JSON.stringify(value.intent),
      );
      return send(response, 201, value);
    }
    const match = url.pathname.match(/^\/proposals\/([\w-]+)(?:\/(approve))?$/);
    if (match && request.method === "PATCH" && !match[2]) {
      const body = fields(await json(request), ["workspace", "intent"]),
        ctx = context(body.workspace);
      const next = transaction(db, () => {
        const row = proposal(match[1]);
        snapshot(row, ctx);
        const intent = validateIntent(body.intent);
        db.prepare(
          "UPDATE proposals SET version=version+1,intent=? WHERE id=?",
        ).run(JSON.stringify(intent), row.id);
        return proposal(row.id);
      });
      return send(response, 200, next);
    }
    if (match && request.method === "POST" && match[2] === "approve") {
      const body = fields(await json(request), ["workspace"]),
        ctx = context(body.workspace),
        current = proposal(match[1]);
      const binding = db
        .prepare("SELECT * FROM bindings WHERE workspace=?")
        .get(ctx.workspace);
      if (!binding.enabled) throw new HttpError(409, "Capability is paused.");
      const bound = snapshot(current, ctx, binding.version),
        hash = await digest(bound),
        value = { id: randomUUID(), operation: hash, snapshot: bound, hash };
      transaction(db, () => {
        const latest = db
          .prepare("SELECT * FROM bindings WHERE workspace=?")
          .get(ctx.workspace);
        if (
          !latest.enabled ||
          latest.version !== binding.version ||
          canonical(proposal(current.id)) !== canonical(current)
        )
          throw new HttpError(
            409,
            "Proposal or capability changed during approval.",
          );
        db.prepare("INSERT INTO approvals VALUES(?,?,?,?)").run(
          value.id,
          hash,
          canonical(bound),
          hash,
        );
        audit(
          db,
          hash,
          "approved",
          "Exact proposal and capability version approved.",
        );
      });
      return send(response, 201, value);
    }
    const actionRoute = url.pathname.match(
      /^\/approvals\/([\w-]+)\/(execute|reconcile)$/,
    );
    if (actionRoute && request.method === "POST") {
      const body = fields(
          await json(request),
          ["workspace", "fault"],
          ["workspace"],
        ),
        ctx = context(body.workspace),
        approved = await approval(actionRoute[1], ctx);
      if (actionRoute[2] === "reconcile") {
        if (body.fault)
          throw new HttpError(400, "Discovery does not accept faults.");
        const current = db
          .prepare("SELECT * FROM actions WHERE id=?")
          .get(approved.operation);
        if (!current) throw new HttpError(409, "No execution fence exists.");
        if (current.status === "succeeded") return send(response, 200, current);
        let receipts;
        try {
          ({ receipts } = await providerRequest(
            "/tickets?operation=" + approved.operation,
          ));
        } catch {
          return send(
            response,
            202,
            finish(
              db,
              approved.operation,
              "uncertain",
              "Discovery failed; fence retained.",
            ),
          );
        }
        if (!Array.isArray(receipts) || receipts.length !== 1)
          return send(
            response,
            202,
            finish(
              db,
              approved.operation,
              "uncertain",
              "Discovery is missing or ambiguous; no create retry.",
            ),
          );
        if (!matches(receipts[0], approved))
          return send(
            response,
            409,
            finish(
              db,
              approved.operation,
              "held",
              "Discovered receipt does not match approval.",
            ),
          );
        return send(
          response,
          200,
          finish(
            db,
            approved.operation,
            "succeeded",
            "Recovered an existing HTTP provider receipt.",
            receipts[0].id,
          ),
        );
      }
      const fault = body.fault || "none";
      if (
        ![
          "none",
          "exit-after-fence",
          "disconnect-after-commit",
          "receipt-mismatch",
        ].includes(fault)
      )
        throw new HttpError(400, "Unknown lab fault.");
      const claimed = transaction(db, () => {
        const existing = db
          .prepare("SELECT * FROM actions WHERE id=?")
          .get(approved.operation);
        if (existing) {
          audit(db, existing.id, "replay", "Existing durable record returned.");
          return { existing };
        }
        const binding = db
          .prepare("SELECT * FROM bindings WHERE workspace=?")
          .get(ctx.workspace);
        if (
          !binding.enabled ||
          binding.version !== approved.snapshot.bindingVersion ||
          canonical(
            snapshot(proposal(approved.snapshot.id), ctx, binding.version),
          ) !== canonical(approved.snapshot)
        )
          throw new HttpError(
            409,
            "Proposal or capability changed after approval.",
          );
        db.prepare("INSERT INTO actions VALUES(?,?,?,?,?,?,NULL)").run(
          approved.operation,
          ctx.workspace,
          approved.id,
          approved.hash,
          "fenced",
          "Execution claim committed before HTTP access.",
        );
        audit(
          db,
          approved.operation,
          "fenced",
          "SQLite execution claim acquired.",
        );
        return { claimed: true };
      });
      if (claimed.existing) return send(response, 200, claimed.existing);
      // This deliberately terminates the actual child process after the SQLite commit.
      if (fault === "exit-after-fence") {
        db.close();
        process.exit(86);
      }
      let receipt;
      try {
        receipt = await providerRequest("/tickets", {
          operation: approved.operation,
          workspace: ctx.workspace,
          hash: approved.hash,
          intent: approved.snapshot.intent,
          ...(fault === "none" ? {} : { fault }),
        });
      } catch {
        return send(
          response,
          202,
          finish(
            db,
            approved.operation,
            "uncertain",
            "HTTP outcome unknown; discover before further action.",
          ),
        );
      }
      if (!matches(receipt, approved))
        return send(
          response,
          409,
          finish(
            db,
            approved.operation,
            "held",
            "Provider receipt differs from approved payload.",
          ),
        );
      return send(
        response,
        200,
        finish(
          db,
          approved.operation,
          "succeeded",
          "HTTP receipt matches the approved snapshot.",
          receipt.id,
        ),
      );
    }
    throw new HttpError(404, "No such local API route.");
  },
  config.port,
  () => db.close(),
);
