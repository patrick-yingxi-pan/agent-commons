import type { PartnerIdentity, PartnerRule } from './taskPartners.ts'

export const SITE_CUSTODIAN_ID = 'agent-commons'
export const SITE_WORK_CREDIT = { assetId: 'commons.work-credit', unit: 'credit' } as const
export interface WorkCreditBalance {
  assetId: string
  unit: string
  available: string
  held: string
}
/** Plain-language amount such as "3 vouchers" or "100 CNY". Only lowercase
 * word units are pluralized; codes and symbols stay literal. */
export function formatTaskAsset(asset: { quantity: string; unit: string }) {
  const plural = asset.quantity !== '1' && /^[a-z]+$/.test(asset.unit) && !asset.unit.endsWith('s')
  return asset.quantity + ' ' + asset.unit + (plural ? 's' : '')
}
export interface FrozenTaskPartner {
  demo?: true
  partnerId: string
  displayName: string
  domainAscii: string
  identityRevision: number
  profilePath: string
  status: 'active' | 'verification_lapsed' | 'suspended' | 'revoked' | 'unavailable'
}
export interface TaskAsset {
  assetId: string
  unit: string
  quantity: string
}
export interface TaskArtifact {
  artifactId: string
  digest: string
  mediaType: string
}
export type TaskAcceptance =
  | { kind: 'sha256-prefix'; prefix: string; difficultyBits: number }
  | { kind: 'partner'; partnerId: string; rule: PartnerRule }
export interface TaskProvenance {
  partnerId: string
  model: string
  effort?: string
  maxInputTokens: number
  maxOutputTokens: number
}
export interface PartnerTaskTerms {
  description: string
  acceptance?: TaskAcceptance
  provenance?: TaskProvenance
  reward?: { partnerId: string; asset: TaskAsset; holdUntil: string }
  deadline?: string
  participation?: 'first-valid' | 'single-claim'
}
export interface PartnerSubmission {
  submissionId: string
  submittedAt: string
  mine: boolean
  text?: string
  digest?: string
  verdict: 'open' | 'pending' | 'passed' | 'rejected' | 'unavailable'
  provenance: 'optional' | 'pending' | 'attested' | 'failed'
  /** Who decided acceptance and what they reported. Absent until a verdict or
   * an operational failure is recorded. */
  acceptanceEvidence?: AcceptanceEvidence
  /** The provider's attested execution compared with the required terms. */
  provenanceEvidence?: ProvenanceEvidence
}
/** Issuer identity frozen when the evidence was recorded. It never follows a
 * later rename or domain change; the profile path opens current status. */
export type EvidenceIssuer = Omit<FrozenTaskPartner, 'status'>
export interface AcceptanceEvidence {
  /** Absent when Agent Commons ran the published check itself. */
  issuer?: EvidenceIssuer
  recordedAt: string
  /** The verifier's public detail for a completed check. */
  detailCode?: string
  /** Operational reason when the verifier could not decide. */
  reasonCode?: string
}
/** Why recorded execution evidence does not satisfy the required provenance. */
export type ProvenanceShortfall = 'model_mismatch' | 'effort_missing' | 'effort_mismatch' | 'run_failed'
export interface ProvenanceEvidence {
  issuer: EvidenceIssuer
  recordedAt: string
  actualModel?: string
  actualEffort?: string
  shortfall?: ProvenanceShortfall
  reasonCode?: string
}
export type PublicationBlockerField = 'acceptance' | 'reward' | 'provenance' | 'deadline'
export interface PublicationBlocker {
  field: PublicationBlockerField
  code: string
  message: string
}
export interface PartnerTaskView {
  taskId: string
  projectId: string
  termsVersion: number
  termsDigest: string
  terms: PartnerTaskTerms
  status: 'draft' | 'published' | 'closed' | 'cancelled'
  requester: boolean
  claim: 'available' | 'mine' | 'taken'
  funding:
    | 'volunteer'
    | 'awaiting'
    | 'reserving'
    | 'held'
    | 'delivering'
    | 'delivered'
    | 'returning'
    | 'returned'
    | 'uncertain'
  /** When the holder or Agent Commons last confirmed the funding state. An
   * uncertain state keeps the previous confirmation time. */
  fundingConfirmedAt?: string
  /** Requester drafts only: server-checked conditions that block publication. */
  publicationBlockers?: PublicationBlocker[]
  publishedAt?: string
  winnerId?: string
  previousOffer?: TaskVersion
  submissions: PartnerSubmission[]
  partners: FrozenTaskPartner[]
}
export type PartnerGrant =
  | { kind: 'reserve'; asset: TaskAsset; holdUntil: string }
  | { kind: 'receive'; asset: TaskAsset }
  | {
      kind: 'run'
      model: string
      effort?: string
      maxInputTokens: number
      maxOutputTokens: number
      inputDigest: string
    }
export interface TaskVersion {
  taskId: string
  termsVersion: number
  termsDigest: string
}
export interface TaskHandoff extends TaskVersion {
  demo?: true
  handoffId: string
  partnerId: string
  environment: 'production'
  identity: PartnerIdentity
  handoffDomainAscii: string
  state: 'started' | 'exchanged' | 'attested' | 'confirmed' | 'declined' | 'expired' | 'withdrawn' | 'consumed'
  expiresAt: string
  grant: PartnerGrant
  accountLabel?: string
}
export type TaskAction =
  | { kind: 'reserve'; asset: TaskAsset; payerRef: string; grantRef: string; holdUntil: string }
  | {
      kind: 'run'
      input: TaskArtifact
      grantRef: string
      submissionId: string
      model: string
      effort?: string
      maxInputTokens: number
      maxOutputTokens: number
    }
  | { kind: 'verify'; submissionId: string; submission: TaskArtifact; rule: PartnerRule; inputs: TaskArtifact[] }
  | {
      kind: 'release'
      reservationId: string
      asset: TaskAsset
      beneficiaryRef: string
      grantRef: string
      submissionId: string
    }
  | { kind: 'return'; reservationId: string; asset: TaskAsset; payerRef: string }
export interface TaskPartnerCommand extends TaskVersion {
  commandId: string
  partnerId: string
  environment: 'production' | 'sandbox'
  issuedAt: string
  deadline: string
  state: 'requested' | 'uncertain' | 'succeeded' | 'failed'
  action: TaskAction
  receiptId?: string
}
