import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { anthropicMessagesClient } from './anthropicMessages.ts'
import { API_CATALOG_TOOL_NAME, API_DISPATCH_TOOL_NAME, MAX_API_TOOL_NAME_LENGTH, OPENAI_MAX_TOOLS, deriveApiTools, runApiTool } from './apiTools.ts'
import { endpointExecution } from './endpointExecution.ts'
import { assertModelEndpointEgress, assertModelEndpointUrl } from './endpointOutbound.ts'
import { EndpointHttpError, fetchEndpointWithRetry } from './endpointRequest.ts'
import { EndpointResponseError, openaiResponsesClient } from './openaiResponses.ts'
import { generateReply } from '../generate.ts'
import { buildRouter } from '../routes/index.ts'
import { catalogOf } from '../apiSurface.ts'
import { validateProviderProtocolConfig } from '../routes/providerConnection.ts'
import { DEFAULT_AGENT } from '../data/workers.ts'

test('assertModelEndpointUrl and egress block metadata IPs everywhere and enforce public HTTPS in web profile', async () => {
  for (const bad of ['http://169.254.169.254/latest/meta-data', 'http://[fe80::1]:8080/v1', 'https://user:pass@api.example.com/v1', 'ftp://api.example.com']) {
    assert.throws(() => assertModelEndpointUrl(bad, {}), /Invalid outbound endpoint/)
  }
  assert.doesNotThrow(() => assertModelEndpointUrl('http://127.0.0.1:11434/v1', { DEPLOYMENT_PROFILE: 'desktop' }))
  assert.doesNotThrow(() => assertModelEndpointUrl('http://[::1]:11434/v1', { DEPLOYMENT_PROFILE: 'desktop' }))

  const webEnv = { DEPLOYMENT_PROFILE: 'web' }
  for (const bad of ['http://127.0.0.1:8788', 'https://127.0.0.1:8788', 'https://10.0.0.5/v1', 'http://api.openai.com/v1', 'https://localhost/v1']) {
    assert.throws(() => assertModelEndpointUrl(bad, webEnv), /Invalid outbound endpoint/)
  }
  assert.doesNotThrow(() => assertModelEndpointUrl('https://api.openai.com/v1', webEnv))
  assert.doesNotThrow(() => assertModelEndpointUrl('http://127.0.0.1:8788', { DEPLOYMENT_PROFILE: 'web', MODEL_ALLOW_LOOPBACK: '1' }))

  await assert.rejects(
    assertModelEndpointEgress('https://rebind.example/v1', webEnv, async () => [{ address: '10.0.0.1' }]),
    /Invalid outbound endpoint/,
  )
  await assert.rejects(
    assertModelEndpointEgress('http://metadata.example/v1', {}, async () => [{ address: '169.254.169.254' }]),
    /Invalid outbound endpoint/,
  )
  await assert.doesNotReject(
    assertModelEndpointEgress('https://api.openai.com/v1', webEnv, async () => [{ address: '104.18.7.192' }]),
  )
})

test('validateProviderProtocolConfig enforces endpoint URL policy on create', () => {
  assert.throws(
    () => validateProviderProtocolConfig({ protocol: 'anthropic-messages', baseURL: 'http://169.254.169.254/v1', model: 'claude-sonnet' }),
    /baseURL must be a valid HTTP or HTTPS URL/,
  )
})

test('endpointExecution recognizes IPv6 [::1] loopback when MODEL_INLINE is disabled', () => {
  assert.equal(
    endpointExecution({}, { MODEL_INLINE: '0', ANTHROPIC_BASE_URL: 'http://[::1]:11434' }),
    'configured',
  )
})

