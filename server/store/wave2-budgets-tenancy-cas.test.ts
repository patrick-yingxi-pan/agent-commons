/** Wave 2 Track 2B locks:
 *  1. Hosted web `'You'` (`user-local` / `tenant-personal`) fencing & unstamped `bridge-local` isolation (`P2-2`, `A3-2`)
 *  2. Provider-scoped usage meters, pre-turn in-flight token reservations, and attachment snapshot context estimation (`MOCK-6`)
 *  3. `SessionContextState` optimistic `workspaceRevision` CAS (`FWD-4` / `A2-1`)
 *  4. Stateless read-only `anonymousSharedLinkView(token)` projection (`SOCIAL-10`)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import type { Budget, ServerEvent, SessionWorkspace } from '../../contract/index.ts'
import { artifactContextId } from '../../contract/artifactSnapshot.ts'
import { discussionContextId } from '../../contract/discussionSnapshot.ts'
import { accounts } from '../accounts.ts'
import { artifactCreationId } from '../artifactCreationIdentity.ts'
import { ConflictError } from '../conflict.ts'
import { startConversationTurn } from '../conversationExecution.ts'
import { DEFAULT_PROVIDER_ID } from '../data/providers.ts'
import { DEFAULT_AGENT } from '../data/workers.ts'
import { createRoutineRunner, type RoutineGenerate } from '../routineRunner.ts'
import { UsageReservationError } from '../usageRegistry.ts'
import { store } from './index.ts'

test('P2-2 & A3-2: authGate fences user-local/tenant-personal from Maintain & grants, and fences bridge-local from foreign tenants', () => {
  // Baseline (AUTH_GATE unset, NATIVE mock): user-local and bridge-local remain functional for unit tests / desktop.
  assert.ok(accounts.adminListUsers().some((u) => u.user.id === 'user-local'))
  assert.ok(accounts.adminListTenants().some((t) => t.tenant.id === 'tenant-personal'))
  assert.ok(store.getBridge('bridge-local', 'tenant-beta'), 'ungated NATIVE mode retains local bridge visibility')

  const linus = accounts.createUser('Linus Torvalds', `linus-${randomUUID()}@kernel.example`, 'linus-demo-password')
  assert.ok(linus)

  const prevAuthGate = process.env.AUTH_GATE
  process.env.AUTH_GATE = 'require'
  try {
    // 1. Maintain · Accounts hides user-local and tenant-personal under authGate.
    const adminUserIds = accounts.adminListUsers().map((u) => u.user.id)
    assert.equal(adminUserIds.includes('user-local'), false, 'user-local hidden from adminUsers when gated')
    assert.equal(adminUserIds.includes('user-ada'), true, 'real demo users remain visible')

    const adminTenantIds = accounts.adminListTenants().map((t) => t.tenant.id)
    assert.equal(adminTenantIds.includes('tenant-personal'), false, 'tenant-personal hidden from adminTenants when gated')
    assert.equal(adminTenantIds.includes('tenant-acme'), true, 'real demo tenants remain visible')

    // 2. POST /grants (store.createGrant) refuses tenant-personal when gated.
    const deniedGrant = store.createGrant(
      {
        subject: { kind: 'project', id: 'p-insights' },
        audience: { kind: 'principal', principalId: 'tenant-personal' },
        tier: 'view',
      },
      'tenant-acme',
    )
    assert.equal(deniedGrant, 'invalid', 'tenant-personal is not an admissible grant target under authGate')

    // 3. Unstamped bridge-local remains visible to Ada (tenant-acme) and defaultTenantId(),
    //    but does NOT leak host /fs/* or projections to foreign tenants Grace or Linus!
    for (const ownerFace of [store.defaultTenantId(), 'tenant-acme']) {
      assert.ok(store.getBridge('bridge-local', ownerFace), `${ownerFace} still sees bridge-local`)
      assert.ok(store.listBridges(ownerFace).some((b) => b.id === 'bridge-local'))
      assert.ok(store.fsSources(ownerFace).some((s) => s.id === 'bridge:bridge-local'))
      assert.ok(store.fsCatalog('bridge:bridge-local', ownerFace), `${ownerFace} still reads bridge-local catalog`)
    }

    for (const foreignTenant of ['tenant-beta', linus.tenant.id]) {
      assert.equal(store.getBridge('bridge-local', foreignTenant), undefined, `${foreignTenant} cannot read bridge-local`)
      assert.equal(store.listBridges(foreignTenant).some((b) => b.id === 'bridge-local'), false)
      assert.equal(store.fsSources(foreignTenant).some((s) => s.id === 'bridge:bridge-local'), false)
      assert.equal(store.fsCatalog('bridge:bridge-local', foreignTenant), undefined)
      assert.equal(store.fsText('bridge:bridge-local', 'TODO.md', foreignTenant), undefined)
      assert.equal(store.fsReadPermitted('bridge:bridge-local', 'TODO.md', foreignTenant), false)
      assert.equal(
        store.listProviders(foreignTenant).some((p) => p.bridge?.id === 'bridge-local'),
        false,
        `${foreignTenant} receives no projected models from Ada's host bridge-local`,
      )
      assert.equal(
        store.savedContexts(foreignTenant).contexts.some((c) => c.bridge?.id === 'bridge-local'),
        false,
        `${foreignTenant} receives no projected contexts from Ada's host bridge-local`,
      )
    }
  } finally {
    if (prevAuthGate === undefined) delete process.env.AUTH_GATE
    else process.env.AUTH_GATE = prevAuthGate
  }
})

test('P2-2 & A3-2: hosted remote boot (BACKEND=remote + AUTH_GATE=require) omits user-local even across snapshot rehydrate', () => {
  const accountsModule = new URL('../accounts.ts', import.meta.url).href
  const storeModule = new URL('./index.ts', import.meta.url).href
  const script = `
    const { accounts } = await import(${JSON.stringify(accountsModule)});
    const { store } = await import(${JSON.stringify(storeModule)});
    // Simulate rehydrating a snapshot originally saved with user-local/tenant-personal present.
    accounts.rehydrate({
      users: [['user-local', { id: 'user-local', name: 'You', seeded: true }]],
      tenants: [['tenant-personal', { id: 'tenant-personal', name: 'Personal', kind: 'personal', seeded: true }]],
      memberships: [{ userId: 'user-local', tenantId: 'tenant-personal', role: 'owner', home: true, seeded: true }],
    }, { demoSeeds: true, localSeed: false });
    // Even if an unstamped co-located bridge is registered on the host, only defaultTenantId() (tenant-acme) sees it.
    store.bridges.seed({
      id: 'bridge-local',
      kind: 'co-located',
      label: 'This Device',
      host: 'localhost',
      configurationRevision: 0,
      secretRevision: 0,
      capabilities: [{ type: 'fs.read', scopes: ['~/projects'] }, { type: 'fs.list', scopes: ['~/projects'] }],
      offerings: [{
        offeringId: 'workspace-fs',
        family: 'filesystem',
        label: 'Workspace Projects',
        detail: 'host',
        scopes: ['~/projects'],
        monotonic: true,
        deliveryMode: 'live-and-snapshot',
        descriptor: { family: 'filesystem', rootLabel: '~/projects', writable: false },
      }],
      provisions: [{ offeringId: 'workspace-fs', provisioned: true, projectedKind: 'fs-source', projectedId: 'bridge:bridge-local' }],
    }, { pin: true });
    console.log(JSON.stringify({
      hasUserLocal: accounts.users.has('user-local'),
      hasTenantPersonal: accounts.tenants.has('tenant-personal'),
      adminUsers: accounts.adminListUsers().map((u) => u.user.id),
      adminTenants: accounts.adminListTenants().map((t) => t.tenant.id),
      grantToPersonal: store.createGrant({
        subject: { kind: 'project', id: 'p-insights' },
        audience: { kind: 'principal', principalId: 'tenant-personal' },
        tier: 'view',
      }, 'tenant-acme'),
      adaSeesLocalBridge: Boolean(store.getBridge('bridge-local', 'tenant-acme')),
      graceSeesLocalBridge: Boolean(store.getBridge('bridge-local', 'tenant-beta')),
      graceSeesLocalFs: store.fsSources('tenant-beta').some((s) => s.id === 'bridge:bridge-local'),
    }));
  `
  const res = spawnSync(process.execPath, ['--input-type=module', '--eval', script], {
    encoding: 'utf8',
    timeout: 20_000,
    env: { ...process.env, BACKEND: 'remote', AUTH_GATE: 'require' },
  })
  assert.equal(res.status, 0, res.stderr)
  const out = JSON.parse(res.stdout)
  assert.equal(out.hasUserLocal, false)
  assert.equal(out.hasTenantPersonal, false)
  assert.equal(out.adminUsers.includes('user-local'), false)
  assert.equal(out.adminTenants.includes('tenant-personal'), false)
  assert.equal(out.grantToPersonal, 'invalid')
  assert.equal(out.adaSeesLocalBridge, true)
  assert.equal(out.graceSeesLocalBridge, false)
  assert.equal(out.graceSeesLocalFs, false)
})

test('MOCK-6: provider-scoped usage breakdown, atomic pre-turn reservations, and hard limit enforcement', async () => {
  const tenantId = `tenant-mock6-${randomUUID()}`
  const capPlan: Budget = { windows: [{ label: '5-hour limit', ceiling: 500 }] }
  const providerA = store.createProvider(
    {
      label: 'Provider Alpha',
      modelFamily: 'claude',
      effortLevels: ['Default'],
      plan: capPlan,
      models: [{ id: 'alpha-1', label: 'Alpha 1', contextWindow: 128_000 }],
    },
    { model: 'alpha-1', capabilities: { toolUse: false } },
    tenantId,
  )
  const providerB = store.createProvider(
    {
      label: 'Provider Beta',
      modelFamily: 'openai',
      effortLevels: ['Default'],
      models: [{ id: 'beta-1', label: 'Beta 1', contextWindow: 128_000 }],
    },
    { model: 'beta-1', capabilities: { toolUse: false } },
    tenantId,
  )

  try {
    // 1. Pre-turn reservation against provider cap: 300 <= 500 succeeds; second 250 (300 + 250 > 500) rejects!
    const hold1 = store.reserveTurnUsage(tenantId, providerA.id, 300)
    assert.equal(store.usage(undefined, tenantId).reservedTokens, 300)
    assert.equal(store.usage(undefined, tenantId).byProvider?.[providerA.id]?.reservedTokens, 300)

    assert.throws(
      () => store.reserveTurnUsage(tenantId, providerA.id, 250),
      (err: unknown) => err instanceof UsageReservationError && err.code === 'limit',
      'concurrent reservation exceeding provider cap is rejected atomically',
    )

    // Partial settlement reduces remaining hold without double-counting recorded spend.
    store.recordUsage(120, 80, tenantId, providerA.id)
    hold1.settle({ inputTokens: 120, outputTokens: 80 })
    assert.equal(store.usage(undefined, tenantId).reservedTokens, 100, '300 - 200 = 100 still reserved')
    assert.deepEqual(store.usage(undefined, tenantId).byProvider?.[providerA.id], {
      inputTokens: 120,
      outputTokens: 80,
      reservedTokens: 100,
    })

    // Releasing clears the remaining hold so a subsequent turn within remaining headroom succeeds.
    hold1.release()
    assert.equal(store.usage(undefined, tenantId).reservedTokens, 0)

    // Recording against a second provider keeps per-(tenant, provider) totals distinct while summing tenant windows.
    store.recordUsage(40, 10, tenantId, providerB.id)
    const summary = store.usage(undefined, tenantId)
    assert.deepEqual(summary.byProvider?.[providerA.id], { inputTokens: 120, outputTokens: 80, reservedTokens: 0 })
    assert.deepEqual(summary.byProvider?.[providerB.id], { inputTokens: 40, outputTokens: 10, reservedTokens: 0 })
    assert.equal(summary.limits.find((w) => w.key === 'fiveHour')?.usedTokens, 250)

    // 2. USAGE_DAILY_LIMIT env hard cap is also enforced by reserveTurnUsage.
    const prevDaily = process.env.USAGE_DAILY_LIMIT
    process.env.USAGE_DAILY_LIMIT = '300'
    try {
      assert.throws(
        () => store.reserveTurnUsage(tenantId, providerB.id, 60),
        (err: unknown) => err instanceof UsageReservationError && err.code === 'limit',
        '250 used + 60 estimated > 300 USAGE_DAILY_LIMIT is rejected',
      )
      const fits = store.reserveTurnUsage(tenantId, providerB.id, 50)
      fits.release()
    } finally {
      if (prevDaily === undefined) delete process.env.USAGE_DAILY_LIMIT
      else process.env.USAGE_DAILY_LIMIT = prevDaily
    }

    // 3. Routine runner acquires reservation during model generation and records provider-scoped usage.
    const agent = store.createAgent(
      {
        label: 'Routine Metered Agent',
        systemPrompt: 'Summarize status.',
        tools: [],
        instructions: '',
        providerId: providerB.id,
      },
      tenantId,
    )
    const task = store.addSchedule({
      tenantId,
      name: 'Metered Routine',
      cadence: 'Every hour',
      timezone: 'UTC',
      next: '',
      enabled: false,
      lastStatus: 'pending',
      subtitle: 'Ops summary',
      trigger: '',
      prompt: 'Produce brief status.',
      steps: [],
      runs: [],
      model: 'beta-1',
      agentId: agent.id,
      providerId: providerB.id,
      modelId: 'beta-1',
      delivery: { tool: { id: 'claude', label: 'Claude', tone: 'claude' }, target: 'Run conversation' },
    })
    let observedInFlightReserved = 0
    const runner = createRoutineRunner(store, (async (_sess, _agent, _prompt, handlers) => {
      observedInFlightReserved = store.usage(undefined, tenantId).byProvider?.[providerB.id]?.reservedTokens ?? 0
      handlers.onUsage?.({ inputTokens: 15, outputTokens: 25 })
      return {
        outcome: 'ok',
        message: { id: `m-routine-${randomUUID()}`, role: 'assistant', content: 'All systems nominal.' },
        usage: { inputTokens: 15, outputTokens: 25 },
      }
    }) as RoutineGenerate)
    try {
      const run = store.runSchedule(task.id)!
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Routine timed out')), 3_000)
        const unsub = store.subscribe((ev: ServerEvent) => {
          if (ev.type === 'run.finished' && ev.taskId === task.id) {
            clearTimeout(timer)
            unsub()
            resolve()
          }
        })
        runner.enqueue(task.id, run.id)
      })
      assert.ok(observedInFlightReserved > 0, 'Routine turn held a live pre-turn token reservation while in flight')
      const afterRoutine = store.usage(undefined, tenantId)
      assert.equal(afterRoutine.reservedTokens, 0, 'Routine turn released its reservation on completion')
      assert.deepEqual(afterRoutine.byProvider?.[providerB.id], {
        inputTokens: 55,
        outputTokens: 35,
        reservedTokens: 0,
      })
    } finally {
      runner.stop()
      store.removeSchedule(task.id)
      store.deleteAgent(agent.id)
    }

    // 4. Interactive turn (`startConversationTurn`) acquires reservation while streaming and settles provider-scoped usage.
    let observedTurnInFlightReserved = 0
    const mockEndpoint = createServer(async (req, res) => {
      for await (const _chunk of req) {
        /* drain */
      }
      observedTurnInFlightReserved = store.usage(undefined, tenantId).byProvider?.[providerB.id]?.reservedTokens ?? 0
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      const frames = [
        `event: message_start\ndata: ${JSON.stringify({
          type: 'message_start',
          message: {
            id: 'msg_interactive_mock6',
            type: 'message',
            role: 'assistant',
            model: 'beta-1',
            content: [],
            stop_reason: null,
            stop_sequence: null,
            usage: { input_tokens: 33, output_tokens: 0 },
          },
        })}\n`,
        `event: content_block_start\ndata: ${JSON.stringify({
          type: 'content_block_start',
          index: 0,
          content_block: { type: 'text', text: '' },
        })}\n`,
        `event: content_block_delta\ndata: ${JSON.stringify({
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'text_delta', text: 'Interactive reply metered per provider.' },
        })}\n`,
        `event: content_block_stop\ndata: ${JSON.stringify({ type: 'content_block_stop', index: 0 })}\n`,
        `event: message_delta\ndata: ${JSON.stringify({
          type: 'message_delta',
          delta: { stop_reason: 'end_turn', stop_sequence: null },
          usage: { output_tokens: 17 },
        })}\n`,
        `event: message_stop\ndata: ${JSON.stringify({ type: 'message_stop' })}\n`,
      ]
      res.end(`${frames.join('\n')}\n`)
    })
    await new Promise<void>((resolve) => mockEndpoint.listen(0, '127.0.0.1', resolve))
    const addr = mockEndpoint.address()
    assert.ok(addr && typeof addr === 'object')
    const turnSession = store.createSession('Interactive metered turn', tenantId)
    try {
      const work = startConversationTurn({
        session: { id: turnSession.id, title: turnSession.title },
        known: turnSession,
        agent: DEFAULT_AGENT,
        provider: { baseURL: `http://127.0.0.1:${addr.port}`, model: 'beta-1', capabilities: { toolUse: false } },
        providerId: providerB.id,
        modelId: 'beta-1',
        tenantId,
        text: 'Meter this interactive turn on providerB.',
        history: [],
        persist: true,
        apiRuntime: { catalog: [], dispatch: async () => ({ status: 404, body: {} }) },
      })
      assert.ok(work)
      await work.finished
      assert.ok(observedTurnInFlightReserved > 0, 'interactive turn held a live pre-turn reservation during model I/O')
      const afterInteractive = store.usage(turnSession.id, tenantId)
      assert.equal(afterInteractive.reservedTokens, 0, 'interactive turn released its reservation in finally')
      assert.deepEqual(afterInteractive.byProvider?.[providerB.id], {
        inputTokens: 55 + 33,
        outputTokens: 35 + 17,
        reservedTokens: 0,
      })
    } finally {
      store.removeSession(turnSession.id)
      mockEndpoint.closeAllConnections?.()
      await new Promise<void>((resolve) => mockEndpoint.close(() => resolve()))
    }
  } finally {
    store.deleteProvider(providerA.id)
    store.deleteProvider(providerB.id)
  }
})

