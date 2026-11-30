# Bounded support workflow

The public root now demonstrates a seven-step support follow-up. The original single-action technical lab remains at `/approval-lab.html`.

```mermaid
flowchart TD
  A[Receive fictional request] --> B[Look up local policy]
  B --> C[Prepare proposed ticket]
  C --> D{Human review}
  D -->|Approved| E[Create local ticket]
  D -->|Rejected| X[Stop and record reason]
  E -->|Confirmed| F[Verify actual receipt]
  E -->|Uncertain or mismatched| R[Pause dependent steps]
  R --> S[Discover existing outcome]
  S -->|One matching receipt| F
  S -->|No match, ambiguity or mismatch| R
  F --> G[Record verified outcome]
```

## Executed behavior

`src/orchestration.ts` owns a fixed sequential process, not a general DAG scheduler. Request fixtures choose a policy record by topic. Deterministic rules combine the actual request and policy into the ticket title, description and priority. No LLM or real CRM integration is implied. Intake, context, proposal and approval-wait states are persisted atomically with the proposal when a run starts; these prerequisites are fast local work, not simulated delays.

Every run stores per-step input/output, status, reason and transition time, plus an append-only application event list. The graph, inspector and timeline read those records. Recent runs are this browser's actual IndexedDB records, not aggregate business metrics. No analytics collection or external request is needed.

Approval uses the existing immutable snapshot and payload-hash kernel. Rejection records the human reason and blocks all downstream steps. Execution commits the existing permanent operation fence before invoking the separate IndexedDB provider. A lost response leaves execution uncertain and verification/outcome blocked. Discovery inspects existing receipts without creating a ticket. A mismatched result stays held. Receipt verification separately requires exactly one receipt whose operation, workspace, hash and ticket fields match the approval.

## Persistence and concurrency

The action database advances from schema 1 to 2 by adding a `runs` store while retaining proposals, approvals, actions, bindings and events. The provider database remains at version 1. Open older tabs close their connection on a version change; reload them after deploying the upgrade.

Web Locks serialize transitions for one run across same-origin tabs. Pure setup work and its proposal are one IndexedDB transaction. Approval and execution span separate commits; this is not a distributed atomic transaction. An interrupted approval can leave an unused approval record; no provider effect occurs until a run's saved approval is explicitly executed. An execution marks its run `running` before the kernel call. If the UI stops after the provider effect, resuming invokes the kernel through the same approval/operation and returns the existing fence/action without a second create. Recovery can also discover a saved uncertain outcome. We do not claim automatic background continuation.

A changed proposal is rejected before approval; kernel checks also reject a change after approval before provider access. Completed steps return their saved result on replay. Direct local storage modification is within the visitor's control; this is an orchestration demonstration, not a browser authorization boundary. Run IDs in URLs are local view pointers and reveal no server-side records.

## Validation and boundaries

Node tests check actual request-to-policy-to-proposal transformations. Browser acceptance covers completed I/O, dependency gates, rejection with zero provider calls, refresh persistence, lost-response discovery with one create, mismatched receipts, two-tab execution, stale proposals, interrupted UI continuation, and version-1 database migration on desktop and mobile. The original action-level and real SQLite/HTTP process tests remain.

The server companion still demonstrates a **single ticket action's** cross-process approval/recovery contracts. It does not run this browser's multi-step workflow. Neither implementation has production authentication, tenant authorization, real provider acceptance or a general exactly-once guarantee. Local storage can be cleared or evicted, and Web Locks support is required. The local fixture limits remain 30 proposals and 60 actions; use the technical lab reset to clear both demo databases.

## Review outcome and first visit

The first visit selects the lost-response scenario. Plain-language scenario labels and a review panel immediately above the map keep the next action visible; starting a run focuses its review heading. A held or uncertain execution can be closed for manual review with a required reason. This persists a closure record and an escalated record step; it does not create a verified ticket outcome or send an external notification. The existing action fence remains unchanged. Closed runs reject execute/recover/verify/record calls, and repeated escalation returns the original saved reason without another event or provider call. Acceptance checks cover closure, reload, idempotency and the preserved single create.

The two-tab acceptance test waits for the first tab’s Completed state before reloading the second tab, matching the asynchronous commit boundary.
