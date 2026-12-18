---
id: P7
title: Local web UI (3D Mission Control)
slug: local-web
depends_on: [P5, P6]
---

# P7 — Local web UI (3D Mission Control)

## Goal

Build the showpiece frontend served by Conductor Local: a full-screen **3D Mission Control** where phases are planets (color = status, ring = progress, pulsing while worked on), dependency lines are light beams, agent ships fly between planets, and sandbox VMs are glowing crystalline cubes with live CPU/RAM glow. A docked xterm.js terminal, VM management, key-pool health and conflict resolution live in polished glass panels. The experience shares the Guild Observatory tokens with Cloud, respects Serious Mode and reduced motion, offers Low/Medium/High quality presets and an automatic 2D fallback when WebGL is weak, and hits a 60 fps budget at Medium on mid-range hardware.

## Dependencies

- Blocked by P5 (ui-kit tokens, primitives, motion presets) and P6 (local daemon auth, sync state, terminal PTY, sandbox and agent events, conflict explanation API).

## Subphases

### P7.1 App shell, daemon auth, realtime channel, quality presets and 2D fallback

**Goal.** Establish the local web application foundation: Vite + React 19 app served by the daemon, token-exchange auth, typed realtime channel to the daemon, theme/Serious Mode integration, renderer capability detection, quality presets and an accessible 2D Mission Control fallback.

**Files/packages touched**

- `apps/local-web/src/app/` (`main.tsx`, `router.tsx`, `providers.tsx`, `index.html`, `vite.config.ts`, `tailwind.css`)
- `apps/local-web/src/features/local-auth/` (`auth-exchange.ts`, `use-local-session.ts`, `connection-status.ts`)
- `apps/local-web/src/features/realtime/` (`local-event-stream.ts`, `use-local-events.ts`, `stores/mission-store.ts`)
- `apps/local-web/src/features/quality/` (`capability-detector.ts`, `quality-store.ts`, `quality-settings.tsx`, `performance-monitor.ts`)
- `apps/local-web/src/routes/missions/` (`mission-control.tsx` at `/missions/:projectId?`)
- `apps/local-web/test/` (app shell, auth, quality detection, stores)

**Interfaces to create**

- Bootstrap: reads one-time `token` query param (if present), calls `POST /api/v1/local/auth/exchange`, removes token from URL via `history.replaceState`, relies on httpOnly cookie thereafter; unauthenticated state shows a helpful "open from Conductor Local launcher" screen.
- `MissionStore` (Zustand) holds project constellation data, phase statuses/progress, agent runs, sandbox VMs, key-pool health, terminal tabs, conflict alerts, quality preset and Serious Mode; normalized by ids; updated from daemon realtime events (`phase.updated`, `agent.status`, `agent.progress`, `sandbox.metrics`, `conflict.detected`, `xp.awarded`, `notification`).
- Local realtime client: WebSocket or SSE to daemon with reconnect/backoff and sequence-gap detection; on gap or reconnect calls full state resync endpoint; heartbeats monitor daemon liveness and show offline banner.
- `CapabilityDetector`: evaluates WebGL2 availability, renderer info (`WEBGL_debug_renderer_info`), device memory, hardware concurrency, `prefers-reduced-motion`, save-data; returns `webgl2 | webgl1 | none` and suggested preset.
- Quality presets `low | medium | high | auto` persisted in settings: control DPR clamp, particle counts, postprocessing on/off, shadow/reflection toggles, starfield density, beam complexity, target FPS cap (e.g., 60 Medium, 30 Low). Automatic downgrade when sustained frame time exceeds budget (hysteresis, never flapping), with user override.
- 2D Mission Control fallback (used when WebGL unavailable, user selects 2D, or Serious Mode prefers it): accessible SVG/DOM constellation graph with same data and interactions: phase nodes, dependency edges, status colors/patterns, progress rings, live agent/sandbox status lists, keyboard navigation and screen-reader summaries. All actionable panels (terminal, VMs, conflicts, XP) remain available in 2D mode.
- Route/layout shell: top status bar (connection, project selector, quality preset, Serious Mode toggle, XP HUD compact), side dock (terminal/VM/keys tabs), main canvas/2D view; responsive down to 1280px with panel collapse; keyboard shortcuts help dialog.