test('MOCK-6: session context estimation includes served file, folder, artifact, and discussion snapshot character counts', () => {
  const tenantId = 'tenant-acme'
  const session = store.createSession('Attachment context estimate', tenantId)
  try {
    const baseline = store.usage(session.id, tenantId)
    assert.equal(baseline.context.attachmentTokens, 0)
    assert.equal(baseline.context.segments.some((s) => s.id === 'attachments'), false)

    const fileText = 'a'.repeat(400) // 100 tokens
    const folderFileText = 'b'.repeat(200) // 50 tokens
    const artifactItem = store.listArtifacts(tenantId).find((a) => a.id === 'a1')!
    assert.ok(artifactItem)
    const discussion = store.openDiscussion(
      {
        anchor: { ref: { kind: 'artifact', id: 'a1' } },
        firstPost: 'Discussion snapshot body for context metering ' + 'c'.repeat(80),
      },
      tenantId,
    )
    assert.equal(typeof discussion, 'object')
    const discId = (discussion as { id: string }).id
    const artCtxId = artifactContextId('a1')
    const discCtxId = discussionContextId(discId)

    const fileSnapId = randomUUID()
    const folderSnapId = randomUUID()
    const artCaptureId = randomUUID()
    const discCaptureId = randomUUID()

    const ws: SessionWorkspace = {
      workspaces: [
        {
          id: 'ws-attached',
          label: 'docs/',
          artifacts: [],
          folders: [
            {
              id: 'cloud::docs',
              label: 'docs/',
              snapshot: {
                version: 1,
                snapshotId: folderSnapId,
                capturedAt: '2026-12-29T00:00:00.000Z',
                sourceId: 'cloud',
                path: 'docs',
                files: [
                  {
                    name: 'guide.md',
                    sizeBytes: folderFileText.length,
                    snapshot: { text: folderFileText },
                  },
                ],
              },
            },
          ],
        },
      ],
      repos: [],
      connectors: [],
      attachments: [
        {
          id: 'cloud::notes.md',
          label: 'notes.md',
          kind: 'file',
          source: { id: 'cloud', kind: 'cloud', label: 'Cloud storage' },
          textSnapshot: {
            version: 1,
            snapshotId: fileSnapId,
            capturedAt: '2026-12-29T00:00:00.000Z',
            sourceId: 'cloud',
            path: 'notes.md',
            text: fileText,
          },
        },
        {
          id: artCtxId,
          label: artifactItem.name,
          kind: 'artifact',
          artifactCaptureId: artCaptureId,
        },
        {
          id: discCtxId,
          label: store.commonsSubjectFace({ kind: 'discussion', id: discId }).name,
          kind: 'discussion',
          discussionCaptureId: discCaptureId,
        },
      ],
    }

    const committed = store.updateSessionContextState(session.id, [], ws, tenantId)
    assert.equal(committed.workspace.attachments.length, 3)
    const artSnap = committed.workspace.attachments.find((a) => a.id === artCtxId)?.artifactSnapshot
    const discSnap = committed.workspace.attachments.find((a) => a.id === discCtxId)?.discussionSnapshot
    assert.ok(artSnap && discSnap, 'server captured both artifactSnapshot and discussionSnapshot')

    const withAttachments = store.usage(session.id, tenantId)
    assert.ok((withAttachments.context.attachmentTokens ?? 0) > 150, 'includes file + folder + artifact + discussion snapshot tokens')
    const seg = withAttachments.context.segments.find((s) => s.id === 'attachments')
    assert.ok(seg, 'attachments segment is present when attachmentTokens > 0')
    assert.equal(seg.rawTokens, withAttachments.context.attachmentTokens)
  } finally {
    store.removeSession(session.id)
  }
})

