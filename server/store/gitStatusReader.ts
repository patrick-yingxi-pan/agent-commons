import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve, sep } from 'node:path'
import type { DiffLine, FileNode, FsGitStatus } from '../../contract/index.ts'

interface NodeZlib {
  inflateSync(buf: Uint8Array, options?: { maxOutputLength?: number }): Uint8Array
}

const require = createRequire(import.meta.url)
const zlib = require('node:zlib') as NodeZlib

const MAX_OBJECT_COMPRESSED_BYTES = 2 * 1024 * 1024
const MAX_OBJECT_INFLATED_BYTES = 4 * 1024 * 1024
const MAX_PACK_IDX_BYTES = 8 * 1024 * 1024
const MAX_PACK_FILE_BYTES = 64 * 1024 * 1024
const MAX_TEXT_REF_BYTES = 256 * 1024
const MAX_FILE_DIFF_BYTES = 128 * 1024
const MAX_DIFF_OUTPUT_BYTES = 64 * 1024
const MAX_REPO_FILES = 1_500
const MAX_TREE_DEPTH = 16
const HEX_OID = /^[0-9a-f]{40}$/i

const utf8Decoder = new TextDecoder('utf-8', { fatal: false })
const fatalUtf8Decoder = new TextDecoder('utf-8', { fatal: true })

type GitObjectType = 'commit' | 'tree' | 'blob' | 'tag'

interface GitObject {
  type: GitObjectType
  data: Uint8Array
}

interface PackIndexEntry {
  packPath: string
  idx: Uint8Array
  count: number
  packBuf?: Uint8Array
}

function isInsideRoot(candidate: string, realRoot: string): boolean {
  return candidate === realRoot || candidate.startsWith(realRoot + sep)
}

/** Read a regular file inside `.git/` only when its canonical `realpathSync`
 *  remains strictly within both `realGitDir` and `realRoot` (preventing symlinked
 *  intermediate directories like `.git/objects` or `.git/refs/heads` from escaping). */
function readConfinedGitFile(
  realGitDir: string,
  realRoot: string,
  targetPath: string,
  maxBytes: number,
): Buffer | undefined {
  if (!targetPath.startsWith(realGitDir + sep)) return undefined
  try {
    if (!existsSync(targetPath)) return undefined
    const lst = lstatSync(targetPath)
    if (!lst.isFile() || lst.size > maxBytes) return undefined
    const realFile = realpathSync(targetPath)
    if (!realFile.startsWith(realGitDir + sep) || !realFile.startsWith(realRoot + sep)) return undefined
    return readFileSync(realFile)
  } catch {
    return undefined
  }
}

function readU32BE(buf: Uint8Array, offset: number): number {
  return (
    ((buf[offset]! << 24) |
      (buf[offset + 1]! << 16) |
      (buf[offset + 2]! << 8) |
      buf[offset + 3]!) >>>
    0
  )
}

function hexToBytes20(oid: string): Uint8Array {
  const out = new Uint8Array(20)
  for (let i = 0; i < 20; i += 1) {
    out[i] = Number.parseInt(oid.slice(i * 2, i * 2 + 2), 16)
  }
  return out
}

function bytes20ToHex(buf: Uint8Array, offset: number): string {
  let out = ''
  for (let i = 0; i < 20; i += 1) {
    out += buf[offset + i]!.toString(16).padStart(2, '0')
  }
  return out
}

function compareBytes20(a: Uint8Array, aOffset: number, b: Uint8Array): number {
  for (let i = 0; i < 20; i += 1) {
    const diff = a[aOffset + i]! - b[i]!
    if (diff !== 0) return diff
  }
  return 0
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false
  for (let i = 0; i < a.byteLength; i += 1) {
    if (a[i] !== b[i]) return false
  }
  return true
}

function isLikelyBinary(buf: Uint8Array): boolean {
  const probe = Math.min(buf.byteLength, 8_192)
  for (let i = 0; i < probe; i += 1) {
    if (buf[i] === 0) return true
  }
  try {
    fatalUtf8Decoder.decode(buf.subarray(0, probe))
    return false
  } catch {
    return true
  }
}

