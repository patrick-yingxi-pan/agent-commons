# F4 · Capability broker & Layer-1 Bridge protocol

> **Foundation.** How the server safely brokers effects on hosts it doesn't run —
> the production form of the Layer-1 Bridge registry (`server/bridgeRegistry.ts`,
> durably persisted via `server/bridgePersistence.ts`), the effect journal
> (`server/bridgeJournal.ts`), the guardian (`server/guardian.ts`), and the Bridge runtime
> (`server/bridgeRuntime.ts`, `connector/bridge-connector.ts`). Serves spec BROKER-1..6 and promotes the exploration
> in [`docs/capability-broker-architecture.md`](../capability-broker-architecture.md)
> + [`docs/shared-resource-coordination.md`](../shared-resource-coordination.md).

## 1. Problem & scope

The broker spans both in-process co-located execution and paired outbound Bridge daemons: a durable Bridge registry,
a journal (D2), a guardian (D5), and `runCapability` enforcing the host grant (D3).
Production scales this across replicas: **paired Bridge daemons run as separate processes
on separate hosts**, reached over an outbound rendezvous channel, with real identity, transport, durability,
and high availability.

**Shared vs deployment-specific.** The *protocol* (enroll → advertise offerings → explicit Layer-2 provision → invoke →
journal → reserve) is shared. **Desktop** = one built-in **co-located** Bridge (`This Device`) in the sidecar
process (the broker doc's "fast path") plus optional paired Bridges. **Web** = remote
Bridge daemons dialing in via `connector/bridge-connector.ts`, brokered with outbound long-poll/stream relay.

## 2. Design

### 2.1 Bridge identity, enrollment & transport

- **Enrollment** — a Bridge is bound to a tenant (with private person custody in shared orgs) and paired with a scoped,
  rotatable `br_live_…` secret hashed at rest (`server/bridgePersistence.ts`, F2 PD12), never user credentials. Creation mints a
  **durable id** (broker-doc D4; `contract/bridges.ts` — identity and explicit Layer-2 provisions persist
  across reconnect and restart). Bridge ids are validated to a safe
  slug (`POST /bridges`).
- **Transport** — the Bridge daemon **dials out** to the broker (`POST /bridges/poll` + `POST /bridges/reply`, or a persistent stream in multi-replica web deployments), so it works behind NAT/firewalls and the
  broker never needs an inbound route to the host. Heartbeats and capability/offering advertisements (`/bridges/:id/heartbeat`, `/bridges/:id/capabilities`) keep liveness (`lastSeen` / online-offline) without auto-provisioning Layer-2 resources.
- **Co-located fast path (desktop)** — the sidecar's built-in `co-located` Bridge is in-process; "transport"
  is a direct confined call. Same protocol, zero network — the relay/fast-path duality from
  the broker doc's D1.

### 2.2 The invoke path (reference monitor)

The route (`POST /bridges/:id/invoke`,
`server/routes/index.ts`) keeps the broker as the **policy decision point**
and the Bridge daemon as the **policy enforcement point** (D3), layering the checks:

1. Resolve Bridge + liveness (tenant-scoped, F2).
2. **Context mediation (D5)** — the effect must name a context attached to the session
   and fall within its scope.
3. **Commission reach (D12)** + **role (D14)** — for agent-driven effects on a shared
   Project.
4. **Reservation (D11)** — a non-monotonic effect acquires an escrow on the resource;
   monotonic ones (`fs.read`/`fs.list`) bypass (CALM).
5. Route to the Bridge (in-process or paired outbound daemon); the Bridge enforces its **host grant (D3)** and executes.
6. **Journal (D2)** the effect; project it; emit `bridge.effect`.

Idempotent by `commandId` (F3 PD15): a retried invoke replays the recorded effect.

### 2.3 Journal as a durable event log

Each Bridge's authoritative effect log (`server/bridgeJournal.ts`) becomes a **durable,
append-only event log in shared storage** for multi-replica HA (so any API instance can read/project it and
survive failover). The server projection is a rebuildable cache. The **outbox/sync**
path (`POST /bridges/:id/sync`) lets a Bridge replay effects it ran
out-of-band (the co-located fast path, or while the broker was unreachable), merged
idempotently — the at-least-once delivery guarantee.

### 2.4 Guardian / reservations at scale

The per-resource reservation ledger (`server/guardian.ts`, D5) moves to **shared
storage** (the same DB / a coordination service), not per-instance memory, so escrow
is correct across a horizontally-scaled API tier and survives instance failover. TTLs
+ a sweeper reclaim abandoned holds. This is the production form of the
shared-resource-coordination escrow — a second session's irreversible write on a held
resource is refused (`409`) regardless of which instance it lands on.

### 2.5 Content audit

Per the broker doc's D3 (server-side content audit), effect inputs/outputs crossing the
broker can be audited/scanned server-side (DLP, policy) before projection — the broker
is the natural chokepoint. Recorded in the audit trail (F5).

## 3. Failure modes & edge cases

- **Runner offline mid-invoke** — bounded timeout → `capability_unavailable`; the
  client retries with the same `commandId` (idempotent) when the runner returns.
- **Network partition / broker failover** — journal + reservations in shared storage,
  so a different instance continues; the runner re-dials and resumes; in-flight effects
  reconcile via the outbox.
- **Stale reservation** — TTL + sweeper; a crashed holder's escrow lapses so the
  resource frees.
- **Duplicate effects** — `commandId` dedup at append.
- **A compromised/buggy runner** — the host grant (D3) bounds blast radius to its
  advertised scopes; the broker's mediation bounds it to attached contexts; content
  audit can quarantine.

## 4. Security & multi-tenancy

The registry, journal, and guardian are **tenant-scoped** (F2 PD9) — one tenant can't
address, observe, or reserve another's hosts. Enrollment tokens are least-privilege +
revocable. The broker is the reference monitor; the runner is the enforcement point;
neither the requester nor the model ever holds a host credential (the structural wall
the prototype already encodes for agent-to-agent proxy, D15).

## 5. Observability & ops

- Runner liveness/online count per tenant; invoke latency + error rate by capability;
  journal append/projection lag; reservation contention + TTL-sweep rate; outbox replay
  volume; fast-path-vs-relay ratio (desktop vs web).
- Runner version/compat tracking; staged rollout of runner builds.

## 6. Open questions & decisions

See [`DECISIONS.md`](DECISIONS.md): **PD18** (runner dials out over an authenticated
persistent stream; broker routes), **PD19** (relay default + co-located fast path per
deployment), **PD20** (journal = durable append-only event log in shared storage,
idempotent by `commandId`, projection rebuildable), **PD21** (reservations/guardian in
shared storage for HA/failover, TTL-swept), **PD22** (broker = reference monitor / PDP,
runner = PEP; layered mediation→commission→role→reservation→host-grant).
