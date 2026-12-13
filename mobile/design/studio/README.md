# Pencil Out! Level Studio

Open [index.html](index.html) in desktop Chrome with WebGL enabled. The page is self-contained and works offline. The initial level is a working copy of Level 1. Production opens the snapshot of assets/original/levels from the last build. Run `node tool/refresh_levels.mjs` from the project root after adding or replacing level files, then reload the page. Changes never write back to the Flutter project.

## Double-headed pencil spacing

Straight double-headed pencils need at least three columns horizontally or three rows vertically. Regular pencils and curved paths retain their existing rules. The editor flags short doubles and blocks duplication, approval and production export. Remove or manually redesign the affected piece before exporting. Preserved pencils are never resized.

The [spacing audit](double-spacing-audit.csv) lists violations by source file and zero-based grid coordinates. The five installed levels passed on 13 December 2026. The archived campaign and its design copy share the same 34 violations. Bookends appears in both review files. Candidate numbers start at 1 within each slot of the archived pool. Browser-local drafts are checked when opened or exported.

## Candidate acceptance

The studio constructs a solution in reverse, placing blockers on escape paths. It tests every generated or preserved special element against a copy of a reachable position on one complete winning replay. A block must prevent an otherwise available escape. A double needs a position where only one end is clear. Tape must hold a free partner back, and a ghost must otherwise be able to leave before activation. Each portal pair and rubber must change an actual successful route. Regular pencils must interact with a route or a dependency. The original board and the exported JSON contain no simulation data.

The generator tries up to 75 layouts per seed. It can reject a solvable board if the chosen replay cannot demonstrate every role. A partial batch or a generation-budget message means the requested combination could not be certified within the search. Manual boards retain their existing gameplay and export checks.

## Generate, compare and export

1. Enter one exact count for each piece. Zero excludes it. Portal pairs count two mouths per pair. Each connected pair and each ghost pair includes two pencils. Regular pencils are counted separately from all special pencils.
2. Choose the difficulty and batch size, then click **Generate candidates**. The generator aims for equal numbers of straight and curved pencils, allowing one extra of either shape for odd totals. Board space and locked pieces can constrain the mix. It verifies exact quantities and replays moves with the Flutter engine before showing a candidate.
3. The first result opens automatically unless you have pending board edits. Click a thumbnail or use the left and right arrow keys to compare. Previous batches stay available during this session. Save edits before switching boards.
4. Use **Play** to try the board or **Auto play** to watch the solution. **Back** restores the starting arrangement. The preview shows solvability, estimated difficulty and move count. Hover over an amber result for more information.
5. Enter a level number from 1 to 100 and choose **Export JSON**. The download uses the numbered filename, such as Level_09.json.

## Optional adjustments

More options contains board size, shape, density, seed, preservation and relevant mechanic combinations. For a verified two-pair journey, set Portal pairs to 2 and Portal chains to Required. Minimum applies only to chains. Leave the maximum blank for unrestricted travel. Disabled disallows chains on reachable paths. Require portal dependency asks for a downstream blocker whose removal enables that same portal route. These settings apply to generation only.

Click a piece for contextual actions or drag it to move it. Shift-click selects a group. Move one portal mouth individually, or both as part of a group. Lock preserves pieces and their relationships during regeneration. Reduce locks if they conflict with the requested counts. The generator reports a partial batch if its search ends early.

Use R to rotate, Delete to remove, Escape to clear selection, and Ctrl or Command with D, S, Z or Shift-Z to duplicate, save, undo or redo. Scroll to zoom and right-drag to pan.

## Library and validation

Save opens a name and status dialog. Local storage belongs to this browser profile and page location. Clearing browser data can remove saved levels. Previously saved notes are preserved. Drafts can be invalid. Approved and finalized boards appear in Campaign, where you can drag them into order. Export selected ZIP uses assigned level numbers and rejects duplicates or missing numbers. Campaign ZIP assigns consecutive numbers by position. Flutter catalog JSON provides a single ordered array. Import accepts an individual board or an array.

Green and amber results permit production export. Red results block export. The background validator checks the Flutter placement rules, both tips, loops and alternative removal orders whenever portal closures could change a remaining route. The contested state search fails closed above 30,000 distinct states. Campaign warnings use the milestones and signature requirements in [the campaign report](../campaign/REPORT.md).

JSON files contain gameplay data only. Flutter loads separate per-level artwork atlases. Changed boards need the project's regular art bake when integrating them into a release. The studio leaves the production campaign untouched.

## Rebuild and verify

From the project root, with Dart, Node and the sibling web project's installed dependencies available, run

```sh
node tool/studio/build.mjs
node tool/studio/rules.test.mjs
node tool/studio/test.mjs
flutter test --dart-define=STUDIO_EXPORT=build/studio/Level_100.json
```

Pass the web project path as the first build argument if it moved. The build bundles the adapted workshop scene, original Three.js views, production Dart bridge and catalog. It writes temporary compiler outputs under build/studio and the standalone page under design/studio. The browser test uses an isolated Chrome profile on macOS and samples animation frames at accelerated speed.