function splitLines(text: string): string[] {
  if (!text) return []
  const normalized = text.replace(/\r\n/g, '\n')
  const lines = normalized.split('\n')
  if (lines.at(-1) === '') lines.pop()
  return lines
}

function applyGitDelta(base: Uint8Array, delta: Uint8Array): Uint8Array | undefined {
  let pos = 0
  let shift = 0
  let baseSize = 0
  while (pos < delta.byteLength) {
    if (shift > 28) return undefined
    const byte = delta[pos++]!
    baseSize |= (byte & 0x7f) << shift
    if ((byte & 0x80) === 0) break
    shift += 7
  }
  if (baseSize < 0 || baseSize !== base.byteLength) return undefined
  shift = 0
  let resultSize = 0
  while (pos < delta.byteLength) {
    if (shift > 28) return undefined
    const byte = delta[pos++]!
    resultSize |= (byte & 0x7f) << shift
    if ((byte & 0x80) === 0) break
    shift += 7
  }
  if (resultSize < 0 || resultSize > MAX_OBJECT_INFLATED_BYTES) return undefined
  const out = new Uint8Array(resultSize)
  let outPos = 0
  while (pos < delta.byteLength) {
    const cmd = delta[pos++]!
    if ((cmd & 0x80) !== 0) {
      let cpOff = 0
      let cpSize = 0
      if (cmd & 0x01) cpOff |= delta[pos++]!
      if (cmd & 0x02) cpOff |= delta[pos++]! << 8
      if (cmd & 0x04) cpOff |= delta[pos++]! << 16
      if (cmd & 0x08) cpOff |= (delta[pos++]! << 24) >>> 0
      if (cmd & 0x10) cpSize |= delta[pos++]!
      if (cmd & 0x20) cpSize |= delta[pos++]! << 8
      if (cmd & 0x40) cpSize |= delta[pos++]! << 16
      if (cpSize === 0) cpSize = 0x10000
      if (cpOff + cpSize > base.byteLength || outPos + cpSize > resultSize) return undefined
      out.set(base.subarray(cpOff, cpOff + cpSize), outPos)
      outPos += cpSize
    } else if (cmd > 0) {
      if (pos + cmd > delta.byteLength || outPos + cmd > resultSize) return undefined
      out.set(delta.subarray(pos, pos + cmd), outPos)
      pos += cmd
      outPos += cmd
    } else {
      return undefined
    }
  }
  return outPos === resultSize ? out : undefined
}

class ConfinedGitObjectStore {
  private readonly gitDir: string
  private readonly realRoot: string
  private readonly cache = new Map<string, GitObject>()
  private packsLoaded = false
  private readonly packs: PackIndexEntry[] = []

  constructor(gitDir: string, realRoot: string) {
    this.gitDir = gitDir
    this.realRoot = realRoot
  }

  readObject(oid: string, depth = 0): GitObject | undefined {
    if (depth > 16 || !HEX_OID.test(oid)) return undefined
    const lower = oid.toLowerCase()
    const cached = this.cache.get(lower)
    if (cached) return cached

    const loose = this.readLooseObject(lower)
    if (loose) {
      this.cache.set(lower, loose)
      return loose
    }
    const packed = this.readPackedObject(lower, depth)
    if (packed) {
      this.cache.set(lower, packed)
    }
    return packed
  }

  private readLooseObject(oid: string): GitObject | undefined {
    const objPath = join(this.gitDir, 'objects', oid.slice(0, 2), oid.slice(2))
    try {
      const raw = readConfinedGitFile(this.gitDir, this.realRoot, objPath, MAX_OBJECT_COMPRESSED_BYTES)
      if (!raw) return undefined
      const inflated = zlib.inflateSync(raw, { maxOutputLength: MAX_OBJECT_INFLATED_BYTES })
      let nul = -1
      for (let i = 0; i < Math.min(inflated.byteLength, 64); i += 1) {
        if (inflated[i] === 0) {
          nul = i
          break
        }
      }
      if (nul < 0) return undefined
      const header = utf8Decoder.decode(inflated.subarray(0, nul))
      const space = header.indexOf(' ')
      if (space < 0) return undefined
      const type = header.slice(0, space)
      if (type !== 'commit' && type !== 'tree' && type !== 'blob' && type !== 'tag') return undefined
      return { type, data: inflated.subarray(nul + 1) }
    } catch {
      return undefined
    }
  }

