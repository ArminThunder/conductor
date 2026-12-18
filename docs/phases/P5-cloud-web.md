---
id: P5
title: Design system and Cloud web
slug: cloud-web
depends_on: [P2, P4]
---

# P5 — Design system and Cloud web

## Goal

Bring Conductor Cloud to life with the "Guild Observatory" design language: a shared, themeable design system in `@conductor/ui-kit` (tokens, themes, primitives, motion presets, Storybook, accessibility tests), the marketing landing page with an interactive starfield, complete authentication and role onboarding, the manager workspace (project wizard with AI phase generation, dependency-aware plan review, approvals, gifting studio, analytics) and the developer workspace (marketplace, claims, XP/rank HUD, achievements, leaderboards, guilds, gift inbox). Realtime SSE updates, notifications, Serious Mode, an English-first i18n scaffold with RTL readiness and Playwright end-to-end coverage complete the phase. Business logic stays in domain/application; React components only present state and dispatch commands.

## Dependencies

- Blocked by P2 (HTTP API, auth, projects/phases/claims, SSE) and P4 (gamification endpoints and DTO contracts). P5.1 and UI shells may be developed against MSW/fixture servers before P4 is complete, but the phase closes only when wired to the real API.

## Subphases

### P5.1 Design system foundation in `@conductor/ui-kit`

**Goal.** Create one source of truth for the Guild Observatory look and feel: tokens exported as CSS variables, a Tailwind v4 theme and a typed TypeScript object; dark, light and high-contrast themes; accessible Radix-based primitives; reusable motion presets; Storybook documentation with axe and visual regression checks.

**Files/packages touched**

- `packages/ui-kit/src/tokens/` (`tokens.ts`, `themes.css`, `tailwind.css`, `fonts.ts`)
- `packages/ui-kit/src/primitives/` (`button.tsx`, `card.tsx`, `input.tsx`, `textarea.tsx`, `select.tsx`, `checkbox.tsx`, `switch.tsx`, `dialog.tsx`, `popover.tsx`, `tooltip.tsx`, `tabs.tsx`, `toast.tsx`, `avatar.tsx`, `badge.tsx`, `progress.tsx`, `skeleton.tsx`, `table.tsx`, `pagination.tsx`, `empty-state.tsx`, `copy-button.tsx`, `diff-viewer.tsx`, `kbd.tsx`)
- `packages/ui-kit/src/motion/` (`presets.ts`, `motion-provider.tsx`, `use-reduced-motion.ts`)
- `packages/ui-kit/src/patterns/` (`page-header.tsx`, `stat-card.tsx`, `role-badge.tsx`, `phase-status-pill.tsx`, `aurora-backdrop.tsx`, `glass-panel.tsx`)
- `packages/ui-kit/storybook/` (`.storybook/main.ts`, `preview.tsx`, stories per primitive/pattern)
- `packages/ui-kit/test/` (component, axe and visual snapshots)
- `packages/ui-kit/package.json` (peer deps: react 19, react-dom 19; deps: `@radix-ui/react-*`, `framer-motion`, `tailwindcss` v4 integration, `clsx`, `tailwind-merge`; dev: `storybook`, `@storybook/react-vite`, `@storybook/addon-a11y`, `@axe-core/playwright` or `jest-axe`)

**Interfaces to create**

- `tokens`: immutable object + generated CSS custom properties:
  - Dark (default): background `#07070D`, surface `#0F1020`, raised `#171933`, border `rgba(255,255,255,0.08)`, text `#EDEEF7`, muted `#9A9DB8`, primary aurora violet `#7C5CFF`, secondary plasma cyan `#22D3EE`, success mint `#34D399`, warning amber `#FBBF24`, danger coral `#FB7185`, XP gold `#FFC857`.
  - Light and high-contrast theme overrides with verified AA/AAA contrast ratios; `data-theme="dark|light|high-contrast"` on `documentElement`.
  - Typography: Space Grotesk (display), Inter (UI), JetBrains Mono (code/terminal), self-hosted font assets; fluid type scale using `clamp()`.
  - Spacing grid 4px (`space.1 = 4px` …), radii `10/16/24`, shadows/glows, z-index scale, motion durations/easings, focus ring token.
