# Security review — Workflow Approval Lab

Reviewed on 2026-11-29. Application baseline: `cbb225b13335ed765a256cd9a8b549dae3c07814`. Documentation, copy corrections and the reproducible CI scanner were added after the baseline review; the final committed files/history are scanned again before release.

## Result

Gitleaks 8.30.1 found no secret matches in the fresh Git history or committed tree. npm audit reported zero known vulnerabilities in the lockfile on this date. Source review traced snapshot validation, fence transaction commit, provider effect, receipt comparison and recovery. The recorded acceptance run passed strict TypeScript compilation, 7 domain checks and 22 desktop/mobile Chromium checks, including two-tab execution races, stale approvals, receipt mismatch and delayed discovery. Those baseline checks preceded the first deployment and make no production HTTP claim. The public release is separately verified before its demo link is delivered.

No exposed credential or confirmed exploitable vulnerability was identified within these reviewed paths. This is a bounded local review, not a managed Codex Security scan, penetration test or security certification. The managed scan service was unavailable in the session.

## Authority and network inventory

The lab uses real local IndexedDB transactions with a simulated operator and local provider. The browser owner controls both databases and application code. Workspace and hash checks are logical lab checks, not authenticated tenant isolation or a production security boundary.

The provider implementation contains no network transport. The lab has no provider SDK, model call, configured external endpoint or credential requirement. Its static hosting configuration restricts connections/scripts/styles to the same origin and disables camera/microphone/geolocation.

## Coverage and limitations

The original private project and its operational environment are excluded. Browser storage can be edited, cleared or evicted. The two local databases do not represent independently authenticated services. Passing concurrency checks does not prove general exactly-once delivery or production authorization. Other engines/devices and real integrations require separate validation.

The checks combined local default-rule secret scans, tracked-file inventories, lockfile advisory checks, and manual review of input/rendering/authority paths. No live keys were exercised. The public Git history available locally was checked; unreferenced/deleted objects, forks, caches and unrelated private repositories were not cleared. Screenshots and media were inventoried for provenance; binary files are not exhaustively analyzed for embedded secrets.

Repeat [the release checks](../SECURITY.md) after code, dependency, configuration or deployment changes.

## Independently written server companion follow-up

The local companion is outside the static `web/` output. It uses synthetic input, loopback-only listeners, Host/Origin checks, a 16 KiB JSON body limit, prepared SQLite statements and a startup-only loopback provider origin. No provider credential or external account is configured. Review and acceptance include real process exit/restart and HTTP disconnect. Simulated identity remains outside a trusted authentication boundary; this is not a production service.

## Product workflow extension — 2026-11-29

Reviewed independently written fixture lookup/proposal rules, per-run Web Locks, step dependency gates, durable run records, safe-text inspectors and schema migration. Existing immutable approval checks and the permanent provider fence remain the enforcement point for local create behavior. Browser acceptance exercises stale approvals, rejection with zero creates, response-loss recovery with one create, mismatched receipts, refresh, two tabs, interrupted UI continuation and existing-data migration. Identity and storage are still controlled by the local visitor; this is not a production authorization boundary. No hosted server, customer data or provider credential is added. Source/history secret scans are rerun before release; this is a scoped review, not a certification.
