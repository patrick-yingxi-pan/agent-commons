/** Response + request helpers shared by every route. Keeps the routes free of
 *  header/JSON boilerplate and gives one place for the error envelope + CORS. */
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { ApiError, ApiErrorCode } from '../../contract/index.ts'

/** The per-request context a route handler receives. */
export interface Ctx {
  req: IncomingMessage
  res: ServerResponse
  /** Path params captured from the route pattern (`/sessions/:id` → `{id}`). */
  params: Record<string, string>
  /** Parsed request URL (query via `url.searchParams`). */
  url: URL
  /** Parse the JSON request body (empty body → `{}`). */
  body<T>(options?: { maxBytes: number }): Promise<T>
}

/** Permissive CORS — the dev UI is same-origin via the Vite proxy, but a native
 *  host or a separate dev port may hit the server cross-origin. */
/** CORS origin policy (multi-account P6). The dev default stays `*` — the UI is
 *  same-origin behind the Vite proxy / the production server, so the wildcard
 *  only widens what OTHER origins may read, and dev convenience wins. A real
 *  deployment sets `CORS_ORIGIN` to the app origin: cookies are credentials, and
 *  browsers refuse `Access-Control-Allow-Origin: *` on credentialed cross-origin
 *  requests — pinning the origin (+ Allow-Credentials) is the correct posture. */
const CORS_ORIGIN = process.env.CORS_ORIGIN || '*'

export const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': CORS_ORIGIN,
  ...(CORS_ORIGIN !== '*' ? { 'Access-Control-Allow-Credentials': 'true', Vary: 'Origin' } : {}),
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
  // (The two MCP-* entries let a BROWSER-hosted MCP client preflight the `/mcp`
  // door — the Streamable HTTP transport sends them; access-parity INV-11.)
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, Idempotency-Key, X-Account-Transition-Source, X-Share-Link-Token, x-user-id, x-tenant-id, x-user-role, MCP-Protocol-Version, Mcp-Session-Id',
  // The identity-echo tripwire (multi-account §5.5) must be readable cross-origin.
  'Access-Control-Expose-Headers': 'x-resolved-tenant, X-Request-Id, ETag',
}

/** Baseline security headers on every response (design F5). `nosniff` stops content-type
 *  sniffing of API/JSON; `DENY` + `frame-ancestors 'none'` forbid framing the UI
 *  (clickjacking); `no-referrer` avoids leaking URLs. Light-touch — a full CSP for the
 *  app shell would be tuned in `server/index.ts` where the HTML is served. */
const STATIC_SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "frame-ancestors 'none'",
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
}

const HSTS_HEADER = 'Strict-Transport-Security'
const HSTS_VALUE = 'max-age=31536000; includeSubDomains'

function dynamicHeadersProxy(readCurrent: () => Record<string, string>): Record<string, string> {
  return new Proxy({} as Record<string, string>, {
    get(_target, prop) {
      const current = readCurrent()
      return typeof prop === 'string' ? current[prop] : Reflect.get(current, prop)
    },
    has(_target, prop) {
      return prop in readCurrent()
    },
    ownKeys() {
      return Reflect.ownKeys(readCurrent())
    },
    getOwnPropertyDescriptor(_target, prop) {
      const current = readCurrent()
      return typeof prop === 'string' && Object.hasOwn(current, prop)
        ? { configurable: true, enumerable: true, writable: false, value: current[prop] }
        : undefined
    },
  })
}

function currentSecurityHeaders(): Record<string, string> {
  const profile = process.env.DEPLOYMENT_PROFILE?.trim()
  return profile && profile !== 'desktop'
    ? { ...STATIC_SECURITY_HEADERS, [HSTS_HEADER]: HSTS_VALUE }
    : { ...STATIC_SECURITY_HEADERS }
}

export const SECURITY_HEADERS: Record<string, string> = dynamicHeadersProxy(currentSecurityHeaders)

/** Headers on every buffered response: CORS + security. The one source of truth so a
 *  new response sender (idempotency replay, SSE) can't silently drop the security set. */
export const BASE_HEADERS: Record<string, string> = dynamicHeadersProxy(() => ({
  ...CORS_HEADERS,
  ...currentSecurityHeaders(),
}))

export function sendJson(res: ServerResponse, body: unknown, status = 200): void {
  const payload = JSON.stringify(body)
  res.writeHead(status, { ...BASE_HEADERS, 'Content-Type': 'application/json; charset=utf-8' })
  res.end(payload)
}

/** Stream raw bytes with a content type — for served image/binary content (a
 *  `GET /fs/content` response, used directly as an `<img src>`). Mirrors the
 *  static-asset byte path in server/index.ts: write the Buffer verbatim so binary
 *  isn't corrupted by a UTF-8 round-trip. */