**Tasks**

1. Scaffold the Vite app importing `@conductor/ui-kit` tokens/components and build output wired into the daemon static serving.
2. Implement token exchange, session bootstrap, token scrubbing from URL and auth error states.
3. Implement the local realtime client and store reducers with event ordering/sequence handling and resync.
4. Implement capability detection, quality store, settings UI and auto-downgrade monitor (pure functions for thresholds, unit tested).
5. Build the 2D Mission Control SVG/DOM view first as the functional baseline (data-driven from the store), then use it as the fallback behind the renderer switch.
6. Build shell layout, command palette/keyboard shortcuts and status indicators (online/offline, daemon version, sandbox state).
7. Add tests with fake daemon events for store updates, reconnect/resync, auth exchange and quality auto-downgrade.

**Tests required**

- Unit: store reducers for each event type and ordering; gap detection triggers resync; capability detection matrix (mock navigator/WebGL contexts); quality auto-downgrade hysteresis; URL token scrub.
- Component: auth gate states; offline banner; 2D fallback renders phase nodes/edges, supports keyboard focus and exposes list summaries; settings persist.
- Accessibility: axe on shell and 2D mode; keyboard navigation reaches canvas alternative, dock tabs and HUD.

**Definition of done**

- [ ] Local web boots under the daemon, exchanges the one-time token and maintains an authenticated realtime session with reconnect/resync.
- [ ] Capability detection, quality presets and an accessible 2D fallback are implemented and tested.
- [ ] MissionStore and shell layout are in place with keyboard shortcuts and status indicators.

### P7.2 3D constellation, dependency beams, agent ships and VM cubes

**Goal.** Realize the Guild Observatory as an interactive 3D scene: navigable phase planets, dependency light beams, ships representing agent runs flying between planets, crystalline VM cubes glowing with live metrics, cinematic post-processing and smooth camera/navigation.

**Files/packages touched**

- `apps/local-web/src/features/mission-3d/` (`mission-canvas.tsx`, `scene-graph.tsx`, `camera-controller.tsx`, `coordinates.ts` (pure layout), `use-frame-loop.ts`, `renderer-fallback.tsx`)
- `apps/local-web/src/features/mission-3d/objects/` (`phase-planet.tsx`, `orbit-ring.tsx`, `dependency-beam.tsx`, `agent-ship.tsx`, `vm-cube.tsx`, `starfield.tsx`, `guild-beacon.tsx`, `selection-ring.tsx`)
- `apps/local-web/src/features/mission-3d/effects/` (`postprocessing.tsx`, `bloom-settings.ts`, `timeline.ts`)
- `apps/local-web/src/features/mission-3d/interaction/` (`picking.ts`, `hover-tooltip.tsx`, `focus-navigation.ts`)
- `apps/local-web/src/features/mission-3d/layouts/` (`radial-system.ts`, `layered-constellation.ts`)
- `apps/local-web/test/mission-3d/` (pure layout math, picking, reducers; Playwright WebGL smoke with software renderer if available)

**Interfaces to create**

