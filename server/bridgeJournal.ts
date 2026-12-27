/** ── The bounded Bridge effect journal (system of record, D2) ───────────────
 *  Each Bridge maintains an authoritative effect log reconciled with the server:
 *   • `append` is idempotent by `commandId` (at-least-once delivery dedup).
 *   • `bridgeSeq` is monotonic per Bridge; retention is bounded at
 *     `MAX_BRIDGE_JOURNAL_ENTRIES` (FIFO eviction) so long-lived daemons cannot
 *     leak server memory.
 *   • `reconcile` advances the projection cursor and emits tenant-scoped,
 *     ID-only `bridge.effect` invalidations (never leaking raw targets/outputs
 *     across SSE streams). */
import {
  MAX_BRIDGE_JOURNAL_ENTRIES,
  type BridgeEffectStatus,
  type CapabilityEffect,
  type EffectReport,
  type ServerEvent,
} from '../contract/index.ts'

interface StoredEffect {
  effect: CapabilityEffect
  tenantId?: string
}

interface BridgeLog {
  effects: StoredEffect[]
  byCommand: Map<string, StoredEffect>
  seq: number
  cursor: number
}

export interface EffectInput {
  commandId: string
  capability: CapabilityEffect['capability']
  target: string
  output: unknown
  at?: number
  status?: BridgeEffectStatus
  tenantId?: string
}

let mintSeq = 0
function mintCommandId(now: () => number): string {
  return `cmd-${(mintSeq += 1).toString(36)}-${now().toString(36)}`
}

function effectVisibleTo(entry: StoredEffect, viewerTenantId?: string): boolean {
  if (!viewerTenantId || !entry.tenantId) return true
  return entry.tenantId === viewerTenantId
}

export class BridgeJournal {
  private readonly logs = new Map<string, BridgeLog>()
  private readonly emit: (e: ServerEvent) => void
  private readonly now: () => number
  private readonly maxEntries: number

  constructor(
    emit: (e: ServerEvent) => void,
    now: () => number = () => Date.now(),
    maxEntries: number = MAX_BRIDGE_JOURNAL_ENTRIES,
  ) {
    this.emit = emit
    this.now = now
    this.maxEntries = Math.max(16, maxEntries)
  }

  private logFor(bridgeId: string): BridgeLog {
    let log = this.logs.get(bridgeId)
    if (!log) {
      log = { effects: [], byCommand: new Map(), seq: 0, cursor: 0 }
      this.logs.set(bridgeId, log)
    }
    return log
  }

  mintCommandId(): string {
    return mintCommandId(this.now)
  }

  find(bridgeId: string, commandId: string, viewerTenantId?: string): CapabilityEffect | undefined {
    const entry = this.logs.get(bridgeId)?.byCommand.get(commandId)
    if (!entry || !effectVisibleTo(entry, viewerTenantId)) return undefined
    return entry.effect
  }

  append(bridgeId: string, input: EffectInput): { effect: CapabilityEffect; deduped: boolean } {
    const log = this.logFor(bridgeId)
    const prior = log.byCommand.get(input.commandId)
    if (prior) return { effect: prior.effect, deduped: true }
    const effect: CapabilityEffect = {
      commandId: input.commandId,
      bridgeId,
      capability: input.capability,
      target: input.target,
      output: input.output,
      bridgeSeq: (log.seq += 1),
      at: input.at ?? this.now(),
      ...(input.status ? { status: input.status } : {}),
    }
    const stored: StoredEffect = {
      effect,
      ...(input.tenantId ? { tenantId: input.tenantId } : {}),
    }
    log.effects.push(stored)
    log.byCommand.set(effect.commandId, stored)
    while (log.effects.length > this.maxEntries) {
      const evicted = log.effects.shift()
      if (evicted) log.byCommand.delete(evicted.effect.commandId)
    }
    return { effect, deduped: false }
  }

  log(bridgeId: string, sinceSeq = 0, viewerTenantId?: string): CapabilityEffect[] {
    return (this.logs.get(bridgeId)?.effects ?? [])
      .filter((entry) => entry.effect.bridgeSeq > sinceSeq && effectVisibleTo(entry, viewerTenantId))
      .map((entry) => entry.effect)
  }

  pending(bridgeId: string): CapabilityEffect[] {
    const log = this.logs.get(bridgeId)
    if (!log) return []
    return log.effects.filter((entry) => entry.effect.bridgeSeq > log.cursor).map((entry) => entry.effect)
  }

  cursor(bridgeId: string): number {
    return this.logs.get(bridgeId)?.cursor ?? 0
  }

  reconcile(bridgeId: string, tenantId?: string): CapabilityEffect[] {
    const log = this.logs.get(bridgeId)
    if (!log) return []
    const newly = log.effects.filter((entry) => entry.effect.bridgeSeq > log.cursor)
    log.cursor = log.seq
    for (const entry of newly) {
      const scopedTenant = entry.tenantId ?? tenantId
      this.emit({
        type: 'bridge.effect',
        bridgeId,
        commandId: entry.effect.commandId,
        ...(scopedTenant ? { tenantId: scopedTenant } : {}),
      })
    }
    return newly.map((entry) => entry.effect)
  }

  merge(bridgeId: string, batch: EffectReport[], tenantId?: string): CapabilityEffect[] {
    for (const report of batch) {
      this.append(bridgeId, { ...report, ...(tenantId ? { tenantId } : {}) })
    }
    return this.reconcile(bridgeId, tenantId)
  }

  clear(bridgeId: string): void {
    this.logs.delete(bridgeId)
  }

  clearAll(): void {
    this.logs.clear()
  }
}
