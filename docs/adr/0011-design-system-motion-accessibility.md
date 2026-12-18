# ADR-0011: Design system, motion, accessibility and Serious Mode

- **Status:** Accepted
- **Date:** 2026-12-18
- **Deciders:** Conductor maintainers, bootstrap agent
- **Related phases:** P5, P7

## Context

Conductor is a gamified project manager used for serious engineering work. It must feel rewarding
and a little magical (Guild Observatory: constellations, planets, ships and XP celebrations) while
remaining credible, fast and accessible to professional teams. Cloud Web and the Local 3D Mission
Control UI share one visual language. Users may be motion-sensitive, use screen readers or
keyboards only, or simply want a distraction-free mode. The Local UI renders a 3D scene that must
stay at 60 fps on mid-range hardware and degrade gracefully when WebGL is unavailable or weak.

## Decision

**Guild Observatory design system in `@conductor/ui-kit`:**

- One token source exported as a typed TypeScript object, CSS custom properties and a Tailwind v4
  `@theme` mapping. No raw color literals in components.
- Dark theme is the default: background `#07070D`, surface `#0F1020`, raised `#171933`, border
  `rgba(255,255,255,0.08)`, text `#EDEEF7`, muted `#9A9DB8`, primary aurora violet `#7C5CFF`,
  secondary plasma cyan `#22D3EE`, success `#34D399`, warning `#FBBF24`, danger `#FB7185`, XP gold
  `#FFC857`. Light and high-contrast themes override the same semantic tokens via
  `data-theme="dark|light|high-contrast"`; contrast ratios for token pairs are tested.
- Typography: Space Grotesk (display), Inter (UI), JetBrains Mono (code/terminal), self-hosted
  woff2 with documented fallback stacks and fluid `clamp()` type scale.
- 4px spacing grid, radii 10/16/24, focus ring tokens, shadows/glows and z-index scale. Primitives
  are Radix UI based and ship accessible defaults; layout uses logical CSS properties and is
  RTL-ready.
- Motion presets (`fadeIn`, `slideUp`, `springTap`, `xpBarFill`, `levelUpBurst`, `confettiBurst`,
  `pageTransition`) live in `ui-kit` and combine `prefers-reduced-motion` with the app-level
  Serious Mode flag (`useReducedMotion`). Reduced motion or Serious Mode replaces movement with
  instant changes or short crossfades and never hides information.
- **Serious Mode** is one persistent switch (Cloud Web and Local Web, stored per user preference)
  setting `data-serious` on the document root. It disables confetti, particles, level-up
  cinematics, gift celebration animations and idle ship motion, and swaps playful copy keys for
  neutral i18n variants. Essential progress, XP, status colors/shapes/text and live
  announcements remain unchanged.
- **Accessibility target: WCAG 2.2 AA.** Semantic landmarks, skip links, single `h1`, visible
  focus, full keyboard operability (including drag-and-drop reordering alternatives), 24×24 CSS
  px minimum targets, color never the sole status cue, `aria-live` announcements for important
  realtime events, charts with tabular alternatives, dialogs with focus traps, and axe checks in
  component, Storybook and Playwright tests across themes.

**Local 3D Mission Control with a complete 2D fallback:**

- React Three Fiber / Three.js renders phases as planets (color = status, ring = progress, pulse
  when active), dependency beams, agent ships traveling between planets, VM cubes glowing with
  live metrics, starfield and post-processing (bloom) at medium/high presets.
- `CapabilityDetector` inspects WebGL2/WebGL1, renderer info, device memory, hardware concurrency,
  save-data and reduced-motion preference to choose a quality preset (`low | medium | high |
auto`) with user override. `FrameTimeSampler` monitors percentiles and auto-downgrades once with
  hysteresis. Documented budget: 60 fps at Medium on the reference mid-range machine (~100 phase
  nodes, ~200 beams, 8 ships, 6 VM cubes; draw calls ≤ 300, triangles ≤ 500k, Medium DPR clamp
  ≤ 1.5; initial JS gzip ≤ 350 KB for the mission route via code splitting).
- A full **2D SVG/DOM Mission Control** is built first as the functional baseline and remains the
  fallback whenever WebGL is unavailable, context is lost, the user selects 2D, or Serious Mode /
  reduced motion prefers it. It exposes the same data and actions (planets/nodes, dependency
  edges, status legends, phase/agent/VM panels, keyboard navigation, screen-reader summaries);
  terminal, VM, key health and conflict panels work identically in both modes.
- Local i18n is English-first with typed keys, pseudo-locale checks and RTL direction support in
  tokens/layout.

## Consequences

### Positive

- One coherent identity across Cloud and Local with verifiable accessibility and contrast.
- Cyberpunk/game energy is the default but can be toned down instantly; information is never
  hidden and serious teams can use the product comfortably.
- 2D fallback guarantees function on low-end or restricted browsers and for keyboard/screen-reader
  users.
- Performance budgets make 3D regressions measurable in CI and manual baselines.

### Negative / costs

- Maintaining two Mission Control renderers and a Storybook/visual regression suite is real work.
- Self-hosted font assets, visual snapshots and Storybook add to build and CI time.
- Durable Objects/WebGL performance varies by hardware; CI smoke thresholds must be generous while
  manual baselines remain the reference.
- Every new component must ship stories, accessibility checks and token compliance.

## Alternatives considered

- **Separate design systems per app** — drifts visually and duplicates work.
- **3D-only Mission Control** — fails accessibility, low-end hardware and WebGL-less browsers.
- **Animation-first with reduced motion as an afterthought** — rejected; motion gating is built
  into the presets and tested.
- **CSS-in-JS runtime styling** — runtime cost and token drift; CSS variables + Tailwind v4 keep
  tokens static and themeable.
- **Light-only or default-light theme** — the observatory concept is dark-first; light and
  high-contrast remain first-class themes with tested contrast.

## Compliance and verification

- Token tests assert contrast ratios for text/background pairs across themes and that TS tokens,
  CSS variables and Tailwind theme stay in sync.
- Storybook with accessibility addon and axe tests per story; visual snapshots for themes.
- Playwright e2e: axe scans on critical Cloud and Local pages, keyboard-only journeys, Serious
  Mode and reduced-motion checks, 2D-mode full journey, WebGL smoke and bundle-budget check.
- Unit tests for quality preset detection, downgrade hysteresis, layout determinism and
  reduced-motion gating.

## Links

- [`docs/design-system.md`](../design-system.md)
- [`docs/phases/P5-cloud-web.md`](../phases/P5-cloud-web.md)
- [`docs/phases/P7-local-web.md`](../phases/P7-local-web.md)
- [ADR-0009](0009-gamification-ledger-anti-abuse.md)