- `ThemeProvider` (`theme` in `dark | light | high-contrast | system`), `useTheme`, persisted user preference; `SeriousModeProvider` consumers arrive in P5.6 but the token hooks (`data-serious`) exist here.
- Primitives with forwardRef, `className` merge, full keyboard support, visible focus rings, ARIA labels, disabled/loading states; no business logic. `DiffViewer` renders unified diff hunks with line numbers and add/remove styling.
- Motion presets: `fadeIn`, `slideUp`, `springTap`, `xpBarFill`, `levelUpBurst`, `confettiBurst`, `pageTransition`, each gated by `prefers-reduced-motion` and Serious Mode (`0ms`/crossfade only).
- `useReducedMotion` combines OS media query and app-level Serious Mode flag.

**Tasks**

1. Encode the tokens once in TypeScript, generate CSS variables at build time (or via a tiny build script committed output check) and map them in the Tailwind v4 `@theme` block; export both `ThemeProvider` and raw tokens.
2. Self-host the three font families (woff2) and define `font-display`, `font-sans`, `font-mono` utilities; document fallbacks.
3. Implement primitives on Radix UI with consistent focus, hover and disabled states; ensure glass panels use blur with solid fallbacks for reduced transparency.
4. Add Storybook stories covering every primitive/pattern state (default, hover, focus, disabled, error, loading) and an a11y addon plus automated axe checks per story.
5. Add visual regression snapshots for primitives in dark, light and high-contrast themes (Playwright screenshots or Storybook test runner; deterministic fonts).
6. Add component tests (React Testing Library via Vitest + jsdom project or Playwright component tests) for interaction semantics: focus trap in dialogs, keyboard navigation in tabs/select, copy button feedback.
7. Document token usage and contribution rules in `docs/design-system.md` and `packages/ui-kit/README.md`.

**Tests required**

- Unit/component: every primitive renders, forwards refs, handles keyboard interactions for open/close/selection, disabled states and error accessibility (`aria-invalid`, `aria-describedby`).
- Accessibility: axe scans pass for every story/primitive in all three themes; contrast assertions for token pairs; focus-visible snapshots.
- Visual: snapshot tests for token-driven variants; diff fails CI on unintended style changes.
- Architecture: `ui-kit` imports only contracts and its own code; no API/domain/application imports.

**Definition of done**

- [ ] Tokens exist as TS, CSS variables and Tailwind theme; dark/light/high-contrast themes switch via `ThemeProvider`.
- [ ] All listed primitives and patterns exist with stories and tests.
- [ ] Motion presets respect reduced motion and Serious Mode flags.
- [ ] Storybook builds, axe tests and visual snapshots pass.

### P5.2 Marketing landing page and download stub

**Goal.** Deliver a cinematic, accessible first impression that explains the two-product model (Cloud + Local) and links to auth and downloads, without heavy blocking scripts.

**Files/packages touched**

- `apps/cloud-web/src/routes/marketing/` (`landing.tsx`, `how-it-works.tsx`, `download.tsx`)
- `apps/cloud-web/src/components/marketing/` (`starfield-hero.tsx`, `feature-grid.tsx`, `workflow-showcase.tsx`, `local-preview.tsx`, `faq.tsx`, `footer.tsx`)
- `apps/cloud-web/src/app/` (`router.tsx`, `providers.tsx`, `main.tsx`, `index.html`, `vite.config.ts`, `tailwind.css`)
- `apps/cloud-web/test/marketing/`

**Interfaces to create**

- App bootstrap: React 19 + Vite + TanStack Router + TanStack Query + Zustand UI store + ThemeProvider; route tree starts with public marketing routes `/`, `/how-it-works`, `/download`; 404 route.
- `StarfieldHero`: canvas 2D/WebGL-light animated starfield with constellation lines, pausing off-screen and on reduced motion (static stars), capped DPR and particle count for low-end devices; no layout shift (CLS budget).
- Landing sections: value proposition, how it works (manager → phases → developer → agent VM → approval → XP), Cloud vs Local comparison, serious-mode credibility strip, FAQ, footer with docs/status links (stubs allowed until P9 docs site).
- Download page stub reading a static release manifest endpoint or placeholder JSON; clearly marked "coming soon" until P8.
- SEO/meta: title/description/OpenGraph tags, semantic landmarks, skip link, single `h1`.

