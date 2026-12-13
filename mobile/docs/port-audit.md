# Pencil Out! Flutter port

The reference is the current working tree at `../Pencil Out`. Its existing local changes are part of the reference. The Flutter folder started with a counter app and iOS, Android, Windows and macOS runner scaffolding.

| Area | Source findings |
| --- | --- |
| Startup and screens | `src/main.ts`, `index.html`, `src/ui/uiManager.ts`, and `src/style.css` implement the title splash, direct entry to the saved puzzle, HUD, pause, settings, language list, win, fail, ad-unavailable and ad-playing overlays. The release path has no separate home or level-selection screen. |
| Campaign | `src/levels/curatedLevels.json` has 100 numbered boards. `curated.ts` derives themes and enables two-way, single-use portals. The first double tip, eraser, portal, taped pair and faded pencil occur at levels 3, 6, 10, 15 and 20 respectively. Legacy browser saves pin older generator versions for previously reached levels. |
| Rules and hit testing | `PuzzleState`, `moves.ts`, and `grid.ts` share rectangular occupancy, even on masked paper. Locked ghosts occupy cells and ignore direct taps. A double tip chooses the closer end for a positional tap. Both members of taped pairs are checked before either leaves. Portal travel can be blocked on the exit side. `GameManager` adds swept-cell reservations and a pending tap while animations run. |
| Solver and hints | `levelCheck.ts` explores positions keyed by live pencils and open portals. `holeRules.ts` keeps hints on winning branches and detects stuck boards. `GameManager.findHintMove` ranks eligible moves by how many other pencils they unblock. |
| Rating and saves | Three starting hearts, a heart lost on a blocked attempt, zero hearts fails. Remaining hearts determine stars. Completion time is tracked separately and excludes paused/inactive periods per the source timing rules. Saves retain per-level best stars and fastest time, the current and highest completed levels, language, audio toggles, hints and guide flags. Fresh saves start with ten hints. The reward grants five. |
| Visual assets | Pally Bold, Fredoka fallback, title and launcher artwork are packaged in the web build. Graph paper, wood, geometry, faces, barrel patterns, portals, tape and shadows are generated in source. The renderer uses a fixed 27° orthographic camera, a 0.035 radian board twist, backdrop baking, layered sticker outlines and analytic pencil shadows. |
| Motion | `animationController.ts` provides board transitions, spawn, deformation during travel, portal transit, collision and ghost effects. `style.css` drives the splash, HUD, press/hover states, cards, feedback and tutorials. `stickerConfetti.ts` drives the result particles. |
| Audio and language | `audioManager.ts` synthesizes music, instrument voices and effects via Web Audio. There are no prerecorded tracks in the original asset tree. `i18n/strings.ts` supplies 20 dictionaries, `i18n/index.ts` supplies names, flags and browser-locale fallback, and `cheers.ts` selects result copy. |
| External services | `src/platform/poki.ts` and build-mode branches handle SDK startup, gameplay reporting, breaks and rewards. Flutter services should preserve their gameplay contracts and provide a configurable mock implementation for development. |

## Implementation and verification sequence

1. Keep the original campaign JSON byte-for-byte. Map it to immutable Dart models and retain provenance for exports.
2. Use native Flutter layout for the HUD and overlays, with independent board layers. Use original Three.js offline to bake source-quality wood, paper and character appearance. The runtime contains Flutter and Dart. For motion, evaluate drawing projected pencil mesh strips with Flutter Canvas and a fragment shader. Baked whole-pencil sprites cover the still prototype and cannot reproduce curved deformation by themselves. Flame's input and update loop are optional since the source uses a fixed camera and discrete puzzle state. Spike a deforming pencil and portal clip before committing to the campaign renderer.
3. Compare the representative prototype against the source at the same viewport. Reconcile framing, projections, texture filters, shadow compositing and HUD dimensions before expanding the art pipeline.
4. Port the move and solver functions to pure Dart. Generate original-engine move fixtures covering collisions, both tips, paired escapes, portal consumption and ghost activation, and replay them in Dart. Validate solvability and safe hints through all 100 boards.
5. Port session transitions, layout, tutorials, audio and locale selection. Compare source event timing and screenshots before considering animations complete. Implement persistence and mock provider contracts, including lifecycle suspension.
6. Build iOS, Android and Windows and compare the same levels and overlays at handset, tablet and desktop sizes. Profile board-motion frames and verify saves survive a full process restart. Windows needs a Windows host for native verification.