  private ensurePacks(): void {
    if (this.packsLoaded) return
    this.packsLoaded = true
    const packDir = join(this.gitDir, 'objects', 'pack')
    try {
      if (!existsSync(packDir) || !lstatSync(packDir).isDirectory()) return
      const realPackDir = realpathSync(packDir)
      if (!realPackDir.startsWith(this.gitDir + sep) || !realPackDir.startsWith(this.realRoot + sep)) return
      for (const entry of readdirSync(realPackDir)) {
        if (!entry.endsWith('.idx')) continue
        const idxPath = join(realPackDir, entry)
        const packPath = join(realPackDir, `${entry.slice(0, -4)}.pack`)
        if (!existsSync(packPath)) continue
        const packLst = lstatSync(packPath)
        if (!packLst.isFile() || packLst.size > MAX_PACK_FILE_BYTES) continue
        const idx = readConfinedGitFile(this.gitDir, this.realRoot, idxPath, MAX_PACK_IDX_BYTES)
        if (!idx || idx.byteLength < 1032) continue
        if (idx[0] !== 0xff || idx[1] !== 0x74 || idx[2] !== 0x4f || idx[3] !== 0x63) continue
        if (readU32BE(idx, 4) !== 2) continue
        const count = readU32BE(idx, 8 + 255 * 4)
        if (1032 + count * 28 > idx.byteLength) continue
        this.packs.push({ packPath, idx, count })
      }
    } catch {
      /* ignore unreadable pack dir */
    }
  }

  private readPackedObject(oid: string, depth: number): GitObject | undefined {
    this.ensurePacks()
    if (this.packs.length === 0) return undefined
    const target = hexToBytes20(oid)
    const firstByte = target[0]!
    for (const pack of this.packs) {
      const lo = firstByte === 0 ? 0 : readU32BE(pack.idx, 8 + (firstByte - 1) * 4)
      const hi = readU32BE(pack.idx, 8 + firstByte * 4)
      let left = lo
      let right = hi - 1
      let foundIndex = -1
      const oidTableStart = 1032
      while (left <= right) {
        const mid = (left + right) >>> 1
        const cmp = compareBytes20(pack.idx, oidTableStart + mid * 20, target)
        if (cmp === 0) {
          foundIndex = mid
          break
        }
        if (cmp < 0) left = mid + 1
        else right = mid - 1
      }
      if (foundIndex < 0) continue
      const offsetTableStart = oidTableStart + pack.count * 24
      const rawOffset = readU32BE(pack.idx, offsetTableStart + foundIndex * 4)
      if ((rawOffset & 0x80000000) !== 0) continue
      try {
        pack.packBuf ??= readConfinedGitFile(this.gitDir, this.realRoot, pack.packPath, MAX_PACK_FILE_BYTES)
        if (!pack.packBuf) return undefined
        return this.readPackEntryAt(pack.packBuf, rawOffset, depth)
      } catch {
        return undefined
      }
    }
    return undefined
  }