- Pure layout engine (`coordinates.ts`/`layouts/`): deterministic 3D positions from phase dependency DAG (topological layers on concentric shells or radial clusters per project), stable under updates (no jumping), collision spacing based on node count, seeded/consistent orientation. Unit-tested with FakeRandom.
- `PhasePlanet`: sphere with token status color (published cyan/ready, claimed/in_progress violet glow, in_review amber, done mint, blocked coral, draft muted), progress ring arc mapped to subphase completion, pulse/emissive animation when active, selection/hover ring, label billboard; instancing/LOD per quality preset.
- `DependencyBeam`: curved tube/line from dependency to dependent, animated light pulse traveling from completed dependencies to ready phases; dimmed for inactive paths; spawned only if both nodes visible.
- `AgentShip`: small stylized craft traveling along bezier between docking orbit and active planet while an agent run is `running`/`testing`/`pushing`; trail particles (quality-gated); state color/status; clicking selects the run; idle ships parked at a station; reduced motion shows static/instant position.
- `VmCube`: rotating crystalline cube per sandbox with glow intensity mapped to CPU/RAM utilization (from `sandbox.metrics`), warning/critical color states, hover tooltip with VM details, click opens VM panel; pause animation under reduced motion/Serious Mode.
- Camera controller: orbit/pan/zoom with damped inertia, double-click/focus shortcut to fly to a selected planet, minimap or breadcrumb reset, keyboard navigation between planets (focus moves camera), `OrbitControls`/`CameraControls` from drei; respects reduced motion (instant focus transitions).
- Post-processing: bloom (and optional depth-of-field/vignette) via `postprocessing`/drei `EffectComposer` on medium/high; disabled on low; tone mapping consistent with tokens; graceful fallback if effects fail.
- Selection sync: selecting a planet/ship/cube in 3D updates store selection and opens corresponding detail drawer/HUD; 2D mode selection stays in sync.
- Renderer: `<Canvas>` with `dpr` clamped by preset, frameloop demand when idle and always during activity (or always on high), WebGL context loss handling → recover or switch to 2D with notice.

**Tasks**

1. Implement the pure layout engine with deterministic seeded placement and tests; render planets and labels at calculated coordinates.
2. Implement planet visuals, rings, status colors, pulsing and selection/hover states with quality-gated detail.
3. Implement dependency beams with pulse animation driven by phase completion; verify direction and DAG correctness visually and via unit-tested edge geometry.
4. Implement agent ships with travel paths tied to live agent run status; idle/working/cancelled paths; reduced motion behavior.
5. Implement VM cubes with metrics-driven glow and state colors; wire tooltip/click to VM panel selection.
6. Add camera controls, keyboard planet navigation and focus-fly; handle WebGL context loss and unsupported browsers by switching to 2D fallback with a notice.
7. Implement post-processing presets and a metrics overlay (fps, draw calls) available in dev/quality settings.
8. Write tests for layout determinism, edge geometry, status color mapping, selection sync and fallback triggers; add Playwright smoke test that loads the 3D route (Chromium SwiftShader acceptable) and asserts canvas + no console errors + fallback switch when WebGL is unavailable.

**Tests required**

- Unit: layout determinism and non-overlap bounds for varied DAG sizes; beam path endpoints; status→color/style mapping; ship route interpolation; cube glow mapping; quality preset parameter matrix.
- Component: selection in scene updates store/detail panel; 2D↔3D switch preserves selection and filters.
- Browser smoke: WebGL unavailable mocks force 2D mode; context-loss event triggers recovery/fallback notice; reduced motion disables continuous pulsing/travel animations.
- Visual (optional per-preset snapshots gated to deterministic renderer in CI).

**Definition of done**

- [ ] 3D constellation renders phases with status colors, progress rings and active pulses, with deterministic layout.
- [ ] Dependency beams, agent ships and VM cubes are driven by real daemon state.
- [ ] Camera interaction, keyboard navigation, selection sync and post-processing presets are implemented.
- [ ] WebGL context loss/absence cleanly falls back to the 2D view with no data loss.

### P7.3 Docked terminal, VM management, key-pool health and conflict resolution panels

**Goal.** Provide the practical work surfaces around the 3D scene: a real PTY terminal docked in the UI, sandbox VM lifecycle management, Gemini key-pool health visibility and a conflict resolution panel that shows Gemini's explanation and proposed diff without ever auto-applying it.

**Files/packages touched**

