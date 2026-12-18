# Conductor design system — The Guild Observatory

Conductor's interface is a **Guild Observatory**: a calm, dark, star-lit control room where work
looks like a living constellation. Phases orbit as planets, dependencies are light beams, agents
are ships moving between worlds, and sandboxes glow like crystalline cores. The game layer — XP,
ranks, Sparks, gifts — adds warmth and momentum, while the layout, typography and interactions
stay precise enough for professional engineering teams.

The design system is shared by **Cloud Web** (marketing, manager and developer workspaces) and
**Local Web** (3D Mission Control, terminal, VM/sandbox management). It is implemented once in
`@conductor/ui-kit` and consumed through tokens and primitives (ADR-0011).

## 1. Principles

1. **Clarity over spectacle.** Every animation and glow must clarify state or reward a verified
   milestone. Status is always communicated by more than color (shape, label, icon, pattern).
2. **One token source.** Colors, type, spacing, radii, elevation, motion and z-index exist only
   as tokens in `@conductor/ui-kit` and are mirrored to CSS custom properties and Tailwind v4
   `@theme`. Components never hard-code hex values or pixels outside the scale.
3. **Serious when needed.** A single persistent Serious Mode switch removes celebratory motion
   and playful copy without hiding any information or breaking workflows.
4. **Accessible by default.** WCAG 2.2 AA is the acceptance bar for every component and page, not
   a later audit.
5. **Fast everywhere.** 3D is progressive enhancement; a complete 2D Mission Control delivers the
   same data and actions on any device.

## 2. Color tokens

Tokens are exported three ways from `packages/ui-kit/src/tokens/`: a typed TypeScript object
(`tokens.ts`), CSS custom properties per theme (`themes.css`), and the Tailwind v4 `@theme` block
(`tailwind.css`). Themes are selected with `data-theme="dark | light | high-contrast"` on
`document.documentElement`; the default is **dark**. Semantic tokens:

| Token                   | CSS variable     | Dark (default)           | Light                 | High contrast      |
| ----------------------- | ---------------- | ------------------------ | --------------------- | ------------------ |
| Background              | `--c-bg`         | `#07070D`                | `#F7F7FB`             | `#000000`          |
| Surface                 | `--c-surface`    | `#0F1020`                | `#FFFFFF`             | `#0A0A0A`          |
| Raised                  | `--c-raised`     | `#171933`                | `#EEF0F8`             | `#141414`          |
| Border                  | `--c-border`     | `rgba(255,255,255,0.08)` | `rgba(18,20,45,0.14)` | `#FFFFFF`          |
| Text                    | `--c-text`       | `#EDEEF7`                | `#14152B`             | `#FFFFFF`          |
| Muted text              | `--c-muted`      | `#9A9DB8`                | `#555873`             | `#E6E6E6`          |
| Primary (aurora violet) | `--c-primary`    | `#7C5CFF`                | `#5A3FE0`             | `#B9A8FF`          |
| On primary              | `--c-on-primary` | `#07070D`                | `#FFFFFF`             | `#000000`          |
| Secondary (plasma cyan) | `--c-secondary`  | `#22D3EE`                | `#0E7490`             | `#67E8F9`          |
| Success (mint)          | `--c-success`    | `#34D399`                | `#047857`             | `#6EE7B7`          |
| Warning (amber)         | `--c-warning`    | `#FBBF24`                | `#B45309`             | `#FDE68A`          |
| Danger (coral)          | `--c-danger`     | `#FB7185`                | `#BE123C`             | `#FF8FA3`          |
| XP gold                 | `--c-xp`         | `#FFC857`                | `#A15C07`             | `#FFD166`          |
| Focus ring              | `--c-focus`      | `#B9A8FF`                | `#5A3FE0`             | `#FFD166`          |
| Scrim                   | `--c-scrim`      | `rgba(3,4,10,0.72)`      | `rgba(20,21,43,0.40)` | `rgba(0,0,0,0.86)` |

