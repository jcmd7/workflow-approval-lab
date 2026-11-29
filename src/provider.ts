/** A separate, durable local provider simulator. This module has no network API. */
import { all, committed, openDb, PROVIDER_DB, result } from "./storage.js";
import {
  receiptMatches,
  type Approval,
  type Fault,
  type Receipt,
} from "./domain.js";

export class SimulatedProvider {
  constructor(readonly db: IDBDatabase) {}
  static async open(): Promise<SimulatedProvider> {
    return new SimulatedProvider(await openDb(PROVIDER_DB));
  }
  close(): void {
    this.db.close();
  }
  async create(approval: Approval, fault: Fault): Promise<Receipt> {
    const tx = this.db.transaction(["receipts", "calls"], "readwrite", {
      durability: "strict",
    });
    const done = committed(tx);
    const receipt: Receipt = {
      id: "SIM-" + crypto.randomUUID().slice(0, 8),
      operation: approval.operation,
      workspace: approval.snapshot.workspace,
      hash: approval.hash,
      intent: structuredClone(approval.snapshot.intent),
    };
    if (fault === "receipt-mismatch")
      receipt.intent.title = "Unexpected provider result";
    tx.objectStore("calls").add({
      operation: approval.operation,
      at: new Date().toISOString(),
    });
    // No uniqueness constraint on correlation IDs: discovery must handle ambiguity.
    tx.objectStore("receipts").add(receipt);
    await done;
    if (fault === "timeout-after-create")
      throw new Error("Simulated timeout: the provider may have committed.");
    return receipt;
  }
  async discover(operation: string): Promise<Receipt[]> {
    return result<Receipt[]>(
      this.db
        .transaction("receipts")
        .objectStore("receipts")
        .index("operation")
        .getAll(operation),
    );
  }
  async verify(approval: Approval, receipt: Receipt): Promise<boolean> {
    return receiptMatches(receipt, approval);
  }
  async calls(operation?: string): Promise<number> {
    const calls = await all<{ operation: string }>(this.db, "calls");
    return calls.filter((row) => !operation || row.operation === operation)
      .length;
  }
  async receipts(): Promise<Receipt[]> {
    return all(this.db, "receipts");
  }
}