- `apps/local-web/src/features/terminal/` (`terminal-dock.tsx`, `xterm-view.tsx`, `terminal-tabs.ts`, `pty-socket.ts`, `terminal-keyboard.ts`)
- `apps/local-web/src/features/vms/` (`vm-panel.tsx`, `vm-card.tsx`, `vm-create-dialog.tsx`, `sandbox-capabilities-banner.tsx`)
- `apps/local-web/src/features/keys/` (`key-health-panel.tsx`, `quota-meter.tsx`, `key-status-list.tsx`)
- `apps/local-web/src/features/conflicts/` (`conflict-panel.tsx`, `conflict-diff-view.tsx`, `apply-suggestion-dialog.tsx`, `explain-request.ts`)
- `apps/local-web/src/features/agents/` (`agent-run-panel.tsx`, `run-controls.tsx`, `model-picker.tsx`)
- `apps/local-web/test/terminal/`, `vms/`, `keys/`, `conflicts/`
- Daemon-side endpoints in `apps/local-agent/src/daemon/routes/` (`terminal.ts`, `vms.ts`, `keys.ts`, `conflicts.ts`, `agents.ts`) and WebSocket PTY bridge if not already finished in P6.

**Interfaces to create**

- Terminal: `node-pty` sessions inside the daemon (spawned in the sandbox via `SandboxPort.exec` interactive mode or host-side local shell restricted to workspace/attach session — document choice; default attaches to the sandbox shell for the active phase workspace) bridged over authenticated WebSocket; `xterm.js` + fit/webgl addons (webgl addon optional, canvas fallback); tabs for terminal, agent run output (read-only tail), and attach CLI; copy/paste, resize (cols/rows propagated), scrollback cap, font from JetBrains Mono token, theme-aware colors; reconnect reattaches/restores scrollback buffer within limits; keyboard shortcuts don't conflict with browser/OS.
- Agent run panel: list active/recent runs with phase, agent adapter, model identity, status timeline, elapsed time, token/agent-minutes summary, controls start (choose phase ready + adapter/model from daemon-detected options), cancel, open PR link, copy logs; clearly displays that agents run inside the sandbox.
- VM panel: list sandboxes with state, distro/image, CPU/RAM/disk usage bars, labels/phase, health; create sandbox dialog (Ubuntu LTS/Arch/container choice, resource limits), start/stop/restart/snapshot/destroy with confirmations; capability banner when WSL2/container runtime is missing with setup guidance; actions call daemon endpoints and reconcile via events.
- Key health panel: shows opt-in status, per-key masked tail, status chips, cooldown countdowns, quota meters per model and project-group warnings sourced from cloud quota health through daemon; link to Cloud settings to add/remove keys; never displays keys.
- Conflict panel: triggered by `conflict.detected`; shows file list, base/ours/theirs tabs, explanation streaming/returned from cloud AI (`ConflictExplainer`), proposed resolution as monospace diff with line numbers; buttons: "Request explanation", "Edit manually" (opens terminal/editor hint), "Apply suggestion" (disabled until explanation exists; opens confirmation dialog listing files, requires explicit check that tests will be run, then invokes daemon apply endpoint which writes files and runs tests before allowing commit); no path auto-applies without confirmation; failures revert cleanly.
- Daemon security for new endpoints: all require authenticated local session, CSRF header for mutations, WebSocket origin check + token/session, path allowlists for VM/workspace actions, body size limits, audit log entries for VM lifecycle, agent start/cancel and suggestion application.

**Tasks**

1. Implement daemon PTY bridge and xterm.js dock with resize, reconnect, tabs and read-only run log views; test with a fake PTY in unit tests and a real shell smoke test locally.
2. Implement agent run panel controls wired to P6 runner endpoints (start/cancel/status) with model/adapter picker fed by daemon detection (never hard-coded model IDs).
3. Implement VM panel with live metrics from `sandbox.metrics` events and lifecycle endpoints; confirmations for destructive actions; capability guidance.
4. Implement key-pool health panel consuming daemon-proxied cloud quota health; handle offline/unpaired states.
5. Implement conflict panel end-to-end with diff viewer, explicit manual-only auto-apply guard and post-apply test execution; add tests covering cancel, failure revert and confirmation.
6. Ensure every panel works in 2D mode and in Serious Mode (no celebratory animation, neutral labels) and is keyboard accessible.
7. Add component/e2e tests with a fake daemon (in-process test server or Playwright route interception) for terminal I/O, VM actions, key panel states and conflict flows.

