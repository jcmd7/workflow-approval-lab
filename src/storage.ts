/** IndexedDB commits are real local transactions, not server authorization. */
import type { Event } from "./domain.js";
export const ACTION_DB = "automation-lab-actions-v1";
export const PROVIDER_DB = "automation-lab-provider-v1";

export function openDb(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, name === ACTION_DB ? 2 : 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (name === ACTION_DB) {
        if (!db.objectStoreNames.contains("runs"))
          db.createObjectStore("runs", { keyPath: "id" });
        if (!db.objectStoreNames.contains("proposals")) {
          db.createObjectStore("proposals", { keyPath: "id" });
          db.createObjectStore("approvals", { keyPath: "id" });
          db.createObjectStore("actions", { keyPath: "id" });
          db.createObjectStore("events", {
            keyPath: "id",
            autoIncrement: true,
          });
          const bindings = db.createObjectStore("bindings", {
            keyPath: "workspace",
          });
          bindings.add({ workspace: "northstar", version: 1, enabled: true });
          bindings.add({ workspace: "fieldnote", version: 1, enabled: true });
        }
      } else {
        const receipts = db.createObjectStore("receipts", { keyPath: "id" });
        receipts.createIndex("operation", "operation");
        db.createObjectStore("calls", { keyPath: "id", autoIncrement: true });
      }
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

export function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export function committed(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () =>
      reject(transaction.error || new Error("Local transaction aborted."));
    transaction.onerror = () =>
      reject(transaction.error || new Error("Local transaction failed."));
  });
}

export function event(
  transaction: IDBTransaction,
  entry: Omit<Event, "at">,
): void {
  transaction
    .objectStore("events")
    .add({ ...entry, at: new Date().toISOString() });
}

export async function read<T>(
  db: IDBDatabase,
  store: string,
  key: IDBValidKey,
): Promise<T | undefined> {
  return result<T | undefined>(
    db.transaction(store).objectStore(store).get(key),
  );
}

export async function all<T>(db: IDBDatabase, store: string): Promise<T[]> {
  return result<T[]>(db.transaction(store).objectStore(store).getAll());
}

export async function resetDatabases(): Promise<void> {
  for (const name of [ACTION_DB, PROVIDER_DB])
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase(name);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
      request.onblocked = () =>
        reject(new Error("Close other lab tabs before resetting."));
    });
}
