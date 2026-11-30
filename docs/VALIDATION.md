# Validation scope

The automated checks use new fictional fixtures and an independent lab implementation. They are not tests or a security assessment of the original private project.

## Domain checks

Canonical object ordering, rejection of non-JSON values, strict payload fields, bounded strings/priority, context/workspace checks, version-bound hashes, snapshot ownership and deep receipt comparison are tested in Node.

## Browser acceptance

Real Chromium and IndexedDB exercise:

- One approved create; replay and refresh retain the same receipt.
- A proposal edit is denied before fence acquisition.
- A write followed by a timeout is recovered through discovery after refresh, with one create total.
- An interruption after the fence and before provider access retains the fence and does not automatically retry.
- Capability pause/re-enable increments its version and does not revive stale approval.
- Wrong-workspace requests are denied; mismatched receipts remain held.
- Two tabs race for one operation and acquire one action record/create.
- Changed approval metadata is detected within the lab API; a later proposal edit does not rewrite an acknowledged action.
- Multiple provider matches remain uncertain without another create.
- A controlled stale provider-discovery response arrives after a separate observer recorded success; the durable action stays successful.
- Reset clears both local systems; isolated browser contexts do not share local visitor state.

The delayed-discovery and duplicate-receipt cases inject specific simulated provider observations. The execution-record reads/writes remain real IndexedDB transactions. They do not prove anything about an untested real provider.

Desktop/mobile projects vary viewport and touch settings in Chromium. They do not replace physical-device, browser-engine, power-loss, authenticated-server or real-integration acceptance. No general exactly-once delivery or production security claim follows from these tests.

## Recorded local result

On 2026-11-29, the strict TypeScript build, 7 Node domain checks and all 22 Chromium browser checks passed. Browser checks ran with desktop and mobile viewport projects using Chromium on Linux. The local Node runtime was 24.22.3; CI runs separately on the pinned Node 22 runtime. The first public GitHub run also passed the domain and browser checks.

[Desktop approved run](screenshots/approved-run.png), [mobile approved run](screenshots/approved-run-mobile.png), and [recovered timeout](screenshots/recovered-run.png) are screenshots from that acceptance run.

## Process-level server acceptance

`npm run test:server` adds eight tests using separate Node processes, real loopback HTTP and independent SQLite files. They cover racing API workers, committed provider writes with a dropped connection, actual process exit after the fence, restart/replay/discovery, stale/scope/input denial, wrong/ambiguous receipts and durable event inspection. `npm run demo:server` reproduces the uncertain-outcome recovery in one command. These tests make no production-authentication claim.

## Bounded support workflow acceptance

The root workflow adds 18 browser cases (nine scenarios on desktop/mobile), bringing browser acceptance to 40 cases alongside eight Node and eight server cases. The additional Node case checks actual policy selection and proposal routing/priority. See [ORCHESTRATION.md](ORCHESTRATION.md) for execution, persistence, concurrency and migration coverage. Counters and outcomes in the demo read actual local records; no benchmark or business impact is inferred.

The review-fix round adds four desktop/mobile cases for terminal manual-review closure and visible first-visit actions. Current browser total is 44. The two-tab completion check explicitly waits for durable completion before the second tab reload.
