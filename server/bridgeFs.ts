/** Fixed host filesystem mapping for a co-located/mapped Bridge, shared by
 *  mediated invocation and source browsing. Changing a grant narrows access;
 *  it never rebinds a physical root. */
import type {
  Artifact,
  BridgeCapability,
  BridgeOffering,
  BridgePendingCommand,
  BridgeProvision,
  FsFileContent,
  FsFileEntry,
  FsFolderContents,
  FsFolderEntry,
  FsPhotoEntry,
} from '../contract/index.ts'
import { decodeLocalTextPreview, isLocalTextFileName } from '../contract/localTextFile.mjs'
import { MAX_FOLDER_SNAPSHOT_ENTRIES, type FolderSnapshotFile } from '../contract/localFolderSnapshot.mjs'
import { snapshotFolderFiles } from '../contract/localFolderSnapshotBuilder.mjs'
import {
  MAX_FOLDER_TREE_DEPTH,
  MAX_FOLDER_TREE_DIRECTORIES,
  MAX_FOLDER_TREE_ENTRIES,
  snapshotFolderTreeFiles,
} from '../contract/localFolderTree.mjs'
import {
  MAX_SNAPSHOT_BYTES,
  MAX_TEXT_BYTES,
  contentTypeForExt,
  folderSnapshotPermitted,
  fsReader,
  isImageExt,
  kindForExt,
  type FolderSnapshotAccess,
  type FsReader,
} from './fs.ts'
import { BRIDGE_FS_BINDINGS } from './data/bridges.ts'
import { isGranted, scopeMatches } from './bridgeScopes.ts'

type FsCapability = 'fs.read' | 'fs.list'
const bindings = new Map(
  Object.entries(BRIDGE_FS_BINDINGS).map(([id, binding]) => [
    id,
    { scope: binding.scope, reader: fsReader(binding.root) },
  ] as const),
)

export function bridgeFs(bridge: { id: string; capabilities: readonly BridgeCapability[] }) {
  const binding = bindings.get(bridge.id)
  if (!binding) return undefined
  const { scope, reader: base } = binding
  const logicalPath = (path: string) => (path ? `${scope}/${path}` : scope)
  const permits = (capability: FsCapability, path: string) => isGranted(bridge, capability, logicalPath(path))
  const browsable = (path: string) =>
    bridge.capabilities
      .find((cap) => cap.type === 'fs.list')
      ?.scopes.some((grant) => scopeMatches(grant, logicalPath(path)) || scopeMatches(logicalPath(path), grant)) ?? false
  const supports = (capability: FsCapability) =>
    bridge.capabilities
      .find((cap) => cap.type === capability)
      ?.scopes.some((grant) => scopeMatches(grant, scope) || scopeMatches(scope, grant)) ?? false
  const snapshotAccess: FolderSnapshotAccess = {
    canList: (entry) => permits('fs.list', entry),
    canRead: (entry) => permits('fs.read', entry),
    canTraverse: (path) => browsable(path),
  }
  const permitsFolderSnapshot = (path: string, files: FolderSnapshotFile[]) =>
    browsable(path) && supports('fs.read') && folderSnapshotPermitted(path, files, snapshotAccess)
  const reader: FsReader = {
    root: base.root,
    list() {
      if (!browsable('')) return { files: [], photos: [], folders: [] }
      const catalog = base.list()
      if (!catalog) return undefined
      const folders = []
      for (const entry of catalog.folders.filter((entry) => browsable(entry.id))) {
        const folder = reader.folderContents(entry.id)
        if (!folder) return undefined
        folders.push({ ...entry, fileCount: folder.artifacts.length })
      }
      return {
        files: catalog.files.filter((entry) => permits('fs.list', entry.id)),
        photos: catalog.photos.filter((entry) => permits('fs.list', entry.id)),
        folders,
      }
    },
    folderContents(path) {
      if (!browsable(path)) return undefined
      const folder = base.folderContents(path)
      if (!folder) return undefined
      const artifacts = folder.artifacts.filter((entry) => permits('fs.list', entry.id))
      return { ...folder, artifacts, meta: `${artifacts.length} file${artifacts.length === 1 ? '' : 's'}` }
    },
    async folderSnapshot(path, _callerAccess, snapshotScope = 'flat') {
      if (!browsable(path) || !supports('fs.read')) return undefined
      const snapshot = await base.folderSnapshot(path, snapshotAccess, snapshotScope)
      return snapshot && permitsFolderSnapshot(path, snapshot) ? snapshot : undefined
    },
    readText: (path) => (permits('fs.read', path) ? base.readText(path) : undefined),
    readSnapshot: (path) => (permits('fs.read', path) ? base.readSnapshot(path) : undefined),
    readBytes: (path) => (permits('fs.read', path) ? base.readBytes(path) : undefined),
  }
  return {
    reader,
    supports,
    permitsRead: (path: string) => permits('fs.read', path),
    permitsFolderSnapshot,
    relativeTarget(target: string): string | undefined {
      if (target === scope) return ''
      return target.startsWith(`${scope}/`) ? target.slice(scope.length + 1) : undefined
    },
  }
}

