/** D13 / OQ1 reputation — a successful *commissioned Project* effect credits its
 *  Contributor's worker track record (monotonic, success-only). The D15 proxy is a
 *  private cross-user channel, NOT a Project contribution, so it does not credit here —
 *  that channel is the Phase-6 audit's concern. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { store } from '../store/index.ts'
import { call } from '../testkit/http.ts'

test('a successful Project effect credits the commissioned Contributor (D13)', () => {
  const agent = store.createAgent({ label: 'Rep Contributor', systemPrompt: 'p', tools: [], instructions: '' })
  const commission = store.createCommission({ role: 'writer', agentId: agent.id, projectId: 'p-insights' })
  const before = store.getAgent(agent.id).contributions ?? 0
  const configurationRevision = store.getAgent(agent.id).revision

  // A monotonic effect (connector.read) runs coordination-free → fulfils → credits once.
  store.runProjectEffect('p-insights', commission.id, 'sub-goal-x', 'connector.read', 'Linear')
  assert.equal(store.getAgent(agent.id).contributions, before + 1)

  // A second effect increments again (the track record is monotonic).
  store.runProjectEffect('p-insights', commission.id, 'sub-goal-x', 'connector.read', 'Linear')
  assert.equal(store.getAgent(agent.id).contributions, before + 2)
  assert.equal(
    store.getAgent(agent.id).revision,
    configurationRevision,
    'reputation activity does not create a false Agent configuration conflict',
  )
})

test('an unknown commission credits nothing — fail-quiet, never a gate', () => {
  assert.doesNotThrow(() => store.recordContribution('commission-ghost'))
})

test('a commissioned bridge invoke credits the Contributor on success (D13)', async () => {
  await call('POST', '/bridges/register', {
    id: 'bridge-rep', label: 'Rep', host: 'h',
    capabilities: [{ type: 'fs.read', scopes: ['~/code'] }],
  })
  store.attachContext('rep', { id: 'ctx-rep', type: 'folder', label: 'code', scope: '~/code' })
  const before = store.getAgent('agent-default').contributions ?? 0

  const ok = await call('POST', '/bridges/bridge-rep/invoke', {
    sessionId: 'rep', contextId: 'ctx-rep', capability: 'fs.read',
    target: '~/code/insights-web/main.ts', commissionId: 'commission-insights-default',
  })
  assert.equal(ok.status, 200)
  assert.equal(store.getAgent('agent-default').contributions, before + 1)
})

test('a NON-commissioned (legacy single-tenant) invoke credits nobody', async () => {
  await call('POST', '/bridges/register', {
    id: 'bridge-rep2', label: 'Rep2', host: 'h',
    capabilities: [{ type: 'fs.read', scopes: ['~/code'] }],
  })
  store.attachContext('rep2', { id: 'ctx-rep2', type: 'folder', label: 'code', scope: '~/code' })
  const before = store.getAgent('agent-default').contributions ?? 0

  const ok = await call('POST', '/bridges/bridge-rep2/invoke', {
    sessionId: 'rep2', contextId: 'ctx-rep2', capability: 'fs.read', target: '~/code/insights-web/main.ts',
  })
  assert.equal(ok.status, 200)
  assert.equal(store.getAgent('agent-default').contributions ?? 0, before, 'no commissionId ⇒ no credit')
})
