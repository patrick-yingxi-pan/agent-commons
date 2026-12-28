import assert from 'node:assert/strict'
import { test } from 'node:test'
import { join } from 'node:path'
import { read, ROOT, stripComments } from '../../tests/helpers/source.ts'
import type { BridgeOffering } from '../../contract/bridges.ts'
import {
  bridgeCapabilitySummary,
  bridgeEffectStatusVisual,
  bridgeMonotonicityBadge,
  bridgeOfferingDescriptorChips,
  bridgeOfferingToolNames,
  bridgeRecencyLabel,
} from './bridgePresentation.ts'

test('bridgePresentation stays out of the cold shell graph', () => {
  for (const cold of ['App.tsx', 'components/MainSplit.tsx', 'components/Sidebar.tsx', 'components/Composer.tsx', 'components/Message.tsx']) {
    const body = stripComments(read(join(ROOT, 'src', ...cold.split('/'))))
    assert.doesNotMatch(body, /bridgePresentation/, `${cold} must not import deferred Bridge presentation helpers`)
  }
})

test('bridgeRecencyLabel distinguishes co-located hosts, never-connected daemons, and live/offline timestamps', () => {
  const fmt = (ms: number) => `${ms}ms ago`
  assert.equal(bridgeRecencyLabel({ kind: 'co-located', status: 'online', lastSeen: null }, fmt), 'Built-in local runtime')
  assert.equal(bridgeRecencyLabel({ kind: 'paired', status: 'offline', lastSeen: null }, fmt), 'Awaiting first daemon poll')
  assert.equal(bridgeRecencyLabel({ kind: 'paired', status: 'online', lastSeen: 42 }, fmt), 'Active 42ms ago')
  assert.equal(bridgeRecencyLabel({ kind: 'service', status: 'offline', lastSeen: 99 }, fmt), 'Last seen 99ms ago')
})

test('bridgeMonotonicityBadge and bridgeCapabilitySummary reflect CALM monotonic vs guardian-serialized capabilities', () => {
  assert.deepEqual(bridgeMonotonicityBadge(true), { label: 'CALM read', guarded: false })
  assert.deepEqual(bridgeMonotonicityBadge(false), { label: 'Guarded effect', guarded: true })

  assert.deepEqual(bridgeCapabilitySummary({ type: 'fs.read', scopes: ['~/src'] }), {
    type: 'fs.read',
    monotonic: true,
    postureLabel: 'CALM read',
    scopesLabel: '~/src',
  })
  assert.deepEqual(bridgeCapabilitySummary({ type: 'terminal', scopes: [] }), {
    type: 'terminal',
    monotonic: false,
    postureLabel: 'Guardian-serialized',
    scopesLabel: '*',
  })
})

test('bridgeOfferingDescriptorChips and bridgeOfferingToolNames project all 6 contract descriptor families', () => {
  const base = {
    offeringId: 'off-1',
    label: 'Offering',
    detail: 'Detail',
    scopes: ['*'],
    monotonic: true,
    deliveryMode: 'live' as const,
  }

  const modelOff: BridgeOffering = {
    ...base,
    family: 'model',
    descriptor: {
      family: 'model',
      protocol: 'openai-responses',
      modelFamily: 'qwen',
      models: [{ id: 'qwen-2.5', label: 'Qwen 2.5' }, { id: 'qwen-coder', label: 'Qwen Coder' }],
      effortLevels: ['Low', 'High'],
    },
  }
  assert.deepEqual(bridgeOfferingDescriptorChips(modelOff), [
    'OpenAI Responses',
    'qwen',
    '2 models',
    'effort Low/High',
  ])

  const mcpOff: BridgeOffering = {
    ...base,
    family: 'mcp',
    descriptor: {
      family: 'mcp',
      transport: 'stdio',
      tools: [{ name: 'query_sql' }, { name: 'list_tables' }, { name: 'describe_schema' }],
    },
  }
  assert.deepEqual(bridgeOfferingDescriptorChips(mcpOff), ['stdio · local OS', '3 tools'])
  assert.deepEqual(bridgeOfferingToolNames(mcpOff, 2), { shown: ['query_sql', 'list_tables'], hiddenCount: 1 })
  assert.deepEqual(bridgeOfferingToolNames(modelOff), { shown: [], hiddenCount: 0 })

  const connectorOff: BridgeOffering = {
    ...base,
    family: 'connector',
    descriptor: {
      family: 'connector',
      connectorKind: 'github',
      access: ['issues:read', 'pull_requests:read'],
      itemsLabel: 'repositories',
      items: [{ label: 'acme/core' }],
    },
  }
  assert.deepEqual(bridgeOfferingDescriptorChips(connectorOff), [
    'github',
    'access: issues:read, pull_requests:read',
    '1 repositories',
  ])

  const repoOff: BridgeOffering = {
    ...base,
    family: 'repo',
    descriptor: { family: 'repo', branch: 'main', remote: 'acme/platform' },
  }
  assert.deepEqual(bridgeOfferingDescriptorChips(repoOff), ['branch main', 'acme/platform'])

  const fsOff: BridgeOffering = {
    ...base,
    family: 'filesystem',
    descriptor: { family: 'filesystem', rootLabel: '~/projects', writable: false },
  }
  assert.deepEqual(bridgeOfferingDescriptorChips(fsOff), ['root ~/projects', 'read-only'])

  const computeOff: BridgeOffering = {
    ...base,
    family: 'compute',
    monotonic: false,
    descriptor: { family: 'compute', capability: 'ocr' },
  }
  assert.deepEqual(bridgeOfferingDescriptorChips(computeOff), ['capability ocr'])
})

test('bridgeEffectStatusVisual encodes shape and semantic status across done, failed, and uncertain receipts', () => {
  assert.equal(bridgeEffectStatusVisual(undefined).glyph, '✓')
  assert.equal(bridgeEffectStatusVisual('done').label, 'Fulfilled')
  assert.equal(bridgeEffectStatusVisual('failed').glyph, '✗')
  assert.equal(bridgeEffectStatusVisual('failed').label, 'Failed')
  assert.equal(bridgeEffectStatusVisual('uncertain').glyph, '?')
  assert.equal(bridgeEffectStatusVisual('uncertain').label, 'Uncertain')
})