export interface AsyncFsReader {
  list(): Promise<{ files: FsFileEntry[]; photos: FsPhotoEntry[]; folders: FsFolderEntry[] } | undefined>
  folderContents(relPath: string): Promise<FsFolderContents | undefined>
  folderSnapshot(relPath: string, scope?: 'flat' | 'recursive'): Promise<FolderSnapshotFile[] | undefined>
  readText(relPath: string): Promise<FsFileContent | undefined>
  readSnapshot(relPath: string): Promise<{ name: string; text: string } | undefined>
  readBytes(relPath: string): Promise<{ bytes: Uint8Array; contentType: string } | undefined>
}

export interface DaemonBridgeFs {
  readonly scope: string
  readonly offeringId?: string
  readonly reader: AsyncFsReader
  supports(capability: FsCapability): boolean
  permitsRead(path: string): boolean
  permitsFolderSnapshot(path: string, files: FolderSnapshotFile[]): boolean
}

function extOfName(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
}

function humanBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function validRelPath(relPath: string, allowRoot = false): boolean {
  if (typeof relPath !== 'string' || relPath.length > 4096 || /[\\\x00-\x1f\x7f]/.test(relPath)) return false
  if (relPath === '' && allowRoot) return true
  if (!relPath) return false
  const parts = relPath.split('/')
  if (parts.length > 64) return false
  return !parts.some((p) => !p || p === '.' || p === '..' || p.startsWith('.') || /^[a-z]:/i.test(p))
}

function normalizeLogicalRoot(rawScope: string): string | undefined {
  const trimmed = rawScope.trim().replace(/\/\*+$/, '').replace(/\/+$/, '')
  if (!trimmed || trimmed === '*' || trimmed.includes('\\') || trimmed.includes('\0')) return undefined
  return trimmed
}

interface DaemonDirEntry {
  name: string
  kind: 'directory' | 'file'
  size: number
  mtime: number
  fileCount?: number
}

function parseDaemonDirEntries(output: unknown): DaemonDirEntry[] | undefined {
  if (!output || typeof output !== 'object' || Array.isArray(output)) return undefined
  const rawEntries = (output as { entries?: unknown }).entries
  if (!Array.isArray(rawEntries)) return undefined
  const out: DaemonDirEntry[] = []
  for (const item of rawEntries) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const rec = item as Record<string, unknown>
    if (typeof rec.name !== 'string' || !rec.name || rec.name.startsWith('.') || rec.name.includes('/') || rec.name.includes('\\')) {
      continue
    }
    const kind = rec.kind === 'directory' ? 'directory' : rec.kind === 'file' ? 'file' : undefined
    if (!kind) continue
    const size = typeof rec.size === 'number' && Number.isFinite(rec.size) && rec.size >= 0 ? Math.floor(rec.size) : 0
    const mtime = typeof rec.mtime === 'number' && Number.isFinite(rec.mtime) && rec.mtime >= 0 ? rec.mtime : 0
    const fileCount =
      typeof rec.fileCount === 'number' && Number.isFinite(rec.fileCount) && rec.fileCount >= 0
        ? Math.floor(rec.fileCount)
        : undefined
    out.push({ name: rec.name, kind, size, mtime, ...(fileCount !== undefined ? { fileCount } : {}) })
  }
  return out
}

