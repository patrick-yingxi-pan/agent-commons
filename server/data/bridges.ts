/** Seed Bridges. In local/native/demo mode we seed the co-located Bridge
 *  ("This Device") with multi-family offerings (filesystem, Git repo, local MCP,
 *  local model, and unprovisioned host compute), plus a demo paired service
 *  Bridge for Ada's workspace so multi-Bridge fan-out and tenant isolation are
 *  exercised out of the box. Remote clean boots (`BACKEND=remote`) seed none. */
import { join } from 'node:path'
import {
  bridgeProjectedTarget,
  type BridgeCapability,
  type BridgeOffering,
  type BridgeProvision,
} from '../../contract/bridges.ts'
import type { StoredBridge } from '../bridgePersistence.ts'

export const BRIDGE_SCOPE = '~/projects'
export const LOCAL_BRIDGE_ID = 'bridge-local'
export const DEMO_VPC_BRIDGE_ID = 'bridge-vpc-analytics'

function buildProvisions(
  bridgeId: string,
  offerings: readonly BridgeOffering[],
  provisionedIds: ReadonlySet<string>,
): BridgeProvision[] {
  return offerings.map((off) => {
    const target = bridgeProjectedTarget(bridgeId, off.offeringId, off.family)
    return {
      offeringId: off.offeringId,
      provisioned: provisionedIds.has(off.offeringId),
      projectedKind: target.projectedKind,
      projectedId: target.projectedId,
    }
  })
}

const LOCAL_OFFERINGS: BridgeOffering[] = [
  {
    offeringId: 'workspace-fs',
    family: 'filesystem',
    label: 'Workspace Projects',
    detail: '~/projects · confined host directory reader & snapshots',
    scopes: [BRIDGE_SCOPE],
    monotonic: true,
    deliveryMode: 'live-and-snapshot',
    descriptor: { family: 'filesystem', rootLabel: BRIDGE_SCOPE, writable: true },
  },
  {
    offeringId: 'insights-repo',
    family: 'repo',
    label: 'insights-dashboard',
    detail: '~/projects/insights-dashboard · branch main',
    scopes: [`${BRIDGE_SCOPE}/insights-dashboard`],
    monotonic: true,
    deliveryMode: 'snapshot',
    descriptor: { family: 'repo', branch: 'main', origin: 'local' },
  },
  {
    offeringId: 'sqlite-mcp',
    family: 'mcp',
    label: 'Local SQLite Inspector',
    detail: 'stdio MCP · 3 read/explain tools',
    scopes: ['sqlite_query', 'sqlite_schema', 'sqlite_explain'],
    monotonic: false,
    deliveryMode: 'live',
    descriptor: {
      family: 'mcp',
      transport: 'stdio',
      tools: [
        { name: 'sqlite_query', description: 'Run a bounded read query against the local analytics SQLite file.' },
        { name: 'sqlite_schema', description: 'List tables, columns, and indexes.' },
        { name: 'sqlite_explain', description: 'Inspect the SQLite query plan without mutating rows.' },
      ],
    },
  },
  {
    offeringId: 'local-ollama',
    family: 'model',
    label: 'Local Ollama Runtime',
    detail: '127.0.0.1:11434 · edge-hosted open-weights catalog',
    scopes: ['llama-3.3-70b', 'qwen-2.5-coder-32b'],
    monotonic: true,
    deliveryMode: 'live',
    descriptor: {
      family: 'model',
      protocol: 'anthropic-messages',
      modelFamily: 'llama',
      defaultModelId: 'llama-3.3-70b',
      effortLevels: ['Low', 'Medium', 'High'],
      models: [
        {
          id: 'llama-3.3-70b',
          label: 'Llama 3.3 70B (Local)',
          blurb: 'Edge-hosted general reasoning model via local Bridge.',
          contextWindow: 131072,
          maxOutputTokens: 8192,
        },
        {
          id: 'qwen-2.5-coder-32b',
          label: 'Qwen 2.5 Coder 32B (Local)',
          blurb: 'Local code analysis & diff drafting model.',
          contextWindow: 65536,
          maxOutputTokens: 8192,
        },
      ],
    },
  },
  {
    offeringId: 'host-terminal',
    family: 'compute',
    label: 'Workspace Terminal & Build',
    detail: 'Guarded shell & test execution inside attached folder scopes',
    scopes: ['*'],
    monotonic: false,
    deliveryMode: 'live',
    descriptor: { family: 'compute', capability: 'terminal' },
  },
]

const LOCAL_CAPABILITIES: BridgeCapability[] = [
  { type: 'fs.read', scopes: [BRIDGE_SCOPE] },
  { type: 'fs.list', scopes: [BRIDGE_SCOPE] },
  { type: 'fs.write', scopes: [BRIDGE_SCOPE] },
  { type: 'terminal', scopes: ['*'] },
  { type: 'process', scopes: ['*'] },
  { type: 'mcp.call', scopes: ['sqlite_query', 'sqlite_schema', 'sqlite_explain'] },
  { type: 'model.generate', scopes: ['llama-3.3-70b', 'qwen-2.5-coder-32b'] },
]

export const LOCAL_BRIDGE_SEED: StoredBridge = {
  id: LOCAL_BRIDGE_ID,
  kind: 'co-located',
  label: 'This Device',
  host: 'localhost',
  configurationRevision: 0,
  secretRevision: 0,
  capabilities: LOCAL_CAPABILITIES,
  offerings: LOCAL_OFFERINGS,
  provisions: buildProvisions(
    LOCAL_BRIDGE_ID,
    LOCAL_OFFERINGS,
    new Set(['workspace-fs', 'insights-repo', 'sqlite-mcp', 'local-ollama']),
  ),
}

