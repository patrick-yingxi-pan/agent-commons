/** ── Generated API tools for the in-app session (access-parity INV-11) ───────
 *  The third leg's parity, made real: the model serving a conversation is
 *  declared one tool per HTTP operation of this product, GENERATED from the
 *  same catalog the MCP door uses (server/apiSurface.ts) — no second list.
 *  Execution follows the consent model, not the transport:
 *   • a READ (GET) runs immediately through the router — with the SESSION
 *     OWNER's identity, so the model can read exactly what its user can read,
 *     nothing more — and lands as a `done` ToolActivity (the provenance row
 *     under the message);
 *   • a MUTATION never executes here. It becomes a `proposed` ToolActivity
 *     carrying its operation (`op`) and a consent-card family; the server
 *     executes it — through the same router, as the CONFIRMER — only when the
 *     user confirms (routes/index.ts, the tool-activities route).
 *  The purpose-built proposal tools (server/model/tools.ts) remain the
 *  preferred path for the flows they cover — richer cards, name→id edge
 *  resolution; these generated tools are the completeness guarantee.
 *
 *  Route-level access metadata is the shared projection rule. Product routes
 *  become tools by default; protocol/ceremony routes stay out of BOTH MCP
 *  forms, and a product capability may be marked session-intrinsic when giving
 *  the model that route would mean recursion or self-consent. There is no
 *  model-private exclusion list to drift from the remote MCP or UI surfaces. */
import { createHash } from 'node:crypto'
import type { ToolActivity, ToolCardFamily } from '../../contract/index.ts'
import { API_BASE_PATH } from '../../contract/index.ts'
import type { ApiOperation } from '../apiSurface.ts'
import { API_BODY_EXAMPLES, pathFor } from '../apiSurface.ts'
import type { InnerResponse } from '../http/dispatch.ts'

export const API_TOOL_PREFIX = 'api__'
/** Both Anthropic Messages and OpenAI Responses enforce a 64-character tool name cap. */
export const MAX_API_TOOL_NAME_LENGTH = 64
/** OpenAI Responses enforces at most 128 tools per request. */
export const OPENAI_MAX_TOOLS = 128
export const API_CATALOG_TOOL_NAME = 'api__catalog'
export const API_DISPATCH_TOOL_NAME = 'api__call'

/** Deterministic wire name bounded to 64 chars. Short names stay verbatim;
 *  longer names keep a readable prefix plus a 10-hex SHA-256 suffix. */
export function apiToolWireName(opName: string): string {
  const raw = `${API_TOOL_PREFIX}${opName}`
  if (raw.length <= MAX_API_TOOL_NAME_LENGTH) return raw
  const hash = createHash('sha256').update(raw).digest('hex').slice(0, 10)
  return `${raw.slice(0, MAX_API_TOOL_NAME_LENGTH - 11)}_${hash}`
}

/** POST tails that carry PROSE the user should review as content, not as a
 *  request shape — comments, proposals, sub-goals, invites. */
const POST_TAILS = new Set(['comments', 'proposals', 'subgoals', 'open-subgoals', 'invites'])

/** POST tails that MINT an entity — the create-card family. */
const CREATE_TAILS = new Set([
  'sessions',
  'orgs',
  'providers',
  'agents',
  'system-prompts',
  'commissions',
  'schedules',
  'dispatch',
  'saved-contexts',
  'import-card',
])

/** The consent-card family for a mutation, chosen mechanically from its shape.
 *  Total over the included surface — locked by `server/model/api-tools.test.ts`. */
export function familyFor(op: Pick<ApiOperation, 'method' | 'pattern'>): ToolCardFamily {
  if (op.method === 'PATCH') return 'edit'
  if (op.method === 'DELETE') return 'danger'
  const tail = op.pattern.split('/').filter(Boolean).at(-1) ?? ''
  if (POST_TAILS.has(tail)) return 'post'
  if (CREATE_TAILS.has(tail)) return 'create'
  return 'action'
}

/** The Anthropic tool-definition slice for one generated API tool. */
export interface ApiToolDef {
  name: string
  description: string
  input_schema: {
    type: 'object'
    properties: Record<string, unknown>
    required: string[]
  }
}

export interface DerivedApiTools {
  definitions: ApiToolDef[]
  /** wire tool name → its operation. */
  byName: Map<string, ApiOperation>
}

/** Derive the model-facing tool set from the shared operation catalog.
 * Protocol/ceremony routes and session-intrinsic realizations contribute no
 * tool; both decisions live on the route rather than in a second list. */
