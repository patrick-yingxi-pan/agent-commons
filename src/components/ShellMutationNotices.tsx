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

/** Durable mutation recovery is requested as one deferred shell cluster at
 * workspace boot. This keeps low-frequency command controllers out of the
 * critical bundle while preserving one always-mounted notice per queue. */
export function ShellMutationNotices() {
  return (
    <>
      <AccountTransitionMutationNotice />
      <ModelPreferenceMutationNotice />
      <RelationMutationNotice />
      <SessionMetadataMutationNotice />
      <SessionDeletionNotice />
      <SessionCompactionMutationNotice />
      <DiscussionSessionLaunchMutationNotice />
      <DiscussionReadMutationNotice />
      <DiscussionPostDeletionMutationNotice />
      <DiscussionStateMutationNotice />
      <SessionForkMutationNotice />
      <ToolActivityDecisionMutationNotice />
      <McpInputMutationNotice />
      <RelationActionDecisionMutationNotice />
      <ApiTokenMintMutationNotice />
      <ApiTokenRevocationMutationNotice />
      <OrgCreationMutationNotice />
      <OrgInviteOwnerMutationNotice />
      <OrgInviteVerdictMutationNotice />
      <AdminActionMutationNotice />
      <SavedContextMutationNotice />
      <SavedContextCreationMutationNotice />
      <SavedContextDeletionNotice />
      <StandingRelationshipMutationNotice />
      <CommonsLikeMutationNotice />
      <NotificationReadMutationNotice />
      <ScheduleMutationNotice />
      <DispatchMutationNotice />
      <DelegationCreationMutationNotice />
      <DelegationPolicyMutationNotice />
      <DelegationRevocationMutationNotice />
      <DelegatedJudgmentMutationNotice />
      <ContributionCreationMutationNotice />
      <ContributionLandingMutationNotice />
      <ContributionEffectExecutionMutationNotice />
      <ContributionCrystallizationMutationNotice />
      <ContributionEnvelopeApprovalMutationNotice />
      <ContributionEnvelopeProposalMutationNotice />
      <ContributionCommentCreationMutationNotice />
      <ContributionReviewMutationNotice />
      <ContributionReviewRequirementMutationNotice />
      <OpenWorkCreationMutationNotice />
      <WorkItemCommentCreationMutationNotice />
      <WorkItemRetractionMutationNotice />
      <ProjectSubGoalClaimMutationNotice />
      <ProjectSubGoalReleaseMutationNotice />
      <SocialProposalCreationMutationNotice />
      <GrantMutationNotice />
      <SocialPostMutationNotice />
      <ArtifactContentMutationNotice />
      <StructuredArtifactMutationNotice />
      <ArtifactMetadataMutationNotice />
      <ArtifactLifecycleMutationNotice />
      <ArtifactPermanentDeletionMutationNotice />
      <ArtifactHistoryRestoreMutationNotice />
      <ProposalVerdictMutationNotice />
      <AgentMutationNotice />
      <AgentCreationMutationNotice />
      <ArtifactCreationMutationNotice />
      <AgentForkMutationNotice />
      <AgentImportMutationNotice />
      <AgentProposalCreationMutationNotice />
      <AgentProposalCommentCreationMutationNotice />
      <AgentProposalVerdictMutationNotice />
      <ProviderDefinitionMutationNotice />
      <ProviderCreationMutationNotice />
      <ProviderConnectionMutationNotice />
      <ProviderCatalogRefreshMutationNotice />
      <McpConnectionMutationNotice />
      <BridgeMutationNotice />
      <McpStdioSetupNotice />
      <ProviderSecretRotationMutationNotice />
      <SystemPromptDefinitionMutationNotice />
      <SystemPromptCreationMutationNotice />
      <CommissionMutationNotice />
      <CommissionMcpMutationNotice />
      <CommissionCreationMutationNotice />
    </>
  )
}
