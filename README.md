# Workflow Orchestration Showcase

[![Checks](https://github.com/jcmd7/workflow-approval-lab/actions/workflows/ci.yml/badge.svg)](https://github.com/jcmd7/workflow-approval-lab/actions/workflows/ci.yml)
**[Run the live workflow](https://workflow-approval-lab.vercel.app/)** · [Technical action lab](https://workflow-approval-lab.vercel.app/approval-lab.html) · [Server companion](docs/SERVER-COMPANION.md)

Follow a support request through policy lookup, proposed ticket preparation, human review, execution, receipt verification and a recorded outcome. Select any step in the execution map to inspect its actual input, output and reason for waiting or stopping.

![A completed support workflow with inspectable steps and verified output](docs/screenshots/orchestration.png)

## Try it in a minute

1. Start **Cedar Studio · teammate access**. Inspect the request, policy and proposed ticket.
2. Approve, create the ticket, verify its receipt and record the outcome. All seven steps complete.
3. Start another run with **Response lost after ticket creation**. Execution becomes uncertain and dependent steps pause.
4. Refresh, then **Discover existing outcome**. The workflow continues with one provider create.
5. Try rejecting a proposal or selecting the billing request to see different routing and priority.

Business records and the ticket provider are fictional. The browser executes real local transformations and IndexedDB transactions. No provider account, key, paid API or external business action is required.

## Engineering demonstrated

- Persisted step states, dependencies, inputs/outputs, timeline and local run history.
- Human approval bound to an exact version and payload; rejection blocks downstream work.
- A committed operation fence before provider access, with uncertain outcomes and receipt discovery.
- Cross-tab transition serialization, refresh continuation and schema migration preserving existing records.
- A separate local **SQLite/HTTP server companion** proving ticket-action recovery across real processes.

**Stack:** TypeScript, JavaScript, IndexedDB, Web Locks, Node.js, SQLite, HTTP and Playwright. The hosted root is a bounded sequential workflow, not a general-purpose orchestration engine.

## Run and verify

Use `.nvmrc` (Node 22.18+) and Python 3:

```sh
npm ci
npm test
npm run test:server
npx playwright install chromium
npm run test:browser
npm run build
python -m http.server 8090 --bind 127.0.0.1 --directory web
# Optional real HTTP/SQLite ticket-action demonstration:
npm run demo:server
```

Browser acceptance covers completion, dependency gates, rejection, stale proposals, mismatched receipts, lost-response recovery, two-tab execution, interrupted UI continuation and database migration on desktop/mobile. Server tests retain real process-exit and dropped-connection scenarios.

## Decisions and scope

The graph reads persisted execution state; it does not animate an illustrative process. Human review and uncertain outcomes deliberately pause work. Local history shows actual runs in this browser, without fabricated business metrics.

Identity and provider access are simulated. Browser storage can be modified or evicted; Web Locks support is required. There is no production authentication, secure tenant isolation, real-provider acceptance or general exactly-once guarantee. The loopback-only server companion demonstrates one ticket action's recovery and is excluded from the static deployment; it does not run the browser's multi-step workflow.

Maintained by JD Levine, with Codex assistance. This public implementation is independent of the private original. No private source or operating data is included.

[Workflow architecture](docs/ORCHESTRATION.md) · [Engineering](docs/ENGINEERING.md) · [Decisions](docs/DECISIONS.md) · [Validation](docs/VALIDATION.md) · [Security](SECURITY.md) · [Portfolio evaluation terms](LICENSE)
