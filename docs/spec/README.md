# Design spec — the conformance baseline

> **What this is.** A hierarchical, checkable specification of *what Agent Commons
> is supposed to do*, written so a maintainer can verify the code still implements
> it — and so a gap like "files/photos/folders are mocked, not
> really served" is **visible by construction** instead of discovered by accident.
>
> It complements, not duplicates, the other docs: [`README.md`](../../README.md)
> is the engineering tour and [`AGENTS.md`](../../AGENTS.md) is the context map.
> This spec is the **requirements ledger**, with each requirement traced to the
> code that satisfies it and the test that locks it.

## The goal (L0)

Agent Commons is an agents-collaboration platform. People configure bounded
workers, drive work through adaptive conversations, and coordinate shared
projects, resources, routines, discussions, and proposals. Conversations attach
context and disclose the tools that context enables; every resource remains
addressable through the same split workspace. The system uses real UI/backend,
HTTP + SSE, authentication, MCP, provider API/tool-use, and filesystem boundaries;
deterministic fixtures are enumerated in [pillar 11](11-mock-boundary.md).

Everything below decomposes that goal into pillars, and each pillar into leaf
requirements you can check against the tree.

## How to read it (progressive disclosure)

Three layers, drill down only as far as you need:

- **L0 — the goal** (this page, above).
- **L1 — the pillars** (one file each, below). Each opens with a one-paragraph
  *Intent* — the load-bearing claim and why it exists.
- **L2 — leaf requirements** (a table inside each pillar). Each row is one checkable
  requirement, traced to its **implementation** and what **verifies** it, with a
  **status**.

Status cells record the acceptance requirements and results of their checkpoint.
For new changes, the [delivery policy](../agent-workflow.md) defines the current
GitHub merge gates and optional local verifier.

### Where the L2 rows live

Colocation applies to the spec too: when a pillar's rows are owned by **one
module**, the table moves into that module as its `SPEC.md`, beside the code
that satisfies it and the suites that lock it — and the pillar here keeps the
*Intent* and links down. **Pillars keep the claim; modules keep the rows.** One
home per row, so there is no second copy to drift.

Migrated: [`07-persistence.md`](07-persistence.md) →
[`server/persistence/SPEC.md`](../../server/persistence/SPEC.md).

**Why only that one — measured, not assumed** (2026-08-12, after all three
layers colocated, so every locking test had found its module). Of **200**
requirement rows: **70** are locked entirely within one module, **80** name
suites in two or more, and **50** cite no test (in-app or planned). At a **40%
cross-module** rate, no other pillar is close to `07`'s ~100% single-owner
shape, and splitting one would put some rows in a module and leave the rest
behind — turning a pillar you can read in one sitting into a hunt across eight
files, for the third of rows that happen to qualify.

That ratio is not a defect in the ledger; it is what this system is. A
requirement like "an escalation is consent-gated and lands in place" is
*supposed* to be pinned by a contract test, a route test, and a browser spec at
once — a row that only one module could break would be a smaller claim than the
one worth making. **So a pillar migrates when its rows are single-owner, and not
because migration is the pattern.** Re-run the measurement before assuming that
has changed.

Wherever rows do live, `tests/spec-conformance.test.ts` scans them — it walks
`docs/spec/` **and** every module `SPEC.md`. That is load-bearing: when the
persistence rows moved, they left the scan's reach and six ✅ rows went
unchecked until the walk was widened to follow them.

## Status legend

| Status | Meaning |
|---|---|
| ✅ built | Implemented and locked by an automated test (or, for DOM-only UI, verified in the running app and marked *in-app*). |
| 🟡 partial | Implemented but incomplete, or implemented yet only thinly verified. |
| 🧭 exploration | Forward-looking design recorded in `docs/` — **not** built behavior (the spec says so on purpose). |
| 📝 planned | Specified here, not yet implemented. |

## How the spec is checked against the code

Two layers, deliberately:

1. **Behavioral checks — the real guard.** Every ✅ leaf names a **locking test**
   under `tests/`. Running `node --test` *is* the conformance run for behavior: if
   an implementation regresses, its named test fails. UI-only behavior the headless
   harness can't exercise is marked *in-app* and names the component to inspect.
