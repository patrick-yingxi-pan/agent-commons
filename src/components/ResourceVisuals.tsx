import { useState, type ReactNode } from 'react'
import { ArrowRight, Check, Lock, Play, Radio, Terminal } from 'lucide-react'
import type {
  Agent,
  AgentRequestView,
  AttentionLedger,
  AuditChannel,
  AuditEntry,
  AuditOutcome,
  Authority,
  Budget,
  Commission,
  Contribution,
  Delegation,
  ModelProvider,
  ProjectSubGoal,
  ScheduledRun,
  ScheduledTask,
} from '../../contract/index.ts'
import type { McpConnectionView } from '../../contract/mcpConnections.ts'
import type { ProviderRateLimit } from '../../contract/providerUsage.ts'
import { AUDIT_CHANNELS, AUDIT_CHANNEL_LABEL } from '../../contract/audit.ts'
import { authorityAdmits, intersectAuthority, unrestricted } from '../../contract/authority.ts'
import {
  formatTaskAsset,
  SITE_CUSTODIAN_ID,
  type FrozenTaskPartner,
  type PartnerSubmission,
  type PartnerTaskView,
  type PublicationBlockerField,
} from '../../contract/taskPartnerWork.ts'
import {
  partnerCollisionLabel,
  type PartnerCollisionSignal,
  type PartnerOnboardingStep,
} from '../../contract/taskPartners.ts'
import { SOFT_BUTTON_CLASS } from '../lib/button.ts'
import { STANDING_DOOR_CLASS } from '../lib/textDoor.ts'

/* ── S2 · Sub-Goal Lease Horizon & Coordination Pool Strip ───────────────── */

export function SubGoalLeaseHorizonBar({
  at,
  expiresAt,
  status,
  now = Date.now(),
}: {
  at?: number
  expiresAt?: number
  status: string
  now?: number
}) {
  if (at == null || expiresAt == null || expiresAt <= at) return null
  const total = expiresAt - at
  const remaining = Math.max(0, expiresAt - now)
  const pct = Math.max(4, Math.min(100, Math.round((remaining / total) * 100)))
  const expiringSoon = remaining > 0 && remaining / total < 0.2
  const barTone =
    remaining === 0 ? 'bg-line-strong' : expiringSoon ? 'bg-warn' : status === 'committed' ? 'bg-accent' : 'bg-ok'

  return (
    <div
      role="img"
      aria-label={`Sub-goal lease ${remaining === 0 ? 'lapsed' : `${pct}% remaining`}`}
      className="mt-1.5 flex max-w-xs items-center gap-2"
    >
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-panel-2">
        <div style={{ width: `${pct}%` }} className={`h-full rounded-full ${barTone}`} />
      </div>
      <span className={`font-mono text-[10px] tabular-nums ${expiringSoon ? 'font-medium text-warn-text' : 'text-ink-faint'}`}>
        {remaining === 0 ? 'lapsed' : `${pct}%`}
      </span>
    </div>
  )
}

export function CoordinationGovernanceStrip({
  commissions,
  subGoals,
  delegations,
  agentLabels,
}: {
  commissions: readonly Commission[]
  subGoals: readonly ProjectSubGoal[]
  delegations: readonly Delegation[]
  agentLabels: ReadonlyMap<string, string>
}) {
  const standingAgents = commissions.filter((c) => c.standing === true)
  const activeHolders = new Set(subGoals.map((s) => s.holder))
  const decideCount = delegations.filter((d) => d.mode === 'decide').length
  const draftCount = delegations.filter((d) => d.mode === 'draft').length
  const gateLabel =
    decideCount > 0
      ? `Delegated decide (${decideCount})`
      : draftCount > 0
        ? `Agent draft → Human approve (${draftCount})`
        : 'Human approval'

  return (
    <div className="mt-3 flex min-h-6 flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-2.5 text-[11px] text-ink-soft">
      <div className="flex min-w-0 flex-1 items-center gap-1.5">
        <span className="shrink-0 font-medium text-ink-faint">Pool:</span>
        <span className="shrink-0">{commissions.length} commissioned</span>
        {standingAgents.length > 0 && (
          <span
            className="min-w-0 truncate rounded-md border border-line bg-panel px-2 text-ink-soft"
            title="Development simulates standing dispatch in role-rank order; release profiles keep posted work open (MOCK-9)."
          >
            {standingAgents.map((c) => {
              const name = agentLabels.get(c.agentId) ?? c.agentLabel ?? c.agentId
              const busy = activeHolders.has(c.id)
              return `${name} (${busy ? 'active' : 'standing · dev-sim'})`
            }).join(', ')}
          </span>
        )}
      </div>
      <span className="shrink-0 text-ink-faint">
        Judgment gate: <strong className="font-medium text-ink">{gateLabel}</strong>
      </span>
    </div>
  )
}

/* ── S5 · Routine Shape-Coded Run Glyphs & Fused Step-Trace Band ──────────── */

export function runOutcomeVisual(status: ScheduledRun['status']): {
  glyph: string
  label: string
  chipClass: string
} {
  if (status === 'ok') {
    return { glyph: '✓', label: 'Succeeded', chipClass: 'border-ok/40 bg-ok-tint text-ok-text' }
  }
  if (status === 'failed') {
    return { glyph: '✗', label: 'Failed', chipClass: 'border-danger/40 bg-danger-tint text-danger-text' }
  }
  if (status === 'cancelled') {
    return { glyph: '■', label: 'Stopped', chipClass: 'border-warn/40 bg-warn-tint text-warn-text' }
  }
  if (status === 'running') {
    return { glyph: '●', label: 'Running', chipClass: 'border-co/40 bg-co-tint text-co-strong' }
  }
  return { glyph: '–', label: 'Skipped', chipClass: 'border-line bg-panel text-ink-faint' }
}

export function RoutineRowRunGlyphs({ runs }: { runs: readonly ScheduledRun[] }) {
  const recent = runs.slice(0, 5)
  if (recent.length === 0) return null
  return (
    <span
      data-routine-run-glyphs
      role="img"
      aria-label={`Recent ${recent.length} run outcomes`}
      className="hidden items-center gap-1 @lg:inline-flex"
    >
      {recent.map((run) => {
        const v = runOutcomeVisual(run.status)
        return (
          <span
            key={run.id}
            title={`${v.label}: ${run.summary}`}
            className={`inline-flex h-5 w-5 items-center justify-center rounded border font-mono text-[10px] font-semibold ${v.chipClass}`}
          >
            {v.glyph}
          </span>
        )
      })}
    </span>
  )
}

