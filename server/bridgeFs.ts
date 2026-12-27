/** Fixed host filesystem mapping for a co-located/mapped Bridge, shared by
 *  mediated invocation and source browsing. Changing a grant narrows access;
 *  it never rebinds a physical root. */
import type { BridgeCapability } from '../contract/index.ts'
import type { FolderSnapshotFile } from '../contract/localFolderSnapshot.mjs'
import { folderSnapshotPermitted, fsReader, type FsReader, type FolderSnapshotAccess } from './fs.ts'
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
