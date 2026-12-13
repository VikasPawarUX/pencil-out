# Pencil Out! · Ten puzzles for review

Open [play.html](play.html) locally in Chrome with WebGL enabled. No server, installation, campaign save or account is needed. Pick a puzzle by name, tap a pencil and try to finish with three hearts. Try both ends on board 3. On boards 7–10, predict where each turn will lead before tapping.

**First pass** — Leave the inspector closed. Note the first move you considered, any route you misread, and whether discovering the key made the rest too easy. Compare the two turns in Hairpin with the reversed order of events in Bank shot and Relay. On Bookends, can you tell why freeing only one lane does not release the pair?

**Second pass** — Open *Inspect paths and dependencies*. Select a move to trace it. Hint marks a safe tip. Play one move advances the solver. Restart resets the board. The inspector uses zero-based IDs, H for head and T for tail. A plus joins prerequisites, a vertical bar separates alternative tips, a dash means clear, and 1000 denotes wood. A ghost includes its owner as a prerequisite. A taped move uses the lower ID and requires both lanes. The dependency list describes the starting position. The move list reflects the current position.

## Review boards

Numbers below are review IDs, independent of campaign positions. Click a title for the screenshot. D is experimental difficulty and Q is a visual selection heuristic. Both use a 100-point scale. States include the solved position and merge equivalent removal orders. Each row gives one safe solution.

|ID|Puzzle|Grid|D|Q|States|Variants accepted|Solution|
|---|---|---|---|---|---|---|---|
|1|[Switchback](screens/1.png)|4×6|41|96|6|135|0H → 1H → 2H → 3H → 4H|
|2|[Two gates](screens/2.png)|5×5|32|94|6|12|0H → 1H → 2H → 3H|
|3|[Choose a tip](screens/3.png)|5×5|20|93|10|12|1H → 2H → 0H → 3H|
|4|[Far shore](screens/4.png)|5×5|31|82|4|12|0H → 1H → 2H|
|5|[Parallel lines](screens/5.png)|6×5|40|95|6|18|0H → 1H → 2H → 4H|
|6|[Afterimage](screens/6.png)|5×5|32|97|6|32|0H → 1H → 2H → 3H|
|7|[Hairpin](screens/7.png)|5×6|51|73|4|3|0H → 1H → 2H|
|8|[Bank shot](screens/8.png)|6×6|66|80|6|12|0H → 1H → 2H → 3H|
|9|[Relay](screens/9.png)|6×6|59|84|8|15|0H → 1H → 2H → 3H → 4H|
|10|[Bookends](screens/10.png)|7×7|88|94|12|84|0H → 1H → 2H → 4H → 5H → 6H → 7H|

## Challenges and dependencies

**1 · Switchback** — Unwind a five-link chain from its exposed end.

`0 ← -` · `1 ← 0` · `2 ← 1` · `3 ← 2` · `4 ← 1+3`

**2 · Two gates** — One key releases two rows. Both rows must clear the column.

`0 ← -` · `1 ← 0` · `2 ← 0` · `3 ← 1+2`

**3 · Choose a tip** — Choose which end to free. Either gate opens the same pencil.

`0 ← -` · `1 ← -` · `2 ← 1|0` · `3 ← 2`

**4 · Far shore** — Clear the far side to open the portal route.

`0 ← -` · `1 ← 0` · `2 ← 1`

**5 · Parallel lines** — One obstruction on each lane. The taped pair must leave together.

`0 ← -` · `1 ← -` · `2 ← 0` · `3 ← 1` · `4 ← 2+3`

**6 · Afterimage** — Wake the ghost and clear its lane to release a third pencil.

`0 ← -` · `1 ← -` · `2 ← 0+1` · `3 ← 2`

**7 · Hairpin** — Follow two turns to the gate on the upper row.

`0 ← -` · `1 ← 0` · `2 ← 0+1`

**8 · Bank shot** — Turn into a portal, then clear its remote exit.

`0 ← -` · `1 ← 0` · `2 ← 0+1` · `3 ← 1`

**9 · Relay** — Wake the pencil, then look past the portal for the turn.

`0 ← -` · `1 ← -` · `2 ← 0+1` · `3 ← 2` · `4 ← 2`

**10 · Bookends** — Two gates, a linked pair, a sleeping mirror route and a blocked reverse tip.

