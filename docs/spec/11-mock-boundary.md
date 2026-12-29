# 11 · The mock boundary

> **Intent.** The project builds real boundaries with explicitly declared fixtures.
> Some **content** surfaces and contribution execution seams are still fixtures —
> which is acceptable for development and
> deliberate (deterministic, reviewable data), but only if it's *declared*. This
> pillar enumerates the **complete** set of things faked beyond the model, each
> naming the real boundary it stubs, so "is X real or mock?" always has an answer.
> The contrast is load-bearing: filesystem files/photos/folders and native local
> Git saved snapshots are real captured boundaries (pillar 02, CTX-FS-*). Any
> *new* fixture that isn't listed here is a regression to flag, not a silent shortcut.
>
> (Surfaced by the top-down audit: `/artifact-content`, `/connectors/detail`, and MCP
> were faked without being declared here before.)

The bounded image path is implemented and is not a fixture: the browser/Electron
boundary structurally validates PNG/JPEG/GIF/WebP bytes (8 MiB raw), normalizes
the first frame to PNG (2,000 px maximum edge, ≤3 MiB), and persists immutable
tenant-scoped asset references through SQL and portable backups. Model turns are
bounded to 8 images/8 MiB; endpoint and negotiated relay/MCP image blocks are
real boundary work. Owner context walls and shared-view image reads are real.
Raw local admission also validates bounded RGB BMP CORE/INFO/V2/V3/V4/V5
variants and ICO PNG/DIB entries; normalized previews remain PNG.
Self-contained static SVG follows the same PNG
normalization path through bounded worker-only XML admission and detached image
decode. Scripts, animation, external resources, malformed geometry and recursive
use are rejected; only static PNG/JPEG raster embeds within a combined 32-megapixel
budget are admitted. CTX-FS-26 retains exact originals privately alongside the
normalized asset, including BMP, ICO and SVG. Originals are inert owner-only
downloads, never inline application markup, shared previews or automatic model
image input; storage limits, backups and cleanup include both copies. Structural
validation is not complete codec decoding. Protocol and persistence
locks, packaged executable smoke, and the complete responsive sweep exercise
this boundary. The [October 6 native image acceptance](../acceptance/native-images-2026-10-06.md)
separately verifies actual local Files/Photos SVG selection, exact original
downloads and normalized saved input after source-absent relaunch on its recorded
unsigned arm64 artifact. It does not cover Photos-library access or every format.
Non-macOS OCR, active/external-resource SVG, RLE/embedded BMP variants,
unsupported documents, live folder/Git browsing and rich document fidelity,
paid-provider acceptance, and broader manual OS-dialog acceptance remain outside this
milestone. A public native release additionally still requires the signed,
notarized two-architecture release gate.

PORT-26 adds explicit local-image text extraction in the macOS Document creation
form using OS Vision. The path-free native bridge receives normalized PNG bytes;
extraction does not upload or save an image or call a provider. Users review and
explicitly adopt the recognized text into an editable draft, then Create saves
an ordinary Document. PORT-28 separately implements explicit scanned-PDF text
recognition in that same macOS Document review flow through a byte-only broker and
authenticated App Sandbox XPC service. It processes every page within its declared
input/page/pixel/text/deadline limits; recognition itself does not upload or save
the PDF, and only reviewed, explicitly adopted text reaches ordinary Create. Its
unsigned arm64 native/package acceptance passed. Neither path implies browser or other
platform OCR, universal language support, rich-layout recognition or corpus-wide
accuracy. Ordinary PDF attachment/import behavior remains the existing bounded
text projection and does not invoke OCR.
The full 517-test E2E suite, 135/135-cell responsive sweep, production build and
packaged OCR acceptance passed for the existing PORT-26 image workflow, including
recognition of generated PNG pixels and corrected Document content after a
source-absent relaunch. This does not claim universal language or corpus accuracy.

Discussion-as-Context (CTX-DISC-1) is a real, read-checked saved-reference
boundary, not a model or seeded-content fixture. The saved snapshot follows the
destination conversation's sharing, survives later source revocation, and is
not fetched live when rendered; draft references capture only on first send.
Its browser matrix and ordinary unsigned arm64 packaged workflow are accepted:
confirmed Attach, exact local-model input, explicit Refresh, destination-only
sharing, source deletion, signed-in SQLite relaunch and detach. The model peer
is a deterministic loopback fixture; paid-provider and signed/Intel release
acceptance remain separate gates.

