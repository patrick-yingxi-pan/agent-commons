/** Account-scoped held-recovery controller for Layer-1 Bridge mutations
 *  (`createBridge`, `updateBridge`, `rotateBridgeSecret`, `deleteBridge`) plus
 *  the one-time `br_live_…` pairing/rotation secret reveal store.
 *
 *  Every logical mutation mints a stable `idempotencyKey` once and holds it
 *  until acknowledged or explicitly dismissed, reconciling via `recoverBridgeSecret`
 *  or `fetchBridge` on uncertain delivery / revision conflict. Account switches
 *  discard all held intents and wipe any unacknowledged secret reveal immediately. */
import { useSyncExternalStore } from 'react'
import type {
  Bridge,
  CreateBridgeRequest,
  Identity,
  UpdateBridgeRequest,
} from '../../contract/index.ts'
import {
  activeAccount,
  onAccountSwitch,
} from '../api/account.ts'
import { peek } from '../api/cache.ts'
import { AccountSwitchedError, ApiRequestError } from '../api/client.ts'
import { keys } from '../api/keys.ts'
import {
  createBridge,
  deleteBridge,
  fetchBridge,
  invalidateBridgeProjections,
  recoverBridgeSecret,
  rotateBridgeSecret,
  updateBridge,
} from '../api/bridgeCommands.ts'
import { createMutationStatusStore } from './mutationStatusStore.ts'
import {
  IDLE_REVISIONED_MUTATION,
  type RevisionedMutationOutcome,
} from './revisionedMutationCore.ts'

export interface BridgeSecretReveal {
  readonly kind: 'paired' | 'rotated'
  readonly bridge: Bridge
  readonly secret: string
  readonly bootstrapPrompt: string
}

type BridgeIntent =
  | {
      readonly kind: 'create'
      readonly resourceId: string
      readonly idempotencyKey: string
      readonly expectedSessionUserId: string | undefined
      readonly request: CreateBridgeRequest
    }
  | {
      readonly kind: 'update'
      readonly resourceId: string
      readonly bridgeId: string
      readonly idempotencyKey: string
      readonly expectedSessionUserId: string | undefined
      readonly patch: UpdateBridgeRequest
    }
  | {
      readonly kind: 'rotate'
      readonly resourceId: string
      readonly bridgeId: string
      readonly idempotencyKey: string
      readonly expectedSessionUserId: string | undefined
      readonly expectedSecretRevision: number
    }
  | {
      readonly kind: 'delete'
      readonly resourceId: string
      readonly bridgeId: string
      readonly idempotencyKey: string
      readonly expectedSessionUserId: string | undefined
      readonly expectedRevision: number
    }

interface HeldBridgeEntry {
  intent: BridgeIntent
  running: boolean
  error: string | null
  retryable: boolean
  result: Promise<RevisionedMutationOutcome>
  settle: (outcome: RevisionedMutationOutcome) => void
  issuedGeneration: number
}

const statusStore = createMutationStatusStore()
const held = new Map<string, HeldBridgeEntry>()
let accountGen = 0
let keySeq = 0

let activeReveal: BridgeSecretReveal | null = null
const revealListeners = new Set<() => void>()

function publishReveal(next: BridgeSecretReveal | null): void {
  activeReveal = next
  for (const l of revealListeners) l()
}

export function getBridgeSecretReveal(): BridgeSecretReveal | null {
  return activeReveal
}

export function useBridgeSecretReveal(): BridgeSecretReveal | null {
  return useSyncExternalStore(
    (listener) => {
      revealListeners.add(listener)
      return () => revealListeners.delete(listener)
    },
    () => activeReveal,
    () => null,
  )
}

export function acknowledgeBridgeSecretReveal(bridgeId?: string): void {
  if (!activeReveal) return
  if (bridgeId && activeReveal.bridge.id !== bridgeId) return
  publishReveal(null)
}