`0 ← -` · `1 ← -` · `2 ← 0` · `3 ← 1` · `4 ← 2+3` · `5 ← 2+3+4` · `6 ← 2+3|1000` · `7 ← 5`

## Architecture and movement

The shipped web curator in scripts/curate uses hand-authored recipes and constrained candidate growth with solver, blocker, composition and difficulty checks. Other generators include reverse construction. The existing system already checks solvability during construction. Its main limitation for this task is that a good score and a solvable route can still leave the intended interaction optional. Mechanic counts alone cannot establish that removing a feature changes the puzzle. A static blocker graph also cannot describe every route after a portal closes.

The Flutter grid, IDs, masks, pencil segments, existing two-way portal rule, character art and heart rules remain useful. The new Dart Puzzle.simulateMove works on a copy. Tap commits its result. Legal moves, solver, hints and review export use the same member traversal. The review renderer consumes exported outcomes without its own collision solver. Production Flutter retains its existing flight renderer. The separate web game's rules were not rewritten.

* Move the tip one cell, vacate the tail and follow the same path with each segment. Mask gaps remain traversable until the enclosing grid boundary, as in the original. A successful path includes tail clearance. On failure the recorded trajectory can extend beyond the first collision for diagnosis. Actual footprints stop at the last safe step.
* Enter the rubber cell, then turn 90 degrees at its center. Slash swaps right with up and left with down. Backslash swaps right with down and left with up. The rubber stays in place. The preview uses the original rubber mesh and impact deformation, a diagonal cue, a short impact sound and a rounded centerline for visual turns.
* A move uses at most one open portal pair in either direction. It retains its heading, checks the exit route and closes the pair only on success. A blocked exit rebounds before entry. The preview compresses the body at the two mouths. Taped paths cannot meet either special routing element. Both lanes must clear together.
* A sleeping ghost occupies space. Tapping it costs nothing. Removing its owner wakes it. A blocked attempt retains the pieces and open portals and costs one heart per action. A repeated body, heading, tip and traversal state rejects the route, with a separate board-sized step cap. Reflected routes check for contact with the moving body. Legacy boards retain their original self-crossing rules.
* Without open portals, removing a group can only remove obstacles or activate a ghost. The solver clears independent waves. One-use portals break this property. Search memoizes remaining IDs and open pairs, and hints filter for a winning continuation before ranking unlocks. The review graph enumerates every available tip and atomic group. Hearts are separate because failed attempts never change the layout. No successful edge in the 68 reachable review states led to a dead end. This guarantee excludes spending all hearts on mistakes.

## Rubber compatibility

Only straight, unlinked pencils can bounce. Either tip of a straight double-headed pencil can bounce. A straight ghost can bounce after activation. Any bend anywhere in a pencil rules out rubber contact.

Reverse construction checks every partial placement against the full portal layout before solving the predecessor. Final validation traces each incompatible pencil end with all portals closed and then with each pair open in isolation. A move can use one portal, so these routes cover every possible first transit after other pairs close. Traces continue past removable blockers and include dormant ghosts. The union of the starting cells and the tip route covers the full swept grid body, including portal arrival. This check deliberately rejects a potential rubber path even if a blocker currently hides it. The forward simulator blocks unsupported contact without turning the pencil, and the review inspector identifies the route checks.

The refreshed workshop still has four rubber boards and three combined portal and rubber boards. Hairpin retains its two turns, Bank Shot retains its bounce before the portal, Relay retains its bounce after the portal, and Bookends retains all six mechanics. The four boards retain curved pencils on separate routes. The difficulty estimates for boards 7 through 10 changed from 52, 69, 62 and 88 to 51, 66, 59 and 88.

## Generation and scoring

Each plan supplies a dependency expression, challenge, dimensions, prop locations, directed lane anchors and an intended removal order. The search adds pieces or pairs in reverse, varies segment shapes, restores the required portal, and checks the forward successor including live IDs, hearts, open portals and ghost activations. It backtracks within a 400-node budget per plan. Geometry comes from the same immutable arrangement on both sides. This pilot uses small rectangular templates with at most one portal pair and single-digit coordinates. A general placement search over larger shapes and multiple pairs remains future work.

