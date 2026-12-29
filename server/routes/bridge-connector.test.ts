/** Downloadable Bridge daemon (`GET /bridge-connector` & `GET /bridge-connector/setup`):
 *  verifies that the served type-stripped bytes execute directly under plain
 *  `node` against a live local HTTP server, advertise confined `filesystem` +
 *  detected `.git` `repo` offerings, and execute a real `fs.read` command end-to-end. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { API_BASE_PATH } from '../../contract/index.ts'
import { buildRouter } from './index.ts'
import { store } from '../store/index.ts'
import { call, callRaw } from '../testkit/http.ts'

test('GET /bridge-connector serves type-stripped self-contained JS and GET /bridge-connector/setup serves the manual', async () => {
  const js = await callRaw('GET', '/bridge-connector')
  assert.equal(js.status, 200)
  assert.match(js.headers['content-type'] ?? '', /text\/javascript/)
  assert.match(js.headers['content-disposition'] ?? '', /attachment.*bridge-connector\.mjs/)
  assert.ok(!/^\s*import\s+type\b/m.test(js.body), 'type-only imports erased')
  assert.ok(!/^\s*interface\s/m.test(js.body), 'interfaces erased')
  assert.ok(js.body.includes('/bridges/poll'))
  assert.ok(js.body.includes('/bridges/reply'))

  const manual = await callRaw('GET', '/bridge-connector/setup')
  assert.equal(manual.status, 200)
  assert.match(manual.headers['content-type'] ?? '', /text\/markdown/)
  assert.match(manual.body, /bridge-connector/)
  assert.match(manual.body, /\/bridges\/poll/)
})

test('spawned served bridge-connector.mjs pairs over HTTP, advertises offerings, and executes a confined fs.read', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'agent-commons-bridge-daemon-'))
  const workRoot = join(dir, 'my-edge-repo')
  mkdirSync(join(workRoot, '.git'), { recursive: true })
  writeFileSync(join(workRoot, '.git', 'HEAD'), 'ref: refs/heads/feat/bridge\n')
  writeFileSync(join(workRoot, 'hello.txt'), 'real edge file bytes')

  const served = await callRaw('GET', '/bridge-connector')
  const scriptPath = join(dir, 'bridge-connector.mjs')
  writeFileSync(scriptPath, served.body, 'utf8')

  const router = buildRouter()
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    if (url.pathname.startsWith(API_BASE_PATH)) {
      url.pathname = url.pathname.slice(API_BASE_PATH.length) || '/'
    }
    await router.handle(req, res, url)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  const addr = server.address() as { port: number }
  const origin = `http://127.0.0.1:${addr.port}`

  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()))
    rmSync(dir, { recursive: true, force: true })
  })

  // Pair a new Bridge in tenant-daemon-test.
  const tenantHeaders = { 'x-tenant-id': 'tenant-daemon-test' }
  const paired = await call('POST', '/bridges', { label: 'Spawned Edge Daemon' }, tenantHeaders)
  assert.equal(paired.status, 201)
  const bridgeId = paired.json.bridge.id
  const secret = paired.json.secret

  // Spawn plain `node bridge-connector.mjs` pointing at our temporary directory!
  const child = spawn(
    process.execPath,
    [scriptPath, '--root', workRoot, '--label', 'spawned-box', '--wait-ms', '4000'],
    {
      env: { ...process.env, BRIDGE_URL: origin, BRIDGE_SECRET: secret },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  )
  t.after(() => {
    if (!child.killed) child.kill('SIGTERM')
  })

  // Wait until the daemon's initial poll brings the Bridge online and advertises offerings.
  let onlineBridge: any = null
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const cur = store.getBridge(bridgeId, 'tenant-daemon-test')
    if (cur?.status === 'online' && cur.offerings.length >= 2) {
      onlineBridge = cur
      break
    }
    await new Promise((r) => setTimeout(r, 50))
  }
  assert.ok(onlineBridge, 'spawned daemon connected and advertised offerings')
  assert.equal(onlineBridge.host, 'spawned-box')
  assert.deepEqual(
    onlineBridge.offerings.map((o: any) => o.family).sort(),
    ['filesystem', 'repo'],
  )

  // Unprovisioned offerings fail closed at invoke time (`A3-1`) until explicitly provisioned.
  const session = store.createSession('Daemon invoke test', 'tenant-daemon-test')
  store.attachContext(session.id, {
    id: 'ctx-edge',
    type: 'folder',
    label: 'my-edge-repo',
    scope: '~/my-edge-repo',
  })
  const unprovisioned = await call(
    'POST',
    `/bridges/${bridgeId}/invoke`,
    {
      sessionId: session.id,
      contextId: 'ctx-edge',
      capability: 'fs.read',
      target: '~/my-edge-repo/hello.txt',
      commandId: 'cmd-daemon-unprovisioned',
    },
    tenantHeaders,
  )
  assert.equal(unprovisioned.status, 403)

  const provisioned = await call(
    'PATCH',
    `/bridges/${bridgeId}`,
    { provisions: [{ offeringId: 'host-fs', provisioned: true }] },
    tenantHeaders,
  )
  assert.equal(provisioned.status, 200)

  const invoked = await call(
    'POST',
    `/bridges/${bridgeId}/invoke`,
    {
      sessionId: session.id,
      contextId: 'ctx-edge',
      capability: 'fs.read',
      target: '~/my-edge-repo/hello.txt',
      commandId: 'cmd-daemon-e2e-read',
    },
    tenantHeaders,
  )
  assert.equal(invoked.status, 200)
  assert.equal(invoked.json.output.content, 'real edge file bytes')

  child.kill('SIGTERM')
})

test('spawned bridge-connector.mjs blocks symlink escapes, dotfiles, and traversal without leaking host paths', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'agent-commons-bridge-confinement-'))
  const workRoot = join(dir, 'confined-repo')
  mkdirSync(join(workRoot, '.git'), { recursive: true })
  writeFileSync(join(workRoot, '.git', 'HEAD'), 'ref: refs/heads/main\n')
  writeFileSync(join(workRoot, 'safe.txt'), 'confined safe payload')
  writeFileSync(join(workRoot, '.env'), 'TOP_SECRET_DOTFILE=1')
  const outsideSecret = join(dir, 'outside-secret.txt')
  writeFileSync(outsideSecret, 'OUTSIDE_HOST_SECRET')
  symlinkSync(outsideSecret, join(workRoot, 'evil-link.txt'))

  const served = await callRaw('GET', '/bridge-connector')
  const scriptPath = join(dir, 'bridge-connector.mjs')
  writeFileSync(scriptPath, served.body, 'utf8')

  const router = buildRouter()
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    if (url.pathname.startsWith(API_BASE_PATH)) {
      url.pathname = url.pathname.slice(API_BASE_PATH.length) || '/'
    }
    await router.handle(req, res, url)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  const addr = server.address() as { port: number }
  const origin = `http://127.0.0.1:${addr.port}`

  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()))
    rmSync(dir, { recursive: true, force: true })
  })

  const tenantHeaders = { 'x-tenant-id': 'tenant-confinement-test' }
  const paired = await call('POST', '/bridges', { label: 'Confined Daemon' }, tenantHeaders)
  assert.equal(paired.status, 201)
  const bridgeId = paired.json.bridge.id
  const secret = paired.json.secret

  const child = spawn(
    process.execPath,
    [scriptPath, '--root', workRoot, '--label', 'confined-box', '--wait-ms', '4000'],
    {
      env: { ...process.env, BRIDGE_URL: origin, BRIDGE_SECRET: secret },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  )
  t.after(() => {
    if (!child.killed) child.kill('SIGTERM')
  })

  for (let attempt = 0; attempt < 40; attempt += 1) {
    const cur = store.getBridge(bridgeId, 'tenant-confinement-test')
    if (cur?.status === 'online' && cur.offerings.length >= 1) break
    await new Promise((r) => setTimeout(r, 50))
  }
  assert.equal(
    (await call('PATCH', `/bridges/${bridgeId}`, { provisions: [{ offeringId: 'host-fs', provisioned: true }] }, tenantHeaders)).status,
    200,
  )

  const session = store.createSession('Confinement session', 'tenant-confinement-test')
  store.attachContext(session.id, {
    id: 'ctx-confined',
    type: 'folder',
    label: 'confined-repo',
    scope: '~/confined-repo',
  })

  // 1. Directory listing omits dotfiles (.env, .git) AND symlinks (evil-link.txt).
  const listed = await call(
    'POST',
    `/bridges/${bridgeId}/invoke`,
    {
      sessionId: session.id,
      contextId: 'ctx-confined',
      capability: 'fs.list',
      target: '~/confined-repo',
      commandId: 'cmd-list-confined',
    },
    tenantHeaders,
  )
  assert.equal(listed.status, 200)
  assert.deepEqual(
    listed.json.output.entries.map((e: { name: string }) => e.name),
    ['safe.txt'],
    'fs.list excludes dotfiles and symlinks',
  )

  // 2. Direct symlink read, dotfile read, and traversal read all fail closed without leaking bytes or physical root.
  for (const [idx, badTarget] of [
    '~/confined-repo/evil-link.txt',
    '~/confined-repo/.env',
    '~/confined-repo/.git/HEAD',
    '~/confined-repo/../outside-secret.txt',
  ].entries()) {
    const attemptRes = await call(
      'POST',
      `/bridges/${bridgeId}/invoke`,
      {
        sessionId: session.id,
        contextId: 'ctx-confined',
        capability: 'fs.read',
        target: badTarget,
        commandId: `cmd-bad-${idx}`,
      },
      tenantHeaders,
    )
    assert.notEqual(attemptRes.status, 200, `target '${badTarget}' must be refused`)
    const serialized = JSON.stringify(attemptRes.json)
    assert.equal(serialized.includes('OUTSIDE_HOST_SECRET'), false, 'never leaks outside target bytes')
    assert.equal(serialized.includes('TOP_SECRET_DOTFILE'), false, 'never leaks dotfile bytes')
    assert.equal(serialized.includes(dir), false, 'never leaks physical host tmpdir path')
  }

  child.kill('SIGTERM')
})

test('rotating a Bridge pairing secret evicts a live bridge-connector.mjs daemon and admits the rotated secret', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'agent-commons-bridge-rotate-'))
  const workRoot = join(dir, 'rotate-repo')
  mkdirSync(workRoot, { recursive: true })
  writeFileSync(join(workRoot, 'rotated.txt'), 'served after live secret rotation')

  const served = await callRaw('GET', '/bridge-connector')
  const scriptPath = join(dir, 'bridge-connector.mjs')
  writeFileSync(scriptPath, served.body, 'utf8')

  const router = buildRouter()
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    if (url.pathname.startsWith(API_BASE_PATH)) {
      url.pathname = url.pathname.slice(API_BASE_PATH.length) || '/'
    }
    await router.handle(req, res, url)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  const addr = server.address() as { port: number }
  const origin = `http://127.0.0.1:${addr.port}`

  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()))
    rmSync(dir, { recursive: true, force: true })
  })

  const tenantHeaders = { 'x-tenant-id': 'tenant-rotate-daemon-test' }
  const paired = await call('POST', '/bridges', { label: 'Rotatable Daemon' }, tenantHeaders)
  assert.equal(paired.status, 201)
  const bridgeId = paired.json.bridge.id
  const firstSecret = paired.json.secret

  const firstDaemon = spawn(
    process.execPath,
    [scriptPath, '--root', workRoot, '--label', 'first-daemon', '--wait-ms', '4000'],
    {
      env: { ...process.env, BRIDGE_URL: origin, BRIDGE_SECRET: firstSecret },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  )
  const firstExit = new Promise<number | null>((resolve) => firstDaemon.on('exit', (code) => resolve(code)))
  t.after(() => {
    if (!firstDaemon.killed) firstDaemon.kill('SIGTERM')
  })

  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (store.getBridge(bridgeId, 'tenant-rotate-daemon-test')?.status === 'online') break
    await new Promise((r) => setTimeout(r, 50))
  }
  assert.equal(store.getBridge(bridgeId, 'tenant-rotate-daemon-test')?.status, 'online')

  // Rotate secret while firstDaemon has a parked long-poll -> closes transient poller and rejects next poll with 403!
  const rotated = await call(
    'POST',
    `/bridges/${bridgeId}/rotate-secret`,
    { expectedSecretRevision: 0 },
    tenantHeaders,
  )
  assert.equal(rotated.status, 200)
  const secondSecret = rotated.json.secret
  assert.notEqual(secondSecret, firstSecret)

  const oldExitCode = await firstExit
  assert.equal(oldExitCode, 3, 'revoked daemon stops promptly with exit code 3 on 403')

  // Start replacement daemon with the rotated secret and verify end-to-end invocation succeeds.
  const secondDaemon = spawn(
    process.execPath,
    [scriptPath, '--root', workRoot, '--label', 'second-daemon', '--wait-ms', '4000'],
    {
      env: { ...process.env, BRIDGE_URL: origin, BRIDGE_SECRET: secondSecret },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  )
  t.after(() => {
    if (!secondDaemon.killed) secondDaemon.kill('SIGTERM')
  })

  for (let attempt = 0; attempt < 40; attempt += 1) {
    const cur = store.getBridge(bridgeId, 'tenant-rotate-daemon-test')
    if (cur?.status === 'online' && cur.host === 'second-daemon' && cur.offerings.length >= 1) break
    await new Promise((r) => setTimeout(r, 50))
  }
  assert.equal(store.getBridge(bridgeId, 'tenant-rotate-daemon-test')?.host, 'second-daemon')
  assert.equal(
    (await call('PATCH', `/bridges/${bridgeId}`, { provisions: [{ offeringId: 'host-fs', provisioned: true }] }, tenantHeaders)).status,
    200,
  )

  const session = store.createSession('Rotated invoke session', 'tenant-rotate-daemon-test')
  store.attachContext(session.id, {
    id: 'ctx-rotated',
    type: 'folder',
    label: 'rotate-repo',
    scope: '~/rotate-repo',
  })
  const invoked = await call(
    'POST',
    `/bridges/${bridgeId}/invoke`,
    {
      sessionId: session.id,
      contextId: 'ctx-rotated',
      capability: 'fs.read',
      target: '~/rotate-repo/rotated.txt',
      commandId: 'cmd-after-rotation',
    },
    tenantHeaders,
  )
  assert.equal(invoked.status, 200)
  assert.equal(invoked.json.output.content, 'served after live secret rotation')

  secondDaemon.kill('SIGTERM')
})
