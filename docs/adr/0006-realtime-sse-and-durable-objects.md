# ADR-0006: Realtime SSE and Durable Objects

- **Status:** Accepted
- **Date:** 2026-12-18
- **Deciders:** Conductor maintainers, bootstrap agent
- **Related phases:** P2, P5, P6, P7

## Context

The Cloud web app, Conductor Local and the Local Mission Control UI need live updates: claims,
lease heartbeats, phase progress, review decisions, XP awards, level-ups, achievements, gifts and
notifications. Updates must survive reconnects without duplicating side effects, respect private
project visibility and work on both Cloudflare Workers and plain Node.js. Agent progress arrives
at high frequency and must not flood clients or storage.

## Decision

We will deliver Cloud realtime updates over **Server-Sent Events (SSE)** at
`GET /api/v1/events`, backed by **Durable Objects** on Workers and an in-process adapter on Node.

- **Transport:** SSE with `fetch`/`EventSource` clients. Events use the envelope `id`, `type`,
  `data`, `schemaVersion`, `createdAt`. The stream is authenticated (session cookie or bearer
  token), sends heartbeat comments every 15 seconds, and filters events per user so private
  project activity never leaks.
- **Replay and dedupe:** durable domain events are persisted to an event log with monotonic ids.
  Clients reconnect with `Last-Event-ID`; the server replays missed events within the retention
  window, then streams live. Clients dedupe by event id and trigger a full snapshot resync when a
  gap is detected. Local agents do the same.
- **Fan-out adapter:** on Workers, `RealtimeHubDurableObject` coordinates connections and fan-out;
  the event bus adapter delivers committed events to it. On Node (single-process self-host
  topology), an in-process pub/sub adapter fans out. Adapters implement `EventBusPort`-driven
  delivery so use cases do not know which runtime is active.
- **High-frequency progress is coalesced:** agent/terminal progress batches use sequence numbers
  and throttling rather than a persisted event per chunk. State transitions, approvals, XP/gift
  events and notifications are durable and never dropped. Progress that is safe to lose may be
  coalesced; transitions are not.
- **Other Durable Objects:** `ClaimLeaseDurableObject` serializes lease operations per phase
  (ADR-0005) and the quota store uses a Durable Object per key/model window on Workers
  (ADR-0008). On Node these are database transactions.
- **Client behavior (Cloud Web and Local Web):** a typed event-stream client maps each event type
  to precise TanStack Query invalidations and Zustand notification-store updates — never blanket
  refetch storms. Reconnect uses exponential backoff with heartbeat-timeout detection, pauses when
  the tab is hidden and resumes with replay. Gift/XP celebrations are announced through
  `aria-live="polite"` regions and respect Serious Mode and reduced motion.
- **Conductor Local to Local Web** uses a daemon-local realtime channel (SSE or WebSocket) with
  its own sequence/resync protocol. WebSocket is used only where bidirectional transport is
  needed, such as the terminal PTY bridge.

## Consequences

### Positive

- SSE is simple, works through proxies, reconnects natively and needs no extra client library.
- `Last-Event-ID` replay plus client dedupe gives at-least-once delivery with effectively-once UI
  effects and consistent state after drops.
- Durable Objects give linearizable per-phase lease operations without an external lock service.
- The client updates only affected caches, which keeps UI responsive.

### Negative / costs

- SSE connections are long-lived: Workers require Durable Objects for fan-out and have per-plan
  connection/duration considerations; Node must clean up listeners and handle keep-alives.
- A replay window means very old `Last-Event-ID` values fall back to a full snapshot resync.
- Durable Objects add Cloudflare-specific code and tests (Miniflare) that Node adapters must
  match behaviorally through port contract tests.
- Multi-process Node scaling is not automatic; the supported topology is one API process with
  Postgres until a shared bus adapter is added.

## Alternatives considered

- **WebSocket for Cloud events** — bidirectional capability is not needed for Cloud events and
  adds state, heartbeats and proxy complexity; Local PTY already uses WebSocket where needed.
- **Polling** — simple but wasteful, higher latency and more load on D1/Postgres.
- **Third-party push/pubsub service** — adds vendor coupling and secrets beyond what Cloudflare
  or Postgres already provide.
- **No replay (live only)** — reconnects would silently miss claims/approvals and corrupt UI
  state.

## Compliance and verification

- API integration tests on Miniflare and Node cover authentication, private-project filtering,
  heartbeat frames, `Last-Event-ID` replay, disconnect cleanup and concurrent claim events.
- Client unit tests cover event-to-invalidation mapping, dedupe, reconnect/backoff, gap resync
  and notification mark-read.
- Playwright e2e verifies live UI updates without reload and reconnect replay.
- Fake event bus/stream adapters in `@conductor/testing` for deterministic tests.

## Links

- [`docs/api.md`](../api.md)
- [`docs/phases/P2-cloud-api.md`](../phases/P2-cloud-api.md)
- [`docs/phases/P6-local-agent.md`](../phases/P6-local-agent.md)
- [ADR-0003](0003-dual-runtime-cloud-api.md)
