import { lazy, useEffect, useRef, useState } from 'react'
import { isExternalMcpId } from '../../../contract/mcpConnections.ts'
import { DeferredMcpConnectionDetail } from '../DeferredMcpConnectionPanel.tsx'
import { DeferredMcpConnectionCreateDialog } from '../DeferredMcpConnectionCreate.tsx'
import { ConnectedResourcesEgoStrip, McpAdmissionWafer } from '../DeferredResourceVisuals.tsx'
import { useContextRegistryProjection } from '../../controller/useContextRegistryProjection.ts'
import { useMcpConnections } from '../../api/mcpConnectionHooks.ts'
import { AlertCircle, FolderOpen, FolderGit2, GitBranch, Github, KeyRound, Plug, Plus, Server, Trash2, Unplug } from 'lucide-react'
import type { ApiToken, Connector, SavedContext, SavedContextKind } from '../../types'
import { PAGE_HEADER_CLASS, PAGE_TITLE_CLASS } from '../../lib/pageHeader'
import { identityTitleProps } from '../../lib/identityTitle'
import { connectorIconFor } from '../../lib/connectors'
import { resolveSavedContext } from '../../lib/savedContextIdentity.ts'
import { DeferredConnectorDetailBody as ConnectorDetailBody } from '../DeferredConnectorContextPanel'
import { DOOR_CLASS } from '../../lib/textDoor'
import * as cardDoor from '../../lib/cardDoor'
import { SOFT_BUTTON_CLASS } from '../../lib/button'
import { FORM_INPUT_CLASS } from '../../lib/formInput'
import { Tooltip } from '../Tooltip'
import { ConfirmDialog } from '../ConfirmDialog'
import { CopyButton } from '../CopyButton'
import { CheckboxRow } from '../Checkbox'
import { Spinner } from '../Spinner'
import { BackButton } from '../BackButton'
import { PageActionButton } from '../PageActionButton'
import { AtomicResourcePage, CompositePageControls, CompositeResourcePage, MainCollectionTemplate, ResourcePageHeader as PageHeader, ResourcePageSection as FoldSection, ResourceUnavailablePage as UnavailableResourcePage } from '../ResourcePage'
import { SectionFilterMenu } from '../SectionFilterMenu'
import type { NavLocation } from '../../lib/nav'
import { useSectionFilter } from '../../lib/useSectionFilter'
import { listContexts } from '../../lib/sectionLists'
import { collectionProjectionItems, structuralCollectionProjection } from '../../lib/collectionProjection'
import { ACCOUNT_MCP_SECTION, LOCAL_FOLDERS_SECTION, LOCAL_GIT_SECTION, localFolderCollectionSection, localGitCollectionSection, type LocalFolderContextRow, type LocalGitContextRow, type CollectionSection, collectionSectionLabel, contextCollectionSections } from '../../lib/collectionSections'
import { LocalFolderConnect, LocalFolderDetail, LocalFolderRow, LocalFolderStatus } from '../DeferredLocalFolders.tsx'
import { LocalGitConnect, LocalGitDetail, LocalGitRow, LocalGitStatus } from '../DeferredLocalGit.tsx'
import { useLocalFolderConnections } from '../../controller/localFolderConnections.ts'
import { useLocalGitConnections } from '../../controller/localGitConnections.ts'
import { localFoldersAvailable } from '../../api/localFolderCapability.ts'
import { localGitAvailable } from '../../api/localGitCapability.ts'
import { isLocalConnectionId } from '../../../contract/localFolderCapture.ts'
import { isLocalGitConnectionId } from '../../../contract/localGitCapture.ts'
import { relativeTime } from '../../lib/relativeTime'
import { countLabel } from '../../lib/countLabel'
import { useContextCatalog } from '../../api/contextCatalog.ts'
import { ContextCatalogNotice } from '../ContextCatalogNotice.tsx'
import { useMe, useApiTokens, useSchedules } from '../../api/hooks.ts'
import { API_BASE } from '../../api/client.ts'
import { resolveResourceUnavailable, retryResourceQueries } from '../../api/resourceRead.ts'
import { keys } from '../../api/keys.ts'
import { apiTokenMintReveal, clearApiTokenMintReveal, enqueueApiTokenMint, heldApiTokenMint, resumeApiTokenMint, useApiTokenMintStatus } from '../../controller/apiTokenMintMutations.ts'
import { enqueueApiTokenRevocation, heldApiTokenRevocations, isApiTokenRevocationHeld, useApiTokenRevocationStatus } from '../../controller/apiTokenRevocationMutations.ts'
import { enqueueSavedContextCreation, isSavedContextCreationHeld, useSavedContextCreationStatus } from '../../controller/savedContextCreationMutations.ts'
import { isSavedContextConnectionHeld, updateSavedContextConnection, useSavedContextConnectionMutationStatus } from '../../controller/savedContextConnectionMutations'
import { enqueueSavedContextDeletion, isSavedContextDeletionHeld, useSavedContextDeletionStatus } from '../../controller/savedContextDeletionMutations'
import { FormField } from '../FormDialog.tsx'
import { useRelations } from '../../controller/useRelations'
import { HOVER_REVEAL } from '../../lib/hoverReveal'
import { useSectionShell, DeferredVisualSection, BridgeProvenanceDoor, useRecordView, StatusPill, SearchBox } from './sectionShared.tsx'

