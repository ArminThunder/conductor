---
id: P8
title: Packaging and deployment
slug: packaging
depends_on: [P6, P7]
---

# P8 — Packaging and deployment

## Goal

Make Conductor installable and deployable without source checkouts: package Conductor Local as signed-ready single executables and installers for Windows, Linux and macOS (Node SEA builds, per-OS installers, checksum manifests, auto-update channel, self-hosted or GitHub Releases distribution), and provide reproducible deployment paths for Conductor Cloud on both Cloudflare (Workers, D1, Durable Objects, Queues, static assets) and plain Node.js with PostgreSQL (container images, compose, migrations, health checks, reverse-proxy guidance).

## Dependencies

- Blocked by P6 (local agent runtime, daemon, sandbox manager) and P7 (built local-web assets bundled with the daemon).

## Subphases

### P8.1 Node SEA single executables, installers, checksums and auto-update

**Goal.** Produce self-contained Conductor Local binaries for Windows, Linux and macOS using Node 22 Single Executable Applications, wrap them in native installers with signing hooks, publish SHA-256 checksums and support a safe auto-update channel.

**Files/packages touched**

- `scripts/package/` (`build-sea.mjs`, `sea-config.json` templates, `bundle-daemon.mjs`, `assemble-assets.mjs`, `checksums.mjs`, `sign-hooks.mjs`, `version.mjs`)
- `scripts/package/installers/` (`windows/` WiX or NSIS config, `linux/` `.deb`/`.rpm` or AppImage/tarball scripts, `macos/` pkg/dmg scripts)
- `apps/local-agent/src/update/` (`update-checker.ts`, `update-manifest.ts`, `update-downloader.ts`, `update-installer.ts`, `signature-verify.ts`)
- `apps/local-agent/src/daemon/routes/update.ts`
- `apps/local-agent/test/update/`, `scripts/package/test/`
- `.github/workflows/package.yml` (manual/release-triggered matrix packaging; see P8.2 for release integration)

**Interfaces to create**

- Build pipeline `build-sea.mjs`:
  - Bundles `local-agent` (including native dependencies strategy: `better-sqlite3`/`node-pty` prebuilt binaries per platform/arch as sidecar or embedded assets; document and implement chosen layout) with esbuild or Node SEA blob where supported; bundles built `local-web` static assets into a `tar`/zip payload extracted to data dir at first run (or embedded asset manifest).
  - Generates SEA blob per target (`node --experimental-sea-config`) on the matching runner/OS (cross-compiling not assumed for native modules); injects via `postject` or Node's official SEA tooling; keeps `NODE_OPTIONS`/`--no-warnings` flags minimal; verifies binary runs `--version` and `--self-check` on each target.
  - Embeds version/build metadata (`version.json` with version, commit, build time, target triple, assets hash).
  - Self-check command (`conductor --self-check`) verifies node version, bundled assets extraction, sandbox adapter capability probe, SQLite open/migrate and exit code 0 without opening browser.
- Installers per OS (best-effort with reproducible scripts; hookable signing):
  - Windows: MSI (WiX) or NSIS installer per-user default (`%LOCALAPPDATA%\Conductor`), Start Menu shortcut, optional PATH entry for `conductor`, uninstaller removing binaries (keeps user data unless requested), authenticode signing hook (`signtool` via env-provided cert in CI when available; unsigned builds clearly marked).
  - Linux: `.tar.gz` (portable) plus `.deb` and `.rpm` package scripts with desktop entry and `conductor` on PATH; checksum and optional GPG signing hook.
  - macOS: `.pkg`/`.dmg` (or universal `.tar.gz` if notarization unavailable) with `conductor` CLI shim; codesign/notarization hooks (`codesign`/`xcrun notarytool` when env secrets present, skipped cleanly otherwise); document Gatekeeper first-run guidance for unsigned dev builds.
  - Each installer registers/unregisters cleanly and supports silent install flags for CI smoke tests where feasible.
