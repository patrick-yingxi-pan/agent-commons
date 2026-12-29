/** ── Layer-1 Bridges section (`/bridges` & `/bridges/:bridgeId`) ─────────────
 *  Symmetric collection overview + canonical detail page for Layer-1 Bridges:
 *   • Overview (`/bridges`): `CompositeResourcePage` with two-layer visualized
 *     topology (`BridgeTopologyDiagram`), `+ Pair bridge` ceremony, one-time
 *     `br_live_…` bootstrap prompt reveal, and `MainCollectionTemplate` list.
 *   • Detail (`/bridges/:id`): `AtomicResourcePage` with focused fan-out diagram,
 *     hairline-divided offering rows (`LEDGER_LIST_CLASS`) with CAS-pinned
 *     `Provision` / `Provisioned` switches, inline rename, pairing-secret
 *     rotation, delete confirmation for `deletable` Bridges (built-in
 *     co-located Bridge stays non-deletable), and mediated effect journal. */
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Cable,
  Check,
  Cpu,
  FolderOpen,
  GitBranch,
  KeyRound,
  Network,
  Plus,
  RefreshCw,
  Terminal,
  Trash2,
  X,
} from 'lucide-react'
import {
  MAX_BRIDGE_HOST_CHARS,
  MAX_BRIDGE_LABEL_CHARS,
  type Bridge,
  type BridgeOffering,
  type BridgeOfferingFamily,
  type BridgeProjectedKind,
} from '../../contract/index.ts'
import {
  API_BASE,
  keys,
  resolveResourceUnavailable,
  retryResourceQueries,
  useBridgeEffects,
  useBridges,
} from '../api'
import {
  acknowledgeBridgeSecretReveal,
  discardBridgeMutation,
  enqueueDeleteBridge,
  enqueuePairBridge,
  enqueueRotateBridgeSecret,
  enqueueUpdateBridge,
  isBridgeMutationHeld,
  retryBridgeMutation,
  useBridgeMutationStatus,
  useBridgeSecretReveal,
  type BridgeSecretReveal,
} from '../controller/bridgeMutations.ts'
import { useRelations } from '../controller/useRelations'
import { DANGER_BUTTON_CLASS, FORM_ACTION_GROUP_CLASS, SECONDARY_BUTTON_CLASS, SOFT_BUTTON_CLASS } from '../lib/button'
import {
  bridgeCapabilitySummary,
  bridgeEffectStatusVisual,
  bridgeMonotonicityBadge,
  bridgeOfferingDescriptorChips,
  bridgeOfferingToolNames,
  bridgeRecencyLabel,
} from '../lib/bridgePresentation.ts'
import {
  collectionProjectionItems,
  structuralCollectionProjection,
} from '../lib/collectionProjection.ts'
import { bridgeCollectionSections } from '../lib/collectionSections.ts'
import {
  BOUNDED_DIALOG_BODY_CLASS,
  BOUNDED_DIALOG_LAYER_CLASS,
  BOUNDED_DIALOG_PANEL_CLASS,
  DIALOG_SURFACE_CLASS,
} from '../lib/dialog.ts'
import { FORM_INPUT_CLASS } from '../lib/formInput.ts'
import { identityTitleProps } from '../lib/identityTitle.ts'
import { INLINE_ACTION_CLASS } from '../lib/inlineAction.ts'
import { LEDGER_LIST_CLASS, QUIET_CARD_CLASS } from '../lib/ledger.ts'
import type { NavLocation } from '../lib/nav.ts'
import { PAGE_HEADER_CLASS, PAGE_TITLE_CLASS } from '../lib/pageHeader.ts'
import { relativeTime } from '../lib/relativeTime.ts'
import { SCRIM_CLASS } from '../lib/scrim.ts'
import { listBridges } from '../lib/sectionLists.ts'
import { STANDING_DOOR_CLASS } from '../lib/textDoor.ts'
import { useBoundedDialog } from '../lib/useBoundedDialog.ts'
import { useFocusTrap } from '../lib/useFocusTrap.ts'
import { useSectionFilter } from '../lib/useSectionFilter.ts'
import { BackButton } from './BackButton.tsx'
import { BridgeTopologyDiagram } from './BridgeTopologyDiagram.tsx'
import { CopyButton } from './CopyButton.tsx'
import { PageActionButton } from './PageActionButton.tsx'
import {
  AtomicResourcePage,
  CompositePageControls,
  CompositeResourcePage,
  MainCollectionTemplate,
  ResourcePageHeader as PageHeader,
  ResourcePageSection as FoldSection,
  ResourcePageSynopsisRow as SynopsisRow,
  ResourceUnavailablePage as UnavailableResourcePage,
} from './ResourcePage.tsx'
import { SectionFilterMenu } from './SectionFilterMenu.tsx'
import { Spinner } from './Spinner.tsx'