const DeferredRepoDetailBody = lazy(() =>
  import('../AppearanceCard.tsx').then((m) => ({ default: m.RepoDetailBody })),
)

/* ─────────────────────────── Contexts ─────────────────────────── */

/** The reusable context the account already knows about — connectors and MCP
 *  servers (set up / authenticated once) plus the repos you've attached before.
 *  Manage them here once; any session reuses them from Add-context. Statuses and
 *  removals are interactive (local state), like the Scheduled toggles. */
/** Row icon for a saved context — repo (local vs GitHub), MCP server, or the
 *  service-specific connector mark. Shared by the list row and the detail page. */
function contextIcon(ctx: SavedContext) {
  return ctx.kind === 'repo'
    ? ctx.origin === 'local'
      ? FolderGit2
      : Github
    : ctx.kind === 'mcp'
      ? Server
      : connectorIconFor(ctx.connectorKind)
}

/** Presentation groups only; candidates and setup metadata come from the API. */
const CONTEXT_CATALOG_GROUPS: { kind: SavedContextKind; label: string }[] = [
  { kind: 'connector', label: 'Connectors' },
  { kind: 'mcp', label: 'MCP servers' },
  { kind: 'repo', label: 'Repositories' },
]

/** The header "Add context" button + its popover. Lists everything not yet saved
 *  (grouped by type); adding one drops it from the popover and into the list,
 *  staying open so several can be added in a row. */
