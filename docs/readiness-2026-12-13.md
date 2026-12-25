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

## Post-audit remediation update · 25 December 2026

A code-first fidelity audit against `ac836f6a` closed four remediation tracks:

1. **Model endpoints, OpenAI Responses, and MCP interop/auth** — added pre-egress URL/DNS validation blocking cloud metadata everywhere and loopback/private targets in `DEPLOYMENT_PROFILE=web` (`server/model/endpointOutbound.ts`), isolated Anthropic ambient `authToken`/`ANTHROPIC_CUSTOM_HEADERS` and bounded response streams, capped generated `api__*` wire tool names to 64 characters with `api__catalog`/`api__call` folding above 128 tools for OpenAI Responses, hardened stateless `store: false` reasoning replay and `encrypted_content` 400 fallback, allowed MCP `server/discover` HTTP 200 `-32601` fallback and `Origin: null` OAuth loopback callbacks, checked `isError` before `outputSchema`, bound MCP sessions to their authenticated owner with `POST /mcp` initialize rate limiting, and enabled default `RATE_LIMIT_PER_MIN=120` in the `web` profile.
2. **Desktop hardening, Windows vault, and frontend hygiene** — guarded POSIX file-mode and `fsync` checks for Windows in `desktop/mcpCredentialVault.mjs` and hardened `desktop/credentialVault.mjs`, stripped `allow-jit` entitlements from bundled helper binaries (`profile-acl` and `agent-commons-image-ocr`), removed all `src/data/` backend-fixture re-exports from the React bundle (locked in `tests/contract-boundaries.test.ts`), removed dead placebo toggles and hardcoded connector auth state, and proxied imported A2A Agent Card reads through same-origin `/agents/:id/imported-card` with egress checks.
3. **Task Partner correctness and SQLite artifact offloading** — enabled independent operator key revocation across routes/registry/UI, unblocked expired/uncertain `run`/`verify` commands and failed `release` payouts without losing obligation or health visibility, superseded competing unconsumed `reserve`/`receive` handoffs, fixed `PartnerOperations.tsx` recovery gating and mixed-case maintainer IDs in `server/taskPartners/preflight.ts`, and added SQLite migration v4 (`partner_artifacts`) to diff-sync large Task Partner blobs in place alongside `image_assets`.
4. **Spec ledger truth pass** — reconciled the **508 active requirements** to **458 built (`✅`)**, **45 partial (`🟡`)**, **1 planned (`📝`)**, and **4 exploratory (`🧭`)** by downgrading `PORT-17`, `COMMONS-52`, and `PERSIST-48` to `🟡` and clearing stale `"before landing"` status prose.

**Remaining open gates before general public/hosted release:** adding `@electron/fuses` binary hardening (deferred to a dependency-approved change), signed and notarized arm64/x64 macOS distribution, live paid-provider and public third-party MCP trials, an unclaimed-award expiry policy (`COMMONS-52`), and multi-instance web persistence beyond the current single-process SQLite/JSON store.