- Checksums: `SHA256SUMS` manifest generated for every artifact + `latest.json` update manifest `{ version, notes, pubDate, assets: [{ platform, arch, url, sha256, size, signature? }] }`; manifest uploaded with releases.
- Auto-update: `UpdateChecker` polls `latest.json` (configurable channel URL, can be disabled by config/policy), compares semantic versions, verifies SHA-256 and optional detached signature (Ed25519/minisign public key embedded at build time; reject mismatch), downloads to temp with size limits/progress, prompts user in local UI/CLI, applies update on restart via atomic replace/installer invocation preserving `~/.conductor` data; never runs arbitrary remote code; failure rolls back/keeps previous binary; opt-out setting; update events audited locally.
- Update endpoint in daemon (`GET /api/v1/local/update/status`, `POST /api/v1/local/update/check`, `POST /api/v1/local/update/apply`) authenticated and CSRF-protected.

**Tasks**

1. Implement bundling of daemon + local-web assets + native modules per target and SEA generation script; add `--version`/`--self-check` commands.
2. Implement asset/manifest generation (`version.json`, `SHA256SUMS`, `latest.json`) and deterministic naming (`conductor-<version>-<os>-<arch>.(zip|tar.gz|msi|pkg)`).
3. Write installer scripts/configs for Windows, Linux (.deb/.rpm/.tar.gz) and macOS; include signing/notarization hooks that no-op with clear logs when credentials are absent.
4. Implement update manifest schema (Zod), checker with semver comparison and channel config, payload downloader with checksum+signature verification, staged apply with rollback safety, and UI/CLI prompt states.
5. Add unit tests for version comparison, manifest validation, checksum/signature verification, download failure/rollback; self-check smoke on each packaged binary in CI matrix.
6. Document installation, data locations, update policy, signing setup and release-key management in `apps/local-agent/README.md` and `docs/packaging.md`.

**Tests required**

- Unit: manifest schema; version compare (pre-release, downgrade refusal); checksum mismatch rejection; signature verify success/tamper; atomic apply/rollback logic with fake filesystem; update disabled/no-network paths.
- Packaging smoke (CI matrix on ubuntu/windows/macos runners): build SEA binary → run `--version` and `--self-check` → assert exit 0 and expected version; extract/install portable artifact and boot daemon on ephemeral port → health check; `SHA256SUMS` verifies all artifacts.
- Security: downloaded update with bad hash/signature rejected and not executed; temp download directory permissions; no secrets baked into binary/manifest.

**Definition of done**

- [ ] Windows, Linux and macOS artifacts build reproducibly via scripts and pass `--self-check` in CI.
- [ ] Installers (with signing hooks) and checksums are generated for every artifact.
- [ ] Auto-update validates manifest, SHA-256 and optional signature, applies safely with rollback, and can be disabled.
- [ ] Packaging documentation exists and artifacts contain no secrets or source maps with secrets.

### P8.2 Release workflow and download distribution

**Goal.** Turn version bumps into published GitHub Releases with all artifacts, checksums and update manifests, and keep the download page in sync automatically.

**Files/packages touched**

- `.github/workflows/release.yml`
- `.github/workflows/package.yml` (matrix build reusable workflow)
- `.changeset/config.json` and changeset docs (versioning across workspace packages/apps)
- `scripts/release/` (`bump-version.mjs`, `collect-artifacts.mjs`, `update-download-manifest.mjs`, `verify-release.mjs`)
- `apps/cloud-web/src/routes/marketing/download.tsx` (wire real manifest from P5.2)
- `apps/cloud-web/public/releases/latest.json` (or fetch from releases URL; document choice)
- `docs/releases.md`

**Interfaces to create**

- Versioning: Changesets for workspace version bumps and changelog generation; release tag format `v<major>.<minor>.<patch>` (e.g., `v0.1.0`); `package.json` versions synced for packaged apps (`local-agent`, `local-web`) via script; build metadata includes git SHA.
- Release workflow (`on: push: tags: ['v*']` plus `workflow_dispatch` for dry-run):
  - Verify tag matches package version, run full quality gates first.
  - Matrix packaging job per OS/arch; upload artifacts to workflow run.
  - Collect job downloads all artifacts, regenerates `SHA256SUMS`, `latest.json` (with optional signatures), creates a **draft** then published GitHub Release using `GITHUB_TOKEN`/release app token with least privilege, attaches artifacts, release notes from changesets/changelog plus install instructions.
  - Update download page data: either commit regenerated `latest.json` to `main` via PR (protected branch friendly) or upload as release asset consumed directly by `/download`; chosen approach documented in ADR/docs. Cloud web `/download` shows version, OS/arch matrix with checksum links, release notes link, unsigned/notarization status honestly.
  - Post-release verification job: download published assets, verify checksums, check `latest.json` schema, hit download page or manifest URL.
