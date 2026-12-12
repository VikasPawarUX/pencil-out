# Pencil Out!

A cute, character-based escape puzzle for Poki: Three.js + TypeScript + Vite. Every puzzle piece is a little jelly creature that crawls off the board the way it faces. All geometry, faces, textures and scenery are generated in code, all sound is synthesised with Web Audio, and there are no external assets.

## Characters

- **One mesh per body:** each creature is a single swept surface along the original arrow path. It has a rounded tail and swells into a rounded head at the old arrowhead position, so there is no seam (`src/render/creatureGeometry.ts`).
- **Faces:** a procedural face atlas holds every variant and expression: neutral, glance left/right, blink, happy, worried. Each creature draws its face as one quad on its head, rotated so the eyes look along the travel direction (`src/render/characters.ts`).
- **Looks follow colour:** each creature's look comes from the palette colour the generator already assigns, so characters are deterministic.
  - Blue: smiley.
  - Yellow: rosy cheeks.
  - Pink: round ears.
  - Green: spots.
  - Purple: stripes and little pointed ears.
  - Orange: floppy ears.
  - Cyan: light face patch and tuft.
  - Red: antennae.
- **Idle life:** blinking, glances and breathing change height only, never the footprint or collisions. Idle frames render at about 30 fps.
- **Movement:** escaping creatures turn happy and crawl along their own path. Blocked ones turn worried, squash on contact and slide back.
- **Environments:** seven illustrated environments, drawn on a 2D canvas behind the transparent WebGL canvas, change every 10 levels: Garden, Desert, Lavender, Snow, Autumn, Tropical, Underwater (`src/render/environment.ts`).

## Commands

```bash
npm install
npm run dev        # dev server with debug panel (http://localhost:5173)
npm test           # validates the first 1,000 levels + core rules
npm run build      # production build in dist/ (debug code stripped)
npm run stats      # difficulty per level band, e.g. npm run stats -- 1 300 (add 1 for generator v1)
npm run validate   # batch validation report, default levels 1-1000
```

