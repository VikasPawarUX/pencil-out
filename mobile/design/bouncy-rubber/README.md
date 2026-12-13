# Original rubber (kept for Bouncy Rubber)

The board obstacle is now a **wooden block** everywhere in the game. The
original pink-and-blue rubber is kept, unchanged, for the upcoming Bouncy
Rubber mechanic. Nothing here ships in the app (it is outside `assets/`).

| What | Where |
| --- | --- |
| 3D design: geometry, bevel, pink/blue split, hatching, outline, shadow | `../Pencil Out/src/render/specialViews.ts` (`RubberView`, `RubberBumpAnim`), untouched |
| Bake the rubber instead of the wood | `node tool/bake_campaign.mjs "../Pencil Out" --obstacle=rubber --out=<folder>` (layers `rubber-<id>`) |
| Rubber squish reaction (Flutter) | `RubberFx` in `lib/src/pencil_fx.dart` |
| Drawing a baked obstacle (Flutter) | `_ObstaclePainter` in `lib/src/prototype.dart` draws any layer name with any `ObstacleFx` |
| The 79 rubber sprites as they were baked | `sprites/level-NNN-rubber-ID.png`, offsets in `sprites.json` (atlas `[left, top]` from the board centre, in pixels of a `size`-pixel board render covering `span` cells) |
| The old tutorial line in all 20 languages | `original-tip-strings.json` |

Wooden block look: `tool/wood_block.ts` (same footprint, height, inset and
bevel as the rubber).
