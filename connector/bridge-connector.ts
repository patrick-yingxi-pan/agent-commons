/** ── The Bridge edge daemon (`GET /api/v1/bridge-connector`) ─────────────────
 *  Self-contained Node 18+ outbound rendezvous daemon for a paired Agent Commons
 *  Bridge. Uses ONLY `node:` built-ins + erased `import type` declarations so
 *  the backend can serve it type-stripped via `node:module.stripTypeScriptTypes`
 *  with zero build step and zero npm install on the user's machine.
 *
 *  Security posture:
 *   • Outbound-only long-poll (`POST /bridges/poll` → `POST /bridges/reply`)
 *     authenticated with `Authorization: Bearer br_live_…`. No inbound port opens.
 *   • Credentials and physical `--root` latch once at process startup — later
 *     commands cannot redirect the endpoint or escape `realpathSync(root)`.
 *   • Advertises confined `filesystem` (and detected `.git` `repo`) offerings;
 *     the workspace owner chooses in the UI which offerings to provision into
 *     Layer 2 (`Models`, `Contexts`, `FsSource`). */
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { hostname } from 'node:os'
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path'
import type {
  BridgeCapability,
  BridgeDaemonPollRequest,
  BridgeDaemonPollResponse,
  BridgeDaemonReplyRequest,
  BridgeOffering,
  BridgePendingCommand,
} from '../contract/bridges.ts'

interface LatchedConfig {
  readonly apiBase: string
  readonly secret: string
  readonly root: string
  readonly logicalScope: string
  readonly hostLabel: string
  readonly waitMs: number
  readonly once: boolean
}

interface ParsedArgs {
  url?: string
  secret?: string
  root?: string
  label?: string
  waitMs?: string
  once?: boolean
  help?: boolean
}

function parseArgs(argv: readonly string[]): ParsedArgs {
  const out: ParsedArgs = {}
  const takeValue = (idx: number): [string | undefined, number] => {
    const next = argv[idx + 1]
    if (next !== undefined && !next.startsWith('--')) return [next, idx + 1]
    return [undefined, idx]
  }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (!arg.startsWith('--')) continue
    switch (arg.slice(2)) {
      case 'once':
        out.once = true
        break
      case 'help':
        out.help = true
        break
      case 'url': {
        const [val, nextIdx] = takeValue(i)
        if (val !== undefined) out.url = val
        i = nextIdx
        break
      }
      case 'secret': {
        const [val, nextIdx] = takeValue(i)
        if (val !== undefined) out.secret = val
        i = nextIdx
        break
      }
      case 'root': {
        const [val, nextIdx] = takeValue(i)
        if (val !== undefined) out.root = val
        i = nextIdx
        break
      }
      case 'label': {
        const [val, nextIdx] = takeValue(i)
        if (val !== undefined) out.label = val
        i = nextIdx
        break
      }
      case 'wait-ms': {
        const [val, nextIdx] = takeValue(i)
        if (val !== undefined) out.waitMs = val
        i = nextIdx
        break
      }
      default:
        break
    }
  }
  return out
}

function normalizeApiBase(rawUrl: string): string {
  let trimmed = rawUrl.trim()
  while (trimmed.endsWith('/')) {
    trimmed = trimmed.slice(0, -1)
  }
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new Error('[bridge-connector] BRIDGE_URL must be a valid http:// or https:// URL.')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('[bridge-connector] BRIDGE_URL protocol must be http: or https:.')
  }
  return trimmed.endsWith('/api/v1') ? trimmed : `${trimmed}/api/v1`
}

