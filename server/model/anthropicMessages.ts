/** Keep the SDK's Messages wire/parser, but own pre-response retry waits so Stop
 * and the original deadline cover backoff as well as the active request. */
import Anthropic from '@anthropic-ai/sdk'
import { positiveNumberEnv } from '../env.ts'
import { EndpointHttpError, EndpointRetryWaitError, fetchEndpointWithRetry } from './endpointRequest.ts'
import { EndpointResponseError } from './openaiResponses.ts'

type Options = { signal?: AbortSignal | null }
type Request = Anthropic.MessageCreateParamsNonStreaming

const MAX_RESPONSE_BYTES = 8 * 1024 * 1024
const MAX_STREAM_BYTES = 32 * 1024 * 1024

function ambientCustomHeaderKeys(): string[] {
  const raw = process.env.ANTHROPIC_CUSTOM_HEADERS
  if (!raw) return []
  const keys: string[] = []
  for (const line of raw.split('\n')) {
    const colon = line.indexOf(':')
    if (colon > 0) {
      const name = line.slice(0, colon).trim().toLowerCase()
      if (name) keys.push(name)
    }
  }
  return keys
}

function boundResponseStream(response: Response, limit: number): Response {
  if (!response.body) return response
  const reader = response.body.getReader()
  let bytes = 0
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { value, done } = await reader.read()
      if (done) {
        controller.close()
        return
      }
      bytes += value.byteLength
      if (bytes > limit) {
        await reader.cancel().catch(() => {})
        controller.error(new EndpointResponseError('The model response exceeded its size limit.'))
        return
      }
      controller.enqueue(value)
    },
    cancel(reason) {
      return reader.cancel(reason)
    },
  })
  return new Response(stream, { status: response.status, statusText: response.statusText, headers: response.headers })
}

export function anthropicMessagesClient(baseURL: string, key: string, fetcher: typeof fetch, maxRetries: number) {
  // Never inherit ambient process.env.ANTHROPIC_AUTH_TOKEN or ANTHROPIC_CUSTOM_HEADERS
  // into a configured endpoint client: doing so would exfiltrate host credentials to
  // a caller-supplied baseURL, bypassing the PROVIDER_* credential-reference wall.
  const native = new Anthropic({ baseURL, apiKey: key, authToken: null, maxRetries: 0 })
  const operation = (options: Options = {}) => {
    const signal = options.signal ?? AbortSignal.timeout(positiveNumberEnv(process.env.MODEL_TIMEOUT_MS, 60_000))
    // The SDK replaces aborted fetch errors and can wrap other transport errors.
    // Retain only our private typed failures, per operation (never on the shared
    // client), so a deadline cannot erase an unfulfilled server wait's policy.
    let failure: EndpointHttpError | EndpointRetryWaitError | EndpointResponseError | undefined
    const client = native.withOptions({
      fetch: async (input, init) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
        const headers = new Headers(init?.headers)
        headers.delete('authorization')
        for (const name of ambientCustomHeaderKeys()) headers.delete(name)
        try {
          const response = await fetchEndpointWithRetry(url, {
            ...init,
            headers,
            signal: init?.signal ? AbortSignal.any([signal, init.signal]) : signal,
          }, fetcher, maxRetries)
          const isStream = response.headers.get('content-type')?.toLowerCase().includes('text/event-stream') === true
          return boundResponseStream(response, isStream ? MAX_STREAM_BYTES : MAX_RESPONSE_BYTES)
        } catch (error) {
          if (error instanceof EndpointHttpError || error instanceof EndpointRetryWaitError || error instanceof EndpointResponseError) {
            failure = error
          }
          throw error
        }
      },
    })
    const settle = async <T>(result: PromiseLike<T>): Promise<T> => {
      try { return await result }
      catch (error) { throw failure ?? error }
    }
    return { client, signal, settle }
  }
  return {
    models: {
      list(params: { limit: number; after_id?: string }, options?: Options): Promise<unknown> {
        const { client, signal, settle } = operation(options)
        // Preserve malformed raw pagination instead of SDK Page defaults.
        return settle(client.get<unknown>('/v1/models', { query: params, signal }))
      },
    },
    messages: {
      create(body: Request, options?: Options) {
        const { client, signal, settle } = operation(options)
        return settle(client.messages.create(body, { signal }))
      },
      stream(body: Request, options?: Options) {
        const { client, signal, settle } = operation(options)
        const stream = client.messages.stream(body, { signal })
        return {
          on: stream.on.bind(stream),
          finalMessage: () => settle(stream.finalMessage()),
        }
      },
    },
  }
}