**Tasks**

1. Scaffold the Vite app with strict TS config, Tailwind v4 entry using `@conductor/ui-kit` tokens, and path-free relative imports.
2. Build the router, providers and global layout (skip-to-content link, focus management on route change, theme toggle).
3. Implement the starfield hero with adaptive quality and cleanup on unmount; add reduced-motion and Serious Mode awareness.
4. Compose marketing sections with copy that works in professional contexts; include an interactive workflow showcase (steps animate via Framer Motion, static under reduced motion).
5. Add bundle budget checks (route-level code splitting, initial JS gzip budget) and Lighthouse CI hints in the web app README.
6. Write component tests and Playwright smoke tests for the landing page, navigation, theme switching and mobile layout; run axe on the page.

**Tests required**

- Component: hero renders/pauses/cleans up; reduced-motion path renders static fallback; route transitions move focus to main heading.
- E2E (Playwright): `/`, `/how-it-works`, `/download` load without console errors; keyboard-only navigation reaches main content and CTA; axe scan passes in dark and light themes; mobile viewport screenshot baseline.
- Accessibility: heading order, landmarks, color contrast, focus visibility verified.

**Definition of done**

- [ ] Landing, how-it-works and download stub routes are implemented and responsive.
- [ ] Starfield hero respects reduced motion and Serious Mode, with no layout shift or console errors.
- [ ] Playwright smoke and axe tests pass; bundle budgets documented.

### P5.3 Auth, role onboarding, profile, settings and Gemini key manager

**Goal.** Let users register, sign in (password or GitHub OAuth), choose a role, manage their profile/settings and securely manage their own opt-in Gemini key pool with honest quota health.

**Files/packages touched**

- `apps/cloud-web/src/routes/auth/` (`login.tsx`, `register.tsx`, `oauth-callback.tsx`, `logout.tsx`)
- `apps/cloud-web/src/routes/onboarding/` (`choose-role.tsx`, `welcome.tsx`)
- `apps/cloud-web/src/routes/settings/` (`profile.tsx`, `appearance.tsx`, `security.tsx`, `tokens.tsx`, `gemini-keys.tsx`, `notifications.tsx`)
- `apps/cloud-web/src/features/auth/` (`api.ts`, `use-session.ts`, `require-auth.tsx`, `csrf.ts`)
- `apps/cloud-web/src/features/keys/` (`api.ts`, `key-list.tsx`, `key-form.tsx`, `quota-health-panel.tsx`)
- `apps/cloud-web/test/auth/`, `apps/cloud-web/test/keys/`
- `apps/cloud-web/src/features/devices/` (device pairing approval page for local-agent pairing)

**Interfaces to create**

- API client conventions: fetch wrapper with `credentials: 'include'`, CSRF header from session/cookie bootstrap, JSON error envelope mapping to typed UI errors, TanStack Query hooks with cache keys; no secrets in localStorage.
- Auth pages: login, register (email/password + password rules), GitHub OAuth button (`/api/v1/auth/oauth/github/start`), callback handling with error states; session bootstrapping via `GET /api/v1/auth/session`.
- Onboarding: role selection (`manager | developer`) calling `POST /api/v1/auth/role`; explain what each role can do and how XP ranks differ; switch-role flow in settings with clear separate-profile semantics.
- `RequireAuth` and `RequireRole` route guards with redirect-back; unauthenticated CTAs route to login.
- Settings: profile (display name, avatar), appearance (theme + Serious Mode toggle placeholder wired to store), security (change password, sessions list/revoke if provided), CLI tokens (PAT/device pairing list, create with scopes + expiry, show once, revoke), notifications preferences.
- Gemini key manager: opt-in explanation and Google terms notice, add-key form (key input masked, label, optional `projectLabel`), list masked tails with status (`active | cooldown | quarantined | disabled`), last used/validated, delete with confirmation, optional consent-based validate action, quota health panel per key/project/model showing RPM/RPD/TPM estimates, reset times, project-group warnings ("keys in the same Google project share quota") and cooldown countdowns.
- Device pairing approval page: enter user code from Conductor Local, show requesting device info, approve/deny.

**Tasks**

