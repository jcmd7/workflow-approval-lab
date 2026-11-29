# Workflow Approval Lab

[![Checks](https://github.com/jcmd7/workflow-approval-lab/actions/workflows/ci.yml/badge.svg)](https://github.com/jcmd7/workflow-approval-lab/actions/workflows/ci.yml)
**[Try the browser demo](https://workflow-approval-lab.vercel.app/)** · [Run the server companion](docs/SERVER-COMPANION.md)

A workflow lab for a practical failure: a provider creates a ticket, but its response never arrives. Inspect how an exact approval, a durable execution record, and receipt discovery prevent a blind retry.

![An approved run with one provider create](docs/screenshots/approved-run.png)

## Try it

1. Choose **Clean approved run**. Approve, execute, then replay; the create count stays at one.
2. Choose **Timeout after a provider write**. Execute, refresh, and discover the existing outcome.
3. Try a changed proposal, paused capability, wrong workspace, or mismatched receipt.

The hosted demo uses real IndexedDB transactions and a synthetic provider. The **local server companion** uses SQLite and HTTP across separate processes. Both use fictional records and simulated operator identity.

## Engineering demonstrated

- Exact, version-bound approval snapshots and runtime payload checks.
- A committed execution fence before provider access; competing API processes share one SQLite claim.
- Explicit uncertain outcomes, deep receipt comparison, and discovery without another create.
- Actual process exit/restart and dropped-connection acceptance tests.

**Stack:** TypeScript, JavaScript, Node.js, SQLite, HTTP, IndexedDB and Playwright. No provider account, key, or paid API is required.

## Run and verify

Use `.nvmrc` (Node 22.18+); Python 3 serves the browser demo.

```sh
npm ci
npm run demo:server    # temporary local databases; demonstrates recovery after API restart
npm test
npm run test:server   # real child processes, HTTP and SQLite
npx playwright install chromium
npm run test:browser
npm run build
python -m http.server 8090 --bind 127.0.0.1 --directory web
```

The server companion binds to `127.0.0.1` and is excluded from the static deployment. See its [API, write ordering and reproduction guide](docs/SERVER-COMPANION.md).

## Decisions and scope

A permanent operation fence trades automatic retry for deliberate recovery. Success is terminal, and old approvals cannot silently authorize a changed proposal. These choices are explained in the [decision record](docs/DECISIONS.md).

The lab has simulated identity and no production authentication. It does not claim secure tenant isolation, real-provider acceptance or general exactly-once delivery. Operation identity includes the proposal/version; it is not semantic deduplication of every similar business request.

Maintained by JD Levine. Implementation, tests and documentation were developed with Codex assistance. The public lab is independent of the private original application; no private source or operating data is included.

[Engineering notes](docs/ENGINEERING.md) · [Validation scope](docs/VALIDATION.md) · [Security guidance](SECURITY.md) · [Dated security review](docs/SECURITY-REVIEW.md)

Copyright is retained under the [portfolio evaluation terms](LICENSE). Local evaluation is permitted; broad reuse is not granted.
