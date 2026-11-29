// Independently written loopback test provider. No account, SDK, or external transport.
import { randomUUID } from "node:crypto";
import { open, transaction } from "./database.mjs";
import { fields, json, options, send, serve, HttpError } from "./http.mjs";
import { validateIntent, validateContext } from "../web/lib/domain.js";
const config = options(8095),
  db = open(config.db);
db.exec(
  "CREATE TABLE IF NOT EXISTS receipts(id TEXT PRIMARY KEY, operation TEXT NOT NULL, workspace TEXT NOT NULL, hash TEXT NOT NULL, intent TEXT NOT NULL); CREATE INDEX IF NOT EXISTS receipt_operation ON receipts(operation);",
);
await serve(
  async (request, response, url) => {
    if (request.method === "GET" && url.pathname === "/health")
      return send(response, 200, {
        ok: true,
        mode: "synthetic-loopback-provider",
      });
    if (request.method === "GET" && url.pathname === "/tickets") {
      const operation = url.searchParams.get("operation");
      const rows = operation
        ? db.prepare("SELECT * FROM receipts WHERE operation=?").all(operation)
        : db.prepare("SELECT * FROM receipts").all();
      return send(response, 200, {
        receipts: rows.map((row) => ({
          ...row,
          intent: JSON.parse(row.intent),
        })),
      });
    }
    if (request.method === "POST" && url.pathname === "/tickets") {
      const body = fields(
        await json(request),
        ["operation", "workspace", "hash", "intent", "fault"],
        ["operation", "workspace", "hash", "intent"],
      );
      if (
        !/^[a-f0-9]{64}$/.test(body.operation) ||
        body.hash !== body.operation
      )
        throw new HttpError(400, "Invalid operation/hash.");
      validateContext({ workspace: body.workspace, actor: "demo-operator" });
      const intent = validateIntent(body.intent);
      if (
        body.fault &&
        !["disconnect-after-commit", "receipt-mismatch"].includes(body.fault)
      )
        throw new HttpError(400, "Unknown synthetic provider fault.");
      if (body.fault === "receipt-mismatch")
        intent.title = "Unexpected synthetic provider result";
      const receipt = {
        id: "HTTP-" + randomUUID(),
        operation: body.operation,
        workspace: body.workspace,
        hash: body.hash,
        intent,
      };
      transaction(db, () =>
        db
          .prepare("INSERT INTO receipts VALUES(?,?,?,?,?)")
          .run(
            receipt.id,
            receipt.operation,
            receipt.workspace,
            receipt.hash,
            JSON.stringify(intent),
          ),
      );
      // The receipt really commits in this process before the TCP connection is dropped.
      if (body.fault === "disconnect-after-commit") return response.destroy();
      return send(response, 201, receipt);
    }
    throw new HttpError(404, "No such provider route.");
  },
  config.port,
  () => db.close(),
);
