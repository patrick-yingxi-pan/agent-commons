/** Minimal ambient declarations for the Node built-ins the mock server uses, so
 *  the server type-checks against the shared contract without pulling in the full
 *  `@types/node` dev dependency (the prototype stays zero-install — Node 26 runs
 *  the TypeScript directly). Only the surface we actually touch is declared. */

declare module 'node:http' {
  export interface IncomingMessage {
    statusCode?: number
    complete: boolean
    destroy(error?: Error): void
    url?: string
    method?: string
    headers: Record<string, string | string[] | undefined>
    on(event: 'data', cb: (chunk: unknown) => void): void
    on(event: 'end', cb: () => void): void
    on(event: 'error', cb: (err: unknown) => void): void
    on(event: 'close', cb: () => void): void
  }
  export interface ClientRequest {
    write(chunk: string | Uint8Array): boolean
    end(body?: Uint8Array): void
    destroy(error?: Error): void
    on(event: 'error', callback: (error: unknown) => void): void
    on(event: 'timeout', callback: () => void): void
    on(event: 'upgrade', callback: (response: IncomingMessage, socket: { destroy(): void }) => void): void
  }
  export interface RequestOptions {
    method: string
    headers: Record<string, string>
    timeout?: number
    agent?: false
    autoSelectFamily?: boolean
    family?: number
    maxHeaderSize?: number
    rejectUnauthorized?: true
    lookup?(host: string, options: unknown, callback: (error: Error | null, address: string, family: number) => void): void
  }
  export function request(url: URL, options: RequestOptions, callback: (response: IncomingMessage) => void): ClientRequest
  export interface ServerResponse {
    getHeader?(name: string): string | number | string[] | undefined
    writeHead(status: number, headers?: Record<string, string>): ServerResponse
    setHeader(name: string, value: string | number | string[]): void
    write(chunk: string): boolean
    end(chunk?: string | Uint8Array): void
    flushHeaders?(): void
    writableEnded: boolean
    on(event: 'close', cb: () => void): void
  }
  export interface Server {
    listen(port: number, host: string, cb?: () => void): Server
    listen(port: number, cb?: () => void): Server
    /** Stop accepting new connections; the callback fires once all are closed. */
    close(cb?: (err?: Error) => void): Server
    /** Force-close all active connections (Node 18.2+) — used to bound a drain so a
     *  long-lived stream (SSE) can't hold the close() open indefinitely. */
    closeAllConnections?(): void
    /** Server events ('error' on a port clash — the dev boot reports it). */
    on(event: string, listener: (...args: never[]) => void): Server
  }
  export function createServer(
    handler: (req: IncomingMessage, res: ServerResponse) => void,
  ): Server
}

declare module 'node:https' {
  export { request } from 'node:http'
}
declare module 'node:dns/promises' {
  export function lookup(host: string, options: { all: true; verbatim: true }): Promise<Array<{ address: string; family: number }>>
}
declare module 'node:net' {
  export function isIP(address: string): 0 | 4 | 6
}

declare module 'node:fs' {
  export function readFileSync(path: string): { toString(): string } & Uint8Array
  export function readFileSync(path: string, encoding: string): string
  export function existsSync(path: string): boolean
  export interface Stats {
    isFile(): boolean
    isDirectory(): boolean
    isSymbolicLink(): boolean
    size: number
    mtimeMs: number
    ctimeMs: number
    mode: number
    dev: number
    ino: number
  }
  export function statSync(path: string): Stats
  export function lstatSync(path: string): Stats
  export function fstatSync(fd: number): Stats
  export function realpathSync(path: string): string
  export function openSync(path: string, flags: string | number): number
  export function closeSync(fd: number): void
  export function fsyncSync(fd: number): void
  export function linkSync(existingPath: string, newPath: string): void
  export function readSync(fd: number, buffer: Uint8Array, offset: number, length: number, position: number): number
  export const constants: { O_RDONLY: number; O_NOFOLLOW?: number; O_NONBLOCK?: number }
  export function readdirSync(path: string): string[]
  export function readdirSync(path: string, options: { withFileTypes: true }): Dirent[]
  export interface Dirent {
    name: string
    isFile(): boolean
    isDirectory(): boolean
    isSymbolicLink?(): boolean
  }
  export interface Dir {
    readSync(): Dirent | null
    closeSync(): void
  }
  export function opendirSync(path: string): Dir
  export function chmodSync(path: string, mode: number): void
  export function mkdtempSync(prefix: string): string
  export function writeFileSync(path: string, data: string, options?: { mode?: number }): void
  export function renameSync(oldPath: string, newPath: string): void
  export function mkdirSync(path: string, options?: { recursive?: boolean; mode?: number }): void
  export function rmSync(path: string, options?: { force?: boolean; recursive?: boolean }): void
}