export function deriveApiTools(catalog: ApiOperation[]): DerivedApiTools {
  const definitions: ApiToolDef[] = []
  const byName = new Map<string, ApiOperation>()
  for (const op of catalog) {
    if (op.access.kind !== 'product' || op.access.session === 'intrinsic') continue
    const name = apiToolWireName(op.name)
    const properties: Record<string, unknown> = {}
    for (const p of op.params) properties[p] = { type: 'string', description: `Path parameter :${p} (a concrete id).` }
    properties.query = {
      type: 'object',
      description: 'Optional query-string parameters.',
      ...(op.query ? { properties: op.query, additionalProperties: false } : { additionalProperties: { type: ['string', 'number', 'boolean'] } }),
    }
    if (op.method !== 'GET') {
      const example = API_BODY_EXAMPLES.get(`${op.method} ${op.pattern}`)
      properties.body = op.contract?.body ?? {
        type: 'object',
        description: 'JSON request body — shapes follow the HTTP contract.',
        // The shared curated example (apiSurface.ts) — same payload the MCP
        // door surfaces, so neither door's model guesses shapes off 400s.
        ...(example !== undefined ? { examples: [example] } : {}),
      }
    }
    const description =
      op.method === 'GET'
        ? `${op.method} ${API_BASE_PATH}${op.pattern} — reads immediately, as the user (they can see what you read).`
        : `${op.method} ${API_BASE_PATH}${op.pattern} — PROPOSES this ${familyFor(op)} to the user; nothing changes until they confirm. Prefer the purpose-built tools when one covers the request.`
    definitions.push({
      name,
      description: op.contract ? op.contract.summary + ' ' + description : description,
      input_schema: { type: 'object', properties, required: op.contract?.bodyRequired ? [...op.params, 'body'] : op.params },
    })
    byName.set(name, op)
  }
  return { definitions, byName }
}

/** Reads feed their result to the model; cap it so one broad list can't flood
 *  the far context (the full data remains one tool call away, narrower). */
const MAX_READ_CONTENT = 6_000

/** What the runtime needs to execute a read NOW: dispatch bound to the acting
 *  user's headers (the route builds this closure — server/routes/index.ts). */
export interface ApiToolRuntime {
  catalog: ApiOperation[]
  dispatch: (method: string, path: string, body?: unknown) => Promise<InnerResponse>
}

export interface ApiToolOutcome {
  /** The provenance/consent row for the message (absent on malformed input). */
  activity?: ToolActivity
  /** The tool_result content fed back to the model. */
  content: string
  isError?: boolean
}

/** Append `input.query` to a concrete path. The query rides INSIDE `op.path`
 *  so a confirmed mutation replays exactly what the card displayed. */
function withQuery(path: string, query: unknown): string {
  if (!query || typeof query !== 'object') return path
  const params = new URLSearchParams()
  for (const [k, v] of Object.entries(query as Record<string, unknown>)) {
    if (v !== undefined && v !== null) params.set(k, String(v))
  }
  const qs = params.toString()
  return qs ? `${path}?${qs}` : path
}

/** Compact two-tool facade used when a provider enforces a 128-tool cap
 *  (OpenAI Responses). Preserves full ROOT-D2 capability reachability through
 *  the exact same derived catalog and read-vs-proposal consent funnel. */
export function apiMetaToolDefinitions(): ApiToolDef[] {
  return [
    {
      name: API_CATALOG_TOOL_NAME,
      description: 'Search and inspect available Workspace API operations (returns wire tool names, methods, paths, and parameter schemas to pass to api__call).',
      input_schema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Optional case-insensitive substring filter over tool name, path, or summary.' },
          method: { type: 'string', description: 'Optional HTTP method filter (GET, POST, PATCH, DELETE).' },
          limit: { type: 'integer', description: 'Maximum matching operations to return (1–50, default 20).' },
        },
        required: [],
      },
    },
    {
      name: API_DISPATCH_TOOL_NAME,
      description: 'Invoke any Workspace API operation listed by api__catalog. GET operations read immediately as the user; POST/PATCH/DELETE operations create an explicit user confirmation proposal without executing.',
      input_schema: {
        type: 'object',
        properties: {
          tool: { type: 'string', description: 'Exact api__* tool name returned by api__catalog.' },
          params: { type: 'object', description: 'Path parameters keyed by parameter name (e.g. { "id": "..." }).', additionalProperties: { type: 'string' } },
          query: { type: 'object', description: 'Optional query-string parameters.', additionalProperties: { type: ['string', 'number', 'boolean'] } },
          body: { type: 'object', description: 'Optional JSON request body for mutations.' },
        },
        required: ['tool'],
      },
    },
  ]
}

/** Execute (read) or PROPOSE (mutation) one generated API tool call. Returns
 *  `undefined` when `name` isn't an api__ tool (caller falls through). `id` is
 *  the tool_use id — the stable handle the confirm/decline later addresses. */
