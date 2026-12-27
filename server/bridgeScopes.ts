/** Shared grant predicates for mediated invocation and served Bridge sources. */
import type { BridgeCapability, CapabilityRequest } from '../contract/index.ts'

/** Does a granted scope admit `target`? `'*'` admits everything; otherwise
 *  `target` must equal the scope or sit strictly under it on a `/` or space boundary,
 *  with no null bytes, backslashes, or `.` / `..` traversal segments. */
export function scopeMatches(grant: string, target: string): boolean {
  if (grant === '*') return true
  if (target.includes('\0') || target.includes('\\')) return false
  if (target === grant) return true
  if (target.startsWith(`${grant}/`)) {
    const sub = target.slice(grant.length + 1)
    return sub.length > 0 && sub.split('/').every((seg) => seg.length > 0 && seg !== '.' && seg !== '..')
  }
  if (target.startsWith(`${grant} `)) {
    const rest = target.slice(grant.length + 1)
    return !/(?:^|[/\s])\.\.(?:$|[/\s])/.test(rest)
  }
  return false
}

export function isGranted(
  bridge: { capabilities: readonly BridgeCapability[] },
  capability: CapabilityRequest['capability'],
  target: string,
): boolean {
  const cap = bridge.capabilities.find((c) => c.type === capability)
  return !!cap && cap.scopes.some((s) => scopeMatches(s, target))
}
