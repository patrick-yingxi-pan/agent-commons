import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'

import { artifactCreationId } from '../artifactCreationIdentity.ts'
import { accounts } from '../accounts.ts'
import { sessionSetCookie, signSession } from '../auth.ts'
import { ALL_ARTIFACTS as SEED_ARTIFACTS_EXPORT, PROJECTS as SEED_PROJECTS_EXPORT, SCHEDULED_TASKS as SEED_SCHEDULES_EXPORT } from '../data/cowork.ts'
import { ProviderProbeError } from '../data/providers.ts'
import { SAVED_CONTEXTS as SEED_SAVED_CONTEXTS_EXPORT } from '../data/savedContexts.ts'
import { SESSIONS as SEED_SESSIONS_EXPORT } from '../data/sessions.ts'
import { providerCreationId } from '../providerCreationIdentity.ts'
import { buildRouter } from '../routes/index.ts'
import { scheduleCreationId } from '../scheduleCreationIdentity.ts'
import { cleanFirstBootState, configureScheduleExecutor, reconcileSeedTenancy, recoverBellActors, recoverDmParties, recoverSeedBellActors, refreshStoredNames, store } from './index.ts'
import { A2A_PEERS, mcpActivityAuthorities, mcpInputFlows, rehydrate, retiredProviderCreationIds, snapshot } from './kernel.ts'

function authHeaders(userId: string, tenantId: string): Record<string, string> {
  const cookiePair = sessionSetCookie(signSession({ userId, tenantId, iat: Date.now() })).split(';')[0]!
  return { cookie: cookiePair }
}

async function invokeRouter(
  router: ReturnType<typeof buildRouter>,
  method: string,
  pathAndQuery: string,
  opts: { headers?: Record<string, string>; body?: unknown } = {},
): Promise<{ status: number; json: unknown }> {
  const srv = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const handled = await router.handle(req, res, url)
    if (!handled && !res.writableEnded) {
      res.writeHead(404, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: { type: 'not_found', message: 'unhandled' } }))
    }
  })
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve))
  const addr = srv.address() as { port: number }
  try {
    const headers: Record<string, string> = { ...(opts.headers ?? {}) }
    let payload: string | undefined
    if (opts.body !== undefined) {
      headers['content-type'] ??= 'application/json'
      payload = JSON.stringify(opts.body)
    }
    const resp = await fetch(`http://127.0.0.1:${addr.port}${pathAndQuery}`, {
      method,
      headers,
      body: payload,
    })
    const text = await resp.text()
    let json: unknown = text
    try {
      json = JSON.parse(text)
    } catch {
      /* keep raw text */
    }
    return { status: resp.status, json }
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()))
  }
}