export async function runApiTool(
  name: string,
  input: Record<string, unknown>,
  id: string,
  runtime: ApiToolRuntime,
): Promise<ApiToolOutcome | undefined> {
  if (!name.startsWith(API_TOOL_PREFIX)) return undefined
  const { definitions, byName } = deriveApiTools(runtime.catalog)
  if (name === API_CATALOG_TOOL_NAME) {
    const q = typeof input.query === 'string' ? input.query.trim().toLowerCase() : ''
    const method = typeof input.method === 'string' ? input.method.trim().toUpperCase() : ''
    const rawLimit = typeof input.limit === 'number' && Number.isFinite(input.limit) ? Math.floor(input.limit) : 20
    const limit = Math.max(1, Math.min(50, rawLimit))
    const matches = definitions.filter((def) => {
      const op = byName.get(def.name)
      if (!op) return false
      if (method && op.method !== method) return false
      if (!q) return true
      return def.name.toLowerCase().includes(q) || op.pattern.toLowerCase().includes(q) || def.description.toLowerCase().includes(q)
    })
    const items = matches.slice(0, limit).map((def) => {
      const op = byName.get(def.name)!
      return { name: def.name, method: op.method, path: `${API_BASE_PATH}${op.pattern}`, description: def.description, input_schema: def.input_schema }
    })
    const text = JSON.stringify({ total: matches.length, returned: items.length, operations: items })
    return {
      content: text.length > MAX_READ_CONTENT ? `${text.slice(0, MAX_READ_CONTENT)}… (narrow query or lower limit)` : text,
    }
  }
  if (name === API_DISPATCH_TOOL_NAME) {
    const target = typeof input.tool === 'string' ? input.tool.trim() : ''
    if (!target || target === API_CATALOG_TOOL_NAME || target === API_DISPATCH_TOOL_NAME) {
      return { content: 'Pass an exact api__* tool name from api__catalog in `tool`.', isError: true }
    }
    const resolvedName = byName.has(target) ? target : apiToolWireName(target.startsWith(API_TOOL_PREFIX) ? target.slice(API_TOOL_PREFIX.length) : target)
    const flattened: Record<string, unknown> = {}
    if (input.params && typeof input.params === 'object' && !Array.isArray(input.params)) {
      Object.assign(flattened, input.params as Record<string, unknown>)
    }
    if (input.query !== undefined) flattened.query = input.query
    if (input.body !== undefined) flattened.body = input.body
    return runApiTool(resolvedName, flattened, id, runtime)
  }
  const op = byName.get(name)
  if (!op) return { content: `Tool '${name}' does not exist on this API.`, isError: true }
  for (const p of op.params) {
    if (typeof input[p] !== 'string' || input[p] === '') {
      return { content: `Missing required path parameter '${p}' — pass a concrete id (read the matching list first).`, isError: true }
    }
  }
  const path = withQuery(pathFor(op, input), input.query)

  if (op.method === 'GET') {
    const out = await runtime.dispatch('GET', path)
    const contentType = out.headers['content-type'] ?? ''
    const text = out.body.toString('utf8')
    let payload: unknown
    if (/^image\//.test(contentType)) {
      payload = `(binary ${contentType.split(';')[0]}, ${out.body.length} bytes — shown to the user, not inlined)`
    } else if (text.length > MAX_READ_CONTENT) {
      payload = `${text.slice(0, MAX_READ_CONTENT)}… (truncated — read a narrower slice for the rest)`
    } else if (contentType.includes('application/json')) {
      // Parsed, not re-quoted: the model reads `{"body":{…}}`, never an
      // escaped-JSON-in-a-string it has to unescape mentally.
      try {
        payload = text ? JSON.parse(text) : null
      } catch {
        payload = text
      }
    } else {
      payload = text
    }
    const activity: ToolActivity = {
      id,
      tool: name,
      connector: 'Workspace API',
      connectorId: 'api',
      kind: 'read',
      status: 'done',
      summary: `GET ${API_BASE_PATH}${path} → ${out.status}`,
    }
    return { activity, content: JSON.stringify({ status: out.status, body: payload }), isError: out.status >= 400 }
  }

  // A mutation: propose, never execute. The op the card shows is byte-for-byte
  // what the confirm executes.
  const method = op.method as 'POST' | 'PATCH' | 'DELETE'
  const family = familyFor(op)
  const activity: ToolActivity = {
    id,
    tool: name,
    connector: 'Workspace API',
    connectorId: 'api',
    kind: 'action',
    status: 'proposed',
    family,
    op: { method, path, ...(input.body !== undefined ? { body: input.body } : {}) },
    summary: `Proposed: ${method} ${API_BASE_PATH}${path} — confirm to apply.`,
  }
  return { activity, content: 'Proposed to the user — awaiting their confirmation; not executed yet.' }
}
