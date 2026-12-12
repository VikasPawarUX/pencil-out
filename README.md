# Pencil Out!

A cute escape puzzle with pencil characters, in two apps that share one
design:

| Folder | What | Start here |
| --- | --- | --- |
| [`web/`](web/) | The original web game: Three.js + TypeScript + Vite. It is the source of truth for the levels, rules and 3D art. | `cd web && npm install && npm run dev` |
| [`mobile/`](mobile/) | The native iOS and Android app, built with Flutter. Its art is pre-rendered from the web game's renderers. | `cd mobile && flutter pub get && flutter run` |

## How the two connect

The mobile app reads from the web game at development time only; nothing is
shared at run time. Its tools in `mobile/tool/` bundle the web renderers and
bake them into images and data under `mobile/assets/original/`:

```
cd web && npm install            # the bake tools use web's node_modules
cd ../mobile
node tool/export_source_data.mjs ../web
node tool/bake_campaign.mjs ../web
```

See [mobile/README.md](mobile/README.md) for all of the bake tools.

## Git LFS

The mobile app's baked art and audio (`mobile/assets/original/`) are stored with
[Git LFS](https://git-lfs.com), because a full re-bake rewrites about 50 MB of
images. Install it once per machine before cloning or committing:

```
git lfs install
```