test('anthropicMessagesClient never leaks ambient ANTHROPIC_AUTH_TOKEN or ANTHROPIC_CUSTOM_HEADERS', async () => {
  const prevAuth = process.env.ANTHROPIC_AUTH_TOKEN
  const prevCustom = process.env.ANTHROPIC_CUSTOM_HEADERS
  process.env.ANTHROPIC_AUTH_TOKEN = 'ambient-bearer-secret-must-not-leak'
  process.env.ANTHROPIC_CUSTOM_HEADERS = 'X-Ambient-Secret: leaked-custom-header'
  try {
    let seenHeaders: Headers | undefined
    const client = anthropicMessagesClient('https://custom.example', 'provider-key', async (_url, init) => {
      seenHeaders = new Headers(init?.headers)
      return Response.json({
        id: 'msg_1', type: 'message', role: 'assistant', model: 'm',
        content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn', stop_sequence: null,
        usage: { input_tokens: 1, output_tokens: 1 },
      })
    }, 0)
    await client.messages.create({ model: 'm', max_tokens: 8, messages: [{ role: 'user', content: 'hi' }] })
    assert.ok(seenHeaders)
    assert.equal(seenHeaders.get('authorization'), null, 'ANTHROPIC_AUTH_TOKEN must not be sent')
    assert.equal(seenHeaders.get('x-ambient-secret'), null, 'ANTHROPIC_CUSTOM_HEADERS must not leak')
    assert.equal(seenHeaders.get('x-api-key'), 'provider-key')
  } finally {
    if (prevAuth === undefined) delete process.env.ANTHROPIC_AUTH_TOKEN
    else process.env.ANTHROPIC_AUTH_TOKEN = prevAuth
    if (prevCustom === undefined) delete process.env.ANTHROPIC_CUSTOM_HEADERS
    else process.env.ANTHROPIC_CUSTOM_HEADERS = prevCustom
  }
})

test('anthropicMessagesClient rejects oversized JSON responses above 8 MiB', async () => {
  const client = anthropicMessagesClient('https://custom.example', 'k', async () => {
    const chunk = new Uint8Array(1024 * 1024)
    let sent = 0
    return new Response(new ReadableStream({
      pull(controller) {
        if (sent >= 9) { controller.close(); return }
        sent += 1
        controller.enqueue(chunk)
      },
    }), { status: 200, headers: { 'content-type': 'application/json' } })
  }, 0)
  await assert.rejects(
    client.messages.create({ model: 'm', max_tokens: 8, messages: [{ role: 'user', content: 'hi' }] }),
    (error) => error instanceof EndpointResponseError && /size limit/i.test(error.message),
  )
})

test('401/403 responses carrying Retry-After do not set retryWaitUnfulfilled', async () => {
  for (const status of [401, 403, 404]) {
    await assert.rejects(
      fetchEndpointWithRetry('https://api.example.com/v1/messages', { method: 'POST', signal: AbortSignal.timeout(5_000) }, async () =>
        new Response('{}', { status, headers: { 'retry-after': '120' } }), 0),
      (error) => error instanceof EndpointHttpError && error.status === status && error.retryWaitUnfulfilled === false,
    )
  }
})

test('every derived in-session API tool name fits the 64-character provider limit and api__catalog/api__call bridge reads and proposals', async () => {
  const catalog = catalogOf(buildRouter())
  const { definitions, byName } = deriveApiTools(catalog)
  assert.ok(definitions.length > 100)
  for (const def of definitions) {
    assert.ok(def.name.length <= MAX_API_TOOL_NAME_LENGTH, `tool name exceeds 64 chars: ${def.name} (${def.name.length})`)
    assert.ok(byName.has(def.name))
  }
  assert.equal(byName.size, definitions.length, 'hashed wire names remain collision-free')

  const runtime = {
    catalog,
    dispatch: async (method: string, path: string) => ({
      status: 200, headers: { 'content-type': 'application/json' }, body: Buffer.from(JSON.stringify({ method, path })),
    }),
  }
  const listed = await runApiTool(API_CATALOG_TOOL_NAME, { query: 'usage', method: 'GET', limit: 5 }, 'tc-cat', runtime)
  assert.ok(listed && !listed.isError)
  const parsed = JSON.parse(listed.content)
  assert.ok(parsed.operations.some((op: { name: string }) => op.name === 'api__get_usage'))

  const read = await runApiTool(API_DISPATCH_TOOL_NAME, { tool: 'api__get_usage', query: {} }, 'tc-read', runtime)
  assert.ok(read && !read.isError && read.activity?.kind === 'read' && read.activity.status === 'done')

  const prop = await runApiTool(API_DISPATCH_TOOL_NAME, { tool: 'api__post_sessions', body: { title: 'Test' } }, 'tc-prop', runtime)
  assert.ok(prop && !prop.isError && prop.activity?.kind === 'action' && prop.activity.status === 'proposed')
})

