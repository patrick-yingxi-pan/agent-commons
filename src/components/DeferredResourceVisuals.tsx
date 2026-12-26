import { lazy, Suspense, type ComponentType } from 'react'
import type * as RV from './ResourceVisuals.tsx'

const load = () => import('./ResourceVisuals.tsx')
function defer<K extends keyof typeof RV>(key: K) {
  const Comp = lazy(() => load().then((m) => ({ default: m[key] as unknown as ComponentType<any> })))
  return ((props: any) => <Suspense fallback={null}><Comp {...props} /></Suspense>) as (typeof RV)[K]
}

export const ProjectPulseBand = defer('ProjectPulseBand')
export const SubGoalLeaseHorizonBar = defer('SubGoalLeaseHorizonBar')
export const CoordinationGovernanceStrip = defer('CoordinationGovernanceStrip')
export const RoutineRowRunGlyphs = defer('RoutineRowRunGlyphs')
export const RoutineFusedTraceBand = defer('RoutineFusedTraceBand')
export const AuthoritySieveAndBulletCard = defer('AuthoritySieveAndBulletCard')
export const ProvenanceBreadcrumbTrail = defer('ProvenanceBreadcrumbTrail')
export const AuditContingencyMatrix = defer('AuditContingencyMatrix')
export const ObservedRateLimitBars = defer('ObservedRateLimitBars')
export const SessionRelaySlotStrip = defer('SessionRelaySlotStrip')
export const McpAdmissionWafer = defer('McpAdmissionWafer')
export const A2aImportEdgeBadge = defer('A2aImportEdgeBadge')
export const ConnectedResourcesEgoStrip = defer('ConnectedResourcesEgoStrip')