export function RoutineFusedTraceBand({
  task,
  deliveryLabel,
  running,
  onOpenRun,
}: {
  task: ScheduledTask
  deliveryLabel: string
  running: boolean
  onOpenRun: (runId: string) => void
}) {
  const runs = task.runs.slice(0, 6)
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null)
  const activeRun = running
    ? null
    : (runs.find((r) => r.id === selectedRunId) ?? runs[0] ?? null)

  return (
    <div
      data-routine-trace-band
      className="mb-6 space-y-3 rounded-xl border border-line bg-surface p-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
          <span className="font-semibold text-ink">Execution trace</span>
          <span className="text-ink-faint">·</span>
          <span className="text-ink-soft">{task.trigger}</span>
          {task.next && (
            <>
              <span className="text-ink-faint">·</span>
              <span className="text-ink-faint">next {task.next}</span>
            </>
          )}
        </div>

        {runs.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Recorded runs">
            {runs.map((run, idx) => {
              const v = runOutcomeVisual(run.status)
              const selected = !running && activeRun?.id === run.id
              return (
                <button
                  key={run.id}
                  type="button"
                  onClick={() => setSelectedRunId(run.id)}
                  aria-pressed={selected}
                  title={`${v.label} (${run.duration || 'just now'}): ${run.summary}`}
                  className={`inline-flex h-6 items-center gap-1 rounded-md border px-2 font-mono text-[11px] transition ${v.chipClass} ${
                    selected ? 'ring-2 ring-co/40' : 'opacity-80 hover:opacity-100'
                  }`}
                >
                  <span>{v.glyph}</span>
                  <span>#{task.runs.length - idx}</span>
                </button>
              )
            })}
          </div>
        ) : (
          <span className="text-[11px] text-ink-faint">No runs recorded yet</span>
        )}
      </div>

      {/* Horizontal Fused Trigger -> Steps -> Delivery Nodes */}
      <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
        <span className="rounded-lg border border-line bg-panel/60 px-2.5 py-1 font-medium text-ink-soft">
          When: {task.trigger}
        </span>
        {task.steps.map((step, i) => {
          const haltedHere = activeRun?.status === 'failed' && activeRun.reachedStep === i
          const stoppedHere = activeRun?.status === 'cancelled' && activeRun.reachedStep === i
          const doneHere =
            !running &&
            activeRun != null &&
            (activeRun.status === 'ok' || i < activeRun.reachedStep)
          const unreached =
            !running &&
            activeRun != null &&
            activeRun.status !== 'ok' &&
            i > activeRun.reachedStep

          const cls = haltedHere
            ? 'border-2 border-danger bg-danger-tint font-semibold text-danger-text'
            : stoppedHere
              ? 'border-2 border-warn bg-warn-tint font-semibold text-warn-text'
              : doneHere
                ? 'border-ok/40 bg-ok-tint/60 text-ink'
                : unreached
                  ? 'border-dashed border-line bg-panel/30 text-ink-faint opacity-65'
                  : 'border-line bg-panel/50 text-ink'

          const prefix = haltedHere ? '✗ ' : stoppedHere ? '■ ' : doneHere ? '✓ ' : `${i + 1}. `
          return (
            <span key={step.id} className="inline-flex items-center gap-1.5">
              <ArrowRight size={12} className="shrink-0 text-ink-faint" aria-hidden="true" />
              <span className={`max-w-52 truncate rounded-lg border px-2.5 py-1 ${cls}`} title={step.action}>
                {prefix}
                {step.tool.label}: {step.action}
              </span>
            </span>
          )
        })}
        <span className="inline-flex max-w-full items-center gap-1.5">
          <ArrowRight size={12} className="shrink-0 text-ink-faint" aria-hidden="true" />
          <span
            className={`max-w-56 truncate rounded-lg border px-2.5 py-1 font-medium ${
              activeRun?.status === 'ok' && activeRun.reachedStep >= task.steps.length
                ? 'border-ok/40 bg-ok-tint text-ok-text'
                : 'border-line bg-panel/60 text-ink-soft'
            }`}
          >
            Deliver: {deliveryLabel}
          </span>
        </span>
      </div>

      {activeRun && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-2 text-[11px] text-ink-soft">
          <span className="min-w-0 truncate">
            {activeRun.status === 'failed' && task.steps[activeRun.reachedStep]
              ? `Halted at step ${activeRun.reachedStep + 1} (“${task.steps[activeRun.reachedStep]!.action}”) — ${activeRun.summary}`
              : activeRun.summary}
          </span>
          <button
            type="button"
            onClick={() => onOpenRun(activeRun.id)}
            className={`inline-flex min-h-6 shrink-0 items-center ${STANDING_DOOR_CLASS} hover:text-ink`}
          >
            Open run transcript
          </button>
        </div>
      )}
    </div>
  )
}

/* ── S3 · Capability Sieve Chips & Stephen Few Window-Ceiling Bullet Graph ── */

