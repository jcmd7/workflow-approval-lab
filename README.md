# Workflow Approval Lab

[![Checks](https://github.com/jcmd7/workflow-approval-lab/actions/workflows/ci.yml/badge.svg)](https://github.com/jcmd7/workflow-approval-lab/actions/workflows/ci.yml)
**[Try the live demo](https://workflow-approval-lab.vercel.app/)** [Engineering notes](docs/ENGINEERING.md) · [Validation](docs/VALIDATION.md) · [Security review](docs/SECURITY-REVIEW.md)

An independently written, synthetic workflow lab. Approve an exact proposal, commit a durable execution fence, inspect a simulated provider receipt, and recover an uncertain outcome without another create.

![An approved local run with one provider create](docs/screenshots/approved-run.png)

## Try the workflow

1. Select **Clean approved run**, then **Approve this snapshot → Execute approved action**.
2. **Replay same request**. The same durable action and receipt return; the create count stays at one.
3. Select **Timeout after a provider write**. Approve and execute, refresh the page, then **Discover existing outcome**. Recovery finds the existing receipt.
4. Try changing the proposal, pausing/re-enabling a capability, executing from the wrong workspace, or returning a mismatched receipt.
5. **Run twice concurrently** to send two execution requests for one approved operation.

All proposals, identities and receipts are fictional. No model generates a proposal, no business account is connected, and the provider has no network adapter. Lab state stays in this browser until reset or browser storage is cleared.

## What is real and what is simulated

**Real:** strict TypeScript contracts, canonical SHA-256 snapshot hashes, version/scope checks, IndexedDB transactions, a committed fence before provider access, separately stored provider effects, durable audit records, replay and reconciliation logic, refresh persistence, and concurrent requests from two browser tabs.

**Simulated:** operator identity, workspace permissions, the external ticket provider and injected failures. The browser owner can alter all local state. This is a learning/portfolio lab, **not a production authorization boundary or multi-tenant backend**. Hashes do not authenticate the operator.

No private project code, operating configuration, provider credentials, real records or original Git history were imported. This lab demonstrates common approval/execution patterns with a new implementation.

## Engineering demonstrated

TypeScript runtime contracts, transaction ordering across two local systems, duplicate prevention across tabs, explicit uncertain outcomes and recovery without blind retries. The UI makes the failure cases observable through a durable trace and per-operation provider receipts.

## Run and verify

Use the Node version in `.nvmrc`; Node 22.18+ and Python 3 for the static development server are required.

```sh
npm ci
npm run build
python -m http.server 8090 --bind 127.0.0.1 --directory web
```

Open [localhost:8090](http://localhost:8090). `web/` includes compiled JavaScript; no database service, account or provider key is needed.

```sh
npm test
npx playwright install chromium
npm run test:browser
bash scripts/check-secrets.sh
npm audit
```

The browser suite uses actual IndexedDB in desktop and mobile-sized Chromium. It exercises separate tabs racing for one action, refresh/recovery, binding changes, scope mismatch, changed receipts, ambiguous discovery, a controlled stale discovery result, visitor-context isolation and reset of both local systems. Domain tests cover allowlisting, canonicalization, snapshot identity and receipt comparison.

## Architecture and decisions

```mermaid
flowchart LR
  U[Synthetic proposal + simulated context] --> A[Approval snapshot + payload hash]
  A --> F[Action DB transaction: recheck + claim fence]
  F --> P[Separate local provider database]
  P --> V[Compare actual receipt to approved snapshot]
  V --> R[Persist success or uncertain/held outcome]
  R --> D[Discovery against the existing operation]
  D --> R
```

- **Two databases** keep the provider effect separate from the execution record. The lab cannot atomically commit both systems, making an uncertain outcome observable.
- **A permanent operation fence** prevents automatic create retries. A missing discovery result can leave an action unresolved; preventing duplicates trades some automatic recovery for manual review.
- **Short transactions** contain IndexedDB requests and synchronous checks. Hash work and provider awaits happen outside them. A request can call the provider only after its fence transaction completes.
- **Terminal success** cannot be downgraded by a late negative observation. Later edits do not rewrite an already acknowledged operation.
- **Binding versions** prevent re-enabling a paused capability from silently reviving an old approval.

See [engineering notes](docs/ENGINEERING.md) and the [validation scope](docs/VALIDATION.md).

## Boundaries

IndexedDB durability is browser-managed local persistence. Storage can be evicted or cleared, and strict durability is a browser hint rather than a power-loss certification. There is no shared server authority, distributed database, authenticated tenant isolation, signed approval, expiry enforcement, cancellation protocol or production provider. A production design must enforce identity and policy in a trusted service/database.

The current tab stores only synthetic record pointers and scenario choice in session storage. The lab bounds proposals and actions, and **Reset local lab** deletes its two local databases. Other browser engines, physical devices and real provider behavior require separate validation.

Copyright is retained under the [portfolio evaluation terms](LICENSE). Local evaluation is permitted; broad reuse permission is not granted. No third-party artwork, real customer data or private repository material is bundled.

## Review and maintenance

The [dated security review](docs/SECURITY-REVIEW.md) records the source/history scans, dependency check and lab trust boundary. CI scans the complete committed tree and checked-out history with pinned, checksum-verified Gitleaks before running the acceptance suite. The scanner script downloads Linux x86-64 tooling when needed; other platforms need Gitleaks 8.30.1 installed. A clean scan does not certify production security. See [security guidance](SECURITY.md).

Implementation and documentation were developed with Codex assistance. The lab is a new standalone implementation and makes no claim that its source is the original private production system.
