/** Display-only catalog prose, loaded with the deferred picker or provider page;
 * the eager model-selection projection must not pull this into cold startup. */
import { formatTokens, type EndpointProtocol, type ModelInfo } from '../../contract/index.ts'

/** Familiar provider-declared effort labels get a caption; unknown ones do not. */
export const EFFORT_BLURBS: Record<string, string> = {
  Low: 'Quick replies, minimal reasoning.',
  Medium: 'Balanced speed and depth.',
  High: 'Deeper, step-by-step reasoning.',
  xHigh: 'Extended reasoning for hard, multi-file work.',
  Max: 'Maximum reasoning for the hardest problems.',
}

/** Every fragment needs provider-supplied metadata; absence stays unknown. */
export function modelBlurb(m: ModelInfo): string {
  const bits = [
    ...(m.blurb ? [m.blurb] : []),
    ...(m.contextWindow ? [`${formatTokens(m.contextWindow)} context`] : []),
    ...(m.capabilities?.thinking ? ['thinking'] : []),
    ...(m.pricing ? [`$${m.pricing.inputPerMTok}/M in · $${m.pricing.outputPerMTok}/M out`] : []),
    ...(m.deprecated ? ['deprecated'] : []),
  ]
  return bits.join(' · ') || 'No metadata from this provider.'
}

export function endpointProtocolLabel(protocol?: EndpointProtocol): string | undefined {
  if (protocol === 'openai-responses') return 'OpenAI Responses'
  if (protocol === 'anthropic-messages') return 'Anthropic Messages'
  return undefined
}

export function modelCatalogSpecs(m: ModelInfo): {
  limits: string[]
  capabilities: string[]
  pricing?: string
  deprecated: boolean
} {
  const limits: string[] = []
  if (m.contextWindow !== undefined) limits.push(`${formatTokens(m.contextWindow)} context`)
  if (m.maxOutputTokens !== undefined) limits.push(`${formatTokens(m.maxOutputTokens)} max out`)

  const capabilities: string[] = []
  if (m.capabilities?.toolUse) capabilities.push('tools')
  if (m.capabilities?.vision) capabilities.push('vision')
  if (m.capabilities?.adaptiveThinking) capabilities.push('adaptive thinking')
  else if (m.capabilities?.thinking) capabilities.push('thinking')
  if (m.effortLevels && m.effortLevels.length > 0) {
    capabilities.push(`effort: ${m.effortLevels.join('/')}`)
  }

  const pricing = m.pricing
    ? `$${m.pricing.inputPerMTok}/M in · $${m.pricing.outputPerMTok}/M out`
    : undefined

  return {
    limits,
    capabilities,
    pricing,
    deprecated: m.deprecated === true,
  }
}