  private readPackEntryAt(packBuf: Uint8Array, offset: number, depth: number): GitObject | undefined {
    if (depth > 16 || offset < 12 || offset >= packBuf.byteLength) return undefined
    let pos = offset
    let b = packBuf[pos++]!
    const typeNum = (b >> 4) & 7
    let size = b & 0x0f
    let shift = 4
    while ((b & 0x80) !== 0 && pos < packBuf.byteLength) {
      if (shift > 28) return undefined
      b = packBuf[pos++]!
      size |= (b & 0x7f) << shift
      shift += 7
    }
    if (size < 0 || size > MAX_OBJECT_INFLATED_BYTES) return undefined
    const typeMap: Record<number, GitObjectType | undefined> = {
      1: 'commit',
      2: 'tree',
      3: 'blob',
      4: 'tag',
    }
    const directType = typeMap[typeNum]
    if (directType) {
      const data = zlib.inflateSync(packBuf.subarray(pos), { maxOutputLength: MAX_OBJECT_INFLATED_BYTES })
      return { type: directType, data: data.subarray(0, size) }
    }
    if (typeNum === 6) {
      let c = packBuf[pos++]!
      let backOffset = c & 0x7f
      while ((c & 0x80) !== 0 && pos < packBuf.byteLength) {
        if (backOffset > 0x00ffffff) return undefined
        c = packBuf[pos++]!
        backOffset = ((backOffset + 1) << 7) | (c & 0x7f)
      }
      if (backOffset <= 0 || backOffset > offset) return undefined
      const base = this.readPackEntryAt(packBuf, offset - backOffset, depth + 1)
      if (!base) return undefined
      const delta = zlib.inflateSync(packBuf.subarray(pos), { maxOutputLength: MAX_OBJECT_INFLATED_BYTES })
      const applied = applyGitDelta(base.data, delta.subarray(0, size))
      return applied ? { type: base.type, data: applied } : undefined
    }
    if (typeNum === 7) {
      if (pos + 20 > packBuf.byteLength) return undefined
      const baseOid = bytes20ToHex(packBuf, pos)
      pos += 20
      const base = this.readObject(baseOid, depth + 1)
      if (!base) return undefined
      const delta = zlib.inflateSync(packBuf.subarray(pos), { maxOutputLength: MAX_OBJECT_INFLATED_BYTES })
      const applied = applyGitDelta(base.data, delta.subarray(0, size))
      return applied ? { type: base.type, data: applied } : undefined
    }
    return undefined
  }
}

function resolveRefOid(gitDir: string, realRoot: string, refPath: string): string | undefined {
  if (!refPath.startsWith('refs/') || refPath.includes('..') || refPath.includes('\\')) return undefined
  const refFile = resolve(gitDir, refPath)
  const rawRef = readConfinedGitFile(gitDir, realRoot, refFile, MAX_TEXT_REF_BYTES)
  if (rawRef) {
    const text = rawRef.toString('utf8').trim()
    if (HEX_OID.test(text)) return text.toLowerCase()
  }
  const packedRefsPath = join(gitDir, 'packed-refs')
  const rawPacked = readConfinedGitFile(gitDir, realRoot, packedRefsPath, MAX_PACK_IDX_BYTES)
  if (rawPacked) {
    const content = rawPacked.toString('utf8')
    for (const line of content.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('^')) continue
      const space = trimmed.indexOf(' ')
      if (space !== 40) continue
      const oid = trimmed.slice(0, 40)
      const name = trimmed.slice(41).trim()
      if (name === refPath && HEX_OID.test(oid)) return oid.toLowerCase()
    }
  }
  return undefined
}

function readHeadBranchAndOid(gitDir: string, realRoot: string): { branch: string; headOid?: string } | undefined {
  const headPath = join(gitDir, 'HEAD')
  const headBuf = readConfinedGitFile(gitDir, realRoot, headPath, MAX_TEXT_REF_BYTES)
  if (!headBuf) return undefined
  const headRaw = headBuf.toString('utf8').trim()
  if (!headRaw) return undefined
  if (headRaw.startsWith('ref:')) {
    const refPath = headRaw.slice(4).trim()
    if (!refPath) return undefined
    const branch = refPath.startsWith('refs/heads/') ? refPath.slice('refs/heads/'.length) : refPath
    return { branch, headOid: resolveRefOid(gitDir, realRoot, refPath) }
  }
  if (HEX_OID.test(headRaw)) {
    return { branch: 'HEAD', headOid: headRaw.toLowerCase() }
  }
  return undefined
}

function collectHeadBlobs(
  objects: ConfinedGitObjectStore,
  treeOid: string,
  prefix: string,
  depth: number,
  out: Map<string, string>,
): void {
  if (depth > MAX_TREE_DEPTH || out.size >= MAX_REPO_FILES) return
  const tree = objects.readObject(treeOid)
  if (!tree || tree.type !== 'tree') return
  const buf = tree.data
  let pos = 0
  while (pos < buf.byteLength && out.size < MAX_REPO_FILES) {
    let space = pos
    while (space < buf.byteLength && buf[space] !== 0x20) space += 1
    if (space >= buf.byteLength) break
    let nul = space + 1
    while (nul < buf.byteLength && buf[nul] !== 0) nul += 1
    if (nul + 21 > buf.byteLength) break
    const mode = utf8Decoder.decode(buf.subarray(pos, space))
    const name = utf8Decoder.decode(buf.subarray(space + 1, nul))
    const entryOid = bytes20ToHex(buf, nul + 1)
    pos = nul + 21
    if (!name || name === '.' || name === '..' || name.includes('/')) continue
    const relPath = prefix ? `${prefix}${name}` : name
    if (mode === '40000' || mode === '040000') {
      collectHeadBlobs(objects, entryOid, `${relPath}/`, depth + 1, out)
    } else if (mode === '100644' || mode === '100755') {
      out.set(relPath, entryOid)
    }
  }
}