The search made 1,339 placement attempts and finished 602 layouts. It rejected 319 overlaps, 249 dependency mismatches, 31 incompatible rubber placements, 18 layouts without meaningful mechanics, and 7 incorrect predecessors. The 335 accepted variants span ten templates. The generator selects the highest Q per template. [Search totals](search.json)

The evaluator removes each rubber, portal, block, ghost lock and double-ended option separately and compares the initial requirements. Taped pairs require distinct lane requirements. The solver also checks use of portal and bounce routes. See counterfactuals in [experiments.json](experiments.json). These tests detect structural changes but cannot prove that each decision feels meaningful. No duplicate reflection/rotation geometry signatures or labeled graph fingerprints appeared among the ten winners. Fingerprints are approximate. Boards 8 and 9 intentionally compare a bounce before versus after teleportation.

D combines normalized dependency depth and branching (25%), route and mechanic interactions (25%), travel and turns (20%), scarcity of available moves (15%), alternative directions and converging or distant requirements (10%), and capped occupancy (5%). Q favors occupancy near 55%, a few bends and fewer immediately open moves. Both depend on heuristics and one chosen solution. Early score inversions and the compressed upper range need human calibration. The pilot does not measure visual recognition, device-scale readability or enjoyment.

## Existing campaign

All 100 originals remain installed and solvable. No level has been selected for permanent retention or replacement yet. [Original audit](original-audit.json) lists per-board IDs, prerequisites in ID-list order, mechanics, sizes, options, metrics and a solution. These results sample a safe route per original board, without an exhaustive trap audit. [Progression](progression.json) records the proposed schedule and discrepancies.

|Feature|First now|Proposed first|Boards now|
|---|---|---|---|
|Double tip|3|3|72|
|Wood|6|6|62|
|Portal|10|9|78|
|Tape|15|12|48|
|Ghost|20|15|38|
|Rubber|None|20|0|

Levels 15 and 16 lack both a portal and a ghost. Among levels 21–100, 26 contain both, above the requested minimum of 20 by presence. Relevance still needs review. The new distribution check enforces the numerical rules. Spacing, recurring combinations and the finale still need curation.

|Original levels|Difficulty range|Mean|
|---|---|---|
|1–10|8–54|35.1|
|11–20|29–72|47.1|
|21–30|42–74|59.5|
|31–40|38–69|60.1|
|41–50|52–78|64.6|
|51–60|32–78|62.0|
|61–70|64–83|70.9|
|71–80|57–84|71.5|
|81–90|65–83|73.1|
|91–100|71–83|78.4|

## Verification and release boundary

* 137 Flutter tests passed, including all original levels, both turns, double tips, portal ordering, ghost occupancy, pairs, cycles, body contact, schedule checks, repeatable generation and safe hints. The changed Dart files passed static analysis. The original web suite passed 125 baseline tests.
* Headless Chrome rendered ten board screenshots and ran 43 solution moves plus blocked attempts with sampled animation frames. This was an automated smoke test. Human playtesting, real-time motion and sound review, phone and tablet frame measurements and translation review are outstanding.
* Detailed footprints are skipped during solver scans. Full state enumeration is offline and can grow exponentially. Keep it out of mobile startup. The preview includes original web art and 20 draft rubber translations in [tutorials.json](tutorials.json). Production tutorials, ads, hints, audio, timers, star ratings, zoom settings and saves were left alone. Native rubber flight animation and tutorial wiring still need integration before any campaign switch.
* Saves key stars by level number and derive unlocks from contiguous wins. Before changing layouts, preserve the old save and unlocked frontier, introduce a catalog version and stable layout hashes, carry over stars for identical layouts, and keep earned legacy stars visible for changed boards. Store new results separately and honor previous unlocks independently. Retain settings, hint balances and seen tutorials, with a new rubber tutorial flag. Use a reversible, idempotent migration and test rollback before shipping.
* The two original catalogs in [backup](backup/) match their sources byte for byte. No APK or IPA was created. After review, refine the templates, verify native rendering and tune scoring before expanding the search or replacing any levels.

Run `dart tool/review_levels.dart` from the Flutter root to reproduce the [fixed experimental catalog](levels-v8-review.json) and audit data. Run `node tool/build_review.mjs` with the sibling web checkout, its installed dependencies and Chrome to regenerate the offline preview and screenshots. Run `flutter test --no-pub` for regression coverage.
