import assert from 'node:assert/strict'
import { test } from 'node:test'
import { join } from 'node:path'
import { read, ROOT, stripComments } from '../../tests/helpers/source.ts'
import { EFFORT_BLURBS, endpointProtocolLabel, modelBlurb, modelCatalogSpecs } from './modelDescriptions.ts'

test('model descriptions stay outside the eager selection projection', () => {
  const source = stripComments(read(join(ROOT, 'src/lib/models.ts')))
  assert.doesNotMatch(source, /EFFORT_BLURBS|modelBlurb|modelDescriptions|legacyModelChoice|parseModelChoice|composeModelLabel/,
    'cold selection needs identities and effort choices, not deferred descriptions or legacy Routine parsing')
})

test('captions preserve unknown metadata and describe only fields supplied by the provider', () => {
  assert.equal(modelBlurb({ id: 'configured', label: 'configured' }), 'No metadata from this provider.')
  assert.equal(modelBlurb({ id: 'listed', label: 'Listed', blurb: 'Provider text', capabilities: { thinking: true },
    pricing: { inputPerMTok: 1, outputPerMTok: 2 }, deprecated: true }),
  'Provider text · thinking · $1/M in · $2/M out · deprecated')
  assert.equal(EFFORT_BLURBS.Unknown, undefined)
})

test('endpointProtocolLabel and modelCatalogSpecs expose touch-accessible catalog metadata without guessing absences', () => {
  assert.equal(endpointProtocolLabel(undefined), undefined)
  assert.equal(endpointProtocolLabel('anthropic-messages'), 'Anthropic Messages')
  assert.equal(endpointProtocolLabel('openai-responses'), 'OpenAI Responses')

  assert.deepEqual(modelCatalogSpecs({ id: 'bare', label: 'Bare' }), {
    limits: [],
    capabilities: [],
    pricing: undefined,
    deprecated: false,
  })

  assert.deepEqual(
    modelCatalogSpecs({
      id: 'claude-4',
      label: 'Claude 4',
      contextWindow: 200_000,
      maxOutputTokens: 16_384,
      capabilities: { toolUse: true, vision: true, thinking: true, adaptiveThinking: true },
      effortLevels: ['Low', 'High'],
      pricing: { inputPerMTok: 3, outputPerMTok: 15 },
      deprecated: true,
    }),
    {
      limits: ['200.0k context', '16.4k max out'],
      capabilities: ['tools', 'vision', 'adaptive thinking', 'effort: Low/High'],
      pricing: '$3/M in · $15/M out',
      deprecated: true,
    },
  )
})