function collectWorkingFiles(
  realRepoDir: string,
  realRoot: string,
  currentDir: string,
  prefix: string,
  depth: number,
  out: Map<string, string>,
): void {
  if (depth > MAX_TREE_DEPTH || out.size >= MAX_REPO_FILES) return
  let entries
  try {
    entries = readdirSync(currentDir, { withFileTypes: true })
  } catch {
    return
  }
  entries.sort((a, b) => a.name.localeCompare(b.name))
  for (const entry of entries) {
    if (out.size >= MAX_REPO_FILES) break
    if (entry.name === '.git' || entry.name === 'node_modules') continue
    const fullPath = join(currentDir, entry.name)
    try {
      const lst = lstatSync(fullPath)
      if (lst.isSymbolicLink()) continue
      const realEntry = realpathSync(fullPath)
      if (!isInsideRoot(realEntry, realRoot) || !isInsideRoot(realEntry, realRepoDir)) continue
      const relPath = prefix ? `${prefix}${entry.name}` : entry.name
      if (lst.isDirectory()) {
        collectWorkingFiles(realRepoDir, realRoot, realEntry, `${relPath}/`, depth + 1, out)
      } else if (lst.isFile()) {
        out.set(relPath, realEntry)
      }
    } catch {
      /* skip unreadable entries */
    }
  }
}

type RawEdit = { kind: 'ctx' | 'add' | 'del'; text: string; oldLine: number; newLine: number }

