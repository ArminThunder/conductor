## Summary

<!-- What changed and why. Keep it short and concrete. -->

## Phase and issue

- Phase: P?
- Closes #<issue>

## Checklist

- [ ] Tests were written first and cover the new behaviour
- [ ] `pnpm lint` passes (including architecture boundaries)
- [ ] `pnpm format:check` passes
- [ ] `pnpm typecheck` passes
- [ ] `pnpm test:coverage` passes the coverage gate
- [ ] `pnpm deps:check` passes (no cycles or layer violations)
- [ ] `pnpm build` passes
- [ ] Docs/ADRs updated; no secrets or real API keys included
- [ ] Subphase checkboxes ticked on the phase issue; `lock.txt` heartbeat pushed