const KIND_LABEL: Record<Bridge['kind'], string> = {
  'co-located': 'Co-located host',
  paired: 'Paired daemon',
  service: 'Service bridge',
}

const FAMILY_ICON: Record<BridgeOfferingFamily, typeof Cpu> = {
  model: Cpu,
  mcp: Cable,
  connector: Network,
  repo: GitBranch,
  filesystem: FolderOpen,
  compute: Terminal,
}

const FAMILY_SURFACE: Record<BridgeOfferingFamily, string> = {
  model: 'Models',
  mcp: 'Contexts · MCP',
  connector: 'Contexts · Connector',
  repo: 'Contexts · Repo',
  filesystem: 'Add-context file picker',
  compute: 'Guarded host compute',
}

export function BridgesSection({
  collectionSectionId = null,
  bridgeId,
  onBack,
  backTo,
}: {
  collectionSectionId?: string | null
  bridgeId: string | null
  onBack: () => void
  backTo: NavLocation | null
}) {
  const rel = useRelations()
  const bridgesQ = useBridges()
  const bridges = bridgesQ.data ?? []
  useBridgeMutationStatus()
  const reveal = useBridgeSecretReveal()
  const [pairingOpen, setPairingOpen] = useState(false)
  const [filter] = useSectionFilter('bridges')

  const shown = listBridges(bridges, filter)
  const [bridgesGroup] = bridgeCollectionSections(shown)
  const bridgesSelected = collectionSectionId === bridgesGroup.id
  const openBridge = bridgeId ? bridges.find((b) => b.id === bridgeId) ?? null : null

  const openLayer2 = (target: {
    projectedKind: BridgeProjectedKind
    projectedId: string
    bridgeId: string
  }) => {
    if (target.projectedKind === 'provider') {
      rel.navigate('models', target.projectedId)
    } else if (target.projectedKind === 'context') {
      rel.navigate('contexts', target.projectedId)
    } else {
      rel.navigate('bridges', target.bridgeId)
    }
  }

  if (bridgeId) {
    if (openBridge) {
      return (
        <BridgeDetailPage
          bridge={openBridge}
          reveal={reveal?.bridge.id === openBridge.id ? reveal : null}
          onBack={onBack}
          backTo={backTo}
          onOpenLayer2={openLayer2}
        />
      )
    }
    return (
      <UnavailableResourcePage
        title="Bridge"
        state={resolveResourceUnavailable([bridgesQ])}
        message="This Bridge isn’t visible from this account (or was removed)."
        backTo={backTo ?? { kind: 'section', section: 'bridges', projectId: null, scheduleId: null }}
        onBack={onBack}
        onRetry={() => retryResourceQueries([keys.bridges])}
      />
    )
  }

  const projection = structuralCollectionProjection({
    section: 'bridges',
    fallbackLabel: 'Bridges',
    empty: 'No bridges in this view.',
    itemNoun: 'bridge',
    groups: [
      {
        key: bridgesGroup.id,
        label: bridgesGroup.label,
        keepEmpty: true,
        empty: 'No bridges in this view.',
        items: collectionProjectionItems(
          shown,
          (b) => b.id,
          (b) => b.label,
        ),
      },
    ],
  })

  const onlineCount = shown.filter((b) => b.status === 'online').length
  const provisionedCount = shown.reduce(
    (sum, b) => sum + b.provisions.filter((p) => p.provisioned).length,
    0,
  )

  return (
    <CompositeResourcePage section="bridges" sectionPage={bridgesSelected}>
      <PageHeader
        title="Bridges"
        subtitle={
          bridgesSelected
            ? bridgesGroup.label
            : 'Foundational Layer-1 edge links that connect machines and private networks once, then provision typed resources into Models, Contexts, and File pickers.'
        }
      >
        <PageActionButton
          icon={<Plus size={15} />}
          onClick={() => setPairingOpen(true)}
          mirrorsRailFor="bridges"
          onRailInvoke={() => setPairingOpen(true)}
        >
          Pair bridge
        </PageActionButton>
      </PageHeader>

      {reveal && (
        <div className="mb-4">
          <BridgeSecretRevealCard
            reveal={reveal}
            onOpenBridge={() => rel.navigate('bridges', reveal.bridge.id)}
            onAcknowledge={() => acknowledgeBridgeSecretReveal(reveal.bridge.id)}
          />
        </div>
      )}

      <CompositePageControls
        section="bridges"
        filter={<SectionFilterMenu section="bridges" placement="page" />}
      />

      {bridgesQ.status === 'error' && bridges.length === 0 ? (
        <div role="alert" className={`${QUIET_CARD_CLASS} mb-4 border-line bg-panel p-3.5 text-[12px] text-ink-soft`}>
          <span>Couldn’t load Bridges right now.</span>{' '}
          <button
            type="button"
            onClick={() => retryResourceQueries([keys.bridges])}
            className={`min-h-6 min-w-6 px-1 text-ink ${STANDING_DOOR_CLASS}`}
          >
            Retry
          </button>
        </div>
      ) : bridgesQ.status === 'loading' && bridges.length === 0 ? (
        <div role="status" className="mb-4 flex items-center gap-2 py-2 text-[12px] text-ink-faint">
          <Spinner size={14} /> Loading Bridges…
        </div>
      ) : null}

      {!bridgesSelected && (
        <section aria-label="Two-layer topology" className="mb-6 space-y-2.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-[13px] font-semibold text-ink">Two-layer topology</h2>
            <span className="text-[12px] text-ink-faint">
              {onlineCount} online · {provisionedCount} provisioned into Layer 2
            </span>
          </div>
          <BridgeTopologyDiagram
            bridges={shown}
            onOpenBridge={(id) => rel.navigate('bridges', id)}
            onOpenLayer2={openLayer2}
          />
        </section>
      )}

      <MainCollectionTemplate
        projection={projection}
        renderItem={(item) => (
          <BridgeSynopsisRow
            bridge={item.value}
            onOpen={() => rel.navigate('bridges', item.value.id)}
          />
        )}
      />

      {pairingOpen && (
        <PairBridgeDialog
          onClose={() => setPairingOpen(false)}
          onPaired={() => setPairingOpen(false)}
        />
      )}
    </CompositeResourcePage>
  )
}