2. **Reference integrity — the drift guard.** `tests/spec-conformance.test.ts`
   scans every file in `docs/spec/` and asserts that **every repo path referenced
   in backticks actually exists**. So a renamed or deleted implementation/test file
   that a requirement points at fails the suite — the spec can't silently rot.

**What this does _not_ catch:** that a named test actually exercises the
requirement it claims to (a human/agent still authors honest tests), or behavior
drift in code a requirement under-specifies. The ledger makes those gaps *locatable*;
it doesn't make them impossible. When you add a feature, add its requirement row
here and its locking test — that is the discipline this directory enforces.

## Pillars (L1)

| # | Pillar | The claim in one line |
|---|--------|-----------------------|
| [01](01-adaptive-conversation.md) | Single adaptive conversation | One thread + composer; no mode up front; the panel and history adapt to attached context. |
| [02](02-context-attachment.md) | Context as attachment | One Add-context entry point; six context types; files/photos/folders served from three **real** filesystem sources. |
| [03](03-in-place-escalation.md) | In-place escalation | A chat levels up to workspace then repo in one thread, via consent-gated model tool calls. |
| [04](04-consent-and-relations.md) | Consent & the relationship graph | Ten relations, edited only via inline confirm cards; per-action vs standing approval; one gate for everything Claude changes. |
| [05](05-portable-contract.md) | Portable contract & push sync | One UI, two backends, one verbatim contract; read-through cache + SSE; capability gating with `409`. |
| [06](06-model-and-tools.md) | Real model + tool boundary | Generation runs through a real Anthropic Messages API with a real tool-use loop; only the model is mocked. |
| [07](07-persistence.md) | Server-owned state & persistence | UI-owned state is the server's, snapshotted to disk and rehydrated; transient state is not. |
| [08](08-capability-broker.md) | Capability broker (built + exploration) | A Layer-1 Bridge registry brokers host capabilities and explicit Layer-2 provisions with mediation, a journal, and reservations; Agent Commons layers authority/budget. |
| [09](09-design-invariants.md) | Design invariants | Locked-in decisions: current product identity, token theming, IPv4 bind, shared primitives (form follows function), one door to the backend, framework-free contract. |
| [10](10-forward-looking.md) | Forward-looking — required but not built | The top-down gap rows: platform features the current implementation does not fully ship yet (`📝`/`🟡`). This is what makes the spec a gap-finder, not a code inventory. |
| [11](11-mock-boundary.md) | The mock boundary | The complete set of surfaces faked beyond the model (artifact bodies, connector/MCP detail, repo content+git, seed entities, usage) — so "real vs mock" is always answerable. |
| [12](12-social-layer.md) | Social layer | Share / discuss / improve are orthogonal primitives over a generic entity ref; discussions, applying proposals, the Commons, profiles, messages, posts, mentions, reply chains, and stateless anonymous link previews are built, with public indexing/CDN edge caching deferred to external deployment. |

## Known gaps (the unimplemented / partial features)

These are the requirements the platform goal implies that the current implementation does **not** fully
satisfy today — kept here at L0 so they're visible, and enforced by
`tests/spec-conformance.test.ts` (every `📝` requirement must appear in this list).
Detail + anchors are in [pillar 10](10-forward-looking.md).

- **FWD-9** `🟡` — local UI-host text reaches both model transports through CTX-FS-8 with whole-file 64 KiB / 128 KiB total / first-24 bounds and snapshot semantics. CTX-FS-11 adds bounded local top-level folder snapshots; CTX-FS-12, CTX-FS-14, CTX-FS-15 and CTX-FS-16 add local PDF, DOCX, XLSX value and PPTX visible-slide-text projections; CTX-FS-20/21 add saved cloud and provisioned Bridge (`bridge:<id>`) text and folder input; CTX-FS-23/24 add saved served-document and image input; CTX-FS-22/25 add native folder/Git snapshots; CTX-FS-26 adds private original-image retention. BMP, ICO and static SVG originals are retained as opaque owner-only downloads beside normalized PNGs, not as model input. PORT-25 adds explicit transient native Git full-text review; CTX-FS-34 separately permits an explicit bounded saved JSON copy of one captured staged/unstaged comparison. PORT-26/28 provide explicit macOS image/scanned-PDF-to-Document review and adoption. Live recursive source browsing, richer Git tooling, unsupported formats, non-macOS and automatic attachment OCR, richer Office fidelity and real paid-model acceptance remain outstanding; provider proof is a deterministic protocol fixture.