declare module 'node:os' {
  export function hostname(): string
  export function tmpdir(): string
}

declare module 'node:path' {
  export function join(...parts: string[]): string
  export function extname(p: string): string
  export function resolve(...parts: string[]): string
  export function dirname(p: string): string
  export function basename(p: string, ext?: string): string
  export function relative(from: string, to: string): string
  export function isAbsolute(p: string): boolean
  export const sep: string
}

declare module 'node:url' {
  export function fileURLToPath(url: string | URL): string
}

declare module 'node:module' {
  /** Returns a CommonJS `require` bound to `path` — used to load `node:sqlite`
   *  lazily from ESM without an async dynamic import (see persistence/sqlite.ts). */
  export function createRequire(path: string | URL): {
    (id: string): unknown
    resolve(id: string): string
  }
  /** Erase TypeScript syntax from source (the runtime's own type stripper) — the
   *  `GET /connector` route serves the checked-in connector TS as plain JS so a
   *  public user can run it with any Node, no repo clone (spec MODEL-14). */
  export function stripTypeScriptTypes(code: string, options?: { mode?: 'strip' | 'transform' }): string
}

declare module 'node:crypto' {
  /** Constant-time buffer comparison (throws if lengths differ) — for secret compares. */
  export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean
  /** Cryptographically random bytes — rendezvous-secret minting (server/relay.ts). */
  export function randomBytes(size: number): { toString(encoding: string): string }
  /** Streaming hash — SHA-256 of the rendezvous secret (only the hash persists). */
  export function createHash(algorithm: string): {
    update(data: string): { digest(encoding: string): string }
  }
  /** Keyed MAC — the session cookie's signature (server/auth.ts). */
  export function createHmac(algorithm: string, key: string | Uint8Array): {
    update(data: string): {
      /** No encoding ⇒ raw bytes (the session MAC compares them constant-time). */
      digest(): Buffer
      digest(encoding: string): string
    }
  }
  /** RFC-4122 id — account/session ids that must not be guessable. */
  export function randomUUID(): string
  /** Password KDF (server/accounts.ts) — the demo credential store's hash. */
  export function scryptSync(password: string, salt: string | Uint8Array, keylen: number): Buffer
}

declare const process: {
  env: Record<string, string | undefined>
  argv: string[]
  cwd(): string
  pid: number
  platform: string
  stdin: {
    on(event: 'data', cb: (chunk: unknown) => void): void
    on(event: 'end' | 'close', cb: () => void): void
  }
  stdout: { write(chunk: string | Uint8Array): boolean }
  stderr: { write(chunk: string | Uint8Array): boolean }
  exit(code?: number): never
  on(event: string, listener: (...args: unknown[]) => void): void
}

/** Buffer as a TYPE as well as a value: `node:crypto`'s KDFs return one and the
 *  request readers annotate one, and a value-only declaration made every such
 *  annotation a type error — which is why `server/` went untypechecked. */
interface Buffer extends Uint8Array {
  toString(encoding?: string): string
}
declare const Buffer: {
  alloc(size: number): Buffer
  byteLength(data: string, encoding?: string): number
  concat(list: Uint8Array[]): Buffer
  from(data: string, encoding?: string): Buffer
  from(data: Uint8Array): Buffer
  isBuffer(v: unknown): v is Buffer
}

/** Node's timer handles are objects with `unref()` — a daemon tick must not hold
 *  the process open. The DOM lib types these as `number`, so declare the Node
 *  shape explicitly rather than casting at every call site. */
interface NodeTimer {
  unref(): NodeTimer
  ref(): NodeTimer
}
declare function setTimeout(handler: () => void, ms?: number): NodeTimer
declare function setInterval(handler: () => void, ms?: number): NodeTimer
declare function clearTimeout(handle?: NodeTimer | number): void
declare function clearInterval(handle?: NodeTimer | number): void

declare const __dirname: string
declare const __filename: string

/** Base64 codecs (Web/Node globals) — used to make pagination cursors opaque. */
declare function btoa(data: string): string
declare function atob(data: string): string