test('FWD-4 / A2-1: SessionContextState enforces optimistic workspaceRevision CAS while preserving omitted-revision compatibility', () => {
  const tenantId = `tenant-cas-${randomUUID()}`
  const session = store.createSession('Workspace CAS session', tenantId)
  const empty: SessionWorkspace = { workspaces: [], repos: [], connectors: [], attachments: [] }

  try {
    assert.equal(store.sessionWorkspaceRevision(session.id), 0)

    // 1. First write expecting revision 0 commits and stamps workspaceRevision: 1.
    const first = store.updateSessionContextState(
      session.id,
      [{ action: 'attach', context: { id: 'conn-1', type: 'connector', label: 'Linear' } }],
      { ...empty, connectors: [{ id: 'conn-1', label: 'Linear', kind: 'connector' }] },
      tenantId,
      undefined,
      0,
    )
    assert.equal(first.workspaceRevision, 1)
    assert.equal(store.sessionWorkspaceRevision(session.id), 1)

    // 2. Stale write expecting revision 0 throws ConflictError with exact user-facing recovery copy.
    assert.throws(
      () =>
        store.updateSessionContextState(
          session.id,
          [{ action: 'detach', contextId: 'conn-1' }],
          empty,
          tenantId,
          undefined,
          0,
        ),
      (err: unknown) =>
        err instanceof ConflictError &&
        err.message ===
          'This conversation workspace changed in another tab or device. Reload the latest context state and try again.',
    )
    assert.equal(store.sessionContexts(session.id).length, 1, 'failed CAS leaves bindings untouched')
    assert.equal(store.sessionWorkspace(session.id).connectors.length, 1, 'failed CAS leaves workspace untouched')

    // 3. Matching revision 1 succeeds and advances to 2.
    const second = store.updateSessionContextState(
      session.id,
      [{ action: 'detach', contextId: 'conn-1' }],
      empty,
      tenantId,
      undefined,
      1,
    )
    assert.equal(second.workspaceRevision, 2)

    // 4. Omitted expectedWorkspaceRevision remains backward-compatible and advances to 3 on a real mutation, while a no-op write preserves 3.
    const noop = store.updateSessionContextState(session.id, [], empty, tenantId)
    assert.equal(noop.workspaceRevision, 2)
    const third = store.updateSessionContextState(
      session.id,
      [{ action: 'attach', context: { id: 'conn-2', type: 'connector', label: 'Linear', scope: '*' } }],
      { ...empty, connectors: [{ id: 'conn-2', label: 'Linear', kind: 'connector' }] },
      tenantId,
    )
    assert.equal(third.workspaceRevision, 3)
  } finally {
    store.removeSession(session.id)
  }
})