function mintKey(prefix: string): string {
  const uuid = globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${(keySeq += 1).toString(36)}`
  return `${prefix}-${uuid}`
}

function currentSessionUserId(): string | undefined {
  const me = peek<Identity>(keys.me)
  return me?.via === 'session' ? me.user.id : undefined
}

function syncStatus(): void {
  if (held.size === 0) {
    statusStore.publish(IDLE_REVISIONED_MUTATION)
    return
  }
  const entries = [...held.values()]
  const running = entries.find((e) => e.running)
  const failed = entries.find((e) => e.error !== null)
  if (failed) {
    statusStore.publish({
      busy: Boolean(running),
      error: failed.error,
      retryable: failed.retryable,
      activeResourceId: failed.intent.resourceId,
      pendingCount: held.size,
    })
    return
  }
  statusStore.publish({
    busy: true,
    error: null,
    retryable: false,
    activeResourceId: (running ?? entries[0])!.intent.resourceId,
    pendingCount: held.size,
  })
}

async function runHeldEntry(entry: HeldBridgeEntry): Promise<void> {
  if (entry.running || held.get(entry.intent.resourceId) !== entry) return
  entry.running = true
  entry.error = null
  syncStatus()

  const { intent, issuedGeneration } = entry
  const opts = {
    idempotencyKey: intent.idempotencyKey,
    ...(intent.expectedSessionUserId !== undefined ? { expectedSessionUserId: intent.expectedSessionUserId } : {}),
  }

  try {
    if (intent.kind === 'create') {
      try {
        const created = await createBridge(intent.request, opts)
        if (issuedGeneration !== accountGen || held.get(intent.resourceId) !== entry) return
        publishReveal({
          kind: 'paired',
          bridge: created.bridge,
          secret: created.secret,
          bootstrapPrompt: created.bootstrapPrompt,
        })
      } catch (err) {
        if (
          err instanceof ApiRequestError &&
          (err.status === 0 || err.status === 502 || err.status === 503 || err.status === 504)
        ) {
          const recovered = await recoverBridgeSecret(intent.idempotencyKey, {
            ...(intent.expectedSessionUserId !== undefined
              ? { expectedSessionUserId: intent.expectedSessionUserId }
              : {}),
          })
          if (issuedGeneration !== accountGen || held.get(intent.resourceId) !== entry) return
          if (recovered.state === 'active') {
            invalidateBridgeProjections()
            publishReveal({
              kind: 'paired',
              bridge: recovered.bridge,
              secret: recovered.secret,
              bootstrapPrompt: recovered.bootstrapPrompt,
            })
          } else {
            throw err
          }
        } else {
          throw err
        }
      }
    } else if (intent.kind === 'update') {
      await updateBridge(intent.bridgeId, intent.patch, opts)
    } else if (intent.kind === 'rotate') {
      const rotated = await rotateBridgeSecret(
        intent.bridgeId,
        { expectedSecretRevision: intent.expectedSecretRevision },
        opts,
      )
      if (issuedGeneration !== accountGen || held.get(intent.resourceId) !== entry) return
      publishReveal({
        kind: 'rotated',
        bridge: rotated.bridge,
        secret: rotated.secret,
        bootstrapPrompt: rotated.bootstrapPrompt,
      })
    } else if (intent.kind === 'delete') {
      await deleteBridge(intent.bridgeId, { expectedRevision: intent.expectedRevision }, opts)
      if (issuedGeneration !== accountGen || held.get(intent.resourceId) !== entry) return
      if (activeReveal?.bridge.id === intent.bridgeId) publishReveal(null)
    }

    if (issuedGeneration !== accountGen || held.get(intent.resourceId) !== entry) return
    entry.running = false
    held.delete(intent.resourceId)
    syncStatus()
    entry.settle('applied')
  } catch (err) {
    entry.running = false
    if (err instanceof AccountSwitchedError || issuedGeneration !== accountGen || held.get(intent.resourceId) !== entry) {
      held.delete(intent.resourceId)
      syncStatus()
      entry.settle('discarded')
      return
    }
    if (err instanceof ApiRequestError && err.code === 'not_found' && intent.kind === 'delete') {
      if (activeReveal?.bridge.id === intent.bridgeId) publishReveal(null)
      held.delete(intent.resourceId)
      invalidateBridgeProjections()
      syncStatus()
      entry.settle('applied')
      return
    }
    if (err instanceof ApiRequestError && err.code === 'conflict' && intent.kind !== 'create') {
      const latest = await fetchBridge(intent.bridgeId, {
        ...(intent.expectedSessionUserId !== undefined
          ? { expectedSessionUserId: intent.expectedSessionUserId }
          : {}),
      }).catch(() => undefined)
      if (issuedGeneration !== accountGen || held.get(intent.resourceId) !== entry) return
      invalidateBridgeProjections()
      if (latest) {
        if (intent.kind === 'update') {
          entry.intent = {
            ...intent,
            idempotencyKey: mintKey('bridge-patch'),
            patch: { ...intent.patch, expectedRevision: latest.configurationRevision },
          }
        } else if (intent.kind === 'rotate') {
          entry.intent = {
            ...intent,
            idempotencyKey: mintKey('bridge-rotate'),
            expectedSecretRevision: latest.secretRevision,
          }
        } else if (intent.kind === 'delete') {
          entry.intent = {
            ...intent,
            idempotencyKey: mintKey('bridge-delete'),
            expectedRevision: latest.configurationRevision,
          }
        }
      }
    }
    const retryable =
      !(err instanceof ApiRequestError) ||
      err.status === 0 ||
      err.status === 408 ||
      err.status === 409 ||
      err.status === 429 ||
      err.status >= 500
    entry.error = err instanceof Error ? err.message : 'Bridge update could not complete.'
    entry.retryable = retryable
    syncStatus()
  }
}

function enqueueIntent(intent: BridgeIntent): Promise<RevisionedMutationOutcome> {
  const existing = held.get(intent.resourceId)
  if (existing) return existing.result
  // Assert activeAccount read so workspace switches correlate cleanly.
  void activeAccount()
  let settle!: (outcome: RevisionedMutationOutcome) => void
  const result = new Promise<RevisionedMutationOutcome>((resolve) => {
    settle = resolve
  })
  const entry: HeldBridgeEntry = {
    intent,
    running: false,
    error: null,
    retryable: true,
    result,
    settle,
    issuedGeneration: accountGen,
  }
  held.set(intent.resourceId, entry)
  void runHeldEntry(entry)
  return result
}

onAccountSwitch(() => {
  accountGen += 1
  for (const entry of held.values()) entry.settle('discarded')
  held.clear()
  publishReveal(null)
  statusStore.publish(IDLE_REVISIONED_MUTATION)
})

export const useBridgeMutationStatus = statusStore.useStatus
export const getBridgeMutationStatus = statusStore.getStatus

export function isBridgeMutationHeld(bridgeId: string): boolean {
  for (const entry of held.values()) {
    if (entry.intent.kind !== 'create' && entry.intent.bridgeId === bridgeId) return true
  }
  return false
}

export function retryBridgeMutation(): void {
  for (const entry of held.values()) {
    if (!entry.running && entry.error !== null) {
      if (entry.retryable) {
        void runHeldEntry(entry)
      } else {
        held.delete(entry.intent.resourceId)
        entry.settle('discarded')
      }
    }
  }
  syncStatus()
}

export function discardBridgeMutation(): void {
  let dropped = false
  for (const [id, entry] of held) {
    if (!entry.running) {
      held.delete(id)
      entry.settle('discarded')
      dropped = true
    }
  }
  if (dropped) invalidateBridgeProjections()
  syncStatus()
}

export function enqueuePairBridge(request: CreateBridgeRequest): Promise<RevisionedMutationOutcome> {
  const key = mintKey('bridge-pair')
  return enqueueIntent({
    kind: 'create',
    resourceId: `create:${key}`,
    idempotencyKey: key,
    expectedSessionUserId: currentSessionUserId(),
    request,
  })
}

export function enqueueUpdateBridge(bridgeId: string, patch: UpdateBridgeRequest): Promise<RevisionedMutationOutcome> {
  const key = mintKey('bridge-patch')
  return enqueueIntent({
    kind: 'update',
    resourceId: `update:${bridgeId}`,
    bridgeId,
    idempotencyKey: key,
    expectedSessionUserId: currentSessionUserId(),
    patch,
  })
}

export function enqueueRotateBridgeSecret(
  bridgeId: string,
  expectedSecretRevision: number,
): Promise<RevisionedMutationOutcome> {
  const key = mintKey('bridge-rotate')
  return enqueueIntent({
    kind: 'rotate',
    resourceId: `rotate:${bridgeId}`,
    bridgeId,
    idempotencyKey: key,
    expectedSessionUserId: currentSessionUserId(),
    expectedSecretRevision,
  })
}

export function enqueueDeleteBridge(bridgeId: string, expectedRevision: number): Promise<RevisionedMutationOutcome> {
  const key = mintKey('bridge-delete')
  return enqueueIntent({
    kind: 'delete',
    resourceId: `delete:${bridgeId}`,
    bridgeId,
    idempotencyKey: key,
    expectedSessionUserId: currentSessionUserId(),
    expectedRevision,
  })
}
