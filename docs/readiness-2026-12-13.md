# Agent Commons readiness review · 13 December 2026

**Recommendation** — continue with a controlled preview. The core workspace is usable end to end. Keep distribution and live third-party settlement gated until their separate evidence is available.

## Evidence at the update

The checkout advanced 19 commits from `f251bce6` to `b70b3c47`. The largest new workflow connects Project task offers, signed partner onboarding, result verification and reward custody. Its demo can exercise a complete handoff with simulated organizations. A real deployment still needs an enrolled provider and custodian, independently supplied keys and operational recovery procedures.

The [requirements ledger](spec/README.md) contains **505 active requirements** at that revision. Counting the final status cell of each distinct requirement in the pillars and [persistence table](../server/persistence/SPEC.md) gives the following distribution. The original checker counted 504 because a paragraph separated SOCIAL-11 from its evidence. This review reunited that row and made the checker report future splits.

| Status | Count | Interpretation |
| --- | ---: | --- |
| Built | 458 | 453 cite test files. Five cite in-app evidence only. |
| Partial | 42 | Includes 13 model and tool requirements and nine deliberate [fixture boundaries](spec/11-mock-boundary.md). |
| Exploratory | 4 | Design alternatives in the capability broker. |
| Planned | 1 | SOCIAL-10 covers anonymous reading and indexing, deferred to the hosted phase. |

Rows vary in scope. Counts measure recorded implementation and evidence. They cannot predict effort remaining or certify a release.

## What works and what remains

| Area | Evidence and limits |
| --- | --- |
| Workspace | All 129 rows for conversation, attachment, escalation and consent are marked built. Broader file fidelity and conflicting cross-device edits remain partial under [FWD-9 and FWD-4](spec/10-forward-looking.md). |
| Runtime | Authentication, HTTP and SSE, durable storage, model transports and separately approved MCP calls have real implementations. The [development model and legacy connectors](spec/11-mock-boundary.md) use fixtures. Real endpoints require explicit configuration. |
| Task partners | The [protocol](design/task-partner-integrations.md) handles signed evidence and reconciliation with a single writer. A winner who misses an external hold's expiry can still strand a reward. The new report flags that risk. Any transfer or return needs a separate policy and evidence. Cross-replica races remain unverified. |
| Distribution | The [desktop plan](production-plan.md) records unsigned Apple Silicon and limited third-party acceptance. Signed and notarized candidates on both native Mac architectures, hosted updates across versions and authorized live-service trials remain open. |

## Three development milestones

These changes let an operator detect problems before enrollment, during work and before recovery. They use the existing deployment configuration and portable exports so they can be rehearsed without real transfers or credentials for paid services.

| Milestone | Acceptance evidence |
| --- | --- |
| 1. Check deployment configuration | [Preflight](../server/taskPartners/preflight.test.ts) catches conflicting origins, overlapping roles, ambiguous keys and incomplete verifier samples. Invalid inputs never appear in output. |
| 2. Identify work requiring attention | [Snapshot health](../server/taskPartners/health.test.ts) distinguishes expired awards, unresolved commands and transfer failures, and preserves exact quantities across issuers. Simulated partners are identifiable. |
| 3. Preview recovery | [Restore policy](../server/persistence/task-partner-restore.test.ts) and [command tests](../scripts/partnerOperations.test.ts) compare JSON and SQLite exports, refuse conflicting journals and report quarantine effects without writing. |

These milestones add COMMONS-54, COMMONS-55 and PERSIST-62 beyond the baseline. Use the [operator guide](task-partner-operations.md) and [recovery guide](task-partner-recovery.md) to exercise them. A clean report covers only the supplied settings or saved export.
