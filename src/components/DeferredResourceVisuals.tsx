import { lazy, Suspense, type ComponentType, type ReactNode } from 'react'
import { Lock, Play } from 'lucide-react'
import type { AttentionLedger } from '../../contract/index.ts'
import { SOFT_BUTTON_CLASS } from '../lib/button.ts'
import { DeferredLoadBoundary } from './DeferredLoadBoundary.tsx'
import type * as RV from './ResourceVisuals.tsx'

/* ── Deferred heavy resource visuals ('resource-visuals' chunk) ───────────── */

const load = () => import('./ResourceVisuals.tsx')
function defer<K extends keyof typeof RV>(key: K, fallback: ReactNode = null) {
  const Comp = lazy(() => load().then((m) => ({ default: m[key] as unknown as ComponentType<any> })))
  return ((props: any) => (
    <DeferredLoadBoundary fallback={null}>
      <Suspense fallback={fallback}><Comp {...props} /></Suspense>
    </DeferredLoadBoundary>
  )) as (typeof RV)[K]
}

const LazyProjectPulseBandActive = defer(
  'ProjectPulseBandActive',
  <div className="mb-6 min-h-[146px] rounded-xl border border-line bg-surface p-3.5" aria-hidden="true" />,
)

export function ProjectPulseBand(props: {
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
  const { openWorkCount, inReviewCount, landedCount, sessionCount, guarded, own, ledger, onStartSession } = props
  const asksCount = ledger?.asks.length ?? 0
  const govTotal = (ledger?.humanActs ?? 0) + (ledger?.delegatedActs ?? 0) + (ledger?.machineActs ?? 0)
  const escalations = ledger?.escalations ?? 0

  if (!asksCount && !openWorkCount && !inReviewCount && !landedCount && !govTotal && !escalations) {
    return (
      <div
        data-project-pulse="quiet"
        className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3.5 py-2 text-[12px] text-ink-soft"
      >
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="inline-flex items-center gap-1.5 font-medium text-ink">
            <Lock size={12} className={guarded ? 'text-ok-text' : 'text-ink-faint'} aria-hidden="true" />
            {guarded ? 'Guarded' : 'Unguarded'}
          </span>
          <span className="text-ink-faint">· No open work or pending asks</span>
          {sessionCount > 0 && (
            <span className="tabular-nums text-ink-faint">
              · {sessionCount} session{sessionCount === 1 ? '' : 's'}
            </span>
          )}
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
    )
  }

  return <LazyProjectPulseBandActive {...props} />
}

const LazySubGoalLeaseHorizonBar = defer(
  'SubGoalLeaseHorizonBar',
  <div className="mt-1.5 h-4 max-w-xs" aria-hidden="true" />,
)

export function SubGoalLeaseHorizonBar(props: {
  at?: number
  expiresAt?: number
  status: string
  now?: number
}) {
  if (props.at == null || props.expiresAt == null || props.expiresAt <= props.at) return null
  return <LazySubGoalLeaseHorizonBar {...props} />
}

export const CoordinationGovernanceStrip = defer(
  'CoordinationGovernanceStrip',
  <div className="mt-3 min-h-6 border-t border-line/70 pt-2.5" aria-hidden="true" />,
)

export const RoutineRowRunGlyphs = defer('RoutineRowRunGlyphs')
export const RoutineFusedTraceBand = defer(
  'RoutineFusedTraceBand',
  <div className="mb-6 min-h-[138px] rounded-xl border border-line bg-surface p-3.5" aria-hidden="true" />,
)
export const AuthoritySieveAndBulletCard = defer('AuthoritySieveAndBulletCard')
export const AuditContingencyMatrix = defer('AuditContingencyMatrix')
export const ProvenanceBreadcrumbTrail = defer('ProvenanceBreadcrumbTrail')
export const ObservedRateLimitBars = defer('ObservedRateLimitBars')
export const SessionRelaySlotStrip = defer('SessionRelaySlotStrip')
export const McpAdmissionWafer = defer('McpAdmissionWafer')
export const A2aImportEdgeBadge = defer('A2aImportEdgeBadge')
const LazyConnectedResourcesEgoStrip = defer(
  'ConnectedResourcesEgoStrip',
  <div className="mb-5 min-h-[46px] rounded-xl border border-line bg-surface px-3.5 py-2.5" aria-hidden="true" />,
)
export const ConnectedResourcesEgoStrip: typeof RV.ConnectedResourcesEgoStrip = (props) =>
  !props.centerLabel || (!(props.upstreamItems?.length) && !props.downstreamItems.length)
    ? null
    : <LazyConnectedResourcesEgoStrip {...props} />