function BridgeSynopsisRow({ bridge, onOpen }: { bridge: Bridge; onOpen: () => void }) {
  const provisionedCount = bridge.provisions.filter((p) => p.provisioned).length
  const totalOfferings = bridge.offerings.length
  const recency = bridgeRecencyLabel(bridge, relativeTime)
  const descriptor = `${bridge.host} · ${KIND_LABEL[bridge.kind]} · ${recency}`
  const statusLabel = bridge.status === 'online' ? 'Online' : 'Offline'
  const activePart = bridge.activeCommands > 0 ? `${bridge.activeCommands} active · ` : ''
  const meta = `${statusLabel} · ${activePart}${provisionedCount}/${totalOfferings} provisioned`
  return (
    <SynopsisRow
      prefix={
        <span
          aria-hidden="true"
          className={`inline-block h-2 w-2 shrink-0 rounded-full ${
            bridge.status === 'online' ? 'bg-ok' : 'bg-line-strong'
          }`}
        />
      }
      title={bridge.label}
      description={descriptor}
      meta={meta}
      onOpen={onOpen}
    />
  )
}

function BridgeSecretRevealCard({
  reveal,
  onOpenBridge,
  onAcknowledge,
}: {
  reveal: BridgeSecretReveal
  onOpenBridge?: () => void
  onAcknowledge: () => void
}) {
  return (
    <div
      data-bridge-secret-reveal={reveal.kind}
      role="region"
      aria-label="One-time Bridge pairing command"
      className={`${QUIET_CARD_CLASS} border-accent bg-panel p-3.5 space-y-2.5`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="text-[13px] font-semibold text-ink">
            {reveal.kind === 'paired'
              ? `Pair "${reveal.bridge.label}" — save this command now`
              : `New pairing secret for "${reveal.bridge.label}"`}
          </div>
          <p className="mt-0.5 text-[12px] leading-snug text-ink-soft">
            Run this command on the target machine (Node 18+). The pairing secret is embedded once below and stored only as a SHA-256 hash.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <CopyButton text={reveal.bootstrapPrompt} label="Copy command" />
          <button
            type="button"
            onClick={onAcknowledge}
            className={`px-2 py-1 text-[12px] ${INLINE_ACTION_CLASS}`}
          >
            I’ve saved it
          </button>
        </div>
      </div>

      <pre
        tabIndex={0}
        className="overflow-x-auto rounded-md border border-line bg-surface p-2.5 font-mono text-[11px] leading-relaxed text-ink"
      >
        {reveal.bootstrapPrompt}
      </pre>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-faint">
        <span>
          Full protocol & VPC guide:{' '}
          <a
            href={`${API_BASE}/bridge-connector/setup`}
            target="_blank"
            rel="noreferrer"
            className="text-accent underline underline-offset-2"
          >
            /api/v1/bridge-connector/setup
          </a>
        </span>
        {onOpenBridge && (
          <button
            type="button"
            onClick={onOpenBridge}
            className={`inline-flex min-h-6 min-w-6 items-center px-1 text-[11px] text-ink-soft hover:text-ink ${STANDING_DOOR_CLASS}`}
          >
            Open {reveal.bridge.label}
          </button>
        )}
      </div>
    </div>
  )
}

function PairBridgeDialog({
  onClose,
  onPaired,
}: {
  onClose: () => void
  onPaired: () => void
}) {
  const mutationStatus = useBridgeMutationStatus()
  const [label, setLabel] = useState('')
  const [host, setHost] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [heldCreateActive, setHeldCreateActive] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    if (heldCreateActive && mutationStatus.error) {
      setSubmitting(false)
      setError(mutationStatus.error)
    }
  }, [heldCreateActive, mutationStatus.error])

  const safeClose = () => {
    if (submitting) return
    if (heldCreateActive) {
      discardBridgeMutation()
      setHeldCreateActive(false)
    }
    onClose()
  }

  const dialogRef = useRef<HTMLDivElement | null>(null)
  useFocusTrap(dialogRef, safeClose)
  useBoundedDialog(dialogRef)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (submitting) return
    if (heldCreateActive && mutationStatus.error) {
      setSubmitting(true)
      setError(null)
      retryBridgeMutation()
      return
    }
    const trimmed = label.trim()
    if (!trimmed) {
      setError('Enter a clear name for this Bridge (for example, "MacBook Pro" or "Analytics VPC").')
      return
    }
    setSubmitting(true)
    setHeldCreateActive(true)
    setError(null)
    const outcome = await enqueuePairBridge({
      label: trimmed,
      ...(host.trim() ? { host: host.trim() } : {}),
    })
    if (!mountedRef.current) return
    setSubmitting(false)
    setHeldCreateActive(false)
    if (outcome === 'applied') {
      onPaired()
    } else {
      setError('Could not pair Bridge right now. Check the status notice or try again.')
    }
  }

  return createPortal(
    <div className={BOUNDED_DIALOG_LAYER_CLASS}>
      <div className={SCRIM_CLASS} onClick={safeClose} aria-hidden="true" />
      <div
        ref={dialogRef}
        data-bounded-dialog="pair-bridge"
        role="dialog"
        aria-modal="true"
        aria-label="Pair a new Bridge"
        className={`${BOUNDED_DIALOG_PANEL_CLASS} max-w-md ${DIALOG_SURFACE_CLASS}`}
      >
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 className="text-[15px] font-semibold text-ink">Pair a new Bridge</h2>
          <button
            type="button"
            onClick={safeClose}
            disabled={submitting}
            aria-label="Close dialog"
            className="flex h-7 w-7 items-center justify-center rounded-md text-ink-faint transition hover:bg-panel-2 hover:text-ink disabled:opacity-50"
          >
            <X size={15} />
          </button>
        </div>

        <form onSubmit={submit} className={`${BOUNDED_DIALOG_BODY_CLASS} space-y-3.5 p-4`}>
          <p className="text-[12px] leading-relaxed text-ink-soft">
            Pairing mints a one-time <span className="font-mono">br_live_…</span> credential for an outbound daemon. No inbound ports are opened, and advertised offerings start unprovisioned until you enable them.
          </p>

          <label className="block space-y-1">
            <span className="text-[12px] font-medium text-ink">Bridge name</span>
            <input
              type="text"
              value={label}
              maxLength={MAX_BRIDGE_LABEL_CHARS}
              disabled={submitting || heldCreateActive}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. Studio Workstation or Prod Read-Replica VPC"
              autoFocus
              className={`${FORM_INPUT_CLASS} w-full`}
            />
          </label>

          <label className="block space-y-1">
            <span className="text-[12px] font-medium text-ink">
              Host hint <span className="font-normal text-ink-faint">(optional — updated when daemon connects)</span>
            </span>
            <input
              type="text"
              value={host}
              maxLength={MAX_BRIDGE_HOST_CHARS}
              disabled={submitting || heldCreateActive}
              onChange={(e) => setHost(e.target.value)}
              placeholder="e.g. macbook.local or vpc-us-east.internal"
              className={`${FORM_INPUT_CLASS} w-full`}
            />
          </label>

          {error && (
            <p role="alert" className="text-[12px] text-danger">
              {error}
            </p>
          )}

          <div className={`${FORM_ACTION_GROUP_CLASS} justify-end pt-1`}>
            <button
              type="button"
              onClick={safeClose}
              disabled={submitting}
              className={`${SECONDARY_BUTTON_CLASS} px-3 py-1.5 text-[13px]`}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className={`${SOFT_BUTTON_CLASS} px-3.5 py-1.5 text-[13px] disabled:cursor-not-allowed disabled:opacity-50`}
            >
              {submitting ? 'Generating pairing key…' : heldCreateActive ? 'Retry pairing' : 'Create & reveal command'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  )
}