function latchConfig(): LatchedConfig {
  const args = parseArgs(process.argv.slice(2))
  if (args.help) {
    process.stdout.write(
      'Usage: BRIDGE_URL=https://... BRIDGE_SECRET=br_live_... node bridge-connector.mjs [--root <dir>] [--label <host>] [--wait-ms <ms>] [--once]\n',
    )
    process.exit(0)
  }
  const rawUrl = args.url ?? process.env.BRIDGE_URL ?? 'http://127.0.0.1:8787'
  const secret = (args.secret ?? process.env.BRIDGE_SECRET)?.trim() ?? ''
  if (!secret) {
    process.stderr.write('[bridge-connector] Missing BRIDGE_SECRET (expected br_live_... pairing secret).\n')
    process.exit(2)
  }
  let apiBase: string
  try {
    apiBase = normalizeApiBase(rawUrl)
  } catch (err) {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`)
    process.exit(2)
  }
  const requestedRoot = args.root ?? process.env.BRIDGE_ROOT ?? process.cwd()
  const resolvedRoot = realpathSync(resolve(requestedRoot))
  if (!statSync(resolvedRoot).isDirectory()) {
    process.stderr.write(`[bridge-connector] --root '${resolvedRoot}' is not a directory.\n`)
    process.exit(2)
  }
  const folderName = basename(resolvedRoot) || 'workspace'
  const logicalScope = `~/${folderName}`
  const hostLabel =
    (args.label && args.label.trim()) ||
    process.env.BRIDGE_HOST?.trim() ||
    hostname() ||
    'paired-host'
  const rawWait = args.waitMs !== undefined ? Number(args.waitMs) : Number(process.env.BRIDGE_WAIT_MS ?? 15_000)
  const waitMs = Number.isFinite(rawWait) && rawWait >= 0 ? Math.min(25_000, Math.floor(rawWait)) : 15_000
  return Object.freeze({
    apiBase,
    secret,
    root: resolvedRoot,
    logicalScope,
    hostLabel: hostLabel.slice(0, 160),
    waitMs,
    once: args.once === true,
  })
}

function detectGitBranch(root: string): string | null {
  try {
    const headPath = join(root, '.git', 'HEAD')
    if (!existsSync(headPath)) return null
    const raw = readFileSync(headPath, 'utf8').trim()
    if (raw.startsWith('ref: refs/heads/')) return raw.slice('ref: refs/heads/'.length).trim() || 'HEAD'
    return raw.slice(0, 12) || 'HEAD'
  } catch {
    return null
  }
}

function buildAdvertisement(cfg: LatchedConfig): { offerings: BridgeOffering[]; capabilities: BridgeCapability[] } {
  const folderName = basename(cfg.root) || 'workspace'
  const offerings: BridgeOffering[] = [
    {
      offeringId: 'host-fs',
      family: 'filesystem',
      label: `${folderName} Files`,
      detail: `${cfg.logicalScope} · read-only confined host folder`,
      scopes: [cfg.logicalScope],
      monotonic: true,
      deliveryMode: 'live-and-snapshot',
      descriptor: {
        family: 'filesystem',
        rootLabel: cfg.logicalScope,
        writable: false,
      },
    },
  ]
  const branch = detectGitBranch(cfg.root)
  if (branch) {
    offerings.push({
      offeringId: 'host-repo',
      family: 'repo',
      label: folderName,
      detail: `${cfg.logicalScope} · branch ${branch}`,
      scopes: [cfg.logicalScope],
      monotonic: true,
      deliveryMode: 'snapshot',
      descriptor: {
        family: 'repo',
        branch,
        origin: 'local',
      },
    })
  }
  const capabilities: BridgeCapability[] = [
    { type: 'fs.list', scopes: [cfg.logicalScope] },
    { type: 'fs.read', scopes: [cfg.logicalScope] },
  ]
  return { offerings, capabilities }
}

class ConfinementError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ConfinementError'
  }
}

function resolveConfinedTarget(cfg: LatchedConfig, target: string): string {
  if (target.includes('\0') || target.includes('\\')) {
    throw new ConfinementError('Invalid characters in target path.')
  }
  let rel = ''
  if (target === cfg.logicalScope || target === '.' || target === '') {
    rel = ''
  } else if (target.startsWith(`${cfg.logicalScope}/`)) {
    rel = target.slice(cfg.logicalScope.length + 1)
  } else {
    throw new ConfinementError('Target is outside granted scope.')
  }
  const parts = rel === '' ? [] : rel.split('/')
  if (parts.some((p) => !p || p === '.' || p === '..' || p.startsWith('.'))) {
    throw new ConfinementError('Target escapes confined root or accesses hidden dotfile.')
  }
  const rootPrefix = cfg.root.endsWith(sep) ? cfg.root : `${cfg.root}${sep}`
  const candidate = parts.length === 0 ? cfg.root : resolve(cfg.root, ...parts)
  if (candidate !== cfg.root && !candidate.startsWith(rootPrefix)) {
    throw new ConfinementError('Target escapes confined root.')
  }
  const real = realpathSync(candidate)
  const relFromRoot = relative(cfg.root, real)
  if (
    (real !== cfg.root && !real.startsWith(rootPrefix)) ||
    relFromRoot.startsWith('..') ||
    relFromRoot.includes(`..${sep}`) ||
    isAbsolute(relFromRoot)
  ) {
    throw new ConfinementError('Target escapes confined root.')
  }
  return real
}

function executeCommand(cfg: LatchedConfig, cmd: BridgePendingCommand): BridgeDaemonReplyRequest {
  try {
    if (cmd.capability !== 'fs.list' && cmd.capability !== 'fs.read') {
      return {
        commandId: cmd.commandId,
        ok: false,
        error: { code: 'capability_unavailable', message: `Capability '${cmd.capability}' is not enabled on this Bridge daemon.` },
      }
    }
    const realPath = resolveConfinedTarget(cfg, cmd.target)
    const st = statSync(realPath)
    if (cmd.capability === 'fs.list') {
      if (!st.isDirectory()) {
        return {
          commandId: cmd.commandId,
          ok: false,
          error: { code: 'bad_request', message: `Target '${cmd.target}' is not a directory.` },
        }
      }
      const entries = readdirSync(realPath, { withFileTypes: true })
        .filter((d) => !d.name.startsWith('.') && (d.isFile() || d.isDirectory()))
        .slice(0, 200)
        .map((d) => ({
          name: d.name,
          kind: d.isDirectory() ? 'directory' : 'file',
        }))
      return { commandId: cmd.commandId, ok: true, output: { target: cmd.target, entries } }
    }
    if (!st.isFile()) {
      return {
        commandId: cmd.commandId,
        ok: false,
        error: { code: 'bad_request', message: `Target '${cmd.target}' is not a regular file.` },
      }
    }
    if (st.size > 256 * 1024) {
      return {
        commandId: cmd.commandId,
        ok: false,
        error: { code: 'bad_request', message: `File exceeds 256 KB read limit (${st.size} bytes).` },
      }
    }
    const content = readFileSync(realPath, 'utf8')
    return {
      commandId: cmd.commandId,
      ok: true,
      output: { target: cmd.target, content, byteLength: Buffer.byteLength(content, 'utf8') },
    }
  } catch (err) {
    if (err instanceof ConfinementError) {
      return {
        commandId: cmd.commandId,
        ok: false,
        error: { code: 'forbidden', message: err.message },
      }
    }
    const code = (err as { code?: string } | undefined)?.code
    const safeMessage =
      code === 'ENOENT'
        ? 'Requested path does not exist.'
        : code === 'EACCES' || code === 'EPERM'
          ? 'Permission denied by edge host.'
          : 'Edge filesystem operation failed.'
    return {
      commandId: cmd.commandId,
      ok: false,
      error: { code: code === 'ENOENT' ? 'bad_request' : 'capability_unavailable', message: safeMessage },
    }
  }
}

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024

function postJson<T>(urlStr: string, secret: string, body: unknown, timeoutMs: number): Promise<{ status: number; json: T }> {
  return new Promise((resolvePromise, rejectPromise) => {
    const parsed = new URL(urlStr)
    const payload = Buffer.from(JSON.stringify(body), 'utf8')
    const transport = parsed.protocol === 'https:' ? httpsRequest : httpRequest
    const req = transport(
      parsed,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json; charset=utf-8',
          'content-length': String(payload.byteLength),
          authorization: `Bearer ${secret}`,
        },
        timeout: timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = []
        let received = 0
        res.on('data', (chunk: unknown) => {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8')
          received += buf.byteLength
          if (received > MAX_RESPONSE_BYTES) {
            req.destroy(new Error('Response exceeded 2 MiB limit'))
            return
          }
          chunks.push(buf)
        })
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8')
          try {
            const json = (text ? JSON.parse(text) : {}) as T
            resolvePromise({ status: res.statusCode ?? 0, json })
          } catch (e) {
            rejectPromise(new Error(`Invalid JSON from ${parsed.pathname} (HTTP ${res.statusCode}): ${String(e)}`))
          }
        })
      },
    )
    req.on('timeout', () => req.destroy(new Error('Request timeout')))
    req.on('error', rejectPromise)
    req.write(payload)
    req.end()
  })
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function main(): Promise<void> {
  const cfg = latchConfig()
  const { offerings, capabilities } = buildAdvertisement(cfg)
  let stopping = false
  const stop = () => {
    stopping = true
  }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)

  let backoffMs = 500
  let sentInitialAdv = false

  while (!stopping) {
    try {
      const pollBody: BridgeDaemonPollRequest = {
        host: cfg.hostLabel,
        waitMs: cfg.waitMs,
        ...(!sentInitialAdv ? { offerings, capabilities } : {}),
      }
      const { status, json } = await postJson<BridgeDaemonPollResponse>(
        `${cfg.apiBase}/bridges/poll`,
        cfg.secret,
        pollBody,
        cfg.waitMs + 15_000,
      )
      if (status === 401 || status === 403) {
        process.stderr.write('[bridge-connector] Pairing secret rejected (rotated or Bridge deleted). Stopping.\n')
        process.exit(status === 403 ? 3 : 2)
      }
      if (status < 200 || status >= 300) {
        throw new Error(`Poll HTTP ${status}`)
      }
      sentInitialAdv = true
      backoffMs = 500

      if (json.status === 'command' && json.command) {
        const reply = executeCommand(cfg, json.command)
        await postJson(`${cfg.apiBase}/bridges/reply`, cfg.secret, reply, 15_000)
      }
      if (cfg.once) break
    } catch (err) {
      if (stopping || cfg.once) {
        if (cfg.once) {
          process.stderr.write(`[bridge-connector] ${err instanceof Error ? err.message : String(err)}\n`)
          process.exit(1)
        }
        break
      }
      await sleep(backoffMs)
      backoffMs = Math.min(15_000, backoffMs * 2)
    }
  }
}

void main()