**Debug mode** is part of the dev server only (`npm run dev`, then open the local URL it prints): the panel appears at the bottom left. It never ships: `main.ts` loads it behind `import.meta.env.DEV`, and the `forbid-debug-in-build` plugin in `vite.config.ts` fails any production build that still contains debug code. Dev URL options: `?level=50` jumps to a level, `?nodebug` hides the panel. Debug panel: type a level number and press Enter (or Go), `b`/`n` keys for previous/next, full level metrics (version, seed, fingerprint, profile, structure, openings, depth, moves per step, forced moves, score, the stars the current hearts would earn and the tracked play time, attempts, solvability, straight/curved counts and curved %, shape families, total bends, pencils per direction, dominant-direction %, shape and direction diversity scores, the level's featured shape and direction, and validation status), **Deps** (dependency lines; labels show id, removal wave and blockers, green = free), **Free** (highlight only the moves available now), mechanic checkboxes (turn double-headed pencils, rubbers or taped pairs off and regenerate; dev only), counts of regular, double-headed, rubber and taped elements, escape moves now and at the start, trap ends, blocking rubbers, linked tapes and any mechanic notes, **Solve** (auto-play via the hint solver) and **Validate** (batch report for levels 1–N, also in `window.batchReport`: solvability, duplicates, spikes, shape/direction rule failures, all-straight levels, mechanic counts and errors, shape mix, neighbours sharing a size, lead shape, lead direction or structure, and per-profile curved %, families, directions and dominant %; `npm run validate` fails on rule failures too). On startup it also checks that this browser reproduces levels 1–150 exactly as recorded in `tests/golden.json`.

## Architecture

### Maze playtest

Open `http://127.0.0.1:5173/?maze=1&nodebug` on the Vite dev server. Change the number to jump to any of the ten v7 boards, or advance normally through the results card. Omit `nodebug` to inspect paths, blockers, sightlines, the silhouette, and the recorded solution, or to export a board as JSON. The playtest has its own save and uses regular pencils.

Run `npx vite-node scripts/generate-maze-playtest.ts` to regenerate the ten boards offline. The script prints generation timings and writes the pack after every board passes. The search builds the dependency graph in reverse placement order, then reconstructs and checks it from the final geometry. The browser loads the resulting paths directly.

### Interaction playtest

Open `http://127.0.0.1:5173/?interactions=1&nodebug` on the Vite dev server for the 15 authored boards. This playtest uses the original pencils on the notebook board and has its own save. Double-sided pencils debut on Level 3, erasers on Level 5, tape on Level 9, and paired holes on Level 12. Level 15 combines all four mechanics. Each escape uses at most one passage. Taped pairs stay connected and travel over the holes.

Each level sets its own `width` and `height`. An optional `boardMask` has one string per row from top to bottom, with `#` for paper and `.` for a cutout. The playtest trims unused perimeter rows and columns at load time. Every pencil cell, eraser cell, and tunnel endpoint must start on paper. Pencils can cross cutouts during a move, and pieces beyond a cutout still block the path. A pencil that enters a tunnel keeps the direction of its leading tip when it emerges. Level 10 demonstrates an L-shaped mask and Level 15 uses a shaped board with all four mechanics.

### One-use holes prototype

Open `http://127.0.0.1:5173/?holes=1` on the Vite dev server to try the one-use hole examples on a separate save. A hole is taped shut once one pencil has dropped through it. Taped pairs leave together along regular lanes.

That makes order matter: a successful move can now lose the board. The game does not end the level when that happens. The player keeps going and may notice the mistake themselves. After every move the game runs an exact search (`core/holeRules.ts`). At a real dead end (pencils left, none can move) there is no screen: a soft fail sound plays and the restart button keeps giving a gentle nudge (it tips a few degrees each way while growing a touch, like its hover, then rests) until the player restarts. Asking for a hint once the board can no longer be won starts the same nudge, free of charge. Otherwise hints only suggest moves that keep the board finishable.

All holes look the same (neutral reinforcement rings, no colours or marks). A faint dotted pencil line, gently bowed, joins the two holes of each pair without showing a direction. Holes work both ways (`twoWayHoles`): whichever hole of a pair a pencil reaches first takes it in and sends it out of the other, keeping its direction. Using either hole tapes up the whole pair. A used hole is covered by a single flat, subtle see-through cross of tape that hides the ring completely, and its line fades away. Hole depth comes from a soft shadow inside the hole, not one under the ring.

The four boards are the solver-checked examples E8, V1, V2 and V3 from `research/examples.ts`:

| Level | Board | What it teaches |
|---|---|---|
| 1 | E8 | Holes close, with no traps |
| 2 | V1 | Sending B through first loses |
| 3 | V2 | Leaving by the double's free left end loses |
| 4 | V3 | Only A may use the hole |

| Responsibility | File |
|---|---|
| Game manager (flow, hearts, hints, ads, transitions) | `src/game/gameManager.ts` |
| Puzzle state (pure logic, used by tests) | `src/game/puzzleState.ts` |
| Input manager (grid-based tap picking) | `src/game/inputManager.ts` |
| Seeded RNG (Mulberry32 + FNV/murmur hash) | `src/core/rng.ts` |
| Grid & collision rules | `src/core/grid.ts` |
| Independent solver (step-by-step snake simulation) | `src/core/solver.ts` |
| Difficulty manager | `src/core/difficulty.ts` |
| Level generator v4 dispatch; classic v3 board (v2 + mandatory shape and direction variety) | `src/core/generator.ts` |
| Special mechanics pass (v4): double-headed pencils, rubbers, taped pairs; milestones, tutorials | `src/core/mechanics.ts` |
| Shared move rules (tips, rays, rubbers, taped groups) used by gameplay, solver, analysis and hints | `src/core/moves.ts` |
| Pencil shape families and board composition (straight, L, J, U, S, zigzag, multi-bend) | `src/core/shapes.ts` |
| Level generator v2 (frozen, for players pinned to it) | `src/core/generatorV2.ts` |
| Level generator v1 (frozen, for players pinned to it) | `src/core/generatorV1.ts` |
| Puzzle analysis & difficulty score | `src/core/analysis.ts` |
| Difficulty profiles, level plan | `src/config.ts` |
| Batch validator (dev only) | `src/debug/batchValidate.ts` |
| Tutorial levels 1–3 and the mechanic introductions | `src/core/tutorialLevels.ts` |
| Creature geometry (swept body, rounded head + tail) | `src/render/creatureGeometry.ts` |
| Creature family: faces, skins, ears | `src/render/characters.ts` |
| Creature view (face placement, idle life, expressions; second face on double-headed pencils) | `src/render/creatureView.ts` |
| Rubber and masking-tape views, bump and pulse animations | `src/render/specialViews.ts` |
| Environment backdrops | `src/render/environment.ts` |
| Animation controller (crawl-out, bump, wobble, hint, drop-in) | `src/render/animationController.ts` |
| Board renderer (light tray + instanced checkerboard) | `src/render/boardRenderer.ts` |
| Camera controller (fixed ortho, auto-framing) | `src/render/cameraController.ts` |
| Scene, lighting, adaptive quality | `src/render/sceneManager.ts` |
| Audio manager | `src/audio/audioManager.ts` |
| UI manager, confetti | `src/ui/` |
| Save manager (LocalStorage, versioned) | `src/save/saveManager.ts` |
| Poki SDK wrapper + dev fallback | `src/platform/poki.ts` |
| Debug tools (dev only) | `src/debug/debug.ts` |

`src/core` has no Three.js or DOM dependencies.

## Rules

An arrow escapes by sliding along its own body path and then straight on in the direction of its head. It escapes only if the straight ray from its head to the board edge holds no other arrow. A blocked arrow slides up to the obstruction, bumps it, returns to its start and costs one heart (three per level). The renderer does the same thing: the body is a cross-section swept along an extended centreline, and an animation only moves the swept window forward along that curve.

### Special mechanics (generator v4)

- **Double-headed pencils:** sharpened at both ends, with a face on each. Tap near a tip to move that way; each tip has its own escape direction. A blocked tip bumps, returns and costs one heart; the other end stays available. Straight and curved, at least 4 cells long with the tips at least 3 cells apart (`DOUBLE_MIN_CELLS`, `DOUBLE_MIN_TIP_GAP`), so the two faces never sit close together.
- **Rubbers:** fixed pink-and-blue eraser walls (1×1, 2×1, 1×2 or 2×2). They never move and have no face. Running into one costs a heart and the pencil returns; tapping one only gives it a squish (no heart). A level is won when every pencil is gone, rubbers or not. Each rubber is placed in front of a tip of a double-headed pencil (within three cells; failing that, anywhere along the tip's path), so it always decides which end must be used, and never sits in the only way out of any pencil.
- **Taped pairs:** exactly two plain pencils pointing the same way, joined by masking tape mid-body. Tapping either moves both; both paths must be clear (the partner does not count as clear). A failed try costs one heart and both return.
- All rules live in `core/moves.ts` and are used by gameplay, the solver, analysis, hints and the generator. Moves only ever remove pencils, so a level that is solvable stays solvable after any legal move: there are no dead ends.
- **Progression** (`MECHANIC_MILESTONES` in `config.ts`): 1–10 classic; 11 introduces double-headed pencils (12–15 explore them), 16 rubbers (17–20), 21 taped pairs (22–25); 26–35 combine up to two; 36+ any. About 30% of levels stay classic, and each exploring stretch has a classic breather. `MECHANIC_AMOUNTS` sets how many of each by board size. Tutorials show the tip text once per mechanic (`seenMechanics` in the save). Every tutorial hand uses the hint gesture: a tap with a ripple ring, then chevrons out of the tip the pencil will leave by.
- **Generation:** v4 takes the classic v3 board for the level and adds the planned mechanics deliberately (taped pairs first, then rubbers, then double-headed pencils), scoring placements on what they add (trap ends, linked pairs, blocking rubbers) and, on hard boards, penalising any that open the puzzle up. Every candidate must stay solvable and keep the shape and direction rules. A mechanic with no valid place is recorded in `level.mechanicNotes`; if no variant passes, the plain classic board is used (4 of levels 1–1000, all past level 400). Levels that introduce or explore a mechanic always have it.
- **Hints** highlight a specific free tip of a double-headed pencil, or both pencils and the tape of a pair; they never point at a rubber or a blocked move.

## Curated levels 1–100 (generator v7)

The game has exactly 100 levels (`LEVEL_COUNT` in `config.ts`): fixed, solver-checked boards (`src/levels/curatedLevels.json`, loaded by `src/levels/curated.ts`). The win card on level 100 reads "All 100 Levels Complete!" and offers no Next button. Saves past 100 open level 100, and their records are kept. The older generators remain only so players keep the layouts of levels they already reached, and the debug validator and determinism check cover levels 1–100. Every board is drawn as text, with its numbers, in [docs/levels-v7.md](docs/levels-v7.md).

- **The plan** (`scripts/curate/plan.ts`) has one row per level: its idea, board size and shape (rect, L, T, U, plus, stairs, notch, H, diamond; cut-outs always touch the edge, never a gap inside the board), pencil count, how many double-headed pencils, rubbers, taped pairs and hole pairs it has, the decisions it needs, a thinking target, and its **focus**: the interactions the level is about.
  - Teaching levels are hand-made: tapping and waiting on 1–2, double-headed pencils on 3, rubbers on 6, holes on 10 (`src/levels/holeTutorial.ts`) and taped pencils on 15. No mechanic appears before its teaching level. The levels after each one explore it with the mechanics already known, and from 16 all four are in play.
  - Difficulty comes from interactions, not size: boards stay within 64 cells (5×5 up to 8×8), pencils are at most 4 cells long, and no level has more than 12 pencils.
  - Levels ending in 5 (from 25) are breathers; 30, 50, 75 and 100 are showcases.
- **Interactions** (`Interaction` in `src/core/levelCheck.ts`) are seen on a mistake-free way through the level:
  - DR: a rubber holds up one end of a double-headed pencil;
  - DD: one double-headed pencil waits for another;
  - DX: a clear end of a double-headed pencil would lose the level;
  - HR: a pencil aimed at a rubber escapes through a hole in front of it;
  - HD: a double-headed pencil leaves through a hole;
  - HE: a pencil reaches a hole whose far side is blocked;
  - HX: a clear move would use up a hole another pencil needs;
  - HT: a taped pair blocks a portal route, is bypassed by one, or waits for a portal traveller;
  - TD: a taped pair and a double-headed pencil hold each other up;
  - TT: one taped pair waits for another;
  - TP: one pencil of a pair is clear and its partner is not;
  - XL: blocked pencils that look clear are common;
  - GD: a ghost's way out is clear, but its match is still stuck behind other pencils;
  - GB: a locked ghost stands in another pencil's way;
  - GG: a match waits for another, still locked, ghost (ghosts chained);
  - GH: a ghost leaves through a hole;
  - GX: a clear move would use up a hole a ghost needs;
  - GT: a ghost pair and a taped pair hold each other up;
  - DG: a ghost pair and a double-headed pencil hold each other up.

  Every level must show its focus interactions. On a board with two or more mechanics, each mechanic must change another's escape: a level fails if any of them is just decoration.
- **Holes** on curated levels are one-use and two-way (`oneUseHoles`, `twoWayHoles`). Both endpoints must stay outside the full escape path of every taped pencil, including cells currently hidden behind blockers. From level 41, most hole levels have positions where a clear move would lose the level. At a dead end the restart button keeps popping; there is no extra screen.
- The [tape and portal audit](docs/tape-portal-audit.md) records the original conflicts, layout changes, and revised times for all 40 affected boards.
- **Ghost pencils** debut on Level 20. A matching pair shares a color and matching tiny stars. The translucent pencil occupies its cells until its regular match escapes, then becomes solid and movable. Levels 20–100 require a working portal pair or a meaningful ghost pair. Level 20 is kept exactly as authored; levels 21–100 are built from the plan, whose `G` column gives each level's ghost pairs. A ghost is never decoration: on a mistake-free way through the level it must either wait while its match is stuck (GD) or block another pencil while it is locked (GB), and on a board with other mechanics the pair must work with one of them (DG, GT, GH, GX or GG). A level with two ghosts chains them (GG) or ties them to doubles (DG). Rebuild from 21 (`run.ts 21 100 500`) so Level 20 stays untouched.
- **The exact checker** (`src/core/levelCheck.ts`) visits every position reachable by legal moves (pencils left plus holes still open). It finds whether the level can be won, which clear moves lose, how many winning orders there are, and whether every element matters. Its **thinking** score is the expected effort of finding a good move at each step of a random mistake-free playthrough. That effort is `log2(1 + confusers / safe moves)`, where confusers are wrong targets, with extra weight for blocked pencils that look clear, clear moves that lose, and pencils saved only by a hole.
- **Curation** (`scripts/curate/curate.ts`) grows candidate boards for each row one pencil at a time. Each step keeps the best of 14 or more proposals that leave the board winnable. Every finished board then has to pass these gates:
  - it can be won;
  - its contents match the row exactly;
  - every hole is used on some winning path;
  - every rubber blocks something or is the reason a hole is needed;
  - every double-headed pencil has ends that lead to different outcomes;
  - every taped pair has a position where one partner holds the other up;
  - on average no more than 45–62% of targets are good moves (no tapping at random);
  - the opening is never a wall of free moves;
  - levels that call for decisions have enough losing positions;
  - the focus interactions are present and every mechanic is linked to another.

  Before portals (levels 4–9), and on the hand-edited Level 18, a board must also be a real chain: at most 6–10 winning move orders (`EARLY_ORDER_CAP` in the plan). Without holes no clear move can lose, so the order is where the thinking is. Level 21 is capped at 4 orders and Level 79 at 300.
  Thirteen levels that an audit found too open (26, 27, 33, 34, 38, 50, 53, 56, 61, 75, 79, 83 and 99; `TIGHT_LEVELS` in the plan) must have no loose pencil (one with a clear path from the start that holds nobody back and isn't part of a ghost or taped pair), and at most 40% of their pencils may have a clear path at the start.
  Of the boards that pass, the one closest to the thinking target wins, with ties going to the more interesting board.
- **Rebuild:** `npx vite-node scripts/curate/run.ts [from] [to] [candidates]` rebuilds a range into `scripts/curate/out/` and merges everything into the shipped JSON. Then run `npx vite-node scripts/curate/report.ts` and `UPDATE_GOLDEN=1 npx vitest run tests/levels.test.ts -t golden`. `tests/curatedLevels.test.ts` re-checks every level exactly: geometry, winnability, gates, a full play-through in `PuzzleState`, mechanic order, interactions, compact sizes, difficulty steps (no level more than 35% harder than the hardest of the four before it), breathers, variety, and that no level carries a time goal.
- **Saves:** save version 7 adds `v6UpTo`. Players who already reached levels on v6 keep those layouts, and the curated levels start after them. When several tips are unseen, the newest mechanic's tip comes first, so a level that introduces a mechanic leads with it.
- **Testing in the browser (dev):** `?curated=N` plays the normal game from level N on its own save (`pencilout.curated-playtest`). The debug panel shows the level's idea and how many safe moves are left.

## Deterministic generation

- Seed = `hash(GLOBAL_SEED | GENERATOR_VERSION | level | attempt)`. There is no `Math.random`, no time and no device data. Generation code uses only integer maths and `+ - * /` (no transcendental functions), so results are bit-identical across JS engines.
- **Reverse construction:** a pencil is only placed if the ray in front of its head is clear of every pencil placed before it, so reversing the placement order is always a valid solution (no circular waits are possible).
- **Dependencies on purpose (v2):** every candidate placement is scored against the live dependency graph: closing free pencils, lengthening the longest chain, adding a second blocker, unlocking several pencils at once, or holding back a large share of the board. The level's planned structure (open, single, chain, branching, multi, bottleneck, mixed) sets the weights. Candidate heads are aimed into free pencils' paths, and pencils that face straight off the edge (which can never be blocked) are discouraged.
- **Closing passes:** surplus openings are closed by growing an existing pencil's tail into a free pencil's path, by turning an edge-facing pencil round, or by dropping a free pencil whose blockees stay blocked. Each step is cycle-checked or re-solved, so solvability never depends on luck.
- **Evaluation:** `analyzePuzzle` simulates the whole solution and records the moves available at every step, dependency depth, forced moves, multiple blockers, the largest single unlock and hidden bottlenecks. The difficulty score is led by depth, forced moves and scarce openings; size and shape count for less. Each candidate is scored against its profile in `DIFFICULTY_PROFILES` (openings, depth, fill, forced share, no balloon of open moves mid-solve, no pure one-way corridors). The best of up to `MAX_ATTEMPTS` seeded attempts is kept. If none passes the hard rules, the v1 layout for that level is used; this never happens in levels 1–1000.
- **Progression:** `LEVEL_PLAN` maps level ranges to profiles and structures. The first `RAMP_IN_LEVELS` levels of a harder range stay on the previous profile under extra pressure, every ninth level from 13 on is a breather (one profile easier), and every `MASTER_EASE_EVERY`th level past 100 eases to expert. Board sizes still come from `core/difficulty.ts`.
- **Shape and direction variety (v3):** every pencil is classified as straight, L, J, U, S, zigzag or multi-bend (`core/shapes.ts`). `SHAPE_PROFILES` in `config.ts` sets per profile the curved share (easy 60%, medium 70%, hard 80%, expert 85%, master 90%, rounded to whole pencils), the minimum number of shape families, and which families appear: L and J early, U and S from medium, zigzag and multi-bend from hard. Candidates are grown from shape templates (heads always end in a straight run of at least two cells, so the escape direction is never ambiguous) or freely, and scored for curves, new families, direction balance and a snug fit against neighbours. Repair passes bend straight pencils and turn pencils round to fix the direction spread, each kept only if the board stays solvable and gains no opening. `DIRECTION_RULES`: boards of 6+ pencils need 3+ directions with none above 50%; smaller boards need 2. `diversityIssues` rejects any board that misses a rule, and the result is stored as `level.validation`. Only the hand-made tutorials 1–3 may be all straight.
- **Neighbouring levels (v3):** `noRepeatIndex` rotates each level's board proportions (±1 around the tier size), planned structure, featured shape family and featured direction, so two levels in a row never share them. The featured family and direction are preferred while building and when choosing between attempts.
- **Fallback (v3):** if none of the normal attempts (20, plus up to 10 more for boards still off target) passes, extra attempts and then relaxed attempts without the difficulty-closing passes are tried, all still held to every variety rule. Only then is the v2 layout repaired and used, with any rule it still misses recorded in `level.validation`. In levels 1–1000 every level passes on a normal attempt.
- **Stars and the HUD:** there is no clock on screen. Players take as long as they need, and stars are only the hearts left when the level is cleared (3 hearts: 3 stars, 2: 2, 1: 1; losing the last heart fails the level). Hints never affect stars. Play time is still tracked in the background (only while the level is interactive) and shown on the win card as the completion time, next to the hearts left; it never affects stars or score. The win card's title is a short cheer picked at random from 12 (Great!, Amazing!, Brilliant!, Well Done!, Fantastic!, Excellent!, Awesome!, Superb!, Nice Work!, Great Job!, Wonderful!, Impressive!; translated in all 20 languages, `ui/cheers.ts`), never the same twice in a row; the last level keeps its "All N Levels Complete!" title. The level badge stays visible behind the card (screen readers also hear "Level N Complete") and leaves when the card closes. The win card keeps the same star reveal, sounds and confetti; "New Personal Best!" appears when a replay earns more stars than before. The save keeps each level's best stars and never lowers them, plus the fastest clear time. HUD: the level note is centred with the three hearts under it, the pause button sits on the right, and restart and hint stay at the bottom.
- **Early progression (v6):** levels 4–10 mix converging paths, group unlocks and a single-opening puzzle. Level 11 still teaches double-headed pencils before the follow-up challenges on levels 12–15. Level 14 is a classic breather. `tests/golden.json` records the current layouts, and `tests/golden-v5.json` records the layouts retained for levels already reached on v5.
- **Strategy progression (v5):** levels 31–42 alternate a single opening, several dependencies to resolve, and a move that unlocks a group. Selected taped pairs have distinct blockers at both tips. The boards build toward deeper dependencies across three groups, with level 40 as a shorter breather. Saves from the v4 era get `v4UpTo` set to the furthest level reached and keep their original layouts.
- **Versioning (v4):** `tests/golden-v4.json` stores v4 fingerprints for levels 1–1000 and `tests/golden-v3.json` the classic v3 set. V4 uses the v3 boards as its base. Saves from the v3 era get `v3UpTo` set to the furthest level reached and keep their original layouts.
- **Versioning (earlier):** before v4, `tests/golden.json` stored v3 fingerprints for levels 1–1000, and `tests/golden-v2.json` and `tests/golden-v1.json` the released v2 and v1 sets; tests fail if any changes. Saves from before v2 get `legacyUpTo` set to the furthest level the player had reached, and those levels keep their v1 layouts. Saves from the v2 era (save version 2) get `v2UpTo` the same way, and those levels keep their v2 layouts; only levels beyond it use v3. To ship a new level set on purpose, bump `GENERATOR_VERSION`, keep the old generator reachable for pinned players, and run `UPDATE_GOLDEN=1 npm test`.

## Poki

The SDK (`https://game-cdn.poki.com/scripts/v2/poki-sdk.js`) is injected at runtime. If it fails to load (offline or ad blocker), no-op stubs keep the game fully playable, and rewarded ads are simulated in development.

- **No interstitial (commercial) breaks:** nothing plays between levels or on Try Again.
- **Hints:** a new player starts with 10 (`START_HINTS`); the balance carries over between levels and sessions, and existing saves keep theirs. After 5 seconds without a move (`HINT_IDLE_SECONDS`, counted only while the level is playable) the hint badge gives the same gentle nudge as the stuck restart button, until the player does anything; it stays still while a hint or tutorial hand is showing or the board is stuck.
- **Rewarded breaks, for hints only:** when the hint balance is 0, tapping Hint offers an ad that grants 5 hints once it completes. There is no other rewarded ad (the old +1-heart continue was removed).
- **During ads:** audio is suspended and gameplay events stop.
- **Gameplay events:** `gameplayStart` fires on the first move; `gameplayStop` fires on pause, completion and failure.

## Version number

The version shown at the bottom of Settings comes from `version.json`. That file holds
the version the **next** `npm run build` will carry: each successful build stamps it into
the game, then bumps it by 0.01 (1.01 → 1.02 → …). The dev server shows the same number.

## Languages

Translation strings live in `src/i18n/strings.ts` (20 languages: en, fr, de, es, pt,
it, nl, id, ms, sv, no, da, fi, tr, pl, vi, fil, ro, cs, hu). Flags and native language names are in
`src/i18n/index.ts`. The first launch follows the browser's language (English when it is
unsupported); a choice made in Settings is saved and applied immediately. To add text,
add a key to `en` and the compiler will require it in every other language.
