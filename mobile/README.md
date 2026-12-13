# Pencil Out!

Native Flutter port of the existing Three.js puzzle game. Flutter and the studio use the numbered JSON files in `assets/original/levels/`.

## Update the campaign

1. Export consecutive files starting with `Level_01.json`. Each file’s `level` must match its number.
2. Run `node tool/refresh_levels.mjs` from this directory to validate the boards, render the board and pencil artwork, and rebuild the offline studio. To refresh just changed artwork, use e.g. `node tool/refresh_levels.mjs --levels=3,4`. The renderer uses the sibling web project, Chrome and Python with Pillow.
3. Restart Flutter with a fresh build and reload the studio page.

Tutorials are scheduled by level number. Design Level 1 for sliding, 2 for blocked moves, 3 for double heads, 6 for wood blocks, 9 for portals, 12 for tape, 15 for ghosts and 20 for bouncy rubbers. The previous catalog and its artwork are regression fixtures.

## Run the prototype

`flutter pub get`

`flutter run -d <device>`

The Flutter runtime uses original artwork, baked from the Three.js renderers during development, and native Flutter input, layout and animation. Start with the highlighted pencil, clear the three pencils and use Replay, Next, or Settings on the result card.

## Verify and regenerate

`flutter test`

`node tool/export_source_data.mjs "../web"`

`node tool/bake_prototype.mjs "../web"`

`node tool/bake_escape.mjs "../web"`

`node tool/bake_music.mjs "../web"`

The export tools read the original project and write into the Flutter workspace. They use the original project's installed Node dependencies. The artwork bake uses local headless Chrome. Set `PENCIL_OUT_CHROME` if Chrome is installed at a different path.

[Source audit, rendering plan and parity status](docs/port-audit.md)
