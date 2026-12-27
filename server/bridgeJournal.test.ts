/** Unit tests for `BridgeJournal` (`server/bridgeJournal.ts`) — idempotency,
 *  per-Bridge monotonic `bridgeSeq`, bounded FIFO retention, and tenant-scoped
 *  ID-only `bridge.effect` reconciliation. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BridgeJournal } from './bridgeJournal.ts'
import type { ServerEvent } from '../contract/index.ts'

function harness(maxEntries = 500) {
  const events: ServerEvent[] = []
  let clock = 5000
  const journal = new BridgeJournal(
    (e) => events.push(e),
    () => clock,
    maxEntries,
  )
  return { events, journal, tick: (n = 1) => (clock += n) }
}

const eff = (commandId: string, target = '~/p/x') => ({
  commandId,
  capability: 'fs.read' as const,
  target,
  output: { ok: true },
})

test('append assigns monotonic per-Bridge bridgeSeq and is idempotent by commandId', () => {
  const { journal } = harness()
  const a = journal.append('b1', eff('c1', '~/p/a'))
  const b = journal.append('b1', eff('c2', '~/p/b'))
  const retry = journal.append('b1', eff('c1', '~/p/DIFFERENT'))
  assert.equal(a.effect.bridgeSeq, 1)
  assert.equal(b.effect.bridgeSeq, 2)
  assert.equal(retry.deduped, true)
  assert.equal(retry.effect.bridgeSeq, 1)
  assert.equal(retry.effect.target, '~/p/a')
  assert.equal(journal.log('b1').length, 2)
})

test('reconcile advances cursor and emits tenant-stamped ID-only bridge.effect events', () => {
  const { journal, events } = harness()
  journal.append('b1', eff('c1'))
  journal.append('b1', eff('c2'))
  assert.equal(journal.cursor('b1'), 0)
  assert.equal(journal.pending('b1').length, 2)

  const projected = journal.reconcile('b1', 'tenant-acme')
  assert.equal(projected.length, 2)
  assert.equal(journal.cursor('b1'), 2)
  assert.deepEqual(events, [
    { type: 'bridge.effect', bridgeId: 'b1', commandId: 'c1', tenantId: 'tenant-acme' },
    { type: 'bridge.effect', bridgeId: 'b1', commandId: 'c2', tenantId: 'tenant-acme' },
  ])
  assert.deepEqual(journal.reconcile('b1', 'tenant-acme'), [])
})

test('merge replays an outbox idempotently and bounded retention evicts oldest entries cleanly', () => {
  const { journal } = harness(16)
  for (let i = 1; i <= 20; i += 1) {
    journal.merge('b1', [eff(`c-${i}`)])
  }
  const log = journal.log('b1')
  assert.equal(log.length, 16, 'FIFO retention caps memory growth')
  assert.equal(log[0]?.commandId, 'c-5')
  assert.equal(log.at(-1)?.commandId, 'c-20')
  assert.equal(journal.find('b1', 'c-1'), undefined)
  assert.ok(journal.find('b1', 'c-20'))
})
