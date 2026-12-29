/** ── Contract: Add-context + saved-context types ───────────────────────────
 *  The six kinds of context a session can attach, plus the set-up contexts the
 *  Contexts page lists and the per-connector sidebar detail. Add-context browse
 *  candidates use the route-owned `ContextCatalog` shape below. */
import type { Connector, DiffLine, FileNode } from './entities.ts'
import type { FsSource } from './fs.ts'
import type { BridgeProvenance } from './bridges.ts'

export type ContextTypeId = 'files' | 'photos' | 'folder' | 'repo' | 'connector' | 'mcp'

/** Runtime twin of `ContextTypeId` for request validation. Keeping the closed
 * set beside the union prevents a newly-added kind from being accepted by one
 * backend door and refused by another. */
export const CONTEXT_TYPE_IDS: readonly ContextTypeId[] = ['files', 'photos', 'folder', 'repo', 'connector', 'mcp']

/** A set-up context's kind on the Contexts page. */
export type SavedContextKind = 'connector' | 'mcp' | 'repo'

/** Setup/auth state. Connectors & MCP servers toggle between the two; repos are
 *  always 'connected' (a GitHub repo's real dependency is the GitHub connector,
 *  surfaced via `dependsOnGitHub`). */
export type ContextStatus = 'connected' | 'needs-auth'

/** A reusable context the workspace already knows about — something that took
 *  auth or manual setup (a connector, an MCP server) or a repo attached before.
 *  Lives on the Contexts page; any session can reuse it without re-auth. */
export interface SavedContext {
  id: string
  label: string
  kind: SavedContextKind
  status: ContextStatus
  /** Server-owned ordering for the connection/auth dimension only. Usage
   *  counters and descriptive metadata remain orthogonal. Legacy rows omit it
   *  and therefore begin at revision zero. */
  connectionRevision?: number
  /** Account, scope, or path · branch — the row's one-line subtitle. */
  detail: string
  /** When it was last attached (epoch ms); `null` when never attached. The UI
   *  renders a live "time ago" label from it (src/lib/relativeTime). */
  lastUsedAt: number | null
  /** How many sessions have attached this. */
  sessions: number
  /** Connectors only — drives the row icon (GitHub mark vs generic plug). */
  connectorKind?: Connector['kind']
  /** Repos only — how it's attached, and whether it leans on the GitHub connector. */
  origin?: 'local' | 'github'
  dependsOnGitHub?: boolean
  /** Serve-time provenance when this context is dynamically provisioned from a Bridge. */
  bridge?: BridgeProvenance
}

/** The Contexts page payload: the set-up contexts + which connector/MCP ids are
 *  connected (the "Connected" quick lists / recents seed derive from these). */
export interface SavedContextsSnapshot {
  contexts: SavedContext[]
  connectedConnectorIds: string[]
  connectedMcpIds: string[]
}

/** A development-only browse candidate for a connector integration. */
export interface ConnectorCatalogOption {
  id: string
  label: string
  kind?: Connector['kind']
}

/** A development-only MCP fixture candidate. Real external MCP connections
 * arrive through the separately-owned MCP connection registry. */
export interface McpCatalogOption {
  id: string
  label: string
  meta: string
}

/** A development-only repository fixture candidate with its authored payload. */
export type RepoCatalogOption =
  | {
      id: string
      path: string
      branch: string
      remote?: string
      meta: string
      files: FileNode[]
      diff: DiffLine[]
      terminal: string[]
      origin: 'local'
    }
  | {
      id: string
      remote: string
      branch: string
      meta: string
      files: FileNode[]
      diff: DiffLine[]
      terminal: string[]
      origin: 'github'
    }

/** Route-owned browse catalog. Fixture candidates are present only for the
 * persisted development demo world; `setups` carries their page projection. */
export interface ContextCatalog {
  developmentFixtures: boolean
  connectors: ConnectorCatalogOption[]
  mcp: McpCatalogOption[]
  repos: RepoCatalogOption[]
  setups: SavedContext[]
}

/** The sidebar detail shown for one connector / MCP server. The mock derives it
 *  from the connector; a real backend would fetch live resources from the
 *  connected service. */
export interface ConnectorDetail {
  blurb: string
  access: string[]
  itemsLabel: string
  items: { label: string; meta?: string }[]
}

/** ── Session ↔ context binding (the attachment of record) ───────────────────
 *  A context element attached to a session, persisted server-side — the durable
 *  replacement for ephemeral client-side attach. This is the object a resource
 *  *guardian* hangs off (see docs/shared-resource-coordination.md): every
 *  session-initiated effect is mediated by *naming* one of these. */
export interface SessionContext {
  /** The context element's id (a repo / folder / connector / mcp / file id). */
  id: string
  type: ContextTypeId
  label: string
  /** The resource boundary this attachment authorizes: a path root for
   *  `folder` / `repo`, an account / scope for `connector` / `mcp`. `'*'` is
   *  unscoped. An effect routed through this context must fall within `scope`. */
  scope: string
  /** Which filesystem source a `files` / `photos` / `folder` context came from —
   *  the UI host, a bridge, or the web backend's cloud storage (contract/fs.ts).
   *  Lets effect mediation resolve the right host. Absent for non-fs contexts. */
  source?: FsSource
}

declare module './api.ts' {
  interface UpdateSessionContextStateRequest {
    /** Optional optimistic CAS precondition matching `SessionContextState.workspaceRevision`. */
    expectedWorkspaceRevision?: number
  }
  interface SessionContextState {
    /** Monotonic server-owned revision of the session's context bindings and workspace state. */
    workspaceRevision?: number
  }
}