function BridgeDetailPage({
  bridge,
  reveal,
  onBack,
  backTo,
  onOpenLayer2,
}: {
  bridge: Bridge
  reveal: BridgeSecretReveal | null
  onBack: () => void
  backTo: NavLocation | null
  onOpenLayer2: (target: {
    projectedKind: BridgeProjectedKind
    projectedId: string
    bridgeId: string
  }) => void
}) {
  const held = isBridgeMutationHeld(bridge.id)
  const effectsQ = useBridgeEffects(bridge.id)
  const effects = effectsQ.data ?? []

  const [labelDraft, setLabelDraft] = useState(bridge.label)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const bridgeIdRef = useRef(bridge.id)
  bridgeIdRef.current = bridge.id

  useEffect(() => {
    setConfirmingDelete(false)
    setLabelDraft(bridge.label)
  }, [bridge.id])

  useEffect(() => {
    if (!held) {
      setLabelDraft(bridge.label)
    }
  }, [bridge.label, held])

  const provMap = new Map(bridge.provisions.map((p) => [p.offeringId, p]))
  const provisionedCount = bridge.provisions.filter((p) => p.provisioned).length
  const canMutate = bridge.own !== false

  const toggleOffering = (offering: BridgeOffering, nextProvisioned: boolean) => {
    if (!canMutate || held) return
    void enqueueUpdateBridge(bridge.id, {
      provisions: [{ offeringId: offering.offeringId, provisioned: nextProvisioned }],
      expectedRevision: bridge.configurationRevision,
    })
  }

  const saveLabel = (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = labelDraft.trim()
    if (!canMutate || held || !trimmed || trimmed === bridge.label) return
    void enqueueUpdateBridge(bridge.id, {
      label: trimmed,
      expectedRevision: bridge.configurationRevision,
    })
  }

  const rotateSecret = () => {
    if (!canMutate || held || bridge.kind === 'co-located') return
    void enqueueRotateBridgeSecret(bridge.id, bridge.secretRevision)
  }

  const confirmDelete = () => {
    if (!canMutate || held || !bridge.deletable) return
    const targetId = bridge.id
    void enqueueDeleteBridge(targetId, bridge.configurationRevision).then((outcome) => {
      if (outcome === 'applied' && bridgeIdRef.current === targetId) {
        onBack()
      }
    })
  }

  return (
    <AtomicResourcePage aria-busy={held}>
      <header className={PAGE_HEADER_CLASS}>
        <div className="flex min-w-0 items-start gap-1">
          <BackButton
            to={backTo ?? { kind: 'section', section: 'bridges', projectId: null, scheduleId: null }}
            onBack={onBack}
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 {...identityTitleProps(bridge.label)} className={`${PAGE_TITLE_CLASS} truncate`}>
                {bridge.label}
              </h1>
              <span className="inline-flex items-center gap-1.5 rounded bg-panel-2 px-2 py-0.5 text-[11px] font-medium text-ink-soft">
                <span
                  aria-hidden="true"
                  className={`inline-block h-2 w-2 rounded-full ${
                    bridge.status === 'online' ? 'bg-ok' : 'bg-ink-faint'
                  }`}
                />
                {bridge.status === 'online' ? 'Online' : 'Offline'}
              </span>
              <span className="rounded bg-panel-2 px-2 py-0.5 text-[10px] font-medium text-ink-faint">
                {KIND_LABEL[bridge.kind]}
              </span>
              {bridge.activeCommands > 0 && (
                <span className="rounded border border-co/40 bg-co-tint px-2 py-0.5 font-mono text-[10px] font-medium text-co-strong">
                  {bridge.activeCommands} in flight
                </span>
              )}
              {held && <Spinner size={13} />}
            </div>
            <p className="mt-1 [overflow-wrap:anywhere] text-[13px] text-ink-soft">
              {bridge.host} · {bridgeRecencyLabel(bridge, relativeTime)} · {provisionedCount} of{' '}
              {bridge.offerings.length} offering{bridge.offerings.length === 1 ? '' : 's'} provisioned into Layer 2
            </p>
          </div>
        </div>
      </header>

      {reveal && (
        <div className="mb-4">
          <BridgeSecretRevealCard
            reveal={reveal}
            onAcknowledge={() => acknowledgeBridgeSecretReveal(bridge.id)}
          />
        </div>
      )}

      <FoldSection
        title="Bridge fan-out"
        summary={`${provisionedCount} active Layer-2 projection${provisionedCount === 1 ? '' : 's'}`}
      >
        <BridgeTopologyDiagram
          bridges={[bridge]}
          focusedBridgeId={bridge.id}
          embedded
          onOpenLayer2={onOpenLayer2}
        />
      </FoldSection>

      <FoldSection
        title="Advertised offerings & Layer-2 provisioning"
        summary={
          bridge.offerings.length === 0
            ? 'Waiting for daemon advertisement'
            : `${provisionedCount} of ${bridge.offerings.length} provisioned`
        }
      >
        {bridge.offerings.length === 0 ? (
          <p className="text-[13px] leading-relaxed text-ink-soft">
            This paired Bridge has not advertised any offerings yet. Start <span className="font-mono">bridge-connector.mjs</span> on the host machine to advertise its confined folders, repositories, MCP servers, or models.
          </p>
        ) : (
          <div className={LEDGER_LIST_CLASS}>
            {bridge.offerings.map((off) => {
              const prov = provMap.get(off.offeringId)
              const isProvisioned = Boolean(prov?.provisioned)
              const Icon = FAMILY_ICON[off.family]
              const descriptorChips = bridgeOfferingDescriptorChips(off)
              const monotonicity = bridgeMonotonicityBadge(off.monotonic)
              const mcpTools = bridgeOfferingToolNames(off, 5)
              const hasLayer2Page =
                isProvisioned &&
                prov &&
                (prov.projectedKind === 'provider' || prov.projectedKind === 'context')
              return (
                <div
                  key={off.offeringId}
                  data-bridge-offering={off.offeringId}
                  className="flex flex-wrap items-start justify-between gap-3 py-3"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-2.5">
                    <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-panel-2 text-ink-soft">
                      <Icon size={14} />
                    </span>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[13px] font-semibold text-ink">{off.label}</span>
                        <span className="rounded bg-panel-2 px-1.5 py-0.5 text-[10px] font-medium text-ink-soft">
                          {FAMILY_SURFACE[off.family]}
                        </span>
                        <span className="rounded bg-panel-2 px-1.5 py-0.5 text-[10px] text-ink-faint">
                          {off.deliveryMode}
                        </span>
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                            monotonicity.guarded
                              ? 'border-warn/40 bg-warn-tint text-warn-text'
                              : 'border-ok/35 bg-ok-tint text-ok-text'
                          }`}
                        >
                          {monotonicity.label}
                        </span>
                      </div>
                      <p className="[overflow-wrap:anywhere] text-[12px] leading-snug text-ink-soft">{off.detail}</p>
                      {descriptorChips.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1">
                          {descriptorChips.map((chip) => (
                            <span
                              key={chip}
                              className="rounded border border-line bg-panel/60 px-1.5 py-0.5 font-mono text-[10px] text-ink-soft"
                            >
                              {chip}
                            </span>
                          ))}
                        </div>
                      )}
                      {mcpTools.shown.length > 0 && (
                        <p className="[overflow-wrap:anywhere] font-mono text-[11px] text-ink-faint">
                          Tools: {mcpTools.shown.join(', ')}
                          {mcpTools.hiddenCount > 0 ? ` +${mcpTools.hiddenCount} more` : ''}
                        </p>
                      )}
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-ink-faint">
                        <span className="[overflow-wrap:anywhere]">Scopes: {off.scopes.join(', ')}</span>
                        {hasLayer2Page && prov && (
                          <button
                            type="button"
                            onClick={() =>
                              onOpenLayer2({
                                projectedKind: prov.projectedKind,
                                projectedId: prov.projectedId,
                                bridgeId: bridge.id,
                              })
                            }
                            className={`inline-flex min-h-6 min-w-6 items-center px-0.5 text-ink-soft hover:text-ink ${STANDING_DOOR_CLASS}`}
                          >
                            Open in {prov.projectedKind === 'provider' ? 'Models' : 'Contexts'}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {canMutate && (
                    isProvisioned ? (
                      <button
                        type="button"
                        data-provision-toggle={off.offeringId}
                        aria-pressed={true}
                        disabled={held}
                        onClick={() => toggleOffering(off, false)}
                        className={`${SOFT_BUTTON_CLASS} inline-flex shrink-0 items-center gap-1.5 px-2.5 py-1 text-[12px] disabled:cursor-not-allowed disabled:opacity-50`}
                      >
                        <Check size={13} />
                        Provisioned
                      </button>
                    ) : (
                      <button
                        type="button"
                        data-provision-toggle={off.offeringId}
                        aria-pressed={false}
                        disabled={held}
                        onClick={() => toggleOffering(off, true)}
                        className={`${SECONDARY_BUTTON_CLASS} inline-flex shrink-0 items-center gap-1.5 px-2.5 py-1 text-[12px] disabled:cursor-not-allowed disabled:opacity-50`}
                      >
                        Provision
                      </button>
                    )
                  )}
                </div>
              )
            })}
          </div>
        )}
      </FoldSection>

      <FoldSection
        title="Connection & custody"
        summary={
          bridge.kind === 'co-located'
            ? 'Built-in co-located runtime · non-deletable'
            : `Outbound rendezvous · rev ${bridge.configurationRevision}`
        }
      >
        <div className="space-y-4">
          {bridge.capabilities.length > 0 && (
            <div data-bridge-capabilities className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-faint">
                Mediated host capability boundary
              </div>
              <div className="flex flex-wrap gap-1.5">
                {bridge.capabilities.map((cap) => {
                  const summary = bridgeCapabilitySummary(cap)
                  return (
                    <span
                      key={cap.type}
                      className="inline-flex flex-wrap items-center gap-1 rounded-md border border-line bg-panel/50 px-2 py-1 text-[11px]"
                    >
                      <span className="font-mono font-semibold text-ink">{summary.type}</span>
                      <span className="text-ink-faint">· {summary.postureLabel}</span>
                      <span className="[overflow-wrap:anywhere] font-mono text-ink-soft">
                        ({summary.scopesLabel})
                      </span>
                    </span>
                  )
                })}
              </div>
            </div>
          )}

          {canMutate && (
            <form onSubmit={saveLabel} className="flex flex-wrap items-end gap-2">
              <label className="min-w-[220px] flex-1 space-y-1">
                <span className="block text-[12px] font-medium text-ink">Display label</span>
                <input
                  type="text"
                  value={labelDraft}
                  maxLength={MAX_BRIDGE_LABEL_CHARS}
                  onChange={(e) => setLabelDraft(e.target.value)}
                  disabled={held}
                  className={`${FORM_INPUT_CLASS} w-full`}
                />
              </label>
              <button
                type="submit"
                disabled={held || !labelDraft.trim() || labelDraft.trim() === bridge.label}
                className={`${SECONDARY_BUTTON_CLASS} px-3 py-1.5 text-[13px]`}
              >
                Save label
              </button>
            </form>
          )}

          {bridge.kind !== 'co-located' && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 text-[12px] font-medium text-ink">
                  <KeyRound size={13} className="text-ink-faint" />
                  <span>Pairing credential:</span>
                  <span className="font-mono text-ink-soft">
                    {bridge.secretHint ?? 'br_live_••••'}
                  </span>
                </div>
                <p className="text-[11px] text-ink-faint">
                  Rotating immediately disconnects any daemon running with the previous secret.
                </p>
              </div>
              {canMutate && (
                <button
                  type="button"
                  disabled={held}
                  onClick={rotateSecret}
                  className={`${SECONDARY_BUTTON_CLASS} inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[12px]`}
                >
                  <RefreshCw size={13} />
                  Rotate pairing secret
                </button>
              )}
            </div>
          )}

          <div className="border-t border-line pt-3">
            {!bridge.deletable ? (
              <p data-bridge-non-deletable className="text-[12px] leading-relaxed text-ink-faint">
                This built-in co-located Bridge represents the local host runtime and cannot be deleted. To remove any local resource from daily workspace surfaces, unprovision its offering above.
              </p>
            ) : canMutate ? (
              confirmingDelete ? (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[12px] text-ink">
                    Remove <span className="font-semibold">{bridge.label}</span> and unproject all {provisionedCount} provisioned Layer-2 resource{provisionedCount === 1 ? '' : 's'}?
                  </p>
                  <div className={FORM_ACTION_GROUP_CLASS}>
                    <button
                      type="button"
                      onClick={() => setConfirmingDelete(false)}
                      disabled={held}
                      className={`px-2.5 py-1 text-[12px] ${INLINE_ACTION_CLASS}`}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      data-confirm-delete-bridge
                      onClick={confirmDelete}
                      disabled={held}
                      className={`${DANGER_BUTTON_CLASS} inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px]`}
                    >
                      <Trash2 size={13} />
                      Confirm remove
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  data-request-delete-bridge
                  onClick={() => setConfirmingDelete(true)}
                  disabled={held}
                  className={`${SECONDARY_BUTTON_CLASS} inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[12px]`}
                >
                  <Trash2 size={13} />
                  Remove bridge
                </button>
              )
            ) : null}
          </div>
        </div>
      </FoldSection>

      <FoldSection
        title="Recent mediated activity"
        summary={`${effects.length} recorded effect${effects.length === 1 ? '' : 's'}`}
      >
        {effectsQ.status === 'error' ? (
          <p role="alert" className="text-[12px] text-danger">
            Couldn’t load the effect journal for this Bridge.
          </p>
        ) : effects.length === 0 ? (
          <p className="text-[12px] text-ink-faint">
            No mediated capability invocations recorded on this Bridge yet.
          </p>
        ) : (
          <div className={LEDGER_LIST_CLASS}>
            {effects
              .slice(-15)
              .reverse()
              .map((eff) => {
                const st = bridgeEffectStatusVisual(eff.status)
                return (
                  <div key={eff.commandId} className="flex flex-wrap items-baseline justify-between gap-2 py-2 text-[12px]">
                    <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-1.5">
                      <span className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium ${st.chipClass}`}>
                        <span>{st.glyph}</span>
                        <span>{st.label}</span>
                      </span>
                      <span className="rounded bg-panel-2 px-1.5 py-0.5 font-mono text-[10px] text-ink-soft">
                        {eff.capability}
                      </span>
                      <span className="min-w-0 [overflow-wrap:anywhere] font-mono text-ink">{eff.target}</span>
                    </div>
                    <span className="shrink-0 font-mono text-[10px] tabular-nums text-ink-faint">
                      {relativeTime(eff.at)} · #{eff.bridgeSeq}
                    </span>
                  </div>
                )
              })}
          </div>
        )}
      </FoldSection>
    </AtomicResourcePage>
  )
}