- Dry-run mode (`workflow_dispatch` with `dry_run=true`) builds and validates without publishing.
- Release checklist documentation covering signing secrets, rollback/yank procedure (mark release pre-release or remove asset + republish manifest with previous version; clients refuse downgrade by default but manual revert supported), changelog conventions, and required repository secrets/variables.

**Tasks**

1. Initialize Changesets config and add scripts to version/bump workspace and sync app versions.
2. Refactor packaging into a reusable workflow called by release workflow; matrix Windows/Linux/macOS builds with cached pnpm.
3. Implement artifact collection, checksum/manifest generation, GitHub Release creation/update and dry-run mode.
4. Wire Cloud download page to the published manifest with loading/error/empty states and honest platform support labels.
5. Implement post-release verifier and document release/rollback process.
6. Test the workflow logic locally where possible (artifact collector/manifest scripts with fixture artifacts; manifest schema validation; download page tests with fixture manifest) and validate workflow YAML syntax (actionlint if available in dev env or schema check).

**Tests required**

- Script unit tests: artifact collection naming/pairs each binary + checksum; manifest builder excludes missing/skipped platforms and rejects duplicate platform keys; version sync check fails on mismatch.
- Workflow dry-run (CI): `package.yml` builds on all runners; release workflow dry-run produces artifact bundle and draft manifest without publishing.
- Download page component tests with fixture manifests (stable, empty, error) and honest unsigned warnings; link reachability verifier checks release asset URLs and checksums (post-release job).
- Release rehearsal test (manual/local with fake GitHub token or local git tag) verifies tag/version guard and changelog collection.

**Definition of done**

- [ ] Release workflow builds, verifies and publishes tagged releases with artifacts, checksums and update manifests (and supports dry-run).
- [ ] Download page reflects real releases from the manifest with honest signing status.
- [ ] Release, rollback and secret-setup documentation exists; release scripts are tested.

### P8.3 Cloud deployment guides, scripts and Docker/Postgres stack

**Goal.** Provide one-command, well-documented deployment paths for Conductor Cloud on Cloudflare and on any Docker/Node host with PostgreSQL, including migrations, health checks, observability hooks and production configuration.

**Files/packages touched**

- `deploy/cloudflare/` (`README.md`, `wrangler.example.jsonc`, `deploy.sh`, `migrate.sh`, `provision-resources.md`)
- `deploy/docker/` (`Dockerfile` (apps/cloud-api), `docker-compose.yml`, `docker-compose.prod.yml` example, `.env.example`, `entrypoint.sh`, `nginx.conf` example or Caddyfile, `backup-restore.md`)
- `apps/cloud-api/Dockerfile` (if not already in P2.5, or move/refine here)
- `apps/cloud-api/src/entries/node.ts` (final production flags: trust proxy/HSTS behind reverse proxy, graceful shutdown, `/readyz` DB check)
- `scripts/deploy/` (`smoke-cloudflare.mjs`, `smoke-docker.mjs`, `check-env.mjs`)
- `docs/deployment.md` (unified guide) and `.github/workflows/deploy-smoke.yml` (optional/manual + PR job building images and running smoke with Postgres service)

**Interfaces to create**

- Cloudflare guide + scripts:
  - Resource provisioning: D1 database, migrations apply (`wrangler d1 migrations apply`), Durable Object migrations/classes, Queues, static assets for `cloud-web` (Workers static assets or Pages) with SPA routing fallback and cache headers; R2 optional for assets if used.
  - Wrangler config template with bindings (`DB`, `CLAIM_LEASE`, `REALTIME_HUB`, quota store DO, `QUEUE`), vars, secret list (`wrangler secret put` guidance) and staging/production environments; no secrets committed.
  - `deploy.sh` builds web assets, typechecks/tests optional flag, runs `wrangler deploy` with environment argument; `migrate.sh` applies migrations to remote; rollback guidance (`wrangler rollback` / previous deployment).
  - Verification script hits `/healthz`, `/readyz`, `/api/v1/openapi.json` and asserts auth rejection on a protected route.
