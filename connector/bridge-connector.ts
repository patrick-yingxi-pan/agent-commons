/** ── The Bridge edge daemon (`GET /api/v1/bridge-connector`) ─────────────────
 *  Self-contained Node 18+ outbound rendezvous daemon for a paired Agent Commons
 *  Bridge. Uses ONLY `node:` built-ins + erased `import type` declarations so
 *  the backend can serve it type-stripped via `node:module.stripTypeScriptTypes`
 *  with zero build step and zero npm install on the user's machine.
 *
 *  Security posture:
 *   • Outbound-only long-poll (`POST /bridges/poll` → `POST /bridges/reply`)
 *     authenticated with `Authorization: Bearer br_live_…`. No inbound port opens.
 *   • Credentials, physical `--root`, and any optional local `--model-url`,
 *     `--mcp-url`, or `--connector-url` targets latch once at process startup —
 *     later commands cannot redirect endpoints, read edge keys, or escape
 *     `realpathSync(root)`.
 *   • Advertises confined `filesystem` (and detected `.git` `repo`, plus any
 *     configured edge `model`, `mcp`, or `connector`) offerings; the workspace
 *     owner chooses in the UI which offerings to provision into Layer 2. */
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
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

interface LatchedModelConfig {
  readonly baseUrl: string
  readonly protocol: 'anthropic-messages' | 'openai-responses'
  readonly modelId: string
  readonly modelFamily: string
  readonly label: string
  readonly apiKey?: string
}

interface LatchedMcpConfig {
  readonly url: string
  readonly label: string
  readonly tools: readonly string[]
}

interface LatchedConnectorConfig {
  readonly url: string
  readonly label: string
  readonly scopes: readonly string[]
}

interface LatchedConfig {
  readonly apiBase: string
  readonly secret: string
  readonly root: string
  readonly logicalScope: string
  readonly hostLabel: string
  readonly waitMs: number
  readonly once: boolean
  readonly model?: LatchedModelConfig
  readonly mcp?: LatchedMcpConfig
  readonly connector?: LatchedConnectorConfig
}

interface ParsedArgs {
  url?: string
  secret?: string
  root?: string
  label?: string
  waitMs?: string
  once?: boolean
  help?: boolean
  modelUrl?: string
  modelProtocol?: string
  modelId?: string
  modelFamily?: string
  modelLabel?: string
  mcpUrl?: string
  mcpTools?: string
  mcpLabel?: string
  connectorUrl?: string
  connectorScopes?: string
  connectorLabel?: string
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
      case 'root':
      case 'fs': {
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
      case 'model-url': {
        const [val, nextIdx] = takeValue(i)
        if (val !== undefined) out.modelUrl = val
        i = nextIdx
        break
      }
      case 'model-protocol': {
        const [val, nextIdx] = takeValue(i)
        if (val !== undefined) out.modelProtocol = val
        i = nextIdx
        break
      }
      case 'model-id': {
        const [val, nextIdx] = takeValue(i)
        if (val !== undefined) out.modelId = val
        i = nextIdx
        break
      }
      case 'model-family': {
        const [val, nextIdx] = takeValue(i)
        if (val !== undefined) out.modelFamily = val
        i = nextIdx
        break
      }
      case 'model-label': {
        const [val, nextIdx] = takeValue(i)
        if (val !== undefined) out.modelLabel = val
        i = nextIdx
        break
      }
      case 'mcp-url': {
        const [val, nextIdx] = takeValue(i)
        if (val !== undefined) out.mcpUrl = val
        i = nextIdx
        break
      }
      case 'mcp-tools': {
        const [val, nextIdx] = takeValue(i)
        if (val !== undefined) out.mcpTools = val
        i = nextIdx
        break
      }
      case 'mcp-label': {
        const [val, nextIdx] = takeValue(i)
        if (val !== undefined) out.mcpLabel = val
        i = nextIdx
        break
      }
      case 'connector-url': {
        const [val, nextIdx] = takeValue(i)
        if (val !== undefined) out.connectorUrl = val
        i = nextIdx
        break
      }
      case 'connector-scopes': {
        const [val, nextIdx] = takeValue(i)
        if (val !== undefined) out.connectorScopes = val
        i = nextIdx
        break
      }
      case 'connector-label': {
        const [val, nextIdx] = takeValue(i)
        if (val !== undefined) out.connectorLabel = val
        i = nextIdx
        break
      }
      default:
        break
    }
  }
  return out
}