**Tests required**

- Unit: terminal tab/reconnect logic; PTY message protocol framing; VM action confirmation reducers; conflict apply guard state machine (cannot apply without confirmation/explanation); quota meter formatting; daemon route auth/CSRF tests.
- Integration: fake PTY echo round-trip through WebSocket; agent start/cancel through runner fake; VM lifecycle through fake sandbox; conflict explain request/response rendering and apply only after confirmation.
- E2E (Playwright): open mission control → dock terminal → type command and see output (fake PTY); trigger VM create/stop with confirmation; receive conflict event → view diff → apply suggestion with confirmation → tests run and result shown; verify no auto-apply on event arrival.
- Accessibility: axe on each panel; focus management when panels open; terminal has accessible label and keyboard path to switch tabs.

**Definition of done**

- [ ] Docked xterm.js terminal with tabs, resize, reconnect and read-only agent logs works against the daemon.
- [ ] VM management and agent run panels drive real daemon/sandbox actions with confirmations and live status.
- [ ] Key-pool health panel shows honest masked quota state and handles offline/unpaired cases.
- [ ] Conflict panel shows Gemini explanation + diff and never auto-applies; confirmed apply writes files and runs tests.
- [ ] All daemon endpoints are authenticated, CSRF-protected and audit-logged.

### P7.4 XP HUD, level-up cinematic, gift popups, Serious Mode and performance budget

**Goal.** Layer the emotional payoff and professional restraint on top of Mission Control: an XP/rank HUD fed by real events, celebratory moments that can be turned off, and verified performance budgets that keep the 3D scene smooth on mid-range hardware.

**Files/packages touched**

- `apps/local-web/src/features/progression/` (`xp-hud.tsx`, `level-up-cinematic.tsx`, `rank-insignia.tsx`, `streak-indicator.tsx`, `progression-feed.tsx`)
- `apps/local-web/src/features/gifts/` (`gift-popup.tsx`, `gift-open-animation.tsx`)
- `apps/local-web/src/features/serious-mode/` (`serious-mode-toggle.tsx`, `use-serious-mode.ts`, `copy-variants.ts`)
- `apps/local-web/src/features/performance/` (`perf-budget.ts`, `frame-time-sampler.ts`, `perf-overlay.tsx`, `perf-reporter.ts`)
- `apps/local-web/e2e/` (Playwright specs including WebGL perf smoke, reduced motion, Serious Mode)
- `docs/performance.md` (budgets, measurement methodology, hardware baseline)

**Interfaces to create**

- XP HUD: compact overlay in header (XP total, level, rank insignia, progress bar, active boost badge, streak flame with Coffee Break status) and expandable progression feed showing recent ledger events (award reason, delta, timestamp) sourced from daemon event stream (`xp.awarded`, `level.up`, `streak.updated`); optional full-screen "Progression" drawer with rank ladder and achievements recently unlocked (read-only mirror of Cloud gamification data via daemon).
- Level-up cinematic: full-screen/tasteful aurora burst + rank insignia + "Level N" + unlocked cosmetics, skippable (ESC/click), `aria-live` announcement, queues multiple level-ups sequentially; disabled/reduced to compact toast under Serious Mode or reduced motion; no XP math in UI (server provides levels/ranks).
- Gift popups: when a gift notification arrives, toast/popup with open action routed to Cloud or inline reveal animation (Lottie/Framer Motion + optional Web Audio muted by default); respects Serious Mode/reduced motion; never blocks work (non-modal queue, auto-dismiss for non-interactive info).
- Serious Mode: persistent toggle in header and settings; sets `data-serious` on root, disables confetti/particles/level-up cinematic/gift celebrations/ship idle animations, switches playful copy to neutral variants (`copy-variants.ts` keyed by i18n ids), reduces ambient motion (calmer camera drift, no pulsing unless active work), keeps essential status signals (color + shape + text + aria-live) and does not hide progress information. Shared behavior with Cloud preferences (local standalone preference stored in daemon settings).
- Performance budget (documented + enforced in tests/monitors):
  - Target 60 fps at Medium on baseline mid-range hardware (integrated/discrete mid GPU, 16 GB RAM) with ~100 phase nodes, 200 beams, 8 ships, 6 VM cubes.
  - Enforce: draw calls ≤ 300, triangle count ≤ 500k, DPR clamp ≤ 1.5 Medium / 2 High, frame time p95 ≤ 16.7ms Medium, initial JS gzip ≤ 350 KB for mission route (code-split Three/R3F), no long tasks > 200ms on load, memory growth bounded over 10-minute simulated event stream.
  - `frame-time-sampler` tracks rolling p50/p95/p99 and auto-downgrades preset once with hysteresis; `perf-overlay` shows fps/draw calls/triangles in dev and can be toggled in settings; `perf-reporter` logs summarized metrics to daemon diagnostics (no PII).
  - Automated checks: Playwright WebGL smoke measuring frame pacing via `requestAnimationFrame` timings with generous CI variance bounds plus deterministic unit tests for preset parameter budgets and sampler math; bundle size budget via build script failing over limit.
