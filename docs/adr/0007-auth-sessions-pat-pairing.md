# ADR-0007: Authentication, sessions, PATs and device pairing

- **Status:** Accepted
- **Date:** 2026-12-18
- **Deciders:** Conductor maintainers, bootstrap agent
- **Related phases:** P2, P5, P6

## Context

Conductor has three distinct clients: Cloud Web in a browser, Conductor Local (a Node daemon on a
developer's machine) and the Local Web UI served from `127.0.0.1`. Each needs authentication with
least privilege. Browser sessions are vulnerable to XSS and CSRF; local daemons are reachable by
any process on the machine and must not be exposed to the network; local clients need revocable
credentials to call the Cloud API. Users can sign in with email/password or GitHub OAuth.

## Decision

**Cloud browser sessions (Cloud Web):**

- Email + password registration/login with password policy. Passwords are hashed with PBKDF2 via
  Web Crypto with per-user salts and calibrated parameters; comparison is constant-time.
- GitHub OAuth uses the authorization-code flow with `state` validation, redirect allowlist and
  tokens kept server-side; only provider identity and verified email are persisted.
- Sessions use a random 256-bit identifier stored hashed in the database and sent as an
  `HttpOnly`, `Secure`, `SameSite=Lax` cookie with path `/` (Strict where OAuth redirects permit).
  Sessions have idle and absolute expiry, rotate on login and privilege change, and can be revoked
  server-side.
- Cookie-authenticated mutations require a CSRF synchronizer/double-submit token. Access tokens
  are never stored in `localStorage` or URLs.
- Auth endpoints are rate limited per IP/email with `429` + `Retry-After`; auth events are
  audit-logged without secrets.

**Cloud API tokens and device pairing (Conductor Local, CLI):**

- Device-code style pairing: local calls `POST /api/v1/auth/device/start` and shows a user code
  and verification URL; the authenticated user approves or denies in Cloud Web
  (`POST /api/v1/auth/device/approve`); local polls `POST /api/v1/auth/device/token` at the
  server-provided interval until approved, denied or expired, then receives a short-lived access
  token plus a rotating refresh/PAT-style token with scopes and expiry.
- Tokens are opaque random strings stored only as hashes (prefix and last four characters may be
  displayed for management), shown once at creation, revocable individually, and tracked with
  scopes, expiry, last-used time and audit entries. Bearer tokens authenticate API requests and
  are rate limited per token/user.
- Pairing codes are single-use, expire, are rate limited and resistant to guessing (sufficient
  entropy, attempt limits).

**Conductor Local daemon security (loopback):**

- The daemon binds only to `127.0.0.1` (never `0.0.0.0`), validates the `Host` header is a loopback
  hostname, enforces strict CORS (only its own origin) and sends security headers/CSP.
- Each run generates a 256-bit random token (`crypto.randomBytes`). The launcher opens
  `http://127.0.0.1:<port>/?token=<one-time>`; Local Web exchanges it at
  `POST /api/v1/local/auth/exchange` for an `HttpOnly`, `SameSite=Strict` session cookie bound to
  the daemon lifetime, then removes the token from the URL with `history.replaceState`. Tokens
  are never logged.
- Terminal/CLI clients read the token from a restricted file (`0600`/user ACL) or stdin. Local
  mutations require the session plus a CSRF header. A shutdown endpoint requires confirmation.
- Cloud refresh tokens and device credentials are stored via the OS credential store when
  available, with a restricted-permission encrypted-file fallback in the data directory.

## Consequences

### Positive

- Browser sessions are protected by HttpOnly cookies, SameSite, rotation, revocation and CSRF
  tokens without exposing tokens to JavaScript.
- Local pairing has good UX (code approval in browser) and scoped, revocable credentials without
  copy-pasting long secrets.
- The local daemon cannot be reached from other machines and cannot be driven by random web pages
  (origin + CSRF + token exchange).

### Negative / costs

- Session/CSRF/pairing logic is non-trivial and must be tested carefully across runtimes.
- PBKDF2 parameters increase login latency slightly; they are calibrated and documented.
- OAuth callbacks need careful SameSite handling and allowlisted redirects.
- Users who lose their device must re-pair; this is intentional.

## Alternatives considered

- **Stateless JWT sessions in localStorage** — hard to revoke, exposed to XSS; rejected for browser
  sessions. Opaque server-side sessions are used instead.
- **Third-party auth provider (Auth0, Clerk)** — vendor dependency and cost that conflicts with
  self-hosting on plain Node.
- **Copy-paste PAT for Local pairing** — workable as a fallback but more error-prone and easier
  to leak in shell history; device-code pairing is the primary flow.
- **No CSRF token relying only on SameSite** — insufficient defense in depth for
  cookie-authenticated mutations.
- **Binding the daemon to the LAN** — unacceptable risk; loopback-only is mandatory.

## Compliance and verification

- API tests: cookie flags, session expiry/rotation/revocation, CSRF rejection, OAuth state
  mismatch, pairing happy/denied/expired/replay paths, PAT revocation, RBAC matrix.
- Security tests: no raw password/token/key in logs or responses; constant-time comparisons.
- Local daemon tests: token exchange, host-header rejection, CORS/origin rejection, restricted
  token file permissions; tokens never logged.
- Secret scan and header verification scripts in P9.

## Links

- [`docs/api.md`](../api.md)
- [`docs/architecture.md`](../architecture.md)
- [ADR-0003](0003-dual-runtime-cloud-api.md)
- [ADR-0008](0008-ai-routing-runtime-discovery.md)