Served cloud and provisioned Bridge (`bridge:<id>`) text files and folders now use actual
bounded saved copies, not fixture bodies or automatic per-turn source reads.
Explicit Refresh alone replaces a saved copy through current source authority;
folders retain independent identity even when empty. CTX-FS-28 adds explicit
bounded recursive served copies with root-relative paths; flat remains the
default and Refresh cannot silently widen or narrow the saved scope. These are
sequential saved copies, not live browsing or atomic filesystem images.
CTX-FS-22 connects PORT-20's
native local-folder reader and encrypted opt-in grant store to explicit
Connect/Attach/Refresh/Disconnect controls. A local capture is portable saved
content, not authority to read the original folder on another device or through
MCP. CTX-FS-27 adds an explicit macOS Include subfolders choice, with versioned
root-relative saved copies, stable-scope Refresh and bounded no-follow traversal.
CTX-FS-30 adds explicit bounded local-folder path listing and one-file preview,
with a separate conversation-only Attach saved copy using the exact shown text.
Browsing stays transient; it grants no automatic watching or model-call authority.
The one-shot browser picker and existing version-1 copies remain flat. CTX-FS-23
extends explicit saved input to PDF/DOCX/XLSX/PPTX from the
existing cloud and provisioned Bridge (`bridge:<id>`) sources using the same renderer-isolated local
importers. These are saved text projections, not original documents or rich
Office fidelity. Raw bytes stay transient; extraction metadata persists with the
complete saved text, and Refresh retries the same captured projection. CTX-FS-24
extends the existing bounded PNG normalization and tenant-asset path to explicit
Files/Photos capture from these sources. Saved previews and model input never
reread the original image; legacy attachments require explicit Save snapshot.
CTX-FS-26 also retains served-image originals privately; legacy normalized-only
imports remain valid. Native local Git Attach/Refresh now
captures bounded tracked working-tree text into a portable saved snapshot
(CTX-FS-25). Explicit read-only Git review on that connection's page now shows
real bounded HEAD/index/working-tree comparisons (PORT-25), kept only in local
account-scoped memory during passive review. CTX-FS-34 separately lets a person
explicitly save one selected captured staged/unstaged comparison as ordinary
bounded JSON text for a conversation; the copy uses the existing attachment
input boundary, not a new native or server operation. PORT-27 adds exact
changed-line views and PORT-29 optional possible-rename hints over those
captured bytes, not recorded Git operations or new read/write authority.
Existing demo repository panels and terminal surfaces remain fixtures. Live
filesystem browsing, rich remote document fidelity and signed
two-architecture acceptance remain production work.

Authored sheet and slide saves (REL-16) now persist actual bounded literal values
under exact artifact identities. The model proposes those values for consent;
one shared renderer shows them before and after saving. They never borrow seed
bodies. Saved literal sheets and slides export through the authenticated boundary
as real XLSX and PPTX packages, and packaged-executable smoke verifies their exact
downloaded bytes. Standing routine approval and the guarded model loop likewise
deliver bounded Document, Sheet, or Slides bodies under a frozen explicit format
and name (REL-13 / MODEL-29). REL-33 adds explicitly authored, bounded arithmetic
and SUM formulas; REL-34 adds named references within the same workbook and
atomic reference-preserving structural edits. One shared workbook calculation
supplies all derived values; imported
formula caches stay literal. This does not imply Excel compatibility,
external formulas, arbitrary slide layout or media authoring, imported Office
fidelity, paid-provider acceptance, or a signed/notarized two-architecture release;
those remain required work. ADAPT-35 imports actual text/PDF/DOCX text into a
reviewed Document draft; ADAPT-36 additionally maps actual visible PPTX slide
boundaries into editable title/bullet outlines. Neither borrows seeded content,
preserves rich Office fidelity, nor saves before explicit adoption and Create.
ADAPT-37 maps actual CSV/TSV records into editable literal Sheets with an explicit
first-row header choice; it does not infer spreadsheet types, calculate formulas
or determine XLSX workbook identity. ADAPT-38 adds explicit visible-worksheet
selection from actual bounded XLSX cells, importing only saved literal values
after review. Missing formula caches refuse adoption; rich formatting, merges,
media and imported-formula calculation remain unbuilt. Saved bodies and XLSX exports use the same
canonical authored-artifact boundary, never fixture content. ADAPT-39 adds real
ordered workbook tabs under one artifact identity and access boundary, with
whole-workbook edits, all-visible-sheet adoption and multi-tab XLSX export.
REL-25 adds owner-only retained body history and explicit restoration as a new
revision. The current body becomes the baseline on its first history-aware
replacement; earlier unrecorded edits cannot be reconstructed. Shared readers
and ordinary model input still receive only current content. This does not
grant formula execution authority or retain rich Office fidelity. REL-24 separately adds reviewed
permanent deletion from Trash: current content, retained versions, shares and
artifact-only social material are removed together. Conversations and content-free
audit/retirement records remain. Old save/create retries and routine output cannot
resurrect the artifact. Existing backups are not erased; an explicit later whole
backup restore may intentionally restore older content.