1. Implement the API client, error mapping and CSRF-aware mutations; add MSW handlers/fixtures for component tests and Storybook.
2. Build login/register/OAuth callback pages with accessible forms (field errors linked with `aria-describedby`, submit pending states, rate-limit error messaging with `Retry-After` countdown).
3. Implement session hooks, route guards and role onboarding; after login route managers to `/manager` and developers to `/developer` (or marketplace).
4. Build profile/appearance/security/tokens/settings pages; token creation shows the secret exactly once with copy button and states scopes/expiry.
5. Build the Gemini key manager and quota-health panel with honest grouping; ensure no plaintext key is ever rendered after submission, logged, or placed in query cache keys/URLs; render `Autocomplete="off"` on key input.
6. Add tests for forms, error states, key masking, project-group warning rendering, deletion confirmation and device pairing approval.

**Tests required**

- Component: auth forms validation and server error mapping; role onboarding calls API and redirects; key manager renders masked data only and sends key over POST then clears it; `type="password"`/autocomplete attributes tested; quota health countdown updates with fake timers.
- E2E: register → onboarding → choose manager → dashboard; logout → login; GitHub OAuth flow against mock callback route; token create/revoke; device pairing approval happy path and denial.
- Security: keys/tokens absent from localStorage, session storage, URL and rendered DOM after submission; axe scans on auth/settings pages.

**Definition of done**

- [ ] Auth, onboarding, route guards and settings work against the Cloud API with CSRF-safe mutations.
- [ ] Gemini key manager is opt-in, masked, shows honest project-group quota health and never exposes key material client-side after submit.
- [ ] Device pairing approval flow exists for Conductor Local.
- [ ] Component, e2e and accessibility tests pass.

### P5.4 Manager workspace: project wizard, plan review, approvals, gifting studio and analytics

**Goal.** Give managers a polished workflow to turn a brief into dependency-aware phases, review and publish plans, approve or reject submitted work, send Sparks gifts and understand progress through analytics.

**Files/packages touched**

- `apps/cloud-web/src/routes/manager/` (`dashboard.tsx`, `projects.tsx`, `project-new.tsx`, `project-detail.tsx`, `approvals.tsx`, `gifting.tsx`, `analytics.tsx`)
- `apps/cloud-web/src/features/projects/` (`project-wizard.tsx`, `phase-editor.tsx`, `dependency-graph-editor.tsx`, `phase-list.tsx`, `publish-dialog.tsx`)
- `apps/cloud-web/src/features/approvals/` (`review-queue.tsx`, `approval-detail.tsx`, `review-evidence.tsx`)
- `apps/cloud-web/src/features/gifts/` (`gifting-studio.tsx`, `gift-catalog-grid.tsx`, `send-gift-dialog.tsx`)
- `apps/cloud-web/src/features/analytics/` (`progress-charts.tsx`, `throughput-chart.tsx`, `xp-distribution.tsx`, `quota-health-summary.tsx`)
- `apps/cloud-web/test/manager/`
- `apps/cloud-web/src/components/charts/` (Recharts wrappers with accessible summaries)

**Interfaces to create**

- Manager dashboard: active projects, pending approvals, team activity, gifts sent, Sparks balance, reputation breakdown, quick actions and tasteful empty states with skeleton loaders.
- Project wizard: brief (multiline, character guidance), repo URL, visibility (`public | invite_only | private`), Spark budget; "Generate phases with AI" calling `/api/v1/ai/projects/:id/generate-phases` with progress/loading states, graceful failure when AI unavailable; fallback manual phase creation. Generated plan is a draft requiring manager review; never auto-published.
- Plan review: editable phase cards (title, goal, subphases checklist, acceptance criteria, difficulty/XP estimate), drag-and-drop ordering (`@dnd-kit` or accessible keyboard move buttons — must work without pointer), dependency graph editor with cycle detection feedback and "ready" preview, duplicate check suggestions, regenerate/split phase actions (AI endpoints) with diff/compare confirmation, and publish dialog validating there are no cycles and every phase has acceptance criteria.
- Approvals: queue of phases `in_review`, detail view with evidence (tests passed, coverage delta, CI result, agent transcripts summary, branch/PR link), approve with optional comment, reject with required reason, block/unblock; optimistic updates reconciled with server responses.
- Gifting studio: catalog grid (cosmetic themes, titles, badge frames, ship skins, 24h XP boost ×1.25 non-stackable, Coffee Break streak-pause token, Spark tip), recipient picker with role rule, message field with sanitization/length counter, daily-cap indicator, confirmation showing Spark cost and remaining balance; clear "cannot gift yourself" and collusion-guard error mapping; surfaces active boost/caps honestly.
- Analytics (Recharts): project progress over time, throughput (subphases completed/approved), XP/rank distribution, test/coverage health trends when evidence exists, segment controls by project/period; charts include accessible tabular alternatives and respect reduced motion.
- Every mutation uses TanStack Query invalidation and SSE-driven updates (P5.6); no local business rules beyond form validation mirroring contracts.

