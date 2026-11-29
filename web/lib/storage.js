export const ACTION_DB = "automation-lab-actions-v1";
export const PROVIDER_DB = "automation-lab-provider-v1";
export function openDb(name) {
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
            }
            else {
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
export function result(request) {
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}
export function committed(transaction) {
    return new Promise((resolve, reject) => {
        transaction.oncomplete = () => resolve();
        transaction.onabort = () => reject(transaction.error || new Error("Local transaction aborted."));
        transaction.onerror = () => reject(transaction.error || new Error("Local transaction failed."));
    });
}
export function event(transaction, entry) {
    transaction
        .objectStore("events")
        .add({ ...entry, at: new Date().toISOString() });
}
export async function read(db, store, key) {
    return result(db.transaction(store).objectStore(store).get(key));
}
export async function all(db, store) {
    return result(db.transaction(store).objectStore(store).getAll());
}
export async function resetDatabases() {
    for (const name of [ACTION_DB, PROVIDER_DB])
        await new Promise((resolve, reject) => {
            const request = indexedDB.deleteDatabase(name);
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
            request.onblocked = () => reject(new Error("Close other lab tabs before resetting."));
        });
}