export function AuthoritySieveAndBulletCard({
  providerAuthority,
  agentAuthority,
  projectAdmittedConnectors,
  effectiveAuthority,
  providerPlan,
  agentBudget,
  commissionGrant,
}: {
  providerAuthority?: Authority
  agentAuthority?: Authority
  projectAdmittedConnectors?: readonly string[]
  effectiveAuthority?: Authority
  providerPlan?: Budget
  agentBudget?: Budget
  commissionGrant?: Budget
}) {
  const effective =
    effectiveAuthority ??
    (agentAuthority && projectAdmittedConnectors
      ? intersectAuthority(agentAuthority, { connectors: [...projectAdmittedConnectors] })
      : agentAuthority ?? providerAuthority)

  const renderDimensionSieve = (
    label: string,
    dim: 'tools' | 'connectors' | 'scopes',
    projectWall?: readonly string[],
  ) => {
    const agentList = agentAuthority?.[dim]
    const effList = effective?.[dim]
    const isUnrestricted = unrestricted(effList)
    const candidates = !unrestricted(agentList)
      ? agentList!
      : !unrestricted(providerAuthority?.[dim])
        ? providerAuthority![dim]!
        : projectWall
          ? [...projectWall]
          : []

    return (
      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
        <span className="w-24 shrink-0 font-medium text-ink-faint">{label}</span>
        {isUnrestricted && (!projectWall || projectWall.length === 0) ? (
          <span className="rounded-md border border-line bg-panel px-2 py-0.5 text-ink-soft">
            Unrestricted (all permitted)
          </span>
        ) : candidates.length === 0 ? (
          <span className="text-ink-faint">None granted</span>
        ) : (
          candidates.slice(0, 10).map((item) => {
            const survives = authorityAdmits(effective ?? {}, dim, item)
            return survives ? (
              <span
                key={item}
                className="inline-flex items-center gap-1 rounded-md border border-ok/35 bg-ok-tint px-2 py-0.5 font-medium text-ok-text"
              >
                <Check size={11} aria-hidden="true" />
                {item}
              </span>
            ) : (
              <span
                key={item}
                title="Granted upstream, clamped out on this target"
                className="inline-flex items-center gap-1 rounded-md border border-line bg-panel px-2 py-0.5 text-ink-faint line-through"
              >
                <Lock size={10} aria-hidden="true" />
                {item}
              </span>
            )
          })
        )}
      </div>
    )
  }

  // Collect rolling windows declared across provider plan, agent budget, and commission grant.
  const windowLabels = [
    ...new Set([
      ...(providerPlan?.windows.map((w) => w.label) ?? []),
      ...(agentBudget?.windows.map((w) => w.label) ?? []),
      ...(commissionGrant?.windows.map((w) => w.label) ?? []),
    ]),
  ]

  return (
    <div data-authority-sieve className="space-y-2.5 rounded-lg border border-line bg-panel/40 p-3">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-faint">
        Capability Sieve &amp; Ceiling Attenuation
      </div>
      <div className="space-y-1.5">
        {renderDimensionSieve('Tools', 'tools')}
        {renderDimensionSieve('Connectors', 'connectors', projectAdmittedConnectors)}
        {renderDimensionSieve('Scopes', 'scopes')}
      </div>

      {windowLabels.length > 0 && (
        <div className="space-y-2 border-t border-line/70 pt-2">
          {windowLabels.map((label) => {
            const provCap = providerPlan?.windows.find((w) => w.label === label)?.ceiling
            const agentCap = agentBudget?.windows.find((w) => w.label === label)?.ceiling
            const commCap = commissionGrant?.windows.find((w) => w.label === label)?.ceiling
            const maxCap = Math.max(provCap ?? 0, agentCap ?? 0, commCap ?? 0, 1)
            const effectiveCap = commCap ?? agentCap ?? provCap ?? maxCap
            const barPct = Math.max(4, Math.min(100, Math.round((effectiveCap / maxCap) * 100)))
            const agentMarkerPct =
              agentCap != null && provCap != null && agentCap < provCap
                ? Math.round((agentCap / maxCap) * 100)
                : null

            return (
              <div key={label} className="space-y-1 text-[11px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-ink-soft">Ceiling · {label}</span>
                  <span className="font-mono tabular-nums text-ink-faint">
                    {effectiveCap.toLocaleString()}
                    {agentCap != null && commCap != null ? ` ⊆ ${agentCap.toLocaleString()}` : ''}
                    {provCap != null && (agentCap != null || commCap != null) ? ` ⊆ ${provCap.toLocaleString()}` : ''} tokens
                  </span>
                </div>
                <div
                  role="img"
                  aria-label={`${label} token ceiling: ${effectiveCap.toLocaleString()} of ${maxCap.toLocaleString()}`}
                  className="relative flex h-3.5 w-full items-center rounded bg-surface px-0.5 ring-1 ring-inset ring-line"
                >
                  <div className="h-2.5 w-full rounded-sm bg-co/15" />
                  <div
                    style={{ width: `${barPct}%` }}
                    className="absolute left-0.5 h-1.5 rounded-sm bg-co"
                  />
                  {agentMarkerPct != null && (
                    <div
                      style={{ left: `${agentMarkerPct}%` }}
                      title={`Agent ceiling: ${agentCap?.toLocaleString()}`}
                      className="absolute bottom-0.5 top-0.5 w-0.5 bg-ink"
                    />
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

/* ── S4 · Cross-Agent Request 2-Lane Vertical Privacy Sequence Swimlane ──── */

export function AgentRequestPrivacySwimlane({ row }: { row: AgentRequestView }) {
  const hasArgDraft = !!row.argumentDraft
  const hasToolReceipt = !!row.execution
  const hasReplyDraft = !!row.replyDraft
  const hasSharedReply = row.reply !== undefined

  return (
    <section
      aria-label="Cross-agent privacy boundary map"
      data-request-privacy-swimlane
      className="@container rounded-xl border border-line bg-surface p-3.5 text-[12px]"
    >
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-line/70 pb-2">
        <span className="font-semibold text-ink">Trust &amp; Privacy Boundary Sequence</span>
        <span className="font-mono text-[11px] text-ink-faint">Status: {row.status}</span>
      </div>

      <div className="grid grid-cols-1 gap-2.5 @lg:grid-cols-11">
        {/* Left lane: Shared Cross-Tenant Channel */}
        <div className="space-y-2 rounded-lg border border-line bg-panel/40 p-2.5 @lg:col-span-5">
          <div className="flex items-center justify-between gap-1">
            <span className="font-semibold text-ink">Shared Channel</span>
            <span className="rounded bg-co-tint px-1.5 py-0.5 text-[10px] font-semibold text-co-strong">
              Crosses boundary
            </span>
          </div>
          <div className="rounded-md border border-line bg-surface p-2">
            <div className="text-[11px] font-medium text-ok-text">1. Outcome requested →</div>
            <div className="mt-0.5 truncate text-ink-soft">
              {row.fromAgentLabel} → {row.toAgentLabel}
            </div>
          </div>
          <div
            className={`rounded-md border p-2 ${
              hasSharedReply
                ? 'border-ok/40 bg-ok-tint/50 text-ink'
                : 'border-dashed border-line text-ink-faint'
            }`}
          >
            <div className="text-[11px] font-medium">
              {hasSharedReply ? '4. ← Reviewed reply shared ✓' : '4. ← Approved reply (pending)'}
            </div>
            <div className="mt-0.5 text-[11px]">
              {hasSharedReply ? 'Explicitly approved text delivered' : 'Nothing crosses until owner approves'}
            </div>
          </div>
        </div>

        {/* Center dashed Privacy Wall */}
        <div className="flex items-center justify-center gap-1 py-1 text-[10px] font-semibold uppercase tracking-wider text-warn-text @lg:col-span-1 @lg:flex-col">
          <div className="h-px w-full border-t border-dashed border-warn @lg:h-full @lg:w-px @lg:border-l-2 @lg:border-t-0" />
          <span>Wall</span>
          <div className="h-px w-full border-t border-dashed border-warn @lg:h-full @lg:w-px @lg:border-l-2 @lg:border-t-0" />
        </div>

        {/* Right lane: Responder's Private Vault */}
        <div className="space-y-2 rounded-lg border border-line bg-panel/40 p-2.5 @lg:col-span-5">
          <div className="flex items-center justify-between gap-1">
            <span className="font-semibold text-ink">Responder Private Vault</span>
            <span className="rounded border border-warn/40 bg-warn-tint px-1.5 py-0.5 text-[10px] font-semibold text-warn-text">
              Never shared
            </span>
          </div>
          <div className="rounded-md border border-line bg-surface p-2">
            <div className="text-[11px] font-medium text-ink">
              2. Tool &amp; argument sandbox {hasToolReceipt ? '✓' : hasArgDraft ? '●' : '○'}
            </div>
            <div className="mt-0.5 text-[11px] text-ink-faint">
              {row.role === 'owner'
                ? hasToolReceipt
                  ? `Tool call ${row.execution!.status} (receipt stays private)`
                  : hasArgDraft
                    ? `Drafted args (${row.argumentDraft!.status})`
                    : 'Optional private MCP call'
                : 'Hidden — responder’s tools & arguments never leave their workspace'}
            </div>
          </div>
          <div className="rounded-md border border-line bg-surface p-2">
            <div className="text-[11px] font-medium text-ink">
              3. Private reply draft {hasReplyDraft ? '✓' : '○'}
            </div>
            <div className="mt-0.5 text-[11px] text-ink-faint">
              {row.role === 'owner'
                ? hasReplyDraft
                  ? `Model draft (${row.replyDraft!.status}) — redact before sharing`
                  : 'Optional private model draft'
                : 'Hidden — only final approved text crosses the wall'}
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

/* ── S6 · Inline Provenance Breadcrumb & TextDiff Micro-Bar ──────────────── */

export function ProvenanceBreadcrumbTrail({
  originLabel,
  onOpenOrigin,
  versionLabel,
  targetLabel,
  onOpenTarget,
}: {
  originLabel?: string
  onOpenOrigin?: () => void
  versionLabel?: string
  targetLabel?: string
  onOpenTarget?: () => void
}) {
  if (!originLabel && !versionLabel && !targetLabel) return null
  return (
    <div
      data-provenance-trail
      className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[12px] text-ink-soft"
    >
      {originLabel && (
        onOpenOrigin ? (
          <button
            type="button"
            onClick={onOpenOrigin}
            className="inline-flex min-h-6 items-center rounded-md border border-line bg-panel px-2 py-0.5 text-[11px] font-medium text-ink transition hover:border-co hover:text-co-strong"
          >
            From: {originLabel}
          </button>
        ) : (
          <span className="inline-flex min-h-6 items-center rounded-md border border-line bg-panel px-2 py-0.5 text-[11px] text-ink-soft">
            From: {originLabel}
          </span>
        )
      )}
      {originLabel && (versionLabel || targetLabel) && (
        <ArrowRight size={11} className="shrink-0 text-ink-faint" aria-hidden="true" />
      )}
      {versionLabel && (
        <span className="inline-flex min-h-6 items-center rounded-md border border-line bg-surface px-2 py-0.5 font-mono text-[11px] font-medium text-ink">
          {versionLabel}
        </span>
      )}
      {versionLabel && targetLabel && (
        <ArrowRight size={11} className="shrink-0 text-ink-faint" aria-hidden="true" />
      )}
      {targetLabel && (
        onOpenTarget ? (
          <button
            type="button"
            onClick={onOpenTarget}
            className="inline-flex min-h-6 items-center rounded-md border border-line bg-panel px-2 py-0.5 text-[11px] font-medium text-ink transition hover:border-co hover:text-co-strong"
          >
            {targetLabel}
          </button>
        ) : (
          <span className="inline-flex min-h-6 items-center rounded-md border border-line bg-panel px-2 py-0.5 text-[11px] text-ink-soft">
            {targetLabel}
          </span>
        )
      )}
    </div>
  )
}

export function ContributionDiffMicroBar({ contribution }: { contribution: Contribution }) {
  const latest = contribution.changeset?.at(-1)
  if (!latest || latest.entries.length === 0) return null
  let added = 0
  let removed = 0
  for (const entry of latest.entries) {
    const beforeLines = entry.before ? entry.before.split('\n').length : 0
    const afterLines = entry.after ? entry.after.split('\n').length : 0
    added += afterLines
    removed += beforeLines
  }
  const total = Math.max(1, added + removed)
  const addPct = Math.round((added / total) * 100)
  return (
    <span
      data-diff-micro-bar
      title={`Changeset v${latest.version}: +${added} / -${removed} lines across ${latest.entries.length} ${latest.entries.length === 1 ? 'entry' : 'entries'}`}
      className="inline-flex items-center gap-1.5 font-mono text-[11px] tabular-nums"
    >
      <span className="text-ok-text">+{added}</span>
      <span className="text-danger-text">−{removed}</span>
      <span className="hidden h-1.5 w-10 overflow-hidden rounded-full bg-panel-2 @sm:inline-flex">
        <span style={{ width: `${addPct}%` }} className="bg-ok" />
        <span style={{ width: `${100 - addPct}%` }} className="bg-danger" />
      </span>
    </span>
  )
}

/* ── S7 · 2D Channel x Outcome Audit Matrix & Observed Rate-Limit Gauges ─── */

const OUTCOMES: readonly { id: AuditOutcome; label: string; activeTone: string }[] = [
  { id: 'fulfilled', label: 'Fulfilled', activeTone: 'border-ok/40 bg-ok-tint text-ok-text' },
  { id: 'denied', label: 'Denied', activeTone: 'border-danger/50 bg-danger-tint font-semibold text-danger-text' },
  { id: 'uncertain', label: 'Uncertain', activeTone: 'border-warn/50 bg-warn-tint font-semibold text-warn-text' },
  { id: 'failed', label: 'Failed', activeTone: 'border-danger/40 bg-danger-tint text-danger-text' },
]

export function AuditContingencyMatrix({
  entries,
  selectedCell,
  onSelectCell,
}: {
  entries: readonly AuditEntry[]
  selectedCell: { channel?: AuditChannel; outcome?: AuditOutcome } | null
  onSelectCell: (next: { channel?: AuditChannel; outcome?: AuditOutcome } | null) => void
}) {
  if (entries.length === 0) return null
  return (
    <div
      data-audit-matrix
      className="mb-4 space-y-2 rounded-xl border border-line bg-panel/35 p-3 text-[11px]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold uppercase tracking-wide text-ink-faint">
          Channel × Outcome Matrix (click cell to filter)
        </span>
        {selectedCell && (
          <button
            type="button"
            onClick={() => onSelectCell(null)}
            className={STANDING_DOOR_CLASS}
          >
            Clear matrix filter
          </button>
        )}
      </div>

      <div className="overflow-x-auto">
        <div className="grid min-w-[340px] grid-cols-5 items-center gap-1.5">
          <div className="font-medium text-ink-faint">Channel</div>
          {OUTCOMES.map((o) => (
            <div key={o.id} className="text-center font-medium text-ink-soft">
              {o.label}
            </div>
          ))}

          {AUDIT_CHANNELS.map((ch) => {
            const channelLabel = AUDIT_CHANNEL_LABEL[ch]
            return (
              <div key={ch} className="contents">
                <div className="truncate font-medium text-ink">{channelLabel}</div>
                {OUTCOMES.map((o) => {
                  const count = entries.filter((e) => e.channel === ch && e.outcome === o.id).length
                  const isSelected = selectedCell?.channel === ch && selectedCell?.outcome === o.id
                  return count === 0 ? (
                    <div
                      key={o.id}
                      className="rounded border border-transparent py-1 text-center font-mono text-ink-faint"
                    >
                      <span aria-hidden="true">·</span>
                      <span className="sr-only">{`${channelLabel} — ${o.label}: 0 events`}</span>
                    </div>
                  ) : (
                    <button
                      key={o.id}
                      type="button"
                      aria-label={`${channelLabel} — ${o.label}: ${count} ${count === 1 ? 'event' : 'events'}`}
                      aria-pressed={isSelected}
                      onClick={() =>
                        onSelectCell(isSelected ? null : { channel: ch, outcome: o.id })
                      }
                      className={`min-h-6 rounded border py-1 text-center font-mono tabular-nums transition ${o.activeTone} ${
                        isSelected ? 'ring-2 ring-co/50' : 'hover:opacity-90'
                      }`}
                    >
                      {count}
                    </button>
                  )
                })}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

export function ObservedRateLimitBars({ limits }: { limits: readonly ProviderRateLimit[] }) {
  if (limits.length === 0) return null
  return (
    <div data-observed-rate-limits className="mt-3 space-y-2 border-t border-line/70 pt-3">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-faint">
        Observed Upstream Rate Allowances
      </div>
      <div className="grid grid-cols-1 gap-2 @lg:grid-cols-2">
        {limits.map((lim) => {
          const pct = lim.limit > 0 ? Math.max(0, Math.min(100, Math.round((lim.remaining / lim.limit) * 100))) : 0
          const low = pct < 15
          return (
            <div key={lim.key} className="space-y-1 rounded-lg border border-line bg-panel/40 p-2.5 text-[11px]">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-ink">{lim.key}</span>
                <span className="font-mono tabular-nums text-ink-soft">
                  {lim.remaining.toLocaleString()} / {lim.limit.toLocaleString()} left
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-panel-2">
                <div
                  style={{ width: `${pct}%` }}
                  className={`h-full rounded-full ${low ? 'bg-warn' : 'bg-ok'}`}
                />
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/* ── S8 · Connection Agent Bridges (Session-Relay Slots, MCP Wafer, A2A) ─── */

export function SessionRelaySlotStrip({ provider, compact = false }: { provider: ModelProvider; compact?: boolean }) {
  if (provider.kind !== 'session') return null
  const online = provider.online === true
  const total = Math.max(1, Math.min(8, provider.conversationWindow ?? 1))
  const busy = online ? Math.min(total, provider.activeConversations ?? 0) : 0

  if (compact) {
    return (
      <span
        data-relay-micro-slots
        title={
          online
            ? `Session relay online: ${busy} of ${provider.conversationWindow ?? 1} channel(s) active`
            : 'Session relay offline'
        }
        className="inline-flex items-center gap-1"
      >
        <Radio size={11} className={online ? 'text-ok-text' : 'text-ink-faint'} aria-hidden="true" />
        <span className="inline-flex gap-0.5">
          {Array.from({ length: total }, (_, idx) => (
            <span
              key={idx}
              className={`h-2.5 w-1.5 rounded-sm ${
                !online
                  ? 'bg-line'
                  : idx < busy
                    ? 'bg-co'
                    : 'border border-ok/50 bg-ok-tint'
              }`}
            />
          ))}
        </span>
      </span>
    )
  }

  return (
    <div data-relay-bridge-visual className="@container mb-3 space-y-2.5 rounded-lg border border-line bg-panel/40 p-3 text-[12px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className={`h-2.5 w-2.5 rounded-full ${online ? 'bg-ok' : 'bg-line-strong'}`} aria-hidden="true" />
          <span className="font-semibold text-ink">
            {online ? 'Session-Relay Tunnel Connected' : 'Session-Relay Tunnel Offline'}
          </span>
          {provider.secretHint && (
            <span className="rounded border border-line bg-surface px-1.5 py-0.5 font-mono text-[11px] text-ink-faint">
              {provider.secretHint}
            </span>
          )}
        </div>
        {online && provider.conversationWindow != null && (
          <span className="font-mono text-[11px] tabular-nums text-ink-soft">
            {provider.activeConversations ?? 0} / {provider.conversationWindow} channels active
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 gap-2 @lg:grid-cols-3">
        <div className="rounded-md border border-line bg-surface p-2 text-[11px]">
          <div className="font-semibold text-ink">1. Inbound Long-Poll</div>
          <div className="mt-0.5 text-ink-faint">External AI session dials in; no inbound port opened</div>
        </div>
        <div className="rounded-md border border-line bg-surface p-2 text-[11px]">
          <div className="font-semibold text-ink">2. Negotiated Channels</div>
          <div className="mt-1.5 flex gap-1" role="img" aria-label={`${busy} of ${total} relay channels busy`}>
            {Array.from({ length: total }, (_, idx) => (
              <span
                key={idx}
                className={`h-2.5 flex-1 rounded-sm ${
                  !online
                    ? 'bg-panel-2'
                    : idx < busy
                      ? 'bg-co'
                      : 'border border-ok/45 bg-ok-tint'
                }`}
              />
            ))}
          </div>
        </div>
        <div className="rounded-md border border-co/35 bg-surface p-2 text-[11px]">
          <div className="font-semibold text-co-strong">3. Relay-Not-Execute</div>
          <div className="mt-0.5 text-ink-faint">Tool calls return unexecuted → local consent cards</div>
        </div>
      </div>
    </div>
  )
}

export function McpAdmissionWafer({
  connection,
  compact = false,
}: {
  connection: McpConnectionView
  compact?: boolean
}) {
  const total = connection.tools.length
  const admitted = connection.executableTools?.length ?? 0
  const isStdio = connection.transport === 'stdio'

  if (compact) {
    return (
      <span data-mcp-micro-wafer className="inline-flex items-center gap-1.5 text-[11px]">
        <span
          className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-medium ${
            isStdio ? 'bg-warn-tint text-warn-text' : 'bg-panel-2 text-ink-soft'
          }`}
        >
          {isStdio ? 'stdio · OS' : 'HTTP'}
        </span>
        {total > 0 && (
          <span className="font-mono tabular-nums text-ink-faint">
            {admitted}/{total} admitted
          </span>
        )}
      </span>
    )
  }

  if (total === 0) return null

  const slots = Math.min(16, total)
  const admittedSlots = Math.round((admitted / total) * slots)

  if (admitted === 0) {
    return (
      <div
        data-mcp-admission-visual="quiet"
        className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-panel/45 px-3 py-2 text-[12px]"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-ink">MCP Schema Admission</span>
          <span
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium ${
              isStdio
                ? 'border-warn/40 bg-warn-tint text-warn-text'
                : 'border-line bg-panel text-ink-soft'
            }`}
          >
            {isStdio ? <Terminal size={11} aria-hidden="true" /> : null}
            {isStdio
              ? 'Local stdio · Unsandboxed OS process'
              : `Remote HTTP · ${connection.authentication}`}
          </span>
        </div>
        <span className="font-mono text-[11px] tabular-nums text-ink-faint">
          0 of {total} discovered {total === 1 ? 'tool' : 'tools'} admitted
        </span>
      </div>
    )
  }

  return (
    <div data-mcp-admission-visual className="mb-4 space-y-2 rounded-xl border border-line bg-surface p-3.5 text-[12px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-ink">MCP Transport &amp; Schema Admission</span>
          <span
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium ${
              isStdio
                ? 'border-warn/40 bg-warn-tint text-warn-text'
                : 'border-line bg-panel text-ink-soft'
            }`}
          >
            {isStdio ? <Terminal size={11} aria-hidden="true" /> : null}
            {isStdio
              ? 'Local stdio · Unsandboxed OS process'
              : `Remote HTTP · ${connection.authentication}`}
          </span>
        </div>
        <span className="font-mono text-[11px] tabular-nums text-ink-soft">
          {admitted} of {total} discovered {total === 1 ? 'tool' : 'tools'} admitted · per-call approval
        </span>
      </div>

      <div className="flex gap-1" role="img" aria-label={`${admitted} of ${total} discovered MCP tools admitted`}>
        {Array.from({ length: slots }, (_, idx) => (
          <span
            key={idx}
            className={`h-2 flex-1 rounded-sm ${
              idx < admittedSlots ? 'bg-ok' : 'bg-panel-2'
            }`}
          />
        ))}
      </div>
    </div>
  )
}

export function A2aImportEdgeBadge({ importedFrom }: { importedFrom: NonNullable<Agent['importedFrom']> }) {
  return (
    <div
      data-a2a-edge-badge
      className="mt-2 inline-flex flex-wrap items-center gap-1.5 rounded-lg border border-line bg-panel/60 px-2.5 py-1 text-[11px] text-ink-soft"
    >
      <span className="font-mono font-semibold text-ink">A2A Card</span>
      <span className="truncate max-w-60">{importedFrom.name}</span>
      <ArrowRight size={11} className="shrink-0 text-ink-faint" aria-hidden="true" />
      <span className="text-ok-text font-medium">Definition only · local authority &amp; provider</span>
    </div>
  )
}

/* ── S10 (Micro) · Detail-Page Connected Resources Ego-Dependency Strip ───── */

export function ConnectedResourcesEgoStrip({
  upstreamLabel,
  upstreamItems,
  centerLabel,
  downstreamLabel,
  downstreamItems,
}: {
  upstreamLabel?: string
  upstreamItems?: { key: string; label: string; meta?: string; onClick?: () => void }[]
  centerLabel: string
  downstreamLabel: string
  downstreamItems: { key: string; label: string; meta?: string; onClick?: () => void }[]
}) {
  const hasConnections = (upstreamItems?.length ?? 0) > 0 || downstreamItems.length > 0
  if (!centerLabel || !hasConnections) return null
  const renderPill = (item: { key: string; label: string; meta?: string; onClick?: () => void }) =>
    item.onClick ? (
      <button
        key={item.key}
        type="button"
        onClick={item.onClick}
        className="inline-flex min-h-6 items-center gap-1 rounded-md border border-line bg-surface px-2 py-0.5 text-[11px] font-medium text-ink transition hover:border-co hover:text-co-strong"
      >
        <span className="truncate max-w-44">{item.label}</span>
        {item.meta && <span className="text-ink-faint">· {item.meta}</span>}
      </button>
    ) : (
      <span
        key={item.key}
        className="inline-flex min-h-6 items-center gap-1 rounded-md border border-line bg-surface px-2 py-0.5 text-[11px] text-ink-soft"
      >
        <span className="truncate max-w-44">{item.label}</span>
        {item.meta && <span className="text-ink-faint">· {item.meta}</span>}
      </span>
    )

  return (
    <div
      data-ego-wiring-strip
      className="mb-5 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface px-3.5 py-2.5 text-[11px]"
    >
      <span className="font-semibold uppercase tracking-wide text-ink-faint">Wiring</span>
      {upstreamItems && upstreamItems.length > 0 && (
        <>
          <span className="text-ink-faint">{upstreamLabel}:</span>
          <div className="flex flex-wrap items-center gap-1">{upstreamItems.map(renderPill)}</div>
          <ArrowRight size={12} className="shrink-0 text-ink-faint" aria-hidden="true" />
        </>
      )}
      <span className="rounded-md border border-co/40 bg-co-tint px-2 py-0.5 font-semibold text-co-strong">
        {centerLabel}
      </span>
      <ArrowRight size={12} className="shrink-0 text-ink-faint" aria-hidden="true" />
      <span className="text-ink-faint">{downstreamLabel}:</span>
      {downstreamItems.length === 0 ? (
        <span className="text-ink-faint">None bound yet</span>
      ) : (
        <div className="flex flex-wrap items-center gap-1">{downstreamItems.map(renderPill)}</div>
      )}
    </div>
  )
}

/* ── S9 · Convergent Witness Proof AND-Gate & Split-Pane-Safe Handoff Rail ─ */

function diffDomainHighlight(domain: string, peers: readonly string[]): ReactNode {
  const others = peers.filter((d) => d && d !== domain)
  if (others.length === 0) return domain
  const peer = others[0]!
  let prefix = 0
  while (prefix < domain.length && prefix < peer.length && domain[prefix] === peer[prefix]) prefix++
  let suffix = 0
  while (
    suffix < domain.length - prefix &&
    suffix < peer.length - prefix &&
    domain[domain.length - 1 - suffix] === peer[peer.length - 1 - suffix]
  ) {
    suffix++
  }
  const mid = domain.slice(prefix, domain.length - suffix)
  if (!mid) return domain
  return (
    <>
      {domain.slice(0, prefix)}
      <strong className="rounded bg-warn-tint px-0.5 font-semibold text-warn-text">{mid}</strong>
      {domain.slice(domain.length - suffix)}
    </>
  )
}

export function ConvergentWitnessGate({
  task,
  selectedSubmission,
}: {
  task: PartnerTaskView
  selectedSubmission?: PartnerSubmission
}) {
  const partnerById = new Map<string, FrozenTaskPartner>(task.partners.map((p) => [p.partnerId, p]))
  const allDomains = task.partners.map((p) => p.domainAscii).filter(Boolean)
  const sub =
    selectedSubmission ??
    task.submissions.find((s) => s.verdict === 'passed' && s.provenance !== 'failed') ??
    task.submissions[0]

  const reward = task.terms.reward
  const custodian = reward && reward.partnerId !== SITE_CUSTODIAN_ID ? partnerById.get(reward.partnerId) : undefined
  const computePartner = task.terms.provenance ? partnerById.get(task.terms.provenance.partnerId) : undefined
  const verifierPartner =
    task.terms.acceptance?.kind === 'partner' ? partnerById.get(task.terms.acceptance.partnerId) : undefined

  const blockersByField = new Map<PublicationBlockerField, string>(
    (task.publicationBlockers ?? []).map((b) => [b.field, b.message]),
  )
  const hasSimilarDomains = new Set(allDomains).size > 1

  const fundingDone = task.funding === 'held' || task.funding === 'delivered' || task.funding === 'volunteer'
  const computeDone = !task.terms.provenance || sub?.provenance === 'attested'
  const ruleDone = !task.terms.acceptance || sub?.verdict === 'passed'
  const settled = task.funding === 'delivered' || task.funding === 'returned' || (task.funding === 'volunteer' && task.status === 'closed')

  return (
    <section
      aria-label="Witness convergence and settlement gate"
      data-convergent-witness-gate
      className="@container my-4 space-y-2.5 rounded-xl border border-line bg-surface p-3.5 text-[12px]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/70 pb-2">
        <span className="font-semibold text-ink">Escrow &amp; Witness Convergence Gate</span>
        {hasSimilarDomains && (
          <span className="rounded-full border border-warn/40 bg-warn-tint px-2 py-0.5 text-[11px] font-medium text-warn-text">
            Distinct witness domains highlighted
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 items-center gap-2.5 @lg:grid-cols-12">
        {/* 1. Escrow / Reward Seat */}
        <div className="space-y-1 rounded-lg border border-line bg-panel/40 p-2.5 @lg:col-span-4">
          <div className="flex items-center justify-between gap-1">
            <span className={`font-semibold ${fundingDone ? 'text-ok-text' : 'text-warn-text'}`}>
              1. Escrow {fundingDone ? '✓' : '●'}
            </span>
            <span className="text-[11px] text-ink-faint">{task.funding}</span>
          </div>
          <div className="font-medium text-ink">
            {reward ? formatTaskAsset(reward.asset) : 'Volunteer (no escrow)'}
          </div>
          <div className="truncate font-mono text-[11px] text-ink-soft">
            {custodian
              ? diffDomainHighlight(custodian.domainAscii, allDomains)
              : reward?.partnerId === SITE_CUSTODIAN_ID
                ? 'Agent Commons work credit'
                : 'Open contribution'}
          </div>
          {blockersByField.get('reward') && (
            <div className="text-[11px] text-warn-text">{blockersByField.get('reward')}</div>
          )}
        </div>

        {/* 2. Parallel Compute & Acceptance Proofs */}
        <div className="space-y-2 @lg:col-span-5">
          <div className="rounded-lg border border-line bg-panel/40 p-2">
            <div className="flex items-center justify-between gap-1">
              <span className={`font-semibold ${computeDone ? 'text-ok-text' : sub?.provenance === 'failed' ? 'text-danger-text' : 'text-ink'}`}>
                2a. Compute Witness {computeDone ? '✓' : sub?.provenance === 'failed' ? '✗' : '○'}
              </span>
              <span className="rounded border border-line bg-surface px-1.5 font-mono text-[10px] text-ink-faint">
                AND
              </span>
            </div>
            {task.terms.provenance ? (
              <>
                <div className="mt-0.5 truncate text-[11px] text-ink">
                  {computePartner?.displayName ?? task.terms.provenance.partnerId} · {task.terms.provenance.model}
                </div>
                {computePartner && (
                  <div className="truncate font-mono text-[11px] text-ink-soft">
                    {diffDomainHighlight(computePartner.domainAscii, allDomains)}
                  </div>
                )}
              </>
            ) : (
              <div className="mt-0.5 text-[11px] text-ink-faint">Optional — any model allowed</div>
            )}
            {blockersByField.get('provenance') && (
              <div className="mt-0.5 text-[11px] text-warn-text">{blockersByField.get('provenance')}</div>
            )}
          </div>

          <div className="rounded-lg border border-line bg-panel/40 p-2">
            <div className="flex items-center justify-between gap-1">
              <span className={`font-semibold ${ruleDone ? 'text-ok-text' : sub?.verdict === 'rejected' ? 'text-danger-text' : 'text-ink'}`}>
                2b. Acceptance Rule {ruleDone ? '✓' : sub?.verdict === 'rejected' ? '✗' : '○'}
              </span>
              <span className="rounded border border-line bg-surface px-1.5 font-mono text-[10px] text-ink-faint">
                ∧
              </span>
            </div>
            {task.terms.acceptance ? (
              task.terms.acceptance.kind === 'partner' ? (
                <>
                  <div className="mt-0.5 truncate text-[11px] text-ink">
                    {verifierPartner?.displayName ?? task.terms.acceptance.partnerId} · {task.terms.acceptance.rule.ruleId}
                  </div>
                  {verifierPartner && (
                    <div className="truncate font-mono text-[11px] text-ink-soft">
                      {diffDomainHighlight(verifierPartner.domainAscii, allDomains)}
                    </div>
                  )}
                </>
              ) : (
                <div className="mt-0.5 font-mono text-[11px] text-ink-soft">
                  Built-in SHA-256 prefix ({task.terms.acceptance.difficultyBits}b)
                </div>
              )
            ) : (
              <div className="mt-0.5 text-[11px] text-ink-faint">Discussion review (no automated rule)</div>
            )}
            {blockersByField.get('acceptance') && (
              <div className="mt-0.5 text-[11px] text-warn-text">{blockersByField.get('acceptance')}</div>
            )}
          </div>
        </div>

        {/* 3. Converged Settlement */}
        <div
          className={`space-y-1 rounded-lg border p-2.5 @lg:col-span-3 ${
            settled
              ? 'border-ok/45 bg-ok-tint/50'
              : computeDone && ruleDone && sub
                ? 'border-2 border-warn bg-warn-tint/40'
                : 'border-line bg-panel/40'
          }`}
        >
          <div className={`font-semibold ${settled ? 'text-ok-text' : 'text-ink'}`}>
            3. Settlement {settled ? '✓' : computeDone && ruleDone && sub ? '●' : '○'}
          </div>
          <div className="text-[11px] text-ink-soft">
            {settled
              ? `Settled (${task.funding})`
              : task.status === 'draft'
                ? 'Publish offer after checks clear'
                : computeDone && ruleDone && sub
                  ? 'Proofs converged — ready for payout'
                  : `${task.submissions.length} submission${task.submissions.length === 1 ? '' : 's'}`}
          </div>
        </div>
      </div>
    </section>
  )
}

const STEP_SHORT_LABELS: Record<PartnerOnboardingStep['step'], string> = {
  signing_key: '1. Ed25519 Key',
  website_domain: '2. Website DNS',
  handoff_domain: '3. Handoff DNS',
  conformance: '4. Conformance',
  production_application: '5. Prod Apply',
  review: '6. Operator Review',
  publication: '7. Publish',
}

export function PartnerMilestoneHandoffRail({
  steps,
  collisionSignals,
}: {
  steps: readonly PartnerOnboardingStep[]
  collisionSignals?: readonly PartnerCollisionSignal[]
}) {
  if (steps.length === 0) return null
  const activeStep = steps.find((s) => s.status === 'ready' || s.status === 'waiting') ?? steps.find((s) => s.status === 'blocked')
  const collisionText = collisionSignals && collisionSignals.length > 0 ? partnerCollisionLabel(collisionSignals) : ''

  return (
    <div
      data-partner-milestone-rail
      className="mb-4 space-y-2.5 rounded-xl border border-line bg-surface p-3.5 text-[12px]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold text-ink">Enrollment Handoff Track (Org vs. Site Operator)</span>
        {collisionText && (
          <span className="rounded-full border border-warn/40 bg-warn-tint px-2 py-0.5 text-[11px] font-medium text-warn-text">
            {collisionText}
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {steps.map((s) => {
          const done = s.status === 'done'
          const current = s.status === 'ready' || s.status === 'waiting'
          const cls = done
            ? 'border-ok/40 bg-ok-tint text-ok-text'
            : current
              ? 'border-2 border-warn bg-warn-tint font-semibold text-warn-text'
              : 'border-dashed border-line bg-panel/40 text-ink-faint'
          const glyph = done ? '✓' : s.status === 'ready' ? '●' : s.status === 'waiting' ? '◔' : '○'
          const actorTag = s.actor === 'organization' ? 'Org' : 'Operator'
          return (
            <span
              key={s.step}
              title={`${STEP_SHORT_LABELS[s.step]} (${actorTag}): ${s.message}`}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] ${cls}`}
            >
              <span className="font-mono">{glyph}</span>
              <span>{STEP_SHORT_LABELS[s.step]}</span>
              <span className="opacity-75">· {actorTag}</span>
            </span>
          )
        })}
      </div>

      {activeStep && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-2 text-[11px]">
          <span className="text-ink">
            <strong>Next gate ({activeStep.actor === 'organization' ? 'Your organization' : 'Site operator'}):</strong>{' '}
            <span className="text-ink-soft">{activeStep.message}</span>
          </span>
          {activeStep.until && (
            <span className="font-mono text-ink-faint">Valid until {activeStep.until}</span>
          )}
        </div>
      )}
    </div>
  )
}

export function ProjectPulseBandActive({
  openWorkCount,
  inReviewCount,
  landedCount,
  sessionCount,
  guarded,
  own,
  ledger,
  onStartSession,
  onJumpToSection,
}: {
  openWorkCount: number
  inReviewCount: number
  landedCount: number
  sessionCount: number
  guarded: boolean
  own: boolean
  ledger?: AttentionLedger
  onStartSession?: () => void
  onJumpToSection?: (sectionTitle: string) => void
}) {
  const asksCount = ledger?.asks.length ?? 0
  const humanActs = ledger?.humanActs ?? 0
  const delegatedActs = ledger?.delegatedActs ?? 0
  const machineActs = ledger?.machineActs ?? 0
  const escalations = ledger?.escalations ?? 0
  const govTotal = humanActs + delegatedActs + machineActs
  const humanPct = govTotal > 0 ? Math.round((humanActs / govTotal) * 100) : 0
  const delegatedPct = govTotal > 0 ? Math.round((delegatedActs / govTotal) * 100) : 0
  const machinePct = govTotal > 0 ? Math.max(0, 100 - humanPct - delegatedPct) : 0
  const pills: readonly [string, number, string, string, string?][] = [
    [
      'Attention',
      asksCount,
      'needs you',
      asksCount > 0
        ? 'border-warn/40 bg-warn-tint font-medium text-warn-text hover:border-warn'
        : 'border-line bg-panel/40 text-ink-soft hover:border-line-strong',
      asksCount > 0 ? 'bg-warn' : 'bg-line-strong',
    ],
    ['Open work', openWorkCount, 'open work', 'border-line bg-panel/60 text-ink hover:border-line-strong', openWorkCount > 0 ? 'bg-co' : 'bg-line-strong'],
    ['Changes', inReviewCount, 'in review', 'border-line bg-panel/60 text-ink hover:border-line-strong', inReviewCount > 0 ? 'bg-accent' : 'bg-line-strong'],
    ['Changes', landedCount, 'landed', 'border-line bg-panel/30 text-ink-soft hover:border-line-strong hover:text-ink'],
  ]

  return (
    <div data-project-pulse className="mb-6 space-y-3 rounded-xl border border-line bg-surface p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {pills.map(([target, count, text, cls, dotTone]) => (
            <button
              key={text}
              type="button"
              onClick={() => onJumpToSection?.(target)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[12px] transition ${cls}`}
            >
              {dotTone && <span className={`h-2 w-2 rounded-full ${dotTone}`} aria-hidden="true" />}
              <span className={`font-semibold tabular-nums ${!dotTone ? 'text-ok-text' : ''}`}>{count}</span>
              <span>{text}</span>
            </button>
          ))}
          <span className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1.5 text-[12px] text-ink-soft">
            <Lock size={12} className={guarded ? 'text-ok-text' : 'text-ink-faint'} aria-hidden="true" />
            {guarded ? 'Guarded' : 'Unguarded'}
          </span>
        </div>
        {own && onStartSession && (
          <button
            type="button"
            onClick={onStartSession}
            className={`${SOFT_BUTTON_CLASS} inline-flex items-center gap-1.5 px-2.5 py-1 text-[12px]`}
          >
            <Play size={12} aria-hidden="true" />
            Start session{sessionCount > 0 ? ` (${sessionCount})` : ''}
          </button>
        )}
      </div>

      <div className="space-y-1.5 border-t border-line/70 pt-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="font-medium text-ink-soft">Recorded governance acts</span>
          <div className="flex flex-wrap items-center gap-2.5 tabular-nums text-ink-faint">
            <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-co" aria-hidden="true" />{humanActs} human</span>
            <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-accent" aria-hidden="true" />{delegatedActs} delegated</span>
            <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-ok" aria-hidden="true" />{machineActs} machine</span>
            {escalations > 0 && (
              <span className="rounded bg-warn-tint px-1.5 font-medium text-warn-text">
                {escalations} escalation{escalations === 1 ? '' : 's'}
              </span>
            )}
          </div>
        </div>
        {govTotal > 0 && (
          <div
            role="img"
            aria-label={`Governance balance: ${humanActs} human, ${delegatedActs} delegated, ${machineActs} machine`}
            className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-panel-2"
          >
            {humanActs > 0 && <div style={{ width: `${humanPct}%` }} className="bg-co" />}
            {delegatedActs > 0 && <div style={{ width: `${delegatedPct}%` }} className="bg-accent" />}
            {machineActs > 0 && <div style={{ width: `${machinePct}%` }} className="bg-ok" />}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 border-t border-line/70 pt-2 text-[11px] text-ink-faint">
        <span className="font-semibold uppercase tracking-wide">Jump to</span>
        <button type="button" onClick={() => onJumpToSection?.('About')} className={`inline-flex min-h-6 items-center ${STANDING_DOOR_CLASS} hover:text-ink`}>
          Overview &amp; Coordination
        </button>
        {own && (
          <button type="button" onClick={() => onJumpToSection?.('Instructions')} className={`inline-flex min-h-6 items-center ${STANDING_DOOR_CLASS} hover:text-ink`}>
            Configuration
          </button>
        )}
        <button type="button" onClick={() => onJumpToSection?.('Changes')} className={`inline-flex min-h-6 items-center ${STANDING_DOOR_CLASS} hover:text-ink`}>
          History &amp; Discussion
        </button>
      </div>
    </div>
  )
}