**Tasks**

1. Scaffold manager routes with role guard and shared layout/navigation.
2. Implement the project wizard and draft phase editing with keyboard-accessible reordering and dependency editing; visualize edges with an SVG/DOM graph preview.
3. Wire AI generate/regenerate/split/duplicate endpoints through typed hooks with loading, retry, error and empty states; keep all generated content editable and a draft until publish.
4. Build the approval queue/detail with evidence rendering and approve/reject/block flows including required rejection reasons.
5. Build the gifting studio with catalog, send flow, balance/caps display and error mapping; verify sender cannot be recipient (UI + API).
6. Build analytics charts with Recharts, accessible summaries and responsive layouts; add Storybook fixtures for each chart state (loading, empty, error, data).
7. Add component tests with MSW and e2e tests covering the manager journey against the real API (or seeded local API).

**Tests required**

- Component: wizard validation; cycle error blocks publish; keyboard reorder works; approve/reject calls correct endpoints and updates queue; gifting handles insufficient Sparks, self-gift prevention, collusion rejection; charts render empty/loading/error states.
- E2E: manager creates project → generates/reviews phases → edits dependency graph → publishes → sees them in marketplace; approves a submitted phase and sees XP event; sends a gift.
- Accessibility: axe on wizard, review, gifting and analytics pages; drag-and-drop has a non-pointer equivalent; charts have tabular alternatives.

**Definition of done**

- [ ] Manager dashboard, project wizard, plan/dependency review, publishing, approvals and gifting studio are implemented and wired to the API.
- [ ] AI-assisted generation is optional and always draft-first with manual editing.
- [ ] Analytics charts are responsive and accessible.
- [ ] Manager journey e2e passes with no console errors.

### P5.5 Developer workspace: marketplace, claims, progression HUD, achievements, leaderboards, guilds and gift inbox

**Goal.** Give developers an engaging and honest place to find claimable work, understand dependencies, claim and track phases, watch progression, open gifts and participate in guilds and seasonal leaderboards.

**Files/packages touched**

- `apps/cloud-web/src/routes/developer/` (`marketplace.tsx`, `phase-detail.tsx`, `my-work.tsx`, `progression.tsx`, `achievements.tsx`, `leaderboards.tsx`, `guilds.tsx`, `guild-detail.tsx`, `gifts.tsx`, `profile.tsx`)
- `apps/cloud-web/src/features/marketplace/` (`filters.tsx`, `phase-card.tsx`, `claim-dialog.tsx`, `dependency-badge.tsx`)
- `apps/cloud-web/src/features/progression/` (`xp-hud.tsx`, `rank-badge.tsx`, `level-curve-chart.tsx`, `streak-widget.tsx`)
- `apps/cloud-web/src/features/gifts/` (`gift-inbox.tsx`, `gift-open-modal.tsx`, `gift-reveal-animation.tsx`, `lottie-loader.ts` with reduced-motion fallback)
- `apps/cloud-web/src/features/social/` (`leaderboard-table.tsx`, `guild-panel.tsx`, `public-profile.tsx`, `reputation-card.tsx`)
- `apps/cloud-web/test/developer/`

**Interfaces to create**

