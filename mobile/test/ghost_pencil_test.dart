import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pencilout/main.dart';
import 'package:pencilout/src/board_frame.dart';
import 'package:pencilout/src/campaign_art.dart';
import 'package:pencilout/src/game_strings.dart';
import 'package:pencilout/src/level.dart';
import 'package:pencilout/src/pencil_fx.dart';
import 'package:pencilout/src/pencil_motion.dart';
import 'package:pencilout/src/puzzle.dart';

import 'legacy_art.dart';

void main() {
  testWidgets('the linked pencil wakes from the ghost layer to opaque art', (
    tester,
  ) async {
    final levels = Level.decodeCatalog(
      File('assets/original/curatedLevels.json').readAsStringSync(),
    );
    // Campaign v8 introduces ghosts on level 15, with the owner free to
    // leave at the start.
    final level = levels[14];
    final ghost = level.pencils.firstWhere(
      (pencil) =>
          pencil.ghostFrom != null &&
          Puzzle(level).check((id: pencil.ghostFrom!, tip: Tip.head))!.free,
    );
    final puzzle = Puzzle(level);
    final owner = puzzle.live[ghost.ghostFrom]!;
    final move = (id: owner.id, tip: Tip.head);
    expect(puzzle.check(move)!.free, isTrue);

    final strings = GameStrings.decode(
      File('assets/original/localization.json').readAsStringSync(),
      [const Locale('en')],
    );

    Future<int> peakAlpha(CampaignArt art, String layer) async {
      final texture = art.texture(layer)!.image;
      try {
        final rgba = (await texture.toByteData(
          format: ui.ImageByteFormat.rawRgba,
        ))!;
        var peak = 0;
        for (var i = 3; i < rgba.lengthInBytes; i += 4) {
          final alpha = rgba.getUint8(i);
          if (alpha > peak) peak = alpha;
        }
        return peak;
      } finally {
        texture.dispose();
      }
    }

    final (base, library) = (await tester.runAsync(() async {
      final base = await legacyArt(level.number);
      final detail = await legacyArt(level.number, pencilDetail: true);
      try {
        for (final art in [base, detail]) {
          expect(await peakAlpha(art, 'ghost-${ghost.id}'), lessThan(220));
          expect(await peakAlpha(art, 'pencil-${ghost.id}'), 255);
        }
      } finally {
        detail.dispose();
      }
      return (base, await EscapeLibrary.load());
    }))!;

    const size = Size(390, 844);
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = size;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(
      PencilOut(
        level: level,
        nextLevel: levels[20],
        strings: strings,
        escapeLibrary: library,
        initialArt: base,
      ),
    );
    await tester.pump(const Duration(seconds: 2));
    final ghostWidget = find.byKey(ValueKey('pencil-art-${ghost.id}'));
    PencilFxPainter painter() =>
        tester
                .widget<CustomPaint>(
                  find.descendant(
                    of: ghostWidget,
                    matching: find.byWidgetPredicate(
                      (widget) =>
                          widget is CustomPaint &&
                          widget.painter is PencilFxPainter,
                    ),
                  ),
                )
                .painter!
            as PencilFxPainter;

    expect(painter().layer, 'ghost-${ghost.id}');
    final frame = BoardFrame(level, size, EdgeInsets.zero);
    await tester.tapAt(frame.cellCenter(level, owner.cells.last));
    await tester.pump();
    var sawWake = false;
    for (var i = 0; i < 40; i++) {
      await tester.pump(const Duration(milliseconds: 50));
      sawWake = sawWake || painter().wake != null;
    }
    expect(sawWake, isTrue);
    expect(painter().wake, isNull);
    expect(painter().layer, 'pencil-${ghost.id}');
  });
}