export function sendBytes(res: ServerResponse, bytes: Uint8Array, contentType: string): void {
  // Served content renders as an `<img src>`, never as a navigated document — so
  // a hostile SVG (script in the served tree, or a writable CONTEXT_*_ROOT) must
  // not execute as same-origin HTML if the URL is opened directly. `nosniff`
  // pins the declared type, and a `sandbox` CSP neutralizes any active content in
  // the byte payload without affecting `<img>` decoding.
  res.writeHead(200, {
    ...BASE_HEADERS,
    'Content-Type': contentType,
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': 'sandbox',
    'Cache-Control': 'no-store',
  })
  // `end` accepts a string in the ambient types; the Buffer's bytes are written
  // verbatim at runtime (same as the static-asset path). Cast through unknown.
  res.end(bytes as unknown as string)
}

/** A weak ETag validator derived from the serialized body — a fast,
 *  non-cryptographic FNV-1a hash plus the byte length. Weak (`W/`) is the right
 *  semantics: it validates the JSON *encoding* of a resource, not byte-for-byte
 *  octet equality. Dependency-free (no `node:crypto`), good enough for cache revalidation. */
export function weakETag(payload: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < payload.length; i++) {
    h ^= payload.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return `W/"${(h >>> 0).toString(16)}-${payload.length.toString(16)}"`
}

/** Send JSON with an `ETag`, honouring `If-None-Match`: a matching validator returns
 *  304 (empty body) so an unchanged resource isn't re-sent. For cacheable reads whose
 *  body is stable within a process (`/capabilities`) or changes only on edits
 *  (`/relations`). The correlation-id header (set earlier via `setHeader`) survives the
 *  `writeHead` below, so a 304 is still traceable. */
export function sendJsonCached(ctx: Ctx, body: unknown, status = 200): void {
  const payload = JSON.stringify(body)
  const etag = weakETag(payload)
  if (headerValue(ctx.req.headers, 'if-none-match') === etag) {
    ctx.res.writeHead(304, { ...BASE_HEADERS, ETag: etag })
    ctx.res.end()
    return
  }
  ctx.res.writeHead(status, {
    ...BASE_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    ETag: etag,
  })
  ctx.res.end(payload)
}

/** Send a plain-text body — for the Prometheus `/metrics` scrape (text exposition
 *  format), which isn't JSON. */
export function sendText(res: ServerResponse, text: string, contentType = 'text/plain; charset=utf-8'): void {
  res.writeHead(200, { ...BASE_HEADERS, 'Content-Type': contentType })
  res.end(text)
}

const STATUS_FOR: Record<ApiErrorCode, number> = {
  bad_request: 400,
  unauthorized: 401,
  not_found: 404,
  forbidden: 403,
  conflict: 409,
  gone: 410,
  capability_unavailable: 409,
  limit_exceeded: 429,
  upstream_unavailable: 502,
  relay_offline: 503,
  relay_busy: 503,
  storage_unavailable: 503,
  internal: 500,
}

export function sendError(res: ServerResponse, code: ApiErrorCode, message: string): void {
  const body: ApiError = { error: { code, message } }
  sendJson(res, body, STATUS_FOR[code])
}

/** Read a single request header value. Node lower-cases incoming header names and
 *  may deliver a repeated header as an array; this normalizes both to one string
 *  (or undefined). Shared by the idempotency + identity seams. */
export function headerValue(
  headers: Record<string, string | string[] | undefined> | undefined,
  name: string,
): string | undefined {
  const v = headers?.[name.toLowerCase()]
  return Array.isArray(v) ? v[0] : v
}

/** Max request body — guards against a client exhausting memory. The API only
 *  ever posts small JSON (a message, an op, an id), so 1 MB is generous. */
const MAX_BODY_BYTES = 1024 * 1024

/** Read and JSON-parse the request body. Returns `{}` for an empty body so
 *  handlers can destructure without guarding; rejects past the size cap. */
export function readBody<T>(req: IncomingMessage, options?: { maxBytes: number }): Promise<T> {
  const maxBytes = options?.maxBytes ?? MAX_BODY_BYTES
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > 16 * MAX_BODY_BYTES) {
    return Promise.reject(new Error('invalid request body budget'))
  }
  return new Promise((resolve, reject) => {
    const chunks: Uint8Array[] = []
    let size = 0
    let failed = false
    req.on('data', (c) => {
      const chunk = c as Uint8Array
      if (failed) return
      size += chunk.length
      if (size > maxBytes) {
        failed = true
        chunks.length = 0
        reject(new Error('request body too large'))
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (failed) return
      if (chunks.length === 0) return resolve({} as T)
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')) as T)
      } catch (err) {
        reject(err)
      }
    })
    req.on('error', reject)
  })
}