- Marketplace: filters by status (`published` ready, `in_progress`, `blocked`, etc.), dependency-ready toggle, tags, project visibility rules; phase cards show readiness, dependency badges, difficulty/XP estimate, manager reputation and acceptance criteria summary; pagination/infinite loading with empty and error states.
- Phase detail: full spec, subphase checklist, dependency graph neighborhood, manager info/reputation, claim CTA only when dependency-ready and unclaimed (server-authoritative), claim confirmation explaining branch naming (`phase/<PHASE>-<slug>`) and lease/heartbeat expectations; if already claimed by the user, show claim status, lease expiry/heartbeat state and "open in Conductor Local" hint.
- My Work: active claim with lease countdown, heartbeat status (sent by local agent), submit-for-review action with evidence/link fields, release claim with confirmation, blocked state; history of completed/abandoned claims.
- Progression: XP HUD (total XP, level, rank, progress bar to next level, active boost indicator), rank ladder (Apprentice → Journeyman → Artisan → Master → Grandmaster with ship skin previews), streak widget with Coffee Break token status, read-only ledger history with source rule and reason; manager rank display (Scout → Captain → Commander → Admiral) when relevant.
- Achievements: grid with unlocked/locked states, unlock criteria, timestamps; toast/notification hooks.
- Leaderboards: seasonal tabs (global, guild, project) with tie-break explanation, season window, user highlight; empty state before season start.
- Guilds: directory, create/join/leave, member roles (captain/officer/member), guild leaderboard and quests panel.
- Gift inbox: list of received gifts with sender, message and opened state; opening modal with reveal animation (Lottie/Framer Motion), confetti only when Serious Mode is off and reduced motion is not set; applying entitlements updates HUD/cosmetics.
- Public profile (opt-in): verified work history (completed phases, tests/approvals evidence, XP/rank) and manager reputation with explanation breakdown; only public facts.

**Tasks**

1. Build marketplace listing, filters and detail pages wired to `/api/v1/phases` and related endpoints; ensure readiness is computed server-side and reflected without re-implementing domain rules in React.
2. Implement claim/release/submit flows with lease countdown and clear error mapping for conflict/lease/dependency errors; refresh state on SSE events.
3. Build progression HUD, rank badges, ledger table and streak widget from `/me/progression` and `/me/ledger`.
4. Build achievements, leaderboards, guilds and public profile pages.
5. Build gift inbox and reveal flow with Lottie/Framer Motion; respect reduced motion and Serious Mode; wire entitlement refresh after opening.
6. Add fixtures and component tests for every page state; add e2e coverage for claim → submit and gift-open flows.

**Tests required**

- Component: claim button hidden/disabled when not ready or already claimed; error mapping for `claim_conflict`, `lease_expired`, `dependency_not_ready`; HUD math renders server values; gift reveal skips animation with reduced motion/Serious Mode; leaderboard tie-break caption renders.
- E2E: developer browses marketplace → filters ready phases → claims → sees lease in My Work → submits for review; opens gift inbox gift and sees entitlement applied; guild create/join flow.
- Accessibility: axe on marketplace/detail/progression/gift modal; modal focus trap and ESC close; live region announcements for claim state changes.

**Definition of done**

- [ ] Marketplace, phase detail/claim flow, My Work, progression HUD, achievements, leaderboards, guilds, gifts inbox/reveal and public profile are implemented and wired.
- [ ] Domain rules are never reimplemented client-side; readiness/claim errors come from the API.
- [ ] Gift animations respect Serious Mode and reduced motion.
- [ ] Developer journey e2e and accessibility tests pass.

### P5.6 Realtime updates, notifications, Serious Mode, i18n scaffold and Playwright e2e suite

**Goal.** Make Cloud web feel live and professional: SSE-driven cache updates, notification center, a one-switch Serious Mode, an English-first localization scaffold ready for more languages including RTL, and a durable Playwright suite covering critical journeys with axe checks.

**Files/packages touched**

- `apps/cloud-web/src/features/realtime/` (`event-stream.ts`, `use-event-stream.ts`, `query-invalidation-map.ts`)
- `apps/cloud-web/src/features/notifications/` (`notification-center.tsx`, `toast-bridge.tsx`, `notifications.store.ts`)
- `apps/cloud-web/src/features/preferences/` (`serious-mode.tsx`, `preferences.store.ts`)
- `apps/cloud-web/src/i18n/` (`index.ts`, `locales/en.json`, `format.ts`, `direction.ts`, README with adding-locale guide)
- `apps/cloud-web/e2e/` (Playwright config at repo root or app-level, specs, fixtures, axe helper, seeded test server setup)
- `apps/cloud-web/src/app/error-boundary.tsx` and network status banner

