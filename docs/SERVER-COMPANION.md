# SQLite and HTTP server companion

The browser lab explains the workflow interactively. This independently written local companion demonstrates execution across real HTTP connections and separate processes, with SQLite state surviving an API restart. It does not import the private application's code.

## One-command scenario

```sh
npm ci
npm run demo:server
```

The command creates a temporary directory, starts a provider process and API process on random loopback ports, and submits a synthetic onboarding proposal. The provider commits a receipt and drops the TCP connection before replying. The API records an uncertain result. The command restarts the API against the same database, replays the approval, and discovers the existing provider receipt. It asserts one provider create and then removes only its temporary files.

Expected states: `uncertain → API restart → replay remains uncertain → discovery succeeds, providerCreates: 1`. Receipt IDs are random.

## Inspect persistent state yourself

Use Node 22.18+ from `.nvmrc`. These commands require two terminals:

```sh
node server/provider.mjs --db .cache/provider.sqlite --port 8095
node server/api.mjs --db .cache/actions.sqlite --port 8094 --provider http://127.0.0.1:8095
```

The startup message prints the local URL. No credential is required. Database files and SQLite journal files are ignored by Git. Stop the processes before deliberately clearing lab state. The automated demo and tests use their own temporary directories.

| Route | JSON body or query | Behavior |
| --- | --- | --- |
| `POST /proposals` | `{workspace, intent}` | Create a synthetic proposal; intent has title, description and normal/high priority. |
| `PATCH /proposals/:id` | `{workspace, intent}` | Change payload and increment proposal version. |
| `POST /proposals/:id/approve` | `{workspace}` | Bind the exact snapshot, operator context and capability version. |
| `POST /approvals/:id/execute` | `{workspace, fault?}` | Claim one SQLite execution fence before provider access; replay returns existing state. |
| `POST /approvals/:id/reconcile` | `{workspace}` | Discover receipts without issuing create. |
| `GET /actions/:operation?workspace=northstar` | none | Inspect action state and ordered events. |
| `GET /health` | none | Confirm local service readiness. |

Workspaces are the fictional `northstar` and `fieldnote`; the operator is simulated `demo-operator`. This is not an authenticated API.

Execute can inject `disconnect-after-commit`, `receipt-mismatch`, or `exit-after-fence`. The last option intentionally exits the API process with code 86 after its SQLite commit. These controls exist only for the local lab. They are not hosted by the public browser demo.

## Write ordering

The API validates a stored approval and computes its digest before taking a database write lock. In a short `BEGIN IMMEDIATE` transaction it returns an existing action or checks the current proposal/capability, inserts the unique action record and audit event, and commits. HTTP access occurs after commit.

The provider owns a separate SQLite file in another process. It commits its receipt before responding. There is no transaction spanning these two systems. Dropping the response after the provider commit creates a real uncertain network outcome. An API process exit after the fence but before HTTP access leaves a durable claim with no provider effect.

Discovery distinguishes zero, one and multiple receipts. A single receipt must match operation, workspace, hash and actual payload. Success cannot be downgraded by a later finish call. A permanent fence intentionally prevents automatic create retry when discovery finds nothing.

SQLite uses WAL, full synchronous commits, a busy timeout, prepared statements and a primary-key execution fence. This is evidence about this local setup, not certification of power-loss behavior or all distributed failure modes.

## Meaningful acceptance

`npm run test:server` exercises two independent API processes sharing one database, a provider commit followed by TCP disconnect, an actual API exit and restart, stale/wrong-scope denial, mismatched and ambiguous receipts, and persisted event inspection. The tests inspect provider effects separately from API state.

Browser tests continue to cover the interactive IndexedDB implementation, including stale observations and capability-version changes. These are two separate implementations of the public contracts; neither is the private original system.

## Local boundary

Services listen only on IPv4 loopback. Request Host and Origin are checked; request bodies require JSON and are limited to 16 KiB. The provider URL must be a fixed `http://127.0.0.1:PORT` origin supplied at startup. The API cannot accept an arbitrary provider URL from a request, and it refuses provider redirects.

These checks help contain the teaching environment. There is no user authentication, signed approval, permission expiry, production authorization, or real provider account. A local process or browser owner can edit the databases and spoof the simulated context. Do not expose these services on a public interface or use real records.

Vercel publishes only `web/`. The local API, provider, database files and test harness are outside that output. No new public network API or paid call is enabled.
