# Decisions visible in the implementation

A fictional support team needs a follow-up ticket created only after review. The important requirement is preserving what was approved when requests race or the provider's answer is uncertain.

| Requirement | Decision | Inspectable evidence |
| --- | --- | --- |
| Execute exactly the reviewed change | Bind proposal identity/version, payload, context and capability version in a snapshot hash. | `src/domain.ts`; approval and changed-proposal tests. |
| Avoid repeating one approved operation | Commit a durable execution claim before provider access. | Browser IndexedDB transactions; SQLite primary key and short write transaction in the server companion. |
| Handle a write whose response was lost | Record uncertain state and discover receipts; do not retry create automatically. | Real provider commit/TCP disconnect and API restart test. |
| Keep history useful | Persist audit events and preserve acknowledged success. | Local action/event read route and browser trace. |
| Demonstrate safely | Use synthetic records, simulated identity, loopback services and a static hosted UI. | No provider credentials or third-party adapter in either public implementation. |

The hard tradeoff is an unresolved operation with no discovery match. A permanent fence prevents automatic duplicates but can require manual investigation. Creating a new proposal is a new operation; the lab does not detect all semantically similar business actions.

The companion adds process/network persistence evidence. Production identity, policy enforcement and real-provider contracts remain separate work.

JD Levine owns the project direction and public release scope. Codex assisted implementation, verification and documentation.

## Demo copy

The product page keeps one short note identifying sample data and prerecorded narration or simulated provider actions. Detailed implementation and trust boundaries live in the README and engineering notes. Action status and failure messages remain specific so visitors can understand what happened.
