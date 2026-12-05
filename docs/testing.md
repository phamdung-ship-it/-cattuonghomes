# Testing

The check layers of this repo: what exists, what is still owed.

| Layer | Here | State |
|---|---|---|
| Types | `npm run typecheck` (strict) | in place |
| Design lint | `npm run check:design`; old violations in `scripts/design-debt.txt`, which only shrinks | green; debt 23/11: 57 unpaged lists, 0 lists without row actions, 3 hand-built tables, 2 browser time pickers |
| API tests | `apps/api` vitest e2e, forks capped at 2 | 273 tests |
| Design review by role | `/design-review` | not run yet |

## Known design gaps (from user testing, 23/11)
- Personal desk built 23/11: `DESK` in `apps/web/src/lib/modules.tsx` owns home and every «của tôi» screen; `check:design` fails if a subsystem menu lists one again.
- Row actions done 23/11: every list that opens a record on row click carries its next step, edit and delete on the row, or a `read only:` note saying why not.