function buildUnifiedFileDiff(relPath: string, oldLines: string[], newLines: string[]): DiffLine[] {
  const m = oldLines.length
  const n = newLines.length
  if (m === 0 && n === 0) return []

  // Fast prefix/suffix trim + bounded LCS table so large files stay O(changed-window).
  let prefix = 0
  while (prefix < m && prefix < n && oldLines[prefix] === newLines[prefix]) prefix += 1
  let oldEnd = m
  let newEnd = n
  while (oldEnd > prefix && newEnd > prefix && oldLines[oldEnd - 1] === newLines[newEnd - 1]) {
    oldEnd -= 1
    newEnd -= 1
  }
  const midM = oldEnd - prefix
  const midN = newEnd - prefix

  const edits: RawEdit[] = []
  for (let i = 0; i < prefix; i += 1) {
    edits.push({ kind: 'ctx', text: oldLines[i]!, oldLine: i + 1, newLine: i + 1 })
  }

  if (midM * midN <= 160_000) {
    const width = midN + 1
    const dp = new Uint16Array((midM + 1) * width)
    for (let i = midM - 1; i >= 0; i -= 1) {
      for (let j = midN - 1; j >= 0; j -= 1) {
        dp[i * width + j] =
          oldLines[prefix + i] === newLines[prefix + j]
            ? dp[(i + 1) * width + (j + 1)]! + 1
            : Math.max(dp[(i + 1) * width + j]!, dp[i * width + (j + 1)]!)
      }
    }
    let i = 0
    let j = 0
    while (i < midM && j < midN) {
      if (oldLines[prefix + i] === newLines[prefix + j]) {
        edits.push({
          kind: 'ctx',
          text: oldLines[prefix + i]!,
          oldLine: prefix + i + 1,
          newLine: prefix + j + 1,
        })
        i += 1
        j += 1
      } else if (dp[(i + 1) * width + j]! >= dp[i * width + (j + 1)]!) {
        edits.push({
          kind: 'del',
          text: oldLines[prefix + i]!,
          oldLine: prefix + i + 1,
          newLine: prefix + j + 1,
        })
        i += 1
      } else {
        edits.push({
          kind: 'add',
          text: newLines[prefix + j]!,
          oldLine: prefix + i + 1,
          newLine: prefix + j + 1,
        })
        j += 1
      }
    }
    while (i < midM) {
      edits.push({ kind: 'del', text: oldLines[prefix + i]!, oldLine: prefix + i + 1, newLine: prefix + j + 1 })
      i += 1
    }
    while (j < midN) {
      edits.push({ kind: 'add', text: newLines[prefix + j]!, oldLine: prefix + i + 1, newLine: prefix + j + 1 })
      j += 1
    }
  } else {
    for (let i = 0; i < midM; i += 1) {
      edits.push({ kind: 'del', text: oldLines[prefix + i]!, oldLine: prefix + i + 1, newLine: prefix + 1 })
    }
    for (let j = 0; j < midN; j += 1) {
      edits.push({ kind: 'add', text: newLines[prefix + j]!, oldLine: oldEnd + 1, newLine: prefix + j + 1 })
    }
  }

  for (let k = 0; k < m - oldEnd; k += 1) {
    edits.push({
      kind: 'ctx',
      text: oldLines[oldEnd + k]!,
      oldLine: oldEnd + k + 1,
      newLine: newEnd + k + 1,
    })
  }

  const changedIndices: number[] = []
  for (let idx = 0; idx < edits.length; idx += 1) {
    if (edits[idx]!.kind !== 'ctx') changedIndices.push(idx)
  }
  if (changedIndices.length === 0) return []

  const CONTEXT = 3
  const groups: Array<{ start: number; end: number }> = []
  for (const idx of changedIndices) {
    const start = Math.max(0, idx - CONTEXT)
    const end = Math.min(edits.length - 1, idx + CONTEXT)
    const prev = groups.at(-1)
    if (prev && start <= prev.end + 1) {
      prev.end = Math.max(prev.end, end)
    } else {
      groups.push({ start, end })
    }
  }

  const out: DiffLine[] = []
  for (const group of groups) {
    const slice = edits.slice(group.start, group.end + 1)
    const oldCount = slice.filter((e) => e.kind !== 'add').length
    const newCount = slice.filter((e) => e.kind !== 'del').length
    const oldStart = oldCount === 0 ? 0 : slice.find((e) => e.kind !== 'add')!.oldLine
    const newStart = newCount === 0 ? 0 : slice.find((e) => e.kind !== 'del')!.newLine
    out.push({
      kind: 'hunk',
      text: `@@ -${oldStart},${oldCount} +${newStart},${newCount} @@ ${relPath}`,
    })
    for (const item of slice) {
      out.push({ kind: item.kind, text: item.text })
    }
  }
  return out
}

/** Read branch, status files, and unified-3 diff from a confined Git working tree
 *  under `realRoot` without spawning any child process or escaping symlinks. */
