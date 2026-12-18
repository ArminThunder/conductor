# ADR-0002: Clean Architecture, ports and the Result model

- **Status:** Accepted
- **Date:** 2026-12-18
- **Deciders:** Conductor maintainers, bootstrap agent
- **Related phases:** P0, P1

## Context

Conductor's rules — phase lifecycle, dependency readiness, XP and Sparks accounting, anti-abuse —
must stay correct regardless of whether they run on Cloudflare Workers or Node.js, D1 or
PostgreSQL, WSL2 or containers, or which LLM or git provider is in use. The rules also need fast,
deterministic tests without live services. Mixing framework code, database access or React into
business logic would make every one of those swaps risky and would let parallel agents create
hidden coupling.

## Decision

We will follow Clean Architecture with dependencies pointing inward only:

```text
domain <- application <- contracts / engines (ai-engine, gamification) <- adapters / ui-kit <- apps
```

- **`packages/domain`** contains entities, value objects, domain events, the phase state machine,
  the dependency graph and claim policy as pure TypeScript. It imports nothing outside itself: no
  frameworks, Node built-ins, npm runtime packages, database, React or app code.
- **`packages/application`** contains use cases, ports, DTOs, the `Result<T, E>` type and the
  `ApplicationError` taxonomy. It imports only domain and application code. It never imports
  frameworks, Node built-ins, Drizzle, Hono, React, Zod or provider SDKs.
- **`packages/contracts`** owns Zod transport schemas and the generated OpenAPI document; it may
  depend on domain and application but not the reverse.
- **Engines** (`@conductor/ai-engine`, `@conductor/gamification`) hold pure rule strategies and
  infrastructure adapters that need third-party packages (the Gemini SDK lives only in
  `packages/ai-engine/src/gemini/**`; gamification rules stay framework-free and expose adapters
  only where persistence is required).
- **Ports are owned by the application layer** and describe only what a use case needs
  (interface segregation): repositories, `UnitOfWorkPort`, `ClaimLeasePort`, `EventBusPort`,
  `LlmPort`, `SandboxPort`, `AgentAdapterPort`, `GitProviderPort`, `NotifierPort`,
  `ClockPort`, `IdPort`, `RateLimiterPort`, `KeyEncryptionPort`, `KeyQuotaStorePort`,
  `ModelCatalogPort`, `PasswordHasherPort`, `OAuthProviderPort`, and the auth/audit repositories.
- **Adapters live outside the core** and implement those ports (D1/Postgres repositories, Durable
  Object or DB lease and quota stores, SSE hub, Gemini catalog and LLM adapter, WSL2/container
  sandboxes, opencode/CLI agent adapters, git worker, OS credential stores, loggers).
- **Composition roots are hand-written** in each app (`apps/cloud-api/src/entries/worker.ts` and
  `node.ts`, `apps/local-agent/src/launcher/main.ts`). They parse typed configuration once with
  Zod and construct use cases with explicit constructor injection.
- **No DI container, no service locator, no ambient imports of concrete adapters.** Use cases are
  classes with `execute(command): Promise<Result<Output, ApplicationError>>` and receive ports
  through the constructor.
- **`Result<T, E>` is the control-flow type for expected failures.** Domain/application code
  returns `ok(value)` or `err(error)`; `throw` is reserved for programmer errors and unexpected
  boundary failures. Errors carry stable, safe public codes.
- **Domain events are collected by use cases and published through `EventBusPort` only after a
  successful unit-of-work commit.** Subscribers (XP, achievements, notifications, SSE) live in
  adapters/composition, never in domain.

## Consequences

### Positive

- Domain and application tests run in milliseconds with in-memory fakes and no network.
- Adapters are replaceable per runtime without touching rules; contract suites prove parity.
- Explicit dependencies and `Result` make error paths visible and testable in the type system.
- Parallel agents get unambiguous file placement and import rules.

### Negative / costs

- More files and interfaces than a layered MVC app; small use cases need ports declared first.
- Mapping between domain errors, `ApplicationError` and HTTP/UI envelopes requires boilerplate in
  adapters and contracts.
- `Result` handling can feel verbose compared with exceptions in boundary code.

## Alternatives considered

- **Framework-centric architecture (Hono handlers calling Drizzle directly)** — fast to start,
  impossible to keep rules portable or testable across Workers and Node.
- **DI container (tsyringe, Inversify, NestJS)** — hides dependencies and decorators couple code
  to a framework; unnecessary for hand-written composition roots.
- **Throwing exceptions for domain failures** — loses typed error contracts and tempts control
  flow via exceptions.
- **Effect-TS or fp-ts** — powerful but a large paradigm and dependency surface for a multi-agent
  codebase; a small explicit `Result` union is easier to review.
- **Putting gamification inside domain** — XP constants, gift catalog and seasons are product
  policy that change more often than core phase rules; a separate engine package keeps domain
  small while still pure.

## Compliance and verification

- ESLint `boundaries/dependencies` policies and `no-restricted-imports` in `eslint.config.js`.
- dependency-cruiser rules `domain-is-pure`, `application-depends-inward`,
  `packages-never-import-apps`, `no-node-builtins-in-inner-layers`,
  `no-external-npm-in-inner-layers`, `no-circular`.
- CI runs `pnpm lint` and `pnpm deps:check`; any violation fails the build.
- Port contract suites in `@conductor/testing` verify every adapter against the same behavior.

## Links

- [`docs/architecture.md`](../architecture.md)
- [`eslint.config.js`](../../eslint.config.js)
- [`.dependency-cruiser.cjs`](../../.dependency-cruiser.cjs)
- [ADR-0012](0012-quality-gates-and-testing.md)