- Serious Mode + reduced motion + 2D mode tests across HUD/celebrations/navigation.

**Tasks**

1. Build XP HUD and progression feed from daemon/store progression state; format numbers/dates via i18n utilities; ensure accessible `aria-live` updates without spamming.
2. Implement level-up cinematic and queue system with skip/ESC and reduced-motion/Serious Mode variants; test queue ordering and announcement.
3. Implement gift popup queue with open action and animation fallbacks; ensure non-modal behavior.
4. Implement Serious Mode provider/toggle with copy variants across Local UI strings (centralized copy helper) and animation gating across 3D/2D/panels; persist preference through daemon settings.
5. Implement performance sampler, preset parameter table (unit-tested), auto-downgrade, perf overlay and diagnostics reporting; tune scene object counts/instancing to hit budgets.
6. Add bundle budget script and Playwright perf/reduced-motion/Serious Mode specs; document methodology and baseline hardware in `docs/performance.md`.
7. Final accessibility pass on Mission Control: axe on all routes/panels/modes, keyboard-only full flow, screen-reader live regions for phase/agent/gift events, color-independent status cues.

**Tests required**

- Unit: HUD formatting/no domain math; cinematic queue; Serious Mode gating matrix; perf sampler percentiles and downgrade hysteresis; preset parameter ceilings; frame budget unit checks.
- Component: level-up skippable, gift popup non-modal, feed updates from events, copy variants swap under Serious Mode.
- E2E: trigger level-up/gift via fake daemon events → animations run normally, are suppressed under Serious Mode/reduced motion (compact announcements remain); 2D mode full journey with keyboard only; axe scans pass; bundle size budget check.
- Performance: Playwright WebGL smoke on CI (SwiftShader, loose thresholds) plus documented manual baseline capture at Medium; auto-downgrade triggers under synthetic slow frames (unit/integration with injected timings).

**Definition of done**

- [ ] XP HUD, progression feed, level-up cinematic and gift popups are wired to real events with accessible announcements.
- [ ] Serious Mode is a single persistent switch that removes celebratory motion/playful copy without hiding information.
- [ ] Performance budgets are documented and enforced (bundle size, preset ceilings, frame sampler/auto-downgrade, CI smoke, manual baseline).
- [ ] Mission Control passes full axe/keyboard checks in 3D and 2D modes with reduced motion and Serious Mode variations.

## Phase definition of done

- [ ] P7.1–P7.4 complete and ticked on the P7 issue.
- [ ] Mission Control runs in 3D with planets, beams, ships, VM cubes and post-processing, driven entirely by real daemon state, with a complete 2D fallback.
- [ ] Terminal, VM, key health, agent run and conflict panels work against the authenticated local daemon and never auto-apply AI suggestions.
- [ ] Serious Mode, reduced motion and WCAG 2.2 AA checks pass; 60 fps Medium budget documented and verified.
- [ ] All quality gates and Playwright e2e pass; docs updated; PR merged, `lock.txt` DONE and issue closed.
