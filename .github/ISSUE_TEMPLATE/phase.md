---
name: Phase
about: Template for a Conductor phase issue (normally created by scripts/create-issues.sh)
title: '[Pn] '
labels: ['phase', 'status:free']
---

## Goal

<one paragraph>

## Depends on

- Blocked by #<issue> (P?)

## Subphases

- [ ] Pn.1 <title>
- [ ] Pn.2 <title>

## Details

See `docs/phases/Pn-<slug>.md` for full tasks, interfaces, tests, acceptance criteria and the definition of done.

## Definition of done

- [ ] All subphases checked, each with unit tests
- [ ] lint, typecheck, tests, coverage gate and CI green
- [ ] Architecture rules (layer boundaries) pass
- [ ] Docs and ADRs updated
- [ ] PR merged, `lock.txt` row set to DONE, issue closed