Saved authored Documents and draft emails also export through the authenticated
boundary as bounded DOCX projections of the current saved text snapshot. The
2 MiB decoded-payload ceiling before Blob creation, exact identity/revision, granted-reader visibility and
post-serialization revocation checks are real; omitted format remains Markdown.
The Word package is a portable text projection, not imported rich Office fidelity.
Browser and unsigned arm64 packaged acceptance passed, including actual downloaded
bytes and editable package contents. The original generated DOCX also rendered
successfully through bundled LibreOffice. This does not claim rich imported
fidelity, Microsoft Word application testing, signing/notarization or Intel acceptance.

CTX-FS-35 adds separate explicit recognition of an already-selected PDF in
Folder, tracked Git and opted-in untracked Git browsers on supported macOS.
It reuses the existing sandboxed on-device OCR broker with captured bytes,
without another chooser or source read. Review and conversation-only Attach
remain separate; saved/model text keeps OCR provenance, never the raw PDF.
Ordinary file import and bulk source capture still perform no automatic OCR.
Packaged authored-fixture acceptance is not broader recognition accuracy,
actual chooser, signed/Intel or paid-service acceptance.

## The declared fixtures (L2)

Task partner sandbox exercises use sample commands and independently checked expected results. Their credentials and receipts apply only in the sandbox. Production domain checks, signatures, task grants and the site's work-credit ledger run in the backend. An external payout or model execution requires an enrolled partner to perform the operation and sign its result. Operators configure verified origins, eligible participants and recovery keys for their deployment. [Partner operations](../task-partner-operations.md)

