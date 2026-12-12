# Pencil Out!

Native Flutter port of the existing Three.js puzzle game. The app currently opens on level 1 and advances to level 2 from the win card. The complete curated campaign is available to the standalone Dart puzzle engine and its tests.

## Run the prototype

`flutter pub get`

`flutter run -d <device>`

The Flutter runtime uses original artwork, baked from the Three.js renderers during development, and native Flutter input, layout and animation. Start with the highlighted pencil, clear the three pencils and use Replay, Next, or Settings on the result card.

## Verify and regenerate

`flutter test`

`node tool/export_source_data.mjs ../web`

`node tool/bake_prototype.mjs ../web`

`node tool/bake_escape.mjs ../web`

`node tool/bake_music.mjs ../web`

The export tools read the original project and write into the Flutter workspace. They use the original project's installed Node dependencies. The artwork bake uses local headless Chrome. Set `PENCIL_OUT_CHROME` if Chrome is installed at a different path.

[Source audit, rendering plan and parity status](docs/port-audit.md)