Derived tokens (alpha tints, hover/active states, glows, chart series) are computed from these
names — for example `--c-primary-soft`, `--c-danger-soft`, `--c-focus-ring`. Text/background pairs
used for body copy, muted copy, buttons, badges, focus indicators and semantic status meet WCAG AA
(≥ 4.5:1 for normal text, ≥ 3:1 for large text and UI boundaries); high contrast meets AAA where
practical. Contrast is asserted by automated token tests. Primary buttons use `--c-on-primary` on
`--c-primary` (dark ink on aurora violet in the dark theme) rather than white text, which does not
reach 4.5:1 at normal sizes.

### Domain color mapping

| Domain value             | Token(s)                             | Shape/secondary cue                           |
| ------------------------ | ------------------------------------ | --------------------------------------------- |
| Draft / unpublished      | `--c-muted`, dashed border           | Lock/eye-off icon, label                      |
| Published / ready        | `--c-secondary` (plasma cyan)        | Open ring, "Ready" label, spark icon          |
| Claimed / in progress    | `--c-primary` (aurora violet) + glow | Filled ring with pulse when active, spinner   |
| In review                | `--c-warning` (amber)                | Half ring, review icon, "In review" label     |
| Done                     | `--c-success` (mint)                 | Check ring, check icon                        |
| Blocked                  | `--c-danger` (coral)                 | Octagon/stop mark, block icon, reason tooltip |
| Abandoned / released     | `--c-muted` with hatch pattern       | Return arrow icon                             |
| XP / level-up / rewards  | `--c-xp` (gold)                      | Star/crown icon, numeric XP label             |
| Cooldown / quota warning | `--c-warning`; critical `--c-danger` | Countdown text, meter fill, icon              |
| Healthy sandbox          | `--c-secondary`; busy `--c-primary`  | Metric bars with numeric labels               |

## 3. Typography

Three self-hosted font families (woff2, subset, `font-display: swap`) with system fallbacks:

- **Display — Space Grotesk:** marketing headlines, page titles, large numbers, rank names.
  Fallback: `"Space Grotesk", ui-sans-serif, system-ui, sans-serif`.
- **UI — Inter:** body copy, labels, forms, tables, navigation. Fallback:
  `"Inter", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif`.
- **Mono — JetBrains Mono:** code, diffs, terminal, IDs, timestamps, branch names. Fallback:
  `"JetBrains Mono", ui-monospace, "Cascadia Code", Consolas, monospace`.

Fluid type scale (CSS variables `--font-size-*`, Tailwind utilities `text-*`):

| Style        | Size (`clamp()`)                            | Line height | Weight | Usage                            |
| ------------ | ------------------------------------------- | ----------- | ------ | -------------------------------- |
| `display-xl` | `clamp(2.75rem, 2rem + 4vw, 4.5rem)`        | 1.02        | 700    | Landing hero headline            |
| `display-lg` | `clamp(2rem, 1.5rem + 2.5vw, 3.25rem)`      | 1.08        | 700    | Section headlines                |
| `heading-1`  | `clamp(1.625rem, 1.35rem + 1.2vw, 2.25rem)` | 1.15        | 600    | Page titles (`h1`)               |
| `heading-2`  | `clamp(1.25rem, 1.15rem + 0.5vw, 1.5rem)`   | 1.25        | 600    | Section titles (`h2`)            |
| `heading-3`  | `1.125rem`                                  | 1.35        | 600    | Card and dialog titles (`h3`)    |
| `body-lg`    | `1.0625rem`                                 | 1.6         | 400    | Lead paragraphs                  |
| `body`       | `0.9375rem`                                 | 1.55        | 400    | Default UI text                  |
| `body-sm`    | `0.8125rem`                                 | 1.5         | 400    | Dense tables, secondary metadata |
| `caption`    | `0.75rem`                                   | 1.4         | 500    | Labels, overlines, timestamps    |
| `mono`       | `0.8125rem`                                 | 1.55        | 400    | Code, terminal, diffs, IDs       |

Font weights available per family: 400, 500, 600, 700. Body text is at least 15px equivalent on
desktop and never below 12px for captions.

## 4. Spacing, radii, elevation and z-index

**Spacing grid: 4px.** Tokens `--space-0` … `--space-24` map to `0, 4, 8, 12, 16, 20, 24, 32, 40,
48, 64, 80, 96` px. Layouts use 4/8/12/16/24/32/48 predominantly; arbitrary pixel spacing is not
allowed in components.