- ~~**FWD-1**~~ `✅` — context-seeded conversation entry is complete through `newSession(seed)` and the shared `EmptyState` attachment launcher; duplicate resource-specific launchers are not required.
- ~~**FWD-2**~~ `✅` — panel intent is **done and moved to [ADAPT-28](01-adaptive-conversation.md)**: per-viewer absent/closed/named-context state persists server-side, syncs live across devices, and keeps an account-scoped offline mirror. The universal split retired the old per-conversation frame-width follow-on.
- ~~**FWD-3**~~ `✅` — responsive layout is **done and moved to [ADAPT-11](01-adaptive-conversation.md)**: narrow-tier rail drawer + full-viewport panel takeover + the `short` height axis (the icon-rail idea was superseded by the drawer — PD35).
- **FWD-4** `🟡` — general cross-device conflict semantics remain partial. Persistence + tenant-scoped SSE fan-out are built; panel intent has serialized reconciliation; `SessionWorkspaceState` carries `workspaceRevision` compare-and-swap (CAS) on `PATCH /sessions/:id/context-state`; organization founding and the full live invitation lifecycle, browser account and credential-entry transitions, first-session materialization, conversation metadata/deletion/compaction, routine definition/creation/execution, artifact bodies, Dispatch creation, Provider create/configure/catalog-refresh/remove and Session-secret-rotation lifecycles, saved Context creation/connection/removal, the Agent and Contributor create/configure/remove lifecycles, system-prompt creation/definition/removal, Delegation creation/judgment/revocation, Contribution creation/landing/crystallization/effect execution/review/review requirement, Proposal creation, Agent-proposal creation/comments/verdicts, conversation tool/relation-proposal consent, personal MCP-token mint/recovery/revocation, open-work creation/retraction, Project description/instructions, sharing, standing Follow/Watch relationships, Commons endorsement, notification triage, direct-message read cursors, maintainer security actions, authored social prose, discussion reactions/reports/lifecycle/deletion, work-item comments, and transient Coordination claim acquisition/release use conflict-safe or exact-identity writes with held intent and explicit recovery; social proposal verdicts freeze the reviewed revision. Other mutable domains still rely on invalidation/refetch or last-write-wins.
- ~~**FWD-5**~~ `✅` — the **principals & namespaces** re-rooting is **done and moved to [INV-10](09-design-invariants.md)**: person-only login with one namespace per account, principal-stamped acts (kind-only wire), the agent-actor badge + attribution chain; orgs deferred by design behind the opaque owner id.
- ~~**FWD-8**~~ `✅` — **`server/` is now typechecked** ([pillar 10](10-forward-looking.md)): `server` joined the tsconfig include (37 errors → 0). Three real defects fell out of it — a dropped session-unfile override, a contract face declaring `epoch: number` against a string, and a seeded Agent missing required fields behind a double cast.
- **SOCIAL-10** `🟡` — **anonymous link preview + production indexing tail** ([pillar 12](12-social-layer.md)): stateless pre-auth read-only link preview is built via `GET /social/shared-link` and `src/components/AnonymousSharedLinkView.tsx` (preserving `/shared/:token` so signing in hands off directly to `SharedLinkGate` for account redemption); public search-engine indexing, crawler policy, and CDN edge caching remain external production deployment scope.
- ~~**FWD-6**~~ `✅` — **orgs as namespaces** is done (v1 + v2 governance): founding, consent invitations, `owner` + `admin` member-union write walls, org rename/delete and seat role/departure lifecycle routes, multi-resource `ownerTenantId` across Projects, Artifacts, and Routines, and the org page's member panel (`server/routes/orgs.test.ts`, `server/store/wave3-store-orgs-git.test.ts`, `e2e/orgs.spec.ts`). Org-owned pooled provider-key registries and the invite bell remain deferred by design.
