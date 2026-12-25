import { randomBytes } from 'node:crypto'
import { constants } from 'node:fs'
import { chmod, lstat, mkdir, open, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

const MAX_STATE_BYTES = 512 * 1024
import {
  DESKTOP_CREDENTIAL_PREFIX,
  isDesktopCredentialReference,
  isProviderId,
  validCredentialSecret,
} from './credentialProtocol.mjs'

export const CREDENTIAL_VAULT_FILE = 'provider-credentials.v1.json'
export const MAX_VAULT_ENTRIES = 64
const MAX_CIPHERTEXT_CHARS = 32_768

function emptyState() {
  return { version: 1, entries: {} }
}

function cloneState(state) {
  return { version: 1, entries: Object.fromEntries(Object.entries(state.entries).map(([key, value]) => [key, { ...value }])) }
}

function validBase64(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_CIPHERTEXT_CHARS || value.length % 4 !== 0) return false
  try {
    return Buffer.from(value, 'base64').toString('base64') === value
  } catch {
    return false
  }
}

function parseState(raw) {
  const parsed = JSON.parse(raw)
  if (!parsed || parsed.version !== 1 || !parsed.entries || Array.isArray(parsed.entries) || typeof parsed.entries !== 'object') {
    throw new Error('The desktop credential vault has an unsupported format.')
  }
  const entries = Object.entries(parsed.entries)
  if (entries.length > MAX_VAULT_ENTRIES) throw new Error('The desktop credential vault exceeds its entry limit.')
  for (const [reference, entry] of entries) {
    if (
      !isDesktopCredentialReference(reference) ||
      !entry ||
      typeof entry !== 'object' ||
      !validBase64(entry.ciphertext) ||
      !Number.isSafeInteger(entry.createdAt) ||
      entry.createdAt < 0 ||
      (entry.providerId !== undefined && !isProviderId(entry.providerId))
    ) {
      throw new Error('The desktop credential vault contains an invalid entry.')
    }
  }
  return parsed
}

