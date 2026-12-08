/** Public and private projections of the task-partner protocol. Personal contact,
 * signing material and proof instructions are private application fields. */
import type { TaskPartnerCommand } from './taskPartnerWork.ts'

export const partnerCapabilities = ['model-provider', 'custodian', 'verifier'] as const
export type PartnerCapability = typeof partnerCapabilities[number]
export type PartnerEnvironment = 'sandbox' | 'production'
export type PartnerDomainPurpose = 'website' | 'handoff'
export interface PartnerRule { ruleId: string; version: number; digest: string }
export interface PartnerCatalog {
  models: { model: string; efforts: string[] }[]
  assets: { assetId: string; unit: string }[]
  rules: PartnerRule[]
}
export interface PartnerPublicKey { kid: string; kty: 'OKP'; crv: 'Ed25519'; x: string }
export interface PartnerApplicationRequest {
  displayName: string
  organization: string
  organizationUrl: string
  contact: string
  recoveryContact: string
  handoffUrl: string
  capabilities: PartnerCapability[]
  catalog: PartnerCatalog
  publicKey: PartnerPublicKey
  sandboxReportId?: string
}
export interface PartnerKeyChallenge {
  applicationId: string; kid: string; nonce: string; audience: string; expiresAt: string
}
export interface PartnerSigningKey {
  kid: string; thumbprint: string; state: 'candidate' | 'active' | 'retiring' | 'revoked'
  validFrom: string; validUntil?: string
}
export interface PartnerDomainChallenge {
  challengeId: string; applicationId: string; environment: PartnerEnvironment
  purpose: PartnerDomainPurpose; domainAscii: string; recordName: string; recordValue: string
  expiresAt: string; state: 'pending' | 'verified' | 'expired' | 'conflict' | 'superseded'
}
export interface PartnerApplication extends Omit<PartnerApplicationRequest, 'publicKey' | 'capabilities' | 'sandboxReportId'> {
  demo?: true
  /** Latest assigned operations on the demo administrator's application detail. */
  taskActivity?: (Pick<TaskPartnerCommand, 'commandId' | 'taskId' | 'state' | 'issuedAt'> & {
    kind: TaskPartnerCommand['action']['kind']
  })[]
  applicationId: string; partnerId: string; environment: PartnerEnvironment; revision: number
  state: 'awaiting_proof' | 'sandbox_testing' | 'in_review' | 'active' | 'suspended' | 'revoked' | 'rejected'
  requestedCapabilities: PartnerCapability[]; acceptedCapabilities: PartnerCapability[]
  keys: PartnerSigningKey[]; domainChallengeIds: Partial<Record<PartnerDomainPurpose, string>>
  challenge?: PartnerKeyChallenge; conformanceReportId?: string; decisionReason?: string
  viewer?: { canManage: boolean; canReview: boolean }
  /** Server-derived enrollment progress for administrators and reviewers. */
  onboarding?: PartnerOnboarding
  /** Production review evidence, present only for an independent reviewer. */
  review?: PartnerReviewEvidence
}
export type PartnerOnboardingStepId =
  | 'signing_key' | 'website_domain' | 'handoff_domain' | 'conformance' | 'production_application' | 'review' | 'publication'
/** done: satisfied now. ready: the named actor can act. waiting: the named actor is
 * expected to act and nobody else can. blocked: an earlier step or decision prevents it. */
export type PartnerOnboardingStatus = 'done' | 'ready' | 'waiting' | 'blocked'
export type PartnerOnboardingActor = 'organization' | 'site_operator'
export interface PartnerOnboardingStep {
  step: PartnerOnboardingStepId
  status: PartnerOnboardingStatus
  actor: PartnerOnboardingActor
  message: string
  /** When the current proof, challenge or report stops counting. */
  until?: string
}
export interface PartnerOnboarding {
  /** Ordered steps. Derived from current evidence on every read; never stored. */
  steps: PartnerOnboardingStep[]
  /** Managing organization, sandbox only: a current passing report that a
   * production application with an unchanged catalog may reference. */
  productionReport?: { reportId: string; validUntil: string }
  /** Managing organization, sandbox only: the production application that
   * references one of this sandbox application's reports. */
  productionApplicationId?: string
  /** Managing organization: the values its worker needs to authenticate. */
  connection?: { apiBase: string; tokenEndpoint: string; clientId: string; keyIds: string[]; scopes: string[] }
}
export type PartnerReviewCheckId = 'production_key' | 'website_domain' | 'handoff_domain' | 'sandbox_report' | 'unique_host'
export interface PartnerReviewEvidence {
  checks: { check: PartnerReviewCheckId; passed: boolean; message: string }[]
  /** Requested capabilities covered by a current passing sandbox report. Only
   * these can be approved. */
  evidencedCapabilities: PartnerCapability[]
}
export interface PartnerConformanceRun {
  reportId: string; applicationId: string; state: 'queued' | 'running' | 'passed' | 'failed'
  checks: { name: string; status: 'pending' | 'passed' | 'failed'; detail?: string }[]
  catalogDigest: string; suiteVersion: string
}
export type PartnerCollisionSignal = 'exact_name' | 'normalized_name' | 'confusable_name' | 'similar_name' | 'confusable_domain'
/** Signals summarize all published peers, so several distinct reasons can apply. */
export function partnerCollisionLabel(signals: readonly PartnerCollisionSignal[]): string {
  const reasons: string[] = []
  if (signals.includes('exact_name')) reasons.push('Identical name')
  if (signals.includes('normalized_name') || signals.includes('confusable_name') || signals.includes('similar_name')) reasons.push('Similar name')
  if (signals.includes('confusable_domain')) reasons.push('Similar website domain')
  return reasons.join(' · ')
}
export interface PartnerIdentity {
  domainAscii: string; identityRevision: number; profilePath: string; verifiedAt: string; validUntil: string
  collisionSignals: PartnerCollisionSignal[]; relatedPartners: string[]
}
export interface PartnerPublicProfile {
  demo?: true
  partnerId: string; displayName: string; identity: PartnerIdentity
  status: 'active' | 'verification_lapsed' | 'suspended' | 'revoked'
  capabilities: PartnerCapability[]; asOf: string
}
export interface PartnerCatalogEntry {
  demo?: true
  trustedForActor?: boolean
  partnerId: string; displayName: string; environment: PartnerEnvironment; identity: PartnerIdentity
  capabilities: PartnerCapability[]; catalogRevision: number; catalog: PartnerCatalog
}
export interface PartnerAuditEntry {
  eventId: string; recordedAt: string; actorRef: string; action: string; revision: number
  reason?: string; reference?: string
}