function decodeDaemonBytes(output: unknown): Uint8Array | undefined {
  if (!output || typeof output !== 'object' || Array.isArray(output)) return undefined
  const rec = output as Record<string, unknown>
  if (typeof rec.base64 === 'string') {
    return new Uint8Array(Buffer.from(rec.base64, 'base64'))
  }
  if (typeof rec.content === 'string') {
    return new TextEncoder().encode(rec.content)
  }
  return undefined
}

const MAX_DAEMON_BINARY_BYTES = 512 * 1024

/** Resolve an async daemon-backed filesystem facade for an online paired Bridge
 *  advertising a provisioned `filesystem` offering (or raw `fs.*` capabilities). */
export function daemonBridgeFs(
  bridge: {
    id: string
    capabilities: readonly BridgeCapability[]
    offerings?: readonly BridgeOffering[]
    provisions?: readonly BridgeProvision[]
  },
  requestedOfferingId?: string,
  dispatch?: (command: Omit<BridgePendingCommand, 'commandId'>) => Promise<unknown>,
): DaemonBridgeFs | undefined {
  const offerings = bridge.offerings ?? []
  const provisions = bridge.provisions ?? []
  const fsOfferings = offerings.filter((o) => o.family === 'filesystem')

  let selectedOffering: BridgeOffering | undefined
  let scope: string | undefined

  if (fsOfferings.length > 0) {
    const provisionedFs = fsOfferings.filter((o) =>
      provisions.some((p) => p.offeringId === o.offeringId && p.provisioned),
    )
    selectedOffering = requestedOfferingId
      ? provisionedFs.find((o) => o.offeringId === requestedOfferingId)
      : provisionedFs[0]
    if (!selectedOffering) return undefined
    const rawRoot =
      selectedOffering.scopes[0] ??
      (selectedOffering.descriptor.family === 'filesystem' ? selectedOffering.descriptor.rootLabel : '')
    scope = normalizeLogicalRoot(rawRoot)
  } else if (requestedOfferingId === undefined && offerings.length === 0) {
    const capScope =
      bridge.capabilities.find((c) => c.type === 'fs.list')?.scopes[0] ??
      bridge.capabilities.find((c) => c.type === 'fs.read')?.scopes[0]
    scope = capScope ? normalizeLogicalRoot(capScope) : undefined
  }

  if (!scope) return undefined
  const rootScope = scope
  const offeringId = selectedOffering?.offeringId
  const logicalPath = (relPath: string) => (relPath ? `${rootScope}/${relPath}` : rootScope)

  const offeringAllows = (relPath: string): boolean => {
    if (!selectedOffering) return true
    const eff = selectedOffering.scopes.length > 0 ? selectedOffering.scopes : [rootScope]
    const target = logicalPath(relPath)
    return eff.some((s) => scopeMatches(s, target) || scopeMatches(target, s))
  }

  const permits = (capability: FsCapability, relPath: string) =>
    offeringAllows(relPath) && isGranted(bridge, capability, logicalPath(relPath))

  const browsable = (relPath: string) =>
    offeringAllows(relPath) &&
    (bridge.capabilities
      .find((cap) => cap.type === 'fs.list')
      ?.scopes.some((grant) => scopeMatches(grant, logicalPath(relPath)) || scopeMatches(logicalPath(relPath), grant)) ??
      false)

  const supports = (capability: FsCapability) =>
    bridge.capabilities
      .find((cap) => cap.type === capability)
      ?.scopes.some((grant) => scopeMatches(grant, rootScope) || scopeMatches(rootScope, grant)) ?? false

  const snapshotAccess: FolderSnapshotAccess = {
    canList: (entry) => permits('fs.list', entry),
    canRead: (entry) => permits('fs.read', entry),
    canTraverse: (path) => browsable(path),
  }

  const permitsFolderSnapshot = (path: string, files: FolderSnapshotFile[]) =>
    browsable(path) && supports('fs.read') && folderSnapshotPermitted(path, files, snapshotAccess)

  const runDispatch = async (command: Omit<BridgePendingCommand, 'commandId'>): Promise<unknown> => {
    if (!dispatch) return undefined
    try {
      return await dispatch({ ...command, ...(offeringId ? { offeringId } : {}) })
    } catch {
      return undefined
    }
  }

  const fetchRawBytes = async (relPath: string, maxBytes: number): Promise<Uint8Array | undefined> => {
    if (!validRelPath(relPath) || !permits('fs.read', relPath)) return undefined
    const output = await runDispatch({
      capability: 'fs.read',
      target: logicalPath(relPath),
      args: { encoding: 'base64', maxBytes },
    })
    const bytes = decodeDaemonBytes(output)
    if (!bytes || bytes.byteLength > maxBytes) return undefined
    return bytes
  }

  const reader: AsyncFsReader = {
    async list() {
      if (!browsable('')) return { files: [], photos: [], folders: [] }
      const output = await runDispatch({
        capability: 'fs.list',
        target: rootScope,
        args: { includeFileCounts: true },
      })
      const entries = parseDaemonDirEntries(output)
      if (!entries) return undefined
      const files: FsFileEntry[] = []
      const photos: FsPhotoEntry[] = []
      const folders: FsFolderEntry[] = []
      for (const entry of entries) {
        if (entry.kind === 'directory') {
          if (!browsable(entry.name)) continue
          let fileCount = entry.fileCount
          if (fileCount === undefined) {
            const sub = await reader.folderContents(entry.name)
            if (!sub) return undefined
            fileCount = sub.artifacts.length
          }
          folders.push({
            id: entry.name,
            name: entry.name,
            path: entry.name,
            fileCount,
            mtime: entry.mtime,
          })
        } else {
          if (!permits('fs.list', entry.name)) continue
          const ext = extOfName(entry.name)
          if (isImageExt(ext)) {
            photos.push({ id: entry.name, name: entry.name, mtime: entry.mtime })
          } else {
            files.push({
              id: entry.name,
              name: entry.name,
              ext,
              size: entry.size,
              mtime: entry.mtime,
              kind: kindForExt(ext),
            })
          }
        }
      }
      return { files, photos, folders }
    },

    async folderContents(relPath) {
      if (!validRelPath(relPath) || !browsable(relPath)) return undefined
      const output = await runDispatch({
        capability: 'fs.list',
        target: logicalPath(relPath),
      })
      const entries = parseDaemonDirEntries(output)
      if (!entries) return undefined
      const artifacts: Artifact[] = []
      for (const entry of entries) {
        if (entry.kind !== 'file') continue
        const childRel = `${relPath}/${entry.name}`
        if (!permits('fs.list', childRel)) continue
        const ext = extOfName(entry.name)
        artifacts.push({
          id: childRel,
          name: entry.name,
          kind: kindForExt(ext),
          meta: `${ext ? `${ext.toUpperCase()} · ` : ''}${humanBytes(entry.size)}`,
        })
      }
      const count = artifacts.length
      return {
        id: relPath,
        label: `${relPath.split('/').pop() ?? relPath}/`,
        meta: `${count} file${count === 1 ? '' : 's'}`,
        artifacts,
      }
    },

    async folderSnapshot(relPath, snapshotScope = 'flat') {
      if ((snapshotScope !== 'flat' && snapshotScope !== 'recursive') || !validRelPath(relPath)) return undefined
      if (!browsable(relPath) || !supports('fs.read')) return undefined

      try {
        if (snapshotScope === 'recursive') {
          const candidates: Array<{ name: string; sizeBytes: number }> = []
          const fetchedSizes = new Map<string, Uint8Array>()
          let enumeratedEntries = 0
          let traversedDirectories = 0

          const visit = async (dirRel: string, depth: number): Promise<boolean> => {
            if (!browsable(dirRel)) return false
            const output = await runDispatch({
              capability: 'fs.list',
              target: logicalPath(dirRel),
            })
            const entries = parseDaemonDirEntries(output)
            if (!entries) return false
            for (const entry of entries) {
              if (++enumeratedEntries > MAX_FOLDER_TREE_ENTRIES) return false
              const childPath = `${dirRel}/${entry.name}`
              if (entry.kind === 'directory') {
                if (!browsable(childPath)) continue
                const childDepth = depth + 1
                if (childDepth > MAX_FOLDER_TREE_DEPTH || ++traversedDirectories > MAX_FOLDER_TREE_DIRECTORIES) {
                  return false
                }
                if (!(await visit(childPath, childDepth))) return false
                continue
              }
              if (!permits('fs.list', childPath)) continue
              let sizeBytes = entry.size
              if (sizeBytes === 0 && isLocalTextFileName(entry.name) && permits('fs.read', childPath)) {
                const pre = await fetchRawBytes(childPath, MAX_SNAPSHOT_BYTES)
                if (pre) {
                  fetchedSizes.set(childPath, pre)
                  sizeBytes = pre.byteLength
                }
              }
              candidates.push({ name: childPath.slice(relPath.length + 1), sizeBytes })
            }
            return true
          }

          if (!(await visit(relPath, 0))) return undefined
          const snapshots = await snapshotFolderTreeFiles(candidates, async (file) => {
            const fullRel = `${relPath}/${file.name}`
            if (!permits('fs.list', fullRel) || !permits('fs.read', fullRel)) {
              throw new Error('folder body unavailable')
            }
            const cached = fetchedSizes.get(fullRel)
            if (cached) return cached
            const bytes = await fetchRawBytes(fullRel, MAX_SNAPSHOT_BYTES)
            if (!bytes) throw new Error('folder body unavailable')
            return bytes
          })
          return permitsFolderSnapshot(relPath, snapshots) ? snapshots : undefined
        }

        const output = await runDispatch({
          capability: 'fs.list',
          target: logicalPath(relPath),
        })
        const entries = parseDaemonDirEntries(output)
        if (!entries || entries.length > MAX_FOLDER_SNAPSHOT_ENTRIES) return undefined
        const candidates: Array<{ name: string; sizeBytes: number }> = []
        const fetchedSizes = new Map<string, Uint8Array>()
        for (const entry of entries) {
          if (entry.kind !== 'file') continue
          const childPath = `${relPath}/${entry.name}`
          if (!permits('fs.list', childPath)) continue
          let sizeBytes = entry.size
          if (sizeBytes === 0 && isLocalTextFileName(entry.name) && permits('fs.read', childPath)) {
            const pre = await fetchRawBytes(childPath, MAX_SNAPSHOT_BYTES)
            if (pre) {
              fetchedSizes.set(childPath, pre)
              sizeBytes = pre.byteLength
            }
          }
          candidates.push({ name: entry.name, sizeBytes })
        }
        const snapshots = await snapshotFolderFiles(candidates, async (file) => {
          const fullRel = `${relPath}/${file.name}`
          if (!permits('fs.list', fullRel) || !permits('fs.read', fullRel)) {
            throw new Error('folder body unavailable')
          }
          const cached = fetchedSizes.get(fullRel)
          if (cached) return cached
          const bytes = await fetchRawBytes(fullRel, MAX_SNAPSHOT_BYTES)
          if (!bytes) throw new Error('folder body unavailable')
          return bytes
        })
        return permitsFolderSnapshot(relPath, snapshots) ? snapshots : undefined
      } catch {
        return undefined
      }
    },

    async readText(relPath) {
      if (!validRelPath(relPath) || !permits('fs.read', relPath)) return undefined
      const name = relPath.split('/').pop() ?? relPath
      const ext = extOfName(name)
      if (isImageExt(ext)) {
        const probe = await fetchRawBytes(relPath, MAX_DAEMON_BINARY_BYTES)
        return probe ? { id: relPath, name, kind: 'image', contentType: contentTypeForExt(ext) } : undefined
      }
      const bytes = await fetchRawBytes(relPath, MAX_TEXT_BYTES)
      if (!bytes) return undefined
      return {
        id: relPath,
        name,
        kind: 'text',
        text: new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes),
      }
    },

    async readSnapshot(relPath) {
      if (!validRelPath(relPath) || !permits('fs.read', relPath)) return undefined
      const name = relPath.split('/').pop() ?? relPath
      if (!isLocalTextFileName(name)) return undefined
      const bytes = await fetchRawBytes(relPath, MAX_SNAPSHOT_BYTES)
      if (!bytes) return undefined
      const text = decodeLocalTextPreview(bytes)
      return text === undefined ? undefined : { name, text }
    },

    async readBytes(relPath) {
      const bytes = await fetchRawBytes(relPath, MAX_DAEMON_BINARY_BYTES)
      if (!bytes) return undefined
      const name = relPath.split('/').pop() ?? relPath
      return { bytes, contentType: contentTypeForExt(extOfName(name)) }
    },
  }

  return {
    scope: rootScope,
    ...(offeringId ? { offeringId } : {}),
    reader,
    supports,
    permitsRead: (path: string) => validRelPath(path) && permits('fs.read', path),
    permitsFolderSnapshot,
  }
}