**Radii:** `--radius-sm: 10px` (controls, chips, inputs), `--radius-md: 16px` (cards, panels),
`--radius-lg: 24px` (modals, hero panels, large drawers), `--radius-full: 9999px` (avatars, pills).

**Elevation and glow:**

| Token            | Dark theme                                                        | Usage                           |
| ---------------- | ----------------------------------------------------------------- | ------------------------------- |
| `--shadow-sm`    | `0 1px 2px rgba(0,0,0,0.4)`                                       | Controls, chips                 |
| `--shadow-md`    | `0 8px 24px rgba(0,0,0,0.45)`                                     | Cards, dropdowns                |
| `--shadow-lg`    | `0 24px 64px rgba(0,0,0,0.55)`                                    | Dialogs, command palette        |
| `--glow-primary` | `0 0 0 1px rgba(124,92,255,0.35), 0 0 28px rgba(124,92,255,0.25)` | Active/selected elements, focus |
| `--glow-xp`      | `0 0 24px rgba(255,200,87,0.35)`                                  | XP milestones, rank-ups         |

High contrast replaces glows with solid outlines (`2px solid var(--c-focus)`) so affordances never
depend on luminance alone. Glass panels (`glass-panel`) use `backdrop-filter: blur(16px)` over
`--c-surface` at 72% opacity with a solid fallback when transparency is reduced or unsupported.

**Z-index scale:** `--z-base: 0`, `--z-raised: 10`, `--z-sticky: 20`, `--z-dropdown: 30`,
`--z-overlay: 40`, `--z-modal: 50`, `--z-toast: 60`, `--z-tooltip: 70`.

## 5. Motion

Motion tokens live in `packages/ui-kit/src/motion/presets.ts`. Durations: `instant: 0ms`,
`fast: 120ms`, `base: 200ms`, `slow: 320ms`, `cinematic: 480ms` (celebrations may extend to
1200ms only when neither reduced motion nor Serious Mode is active). Easings:
`standard: cubic-bezier(0.2, 0, 0, 1)`, `enter: cubic-bezier(0, 0, 0.2, 1)`,
`exit: cubic-bezier(0.4, 0, 1, 1)`, and a spring (`stiffness 420`, `damping 32`, `mass 1`) for
playful taps.

| Preset           | Normal behavior                                      | Reduced motion or Serious Mode                        |
| ---------------- | ---------------------------------------------------- | ----------------------------------------------------- |
| `fadeIn`         | 180ms opacity 0 → 1                                  | Instant or ≤ 120ms crossfade, no transform            |
| `slideUp`        | 240ms translateY 8px → 0 + opacity                   | Opacity only, ≤ 120ms                                 |
| `springTap`      | Scale 0.97 → 1 on press                              | Color/border feedback only                            |
| `xpBarFill`      | 600ms width fill with subtle shimmer                 | Instant width change + numeric announcement           |
| `levelUpBurst`   | 1200ms aurora burst + rank insignia + confetti       | Compact toast/banner with `aria-live` announcement    |
| `confettiBurst`  | 900ms particle burst on gift/reveal                  | Not rendered; gift opens instantly with static reveal |
| `pageTransition` | 200ms fade + 4px travel, focus moves to main heading | Instant swap, focus still moves to main heading       |

`useReducedMotion()` returns true when the OS `prefers-reduced-motion: reduce` media query matches
**or** Serious Mode is enabled. Motion components read this hook; tests cover both sources.

## 6. Serious Mode

Serious Mode is a single persistent switch available in the Cloud Web header/settings and in
Local Web's header/settings. It sets `data-serious` on the document root and stores the preference
per user (server-side preference when signed in; local setting on the Local daemon).

When active:

- Confetti, particle effects, shimmer loops, level-up cinematics, gift celebration animations,
  idle ship motion, ambient camera drift and auto-rotating objects are disabled.
- Celebrations become compact, static toasts/banners with the same facts (level, badge, gift,
  amount) announced politely through `aria-live`.
- Playful copy keys switch to neutral variants through the i18n catalog (`copy-variants.ts`); the
  same key never loses required information.