Flutter's `CustomPainter` can repaint animated canvas layers via a Listenable without rebuilding the widget tree. [Flutter CustomPainter API](https://api.flutter.dev/flutter/rendering/CustomPainter-class.html)

## Prototype results

- Level 1 runs through the native Flutter path from the tutorial cue to completion, replay, and advancement to the original level 2. The prototype uses source-rendered 27° projections for the three pencils, board and two desk orientations. The HUD is redrawn in Flutter and uses the original Pally face. iOS, Android and Windows use launcher art resized from the original master.
- [Original, 390 × 844](comparison/original-390x844.png) and [Flutter, 390 × 844](comparison/flutter-390x844.png) use the same level and a zero-inset viewport. The teal cover bounds match in the two captures. Fine differences remain in sticker shading, texture sampling and the tutorial gesture phase. The Flutter guide uses the source's 1.8-second cycle with approximate transforms.
- The level JSON matches the source byte-for-byte. The Dart suite validates all boards and replays one complete source-generated route per level across 779 positions and 4,240 individual move checks, with matching legal moves, safe moves, hints and portal closures. Separate checks cover locked ghost taps, one-use portal traps, hearts and stars.
- The 20 source locale dictionaries, display names and flag definitions are imported. The prototype resolves its initial text from the platform locale. The language picker and saved preference belong to the settings port.
- Android debug APK and iOS arm64 simulator builds succeeded on this host. The iOS prototype was launched and visually checked on an iPhone 16 Pro simulator. The installed Xcode SDK required a temporary simulator deployment override of iOS 15.0 and an arm64-only simulator build. Android device testing and Windows build and resize verification remain pending.

The two playable levels use escape frames captured from the source renderer, including curved pencil deformation. Portal and other special-mechanic presentation still needs native coverage. The win card now runs after the board exit, with staggered star reveals, completion time, a sticker burst and an animated replay transition. The pause card and remaining campaign animation work are still in progress. After renderer validation, connect levels 3–100 to the native screen flow and complete the remaining animations, settings, tutorials, synthesized audio, storage and provider interfaces. Device profiling is required before claiming the 60 FPS target.


## Result screen comparison

[Original win screen, 390 × 844](comparison/original-win-390x844.png) · [Flutter win screen, 390 × 844](comparison/flutter-win-390x844.png)

The Flutter win card uses the source graph-paper layout, Pally type, staggered star stickers, perfect-run sparkle, completion chips, and Replay, Next and Settings controls. The compact layout removes the check stamp at the user’s request. The confetti uses the original particle shapes, palette, falling motion and continuing drizzle. Each capture has a different cheer and sticker arrangement because the source and Flutter both randomize those elements. The Settings panel uses the source language list and flag art. The music toggle controls native music playback. Audio preferences and personal-best records are session state pending the save system.


## Mobile polish verification

The original Web Audio score is rendered from the source voices, mixer, filters, echo and scheduler. A single 44.1 kHz mono PCM asset contains the first pass, including its 400 ms lead-in and first-section melody omission, followed by the 40-second repeat. Mobile playback starts on the first pointer gesture, preserves position while muted or backgrounded, and loops without reopening the asset. Shaker noise uses a fixed seed for reproducible asset generation. Native code was compile-checked on both mobile targets. Audible playback on physical devices remains unverified.

The source escape sampler exports both deforming and straight pencils at 60 frames per second for levels 1–2. Every pencil has its own paper-clipped graphite path, including the two level 1 pencils that start at the board edge. The trail renderer uses the source grain mask and fade timing. These checks cover the currently playable levels.
