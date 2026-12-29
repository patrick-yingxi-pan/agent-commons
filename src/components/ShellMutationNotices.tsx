import { Fragment, type ReactNode } from 'react'
import { AgentMutationNotice } from './AgentMutationNotice'
import { AgentCreationMutationNotice } from './AgentCreationMutationNotice'
import { ArtifactCreationMutationNotice } from './ArtifactCreationMutationNotice'
import { AgentForkMutationNotice } from './AgentForkMutationNotice'
import { AgentImportMutationNotice } from './AgentImportMutationNotice'
import { AgentProposalCreationMutationNotice } from './AgentProposalCreationMutationNotice'
import { AgentProposalCommentCreationMutationNotice } from './AgentProposalCommentCreationMutationNotice'
import { AgentProposalVerdictMutationNotice } from './AgentProposalVerdictMutationNotice'
import { ArtifactContentMutationNotice } from './ArtifactContentMutationNotice'
import { StructuredArtifactMutationNotice } from './StructuredArtifactMutationNotice'
import { ArtifactMetadataMutationNotice } from './ArtifactMetadataMutationNotice'
import { ArtifactLifecycleMutationNotice } from './ArtifactLifecycleMutationNotice'
import { ArtifactPermanentDeletionMutationNotice } from './ArtifactPermanentDeletionMutationNotice'
import { ArtifactHistoryRestoreMutationNotice } from './ArtifactHistoryRestoreMutationNotice'
import { CommissionMutationNotice } from './CommissionMutationNotice'
import { CommissionMcpMutationNotice } from './CommissionMcpMutationNotice.tsx'
import { CommissionCreationMutationNotice } from './CommissionCreationMutationNotice'
import { DispatchMutationNotice } from './DispatchMutationNotice'
import { DelegationCreationMutationNotice } from './DelegationCreationMutationNotice'
import { DelegationPolicyMutationNotice } from './DelegationPolicyMutationNotice'
import { DelegationRevocationMutationNotice } from './DelegationRevocationMutationNotice'
import { DelegatedJudgmentMutationNotice } from './DelegatedJudgmentMutationNotice'
import { ContributionCreationMutationNotice } from './ContributionCreationMutationNotice'
import { ContributionLandingMutationNotice } from './ContributionLandingMutationNotice'
import { ContributionEffectExecutionMutationNotice } from './ContributionEffectExecutionMutationNotice'
import { ContributionCrystallizationMutationNotice } from './ContributionCrystallizationMutationNotice'
import { ContributionEnvelopeApprovalMutationNotice } from './ContributionEnvelopeApprovalMutationNotice'
import { ContributionEnvelopeProposalMutationNotice } from './ContributionEnvelopeProposalMutationNotice'
import { ContributionCommentCreationMutationNotice } from './ContributionCommentCreationMutationNotice'
import { ContributionReviewMutationNotice } from './ContributionReviewMutationNotice'
import { ContributionReviewRequirementMutationNotice } from './ContributionReviewRequirementMutationNotice'
import { OpenWorkCreationMutationNotice } from './OpenWorkCreationMutationNotice'
import { WorkItemCommentCreationMutationNotice } from './WorkItemCommentCreationMutationNotice'
import { WorkItemRetractionMutationNotice } from './WorkItemRetractionMutationNotice'
import { ProjectSubGoalClaimMutationNotice } from './ProjectSubGoalClaimMutationNotice'
import { ProjectSubGoalReleaseMutationNotice } from './ProjectSubGoalReleaseMutationNotice'
import { SocialProposalCreationMutationNotice } from './SocialProposalCreationMutationNotice'
import { GrantMutationNotice } from './GrantMutationNotice'
import { ProposalVerdictMutationNotice } from './ProposalVerdictMutationNotice'
import { ProviderDefinitionMutationNotice } from './ProviderDefinitionMutationNotice'
import { ProviderCreationMutationNotice } from './ProviderCreationMutationNotice'
import { ProviderConnectionMutationNotice } from './ProviderConnectionMutationNotice'
import { ProviderCatalogRefreshMutationNotice } from './ProviderCatalogRefreshMutationNotice'
import { McpConnectionMutationNotice } from './McpConnectionMutationNotice'
import { BridgeMutationNotice } from './BridgeMutationNotice'
import { McpStdioSetupNotice } from './McpStdioSetupNotice'
import { ProviderSecretRotationMutationNotice } from './ProviderSecretRotationMutationNotice'
import { RelationMutationNotice } from './RelationMutationNotice'
import { ScheduleMutationNotice } from './ScheduleMutationNotice'
import { SessionMetadataMutationNotice } from './SessionMetadataMutationNotice'
import { SocialPostMutationNotice } from './SocialPostMutationNotice'
import { SessionDeletionNotice } from './SessionDeletionNotice'
import { SessionCompactionMutationNotice } from './SessionCompactionMutationNotice'
import { SavedContextMutationNotice } from './SavedContextMutationNotice'
import { SavedContextCreationMutationNotice } from './SavedContextCreationMutationNotice'
import { SavedContextDeletionNotice } from './SavedContextDeletionNotice'
import { StandingRelationshipMutationNotice } from './StandingRelationshipMutationNotice'
import { CommonsLikeMutationNotice } from './CommonsLikeMutationNotice'
import { NotificationReadMutationNotice } from './NotificationReadMutationNotice'
import { SystemPromptDefinitionMutationNotice } from './SystemPromptDefinitionMutationNotice'
import { SystemPromptCreationMutationNotice } from './SystemPromptCreationMutationNotice'
import { DiscussionSessionLaunchMutationNotice } from './DiscussionSessionLaunchMutationNotice'
import { DiscussionReadMutationNotice } from './DiscussionReadMutationNotice'
import { DiscussionPostDeletionMutationNotice } from './DiscussionPostDeletionMutationNotice'
import { DiscussionStateMutationNotice } from './DiscussionStateMutationNotice'
import { SessionForkMutationNotice } from './SessionForkMutationNotice'
import { ToolActivityDecisionMutationNotice } from './ToolActivityDecisionMutationNotice'
import { McpInputMutationNotice } from './McpInputMutationNotice'
import { RelationActionDecisionMutationNotice } from './RelationActionDecisionMutationNotice'
import { ApiTokenRevocationMutationNotice } from './ApiTokenRevocationMutationNotice'
import { ApiTokenMintMutationNotice } from './ApiTokenMintMutationNotice'
import { OrgCreationMutationNotice } from './OrgCreationMutationNotice'
import { OrgInviteOwnerMutationNotice } from './OrgInviteOwnerMutationNotice'
import { OrgInviteVerdictMutationNotice } from './OrgInviteVerdictMutationNotice'
import { AdminActionMutationNotice } from './AdminActionMutationNotice'
import { AccountTransitionMutationNotice } from './AccountTransitionMutationNotice'
import { ModelPreferenceMutationNotice } from './ModelPreferenceMutationNotice'

