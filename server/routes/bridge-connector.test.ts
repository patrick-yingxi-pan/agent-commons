/** Downloadable Bridge daemon (`GET /bridge-connector` & `GET /bridge-connector/setup`):
 *  verifies that the served type-stripped bytes execute directly under plain
 *  `node` against a live local HTTP server, advertise confined `filesystem` +
 *  detected `.git` `repo` offerings, and execute a real `fs.read` command end-to-end. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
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

  // Dispatch a real mediated `fs.read` over the outbound long-poll to the spawned process!
  const session = store.createSession('Daemon invoke test', 'tenant-daemon-test')
  store.attachContext(session.id, {
    id: 'ctx-edge',
    type: 'folder',
    label: 'my-edge-repo',
    scope: '~/my-edge-repo',
  })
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