const CLEAN_LOCAL_OFFERINGS: BridgeOffering[] = LOCAL_OFFERINGS.filter(
  (o) => o.family === 'filesystem' || o.family === 'compute',
)

const CLEAN_LOCAL_CAPABILITIES: BridgeCapability[] = [
  { type: 'fs.read', scopes: [BRIDGE_SCOPE] },
  { type: 'fs.list', scopes: [BRIDGE_SCOPE] },
  { type: 'fs.write', scopes: [BRIDGE_SCOPE] },
  { type: 'terminal', scopes: ['*'] },
  { type: 'process', scopes: ['*'] },
]

/** Clean first-boot co-located Bridge: exposes only real host filesystem/compute
 *  custody without fictional demo Ollama/MCP/Repo offerings (`SERVER-O3`). */
export const LOCAL_BRIDGE_CLEAN_SEED: StoredBridge = {
  id: LOCAL_BRIDGE_ID,
  kind: 'co-located',
  label: 'This Device',
  host: 'localhost',
  configurationRevision: 0,
  secretRevision: 0,
  capabilities: CLEAN_LOCAL_CAPABILITIES,
  offerings: CLEAN_LOCAL_OFFERINGS,
  provisions: buildProvisions(LOCAL_BRIDGE_ID, CLEAN_LOCAL_OFFERINGS, new Set(['workspace-fs'])),
}

const VPC_OFFERINGS: BridgeOffering[] = [
  {
    offeringId: 'vpc-vllm',
    family: 'model',
    label: 'VPC vLLM Cluster',
    detail: 'eu-west GPU subnet · private open-weights inference',
    scopes: ['deepseek-r1-distill-70b'],
    monotonic: true,
    deliveryMode: 'live',
    descriptor: {
      family: 'model',
      protocol: 'anthropic-messages',
      modelFamily: 'deepseek',
      defaultModelId: 'deepseek-r1-distill-70b',
      effortLevels: ['Low', 'Medium', 'High'],
      models: [
        {
          id: 'deepseek-r1-distill-70b',
          label: 'DeepSeek R1 Distill 70B (VPC)',
          blurb: 'Private VPC reasoning endpoint bridged over outbound rendezvous.',
          contextWindow: 131072,
          maxOutputTokens: 8192,
        },
      ],
    },
  },
  {
    offeringId: 'warehouse-connector',
    family: 'connector',
    label: 'Metrics Warehouse Replica',
    detail: 'eu-west VPC · edge-vault IAM credentials',
    scopes: ['analytics.events_daily', 'analytics.retention_cohorts'],
    monotonic: true,
    deliveryMode: 'live',
    descriptor: {
      family: 'connector',
      connectorKind: 'connector',
      blurb: 'Read-only metrics warehouse bridged from private Analytics VPC without exposing database credentials to the web tier.',
      access: ['Read daily event aggregates', 'Read retention cohort tables'],
      itemsLabel: 'Bridged tables',
      items: [
        { label: 'analytics.events_daily', meta: 'read-only · partitioned by UTC day' },
        { label: 'analytics.retention_cohorts', meta: 'read-only · weekly rollups' },
      ],
    },
  },
  {
    offeringId: 'internal-registry-mcp',
    family: 'mcp',
    label: 'Internal Service Catalog MCP',
    detail: 'private HTTP MCP · 2 service-ownership tools',
    scopes: ['lookup_service_owner', 'list_deploy_windows'],
    monotonic: true,
    deliveryMode: 'live',
    descriptor: {
      family: 'mcp',
      transport: 'http',
      tools: [
        { name: 'lookup_service_owner', description: 'Look up on-call rotation and owning team for an internal service.' },
        { name: 'list_deploy_windows', description: 'Check active change-freeze and release windows.' },
      ],
    },
  },
]

export const DEMO_VPC_BRIDGE_SEED: StoredBridge = {
  id: DEMO_VPC_BRIDGE_ID,
  tenantId: 'tenant-acme',
  ownerUserId: 'user-ada',
  kind: 'service',
  label: 'Analytics VPC Bridge',
  host: 'vpc-eu-west.internal',
  configurationRevision: 0,
  secretRevision: 0,
  secretHint: 'br_live_••••7c2a',
  capabilities: [
    { type: 'model.generate', scopes: ['deepseek-r1-distill-70b'] },
    { type: 'connector.call', scopes: ['analytics.events_daily', 'analytics.retention_cohorts'] },
    { type: 'mcp.call', scopes: ['lookup_service_owner', 'list_deploy_windows'] },
  ],
  offerings: VPC_OFFERINGS,
  provisions: buildProvisions(DEMO_VPC_BRIDGE_ID, VPC_OFFERINGS, new Set(['vpc-vllm', 'warehouse-connector'])),
}

/** Server-only fixed binding: bridge id → logical root + REAL on-disk directory.
 *  Defaults to `sample-runner-host/` in-repo; override with `CONTEXT_BRIDGE_ROOT`
 *  (or `CONTEXT_RUNNER_ROOT` env fallback for operator scripts). */
export const BRIDGE_FS_BINDINGS: Record<string, { root: string; scope: string }> = {
  [LOCAL_BRIDGE_ID]: {
    root: process.env.CONTEXT_BRIDGE_ROOT ?? process.env.CONTEXT_RUNNER_ROOT ?? join(process.cwd(), 'sample-runner-host'),
    scope: BRIDGE_SCOPE,
  },
}