describe('Wave 3B: Store Modularization, Tombstones, Seed Immutability, Orgs v2 & Confined Live Git', () => {
  it('1. modularizes server/store/index.ts (< 3,000 lines) while preserving full store surface and this-binding fidelity', () => {
    const storeIndexPath = join(process.cwd(), 'server/store/index.ts')
    const indexLines = readFileSync(storeIndexPath, 'utf8').split('\n').length
    assert.ok(
      indexLines < 3_000,
      `Expected server/store/index.ts to be < 3,000 lines after domain extraction, got ${indexLines}`,
    )

    const expectedModules = [
      'server/store/kernel.ts',
      'server/store/gitStatusReader.ts',
      'server/store/fsAndBridgesSlice.ts',
      'server/store/sessionsAndContextsSlice.ts',
      'server/store/cognitionSlice.ts',
      'server/store/artifactsAndProjectsSlice.ts',
      'server/store/socialSlice.ts',
      'server/store/coordinationSlice.ts',
      'server/store/schedulesAndUsageSlice.ts',
    ]
    for (const rel of expectedModules) {
      assert.equal(existsSync(join(process.cwd(), rel)), true, `Expected extracted module ${rel} to exist`)
    }

    const keys = Object.keys(store)
    assert.ok(keys.length >= 384, `Expected >= 384 properties/methods on composed store, got ${keys.length}`)

    // Verify top-level helper exports remain intact
    assert.equal(typeof configureScheduleExecutor, 'function')
    assert.equal(typeof recoverDmParties, 'function')
    assert.equal(typeof recoverBellActors, 'function')
    assert.equal(typeof recoverSeedBellActors, 'function')
    assert.equal(typeof refreshStoredNames, 'function')
    assert.equal(typeof reconcileSeedTenancy, 'function')
    assert.equal(typeof cleanFirstBootState, 'function')

    // Verify `this`-binding fidelity when invoked on a derived receiver
    const customReceiver = Object.create(store) as typeof store
    let intercepted = false
    customReceiver.capabilities = () => {
      intercepted = true
      return store.capabilities()
    }
    const localFs = customReceiver.can('localFs')
    assert.equal(typeof localFs, 'boolean')
    assert.equal(intercepted, true, 'Slice methods must respect dynamic receiver `this` binding')
  })

  it('2. P2-5: retiredProviderCreationIds blocks deleted provider resurrection across retries and snapshot rehydrate', async () => {
    const baseline = snapshot()
    try {
      const tenantId = 'tenant-acme'
      const idemKey = `prov-tombstone-${Date.now()}`
      const logicalId = providerCreationId(tenantId, idemKey)

      const adaAuth = authHeaders('user-ada', tenantId)
      const router1 = buildRouter()
      const created = await invokeRouter(router1, 'POST', '/providers', {
        headers: { ...adaAuth, 'idempotency-key': idemKey },
        body: {
          kind: 'session',
          label: 'Ephemeral Relay Provider',
          modelFamily: 'claude',
          effortLevels: ['Medium'],
        },
      })
      assert.equal(created.status, 200)
      const createdBody = created.json as { id: string }
      assert.equal(createdBody.id, logicalId)

      // Delete the provider
      const deleted = await invokeRouter(router1, 'DELETE', `/providers/${encodeURIComponent(logicalId)}`, {
        headers: adaAuth,
      })
      assert.equal(deleted.status, 200)
      assert.equal(store.getProviderCreation(logicalId, tenantId), 'retired')
      assert.equal(retiredProviderCreationIds.has(logicalId), true)

      // Retry POST /providers with the SAME Idempotency-Key on a fresh router (response cache cleared)
      const router2 = buildRouter()
      const retried = await invokeRouter(router2, 'POST', '/providers', {
        headers: { ...adaAuth, 'idempotency-key': idemKey },
        body: {
          kind: 'session',
          label: 'Ephemeral Relay Provider',
          modelFamily: 'claude',
          effortLevels: ['Medium'],
        },
      })
      assert.equal(retried.status, 400, 'Retrying a deleted keyed provider registration must be rejected, never 200/500')
      assert.equal(store.listProviders(tenantId).find((p) => p.id === logicalId), undefined)

      // Direct store.createProvider call with the retired logicalId must also throw ProviderProbeError
      assert.throws(
        () =>
          store.createProvider(
            { label: 'Resurrect Attempt', modelFamily: 'claude', effortLevels: ['Medium'] },
            {},
            tenantId,
            { logicalId },
          ),
        ProviderProbeError,
      )

      // Snapshot & rehydrate preserves retiredProviderCreationIds
      const saved = snapshot()
      assert.ok(saved.retiredProviderCreationIds?.includes(logicalId))
      retiredProviderCreationIds.clear()
      rehydrate(saved)
      assert.equal(retiredProviderCreationIds.has(logicalId), true)
      assert.equal(store.getProviderCreation(logicalId, tenantId), 'retired')

      // Legacy snapshot omitting retiredProviderCreationIds defaults cleanly to []
      const legacySnapshot = { ...saved }
      delete legacySnapshot.retiredProviderCreationIds
      rehydrate(legacySnapshot)
      assert.equal(retiredProviderCreationIds.size, 0)
    } finally {
      rehydrate(baseline)
    }
  })

  it('3. P2-1: runtime store mutations never mutate imported platform seed objects in server/data/*.ts', () => {
    const baseline = snapshot()
    const frozenSessions = structuredClone(SEED_SESSIONS_EXPORT)
    const frozenProjects = structuredClone(SEED_PROJECTS_EXPORT)
    const frozenArtifacts = structuredClone(SEED_ARTIFACTS_EXPORT)
    const frozenSchedules = structuredClone(SEED_SCHEDULES_EXPORT)
    const frozenSavedContexts = structuredClone(SEED_SAVED_CONTEXTS_EXPORT)

    try {
      const firstSessionId = SEED_SESSIONS_EXPORT[0]!.id
      store.patchSession(firstSessionId, { title: 'Mutated Runtime Title', pinned: true })
      store.appendMessage(firstSessionId, {
        id: store.mintMessageId('user'),
        role: 'user',
        content: 'Runtime turn that must not touch server/data/sessions.ts',
      })

      const firstProjectId = SEED_PROJECTS_EXPORT[0]!.id
      store.setCommissionCap(firstProjectId, 7)
      store.setProjectDefaultRole(firstProjectId, 'reader')

      const firstArtifact = SEED_ARTIFACTS_EXPORT[0]!
      const liveArt = store.listArtifacts(store.defaultTenantId()).find((a) => a.id === firstArtifact.id)
      if (liveArt) {
        store.renameArtifact(firstArtifact.id, 'Renamed Runtime Doc', liveArt.metadataRevision ?? 0, store.defaultTenantId())
      }

      const firstScheduleId = SEED_SCHEDULES_EXPORT[0]!.id
      store.setScheduleEnabled(firstScheduleId, !SEED_SCHEDULES_EXPORT[0]!.enabled)

      const firstSavedContextId = SEED_SAVED_CONTEXTS_EXPORT[0]!.id
      store.setConnectorStatus(firstSavedContextId, 'disconnected', store.defaultTenantId())

      assert.deepEqual(SEED_SESSIONS_EXPORT, frozenSessions, 'SESSIONS export in server/data/sessions.ts must remain immutable')
      assert.deepEqual(SEED_PROJECTS_EXPORT, frozenProjects, 'PROJECTS export in server/data/cowork.ts must remain immutable')
      assert.deepEqual(SEED_ARTIFACTS_EXPORT, frozenArtifacts, 'ALL_ARTIFACTS export in server/data/cowork.ts must remain immutable')
      assert.deepEqual(SEED_SCHEDULES_EXPORT, frozenSchedules, 'SCHEDULED_TASKS export in server/data/cowork.ts must remain immutable')
      assert.deepEqual(SEED_SAVED_CONTEXTS_EXPORT, frozenSavedContexts, 'SAVED_CONTEXTS export in server/data/savedContexts.ts must remain immutable')
    } finally {
      rehydrate(baseline)
    }
  })

  it('4. A1-3: createGrant rejects unknown/malformed audience.kind and A2A_PEERS enforces tenant isolation', () => {
    const baseline = snapshot()
    try {
      const subject = { kind: 'project' as const, id: 'p-insights' }

      assert.equal(
        store.createGrant(
          { subject, audience: { kind: 'everyone', orgId: 'tenant-beta' } as unknown as never, tier: 'view' },
          'tenant-acme',
        ),
        'invalid',
      )
      assert.equal(
        store.createGrant(
          { subject, audience: { kind: 'public' } as unknown as never, tier: 'view' },
          'tenant-acme',
        ),
        'invalid',
      )
      assert.equal(
        store.createGrant(
          { subject, audience: { kind: 'principal', principalId: '   ' }, tier: 'view' },
          'tenant-acme',
        ),
        'invalid',
      )
      assert.equal(
        store.createGrant(
          { subject, audience: null as unknown as never, tier: 'view' },
          'tenant-acme',
        ),
        'invalid',
      )
      assert.equal(
        store.createGrant(
          {
            subject,
            audience: { kind: 'principal', principalId: 'tenant-beta', extra: true } as unknown as never,
            tier: 'view',
          },
          'tenant-acme',
        ),
        'invalid',
      )

      // Tenant-scoped A2A_PEERS
      const acmeMinted = store.createA2aPeer('Acme Peer', 'tenant-acme')
      const betaMinted = store.createA2aPeer('Beta Peer', 'tenant-beta')
      // Inject one unstamped seeded peer to verify seedVisibleTo fallback
      A2A_PEERS.set('peer-seed-demo', {
        id: 'peer-seed-demo',
        name: 'Flagship Seed Peer',
        createdAt: Date.now(),
        secretHint: 'seed…0000',
        tokenHash: '0'.repeat(64),
      })

      // Public wire face never exposes tenantId or tokenHash
      assert.equal('tenantId' in acmeMinted.peer, false)
      assert.equal('tokenHash' in acmeMinted.peer, false)

      const acmeList = store.listA2aPeers('tenant-acme').map((p) => p.id)
      assert.equal(acmeList.includes(acmeMinted.peer.id), true)
      assert.equal(acmeList.includes('peer-seed-demo'), true, 'Unstamped seed peer is visible to flagship tenant')
      assert.equal(acmeList.includes(betaMinted.peer.id), false, 'Foreign runtime peer must be hidden')

      const betaList = store.listA2aPeers('tenant-beta').map((p) => p.id)
      assert.equal(betaList.includes(betaMinted.peer.id), true)
      assert.equal(betaList.includes(acmeMinted.peer.id), false)
      assert.equal(betaList.includes('peer-seed-demo'), false, 'Unstamped seed peer must be hidden from non-flagship tenant')

      assert.equal(store.getA2aPeer(acmeMinted.peer.id, 'tenant-acme')?.name, 'Acme Peer')
      assert.equal(store.getA2aPeer(acmeMinted.peer.id, 'tenant-beta'), undefined)
      assert.equal(store.deleteA2aPeer(acmeMinted.peer.id, 'tenant-beta'), false)
      assert.equal(store.deleteA2aPeer(acmeMinted.peer.id, 'tenant-acme'), true)
    } finally {
      rehydrate(baseline)
    }
  })

  it('5. cleanFirstBootState clears imageAssets, mcpActivityAuthorities, mcpInputFlows, and retiredProviderCreationIds', () => {
    const baseline = snapshot()
    try {
      // 1x1 transparent PNG
      const pngBase64 =
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
      const asset = store.putImageAsset('tenant-acme', {
        mimeType: 'image/png',
        width: 1,
        height: 1,
        data: pngBase64,
        byteLength: Buffer.from(pngBase64, 'base64').byteLength,
      })
      assert.ok(store.imageAssetForTenant(asset.id, 'tenant-acme'))

      const createdProv = store.createProvider(
        { label: 'Temp Clean Test', modelFamily: 'claude', effortLevels: ['Low'] },
        {},
        'tenant-acme',
        { logicalId: providerCreationId('tenant-acme', 'clean-boot-key') },
      )
      store.deleteProvider(createdProv.id)
      assert.equal(retiredProviderCreationIds.has(createdProv.id), true)

      mcpActivityAuthorities.set('["s-1","act-1"]', {
        sessionId: 's-1',
        activityId: 'act-1',
        tenantId: 'tenant-acme',
        ownerUserId: 'user-ada',
        connectionId: 'mcp-ext-1',
      })
      mcpInputFlows.set('s-1:dec-1', {
        version: 1,
        sessionId: 's-1',
        messageId: 'm-1',
        activityId: 'act-1',
        decisionId: 'dec-1',
        tenantId: 'tenant-acme',
        ownerUserId: 'user-ada',
        bindingHash: '0'.repeat(64),
        round: 1,
        updatedAt: Date.now(),
        expiresAt: Date.now() + 60_000,
        status: 'awaiting-input',
        form: { message: 'Enter token', fields: [] },
        receipts: [],
      } as unknown as never)

      const clean = cleanFirstBootState()
      assert.deepEqual(clean.imageAssets, [])
      assert.deepEqual(clean.mcpActivityAuthorities, [])
      assert.deepEqual(clean.mcpInputFlows, [])
      assert.deepEqual(clean.retiredProviderCreationIds, [])

      assert.equal(store.imageAssetForTenant(asset.id, 'tenant-acme'), undefined)
      assert.equal(mcpActivityAuthorities.size, 0)
      assert.equal(mcpInputFlows.size, 0)
      assert.equal(retiredProviderCreationIds.size, 0)
    } finally {
      rehydrate(baseline)
    }
  })

  it('6. FWD-6 Orgs v2: admin write authority, org rename/delete, member role & leave/remove, and multi-resource ownerTenantId', async () => {
    const baseline = snapshot()
    try {
      const router = buildRouter()
      const adaHeaders = authHeaders('user-ada', 'tenant-acme')
      const graceHeaders = authHeaders('user-grace', 'tenant-beta')
      const mayaHeaders = authHeaders('user-maya', 'tenant-growthworks')
      const omarHeaders = authHeaders('user-omar', 'tenant-harbor')

      // Ada founds an organization
      const founded = await invokeRouter(router, 'POST', '/orgs', {
        headers: adaHeaders,
        body: { name: 'Commons Guild' },
      })
      assert.equal(founded.status, 201)
      const orgId = (founded.json as { id: string }).id

      // Sole owner cannot leave the organization
      const soleOwnerLeave = await invokeRouter(router, 'DELETE', `/orgs/${orgId}/members/user-ada`, {
        headers: adaHeaders,
      })
      assert.equal(soleOwnerLeave.status, 409)

      // Ada invites Grace and Maya; both accept
      const invGrace = await invokeRouter(router, 'POST', `/orgs/${orgId}/invites`, {
        headers: adaHeaders,
        body: { email: 'grace@acme.example' },
      })
      assert.equal(invGrace.status, 201)
      const invGraceId = (invGrace.json as { id: string }).id
      assert.equal(
        (await invokeRouter(router, 'POST', `/me/invites/${invGraceId}/accept`, { headers: graceHeaders })).status,
        200,
      )

      const invMaya = await invokeRouter(router, 'POST', `/orgs/${orgId}/invites`, {
        headers: adaHeaders,
        body: { email: 'maya@growthworks.example' },
      })
      assert.equal(invMaya.status, 201)
      const invMayaId = (invMaya.json as { id: string }).id
      assert.equal(
        (await invokeRouter(router, 'POST', `/me/invites/${invMayaId}/accept`, { headers: mayaHeaders })).status,
        200,
      )

      // Ada promotes Grace to 'admin'
      const promoteGrace = await invokeRouter(router, 'PATCH', `/orgs/${orgId}/members/user-grace`, {
        headers: adaHeaders,
        body: { role: 'admin' },
      })
      assert.equal(promoteGrace.status, 200)
      assert.equal((promoteGrace.json as { role: string }).role, 'admin')

      // Admin cannot change roles or demote owner; owner cannot have role mutated via member endpoint
      assert.equal(
        (
          await invokeRouter(router, 'PATCH', `/orgs/${orgId}/members/user-maya`, {
            headers: graceHeaders,
            body: { role: 'admin' },
          })
        ).status,
        403,
      )
      assert.equal(
        (
          await invokeRouter(router, 'PATCH', `/orgs/${orgId}/members/user-ada`, {
            headers: adaHeaders,
            body: { role: 'admin' },
          })
        ).status,
        409,
      )

      // Admin CAN rename org and issue/list/revoke invites; read-only member CANNOT; outsider 404s
      assert.equal(
        (await invokeRouter(router, 'PATCH', `/orgs/${orgId}`, { headers: mayaHeaders, body: { name: 'Nope' } }))
          .status,
        403,
      )
      assert.equal(
        (await invokeRouter(router, 'PATCH', `/orgs/${orgId}`, { headers: omarHeaders, body: { name: 'Nope' } }))
          .status,
        404,
      )
      const renamed = await invokeRouter(router, 'PATCH', `/orgs/${orgId}`, {
        headers: graceHeaders,
        body: { name: 'Commons Guild v2' },
      })
      assert.equal(renamed.status, 200)
      assert.equal((renamed.json as { name: string }).name, 'Commons Guild v2')

      const adminInvite = await invokeRouter(router, 'POST', `/orgs/${orgId}/invites`, {
        headers: graceHeaders,
        body: { email: 'noor@northlight.example' },
      })
      assert.equal(adminInvite.status, 201)
      const adminInviteId = (adminInvite.json as { id: string }).id
      assert.equal((await invokeRouter(router, 'GET', `/orgs/${orgId}/invites`, { headers: graceHeaders })).status, 200)
      assert.equal(
        (await invokeRouter(router, 'DELETE', `/orgs/${orgId}/invites/${adminInviteId}`, { headers: graceHeaders }))
          .status,
        200,
      )

      // Multi-resource ownerTenantId on POST /artifacts
      const artKey = `org-art-${Date.now()}`
      const memberArtAttempt = await invokeRouter(router, 'POST', '/artifacts', {
        headers: { ...mayaHeaders, 'idempotency-key': `${artKey}-maya` },
        body: { name: 'Member Blocked Doc', kind: 'doc', body: 'Hello', ownerTenantId: orgId },
      })
      assert.equal(memberArtAttempt.status, 403)

      const outsiderArtAttempt = await invokeRouter(router, 'POST', '/artifacts', {
        headers: { ...omarHeaders, 'idempotency-key': `${artKey}-omar` },
        body: { name: 'Outsider Blocked Doc', kind: 'doc', body: 'Hello', ownerTenantId: orgId },
      })
      assert.equal(outsiderArtAttempt.status, 404)

      const adminArt = await invokeRouter(router, 'POST', '/artifacts', {
        headers: { ...graceHeaders, 'idempotency-key': artKey },
        body: { name: 'Guild Charter', kind: 'doc', body: 'Charter v1', ownerTenantId: orgId },
      })
      assert.ok(adminArt.status === 200 || adminArt.status === 201)
      const createdArtifactId = artifactCreationId('tenant-beta', artKey)
      const adaViewArt = store.listArtifacts('tenant-acme').find((a) => a.id === createdArtifactId)
      const graceViewArt = store.listArtifacts('tenant-beta').find((a) => a.id === createdArtifactId)
      const mayaViewArt = store.listArtifacts('tenant-growthworks').find((a) => a.id === createdArtifactId)
      const omarViewArt = store.listArtifacts('tenant-harbor').find((a) => a.id === createdArtifactId)
      assert.equal(adaViewArt?.own, true)
      assert.equal(graceViewArt?.own, true)
      assert.equal(mayaViewArt?.own, false, 'Org member reads org-owned artifact with own: false')
      assert.equal(omarViewArt, undefined)

      // Multi-resource ownerTenantId on POST /schedules
      const seedExample = SEED_SCHEDULES_EXPORT[0]!
      const schedSeed = {
        name: 'Guild Weekly Digest',
        cadence: seedExample.cadence,
        timezone: 'UTC',
        trigger: seedExample.trigger,
        prompt: seedExample.prompt,
        steps: seedExample.steps,
        delivery: seedExample.delivery,
        enabled: false,
        next: 'Paused',
        runs: [],
      }
      assert.equal(
        (
          await invokeRouter(router, 'POST', '/schedules', {
            headers: mayaHeaders,
            body: { seed: schedSeed, ownerTenantId: orgId },
          })
        ).status,
        403,
      )
      assert.equal(
        (
          await invokeRouter(router, 'POST', '/schedules', {
            headers: omarHeaders,
            body: { seed: schedSeed, ownerTenantId: orgId },
          })
        ).status,
        404,
      )
      const schedKey = `org-sched-${Date.now()}`
      const adminSched = await invokeRouter(router, 'POST', '/schedules', {
        headers: { ...graceHeaders, 'idempotency-key': schedKey },
        body: { seed: schedSeed, ownerTenantId: orgId },
      })
      assert.ok(adminSched.status === 200 || adminSched.status === 201)
      const createdSchedId = scheduleCreationId('tenant-beta', schedKey)
      assert.equal(store.listSchedules('tenant-acme').find((s) => s.id === createdSchedId)?.own, true)
      assert.equal(store.listSchedules('tenant-beta').find((s) => s.id === createdSchedId)?.own, true)
      assert.equal(store.listSchedules('tenant-growthworks').find((s) => s.id === createdSchedId)?.own, false)
      assert.equal(store.listSchedules('tenant-harbor').find((s) => s.id === createdSchedId), undefined)

      // Member removal & leave rules: admin cannot remove owner, admin CAN remove member, admin CAN self-leave
      assert.equal(
        (await invokeRouter(router, 'DELETE', `/orgs/${orgId}/members/user-ada`, { headers: graceHeaders })).status,
        403,
      )
      assert.equal(
        (await invokeRouter(router, 'DELETE', `/orgs/${orgId}/members/user-maya`, { headers: graceHeaders })).status,
        200,
      )
      assert.equal(accounts.seatIn('tenant-growthworks', orgId), undefined)

      // Admin cannot delete the organization
      assert.equal((await invokeRouter(router, 'DELETE', `/orgs/${orgId}`, { headers: graceHeaders })).status, 403)

      // Admin self-leaves
      assert.equal(
        (await invokeRouter(router, 'DELETE', `/orgs/${orgId}/members/user-grace`, { headers: graceHeaders })).status,
        200,
      )
      assert.equal(accounts.seatIn('tenant-beta', orgId), undefined)

      // Owner deletes the organization
      assert.equal((await invokeRouter(router, 'DELETE', `/orgs/${orgId}`, { headers: adaHeaders })).status, 200)
      assert.equal(accounts.tenants.has(orgId), false)
    } finally {
      rehydrate(baseline)
    }
  })

  it('7. GET /fs/git-status reads live Git branch/files/diff under allowed root and rejects traversal, symlinks & cross-tenant Bridges', async () => {
    const baseline = snapshot()
    const tempCloud = realpathSync(mkdtempSync(join(tmpdir(), 'ac-wave3-git-')))
    const outsideDir = realpathSync(mkdtempSync(join(tmpdir(), 'ac-wave3-outside-')))
    const prevCloudEnv = process.env.CONTEXT_CLOUD_ROOT
    process.env.CONTEXT_CLOUD_ROOT = tempCloud

    try {
      const repoDir = join(tempCloud, 'live-repo')
      const plainDir = join(tempCloud, 'plain-folder')
      mkdirSync(join(repoDir, 'src'), { recursive: true })
      mkdirSync(plainDir, { recursive: true })
      writeFileSync(join(plainDir, 'notes.txt'), 'not a git repo\n')

      execFileSync('git', ['init', '-b', 'wave3/live-branch', repoDir])
      execFileSync('git', ['-C', repoDir, 'config', 'user.email', 'ada@acme.example'])
      execFileSync('git', ['-C', repoDir, 'config', 'user.name', 'Ada Lovelace'])
      writeFileSync(join(repoDir, 'README.md'), '# Agent Commons\nBaseline line\n')
      writeFileSync(join(repoDir, 'src/app.ts'), 'export const count = 1\n')
      execFileSync('git', ['-C', repoDir, 'add', '.'])
      execFileSync('git', ['-C', repoDir, 'commit', '-m', 'Initial commit'])

      // Mutate working tree: modify src/app.ts and add src/extra.ts
      writeFileSync(join(repoDir, 'src/app.ts'), 'export const count = 2\n')
      writeFileSync(join(repoDir, 'src/extra.ts'), 'export const extra = true\n')

      // Create a symlink inside tempCloud pointing outside tempCloud
      writeFileSync(join(outsideDir, 'secret.txt'), 'top-secret')
      symlinkSync(outsideDir, join(tempCloud, 'escape-link'))

      const router = buildRouter()
      const adaHeaders = authHeaders('user-ada', 'tenant-acme')
      const graceHeaders = authHeaders('user-grace', 'tenant-beta')

      const liveRes = await invokeRouter(router, 'GET', '/fs/git-status?source=cloud&path=live-repo', {
        headers: adaHeaders,
      })
      assert.equal(liveRes.status, 200)
      const gitStatus = liveRes.json as {
        live: boolean
        branch?: string
        files?: Array<{ path: string; status: string }>
        diff?: Array<{ kind: string; text: string }>
      }
      assert.equal(gitStatus.live, true)
      assert.equal(gitStatus.branch, 'wave3/live-branch')
      assert.deepEqual(gitStatus.files, [
        { path: 'README.md', status: 'unchanged' },
        { path: 'src/app.ts', status: 'modified' },
        { path: 'src/extra.ts', status: 'added' },
      ])
      assert.ok(gitStatus.diff?.some((line) => line.kind === 'del' && line.text === 'export const count = 1'))
      assert.ok(gitStatus.diff?.some((line) => line.kind === 'add' && line.text === 'export const count = 2'))
      assert.ok(gitStatus.diff?.some((line) => line.kind === 'add' && line.text === 'export const extra = true'))

      // Non-git folder returns { live: false } cleanly (never 500)
      const nonGitRes = await invokeRouter(router, 'GET', '/fs/git-status?source=cloud&path=plain-folder', {
        headers: adaHeaders,
      })
      assert.equal(nonGitRes.status, 200)
      assert.deepEqual(nonGitRes.json, { live: false })

      // Path traversal and escaping symlinks are rejected with 400 bad_request
      const traversalRes = await invokeRouter(router, 'GET', '/fs/git-status?source=cloud&path=../outside', {
        headers: adaHeaders,
      })
      assert.equal(traversalRes.status, 400)

      const symlinkRes = await invokeRouter(router, 'GET', '/fs/git-status?source=cloud&path=escape-link', {
        headers: adaHeaders,
      })
      assert.equal(symlinkRes.status, 400)

      // Cross-tenant Bridge source is rejected with 404 not_found
      const adaBridge = store.createBridge(
        'tenant-acme',
        { label: 'Ada Private Bridge' },
        { ownerUserId: 'user-ada', serverOrigin: 'http://127.0.0.1:8787' },
      )
      const crossTenantRes = await invokeRouter(
        router,
        'GET',
        `/fs/git-status?source=${encodeURIComponent(`bridge:${adaBridge.bridge.id}`)}&path=live-repo`,
        { headers: graceHeaders },
      )
      assert.equal(crossTenantRes.status, 404)
    } finally {
      if (prevCloudEnv === undefined) delete process.env.CONTEXT_CLOUD_ROOT
      else process.env.CONTEXT_CLOUD_ROOT = prevCloudEnv
      rmSync(tempCloud, { recursive: true, force: true })
      rmSync(outsideDir, { recursive: true, force: true })
      rehydrate(baseline)
    }
  })
})