- Calm transitions (≤ 120ms opacity or instant) remain for comprehension; nothing becomes
  disorienting.
- **Nothing is hidden:** XP, rank, streaks, Sparks, gifts, statuses, quotas and dependencies stay
  visible and operable, layout does not change, and essential status signals remain text + shape
  - color.
- 3D Mission Control stays functional and data-complete; effects are simply static.

Serious Mode never turns off accessibility features, error messages, realtime updates or
notifications.

## 7. Accessibility — WCAG 2.2 AA baseline

- **Semantics:** one `h1` per page, ordered headings, landmark regions (`header`, `nav`, `main`,
  `aside`, `footer`), skip-to-content link, descriptive page titles, `lang` attribute.
- **Keyboard:** every action reachable and operable by keyboard with a visible focus ring
  (`2px solid var(--c-focus)`, `2px` offset, tested in all themes). Dialogs and menus trap focus
  and restore it on close; Escape closes overlays; route changes move focus to main content.
  Drag-and-drop reordering has keyboard move buttons as an equivalent (no pointer-only gesture).
- **Forms:** persistent visible labels, `aria-describedby` for hints and errors, `aria-invalid`,
  error summary with links, autocomplete attributes, passwords allow paste and password managers,
  and no cognitive-function tests.
- **Targets and pointer:** interactive targets are at least 24×24 CSS px (40×40 preferred for
  primary controls) with adequate spacing; hover-only information is also focusable/tappable.
- **Color and contrast:** text and meaningful UI meet AA; focus indicators meet 3:1 against
  adjacent colors; status uses color + shape/icon/text; charts have legends, patterns and a
  tabular alternative.
- **Motion and media:** all animation respects `prefers-reduced-motion` and Serious Mode; nothing
  flashes more than three times per second; video/audio is muted by default with controls.
- **Live updates:** claim/phase/agent/gift/level changes announced via `aria-live="polite"`
  regions without spamming; urgent errors use `role="alert"`.
- **Zoom/reflow:** usable at 200% zoom and 320px-wide viewport without horizontal loss of content
  (the Local Mission Control shell is responsive down to 1280px with collapsible panels and a
  functional 2D layout).
- **Internationalization:** English-first typed message catalogs, no concatenated sentences,
  `Intl` for dates/numbers, CSS logical properties and `dir` resolution for RTL readiness; a
  pseudo-locale and RTL smoke test guard hard-coded strings.

## 8. Local Web — 3D Mission Control

The centerpiece of Conductor Local is a full-screen constellation rendered with React Three Fiber
and Three.js, driven entirely by daemon state:

- **Phase planets:** one sphere per phase positioned deterministically by the dependency graph
  layout (topological shells/clusters, stable under updates). Color = status token; glowing
  orbit/arc = subphase progress; active work adds a gentle pulse; selection and hover add rings
  and labels. Planet labels always include the phase title and status.
- **Dependency beams:** curved beams from dependency to dependent; pulses travel along a beam
  when a dependency completes and unlocks work. Inactive paths are dimmed. Beams only spawn
  between visible nodes.
- **Agent ships:** stylized ships travel arcs between a docking orbit and the active planet while
  an agent run is `running`, `testing` or `pushing`; trails are quality-gated; idle ships park at
  a station. Reduced motion or Serious Mode shows the ship statically at its current planet.
- **VM cubes:** one crystalline cube per sandbox; glow and color reflect live CPU/RAM utilization
  (calm cyan → amber → coral critical) with a numeric tooltip and shape cue. Selection opens the
  VM panel.
- **Starfield and post-processing:** adaptive 2D starfield, bloom/effects enabled only on medium
  and high presets; consistent tone mapping with the dark theme. Graceful disable if effects fail.
- **Camera and navigation:** orbit/pan/zoom with damped inertia; focus-fly from search, keyboard
  shortcuts, minimap/breadcrumb and double-click. Selecting a planet/ship/cube opens its detail
  drawer; selection stays synced with the 2D view. Camera focus is instant under reduced motion.
- **WebGL context loss:** attempt recovery once; otherwise switch to the 2D view with a notice and
  preserve selection.

### Quality presets and performance budgets

