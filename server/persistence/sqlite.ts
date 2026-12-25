/** ── Embedded-SQLite persistence backend ─────────────────────────────────────
 *  Single-process embedded SQLite storage (`node:sqlite`, `DatabaseSync`) with
 *  zero added npm dependencies.
 *
 *  Selected with `PERSIST_BACKEND=sqlite` (the default stays JSON, so existing runs
 *  and the in-memory test suite are unchanged). Storage shape, driven off the
 *  shared `SLICE_KIND` manifest so it can't drift from `PersistedState`:
 *    • `kv(key, json)`              — singleton slices + the `__slices__` manifest row,
 *    • `entities(slice, idx, …)`    — ordered list slices, one row per entity,
 *    • `map_entries(slice, key, …)` — `Map`-as-entries slices, one row per entry,
 *    • `image_assets(id, …)`        — diff-synced uploaded images and private originals,
 *    • `partner_artifacts(id, …)`   — diff-synced Task Partner artifact payloads.
 *  Large binary/base64 payloads in `image_assets` and `partner_artifacts` are
 *  diff-synced in place so unchanged bytes are neither re-encoded nor rewritten on
 *  ordinary saves. Remaining metadata slices are rewritten transactionally from
 *  the in-memory store on each commit (single-process desktop architecture; not a
 *  concurrent multi-writer relational database). Forward-only migrations manage
 *  on-disk schema evolution.
 *
 *  `load()` returns null only for a database created by this backend on first boot;
 *  existing unreadable/incompatible state throws so it cannot be silently replaced.
 *  `save()` throws on any failed transaction so the caller cannot acknowledge an
 *  undurable mutation. An uncategorized slice is also loud. */
import { existsSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { createRequire } from 'node:module'
import {
  SLICE_KIND,
  databaseFile,
  hasCorePersistedShape,
  type PersistedState,
  type PersistenceBackend,
} from './format.ts'
import { migrateState } from './migrate.ts'
import type { ImageSnapshot } from '../../contract/imageInput.ts'
import type { ImageOriginal } from '../../contract/imageOriginal.ts'
import type { PartnerWorkSnapshot } from '../taskPartners/taskStorage.ts'
import type { StoredArtifact } from '../taskPartners/taskTerms.ts'
type ImageContent = { image: ImageSnapshot; original?: ImageOriginal }
const copyContent = (row: ImageContent): ImageContent => ({ image: { ...row.image }, ...(row.original ? { original: { ...row.original } } : {}) })
const sameOriginal = (a?: ImageOriginal, b?: ImageOriginal) => a?.name === b?.name && a?.data === b?.data && a?.byteLength === b?.byteLength
const copyPartnerArtifact = (a: StoredArtifact): StoredArtifact => ({
  ref: { ...a.ref },
  bytes: a.bytes,
  ...(a.uploadedFor !== undefined ? { uploadedFor: a.uploadedFor } : {}),
  created: a.created,
})
function samePartnerArtifact(a: StoredArtifact, b: StoredArtifact): boolean {
  return (
    a.bytes === b.bytes &&
    a.created === b.created &&
    a.uploadedFor === b.uploadedFor &&
    a.ref.artifactId === b.ref.artifactId &&
    a.ref.digest === b.ref.digest &&
    a.ref.mediaType === b.ref.mediaType
  )
}

function sameImage(a: ImageSnapshot, b: ImageSnapshot): boolean {
  return a.data === b.data && a.mimeType === b.mimeType && a.width === b.width && a.height === b.height && a.byteLength === b.byteLength
}

// ── Minimal local typing for the `node:sqlite` surface we use ─────────────────
// (the server hand-rolls its Node types in node.d.ts rather than pull in @types/node).
type SqliteValue = string | number | bigint | null | Uint8Array
interface SqliteStatement {
  run(...params: SqliteValue[]): { changes: number; lastInsertRowid: number | bigint }
  all(...params: SqliteValue[]): Record<string, unknown>[]
  get(...params: SqliteValue[]): Record<string, unknown> | undefined
}
interface SqliteDatabase {
  exec(sql: string): void
  prepare(sql: string): SqliteStatement
  close(): void
}
interface SqliteModule {
  DatabaseSync: new (path: string) => SqliteDatabase
}

/** The `__slices__` manifest row records which top-level keys were present in the
 *  saved state, so load reconstructs exactly the JSON-canonical shape (an absent
 *  optional slice stays absent; a present-but-empty array comes back as `[]`). */
const SLICES_KEY = '__slices__'
const SQLITE_COMPANION_SUFFIXES = ['-wal', '-shm', '-journal'] as const
const APPLICATION_TABLES = ['schema_migrations', 'kv', 'entities', 'map_entries'] as const

/** Forward-only, ordered schema migrations (F6 PD28). Each runs once, in a
 *  transaction, recorded in `schema_migrations`. Append new migrations; never edit a
 *  shipped one — that's how the on-disk schema evolves without discard-and-reseed. */
const MIGRATIONS: { version: number; sql: string }[] = [
  {
    version: 1,
    sql: `
      CREATE TABLE kv (
        key  TEXT PRIMARY KEY,
        json TEXT NOT NULL
      );
      CREATE TABLE entities (
        slice     TEXT    NOT NULL,
        idx       INTEGER NOT NULL,
        entity_id TEXT,
        json      TEXT    NOT NULL,
        PRIMARY KEY (slice, idx)
      );
      CREATE INDEX entities_by_id ON entities (slice, entity_id);
      CREATE TABLE map_entries (
        slice TEXT    NOT NULL,
        key   TEXT    NOT NULL,
        ord   INTEGER NOT NULL,
        json  TEXT    NOT NULL,
        PRIMARY KEY (slice, key)
      );
    `,
  },
  {
    version: 2,
    sql: `
      CREATE TABLE image_assets (
        id TEXT PRIMARY KEY,
        tenant_id TEXT NOT NULL,
        image_json TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        ord INTEGER NOT NULL
      );
      CREATE INDEX image_assets_by_tenant ON image_assets (tenant_id);
    `,
  },
  { version: 3, sql: 'ALTER TABLE image_assets ADD COLUMN original_json TEXT;' },
  {
    version: 4,
    sql: `
      CREATE TABLE partner_artifacts (
        id TEXT PRIMARY KEY,
        json TEXT NOT NULL,
        ord INTEGER NOT NULL
      );
    `,
  },
]

/** Best-effort id extraction for the `entities.entity_id` index column — populated
 *  for queryability only; reconstruction never reads it. */
function idOf(value: unknown): string | null {
  if (value && typeof value === 'object' && 'id' in value) {
    const id = (value as { id: unknown }).id
    if (typeof id === 'string' || typeof id === 'number') return String(id)
  }
  return null
}

export class SqliteBackend implements PersistenceBackend {
  readonly name = 'sqlite'
  readonly #db: SqliteDatabase
  readonly #path: string
  readonly #freshAtOpen: boolean
  // The process owns this connection. Retain immutable content references so an
  // ordinary small mutation need not reread/re-encode the entire image or
  // task-partner artifact library.
  #imageContent = new Map<string, ImageContent>()
  #partnerArtifacts = new Map<string, StoredArtifact>()

  /** Opens (creating if absent) the database at `path` and brings its schema up to
   *  date. `path` defaults to `databaseFile()`; tests pass `':memory:'` or a temp
   *  file. Throws if `node:sqlite` is unavailable or the file can't be opened —
   *  sqlite is opt-in, so a misconfiguration should fail loudly, not silently. */
  constructor(path: string = databaseFile()) {
    this.#path = path
    const mainExists = path !== ':memory:' && existsSync(path)
    const orphan = path === ':memory:' || mainExists
      ? undefined
      : SQLITE_COMPANION_SUFFIXES.map((suffix) => `${path}${suffix}`).find(existsSync)
    this.#freshAtOpen = path === ':memory:' || (!mainExists && !orphan)
    if (orphan) throw new Error(`[persist] SQLite store is missing while recovery data remains at ${orphan}`)
    if (path !== ':memory:') {
      const dir = dirname(path)
      if (dir && !existsSync(dir)) mkdirSync(dir, { recursive: true })
    }
    // Lazy `require` so importing this module is cheap and `node:sqlite`'s
    // experimental warning only fires when the backend is actually constructed.
    const require = createRequire(import.meta.url)
    const { DatabaseSync } = require('node:sqlite') as SqliteModule
    this.#db = new DatabaseSync(path)
    try {
      // A pre-existing SQLite file must first prove it belongs to this application.
      // Otherwise #migrate would CREATE our schema inside an unrelated/partially
      // corrupted database before startup eventually refused it.
      if (!this.#freshAtOpen) {
        const tables = new Set(
          this.#db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => String(row.name)),
        )
        const missing = APPLICATION_TABLES.filter((table) => !tables.has(table))
        if (missing.length) throw new Error(`existing database has no complete Agent Commons schema marker (${missing.join(', ')} missing)`)
      }
      // WAL: concurrent readers + a single writer, and better crash recovery than the
      // rollback journal. (No `foreign_keys` pragma — the schema declares no FKs yet.)
      this.#db.exec('PRAGMA journal_mode = WAL;')
      this.#migrate()
    } catch (error) {
      try {
        this.#db.close()
      } catch {
        /* preserve the original startup failure */
      }
      throw error
    }
  }

  /** Apply any unapplied migrations in order, each in its own transaction. */
  #migrate(): void {
    this.#db.exec(
      `CREATE TABLE IF NOT EXISTS schema_migrations (
         version    INTEGER PRIMARY KEY,
         applied_at TEXT    NOT NULL
       );`,
    )
    const applied = new Set(
      this.#db.prepare('SELECT version FROM schema_migrations').all().map((r) => Number(r.version)),
    )
    const record = this.#db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)')
    for (const m of MIGRATIONS) {
      if (applied.has(m.version)) continue
      this.#db.exec('BEGIN')
      try {
        this.#db.exec(m.sql)
        record.run(m.version, new Date().toISOString())
        this.#db.exec('COMMIT')
      } catch (err) {
        this.#db.exec('ROLLBACK')
        throw err
      }
    }
  }

  /** Reconstruct `PersistedState` from the three tables. A database created by this
   *  backend with no manifest is genuine first boot and returns null. Missing state
   *  in an existing file, incompatible versions, invalid shape, and read failures
   *  throw so startup cannot replace acknowledged data with seeds. */
  load(): PersistedState | null {
    try {
      const slicesRow = this.#db.prepare('SELECT json FROM kv WHERE key = ?').get(SLICES_KEY)
      if (!slicesRow) {
        if (this.#freshAtOpen) return null
        throw new Error('store manifest is missing from an existing database')
      }
      const present = JSON.parse(String(slicesRow.json)) as (keyof PersistedState)[]

      const result: Record<string, unknown> = {}
      for (const key of present) {
        const kind = SLICE_KIND[key]
        if (!kind) continue // a slice this build no longer knows — skip it
        if (key === 'imageAssets') {
          const rows = this.#db.prepare('SELECT id, tenant_id, image_json, original_json, created_at FROM image_assets ORDER BY ord').all()
          result[key] = rows.map((r) => ({ id: String(r.id), tenantId: String(r.tenant_id), image: JSON.parse(String(r.image_json)), createdAt: Number(r.created_at), ...(r.original_json === null ? {} : { original: JSON.parse(String(r.original_json)) }) }))
          continue
        }
        if (kind === 'singleton') {
          const row = this.#db.prepare('SELECT json FROM kv WHERE key = ?').get(key)
          if (row) {
            const parsed = JSON.parse(String(row.json))
            if (key === 'partnerWork' && parsed && typeof parsed === 'object') {
              const artifactRows = this.#db
                .prepare('SELECT id, json FROM partner_artifacts ORDER BY ord')
                .all()
              if (artifactRows.length > 0) {
                ;(parsed as PartnerWorkSnapshot).artifacts = artifactRows.map((r) => [
                  String(r.id),
                  JSON.parse(String(r.json)) as StoredArtifact,
                ])
              }
            }
            result[key] = parsed
          }
        } else if (kind === 'array') {
          const rows = this.#db
            .prepare('SELECT json FROM entities WHERE slice = ? ORDER BY idx')
            .all(key)
          result[key] = rows.map((r) => JSON.parse(String(r.json)))
        } else {
          const rows = this.#db
            .prepare('SELECT key, json FROM map_entries WHERE slice = ? ORDER BY ord')
            .all(key)
          result[key] = rows.map((r) => [String(r.key), JSON.parse(String(r.json))])
        }
      }

      // Bring a supported older snapshot up to the current version (F1 PD6).
      const migrated = migrateState(result as unknown as PersistedState)
      if (!migrated) throw new Error('store version is unsupported or has no migration path')
      if (!hasCorePersistedShape(migrated)) throw new Error('store snapshot is missing required core slices')
      this.#imageContent = new Map((migrated.imageAssets ?? []).map((row) => [row.id, copyContent(row)]))
      const storedPartnerIds = new Set(
        this.#db.prepare('SELECT id FROM partner_artifacts').all().map((r) => String(r.id)),
      )
      this.#partnerArtifacts = new Map(
        (Array.isArray(migrated.partnerWork?.artifacts) ? migrated.partnerWork.artifacts : [])
          .filter(([id]) => storedPartnerIds.has(id))
          .map(([id, artifact]) => [id, copyPartnerArtifact(artifact)]),
      )
      return migrated
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err)
      throw new Error(`[persist] existing SQLite store at ${this.#path} is unreadable or incompatible: ${detail}`)
    }
  }

  /** Replace the logical snapshot in one transaction. Legacy slices are rewritten;
   *  immutable image rows are diff-synced so unchanged content is never updated.
   *  Any failed transaction throws after rollback. */
  save(state: PersistedState): void {
    const present = (Object.keys(state) as (keyof PersistedState)[]).filter(
      (k) => state[k] !== undefined,
    )
    const unknown = present.filter((k) => !SLICE_KIND[k])
    if (unknown.length) {
      throw new Error(`[persist] uncategorized slice(s) in SLICE_KIND: ${unknown.join(', ')}`)
    }

    try {
      this.#db.exec('BEGIN')
      this.#db.exec('DELETE FROM kv; DELETE FROM entities; DELETE FROM map_entries;')

      const putKv = this.#db.prepare('INSERT INTO kv (key, json) VALUES (?, ?)')
      const putEntity = this.#db.prepare(
        'INSERT INTO entities (slice, idx, entity_id, json) VALUES (?, ?, ?, ?)',
      )
      const putMapEntry = this.#db.prepare(
        'INSERT INTO map_entries (slice, key, ord, json) VALUES (?, ?, ?, ?)',
      )

      putKv.run(SLICES_KEY, JSON.stringify(present))
      const desiredImages = state.imageAssets ?? []
      const existingImages = new Map(this.#db.prepare('SELECT id, tenant_id, created_at, ord FROM image_assets').all().map((r) => [String(r.id), r]))
      const wantedImages = new Set(desiredImages.map((row) => row.id))
      const removeImage = this.#db.prepare('DELETE FROM image_assets WHERE id = ?')
      for (const id of existingImages.keys()) if (!wantedImages.has(id)) removeImage.run(id)
      const insertImage = this.#db.prepare('INSERT INTO image_assets (id, tenant_id, image_json, original_json, created_at, ord) VALUES (?, ?, ?, ?, ?, ?)')
      const updateImage = this.#db.prepare('UPDATE image_assets SET tenant_id = ?, image_json = ?, original_json = ?, created_at = ?, ord = ? WHERE id = ?')
      const reorderImage = this.#db.prepare('UPDATE image_assets SET ord = ? WHERE id = ?')
      const readImage = this.#db.prepare('SELECT image_json, original_json FROM image_assets WHERE id = ?')
      const nextImageContent = new Map<string, ImageContent>()
      for (const [ord, row] of desiredImages.entries()) {
        const old = existingImages.get(row.id)
        const stored = old && !this.#imageContent.has(row.id) ? readImage.get(row.id) : undefined
        const priorContent = old && (this.#imageContent.get(row.id) ?? (stored && { image: JSON.parse(String(stored.image_json)), ...(stored.original_json === null ? {} : { original: JSON.parse(String(stored.original_json)) }) }))
        // Large source containers are encoded only when content actually changes.
        if (!old) insertImage.run(row.id, row.tenantId, JSON.stringify(row.image), row.original ? JSON.stringify(row.original) : null, row.createdAt, ord)
        else if (String(old.tenant_id) !== row.tenantId || !priorContent || !sameImage(priorContent.image, row.image) || !sameOriginal(priorContent.original, row.original) || Number(old.created_at) !== row.createdAt) updateImage.run(row.tenantId, JSON.stringify(row.image), row.original ? JSON.stringify(row.original) : null, row.createdAt, ord, row.id)
        else if (Number(old.ord) !== ord) reorderImage.run(ord, row.id)
        nextImageContent.set(row.id, copyContent(row))
      }
      const desiredPartnerArtifacts: [string, StoredArtifact][] =
        state.partnerWork && typeof state.partnerWork === 'object' && Array.isArray(state.partnerWork.artifacts)
          ? state.partnerWork.artifacts
          : []
      const existingPartnerArtifacts = new Map(
        this.#db.prepare('SELECT id, ord FROM partner_artifacts').all().map((r) => [String(r.id), r]),
      )
      const wantedPartnerArtifacts = new Set(desiredPartnerArtifacts.map(([id]) => id))
      const removePartnerArtifact = this.#db.prepare('DELETE FROM partner_artifacts WHERE id = ?')
      for (const id of existingPartnerArtifacts.keys()) {
        if (!wantedPartnerArtifacts.has(id)) removePartnerArtifact.run(id)
      }
      const insertPartnerArtifact = this.#db.prepare('INSERT INTO partner_artifacts (id, json, ord) VALUES (?, ?, ?)')
      const updatePartnerArtifact = this.#db.prepare('UPDATE partner_artifacts SET json = ?, ord = ? WHERE id = ?')
      const reorderPartnerArtifact = this.#db.prepare('UPDATE partner_artifacts SET ord = ? WHERE id = ?')
      const readPartnerArtifact = this.#db.prepare('SELECT json FROM partner_artifacts WHERE id = ?')
      const nextPartnerArtifacts = new Map<string, StoredArtifact>()
      for (const [ord, [id, artifact]] of desiredPartnerArtifacts.entries()) {
        const old = existingPartnerArtifacts.get(id)
        const stored = old && !this.#partnerArtifacts.has(id) ? readPartnerArtifact.get(id) : undefined
        const prior = old
          ? this.#partnerArtifacts.get(id) ?? (stored ? (JSON.parse(String(stored.json)) as StoredArtifact) : undefined)
          : undefined
        if (!old) insertPartnerArtifact.run(id, JSON.stringify(artifact), ord)
        else if (!prior || !samePartnerArtifact(prior, artifact)) updatePartnerArtifact.run(JSON.stringify(artifact), ord, id)
        else if (Number(old.ord) !== ord) reorderPartnerArtifact.run(ord, id)
        nextPartnerArtifacts.set(id, copyPartnerArtifact(artifact))
      }

      for (const key of present) {
        const kind = SLICE_KIND[key]
        const value = state[key]
        if (key === 'imageAssets') {
          continue
        } else if (kind === 'singleton') {
          if (key === 'partnerWork' && value && typeof value === 'object' && Array.isArray((value as PartnerWorkSnapshot).artifacts)) {
            putKv.run(key, JSON.stringify({ ...(value as PartnerWorkSnapshot), artifacts: [] }))
          } else {
            putKv.run(key, JSON.stringify(value))
          }
        } else if (kind === 'array') {
          ;(value as unknown[]).forEach((item, idx) => {
            putEntity.run(key, idx, idOf(item), JSON.stringify(item))
          })
        } else {
          ;(value as [string, unknown][]).forEach(([k, v], ord) => {
            putMapEntry.run(key, k, ord, JSON.stringify(v))
          })
        }
      }

      this.#db.exec('COMMIT')
      this.#imageContent = nextImageContent
      this.#partnerArtifacts = nextPartnerArtifacts
    } catch (err) {
      try {
        this.#db.exec('ROLLBACK')
      } catch {
        /* nothing to roll back */
      }
      throw err
    }
  }

  close(): void {
    this.#db.close()
  }
}
