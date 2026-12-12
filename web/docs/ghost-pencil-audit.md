> **Superseded (Dec 2026):** levels 21–100 were rebuilt from the plan in `scripts/curate/plan.ts` (ghost column `G`). The boards below describe the earlier layouts; see `docs/levels-v7.md` for the current ones and the README for the ghost rules.

# Ghost Pencil campaign audit

This records the initial Ghost Pencil rollout. See the [current ghost and portal progression](ghost-portal-progression.md) for the expanded campaign.

**Unchanged (79)**. 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 22, 25, 26, 28, 30, 31, 32, 34, 37, 38, 39, 41, 43, 44, 45, 46, 47, 48, 49, 51, 53, 54, 55, 56, 57, 59, 60, 61, 63, 64, 65, 66, 67, 68, 69, 71, 72, 73, 74, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 91, 92, 93, 94, 95, 96, 97, 99.

**Minor modifications (21)**. 20, 21, 23, 24, 27, 29, 33, 35, 36, 40, 42, 50, 52, 58, 62, 70, 75, 76, 90, 98, 100.

**Redesigned (0)**. All revised boards retain their dimensions, pencil counts, portal locations, and existing mechanic counts.

**Portals (77)**. 10, 11, 12, 13, 14, 17, 19, 20, 22, 25, 26, 27, 28, 30, 31, 32, 34, 37, 38, 39, 40, 41, 43, 44, 45, 46, 47, 48, 49, 50, 51, 53, 54, 55, 56, 57, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99, 100.

**Ghost pairs (21)**. 20, 21, 23, 24, 27, 29, 33, 35, 36, 40, 42, 50, 52, 58, 62, 70, 75, 76, 90, 98, 100.

**Both (10)**. 20, 27, 40, 50, 62, 70, 75, 90, 98, 100.

All 100 levels passed exact solvability and campaign compatibility checks. Every level from 20 onward has a functional portal or ghost pair. Thinking scores are solver estimates. Target times are in seconds. Pencil IDs identify the regular match and then its ghost.

| Level | Regular → ghost | Layout adjustment | Thinking | Target |
|---:|---|---|---:|---:|
| 20 | 4 → 3 | Adjusted pencil 4's path | 7.0 → 7.0 | 25 → 25 |
| 21 | 1 → 5 | Kept all pencil positions | 7.2 → 8.3 | 25 → 25 |
| 23 | 4 → 6 | Kept all pencil positions | 7.9 → 9.1 | 25 → 25 |
| 24 | 6 → 5 | Adjusted pencil 5's path | 7.9 → 8.5 | 25 → 25 |
| 27 | 5 → 1 | Kept all pencil positions | 9.8 → 9.7 | 30 → 30 |
| 29 | 7 → 3 | Kept all pencil positions | 9.5 → 9.6 | 30 → 30 |
| 33 | 7 → 3 | Kept all pencil positions | 10.0 → 10.2 | 30 → 30 |
| 35 | 2 → 3 | Kept all pencil positions | 7.1 → 7.5 | 25 → 25 |
| 36 | 0 → 1 | Adjusted pencil 1's path | 11.5 → 11.9 | 30 → 30 |
| 40 | 6 → 2 | Kept all pencil positions | 13.1 → 13.7 | 35 → 35 |
| 42 | 5 → 4 | Kept all pencil positions | 11.6 → 11.8 | 30 → 30 |
| 50 | 2 → 7 | Kept all pencil positions | 16.3 → 16.3 | 40 → 40 |
| 52 | 4 → 6 | Kept all pencil positions | 13.8 → 14.2 | 35 → 35 |
| 58 | 4 → 8 | Adjusted pencil 8's path | 14.7 → 14.7 | 35 → 35 |
| 62 | 6 → 8 | Kept all pencil positions | 14.6 → 15.0 | 40 → 40 |
| 70 | 5 → 4, 6 → 7 | Kept all pencil positions | 16.8 → 17.1 | 45 → 45 |
| 75 | 9 → 5, 4 → 6 | Kept all pencil positions | 16.8 → 17.0 | 45 → 45 |
| 76 | 8 → 3 | Kept all pencil positions | 16.0 → 16.8 | 40 → 40 |
| 90 | 8 → 3, 5 → 9 | Kept all pencil positions | 18.5 → 19.6 | 45 → 50 |
| 98 | 9 → 5, 0 → 10 | Kept all pencil positions | 18.5 → 18.5 | 50 → 50 |
| 100 | 9 → 6 | Kept all pencil positions | 22.0 → 22.1 | 55 → 55 |