The local demo enrolls **Orchard Works** (model provider) and **Orchard Work** (custodian and verifier) through sandbox conformance and approval. Their domain proofs, model output and voucher accounts are fixtures. They have separate identities and keys, use authenticated worker APIs, sign receipts, and keep voucher holds and transfers in a durable local ledger. The site enforces the same task terms, consent and receipt checks used for external partners. The production environment label in this demo identifies a stage of the protocol. Clean worlds, release profiles and deployments with configured partner origins do not start these workers. [Demo walkthrough](../demo-accounts.md#review-a-rewarded-task-with-two-similar-partners)

`GET /context-catalog` projects fixture candidates only from the persisted demo
world; a clean world returns empty candidates. Both UI entry points share this
read and disclose loading, failure and demo data without a bundled fallback.
Actual saved MCP connections and native Folder access remain separate. Locks:
`server/contextCatalog.test.ts`, `server/persistence/initial-world.test.ts`,
`src/components/context-catalog.test.ts`, `e2e/context-catalog.spec.ts`.

Contribution governance has three distinct execution seams (MOCK-7). Legacy
adversarial review without an explicit reviewer remains a deterministic
development fixture; empty-body delegated judgment and the legacy simulated
envelope-effect Run also remain fixtures. A separate exact-bound MCP mutation
path is implemented under MOCK-8 and requires explicit per-call confirmation;
MCP configuration alone is not execution consent. Desktop/web profiles refuse those canned operations with
`409 capability_unavailable`, including replay attempts against old fixture
receipts, before verdict, effect consumption or event. An explicit owner-selected
review can use one exact-revision Agent/provider binding and a configured
Messages endpoint; it is tool-free, budgeted to the Project owner, and never
auto-lands. Explicit owner-started judgment uses a version-pinned Delegation and
the same tool-free endpoint boundary, with private policy explanations and
authority rechecks before read-only approval or non-effectful landing.
Local loopback fixtures prove the Messages wire, validation, and
recovery behavior only—not acceptance against a paid provider. Contribution MCP
loopback HTTP/browser and JSON/SQLite fixtures do not prove public services.
MOCK-8 now also records native acceptance using an isolated startup-scope-modified
app copy; the original public-only package remains unchanged. Historical mock
reviews remain readable but cannot satisfy fresh release Tier-1 landing. The
owner can still land manually or approve a proposed envelope; approval alone
does not execute it. Configuring a conversation model does not authorize a
delegated request. Locks:
`server/routes/contribution-model-review.test.ts`,
`server/model/contribution-review.test.ts`,
`server/persistence/contribution-model-review.test.ts`,
`server/store/contribution-runtime.test.ts`,
`server/routes/contribution-runtime.test.ts`, and `server/mcp.test.ts`.

PORT-33 integrates the PORT-30/31 protocol and PORT-32 custody boundaries into
person-owned desktop local MCP setup and interactive execution. Local process is
explicit, launch settings stay device-private, and saved grants never auto-launch
on startup. Native consent permits ordinary executable OS access, not sandboxed
execution; every actual conversation or Contribution tool call still needs
separate review. Routine local-process permission is separately defined by
MODEL-45 and is not implied by this Contribution path. Focused tests use
repository-authored child programs, generated profiles and storage stand-ins.
Seven rendered browser scenarios and a 135/135-cell responsive sweep passed.
Fresh unsigned arm64 acceptance uses real encrypted native custody, the built UI,
backend, authored child and SQLite; only a disposable package's exact fixture
launch confirmation and local model replies are substituted. It proves setup,
inspection, separate call approval, one result, owner-bound relaunch without
redispatch, and Disconnect/removal. The original package remains unchanged.
COMMONS-42 additionally enables separately confirmed local Contribution calls,
with explicit local-process labels, person-only Run and durable private
owner/transport joins. Its authored-child browser and packaged acceptance gates
cover reviewed work resolution and interrupted history without replay.
Separately, MODEL-45 enables person-owned Routine stdio only under its own
native capability and local-program review; its unsigned arm64 packaged
acceptance is recorded there. Neither feature enables unattended Commission
work.
The [2026-10-12 native review](../acceptance/native-mcp-stdio-2026-10-12.md)
additionally passed the complete walk on the unchanged original app with actual
Cancel then fresh Allow. This closes that authored-peer dialog gap, not real
third-party-server, signed/notarized or Intel acceptance.

COMMONS-40 adds explicit private Project-work response drafts using real
Dispatch admission and the tool-free model seam. The owner reviews and posts
chosen prose as a comment; the item remains open. This does not close MOCK-9:
unattended commissioned effects, completion and Agent proxies remain separate.
Its local model and unsigned packaged fixtures do not prove paid-provider use.
COMMONS-43 extends private drafting to strict JSON arguments for one selected
inspected MCP tool. Explicit adoption only edits the Contribution proposal form;
it grants no execution, standing permission, work resolution or Agent credit.
The saved reply remains tenant-private Dispatch history. Current person/tool
binding and source reads gate adoption before ordinary proposal validation.
COMMONS-44 places that draft/review flow directly on the work item. Explicit
human publication atomically saves a linked Contribution and its unapproved
single-call plan; it never publishes a model reply automatically. The person
may edit the arguments before sharing them. Existing approval, separate Run
and owner acceptance still govern all effects and completion. This removes a
manual setup handoff, not the remaining unattended Commission/proxy boundary.

COMMONS-45 now implements a separate explicit Commission path for one exact
MCP call per posted `mcp.mutate` work item. A fresh private owner review pins the
exact assignment, Agent/provider/model, connection/tool binding, fixed arguments,
expiry and item limit; standing Commission and Routine approvals grant nothing.
HTTP tools retain their existing permission. Person-owned local stdio requires
literal local-program consent, a fresh normal-OS-access/startup-effects
acknowledgement and a separate native capability. Private history freezes local
connection identities; current and retired joins cannot change person or transport.
The route rechecks current authority through asynchronous waits, performs a
bounded tool-free model preparation under a durable local usage hold, and then
admits at most one effect call. Its active capacity is shared with real Dispatch
(4/process, 2/paying tenant, 1/tenant-Agent). Claims remain unique for the
Project/item across grant replacement, and only known successful work earns
completion credit. Failures and uncertainty never replay and withdraw only the
exact old grant. JSON/SQLite startup recovery commits uncertainty before
admission; explicit restore revokes grants and requires manual review of
restored open MCP work IDs. Separate unsigned-arm64 packaged acceptance covers
rendered approval/revoke, the real worker/model/MCP path, private OS custody and
SQLite receipts, full signed-in relaunch and renewal without replay, against
authored local peers only. The HTTP walk includes actual managed restore with a
safety copy and no replay of pending or unclaimed work. The local stdio walk
separately exercises authored-child execution, startup failure and local transport
provenance across restore. These checks are not signed, paid-provider, public-service,
native Intel or actual OS-dialog acceptance. They do not change standing
settings or close the broader MOCK-9 boundary.

COMMONS-41 adds a separate owner-reviewed resolution path for exact posted MCP
mutation work. A linked Contribution still requires ordinary envelope approval
and separate per-call consent. Its explicit owner landing resolves work only
with a matching successful retained result from the current plan and no
uncertain effects. This is human-led acceptance, not Commission fulfillment:
no Agent credit, standing grant, connector adapter or proxy is created.

COMMONS-46 implements the real D15 Agent Requests path: a private durable
registry and host, bounded executor, authenticated routes and requester/history
plus owner-inbox UI. Requests contain ordinary prose, not another person's
connection identity. The receiving owner can review and Share a direct reply
without provider configuration, tool inspection or execution. Optional tool use
still requires selecting and reviewing one exact call, explicit Run, and a
separate reviewed reply. Pending model/tool work blocks sharing. Raw arguments,
results and connection identity remain owner-private. The store commits before
I/O, rechecks live authority across waits, and holds capacity until physical
settlement; pending work recovers to uncertainty without replay. Explicit
portable restore fences old waiting work, without creating a human denial or
cancellation, and renewed consent cannot run it. A restored waiting request may
still receive a direct reviewed text reply if its exact bytes fit retained
history capacity; no tool receipt is fabricated or execution re-enabled.
Focused local tests now cover
registry, execution, routes, UI, persistence and snapshot paths. Unbound imported
Agents cannot borrow default-provider connection reach. Five-viewport rendered
review, the separate 135-cell sweep and unsigned arm64 packaged authored-child
acceptance have passed. The package walk retains exact private/shared history
and interrupted uncertainty across signed-in relaunch without replay; its
disposable copy substitutes native setup answers, not per-call consent. Actual
native dialogs, third-party peers and signed/Intel release evidence remain
separate. The legacy `/agents/:id/proxy` route remains release-refused, and
MOCK-9 stays open. The optional COMMONS-47 argument draft is a separately
requested, tool-free model advice call; it is not autonomous Agent reasoning or
proxy execution; live-provider, third-party, signed and Intel evidence remain
separate. PERSIST-57 separately records authenticated Agent creation provenance
in private durable state; that identity anchor is not a request, approval, or
executor.

COMMONS-48 adds optional owner-requested private reply advice through the same
configured Messages/Responses provider boundaries. It sends only the request,
Agent instructions and explicit notes, never automatically includes raw tool
results, and exposes no tool interface. One durable attempt is shared with the
existing capacity and usage accounting; interruption is uncertainty, not retry.
The owner must explicitly adopt, review and share the reply. This is neither
autonomous proxy fulfillment nor evidence of a successful paid-provider call.

| ID | What is mocked (and the real boundary it stubs) | Anchor | Status |
|----|--------------------------------------------------|--------|--------|
| MOCK-9 | **Legacy collaboration automation remains fixture-only; separately opted-in Commission MCP is a distinct local path.** Legacy timer Dispatch, legacy standing Project effects and Agent proxies remain unavailable in release profiles. Refusal precedes cached fixture replay, Guardian use, audit and credit. Posting native/A2A work and configuring standing Commissions leave new work open/submitted. Legacy Dispatch rows say Simulation. COMMONS-45 adds a fresh person-private owner grant for one exact HTTP or separately consented native stdio MCP call per posted `mcp.mutate` work item; standing settings and Routine consent do not grant it. Current authority is checked across waits, bounded capacity is shared with real Dispatch, and a durable Commission-only usage hold precedes one tool-free model preparation and one exact effect call. Only known success on current work earns credit; failed or uncertain work never replays. Public `commissionResolution: 'mcp'` is derived from the exact successful claim, not persisted or trusted. Work rows label this result Real MCP; unmarked historical Commission completions remain Simulated, with the same real/simulated split in Project and Agent Contributor track records. Separate unsigned-arm64 packaged acceptance now covers the local-peer workflow, OS custody, private SQLite history, shutdown/relaunch and actual native managed restore with a safety copy, preserved claims/usage/custody and no pending or unclaimed-work replay after renewal. Dialog answers and relaunch spawning are fixtures. Signed, paid-provider, public-service, Intel and actual OS-dialog acceptance remain open, so the broader MOCK-9 boundary stays open. Real Dispatch (ADAPT-8) and bounded unattended Routine MCP (MODEL-40) remain separate capabilities. | `server/automationRuntime.ts`, `server/commissionMcpHost.ts`, `server/commissionMcpRunner.ts`, `server/store/index.ts`, `server/routes/index.ts`, `contract/api.ts`, `contract/directory.ts`, `src/lib/automationPresentation.ts`, `src/lib/commissionTrackRecord.ts`, `src/lib/dispatchPresentation.ts`, `src/components/SectionView.tsx`, `src/components/CommissionMcpApprovalPanel.tsx` | 🟡 `server/store/automation-runtime.test.ts`, `server/routes/automation-runtime.test.ts`, `server/routes/real-dispatch.test.ts`, `server/commission-mcp-host.test.ts`, `server/commission-mcp-runner.test.ts`, `server/routes/commission-mcp.test.ts`, `server/persistence/commission-restore.test.ts`, `server/store/commission-mcp-execution.test.ts`, `src/controller/commission-mcp-mutations.test.ts`, `src/api/commission-mcp-review.test.ts`, `src/components/commission-mcp-approval-ui.test.ts`, `src/lib/commission-mcp-presentation.test.ts`, `src/lib/commission-track-record.test.ts`, `src/lib/automation-presentation.test.ts`, `src/lib/dispatch-presentation.test.ts`, `e2e/automation-runtime.spec.ts`, `desktop/contributionMcpSmoke.test.ts`, `desktop/commissionMcpSmoke.test.ts`, `desktop/commissionMessagesSmokeFixture.test.ts`, `e2e/commission-mcp-approval.spec.ts`; local browser and separate packaged local-peer acceptance passed; signed, paid-provider, public-service, Intel and actual OS-dialog acceptance remain open |
| MOCK-8 | **Contribution exact-bound MCP execution has local browser and feature-specific native fixture acceptance; public-service and signed two-architecture acceptance remain pending.** A first-party user separately confirms each call against one approved `mcp.mutate` line, exact selected tool/schema/arguments and their own existing connection. The server durably commits a private pending attempt plus cardinality reservation before dispatch; the Project-visible receipt contains reviewed arguments and bounded inert results, never credentials or connection authority. At most 100 append-only attempts are retained. Only a known pre-submit failure releases capacity; pending blocks amendment/landing, restart becomes durable uncertainty, and exact retry is receipt-only. Invalid/oversized results become uncertainty, never truncation or automatic redispatch. Local loopback HTTP/browser and JSON/SQLite fixtures validate deterministic behavior, not public-service acceptance. The native gate first proves the original package refuses loopback, then uses only a disposable startup-scope-modified app copy to verify real OS credentials, separate rendered consent, reader isolation, durable interruption/relaunch without replay and exact managed backups. The original ASAR remains unchanged. This is not public-service/TLS, signed/notarized or Intel evidence. | `contract/contributionExecution.ts`, `contract/mcpExecution.ts`, `server/mcpBoundCall.ts`, `server/mcpBoundExecution.ts`, `server/contributionEffectState.ts`, `server/store/index.ts`, `server/routes/index.ts`, `server/persistence/format.ts`, `src/api/contributionMcpEffectCommands.ts`, `src/controller/contributionMcpEffectMutations.ts`, `desktop/contributionMcpSmoke.mjs` | 🟡 `server/contribution-effect-state.test.ts`, `server/store/contribution-mcp-commit.test.ts`, `server/routes/contribution-mcp-execution.test.ts`, `server/persistence/contribution-effect-attempt.test.ts`, `server/persistence/contribution-effect-recovery.test.ts`, `e2e/contribution-mcp-execution.spec.ts`, `desktop/contributionMcpSmoke.test.ts`, `desktop/contributionMcpSmokeFixture.test.ts`, `desktop/mcpLoopbackSmokePackage.test.ts`; isolated packaged Contribution MCP smoke |
| MOCK-7 | **Contribution governance boundary.** Legacy review-without-reviewer and empty-body delegated judgment retain canned development outcomes and are refused in release profiles before fixture replay. Explicit owner-selected reviews and owner-started delegated judgments cross the real tool-free Messages boundary with durable pending/terminal receipts, exact versions, bounded output and usage accounting; restart retains uncertainty without replay. Draft judgment is advice; Decide may only approve a read-only envelope or land non-effectful work after a fresh authority/risk check. The legacy simulated envelope-effect path is also fixture-only and release-refused; separately, COMMONS-29 defines the real exact-bound, per-call-confirmed MCP mutation path. Local loopback fixtures do not prove paid-provider or public MCP acceptance. | `server/contributionRuntime.ts`, `server/contributionReviewState.ts`, `server/delegatedJudgmentState.ts`, `server/contributionEffectState.ts`, `server/generate.ts`, `server/store/index.ts`, `server/routes/index.ts` | 🟡 |
| MOCK-1 | **The development model** — the one intended behavioral mock. Generation runs through a real Messages + tool-use boundary; development fulfilment is a local deterministic endpoint. Release profiles never enable it implicitly: the selected endpoint is visibly unconfigured and fail-before-write until a real connection exists (MODEL-28). Going live remains config only (MODEL-5); Electron's OS-encrypted provider-key creation/rotation lifecycle, acknowledgement recovery, and atomic connection probe/swap are real and never silently select this fixture. | `server/model/index.ts`, `server/model/endpointExecution.ts`, `server/generate.ts`, `server/runtimeProfile.ts`, `server/routes/providerConnection.ts`, `src/controller/providerCreationCredentialCore.ts`, `desktop/credentialVault.mjs` | 🟡 |
| MOCK-2 | **Seeded/imported artifact bodies** — hand-authored demo doc/email/image/slide/sheet bodies remain fixtures, but `/artifact-content` projects only actual readable seed identities and unambiguous compatibility names under REL-22. It never dumps the global fixture library; clean installs and unrelated tenants receive no fictional body content. CTX-FS-12, CTX-FS-14, CTX-FS-15 and CTX-FS-16 extract actual bounded text/value projections from directly selected PDFs, DOCX, XLSX and PPTX archives; PDF/DOCX/XLSX/PPTX layout, formulas/calculation, embedded-image extraction, notes/media and other rich document extraction remain unbuilt. Ordinary PDF import/attachment remains text-only and does not OCR. PORT-26 implements bounded on-device macOS OCR for explicitly selected images; its UI/packaged acceptance passed for that stated path. PORT-28 implements a separate macOS-only scanned-PDF OCR review action in Document creation; unsigned arm64 native/package acceptance passed; signed/Intel and broader corpus acceptance remain separate. Neither OCR path is a seeded body or provider fixture. CTX-FS-37 implements explicit local XLSX/PPTX review into independent Sheet/Slides drafts; it uses detached bounded imports and ordinary Create, not fixture content, source writes, autosave, sharing or a model call. Its focused browser, UI and unsigned arm64 packaged gates pass; actual OS-dialog, signed/Intel and live-service acceptance remain separate. The fixture does **not** back newly authored documents (including REL-13 standing routine reports), CTX-FS-11 local folder snapshots or PDF/DOCX/XLSX/PPTX attachments: those persist actual bounded bodies under opaque identities. Local previews never substitute the demo library for missing content. Served folder artifacts fetch real content via CTX-FS-5. | `server/data/artifactContent.ts`, `contract/content.ts`, `server/store/index.ts`, `src/components/panels/ArtifactPanel.tsx`, `src/lib/docxExtraction.ts`, `src/lib/xlsxExtraction.ts`, `src/lib/pptxExtraction.ts` | 🟡 |
| MOCK-3 | **External MCP has a real, bounded interactive execution path; other connector fulfilment remains mocked or unavailable.** Tenant-owned HTTPS connections undergo real catalog discovery and isolated schema admission before exact attachment. Both model transports produce owner-approved proposals; confirmation persists a running receipt before one outbound attempt, then saves a bounded inert result, known failure or uncertainty without automatic replay. Electron provisions OS-encrypted tokens through a write-only bridge. Remote metadata is not consent, safety or live health. Deterministic loopback browser and JSON/SQLite recovery fixtures prove this path, not third-party acceptance. Legacy development connectors remain visibly `(mock)` in demo catalogs; clean release catalogs offer no such candidates, and other release adapters remain `unconfigured`; routines reject failed provenance. MODEL-43 adds person-owned native OAuth and an excluded local Messages peer (`desktop/mcpOAuthMessagesSmokeFixture.mjs`), with copied networking/browser handoff only, to prove explicit interactive consent, exact call/result and private SQLite owner retention across signed-in relaunch without receipt redispatch. COMMONS-29 extends this to separately confirmed person-bound Contribution calls and durable private receipts. The Routine OAuth layer now binds a separately reviewed bounded grant and queued calls to the authenticated person, with strict private history joins and peer-redacted projections; local protocol/persistence, five-viewport browser and unsigned arm64 packaged acceptance prove private ownership, exact result/output, relaunch, revoke and disconnect without redispatch. Its separate bounded model peer (`desktop/mcpOAuthRoutineMessagesSmokeFixture.mjs`) remains an excluded fixture, and removing the executor's person argument in a disposable ASAR copy fails the Routine execution gate. Private interactive form rounds now have JSON/SQLite, five-viewport and unsigned arm64 packaged acceptance with explicit Continue/local Stop and no replay; other input modes remain unsupported. PORT-33 integrates person-owned local stdio setup and separately approved interactive calls, with five-viewport browser and unsigned arm64 authored-child acceptance for encrypted grants, one exact result, durable owner history and relaunch without redispatch, then Disconnect/removal. The default harness substitutes exact fixture-only launch consent in an owned package; the [2026-10-12 native review](../acceptance/native-mcp-stdio-2026-10-12.md) separately passed actual Cancel then fresh Allow and the complete authored-peer walk on the unchanged package. Third-party-server acceptance remains open. COMMONS-42 adds separately confirmed person-owned Contribution stdio calls with explicit local-process provenance. MODEL-45 separately enables person-approved local Routine stdio through the native runtime; this does not change interactive connection setup or authorize unattended Commission execution. Public issuer/system-browser, combined real-service/native, signed/Intel acceptance and standing trust remain unfinished. | `server/mcpDiscovery.ts`, `server/mcpCatalog.ts`, `server/mcpHttpTransport.ts`, `server/mcpConnectionService.ts`, `server/routes/mcpConnections.ts`, `server/connectorRuntime.ts`, `server/model/connectorTools.ts`, `server/data/connectorDetails.ts`, `server/runtimeProfile.ts`, `server/routineRunner.ts`, `server/routineMcpAuthority.ts`, `server/contextCatalog.ts`, `src/components/McpCatalogBody.tsx`, `src/components/RoutineMcpApprovalPanel.tsx`, `desktop/routineMcpLocalSmoke.mjs` | 🟡 `server/routes/routine-mcp-oauth.test.ts`, `server/persistence/routine-mcp-oauth.test.ts`, `e2e/routine-mcp-oauth.spec.ts`, `desktop/mcpOAuthRoutineMessagesSmokeFixture.test.ts`; `e2e/mcp-stdio-setup.spec.ts`; packaged `desktop/mcpOAuthSmoke.mjs` and `desktop/mcpStdioSmoke.mjs`; `desktop/routineMcpLocalSmoke.test.ts`, `desktop/routineMcpLocalSmokePeer.test.ts`, `desktop/routineMcpLocalRestoreFixture.test.ts`; public issuer/system-browser, third-party, and signed/Intel release acceptance remain open |
| MOCK-4 | **Live-repository content + Git operations** — demo/live repo files, diff and terminal behavior remain fixtures available as attachable demo candidates only in the persisted demo world; clean release catalogs do not advertise them. The native `localGit` bridge provides real explicit saved tracked-working-tree text captures (CTX-FS-25), transient bounded staged/unstaged full-text review (PORT-25), and explicit tracked-path/selected-file browsing with exact saved-copy intake (CTX-FS-29). A separate conversation-only action (CTX-FS-34) serializes one already-captured comparison into an ordinary bounded JSON text attachment; passive review stays transient, and no additional native or server route is introduced. CTX-FS-31 adds selected PDF/DOCX/XLSX/PPTX extraction through existing isolated renderer workers, not native parsers, automatic OCR or original-document upload. CTX-FS-37 adds an explicit renderer-only review that can seed ordinary Sheet/Slides creation from selected XLSX/PPTX; it does not add Git/native authority, source mutation or model use. PORT-35 adds explicit cancellable one-path staged/unstaged comparison independent of the whole-review limit, with conversation-only exact captured JSON Attach. It grants no automatic live watching, terminal or write authority. The remote `/git/repos/:id/diff` route remains stubbed and returns `409` (PORT-4). | `server/data/contextOptions.ts`, `server/contextCatalog.ts`, `server/bridgeRuntime.ts`, `desktop/localGitReader.mjs`, `desktop/localGitReview.mjs`, `contract/localGitCapture.ts`, `src/lib/gitComparisonCopy.ts` | 🟡 |
| MOCK-5 | **Seed entities** — sessions, projects, artifacts, schedules, runs, dispatch are seeded fixtures (deterministic by design) in the development/review world; release profiles install a clean first-run database and never expose these as user history. A real backend's database + the live model would produce actual rows. | `server/data/sessions.ts`, `server/data/cowork.ts`, `server/initialWorld.ts`, `server/store/index.ts` | 🟡 |
| MOCK-6 | **Usage policy, estimates and provider observations** — per-tenant and per-`(tenantId, providerId)` recorded usage breakdowns, window anchors, and pre-turn in-flight token reservations remain durable/enforced (MODEL-7; concurrent turns reserve estimated headroom before model I/O so parallel requests cannot silently overshoot local ceilings); demo baselines may contain fixture spend, while clean installs start at zero. App ceilings are fixed policy, not provider allowances. Context remains a partial ≈4 chars/token estimate covering conversation turns, base tools, system prompt, and attached snapshot text against catalog metadata, excluding runtime framing/tools and provider-managed context; development/relay counts remain estimates. A separate bounded transient registry records actual response headers and valid completed per-call input/output through the common Messages/Responses execution adapters, isolated by private connection, exact model, credentials, revision and runtime epoch. Observation reads make no external call; explicit DeepSeek balance reads use the fixed official endpoint and a 60-second coalesced cache with a five-second/16 KiB bound and no redirects. Missing/expired observations never become zero/refilled quota. Context breakdown replaces provider/local-limit rows and returns through Back to usage. Paid-provider billing history, external account-wide provider totals, and consumer subscription allowance APIs remain unavailable; local counters follow restored backup state. Loopback/rendering fixtures prove boundaries, not paid-provider acceptance. | `contract/usage.ts`, `contract/providerUsage.ts`, `server/providerUsage.ts`, `server/routes/providerUsage.ts`, `server/generate.ts`, `src/components/ProviderUsageDetails.tsx`, `src/components/UsageDetails.tsx`, `server/usage.ts`, `server/usageRegistry.ts`, `server/persistence/usage-durability.test.ts` | 🟡 local fixture/rendering boundaries verified; paid-provider acceptance remains open |