async function loadState(filePath, platform = process.platform) {
  let handle
  try {
    handle = await open(filePath, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
  } catch (error) {
    if (error?.code === 'ENOENT') return emptyState()
    if (error?.code === 'ELOOP') throw new Error('The desktop credential vault is not a private regular file.')
    throw error
  }
  try {
    const info = await handle.stat()
    if (!info.isFile() || (platform !== 'win32' && (info.mode & 0o077) !== 0)) {
      throw new Error('The desktop credential vault is not a private regular file.')
    }
    if (info.size > MAX_STATE_BYTES) throw new Error('The desktop credential vault exceeds its size limit.')
    const bytes = Buffer.alloc(info.size)
    let offset = 0
    while (offset < bytes.length) {
      const result = await handle.read(bytes, offset, bytes.length - offset, offset)
      if (result.bytesRead === 0) throw new Error('The desktop credential vault could not be read safely.')
      offset += result.bytesRead
    }
    return parseState(bytes.toString('utf8'))
  } finally {
    await handle.close()
  }
}

async function saveState(filePath, state, platform = process.platform) {
  const directory = dirname(filePath)
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const dirInfo = await lstat(directory)
  if (!dirInfo.isDirectory() || dirInfo.isSymbolicLink()) {
    throw new Error('The desktop credential vault directory is invalid.')
  }
  const serialized = `${JSON.stringify(state, null, 2)}\n`
  if (Buffer.byteLength(serialized, 'utf8') > MAX_STATE_BYTES) {
    throw new Error('The desktop credential vault exceeds its size limit.')
  }
  const temporary = `${filePath}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`
  try {
    await writeFile(temporary, serialized, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
    const handle = await open(temporary, 'r+')
    try { await handle.sync() } finally { await handle.close() }
    await rename(temporary, filePath)
    if (platform !== 'win32') {
      await chmod(filePath, 0o600)
      const dirHandle = await open(directory, 'r')
      try { await dirHandle.sync() } finally { await dirHandle.close() }
    }
  } catch (error) {
    await unlink(temporary).catch(() => {})
    throw error
  }
}

/** Electron safeStorage is useful only when it resolves to an OS-backed key.
 * Linux is fail-closed unless Electron reports a known secure backend. */
export function secureStorageAvailable({ platform = process.platform, encryptionAvailable, linuxBackend }) {
  if (!encryptionAvailable) return false
  if (platform !== 'linux') return true
  return ['gnome_libsecret', 'kwallet', 'kwallet5', 'kwallet6'].includes(linuxBackend)
}

/** An encrypted write-only vault. Its public surface has no list/read/decrypt
 * operation: decryption is used only to construct the supervised backend's
 * ephemeral environment at boot. */
export async function openCredentialVault({ filePath, encrypt, decrypt, now = () => Date.now(), random = randomBytes }) {
  if (!filePath || typeof encrypt !== 'function' || typeof decrypt !== 'function') {
    throw new Error('Credential vault storage and encryption are required.')
  }
  let state = await loadState(filePath)
  let mutationQueue = Promise.resolve()

  const mutate = (mutation) => {
    const operation = mutationQueue.then(async () => {
      const next = cloneState(state)
      const result = await mutation(next)
      await saveState(filePath, next)
      state = next
      return result
    })
    mutationQueue = operation.then(() => undefined, () => undefined)
    return operation
  }

  return {
    async environment() {
      await mutationQueue
      const environment = {}
      for (const [reference, entry] of Object.entries(state.entries)) {
        const secret = await decrypt(Buffer.from(entry.ciphertext, 'base64'))
        if (!validCredentialSecret(secret)) throw new Error('A stored desktop credential could not be decrypted safely.')
        environment[reference] = secret
      }
      return environment
    },
    provision(secret) {
      if (!validCredentialSecret(secret)) return Promise.reject(new Error('API keys must contain 1–8,192 characters.'))
      return mutate(async (next) => {
        if (Object.keys(next.entries).length >= MAX_VAULT_ENTRIES) {
          throw new Error(`This device already holds ${MAX_VAULT_ENTRIES} provider credentials.`)
        }
        let reference
        do reference = `${DESKTOP_CREDENTIAL_PREFIX}${random(16).toString('hex').toUpperCase()}`
        while (next.entries[reference])
        const ciphertext = (await encrypt(secret)).toString('base64')
        if (!validBase64(ciphertext)) throw new Error('The operating system returned an invalid encrypted credential.')
        next.entries[reference] = { ciphertext, createdAt: now() }
        return reference
      })
    },
    bind(reference, providerId) {
      if (!isDesktopCredentialReference(reference) || !isProviderId(providerId)) {
        return Promise.reject(new Error('Credential binding is invalid.'))
      }
      return mutate((next) => {
        if (!next.entries[reference]) throw new Error('The credential is no longer available on this device.')
        next.entries[reference].providerId = providerId
        const removed = []
        for (const [candidate, entry] of Object.entries(next.entries)) {
          if (candidate === reference || entry.providerId !== providerId) continue
          delete next.entries[candidate]
          removed.push(candidate)
        }
        return removed
      })
    },
    discard(reference) {
      if (!isDesktopCredentialReference(reference)) return Promise.reject(new Error('Credential reference is invalid.'))
      return mutate((next) => {
        delete next.entries[reference]
      })
    },
    removeProvider(providerId) {
      if (!isProviderId(providerId)) return Promise.reject(new Error('Provider identity is invalid.'))
      return mutate((next) => {
        const removed = []
        for (const [reference, entry] of Object.entries(next.entries)) {
          if (entry.providerId !== providerId) continue
          delete next.entries[reference]
          removed.push(reference)
        }
        return removed
      })
    },
    reconcile(bindings) {
      return mutate((next) => {
        const live = new Map(
          (Array.isArray(bindings) ? bindings : [])
            .filter((binding) => isDesktopCredentialReference(binding?.reference) && isProviderId(binding?.providerId))
            .map((binding) => [binding.reference, binding.providerId]),
        )
        const removed = []
        for (const reference of Object.keys(next.entries)) {
          const providerId = live.get(reference)
          if (!providerId) {
            delete next.entries[reference]
            removed.push(reference)
          } else {
            next.entries[reference].providerId = providerId
          }
        }
        return removed
      })
    },
  }
}
