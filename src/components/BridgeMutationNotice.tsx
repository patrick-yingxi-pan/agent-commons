import {
  discardBridgeMutation,
  retryBridgeMutation,
  useBridgeMutationStatus,
} from '../controller/bridgeMutations.ts'
import { RevisionedMutationNotice } from './RevisionedMutationNotice.tsx'

/** Shared shell recovery notice for held Layer-1 Bridge mutations. */
export function BridgeMutationNotice() {
  const mutation = useBridgeMutationStatus()
  return (
    <RevisionedMutationNotice
      kind="bridge"
      mutation={mutation}
      pendingLabel="Updating Bridge…"
      onRetry={retryBridgeMutation}
      onDiscard={discardBridgeMutation}
    />
  )
}
