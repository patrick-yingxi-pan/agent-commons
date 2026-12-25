/** Outbound URL and resolved-IP guard for model provider endpoints.
 *
 * Local/desktop deployments may legitimately target loopback model runtimes
 * (for example local OpenAI/Anthropic-compatible servers on 127.0.0.1 or [::1]),
 * while hosted web deployments (`DEPLOYMENT_PROFILE=web`) must fail closed on
 * loopback and private network targets unless an operator explicitly opts in
 * (`MODEL_ALLOW_LOOPBACK=1`). Cloud link-local metadata ranges are always refused.
 */
import { lookup as dnsLookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { isPublicAddress, MAX_OUTBOUND_URL_LENGTH, OutboundAddressError, parseOutboundEndpoint } from '../outboundAddressCore.mjs'

type Env = Record<string, string | undefined>
type LookupFn = (hostname: string) => Promise<Array<{ address: string }>>

function stripBrackets(hostname: string): string {
  return hostname.startsWith('[') && hostname.endsWith(']') ? hostname.slice(1, -1) : hostname
}

function isLinkLocalOrUnspecified(address: string): boolean {
  const family = isIP(address)
  if (family === 4) {
    const [a, b] = address.split('.').map(Number)
    return a === 0 || (a === 169 && b === 254)
  }
  if (family === 6) {
    const lower = address.toLowerCase()
    if (lower === '::' || lower === '0:0:0:0:0:0:0:0') return true
    if (lower.startsWith('::ffff:')) return isLinkLocalOrUnspecified(lower.slice(7))
    const first = Number.parseInt(lower.split(':')[0] || '0', 16)
    return Number.isFinite(first) && (first & 0xffc0) === 0xfe80
  }
  return false
}

export function isLoopbackHostname(hostname: string): boolean {
  const bare = stripBrackets(hostname).toLowerCase()
  return bare === '127.0.0.1' || bare === 'localhost' || bare === '0.0.0.0' || bare === '::1'
}

export function modelEndpointRequiresPublicHost(env: Env = process.env): boolean {
  return env.DEPLOYMENT_PROFILE === 'web' && env.MODEL_ALLOW_LOOPBACK !== '1'
}

/** Synchronous syntax + policy admission for model endpoints. Throws an error
 * without echoing secrets or upstream data. */
export function assertModelEndpointUrl(raw: string, env: Env = process.env): URL {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > MAX_OUTBOUND_URL_LENGTH) {
    throw new OutboundAddressError()
  }
  if (modelEndpointRequiresPublicHost(env)) {
    return parseOutboundEndpoint(raw.trim(), 'public')
  }
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    throw new OutboundAddressError()
  }
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password || !url.hostname) {
    throw new OutboundAddressError()
  }
  if (/[\u0000-\u0020\u007f-\u009f]/.test(raw) || raw.includes('#')) {
    throw new OutboundAddressError()
  }
  const literal = stripBrackets(url.hostname)
  if (isIP(literal) !== 0 && isLinkLocalOrUnspecified(literal)) {
    throw new OutboundAddressError()
  }
  return url
}

/** Pre-egress DNS validation for model endpoints. Always rejects link-local
 * metadata addresses; in hosted web mode requires every resolved IP to be
 * globally routable (`isPublicAddress`). */
export async function assertModelEndpointEgress(
  rawUrl: string,
  env: Env = process.env,
  lookup: LookupFn = (hostname) => dnsLookup(hostname, { all: true, verbatim: true }),
): Promise<URL> {
  const url = assertModelEndpointUrl(rawUrl, env)
  const requirePublic = modelEndpointRequiresPublicHost(env)
  const literal = stripBrackets(url.hostname)
  if (isIP(literal) !== 0) {
    if (isLinkLocalOrUnspecified(literal)) throw new OutboundAddressError()
    if (requirePublic && !isPublicAddress(literal)) throw new OutboundAddressError()
    return url
  }
  // In local/desktop/dev mode, only inspect DNS when not an obvious local name
  // if needed; checking DNS unconditionally protects against DNS rebinding to
  // link-local cloud metadata (169.254.169.254) as well as web-profile SSRF.
  let records: Array<{ address: string }>
  try {
    records = await lookup(literal)
  } catch {
    // Let local non-web mode fall through to fetch's own network failure unless
    // strict public enforcement is active (web mode fails closed on DNS errors).
    if (requirePublic) throw new OutboundAddressError()
    return url
  }
  if (!records.length && requirePublic) throw new OutboundAddressError()
  for (const record of records) {
    if (isLinkLocalOrUnspecified(record.address)) throw new OutboundAddressError()
    if (requirePublic && !isPublicAddress(record.address)) throw new OutboundAddressError()
  }
  return url
}