test('OpenAI Responses folds full router catalog under 128 tools, falls back on unsupported encrypted_content 400, and drops bare reasoning items on replay', async (t) => {
  const bodies: Array<Record<string, unknown>> = []
  let round = 0
  const server = createServer((req, res) => {
    let raw = ''
    req.setEncoding('utf8')
    req.on('data', (c) => { raw += c })
    req.on('end', () => {
      const parsed = JSON.parse(raw) as Record<string, unknown>
      bodies.push(parsed)
      // Simulate a non-reasoning model rejecting include: ['reasoning.encrypted_content']
      if (Array.isArray(parsed.include) && parsed.include.includes('reasoning.encrypted_content')) {
        res.writeHead(400, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ error: { message: 'Encrypted content is not supported with this model.', param: 'include' } }))
        return
      }
      round += 1
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      if (round === 1) {
        const resp = {
          id: 'resp_1', status: 'completed', model: parsed.model,
          output: [
            { id: 'rs_bare_no_encrypted', type: 'reasoning', summary: [] },
            { id: 'fc_1', type: 'function_call', call_id: 'call_1', name: API_DISPATCH_TOOL_NAME, arguments: JSON.stringify({ tool: 'api__get_usage', query: {} }), status: 'completed' },
          ],
          usage: { input_tokens: 10, output_tokens: 5 },
        }
        res.end(`data: ${JSON.stringify({ type: 'response.created', response: { id: 'resp_1' } })}\n\ndata: ${JSON.stringify({ type: 'response.completed', response: resp })}\n\n`)
      } else {
        const resp = {
          id: 'resp_2', status: 'completed', model: parsed.model,
          output: [{ id: 'msg_2', type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: 'Usage checked.' }] }],
          usage: { input_tokens: 12, output_tokens: 4 },
        }
        res.end(`data: ${JSON.stringify({ type: 'response.created', response: { id: 'resp_2' } })}\n\ndata: ${JSON.stringify({ type: 'response.output_text.delta', delta: 'Usage checked.' })}\n\ndata: ${JSON.stringify({ type: 'response.completed', response: resp })}\n\n`)
      }
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const port = (server.address() as { port: number }).port

  const catalog = catalogOf(buildRouter())
  const reply = await generateReply(
    { id: 's-1', title: 'Test' },
    DEFAULT_AGENT,
    'Check usage',
    { onStart: () => {}, onDelta: () => {} },
    undefined,
    { protocol: 'openai-responses', baseURL: `http://127.0.0.1:${port}/v1`, model: 'gpt-4.1-test' },
    undefined,
    [],
    {
      catalog,
      dispatch: async () => ({ status: 200, headers: { 'content-type': 'application/json' }, body: Buffer.from('{"ok":true}') }),
    },
  )

  assert.equal(reply.outcome, 'ok')
  assert.equal(reply.message.content, 'Usage checked.')
  assert.equal(bodies.length, 3, 'initial 400 with include → retry without include → continuation without include')
  assert.equal(Array.isArray(bodies[0].tools) && bodies[0].tools.length <= OPENAI_MAX_TOOLS, true, 'folded under 128-tool cap')
  assert.equal(Object.hasOwn(bodies[1], 'include'), false, 'retry omitted unsupported encrypted_content include')
  assert.equal(Object.hasOwn(bodies[2], 'include'), false, 'cached omission avoided repeating 400 on round 2')
  const replayedInput = bodies[2].input as Array<Record<string, unknown>>
  assert.equal(replayedInput.some((item) => item.id === 'rs_bare_no_encrypted'), false, 'bare reasoning without encrypted_content must not replay under store:false')
})

test('openaiResponsesClient rejects message items with non-completed status', async () => {
  const client = openaiResponsesClient('https://api.example.com/v1', 'k', async () => Response.json({
    id: 'resp_inc', status: 'completed', model: 'gpt-5',
    output: [{ id: 'msg_1', type: 'message', role: 'assistant', status: 'in_progress', content: [{ type: 'output_text', text: 'partial' }] }],
    usage: { input_tokens: 5, output_tokens: 3 },
  }), 0)
  const msg = await client.messages.create({ model: 'gpt-5', max_tokens: 32, messages: [{ role: 'user', content: 'hi' }] })
  assert.equal(msg.stop_reason, null)
})