- Docker/Node + Postgres stack:
  - Multi-stage Dockerfile for `cloud-api` (pnpm deploy/prune production deps, Node 22 slim, non-root, `HEALTHCHECK`), optional static serving of built `cloud-web` via Caddy/Nginx container or same Node app (document).
  - `docker-compose.yml` for local/prod-like stack: `api`, `postgres` (pinned major, healthcheck, volume), optional `caddy` or `nginx` TLS terminator example, migration entrypoint running before API start (idempotent) or one-shot job; `.env.example` with all config keys and comments; no real secrets.
  - API production configuration: typed env (`DATABASE_URL`, `SESSION_SECRET`, `KEY_ENCRYPTION_SECRET`, OAuth secrets, `PUBLIC_BASE_URL`, `TRUST_PROXY`, `COOKIE_SECURE`, allowed origins), secure cookie/HSTS behavior behind TLS proxy, connection pooling limits, graceful shutdown, `/readyz` verifying DB + migrations current.
  - Backups/restore runbook for Postgres (`pg_dump`/`pg_restore` + key-encryption secret backup warning: losing encryption secret loses stored Gemini keys), migration rollback policy (forward-only migrations, expand/contract), zero-downtime deploy guidance.
- Smoke tests: `scripts/deploy/smoke-docker.mjs` boots compose (or CI service), waits ready, runs auth/register → project create or health flow with fake AI config, checks SSE endpoint responds, tears down. Cloudflare smoke runs after manual/staging deploy with provided URL or uses `wrangler dev --remote` guidance (not mandatory in PR CI without credentials; local Miniflare integration already covered in P2).
- Verification script checks `.env.example` covers every key required by Zod config schemas (drift test in unit tests too).

**Tasks**

1. Write the Cloudflare deployment guide/scripts and wrangler template; verify commands against Wrangler docs for current version; include local `wrangler dev` quickstart and secret setup.
2. Finalize the cloud-api Dockerfile, compose stack, migration entrypoint and reverse-proxy example; verify container runs non-root with healthcheck.
3. Implement production config behaviors (trust proxy, secure cookies, HSTS, graceful shutdown) with tests in Node entry.
4. Add config drift test: parse env schemas and compare documented keys in `.env.example` and deployment docs.
5. Implement smoke scripts for Docker stack and Cloudflare staging; add CI job that builds the image and runs the compose smoke with a Postgres service (when Docker is available on runner).
6. Write `docs/deployment.md` incl. Cloudflare vs Docker decision matrix, secrets/rotation, backup/restore, key-encryption caution, monitoring hooks (log drain, metrics endpoint if implemented in P9), scaling notes (Durable Objects, Queues, Postgres connections).

**Tests required**

- Config drift: `.env.example` and guide document every required config key; unknown/missing keys fail fast with safe error messages (no secret values in errors).
- Node entry tests: trust-proxy secure cookie/HSTS behavior, graceful shutdown drains requests, readiness fails when DB unreachable or migrations behind.
- Container smoke (CI where Docker available): build image, start compose stack, run migrations, `/healthz` + `/readyz` respond, smoke flow passes, container user is non-root.
- Script syntax checks (`bash -n`) and dry-run help output for deploy scripts; Cloudflare config validation with `wrangler deploy --dry-run` in CI.

**Definition of done**

- [ ] Cloudflare deployment guide/scripts and wrangler template cover D1, Durable Objects, Queues, static assets, secrets and migrations, with a verification script.
- [ ] Docker/Node + Postgres stack builds and boots reproducibly with migrations, health checks, non-root container and reverse-proxy example.
- [ ] Config drift and deployment smoke tests run in CI as feasible; production hardening flags are tested.
- [ ] `docs/deployment.md` documents both runtimes, secrets, backups, rollback and key-encryption caveats.

## Phase definition of done

- [ ] P8.1–P8.3 complete and ticked on the P8 issue.
- [ ] Tagged release workflow produces signed-ready installers/binaries for three OSes with checksums and an update manifest, and the download page reflects them.
- [ ] Auto-update verifies integrity and can be disabled; no secrets are embedded in artifacts.
- [ ] Cloud deploys are documented and scripted for Cloudflare Workers and Docker/Node + Postgres, with smoke tests.
- [ ] All quality gates pass; ADRs/docs updated; PR merged, `lock.txt` DONE and issue closed.