function AddContextControl({
  existingIds,
  onAdd,
  pendingLabel,
}: {
  existingIds: Set<string>
  onAdd: (ctx: SavedContext) => void
  pendingLabel: (id: string) => string | null
}) {
  const [open, setOpen] = useState(false)
  const [mcpSetup, setMcpSetup] = useState(false)
  const [localSetup, setLocalSetup] = useState(false)
  const [localGitSetup, setLocalGitSetup] = useState(false)
  const { AnchoredPopover } = useSectionShell()

  const catalog = useContextCatalog(open)
  const groups = CONTEXT_CATALOG_GROUPS.map((g) => ({
    ...g,
    items: (catalog.data?.setups ?? []).filter((c) => c.kind === g.kind && !existingIds.has(c.id)),
  })).filter((g) => g.items.length > 0)

  return (
    <div className="relative">
      <PageActionButton
        icon={<Plus size={15} />}
        onClick={() => setOpen((o) => !o)}
        mirrorsRailFor="contexts"
        onRailInvoke={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        Add context
      </PageActionButton>

      <AnchoredPopover
        open={open}
        onDismiss={() => setOpen(false)}
        role="dialog"
        ariaLabel="Add context"
        placementClassName="right-0 z-30 mt-2 w-[320px] overflow-hidden"
      >
          <div className="max-h-[min(60dvh,420px)] overflow-y-auto p-2">
            {localFoldersAvailable() && <>
              <button type="button" onClick={() => setLocalSetup(value => !value)} aria-expanded={localSetup}
                className="mb-2 flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-[13px] font-medium text-accent-strong hover:bg-panel-2">
                <FolderOpen size={15} />Connect a local folder
              </button>
              {localSetup && <LocalFolderConnect />}
            </>}
            {localGitAvailable() && <>
              <button type="button" onClick={() => setLocalGitSetup(value => !value)} aria-expanded={localGitSetup}
                className="mb-2 flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-[13px] font-medium text-accent-strong hover:bg-panel-2">
                <GitBranch size={15} />Connect a local repository
              </button>
              {localGitSetup && <LocalGitConnect />}
            </>}
            <button type="button" onClick={() => { setOpen(false); setMcpSetup(true) }}
              className="mb-2 flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-[13px] font-medium text-accent-strong hover:bg-panel-2">
              <Server size={15} />Add an MCP server
            </button>
            <ContextCatalogNotice query={catalog} />
            {catalog.data && groups.length === 0 ? (
              <div className="px-2 py-6 text-center text-[12px] text-ink-faint">
                {catalog.data.developmentFixtures ? 'Everything’s set up — nothing new to add.' : 'Add a local folder or an MCP server. Other integrations are not available yet.'}
              </div>
            ) : (
              groups.map((g) => (
                <div key={g.kind} className="pb-1">
                  <p className="px-1.5 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-wide text-ink-faint">
                    {g.label}
                  </p>
                  {g.items.map((c) => (
                    <AddContextRow
                      key={c.id}
                      ctx={c}
                      onAdd={() => onAdd(c)}
                      pendingLabel={pendingLabel(c.id)}
                    />
                  ))}
                </div>
              ))
            )}
          </div>
      </AnchoredPopover>
      {mcpSetup && <DeferredMcpConnectionCreateDialog onClose={() => setMcpSetup(false)} />}
    </div>
  )
}

function AddContextRow({
  ctx,
  onAdd,
  pendingLabel,
}: {
  ctx: SavedContext
  onAdd: () => void
  pendingLabel: string | null
}) {
  const Icon = contextIcon(ctx)
  return (
    <button
      onClick={onAdd}
      disabled={pendingLabel !== null}
      aria-busy={pendingLabel === 'Adding…' || undefined}
      className="group mb-0.5 flex w-full items-center gap-2.5 rounded-lg px-1.5 py-1.5 text-left transition enabled:hover:bg-panel-2 disabled:cursor-wait disabled:opacity-65"
    >
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-panel-2 text-ink-soft">
        <Icon size={15} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-medium text-ink">{ctx.label}</span>
        <span className="block truncate text-[11px] text-ink-faint">
          {ctx.detail}
          {ctx.kind !== 'repo' && ctx.status !== 'connected' ? ' · Needs authentication' : ''}
          {pendingLabel ? ` · ${pendingLabel}` : ''}
        </span>
      </span>
      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-ink-faint transition group-enabled:group-hover:bg-accent-solid group-enabled:group-hover:text-on-solid">
        {pendingLabel === 'Adding…' ? <Spinner size={12} /> : <Plus size={14} />}
      </span>
    </button>
  )
}

/** The Contexts list. Its kind facet is one live choice mirrored in rail and
 *  main-page Filter & sort controls (UI-19/UI-37); the named families remain structural page/rail sections rather than
 *  being flattened away. */
function ContextsSection({
  collectionSectionId,
  contextId,
  onBack,
  backTo,
}: {
  collectionSectionId: string | null
  /** The open detail (null = the list) — nav-owned (ADAPT-15: the detail was once
   *  component state with no address; now it's a page at /contexts/:id). */
  contextId: string | null
  onBack: () => void
  backTo: NavLocation | null
}) {
  const rel = useRelations()
  // The base list is server-owned: a connect / disconnect routes through the server,
  // which broadcasts `connector.status`, so the row's auth state reconciles here and
  // on every other client. Until that first answer, the registry stays empty — a
  // bundled demo row is not a truthful substitute for server-owned state.
  const saved = useContextRegistryProjection()
  const localFolders = useLocalFolderConnections()
  const localGit = useLocalGitConnections()
  const items = saved.data?.contexts ?? []
  const me = useMe().data
  const creation = useSavedContextCreationStatus()
  useSavedContextConnectionMutationStatus()
  useSavedContextDeletionStatus()
  const [query, setQuery] = useState('')
  const [removeTarget, setRemoveTarget] = useState<SavedContext | null>(null)
  const [filter] = useSectionFilter('contexts')
  const contextIdRef = useRef(contextId)
  contextIdRef.current = contextId

  // Add / remove / connect all route through the SERVER (the registry is the
  // system of record — these once lived in component state and silently
  // evaporated when the section unmounted). Their existing command path updates
  // the local cache, while the broadcast reconciles every other client.
  const mutationHeld = (id: string) =>
    isSavedContextCreationHeld(id) || isSavedContextConnectionHeld(id) || isSavedContextDeletionHeld(id)
  const toggle = (id: string) => {
    const item = items.find((c) => c.id === id)
    if (item && !mutationHeld(id)) {
      void updateSavedContextConnection(id, item.status === 'connected' ? 'needs-auth' : 'connected')
    }
  }
  const requestRemove = (context: SavedContext) => {
    if (!mutationHeld(context.id)) setRemoveTarget(context)
  }
  const confirmRemove = () => {
    const target = removeTarget
    if (!target) return
    setRemoveTarget(null)
    void enqueueSavedContextDeletion(target.id, target.connectionRevision ?? 0).then((outcome) => {
      // Removal may settle after the person has left this detail. Only the
      // pane that is still showing the removed row should return to its root.
      if (outcome === 'applied' && contextIdRef.current === target.id) onBack()
    })
  }
  const add = (ctx: SavedContext) => {
    if (!me || isSavedContextCreationHeld(ctx.id)) return
    void enqueueSavedContextCreation({ tenantId: me.tenant.id, context: ctx })
  }
  const creationLabel = (id: string): string | null => {
    if (!isSavedContextCreationHeld(id)) return null
    if (creation.activeResourceId !== id) return 'Queued'
    return creation.error ? 'Waiting for Retry' : 'Adding…'
  }
  // Clicking a row drills into the same detail a session shows for that context —
  // through the controller (rel.navigate), so the page has an address and history.
  // A stale id (removed context, dead link) degrades to the list.
  const open = contextId ? (items.find((c) => c.id === contextId) ?? null) : null
  const removalConfirmation = removeTarget ? (
    <ConfirmDialog
      title={`Remove ${removeTarget.label}?`}
      body="This removes the saved setup from Contexts. Existing session attachments stay, but new sessions cannot reuse it until you add it again."
      confirmLabel="Remove"
      onCancel={() => setRemoveTarget(null)}
      onConfirm={confirmRemove}
    />
  ) : null
  if (contextId && isExternalMcpId(contextId)) {
    return <DeferredMcpConnectionDetail key={contextId} id={contextId} onBack={onBack} backTo={backTo} />
  }
  if (contextId && isLocalConnectionId(contextId)) {
    return <LocalFolderDetail key={contextId} id={contextId} onBack={onBack} backTo={backTo} />
  }
  if (contextId && isLocalGitConnectionId(contextId)) {
    return <LocalGitDetail key={contextId} id={contextId} onBack={onBack} backTo={backTo} />
  }
  if (open)
    return (
      <>
        <ContextDetail
          ctx={open}
          onBack={onBack}
          backTo={backTo}
          onToggle={() => toggle(open.id)}
          mutationHeld={mutationHeld(open.id)}
          onRemove={() => requestRemove(open)}
        />
        {removalConfirmation}
      </>
    )
  if (contextId) {
    return (
      <UnavailableResourcePage
        title="Context"
        state={resolveResourceUnavailable([saved])}
        message="This context isn’t available to this account (or no longer exists)."
        backTo={backTo ?? { kind: 'section', section: 'contexts', projectId: null, scheduleId: null }}
        onBack={onBack}
        onRetry={() => retryResourceQueries([keys.savedContexts])}
      />
    )
  }

  const needle = query.trim().toLowerCase()
  // The SAME list the rail's context children show (kind facet + order),
  // narrowed by this page's own search.
  const visible = listContexts(items, filter).filter(
    (c) => needle === '' || c.label.toLowerCase().includes(needle) || c.detail.toLowerCase().includes(needle),
  )
  const allGroups: CollectionSection<SavedContext | LocalFolderContextRow | LocalGitContextRow>[] = [
    ...contextCollectionSections(visible),
    ...(localFolders.available ? [localFolderCollectionSection(localFolders.rows, filter, query)] : []),
    ...(localGit.available ? [localGitCollectionSection(localGit.rows, filter, query)] : []),
  ]
  const groups = allGroups.filter((group) => group.items.length > 0 || group.id === LOCAL_FOLDERS_SECTION.id || group.id === LOCAL_GIT_SECTION.id)
  const selectedLabel = collectionSectionId
    ? collectionSectionLabel('contexts', collectionSectionId)
    : undefined
  const selectedResourceGroup = collectionSectionId
    ? allGroups.find((group) => group.id === collectionSectionId) ?? null
    : null
  const accountMcpSelected = collectionSectionId === ACCOUNT_MCP_SECTION.id
  const sectionSelected = selectedLabel !== undefined
  const accountMcpGroup = {
    ...ACCOUNT_MCP_SECTION,
    summary: 'MCP endpoint, toolset, and access tokens',
    items: [] as SavedContext[],
  }
  const shownGroups = selectedResourceGroup
    ? [selectedResourceGroup]
    : accountMcpSelected
      ? [accountMcpGroup]
      : [...groups, accountMcpGroup]
  const projection = structuralCollectionProjection<SavedContext | LocalFolderContextRow | LocalGitContextRow>({
    section: 'contexts',
    fallbackLabel: 'Contexts',
    empty: 'No contexts match.',
    itemNoun: 'context',
    groups: shownGroups.map((group) => ({
      key: group.id,
      label: group.label,
      summary: group.id === ACCOUNT_MCP_SECTION.id ? accountMcpGroup.summary : undefined,
      keepEmpty: selectedResourceGroup?.id === group.id || group.id === ACCOUNT_MCP_SECTION.id || group.id === LOCAL_FOLDERS_SECTION.id || group.id === LOCAL_GIT_SECTION.id,
      startFolded:
        !sectionSelected &&
        (group.id === LOCAL_FOLDERS_SECTION.id || group.id === LOCAL_GIT_SECTION.id) &&
        group.items.length === 0,
      empty: 'No contexts in this section.',
      items: collectionProjectionItems<SavedContext | LocalFolderContextRow | LocalGitContextRow>(
        group.items,
        (context) => context.id,
        (context) => context.label,
      ),
    })),
  })

  return (
    <>
      <CompositeResourcePage section="contexts" sectionPage={sectionSelected}>
        <PageHeader
          title="Contexts"
          subtitle={selectedLabel ?? (
            <>
              Manage saved contexts and inspect external MCP servers. Inspect a server, attach its admitted tools to a conversation, then approve each call before it runs.
            </>
          )}
        >
          <AddContextControl
            existingIds={new Set(items.map((c) => c.id))}
            onAdd={add}
            pendingLabel={creationLabel}
          />
        </PageHeader>
        <CompositePageControls
          section="contexts"
          filter={<SectionFilterMenu section="contexts" placement="page" />}
          search={<SearchBox inline value={query} onChange={setQuery} placeholder="Search contexts…" mirrorsRailFor="contexts" />}
        />
        {localFolders.available && <LocalFolderStatus />}
        {localGit.available && <LocalGitStatus />}

        <MainCollectionTemplate
          projection={projection}
          renderItem={(item) => item.value.kind === 'local-folder'
            ? <LocalFolderRow connection={item.value} onOpen={() => rel.navigate('contexts', item.value.id)} /> : item.value.kind === 'local-git'
              ? <LocalGitRow connection={item.value} onOpen={() => rel.navigate('contexts', item.value.id)} /> : (
            <ContextRow
              ctx={item.value}
              onOpen={() => rel.navigate('contexts', item.value.id)}
              onToggle={() => toggle(item.value.id)}
              mutationHeld={mutationHeld(item.value.id)}
              onRemove={() => { if (item.value.kind !== 'local-folder' && item.value.kind !== 'local-git') requestRemove(item.value) }}
            />
          )}
          renderEmptyGroup={(group) =>
            group.key === ACCOUNT_MCP_SECTION.id ? <McpAccessCard />
              : group.key === LOCAL_FOLDERS_SECTION.id && localFolders.status === 'ready' ? <p className="py-2 text-[12px] text-ink-soft">{localFolders.rows.length ? 'No local folders match this filter.' : 'Use Add context → Connect a local folder. Connections belong to this account on this device; saved conversation copies are separate.'}</p>
                : group.key === LOCAL_GIT_SECTION.id && localGit.status === 'ready' ? <p className="py-2 text-[12px] text-ink-soft">{localGit.rows.length ? 'No local repositories match this filter.' : 'Use Add context → Connect a local repository. Connections belong to this account on this device; saved snapshots are separate.'}</p> : undefined
          }
        />
      </CompositeResourcePage>
      {removalConfirmation}
    </>
  )
}

/** The other direction of the Contexts page (access-parity INV-11): the rows
 *  above are what THIS account connects to; this card is how other agents
 *  connect to IT. Hosted accounts mint a one-time-reveal credential; the
 *  desktop's device-local principal needs none because non-browser callers
 *  reach the origin-pinned loopback service directly. */
function McpAccessCard() {
  const me = useMe()
  const signedIn = me.data?.via === 'session'
  const localDesktop = me.data?.local === true && me.data.via === 'default'
  const identityKey = me.data
    ? `${me.data.user.id}:${me.data.tenant.id}:${me.data.via ?? 'unsigned'}`
    : null
  const tokens = useApiTokens(signedIn)
  const tokenMint = useApiTokenMintStatus()
  const tokenRevocation = useApiTokenRevocationStatus()
  const [label, setLabel] = useState('')
  const [core, setCore] = useState(true)
  const [mintRecoveryIdentity, setMintRecoveryIdentity] = useState<string | null>(null)
  const mintRecoveryChecked = mintRecoveryIdentity === identityKey
  const mintHeld = heldApiTokenMint(identityKey)
  const visibleMinted = apiTokenMintReveal(identityKey)?.session ?? null
  // The controller owns the sensitive reveal and frozen request across page
  // navigation. Component-local state is only an unsubmitted label draft.
  useEffect(() => {
    setLabel('')
    if (identityKey) resumeApiTokenMint(identityKey)
    setMintRecoveryIdentity(identityKey)
  }, [identityKey])
  // The externally dialable endpoint, derived from API_BASE like the relay
  // panel's URLs — right in EVERY deploy shape (dev's Vite proxy forwards
  // /api, not the root `/mcp` alias, so the base-path form is the one that
  // always answers; production serves both).
  const baseUrl = `${new URL(API_BASE, window.location.origin).href.replace(/\/$/, '')}/mcp`
  // `?toolset=core` narrows tools/list to the everyday subset — a PRESENTATION
  // choice for the connecting client (a model's tool context stays small);
  // every operation stays callable by name on either URL (INV-11).
  const mcpUrl = core ? `${baseUrl}?toolset=core` : baseUrl
  const mint = () => {
    if (!identityKey || mintHeld) return
    const frozenLabel = label.trim() || undefined
    void enqueueApiTokenMint({ identityKey, label: frozenLabel }).then((outcome) => {
      if (outcome === 'applied') setLabel('')
    })
  }
  // Ready-to-paste client wiring (the generic `mcpServers` shape MCP clients
  // share — deliberately no harness-specific install recipe: that design
  // lesson is locked by server/routes/connector-serve.test.ts). Computed for the COPY
  // ACTION only, never rendered — the credential shows in exactly one place.
  const jsonConfig = visibleMinted
    ? JSON.stringify({ mcpServers: { workspace: { type: 'http', url: mcpUrl, headers: { Authorization: `Bearer ${visibleMinted.token}` } } } }, null, 2)
    : null
  const localJsonConfig = JSON.stringify({ mcpServers: { workspace: { type: 'http', url: mcpUrl } } }, null, 2)
  // A refetch may observe committed absence while the originating response is
  // still uncertain. Merge the eager snapshots back for presentation only;
  // the API cache remains a projection of server truth.
  const tokenRows: ApiToken[] = [
    ...(tokens.data ?? []),
    ...heldApiTokenRevocations().filter((held) =>
      !(tokens.data ?? []).some((token) => token.id === held.id)),
  ]
  return (
    <div className="space-y-3 py-3.5 text-[13px] leading-relaxed text-ink-soft">
        {localDesktop ? (
          <p>
            Any device-local MCP client — another agent, editor, or script — can drive everything
            this UI can through the loopback endpoint. No access token is required; browser requests
            remain pinned to this desktop app's exact origin.
          </p>
        ) : (
          <p>
            Any MCP client — another agent, editor, or script — can drive everything this UI can:
            same account, same walls, by construction. Point it at the endpoint and authenticate with
            a minted token.
          </p>
        )}
        <div className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate rounded-lg bg-panel-2/50 px-2.5 py-1.5 font-mono text-[12px] text-ink">{mcpUrl}</span>
          <CopyButton text={mcpUrl} ariaLabel="Copy the MCP endpoint URL" />
        </div>
        <CheckboxRow checked={core} onToggle={() => setCore(!core)} className="text-[12px]">
          <span>
            <span className="font-medium text-ink">Core toolset</span> — list only the everyday tools (sessions, messages,
            projects, schedules…), so an AI client's tool context stays small. Every operation remains callable either way.
          </span>
        </CheckboxRow>
        {localDesktop ? (
          <div className="flex items-center gap-2 text-[11px] text-ink-faint">
            <CopyButton
              text={localJsonConfig}
              label="Copy client config"
              ariaLabel="Copy the device-local MCP client JSON config"
            />
            <span>
              the <span className="font-mono">mcpServers</span> JSON block most MCP clients accept — loopback endpoint wired in, no credential to store.
            </span>
          </div>
        ) : visibleMinted ? (
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate rounded-lg bg-panel-2/50 px-2.5 py-1.5 font-mono text-[12px] text-ink">{visibleMinted.token}</span>
              <CopyButton text={visibleMinted.token} label="Copy token" ariaLabel="Copy the access token" />
            </div>
            <p className="text-[11px] text-ink-faint">
              Shown once — send it as <span className="font-mono">Authorization: Bearer …</span>. It authenticates as you; treat it
              like your password. You can revoke it below at any time.
            </p>
            {jsonConfig && (
              <div className="flex items-center gap-2 text-[11px] text-ink-faint">
                <CopyButton text={jsonConfig} label="Copy client config" ariaLabel="Copy the MCP client JSON config (endpoint + token)" />
                <span>
                  the <span className="font-mono">mcpServers</span> JSON block most MCP clients accept — endpoint and token wired in.
                </span>
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-end gap-2.5">
            <div className="min-w-0 flex-1 basis-56">
              <FormField label="Token label" optional>
                <input
                  type="text"
                  value={mintHeld?.label ?? label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="e.g. laptop MCP"
                  maxLength={80}
                  disabled={!signedIn || !!mintHeld || !mintRecoveryChecked}
                  className={FORM_INPUT_CLASS}
                />
              </FormField>
            </div>
            <button
              onClick={mint}
              disabled={!!mintHeld || !signedIn || !mintRecoveryChecked}
              className={`flex items-center gap-1.5 ${SOFT_BUTTON_CLASS} px-3 py-1.5 text-[12px] disabled:opacity-50`}
            >
              <KeyRound size={13} />
              {mintHeld ? 'Securing token…' : 'Mint access token'}
            </button>
            {!signedIn && <span className="text-[11px] text-ink-faint">Sign in to mint — a token is minted from a verified session.</span>}
            {mintHeld && tokenMint.error && <span className="text-[11px] text-danger-strong">{tokenMint.error}</span>}
          </div>
        )}
        {signedIn && tokenRows.length > 0 && (
          <div className="space-y-1 border-t border-line pt-2.5">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-faint">Active tokens</div>
            {tokenRows.map((t) => {
              const tokenName = t.label ?? 'Unlabeled token'
              const revoking = isApiTokenRevocationHeld(t.id)
              const active = tokenRevocation.activeResourceId === t.id
              const failed = active && tokenRevocation.error !== null
              return (
                <div
                  key={t.id}
                  data-api-token-id={t.id}
                  data-api-token-revocation={failed ? 'failed' : revoking ? 'pending' : undefined}
                  aria-busy={revoking || undefined}
                  className="flex items-center gap-2 text-[12px]"
                >
                  <KeyRound size={12} className="shrink-0 text-ink-faint" />
                  <span className="min-w-0 flex-1 truncate text-ink">
                    {tokenName}
                    <span className="text-ink-faint"> · minted {new Date(t.createdAt).toLocaleDateString()}</span>
                    {visibleMinted?.tokenId === t.id && <span className="text-ok-strong"> · just minted</span>}
                    {failed && <span className="text-danger-strong"> · revocation needs attention</span>}
                  </span>
                  <button
                    onClick={() => {
                      if (revoking) return
                      void enqueueApiTokenRevocation(t).then((outcome) => {
                        if (outcome !== 'applied') return
                        // A reveal remains copyable until exact server truth
                        // proves its registry row gone, then retires with it.
                        clearApiTokenMintReveal(t.id)
                      })
                    }}
                    disabled={revoking}
                    aria-label={
                      failed
                        ? `Revocation needs attention for ${tokenName}`
                        : revoking
                          ? `${active ? 'Revoking' : 'Queued to revoke'} ${tokenName}`
                          : `Revoke ${tokenName}`
                    }
                    className="flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-medium text-ink-faint transition hover:bg-danger-tint hover:text-danger-strong disabled:opacity-60"
                  >
                    {failed ? <AlertCircle size={11} /> : revoking ? <Spinner size={11} /> : null}
                    {failed ? 'Needs attention' : revoking ? (active ? 'Revoking…' : 'Queued…') : 'Revoke'}
                  </button>
                </div>
              )
            })}
            <p className="text-[11px] text-ink-faint">
              Revoking kills the credential immediately — the registry, not the signature, is what keeps a token alive.
            </p>
          </div>
        )}
    </div>
  )
}

function ContextRow({
  ctx,
  onOpen,
  onToggle,
  mutationHeld,
  onRemove,
}: {
  ctx: SavedContext
  onOpen: () => void
  onToggle: () => void
  mutationHeld: boolean
  onRemove: () => void
}) {
  const rel = useRelations()
  const Icon = contextIcon(ctx)
  const connected = ctx.status === 'connected'
  const mcpConn = useMcpConnections().data?.connections.find((c) => c.id === ctx.id)

  return (
    // The row is a @container: its metadata is gated on the row's OWN width,
    // not the viewport (UI-9, docs/ui-invariants.md) — in a ~380px split pane
    // on a wide window the viewport is `sm:` but the row can't afford what
    // `sm:` promises. Fixed-width blocks yield in order (sessions/last-used
    // meta, then the pill) so the flex-1 identity column — the connector's
    // name — never collapses. Dividers come from the ledger container's
    // divide-y (lib/ledger), so the row no longer draws its own.
    <div
      onClick={cardDoor.cardDoorClick(onOpen)}
      className={`group @container flex items-center gap-3 ${cardDoor.ROW_DOOR_CLASS}`}
    >
      {/* The WHOLE row drills into the detail (UI-17) — the hover wash has always
          lit the whole row, but only this left region used to be a button, so the
          gap beside the status pill swallowed the click. The trailing controls
          keep their own handlers; the card door steps aside for them. */}
      <div className="flex min-w-0 flex-1 items-center gap-3 py-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-panel-2 text-ink-soft">
          <Icon size={16} />
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <button
              onClick={onOpen}
              className={`min-w-0 truncate text-left text-[13px] text-ink hover:text-co ${DOOR_CLASS}`}
            >
              {ctx.label}
            </button>
            {ctx.kind === 'repo' && (
              <span className="shrink-0 rounded bg-panel-2 px-1.5 py-0.5 text-[10px] font-medium text-ink-soft">
                {ctx.origin === 'local' ? 'Local' : 'GitHub'}
              </span>
            )}
            {ctx.bridge && <BridgeProvenanceDoor bridge={ctx.bridge} onNavigate={(id) => rel.navigate('bridges', id)} />}
          </div>
          <div className="truncate text-[12px] text-ink-faint">{ctx.detail}</div>
        </div>

        <div className="hidden shrink-0 pr-1 text-right @2xl:block">
          <div className="text-[12px] text-ink-soft">
            {ctx.sessions} session{ctx.sessions === 1 ? '' : 's'}
          </div>
          <div className="text-[11px] text-ink-faint">
            {ctx.lastUsedAt == null ? 'Never used' : `Last used ${relativeTime(ctx.lastUsedAt)}`}
          </div>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {mcpConn && (
          <span className="hidden @lg:inline-flex">
            <McpAdmissionWafer connection={mcpConn} compact />
          </span>
        )}
        {/* In a tight row the pill yields its width to the name column — the
            detail view (and the connect/disconnect control itself) carries the
            status. */}
        <span className="hidden @sm:block">
          {ctx.kind === 'repo' ? (
            <StatusPill tone="neutral" label={ctx.dependsOnGitHub ? 'via GitHub' : 'Local only'} />
          ) : (
            <StatusPill tone={isExternalMcpId(ctx.id) ? 'neutral' : connected ? 'ok' : 'warn'}
              label={isExternalMcpId(ctx.id) ? connected ? 'Inspected' : 'Inactive' : connected ? 'Connected' : 'Needs auth'} />
          )}
        </span>

        {/* Hover-revealed actions — same idiom as the panel's per-folder delete. */}
        {!isExternalMcpId(ctx.id) && <div className={`flex items-center gap-1 focus-within:opacity-100 ${HOVER_REVEAL}`}>
          {!ctx.bridge && (
            <>
              {ctx.kind !== 'repo' && (
                <Tooltip label={connected ? 'Disconnect' : 'Connect'}>
                  <button
                    onClick={onToggle}
                    disabled={mutationHeld}
                    aria-label={connected ? `Disconnect ${ctx.label}` : `Connect ${ctx.label}`}
                    className="flex h-7 w-7 items-center justify-center rounded-md text-ink-faint transition hover:bg-panel-2 hover:text-ink disabled:cursor-wait disabled:opacity-50"
                  >
                    {connected ? <Unplug size={14} /> : <Plug size={14} />}
                  </button>
                </Tooltip>
              )}
              <button
                onClick={onRemove}
                disabled={mutationHeld}
                title="Remove from contexts"
                aria-label={`Remove ${ctx.label} from contexts`}
                className="flex h-7 w-7 items-center justify-center rounded-md text-ink-faint transition hover:bg-removed-bg hover:text-removed disabled:cursor-wait disabled:opacity-50"
              >
                <Trash2 size={14} />
              </button>
            </>
          )}
        </div>}
      </div>
    </div>
  )
}

/** Drill-down for one saved context — the same detail a session shows when you
 *  click its chip. Connectors / MCP servers reuse the live sidebar's body
 *  (ConnectorDetailBody); repos get an equivalent summary of where they live and
 *  what attaching one grants. */
function ContextDetail({
  ctx,
  onBack,
  backTo,
  onToggle,
  mutationHeld,
  onRemove,
}: {
  ctx: SavedContext
  onBack: () => void
  backTo: NavLocation | null
  onToggle: () => void
  mutationHeld: boolean
  onRemove: () => void
}) {
  useRecordView('context', ctx.id)
  const rel = useRelations()
  const schedules = useSchedules().data ?? []
  const Icon = contextIcon(ctx)
  const isRepo = ctx.kind === 'repo'
  const connected = ctx.status === 'connected'
  const asConnector: Connector = {
    id: ctx.id,
    label: ctx.label,
    kind: ctx.kind === 'mcp' ? 'mcp' : ctx.connectorKind,
  }
  const downstreamItems = [
    ...rel
      .allProjects()
      .filter((p) =>
        rel
          .contextsForProject(p.id)
          .some((c) => resolveSavedContext([ctx], c.label, c.source?.id)?.id === ctx.id),
      )
      .map((p) => ({
        key: `proj:${p.id}`,
        label: p.name,
        meta: 'Project',
        onClick: () => rel.navigate('projects', p.id),
      })),
    ...schedules
      .filter((s) =>
        s.steps.some(
          (st) => st.tool.id === ctx.id || st.tool.label.toLowerCase() === ctx.label.toLowerCase(),
        ),
      )
      .map((s) => ({
        key: `sched:${s.id}`,
        label: s.name,
        meta: 'Routine',
        onClick: () => rel.navigate('scheduled', s.id),
      })),
  ]

  return (
    <AtomicResourcePage>
      <header className={PAGE_HEADER_CLASS}>
        <div className="flex min-w-0 items-start gap-3">
          {/* Back follows real history (the detail is now addressable, ADAPT-15 — a
              chip door can arrive from a project page or a contributor row, not just
              the Contexts list); the structural fallback is that list. */}
          <BackButton
            to={backTo ?? { kind: 'section', section: 'contexts', projectId: null, scheduleId: null }}
            onBack={onBack}
          />
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-panel-2 text-ink-soft">
            <Icon size={20} />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 {...identityTitleProps(ctx.label)} className={`${PAGE_TITLE_CLASS} truncate`}>{ctx.label}</h1>
              {isRepo && (
                <span className="shrink-0 rounded bg-panel-2 px-1.5 py-0.5 text-[10px] font-medium text-ink-soft">
                  {ctx.origin === 'local' ? 'Local' : 'GitHub'}
                </span>
              )}
            </div>
            <p className="mt-0.5 truncate text-[13px] text-ink-soft">{ctx.detail}</p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {ctx.bridge ? (
            <button
              type="button"
              onClick={() => rel.navigate('bridges', ctx.bridge!.id)}
              className="flex items-center gap-1.5 rounded-md border border-line-strong bg-surface px-3 py-1.5 text-[13px] font-medium text-ink transition hover:border-accent"
            >
              Manage on {ctx.bridge.label}
            </button>
          ) : (
            <>
              {!isRepo && (
                <button
                  onClick={onToggle}
                  disabled={mutationHeld}
                  className="flex items-center gap-1.5 rounded-md border border-line-strong bg-surface px-3 py-1.5 text-[13px] font-medium text-ink transition hover:border-accent disabled:cursor-wait disabled:opacity-50"
                >
                  {connected ? <Unplug size={14} /> : <Plug size={14} />}
                  {connected ? 'Disconnect' : 'Connect'}
                </button>
              )}
              <button
                onClick={onRemove}
                disabled={mutationHeld}
                className="flex items-center gap-1.5 rounded-md border border-line px-3 py-1.5 text-[13px] font-medium text-ink-soft transition hover:border-removed hover:bg-removed-bg hover:text-removed disabled:cursor-wait disabled:opacity-50"
              >
                <Trash2 size={14} />
                Remove
              </button>
            </>
          )}
        </div>
      </header>

      {(() => {
        const upstreamItems = [
          ...(ctx.bridge
            ? [{
                key: `bridge:${ctx.bridge.id}`,
                label: ctx.bridge.label,
                meta: ctx.bridge.status === 'online' ? 'Bridge · online' : 'Bridge · offline',
                onClick: () => rel.navigate('bridges', ctx.bridge!.id),
              }]
            : []),
          ...(isRepo && ctx.dependsOnGitHub ? [{ key: 'github-connector', label: 'GitHub connector' }] : []),
        ]
        return (
          <ConnectedResourcesEgoStrip
            upstreamLabel={upstreamItems.length > 0 ? (ctx.bridge ? 'Provisioned by' : 'Depends on') : undefined}
            upstreamItems={upstreamItems.length > 0 ? upstreamItems : undefined}
            centerLabel={ctx.label}
            downstreamLabel="Attached to"
            downstreamItems={downstreamItems}
          />
        )
      })()}

      <div>
        <FoldSection
          title="Details"
          summary={`${connected ? 'Connected' : 'Needs authentication'} · ${countLabel(ctx.sessions, 'session')}`}
        >
          {isRepo ? (
            <DeferredVisualSection label="repository details">
              <DeferredRepoDetailBody ctx={ctx} />
            </DeferredVisualSection>
          ) : (
            <ConnectorDetailBody connector={asConnector} connected={connected} />
          )}
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line/70 pt-3 text-[12px] text-ink-soft">
            <span>
              Sessions attached: <strong className="font-medium text-ink">{ctx.sessions}</strong>
            </span>
            <span>·</span>
            <span>
              Last used:{' '}
              <strong className="font-medium text-ink">
                {ctx.lastUsedAt == null ? 'Never' : relativeTime(ctx.lastUsedAt)}
              </strong>
            </span>
            {isRepo && ctx.dependsOnGitHub && (
              <>
                <span>·</span>
                <span className="inline-flex items-center gap-1 text-ink-soft">
                  <Github size={13} className="shrink-0" /> Reuses GitHub connector
                </span>
              </>
            )}
          </div>
        </FoldSection>
      </div>
    </AtomicResourcePage>
  )
}

export { ContextsSection }