test('SOCIAL-10: anonymousSharedLinkView projects stateless read-only link views without side effects or sensitive leaks', () => {
  const tenantId = 'tenant-acme'
  const session = store.createSession('Shared Thread', tenantId)
  store.appendMessage(session.id, {
    id: store.mintMessageId('user'),
    role: 'user',
    content: 'Review tenant-acme rollout with token br_live_secret123456 and link /shared/AbCdEfGhIjKlMnOpQrStUv and summarize milestones.',
  })
  store.appendMessage(session.id, {
    id: store.mintMessageId('assistant'),
    role: 'assistant',
    content: 'Milestones are green across staging and production.',
  })

  const events: ServerEvent[] = []
  const unsub = store.subscribe((e) => events.push(e))
  try {
    // Mint link grants across Project, Conversation, Artifact, Routine, and Discussion.
    const projectGrant = store.createGrant(
      {
        subject: { kind: 'project', id: 'p-insights' },
        audience: { kind: 'link', token: '' },
        tier: 'propose',
        note: 'Public readout preview for external reviewers.',
      },
      tenantId,
    )
    assert.ok(projectGrant && typeof projectGrant === 'object' && projectGrant.audience.kind === 'link')

    const sessionGrant = store.createGrant(
      {
        subject: { kind: 'session', id: session.id },
        audience: { kind: 'link', token: '' },
        tier: 'comment',
      },
      tenantId,
    )
    assert.ok(sessionGrant && typeof sessionGrant === 'object' && sessionGrant.audience.kind === 'link')

    const artifactGrant = store.createGrant(
      {
        subject: { kind: 'artifact', id: 'a1' },
        audience: { kind: 'link', token: '' },
        tier: 'view',
      },
      tenantId,
    )
    assert.ok(artifactGrant && typeof artifactGrant === 'object' && artifactGrant.audience.kind === 'link')

    const scheduleId = store.listSchedules(tenantId)[0]!.id
    const scheduleGrant = store.createGrant(
      {
        subject: { kind: 'schedule', id: scheduleId },
        audience: { kind: 'link', token: '' },
        tier: 'view',
      },
      tenantId,
    )
    assert.ok(scheduleGrant && typeof scheduleGrant === 'object' && scheduleGrant.audience.kind === 'link')

    const discGrant = store.createGrant(
      {
        subject: { kind: 'discussion', id: 'disc-seed-1' },
        audience: { kind: 'link', token: '' },
        tier: 'comment',
      },
      'tenant-beta',
    )
    assert.ok(discGrant && typeof discGrant === 'object' && discGrant.audience.kind === 'link')

    events.length = 0

    // 1. Project view — private unshared Artifacts inside the Project must NOT leak anonymously.
    const privateArt = store.createArtifact(
      {
        name: 'Confidential Board Compensation Memo',
        kind: 'doc',
        projectId: 'p-insights',
        body: 'Private',
      },
      tenantId,
      artifactCreationId(tenantId, randomUUID()),
    )
    assert.ok(privateArt && typeof privateArt === 'object')
    events.length = 0
    const projView = store.anonymousSharedLinkView(projectGrant.audience.token)
    assert.ok(projView)
    assert.equal(projView.kindLabel, 'Project')
    assert.equal(projView.tier, 'view', 'anonymous link projection is always clamped to view tier')
    assert.equal(projView.grantedBy, 'Ada Lovelace')
    assert.equal(projView.note, 'Public readout preview for external reviewers.')
    assert.ok(projView.summary && projView.excerpts && projView.excerpts.length <= 5)
    assert.doesNotMatch(
      JSON.stringify(projView),
      /Confidential Board Compensation Memo/,
      'private unshared Artifacts in a shared Project are never disclosed anonymously',
    )
    assert.ok(
      projView.excerpts.some((line) => line.startsWith('Artifact: ')),
      'explicitly link-shared Project Artifacts (a1) still appear in Project preview',
    )

    // 2. Conversation view strips internal tenant-* IDs, br_live_* secrets, and /shared/* capability paths!
    const sessView = store.anonymousSharedLinkView(sessionGrant.audience.token)
    assert.ok(sessView)
    assert.equal(sessView.kindLabel, 'Conversation')
    assert.equal(sessView.tier, 'view')
    const serializedSess = JSON.stringify(sessView)
    assert.doesNotMatch(serializedSess, /tenant-acme/i)
    assert.doesNotMatch(serializedSess, /br_live_secret123456/)
    assert.doesNotMatch(serializedSess, /AbCdEfGhIjKlMnOpQrStUv/)
    assert.ok(sessView.excerpts?.some((line) => line.includes('Milestones are green')))

    // 3. Artifact, Routine, and Discussion views
    const artView = store.anonymousSharedLinkView(artifactGrant.audience.token)
    assert.ok(artView)
    assert.equal(artView.kindLabel, 'Artifact')
    assert.ok((artView.excerpts?.length ?? 0) > 0 && (artView.excerpts?.length ?? 0) <= 5)

    const schedView = store.anonymousSharedLinkView(scheduleGrant.audience.token)
    assert.ok(schedView)
    assert.equal(schedView.kindLabel, 'Routine')

    const discView = store.anonymousSharedLinkView(discGrant.audience.token)
    assert.ok(discView)
    assert.equal(discView.kindLabel, 'Discussion')
    assert.ok((discView.excerpts?.length ?? 0) >= 1)

    // 4. Stateless check: zero events emitted, and Grace still has NOT redeemed the link grant!
    assert.equal(events.length, 0, 'anonymousSharedLinkView emits zero events')
    assert.equal(store.grantedTier({ kind: 'session', id: session.id }, 'tenant-beta'), undefined)

    // 5. Revoking the grant or deleting the underlying subject immediately returns undefined!
    store.revokeGrant(projectGrant.id, tenantId)
    assert.equal(store.anonymousSharedLinkView(projectGrant.audience.token), undefined)

    store.removeSession(session.id)
    assert.equal(store.anonymousSharedLinkView(sessionGrant.audience.token), undefined)
    assert.equal(store.anonymousSharedLinkView('nonexistent-token'), undefined)
    assert.equal(store.anonymousSharedLinkView(''), undefined)
  } finally {
    unsub()
    store.removeSession(session.id)
  }
})