export type ShellMutationNoticeDomain =
  | 'account-and-session'
  | 'discussion-and-consent'
  | 'identity-and-admin'
  | 'context-and-commons'
  | 'routines-and-coordination'
  | 'artifacts-and-cognition'

export interface ShellMutationNoticeEntry {
  readonly id: string
  readonly domain: ShellMutationNoticeDomain
  readonly render: () => ReactNode
}

/** Typed declarative registry of every always-mounted shell recovery surface,
 * grouped by product domain in deterministic shell stacking order. */
export const SHELL_MUTATION_NOTICE_REGISTRY: readonly ShellMutationNoticeEntry[] = [
  // Account, preferences, relations, and session lifecycle
  { id: 'account-transition', domain: 'account-and-session', render: () => <AccountTransitionMutationNotice /> },
  { id: 'model-preferences', domain: 'account-and-session', render: () => <ModelPreferenceMutationNotice /> },
  { id: 'relations', domain: 'account-and-session', render: () => <RelationMutationNotice /> },
  { id: 'session-metadata', domain: 'account-and-session', render: () => <SessionMetadataMutationNotice /> },
  { id: 'session-deletion', domain: 'account-and-session', render: () => <SessionDeletionNotice /> },
  { id: 'session-compaction', domain: 'account-and-session', render: () => <SessionCompactionMutationNotice /> },

  // Discussion lifecycle and in-turn consent decisions
  { id: 'discussion-session-launch', domain: 'discussion-and-consent', render: () => <DiscussionSessionLaunchMutationNotice /> },
  { id: 'discussion-read', domain: 'discussion-and-consent', render: () => <DiscussionReadMutationNotice /> },
  { id: 'discussion-post-deletion', domain: 'discussion-and-consent', render: () => <DiscussionPostDeletionMutationNotice /> },
  { id: 'discussion-state', domain: 'discussion-and-consent', render: () => <DiscussionStateMutationNotice /> },
  { id: 'session-fork', domain: 'discussion-and-consent', render: () => <SessionForkMutationNotice /> },
  { id: 'tool-activity-decision', domain: 'discussion-and-consent', render: () => <ToolActivityDecisionMutationNotice /> },
  { id: 'mcp-input', domain: 'discussion-and-consent', render: () => <McpInputMutationNotice /> },
  { id: 'relation-action-decision', domain: 'discussion-and-consent', render: () => <RelationActionDecisionMutationNotice /> },

  // Credentials, organizations, and maintainer administration
  { id: 'api-token-mint', domain: 'identity-and-admin', render: () => <ApiTokenMintMutationNotice /> },
  { id: 'api-token-revocation', domain: 'identity-and-admin', render: () => <ApiTokenRevocationMutationNotice /> },
  { id: 'org-creation', domain: 'identity-and-admin', render: () => <OrgCreationMutationNotice /> },
  { id: 'org-invite-owner', domain: 'identity-and-admin', render: () => <OrgInviteOwnerMutationNotice /> },
  { id: 'org-invite-verdict', domain: 'identity-and-admin', render: () => <OrgInviteVerdictMutationNotice /> },
  { id: 'admin-action', domain: 'identity-and-admin', render: () => <AdminActionMutationNotice /> },

  // Saved contexts, standing relationships, and Commons signals
  { id: 'saved-context', domain: 'context-and-commons', render: () => <SavedContextMutationNotice /> },
  { id: 'saved-context-creation', domain: 'context-and-commons', render: () => <SavedContextCreationMutationNotice /> },
  { id: 'saved-context-deletion', domain: 'context-and-commons', render: () => <SavedContextDeletionNotice /> },
  { id: 'standing-relationship', domain: 'context-and-commons', render: () => <StandingRelationshipMutationNotice /> },
  { id: 'commons-like', domain: 'context-and-commons', render: () => <CommonsLikeMutationNotice /> },
  { id: 'notification-read', domain: 'context-and-commons', render: () => <NotificationReadMutationNotice /> },

  // Routines, dispatch, delegation, contributions, work items, and sharing
  { id: 'schedule', domain: 'routines-and-coordination', render: () => <ScheduleMutationNotice /> },
  { id: 'dispatch', domain: 'routines-and-coordination', render: () => <DispatchMutationNotice /> },
  { id: 'delegation-creation', domain: 'routines-and-coordination', render: () => <DelegationCreationMutationNotice /> },
  { id: 'delegation-policy', domain: 'routines-and-coordination', render: () => <DelegationPolicyMutationNotice /> },
  { id: 'delegation-revocation', domain: 'routines-and-coordination', render: () => <DelegationRevocationMutationNotice /> },
  { id: 'delegated-judgment', domain: 'routines-and-coordination', render: () => <DelegatedJudgmentMutationNotice /> },
  { id: 'contribution-creation', domain: 'routines-and-coordination', render: () => <ContributionCreationMutationNotice /> },
  { id: 'contribution-landing', domain: 'routines-and-coordination', render: () => <ContributionLandingMutationNotice /> },
  { id: 'contribution-effect-execution', domain: 'routines-and-coordination', render: () => <ContributionEffectExecutionMutationNotice /> },
  { id: 'contribution-crystallization', domain: 'routines-and-coordination', render: () => <ContributionCrystallizationMutationNotice /> },
  { id: 'contribution-envelope-approval', domain: 'routines-and-coordination', render: () => <ContributionEnvelopeApprovalMutationNotice /> },
  { id: 'contribution-envelope-proposal', domain: 'routines-and-coordination', render: () => <ContributionEnvelopeProposalMutationNotice /> },
  { id: 'contribution-comment-creation', domain: 'routines-and-coordination', render: () => <ContributionCommentCreationMutationNotice /> },
  { id: 'contribution-review', domain: 'routines-and-coordination', render: () => <ContributionReviewMutationNotice /> },
  { id: 'contribution-review-requirement', domain: 'routines-and-coordination', render: () => <ContributionReviewRequirementMutationNotice /> },
  { id: 'open-work-creation', domain: 'routines-and-coordination', render: () => <OpenWorkCreationMutationNotice /> },
  { id: 'work-item-comment-creation', domain: 'routines-and-coordination', render: () => <WorkItemCommentCreationMutationNotice /> },
  { id: 'work-item-retraction', domain: 'routines-and-coordination', render: () => <WorkItemRetractionMutationNotice /> },
  { id: 'project-subgoal-claim', domain: 'routines-and-coordination', render: () => <ProjectSubGoalClaimMutationNotice /> },
  { id: 'project-subgoal-release', domain: 'routines-and-coordination', render: () => <ProjectSubGoalReleaseMutationNotice /> },
  { id: 'social-proposal-creation', domain: 'routines-and-coordination', render: () => <SocialProposalCreationMutationNotice /> },
  { id: 'grant', domain: 'routines-and-coordination', render: () => <GrantMutationNotice /> },
  { id: 'social-post', domain: 'routines-and-coordination', render: () => <SocialPostMutationNotice /> },

  // Artifacts, Agents, Providers, Bridges, MCP, Prompts, and Commissions
  { id: 'artifact-content', domain: 'artifacts-and-cognition', render: () => <ArtifactContentMutationNotice /> },
  { id: 'structured-artifact', domain: 'artifacts-and-cognition', render: () => <StructuredArtifactMutationNotice /> },
  { id: 'artifact-metadata', domain: 'artifacts-and-cognition', render: () => <ArtifactMetadataMutationNotice /> },
  { id: 'artifact-lifecycle', domain: 'artifacts-and-cognition', render: () => <ArtifactLifecycleMutationNotice /> },
  { id: 'artifact-permanent-deletion', domain: 'artifacts-and-cognition', render: () => <ArtifactPermanentDeletionMutationNotice /> },
  { id: 'artifact-history-restore', domain: 'artifacts-and-cognition', render: () => <ArtifactHistoryRestoreMutationNotice /> },
  { id: 'proposal-verdict', domain: 'artifacts-and-cognition', render: () => <ProposalVerdictMutationNotice /> },
  { id: 'agent', domain: 'artifacts-and-cognition', render: () => <AgentMutationNotice /> },
  { id: 'agent-creation', domain: 'artifacts-and-cognition', render: () => <AgentCreationMutationNotice /> },
  { id: 'artifact-creation', domain: 'artifacts-and-cognition', render: () => <ArtifactCreationMutationNotice /> },
  { id: 'agent-fork', domain: 'artifacts-and-cognition', render: () => <AgentForkMutationNotice /> },
  { id: 'agent-import', domain: 'artifacts-and-cognition', render: () => <AgentImportMutationNotice /> },
  { id: 'agent-proposal-creation', domain: 'artifacts-and-cognition', render: () => <AgentProposalCreationMutationNotice /> },
  { id: 'agent-proposal-comment-creation', domain: 'artifacts-and-cognition', render: () => <AgentProposalCommentCreationMutationNotice /> },
  { id: 'agent-proposal-verdict', domain: 'artifacts-and-cognition', render: () => <AgentProposalVerdictMutationNotice /> },
  { id: 'provider-definition', domain: 'artifacts-and-cognition', render: () => <ProviderDefinitionMutationNotice /> },
  { id: 'provider-creation', domain: 'artifacts-and-cognition', render: () => <ProviderCreationMutationNotice /> },
  { id: 'provider-connection', domain: 'artifacts-and-cognition', render: () => <ProviderConnectionMutationNotice /> },
  { id: 'provider-catalog-refresh', domain: 'artifacts-and-cognition', render: () => <ProviderCatalogRefreshMutationNotice /> },
  { id: 'mcp-connection', domain: 'artifacts-and-cognition', render: () => <McpConnectionMutationNotice /> },
  { id: 'bridge', domain: 'artifacts-and-cognition', render: () => <BridgeMutationNotice /> },
  { id: 'mcp-stdio-setup', domain: 'artifacts-and-cognition', render: () => <McpStdioSetupNotice /> },
  { id: 'provider-secret-rotation', domain: 'artifacts-and-cognition', render: () => <ProviderSecretRotationMutationNotice /> },
  { id: 'system-prompt-definition', domain: 'artifacts-and-cognition', render: () => <SystemPromptDefinitionMutationNotice /> },
  { id: 'system-prompt-creation', domain: 'artifacts-and-cognition', render: () => <SystemPromptCreationMutationNotice /> },
  { id: 'commission', domain: 'artifacts-and-cognition', render: () => <CommissionMutationNotice /> },
  { id: 'commission-mcp', domain: 'artifacts-and-cognition', render: () => <CommissionMcpMutationNotice /> },
  { id: 'commission-creation', domain: 'artifacts-and-cognition', render: () => <CommissionCreationMutationNotice /> },
]

/** Durable mutation recovery is requested as one deferred shell cluster at
 * workspace boot. This keeps low-frequency command controllers out of the
 * critical bundle while preserving one always-mounted notice per queue. */
export function ShellMutationNotices() {
  return (
    <>
      {SHELL_MUTATION_NOTICE_REGISTRY.map((entry) => (
        <Fragment key={entry.id}>{entry.render()}</Fragment>
      ))}
    </>
  )
}
