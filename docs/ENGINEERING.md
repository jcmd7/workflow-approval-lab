# Engineering notes

## Data model

The action database contains proposals, approvals, actions, capability bindings and events. Proposal revisions and capability versions are monotonic counters within their respective local records. Approval snapshots bind the proposal identity/version, validated payload, workspace, simulated operator, fixed provider/environment and capability version. The operation ID is a canonical snapshot hash, so repeated approvals for identical context address the same operation.

The independent provider database contains create-call records and receipts. Its correlation index is intentionally not unique. Discovery must distinguish zero, one and multiple matches instead of assuming a correlation key guarantees a unique correct result.

## Write ordering

Execution verifies approval integrity before opening a short read-write transaction. Within that transaction, it first returns an existing action if present. Only a new action rechecks the current proposal and enabled capability version. It writes the fence and audit event atomically, waits for commit, and then accesses the simulated provider.

Two tabs use separate database connections. Their read-write action transactions serialize, so only one can create the action record. A replay does not clear or replace a fence, including after a timeout or simulated interruption.

The local provider commits its call record and receipt in its own database transaction. A timeout can be raised after that commit. The action database can therefore say uncertain while a provider receipt already exists. This is a genuine separation of local commits, with an explicitly injected provider fault—not a call to an external service.

## Recovery

Discovery never calls provider create. Zero or multiple matches leave the action uncertain. One match must agree on operation, workspace, hash and actual payload. A payload mismatch remains held even if its correlation ID/hash fields look correct. Success is terminal; a delayed negative observer cannot downgrade a recorded success.

The simulated interruption stops after the fence and before the provider call. It does not literally kill a process. Refresh tests verify that the resulting records persist, and replay/discovery cannot manufacture a new create from the absence of a receipt.

## Trust and privacy

Every identity and permission is simulated. A browser owner can edit IndexedDB records, recompute hashes and run code outside the lab's API. Logical scope checks are not server authentication or secure tenant isolation. Separate browser contexts isolate local visitor storage; they do not test a shared backend's authorization.

No provider SDK, account binding, credential, third-party script/font or network gateway is included. The provider implementation exposes only local IndexedDB operations. Source, fixtures and UI were written independently for this lab; the original private project is neither imported nor deployed.

Only synthetic proposal IDs, approval IDs, workspace and scenario pointers are saved in session storage. IndexedDB records are local synthetic state. No analytics or outgoing API calls are implemented. Initial static asset requests still reach the hosting provider.

## Known limits and next steps

No trusted clock, signed grant, permission expiry, real cancellation or provider rate limiting is modelled. Transactions are browser-managed; clearing or eviction removes local guarantees. The provider shares the JavaScript client and origin with the lab despite being stored separately. Real integrations require trusted server enforcement, durable server-side fencing, independent provider contracts, access controls and operational recovery design.

## Server companion

The separate [SQLite/HTTP companion](SERVER-COMPANION.md) uses the public domain contracts across real loopback services and separate SQLite databases. It is runnable from source and acceptance-tested across process exit/restart. The hosted UI remains the browser implementation. Neither implementation supplies production authentication.

## Product workflow layer (2026-11-29)

The root now runs a bounded support follow-up. The original action UI remains at `/approval-lab.html`; existing action and server contracts are unchanged. `src/orchestration.ts` adds persisted runs, actual policy lookup and proposal preparation, approval/rejection, dependency gates, receipt verification and recorded output. `src/showcase.ts` renders the graph and inspector from these records. [Orchestration architecture](ORCHESTRATION.md) documents transactions, crash windows, Web Locks, schema migration, acceptance cases and boundaries.