function normalizeHttpUrl(rawUrl: string, label: string): string {
  let trimmed = rawUrl.trim()
  while (trimmed.endsWith('/')) {
    trimmed = trimmed.slice(0, -1)
  }
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new Error(`[bridge-connector] ${label} must be a valid http:// or https:// URL.`)
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`[bridge-connector] ${label} protocol must be http: or https:.`)
  }
  return trimmed
}

function normalizeApiBase(rawUrl: string): string {
  const trimmed = normalizeHttpUrl(rawUrl, 'BRIDGE_URL')
  return trimmed.endsWith('/api/v1') ? trimmed : `${trimmed}/api/v1`
}

function parseCsvList(raw: string | undefined): string[] {
  if (!raw) return []
  return [...new Set(raw.split(',').map((s) => s.trim()).filter(Boolean))]
}

function latchConfig(): LatchedConfig {
  const args = parseArgs(process.argv.slice(2))
  if (args.help) {
    process.stdout.write(
      'Usage: BRIDGE_URL=https://... BRIDGE_SECRET=br_live_... node bridge-connector.mjs [--root <dir>] [--label <host>] [--wait-ms <ms>] [--model-url <url>] [--model-id <id>] [--model-protocol <anthropic-messages|openai-responses>] [--mcp-url <url> --mcp-tools <a,b>] [--connector-url <url> --connector-scopes <a,b>] [--once]\n',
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
  let model: LatchedModelConfig | undefined
  let mcp: LatchedMcpConfig | undefined
  let connector: LatchedConnectorConfig | undefined
  try {
    apiBase = normalizeApiBase(rawUrl)
    const rawModelUrl = args.modelUrl ?? process.env.BRIDGE_MODEL_URL
    if (rawModelUrl && rawModelUrl.trim()) {
      const protocolRaw = (args.modelProtocol ?? process.env.BRIDGE_MODEL_PROTOCOL ?? 'anthropic-messages').trim()
      if (protocolRaw !== 'anthropic-messages' && protocolRaw !== 'openai-responses') {
        throw new Error('[bridge-connector] --model-protocol must be anthropic-messages or openai-responses.')
      }
      const modelId = (args.modelId ?? process.env.BRIDGE_MODEL_ID ?? 'local-model').trim() || 'local-model'
      const modelFamily = (args.modelFamily ?? process.env.BRIDGE_MODEL_FAMILY ?? 'local').trim() || 'local'
      const label = (args.modelLabel ?? process.env.BRIDGE_MODEL_LABEL ?? `Edge ${modelId}`).trim().slice(0, 120)
      const apiKey = process.env.BRIDGE_MODEL_API_KEY?.trim() || undefined
      model = Object.freeze({
        baseUrl: normalizeHttpUrl(rawModelUrl, 'BRIDGE_MODEL_URL'),
        protocol: protocolRaw,
        modelId,
        modelFamily,
        label,
        ...(apiKey ? { apiKey } : {}),
      })
    }
    const rawMcpUrl = args.mcpUrl ?? process.env.BRIDGE_MCP_URL
    if (rawMcpUrl && rawMcpUrl.trim()) {
      const tools = parseCsvList(args.mcpTools ?? process.env.BRIDGE_MCP_TOOLS)
      if (tools.length === 0) {
        throw new Error('[bridge-connector] --mcp-tools (comma-separated tool names) is required when --mcp-url is set.')
      }
      mcp = Object.freeze({
        url: normalizeHttpUrl(rawMcpUrl, 'BRIDGE_MCP_URL'),
        label: (args.mcpLabel ?? process.env.BRIDGE_MCP_LABEL ?? 'Edge MCP Server').trim().slice(0, 120),
        tools: Object.freeze(tools.slice(0, 32)),
      })
    }
    const rawConnectorUrl = args.connectorUrl ?? process.env.BRIDGE_CONNECTOR_URL
    if (rawConnectorUrl && rawConnectorUrl.trim()) {
      const scopes = parseCsvList(args.connectorScopes ?? process.env.BRIDGE_CONNECTOR_SCOPES)
      connector = Object.freeze({
        url: normalizeHttpUrl(rawConnectorUrl, 'BRIDGE_CONNECTOR_URL'),
        label: (args.connectorLabel ?? process.env.BRIDGE_CONNECTOR_LABEL ?? 'Edge Connector').trim().slice(0, 120),
        scopes: Object.freeze(scopes.length > 0 ? scopes.slice(0, 32) : ['resources']),
      })
    }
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
    ...(model ? { model } : {}),
    ...(mcp ? { mcp } : {}),
    ...(connector ? { connector } : {}),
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
  const capabilities: BridgeCapability[] = [
    { type: 'fs.list', scopes: [cfg.logicalScope] },
    { type: 'fs.read', scopes: [cfg.logicalScope] },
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
  if (cfg.model) {
    offerings.push({
      offeringId: 'host-model',
      family: 'model',
      label: cfg.model.label,
      detail: `${cfg.hostLabel} · ${cfg.model.protocol}`,
      scopes: [cfg.model.modelId],
      monotonic: true,
      deliveryMode: 'live',
      descriptor: {
        family: 'model',
        protocol: cfg.model.protocol,
        modelFamily: cfg.model.modelFamily,
        defaultModelId: cfg.model.modelId,
        models: [{ id: cfg.model.modelId, label: cfg.model.label }],
      },
    })
    capabilities.push({ type: 'model.generate', scopes: [cfg.model.modelId] })
  }
  if (cfg.mcp) {
    offerings.push({
      offeringId: 'host-mcp',
      family: 'mcp',
      label: cfg.mcp.label,
      detail: `http MCP · ${cfg.mcp.tools.length} tool${cfg.mcp.tools.length === 1 ? '' : 's'}`,
      scopes: [...cfg.mcp.tools],
      monotonic: false,
      deliveryMode: 'live',
      descriptor: {
        family: 'mcp',
        transport: 'http',
        tools: cfg.mcp.tools.map((name) => ({ name })),
      },
    })
    capabilities.push({ type: 'mcp.call', scopes: [...cfg.mcp.tools] })
  }
  if (cfg.connector) {
    offerings.push({
      offeringId: 'host-connector',
      family: 'connector',
      label: cfg.connector.label,
      detail: `${cfg.hostLabel} · edge-custodied connector`,
      scopes: [...cfg.connector.scopes],
      monotonic: true,
      deliveryMode: 'live',
      descriptor: {
        family: 'connector',
        connectorKind: 'connector',
        itemsLabel: 'Bridged resources',
        items: cfg.connector.scopes.map((label) => ({ label })),
      },
    })
    capabilities.push({ type: 'connector.call', scopes: [...cfg.connector.scopes] })
  }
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
  let current = cfg.root
  for (const part of parts) {
    current = resolve(current, part)
    if (!current.startsWith(rootPrefix)) {
      throw new ConfinementError('Target escapes confined root.')
    }
    const lst = lstatSync(current)
    if (lst.isSymbolicLink()) {
      throw new ConfinementError('Target escapes confined root via symbolic link.')
    }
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

const MAX_TEXT_READ_BYTES = 256 * 1024
const MAX_BINARY_READ_BYTES = 512 * 1024
const MAX_PROXY_RESPONSE_BYTES = 768 * 1024

function countVisibleDirectoryFiles(dirAbs: string): number {
  try {
    const items = readdirSync(dirAbs, { withFileTypes: true })
    let count = 0
    for (const item of items) {
      if (item.name.startsWith('.') || !item.isFile()) continue
      try {
        const st = lstatSync(join(dirAbs, item.name))
        if (st.isFile() && !st.isSymbolicLink()) count += 1
      } catch {
        // Ignore transient entries during count scan.
      }
    }
    return count
  } catch {
    return 0
  }
}

function executeFsCommand(cfg: LatchedConfig, cmd: BridgePendingCommand): BridgeDaemonReplyRequest {
  try {
    const realPath = resolveConfinedTarget(cfg, cmd.target)
    const st = lstatSync(realPath)
    if (st.isSymbolicLink()) {
      throw new ConfinementError('Target escapes confined root via symbolic link.')
    }
    if (cmd.capability === 'fs.list') {
      if (!st.isDirectory()) {
        return {
          commandId: cmd.commandId,
          ok: false,
          error: { code: 'bad_request', message: `Target '${cmd.target}' is not a directory.` },
        }
      }
      const includeCounts = cmd.args?.includeFileCounts === true || cmd.target === cfg.logicalScope
      const entries: Array<{
        name: string
        kind: 'directory' | 'file'
        size: number
        mtime: number
        fileCount?: number
      }> = []
      for (const d of readdirSync(realPath, { withFileTypes: true })) {
        if (d.name.startsWith('.') || (!d.isFile() && !d.isDirectory())) continue
        if (entries.length >= 200) break
        const childAbs = join(realPath, d.name)
        let childStat
        try {
          childStat = lstatSync(childAbs)
        } catch {
          continue
        }
        if (childStat.isSymbolicLink() || (!childStat.isFile() && !childStat.isDirectory())) continue
        const isDir = childStat.isDirectory()
        entries.push({
          name: d.name,
          kind: isDir ? 'directory' : 'file',
          size: isDir ? 0 : childStat.size,
          mtime: childStat.mtimeMs,
          ...(isDir && includeCounts ? { fileCount: countVisibleDirectoryFiles(childAbs) } : {}),
        })
      }
      return { commandId: cmd.commandId, ok: true, output: { target: cmd.target, entries } }
    }
    if (!st.isFile()) {
      return {
        commandId: cmd.commandId,
        ok: false,
        error: { code: 'bad_request', message: `Target '${cmd.target}' is not a regular file.` },
      }
    }
    const wantBase64 = cmd.args?.encoding === 'base64'
    const hardLimit = wantBase64 ? MAX_BINARY_READ_BYTES : MAX_TEXT_READ_BYTES
    const requestedMax =
      typeof cmd.args?.maxBytes === 'number' && Number.isFinite(cmd.args.maxBytes) && cmd.args.maxBytes > 0
        ? Math.floor(cmd.args.maxBytes)
        : hardLimit
    const effectiveLimit = Math.min(hardLimit, requestedMax)
    if (st.size > effectiveLimit) {
      return {
        commandId: cmd.commandId,
        ok: false,
        error: {
          code: 'bad_request',
          message: `File exceeds ${Math.max(1, Math.floor(effectiveLimit / 1024))} KB read limit (${st.size} bytes).`,
        },
      }
    }
    const raw = Buffer.from(readFileSync(realPath))
    if (raw.byteLength > effectiveLimit) {
      return {
        commandId: cmd.commandId,
        ok: false,
        error: {
          code: 'bad_request',
          message: `File grew beyond ${Math.max(1, Math.floor(effectiveLimit / 1024))} KB read limit.`,
        },
      }
    }
    if (wantBase64) {
      return {
        commandId: cmd.commandId,
        ok: true,
        output: {
          target: cmd.target,
          encoding: 'base64',
          base64: raw.toString('base64'),
          byteLength: raw.byteLength,
        },
      }
    }
    const content = raw.toString('utf8')
    return {
      commandId: cmd.commandId,
      ok: true,
      output: { target: cmd.target, encoding: 'utf8', content, byteLength: raw.byteLength },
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

function edgeHttpRequest(
  urlStr: string,
  method: string,
  headers: Record<string, string>,
  body: string | undefined,
  timeoutMs: number,
  maxBytes: number,
): Promise<{ status: number; contentType: string; headers: Record<string, string>; body: string }> {
  return new Promise((resolvePromise, rejectPromise) => {
    const parsed = new URL(urlStr)
    const payload = body !== undefined ? Buffer.from(body, 'utf8') : undefined
    const transport = parsed.protocol === 'https:' ? httpsRequest : httpRequest
    const reqHeaders: Record<string, string> = { ...headers }
    if (payload !== undefined) reqHeaders['content-length'] = String(payload.byteLength)
    const req = transport(
      parsed,
      {
        method,
        headers: reqHeaders,
        timeout: timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = []
        let received = 0
        res.on('data', (chunk: unknown) => {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8')
          received += buf.byteLength
          if (received > maxBytes) {
            req.destroy(new Error(`Edge upstream response exceeded ${maxBytes} byte limit`))
            return
          }
          chunks.push(buf)
        })
        res.on('end', () => {
          const outHeaders: Record<string, string> = {}
          for (const [k, v] of Object.entries(res.headers)) {
            if (typeof v === 'string' && (k.startsWith('anthropic-ratelimit-') || k.startsWith('x-ratelimit-') || k === 'retry-after')) {
              outHeaders[k] = v
            }
          }
          resolvePromise({
            status: res.statusCode ?? 502,
            contentType: typeof res.headers['content-type'] === 'string' ? res.headers['content-type'] : 'application/json',
            headers: outHeaders,
            body: Buffer.concat(chunks).toString('utf8'),
          })
        })
      },
    )
    req.on('timeout', () => req.destroy(new Error('Edge upstream request timeout')))
    req.on('error', rejectPromise)
    if (payload !== undefined) req.write(payload)
    req.end()
  })
}

function buildPinnedSubUrl(
  baseUrl: string,
  method: 'GET' | 'POST',
  protocol: 'anthropic-messages' | 'openai-responses',
  rawSubPath: string,
): string {
  if (!rawSubPath.startsWith('/') || rawSubPath.startsWith('//') || rawSubPath.includes('\\') || rawSubPath.includes('\0')) {
    throw new ConfinementError('Invalid model sub-path.')
  }
  const qIdx = rawSubPath.indexOf('?')
  const pathPart = qIdx >= 0 ? rawSubPath.slice(0, qIdx) : rawSubPath
  const rawQuery = qIdx >= 0 ? rawSubPath.slice(qIdx + 1) : ''

  let canonicalSub: '/v1/messages' | '/v1/responses' | '/v1/models'
  if (method === 'POST' && protocol === 'anthropic-messages' && (pathPart === '/v1/messages' || pathPart === '/messages')) {
    canonicalSub = '/v1/messages'
  } else if (method === 'POST' && protocol === 'openai-responses' && (pathPart === '/v1/responses' || pathPart === '/responses')) {
    canonicalSub = '/v1/responses'
  } else if (method === 'GET' && (pathPart === '/v1/models' || pathPart === '/models')) {
    canonicalSub = '/v1/models'
  } else {
    throw new ConfinementError('Unsupported model endpoint sub-path.')
  }

  if (method !== 'GET' && rawQuery.length > 0) {
    throw new ConfinementError('Query parameters are not permitted on model POST requests.')
  }

  const safeParams = new URLSearchParams()
  if (rawQuery.length > 0) {
    const incoming = new URLSearchParams(rawQuery)
    for (const [key, val] of incoming.entries()) {
      if (key === 'limit' && /^\d{1,4}$/.test(val)) {
        safeParams.set('limit', val)
      } else if (key === 'after_id' && /^[A-Za-z0-9._:-]{1,256}$/.test(val)) {
        safeParams.set('after_id', val)
      } else {
        throw new ConfinementError('Unsupported model discovery query parameter.')
      }
    }
  }

  const base = new URL(baseUrl)
  const basePath = base.pathname.replace(/\/+$/, '')
  const dedupedSub = basePath.endsWith('/v1') ? canonicalSub.slice(3) : canonicalSub
  base.pathname = `${basePath}${dedupedSub}`
  const qs = safeParams.toString()
  base.search = qs ? `?${qs}` : ''
  return base.toString()
}

async function executeModelCommand(cfg: LatchedConfig, cmd: BridgePendingCommand): Promise<BridgeDaemonReplyRequest> {
  if (!cfg.model) {
    return {
      commandId: cmd.commandId,
      ok: false,
      error: { code: 'capability_unavailable', message: 'No model endpoint is configured on this Bridge daemon.' },
    }
  }
  if (cmd.target !== cfg.model.modelId && cmd.target !== '*') {
    return {
      commandId: cmd.commandId,
      ok: false,
      error: { code: 'forbidden', message: `Model '${cmd.target}' is outside this Bridge daemon's model grant.` },
    }
  }
  try {
    const method = typeof cmd.args?.method === 'string' && cmd.args.method.toUpperCase() === 'GET' ? 'GET' : 'POST'
    const defaultPath = cfg.model.protocol === 'openai-responses' ? '/v1/responses' : '/v1/messages'
    const subPath = typeof cmd.args?.path === 'string' && cmd.args.path.trim() ? cmd.args.path.trim() : defaultPath
    const targetUrl = buildPinnedSubUrl(cfg.model.baseUrl, method, cfg.model.protocol, subPath)
    const forwardHeaders: Record<string, string> = {
      'content-type': 'application/json',
    }
    const rawHeaders = cmd.args?.headers
    if (rawHeaders && typeof rawHeaders === 'object' && !Array.isArray(rawHeaders)) {
      for (const [k, v] of Object.entries(rawHeaders as Record<string, unknown>)) {
        const lower = k.toLowerCase()
        if (
          typeof v === 'string' &&
          (lower === 'accept' ||
            lower === 'content-type' ||
            lower === 'anthropic-version' ||
            lower === 'anthropic-beta')
        ) {
          forwardHeaders[lower] = v
        }
      }
    }
    if (cfg.model.apiKey) {
      if (cfg.model.protocol === 'openai-responses') {
        forwardHeaders.authorization = `Bearer ${cfg.model.apiKey}`
      } else {
        forwardHeaders['x-api-key'] = cfg.model.apiKey
      }
    }
    const bodyStr =
      method === 'GET'
        ? undefined
        : typeof cmd.args?.body === 'string'
          ? cmd.args.body
          : JSON.stringify(cmd.args?.body ?? {})
    const upstream = await edgeHttpRequest(targetUrl, method, forwardHeaders, bodyStr, 45_000, MAX_PROXY_RESPONSE_BYTES)
    return {
      commandId: cmd.commandId,
      ok: true,
      output: upstream,
    }
  } catch (err) {
    if (err instanceof ConfinementError) {
      return { commandId: cmd.commandId, ok: false, error: { code: 'forbidden', message: err.message } }
    }
    return {
      commandId: cmd.commandId,
      ok: false,
      error: { code: 'capability_unavailable', message: 'Edge model endpoint could not complete the request.' },
    }
  }
}

async function executeMcpCommand(cfg: LatchedConfig, cmd: BridgePendingCommand): Promise<BridgeDaemonReplyRequest> {
  if (!cfg.mcp) {
    return {
      commandId: cmd.commandId,
      ok: false,
      error: { code: 'capability_unavailable', message: 'No MCP server is configured on this Bridge daemon.' },
    }
  }
  if (!cfg.mcp.tools.includes(cmd.target)) {
    return {
      commandId: cmd.commandId,
      ok: false,
      error: { code: 'forbidden', message: `MCP tool '${cmd.target}' is not admitted on this Bridge daemon.` },
    }
  }
  try {
    const rpcPayload = JSON.stringify({
      jsonrpc: '2.0',
      id: cmd.commandId,
      method: 'tools/call',
      params: { name: cmd.target, arguments: cmd.args ?? {} },
    })
    const upstream = await edgeHttpRequest(
      cfg.mcp.url,
      'POST',
      { 'content-type': 'application/json', accept: 'application/json' },
      rpcPayload,
      15_000,
      256 * 1024,
    )
    if (upstream.status < 200 || upstream.status >= 300) {
      return {
        commandId: cmd.commandId,
        ok: false,
        error: { code: 'capability_unavailable', message: `Edge MCP server returned HTTP ${upstream.status}.` },
      }
    }
    const parsed = (upstream.body ? JSON.parse(upstream.body) : {}) as {
      result?: { isError?: boolean; content?: unknown }
      error?: { message?: string }
    }
    if (parsed.error) {
      return {
        commandId: cmd.commandId,
        ok: false,
        error: { code: 'bad_request', message: String(parsed.error.message ?? 'Edge MCP tool call failed.').slice(0, 240) },
      }
    }
    if (parsed.result?.isError === true) {
      return {
        commandId: cmd.commandId,
        ok: false,
        error: { code: 'bad_request', message: 'Edge MCP tool reported an execution error.' },
      }
    }
    return {
      commandId: cmd.commandId,
      ok: true,
      output: parsed.result ?? parsed,
    }
  } catch {
    return {
      commandId: cmd.commandId,
      ok: false,
      error: { code: 'capability_unavailable', message: 'Edge MCP server could not be reached.' },
    }
  }
}

async function executeConnectorCommand(cfg: LatchedConfig, cmd: BridgePendingCommand): Promise<BridgeDaemonReplyRequest> {
  if (!cfg.connector) {
    return {
      commandId: cmd.commandId,
      ok: false,
      error: { code: 'capability_unavailable', message: 'No connector endpoint is configured on this Bridge daemon.' },
    }
  }
  if (!cfg.connector.scopes.includes('*') && !cfg.connector.scopes.includes(cmd.target) && cmd.target !== 'host-connector') {
    return {
      commandId: cmd.commandId,
      ok: false,
      error: { code: 'forbidden', message: `Target '${cmd.target}' is outside this Bridge daemon's connector scope.` },
    }
  }
  try {
    const upstream = await edgeHttpRequest(
      cfg.connector.url,
      'POST',
      { 'content-type': 'application/json', accept: 'application/json' },
      JSON.stringify({ target: cmd.target, args: cmd.args ?? {} }),
      15_000,
      256 * 1024,
    )
    if (upstream.status < 200 || upstream.status >= 300) {
      return {
        commandId: cmd.commandId,
        ok: false,
        error: { code: 'capability_unavailable', message: `Edge connector returned HTTP ${upstream.status}.` },
      }
    }
    const parsed = upstream.body ? (JSON.parse(upstream.body) as unknown) : {}
    return {
      commandId: cmd.commandId,
      ok: true,
      output: parsed,
    }
  } catch {
    return {
      commandId: cmd.commandId,
      ok: false,
      error: { code: 'capability_unavailable', message: 'Edge connector could not be reached.' },
    }
  }
}

async function executeCommand(cfg: LatchedConfig, cmd: BridgePendingCommand): Promise<BridgeDaemonReplyRequest> {
  switch (cmd.capability) {
    case 'fs.list':
    case 'fs.read':
      return executeFsCommand(cfg, cmd)
    case 'model.generate':
      return executeModelCommand(cfg, cmd)
    case 'mcp.call':
      return executeMcpCommand(cfg, cmd)
    case 'connector.call':
      return executeConnectorCommand(cfg, cmd)
    default:
      return {
        commandId: cmd.commandId,
        ok: false,
        error: { code: 'capability_unavailable', message: `Capability '${cmd.capability}' is not enabled on this Bridge daemon.` },
      }
  }
}

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024
const MAX_REPLY_ATTEMPTS = 4
const MAX_CONCURRENT_COMMANDS = 8

function postJson<T>(
  urlStr: string,
  secret: string,
  body: unknown,
  timeoutMs: number,
  onRequest?: (req: { destroy: (err?: Error) => void }) => void,
): Promise<{ status: number; json: T }> {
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
    onRequest?.(req)
    req.on('timeout', () => req.destroy(new Error('Request timeout')))
    req.on('error', rejectPromise)
    req.write(payload)
    req.end()
  })
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function deliverReplyWithRetry(
  cfg: LatchedConfig,
  reply: BridgeDaemonReplyRequest,
  isStopping: () => boolean,
): Promise<void> {
  let backoffMs = 250
  for (let attempt = 1; attempt <= MAX_REPLY_ATTEMPTS; attempt += 1) {
    try {
      const { status } = await postJson(`${cfg.apiBase}/bridges/reply`, cfg.secret, reply, 15_000)
      if (status >= 200 && status < 300) return
      if (status === 410) return // Command already expired or settled on server.
      if (status === 401 || status === 403) {
        process.stderr.write('[bridge-connector] Pairing secret rejected on reply (rotated or Bridge deleted). Stopping.\n')
        process.exit(status === 403 ? 3 : 2)
      }
      if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
        return
      }
      throw new Error(`Reply HTTP ${status}`)
    } catch {
      if (attempt >= MAX_REPLY_ATTEMPTS || isStopping()) return
      await sleep(backoffMs)
      backoffMs = Math.min(4_000, backoffMs * 2)
    }
  }
}

async function main(): Promise<void> {
  const cfg = latchConfig()
  let stopping = false
  let activePollReq: { destroy: (err?: Error) => void } | null = null
  const stop = () => {
    stopping = true
    activePollReq?.destroy()
    activePollReq = null
  }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)

  let backoffMs = 500
  let needsAdvertise = true
  // Single-source active command counter: incremented once when a command is
  // accepted from poll, decremented once when execution + reply delivery settle.
  let activeCommands = 0
  const inFlight = new Set<Promise<void>>()

  const launchCommand = (cmd: BridgePendingCommand): void => {
    activeCommands += 1
    let task!: Promise<void>
    task = (async () => {
      try {
        const reply = await executeCommand(cfg, cmd)
        await deliverReplyWithRetry(cfg, reply, () => stopping)
      } finally {
        activeCommands = Math.max(0, activeCommands - 1)
        inFlight.delete(task)
      }
    })()
    inFlight.add(task)
  }

  while (!stopping) {
    try {
      while (activeCommands >= MAX_CONCURRENT_COMMANDS && inFlight.size > 0 && !stopping) {
        await Promise.race(inFlight)
      }
      if (stopping) break

      const adv = needsAdvertise ? buildAdvertisement(cfg) : undefined
      const pollBody: BridgeDaemonPollRequest = {
        host: cfg.hostLabel,
        waitMs: cfg.waitMs,
        ...(adv ? { offerings: adv.offerings, capabilities: adv.capabilities } : {}),
      }
      const { status, json } = await postJson<BridgeDaemonPollResponse & { needsAdvertisement?: boolean }>(
        `${cfg.apiBase}/bridges/poll`,
        cfg.secret,
        pollBody,
        cfg.waitMs + 15_000,
        (req) => {
          activePollReq = req
        },
      )
      activePollReq = null
      if (status === 401 || status === 403) {
        process.stderr.write('[bridge-connector] Pairing secret rejected (rotated or Bridge deleted). Stopping.\n')
        await Promise.allSettled([...inFlight])
        process.exit(status === 403 ? 3 : 2)
      }
      if (status < 200 || status >= 300) {
        needsAdvertise = true
        throw new Error(`Poll HTTP ${status}`)
      }
      needsAdvertise = json.needsAdvertisement === true
      backoffMs = 500

      if (json.status === 'command' && json.command) {
        launchCommand(json.command)
      }
      if (cfg.once) {
        await Promise.allSettled([...inFlight])
        break
      }
    } catch (err) {
      needsAdvertise = true
      if (stopping || cfg.once) {
        await Promise.allSettled([...inFlight])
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

  await Promise.allSettled([...inFlight])
}

void main()
