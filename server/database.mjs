import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
export function open(path) {
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(
    "PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;",
  );
  return db;
}
export function transaction(db, work) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const value = work();
    db.exec("COMMIT");
    return value;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
export function initializeActions(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS proposals(id TEXT PRIMARY KEY, workspace TEXT NOT NULL, version INTEGER NOT NULL, intent TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS bindings(workspace TEXT PRIMARY KEY, version INTEGER NOT NULL, enabled INTEGER NOT NULL);
    INSERT OR IGNORE INTO bindings VALUES('northstar',1,1),('fieldnote',1,1);
    CREATE TABLE IF NOT EXISTS approvals(id TEXT PRIMARY KEY, operation TEXT NOT NULL, snapshot TEXT NOT NULL, hash TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS actions(id TEXT PRIMARY KEY, workspace TEXT NOT NULL, approvalId TEXT NOT NULL REFERENCES approvals(id), hash TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('fenced','uncertain','held','succeeded')), reason TEXT NOT NULL, receiptId TEXT);
    CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY, operation TEXT NOT NULL, kind TEXT NOT NULL, detail TEXT NOT NULL);
  `);
}
export function audit(db, operation, kind, detail) {
  db.prepare("INSERT INTO events(operation,kind,detail) VALUES(?,?,?)").run(
    operation,
    kind,
    detail,
  );
}
export function finish(db, id, status, reason, receiptId = null) {
  return transaction(db, () => {
    const action = db.prepare("SELECT * FROM actions WHERE id=?").get(id);
    if (!action) throw new Error("Execution record is missing.");
    if (action.status === "succeeded") return action;
    db.prepare(
      "UPDATE actions SET status=?,reason=?,receiptId=? WHERE id=?",
    ).run(status, reason, receiptId, id);
    audit(db, id, status, reason);
    return db.prepare("SELECT * FROM actions WHERE id=?").get(id);
  });
}