**Interfaces to create**

- `EventStreamClient`: connects to `/api/v1/events` with `EventSource`/fetch stream fallback, reconnects with `Last-Event-ID`, exponential backoff, heartbeat timeout detection; dispatches typed events to TanStack Query invalidation and Zustand notification store; pauses when tab hidden and resumes with replay.
- Event handling map: `phase.claimed/released/submitted/approved/rejected/blocked`, `xp.awarded`, `level.up`, `achievement.unlocked`, `gift.received`, `gift.opened`, `notification.created` → precise cache invalidations (never blanket refetch storms) and accessible `aria-live="polite"` announcements.
- Notifications: bell with unread count, list with mark-as-read (local + server if endpoint exists), toast bridge with dismiss/action; severity styles; no secrets in payloads.
- Serious Mode: persistent toggle (header + settings); sets `data-serious` and disables confetti/particle effects, shortens/removes celebratory animations, swaps playful copy keys for neutral variants via i18n string variants, and is respected by ui-kit motion presets and all celebration components. It never hides essential progress information.
- i18n: typed message catalog with `en` as source, interpolation/plural helpers, date/number formatting via `Intl`, `dir` resolution per locale and CSS logical properties readiness; pseudo-locale test to catch hard-coded strings; RTL smoke test via a test-only `ar` pseudo-catalog or layout direction toggle.
- Global error boundary, offline/server-unreachable banner, 404/500 pages with recovery actions and focus management.
- Playwright suite: projects for Chromium (required) with trace/screenshot on failure; web server bootstrapping API + web against seeded in-memory or test DB; axe helper asserting no serious/critical violations; specs for auth, manager journey, developer journey, Serious Mode, keyboard navigation and realtime updates (using the test API to trigger events).

**Tasks**

1. Implement the SSE client with reconnection and cleanup; map events to query invalidation and store updates; handle auth expiry by redirecting to login.
2. Build the notification center and toast bridge; announce important events politely to screen readers.
3. Implement Serious Mode state in the preferences store, apply it via provider, and audit every celebration/animation component to honor it (including gift reveal, level-up, confetti, XP bar particles).
4. Add the i18n runtime and extract all user-visible strings in marketing and app shells (remaining strings may migrate incrementally but new code must use keys); add pseudo-locale and RTL layout checks.
5. Add error boundary, offline banner and error pages.
6. Configure Playwright (`playwright.config.ts` detected by CI e2e job), write seeded test fixtures and critical-path specs with axe scans and screenshot baselines for key pages.
7. Ensure realtime state remains consistent after reconnect (no duplicate toasts for the same event id; `Last-Event-ID` replay dedupes).

**Tests required**

- Unit: SSE parser/reconnect/dedupe; invalidation map per event type; notification store mark-read; i18n interpolation/plural/RTL direction; Serious Mode toggle persists and gates animations.
- E2E (Playwright): full manager and developer journeys against the test API; realtime claim/approval updates appear without reload; reconnect after simulated drop replays missed events once; Serious Mode disables confetti and swaps copy; axe passes on every critical page; keyboard-only navigation for claim and review flows.
- Visual: screenshot baselines for landing, marketplace, manager plan review, progression HUD, gift modal in dark/light/high-contrast themes.

**Definition of done**

- [ ] SSE updates, notifications and reconnect replay work and are tested.
- [ ] Serious Mode is one switch, persists, and disables celebratory motion/playful copy without hiding information.
- [ ] i18n scaffold is typed, English-first, with RTL-ready styles and guide; no new hard-coded UI strings in touched code.
- [ ] Playwright e2e suite runs in CI (e2e job) and passes with axe checks.

## Phase definition of done

- [ ] P5.1–P5.6 complete and ticked on the P5 issue.
- [ ] Guild Observatory tokens/themes are shared by Cloud web (and ready for Local web) with Storybook, axe and visual tests.
- [ ] Manager and developer journeys work end-to-end against the Cloud API; business rules live server-side.
- [ ] Serious Mode, reduced motion, keyboard navigation and WCAG 2.2 AA checks pass on critical pages.
- [ ] All quality gates and Playwright e2e pass in CI; docs (`docs/design-system.md`) updated; PR merged, `lock.txt` DONE and issue closed.