export function readConfinedGitStatus(realRepoDir: string, realRoot: string): FsGitStatus {
  try {
    const confinedRepoDir =
      realRepoDir === realRoot
        ? realRoot
        : realRepoDir.startsWith(realRoot + sep)
          ? realRepoDir
          : undefined
    if (!confinedRepoDir || !statSync(confinedRepoDir).isDirectory()) {
      return { live: false }
    }
    const gitCandidate = join(confinedRepoDir, '.git')
    if (!existsSync(gitCandidate)) return { live: false }
    const gitLst = lstatSync(gitCandidate)
    if (gitLst.isSymbolicLink() || !gitLst.isDirectory()) return { live: false }
    const realGitDir = realpathSync(gitCandidate)
    if (!realGitDir.startsWith(realRoot + sep)) return { live: false }

    const head = readHeadBranchAndOid(realGitDir, realRoot)
    if (!head) return { live: false }

    const objects = new ConfinedGitObjectStore(realGitDir, realRoot)
    const headBlobs = new Map<string, string>()
    if (head.headOid) {
      const commitObj = objects.readObject(head.headOid)
      if (!commitObj || commitObj.type !== 'commit') return { live: false }
      const commitText = utf8Decoder.decode(commitObj.data)
      const treeMatch = commitText.match(/^tree\s+([0-9a-f]{40})\b/im)
      if (!treeMatch?.[1]) return { live: false }
      collectHeadBlobs(objects, treeMatch[1].toLowerCase(), '', 0, headBlobs)
    }

    const workFiles = new Map<string, string>()
    collectWorkingFiles(confinedRepoDir, realRoot, confinedRepoDir, '', 0, workFiles)

    const allPaths = [...new Set([...headBlobs.keys(), ...workFiles.keys()])].sort((a, b) =>
      a.localeCompare(b),
    )

    const files: FileNode[] = []
    const diff: DiffLine[] = []
    let diffBytes = 0
    let truncated = false

    const appendDiffLines = (lines: DiffLine[]) => {
      for (const line of lines) {
        if (truncated) break
        const lineBytes = Buffer.byteLength(line.text, 'utf8') + 16
        if (diffBytes + lineBytes > MAX_DIFF_OUTPUT_BYTES) {
          truncated = true
          diff.push({ kind: 'hunk', text: '@@ diff output capped at 64 KB @@' })
          break
        }
        diff.push(line)
        diffBytes += lineBytes
      }
    }

    for (const relPath of allPaths) {
      const headOid = headBlobs.get(relPath)
      const workRealPath = workFiles.get(relPath)

      if (headOid && workRealPath) {
        const blob = objects.readObject(headOid)
        const headData = blob?.type === 'blob' ? blob.data : new Uint8Array(0)
        const workSt = statSync(workRealPath)
        if (workSt.size > MAX_FILE_DIFF_BYTES || headData.byteLength > MAX_FILE_DIFF_BYTES) {
          const sameSize = workSt.size === headData.byteLength
          const workData = sameSize && workSt.size <= MAX_OBJECT_INFLATED_BYTES ? readFileSync(workRealPath) : undefined
          if (workData && bytesEqual(headData, workData)) {
            files.push({ path: relPath, status: 'unchanged' })
          } else {
            files.push({ path: relPath, status: 'modified' })
            appendDiffLines([{ kind: 'hunk', text: `@@ large file modified @@ ${relPath}` }])
          }
          continue
        }
        const workData = readFileSync(workRealPath)
        if (bytesEqual(headData, workData)) {
          files.push({ path: relPath, status: 'unchanged' })
          continue
        }
        files.push({ path: relPath, status: 'modified' })
        if (isLikelyBinary(headData) || isLikelyBinary(workData)) {
          appendDiffLines([{ kind: 'hunk', text: `@@ binary file modified @@ ${relPath}` }])
          continue
        }
        const oldLines = splitLines(utf8Decoder.decode(headData))
        const newLines = splitLines(utf8Decoder.decode(workData))
        appendDiffLines(buildUnifiedFileDiff(relPath, oldLines, newLines))
      } else if (!headOid && workRealPath) {
        files.push({ path: relPath, status: 'added' })
        const workSt = statSync(workRealPath)
        if (workSt.size > MAX_FILE_DIFF_BYTES) {
          appendDiffLines([{ kind: 'hunk', text: `@@ large file added @@ ${relPath}` }])
          continue
        }
        const workData = readFileSync(workRealPath)
        if (isLikelyBinary(workData)) {
          appendDiffLines([{ kind: 'hunk', text: `@@ binary file added @@ ${relPath}` }])
          continue
        }
        const newLines = splitLines(utf8Decoder.decode(workData))
        appendDiffLines(buildUnifiedFileDiff(relPath, [], newLines))
      } else if (headOid && !workRealPath) {
        files.push({ path: relPath, status: 'modified' })
        const blob = objects.readObject(headOid)
        const headData = blob?.type === 'blob' ? blob.data : new Uint8Array(0)
        if (headData.byteLength > MAX_FILE_DIFF_BYTES || isLikelyBinary(headData)) {
          appendDiffLines([{ kind: 'hunk', text: `@@ file deleted @@ ${relPath}` }])
          continue
        }
        const oldLines = splitLines(utf8Decoder.decode(headData))
        appendDiffLines(buildUnifiedFileDiff(relPath, oldLines, []))
      }
    }

    return {
      live: true,
      branch: head.branch,
      files,
      diff,
    }
  } catch {
    return { live: false }
  }
}