`CapabilityDetector` inspects WebGL2/WebGL1 support, renderer info, device memory, hardware
concurrency, save-data and reduced-motion preference, then suggests a preset. The user can
override.

| Preset | DPR clamp | Starfield    | Beam/particle detail               | Bloom/post FX                 | Shadows/reflections | Target FPS           | Intended hardware                                           |
| ------ | --------- | ------------ | ---------------------------------- | ----------------------------- | ------------------- | -------------------- | ----------------------------------------------------------- |
| Low    | 1.0       | ~400 stars   | simple lines, few particles        | off                           | off                 | 30                   | low-end, integrated GPU, save-data                          |
| Medium | 1.5       | ~1500 stars  | animated beams, moderate particles | low-quality bloom             | off / baked         | 60                   | reference mid-range: 16 GB RAM, mid integrated/discrete GPU |
| High   | 2.0       | ~3000+ stars | rich beams, trails, reflections    | bloom + optional vignette/DOF | on                  | 60                   | high-end discrete GPU                                       |
| Auto   | detected  | detected     | detected                           | detected                      | detected            | detected → downgrade | if not save-data, starts from detected tier                 |

**Budget at Medium (reference):** ~100 phase planets, ~200 beams, 8 ships, 6 VM cubes; ≤ 300 draw
calls; ≤ 500k triangles; p95 frame time ≤ 16.7 ms; initial JS gzip for the mission route ≤ 350 KB
(Three.js/R3F code-split); no long task > 200 ms on load; bounded memory growth over a 10-minute
simulated event stream.

`FrameTimeSampler` tracks rolling p50/p95/p99. If p95 stays above budget for a sustained window
(hysteresis: downgrade once, never oscillate automatically), the app lowers the preset one tier
and shows a non-blocking notice; a dev/quality overlay displays fps, draw calls and triangles and
can be enabled in settings. Performance methodology and reference hardware are documented in
`docs/performance.md` during P7.

### 2D Mission Control fallback (complete parity)

The 2D view is an accessible SVG/DOM constellation built first as the functional baseline and
used whenever WebGL is unavailable, the renderer failed or lost context, the user chooses 2D, or
prefers reduced data/motion:

- Phase nodes positioned by the same deterministic layout, colored and patterned by status, with
  progress rings, dependency edges, labels and a legend.
- Full keyboard navigation between nodes and edges, focus outlines, screen-reader summaries and
  the same detail drawers.
- All operational panels — terminal dock (xterm.js), VM management, agent runs, key-pool health
  and conflict resolution with diff viewer — work identically, with live metrics and
  confirmations.

## 9. Components and contribution rules

`@conductor/ui-kit` owns:

- **Primitives:** Button, Card, Input, Textarea, Select, Checkbox, Switch, Dialog, Popover,
  Tooltip, Tabs, Toast, Avatar, Badge, Progress, Skeleton, Table, Pagination, EmptyState,
  CopyButton, Kbd and DiffViewer, built on Radix UI with `forwardRef`, merged `className`, full
  keyboard behavior, visible focus, disabled/loading states and ARIA wiring. No business logic.
- **Patterns:** PageHeader, StatCard, RoleBadge, PhaseStatusPill, AuroraBackdrop, GlassPanel.
- **Motion:** presets, providers and `useReducedMotion`.
- **Storybook:** stories for every primitive and pattern covering default, hover, focus, disabled,
  error and loading states in dark, light and high-contrast themes, with automated accessibility
  (axe) checks and visual regression snapshots.

Pull requests touching UI must:

1. Use tokens only — no raw colors or off-grid spacing.
2. Include component tests for semantics and keyboard behavior plus axe checks.
3. Add or update Storybook stories and visual snapshots for affected themes.
4. Verify normal, reduced-motion and Serious Mode behavior (and both 3D/2D where relevant).
5. Update this document when a token or pattern changes, and add an ADR if a principle changes.

## 10. Related documents

- [ADR-0011: Design system, motion, accessibility and Serious Mode](adr/0011-design-system-motion-accessibility.md)
- [Architecture](architecture.md)
- [Phase P5 — Design system and Cloud web](phases/P5-cloud-web.md)
- [Phase P7 — Local web UI (3D Mission Control)](phases/P7-local-web.md)
