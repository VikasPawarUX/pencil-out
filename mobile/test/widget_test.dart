import 'dart:math' as math;
import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pencilout/main.dart';
import 'package:pencilout/src/level.dart';
import 'package:pencilout/src/board_frame.dart';
import 'package:pencilout/src/game_strings.dart';
import 'package:pencilout/src/pencil_motion.dart';
import 'package:pencilout/src/play_effects.dart';
import 'package:pencilout/src/puzzle.dart';

import 'legacy_art.dart';

List<String> recordEffects(WidgetTester tester) {
  const channel = MethodChannel('com.vikaspawar.pencilout/music');
  final messenger = tester.binding.defaultBinaryMessenger;
  final sounds = <String>[];
  messenger.setMockMethodCallHandler(channel, (call) async {
    if (call.method == 'sfxLoad') {
      expect(
        call.arguments,
        containsAll([
          'click',
          'panel-open',
          'panel-close',
          'select-on',
          'select-off',
        ]),
      );
    }
    if (call.method == 'sfx') sounds.add(call.arguments as String);
    return null;
  });
  addTearDown(() => messenger.setMockMethodCallHandler(channel, null));
  return sounds;
}

void main() {
  testWidgets('settings does not offer a level selector', (tester) async {
    final sounds = recordEffects(tester);
    final levels = Level.decodeCatalog(
      File('assets/original/curatedLevels.json').readAsStringSync(),
    );
    final strings = GameStrings.decode(
      File('assets/original/localization.json').readAsStringSync(),
      [const Locale('en')],
    );
    final library = (await tester.runAsync(EscapeLibrary.load))!;
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(390, 844);
    addTearDown(tester.view.reset);
    await tester.pumpWidget(
      PencilOut(
        level: levels.first,
        nextLevel: levels[1],
        campaign: levels,
        strings: strings,
        escapeLibrary: library,
      ),
    );
    await tester.pump(const Duration(seconds: 1));
    await tester.tap(find.bySemanticsLabel('Settings'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 600));
    expect(find.byKey(const ValueKey('pause-card')), findsOneWidget);
    expect(find.byKey(const ValueKey('notebook-binding')), findsOneWidget);
    expect(find.bySemanticsLabel(strings.text('levels')), findsNothing);
    expect(find.byKey(const ValueKey('level-select')), findsNothing);
    expect(sounds, ['click']);
    await tester.tap(find.byKey(const ValueKey('pause-resume')));
    await tester.pump();
    expect(sounds, ['click', 'click']);
  });

  testWidgets('portal tutorial points to the guided move exit', (tester) async {
    // Campaign v8 introduces portals on level 9.
    final level = Level.decodeCatalog(
      File('assets/original/curatedLevels.json').readAsStringSync(),
    )[8];
    final strings = GameStrings.decode(
      File('assets/original/localization.json').readAsStringSync(),
      [const Locale('en')],
    );
    final (art, library) = (await tester.runAsync(() async {
      return (await legacyArt(level.number), await EscapeLibrary.load());
    }))!;
    const size = Size(390, 844);
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = size;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(
      PencilOut(
        level: level,
        nextLevel: null,
        strings: strings,
        escapeLibrary: library,
        initialArt: art,
      ),
    );
    await tester.pump(const Duration(seconds: 2));
    final banner = tester.widget<TeachingTip>(find.byType(TeachingTip));
    final puzzle = Puzzle(level);
    final transit = puzzle.safeMoves
        .expand((move) => puzzle.check(move)!.members)
        .map((member) => member.transit)
        .nonNulls
        .first;
    final exit = BoardFrame(
      level,
      size,
      EdgeInsets.zero,
      // As the game frames it: pixel-aligned at the test view's density.
      devicePixelRatio: tester.view.devicePixelRatio,
    ).cellCenter(level, transit.exit);
    expect(banner.label, strings.text('tipHole'));
    expect(banner.hand, isTrue);
    expect(banner.anchor!.top.dx, closeTo(exit.dx, .001));
    expect(banner.anchor!.left.dy, closeTo(exit.dy, .001));
    expect((banner.obstacles.first.center - exit).distance, lessThan(.001));
  });

  testWidgets('tape tutorial points up at the taped pair from below', (
    tester,
  ) async {
    final level = Level.decodeCatalog(
      File('assets/original/curatedLevels.json').readAsStringSync(),
    )[11]; // Campaign v8 introduces taped pencils on level 12.
    final strings = GameStrings.decode(
      File('assets/original/localization.json').readAsStringSync(),
      [const Locale('en')],
    );
    final (art, library) = (await tester.runAsync(() async {
      return (await legacyArt(level.number), await EscapeLibrary.load());
    }))!;
    const size = Size(390, 844);
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = size;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(
      PencilOut(
        level: level,
        nextLevel: null,
        strings: strings,
        escapeLibrary: library,
        initialArt: art,
      ),
    );
    await tester.pump(const Duration(seconds: 2));
    final banner = tester.widget<TeachingTip>(find.byType(TeachingTip));
    expect(banner.label, strings.text('tipTape'));
    expect(banner.belowFirst, isTrue);
    // The hand guides the pair's own move when it has one, and is never
    // on another pencil.
    final pairMoves = Puzzle(level).safeMoves.where(
      (move) =>
          level.pencils.firstWhere((p) => p.id == move.id).partner != null,
    );
    expect(banner.hand, pairMoves.isNotEmpty);
    final frame = BoardFrame(
      level,
      size,
      EdgeInsets.zero,
      devicePixelRatio: tester.view.devicePixelRatio,
    );
    final taped = level.pencils.where((pencil) => pencil.partner != null);
    expect(taped, hasLength(2));
    final cells = taped.expand((pencil) => pencil.cells);
    final centers = [for (final cell in cells) frame.cellCenter(level, cell)];
    final lowest = centers.map((point) => point.dy).reduce(math.max);
    // Both pencils' bottom cells, so the pointer aims between the pair.
    final bottomRow = centers.where(
      (point) => lowest - point.dy < frame.pixelsPerUnit * .5,
    );
    expect(bottomRow, isNotEmpty);
    final middle =
        bottomRow.map((point) => point.dx).reduce((a, b) => a + b) /
        bottomRow.length;
    expect(banner.anchor!.bottom.dx, closeTo(middle, .001));
    expect(banner.anchor!.bottom.dy, greaterThan(lowest));
    // The bubble sits under the pair, clear of the pencils above it.
    await tester.pump(const Duration(seconds: 1));
    final bubble = tester.getRect(
      find.descendant(
        of: find.byType(TeachingTip),
        matching: find.byType(TipSticker),
      ),
    );
    expect(bubble.top, greaterThan(banner.anchor!.bottom.dy));
  });

  testWidgets('the source level is framed on phones and wide windows', (
    tester,
  ) async {
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final sounds = recordEffects(tester);
    final levels = (await tester.runAsync(() async {
      await (FontLoader(
        'Pally',
      )..addFont(rootBundle.load('assets/original/Pally-Bold.otf'))).load();
      return Level.decodeCatalog(
        await File('assets/original/curatedLevels.json').readAsString(),
      );
    }))!;

    final strings = GameStrings.decode(
      File('assets/original/localization.json').readAsStringSync(),
      [const Locale('en')],
    );

    final library = (await tester.runAsync(() async {
      final library = await EscapeLibrary.load();
      await library.prepareLevel(levels[0]);
      await library.prepareLevel(levels[1]);
      return library;
    }))!;
    final key = GlobalKey();
    for (final size in [const Size(390, 844), const Size(844, 390)]) {
      tester.view.physicalSize = size;
      await tester.pumpWidget(
        RepaintBoundary(
          key: key,
          child: PencilOut(
            level: levels.first,
            campaign: levels,
            nextLevel: levels[1],
            strings: strings,
            escapeLibrary: library,
          ),
        ),
      );
      await tester.runAsync(() async {
        final images = tester.widgetList<Image>(find.byType(Image)).toList();
        final context = tester.element(find.byType(Image).first);
        await Future.wait(
          images.map((image) => precacheImage(image.image, context)),
        );
      });
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 1140));
      expect(find.text('© 2026 Vikas Pawar'), findsNothing);
      expect(_levelNote('Level 1'), findsOneWidget);
      expect(tester.takeException(), isNull);

      final capture = Platform.environment['PENCIL_OUT_CAPTURE'];
      if (capture != null && size.width == 390) {
        await tester.runAsync(() async {
          final boundary =
              key.currentContext!.findRenderObject()! as RenderRepaintBoundary;
          final image = await boundary.toImage();
          final png = (await image.toByteData(format: ui.ImageByteFormat.png))!;
          await File(capture).writeAsBytes(png.buffer.asUint8List());
          image.dispose();
        });
      }
    }

    tester.view.physicalSize = const Size(390, 844);
    await tester.pump();
    final semantics = tester.ensureSemantics();
    // Level 1 in its solution order, each pencil found by its colour name.
    const names = [
      'Blue',
      'Yellow',
      'Pink',
      'Green',
      'Purple',
      'Orange',
      'Cyan',
      'Red',
    ];
    final order = <Pencil>[];
    final solver = Puzzle(levels.first);
    while (!solver.won) {
      final hint = solver.hint()!;
      order.add(levels.first.pencils.firstWhere((p) => p.id == hint.id));
      solver.tap(hint);
    }
    final first = order.first;
    final slide = find.byKey(ValueKey('pencil-slide-${first.id}'));
    await tester.tap(find.bySemanticsLabel('${names[first.color]} pencil'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 240));
    final sprite =
        tester.widget<CustomPaint>(slide).painter! as EscapeSpritePainter;
    expect(sprite.time, greaterThan(.20));
    expect(
      (sprite.clip.frames[14] - sprite.clip.frames.first).distance,
      greaterThan(0),
    );
    expect(sprite.clip.trailSampleCount, greaterThan(1));
    for (final pencil in order.skip(1)) {
      final target = find.bySemanticsLabel('${names[pencil.color]} pencil');
      expect(target, findsOneWidget);
      // Level 1 is a chain: let the pencil in the way leave first.
      for (var i = 0; i < 60; i++) {
        await tester.pump(const Duration(milliseconds: 16));
      }
      await tester.tap(target);
      await tester.pump();
    }
    await tester.pump(const Duration(milliseconds: 850));
    await tester.pump(const Duration(milliseconds: 350));
    for (var i = 0; i < 60; i++) {
      await tester.pump(const Duration(milliseconds: 16));
    }
    final winScale = tester.widget<Transform>(
      find.byKey(const ValueKey('completion-card-scale')),
    );
    expect(winScale.transform.entry(0, 0), closeTo(.9, .001));
    expect(find.byKey(const ValueKey('notebook-binding')), findsOneWidget);
    expect(find.bySemanticsLabel('3 of 3 stars'), findsOneWidget);
    final idleStar = find.byKey(const ValueKey('result-star-idle-1'));
    await tester.pump(const Duration(milliseconds: 600));
    await tester.pump();
    final firstPose = tester.widget<Transform>(idleStar).transform;
    await tester.pump(const Duration(milliseconds: 450));
    final secondPose = tester.widget<Transform>(idleStar).transform;
    expect(secondPose.entry(1, 3), isNot(closeTo(firstPose.entry(1, 3), .001)));

    final captureWin = Platform.environment['PENCIL_OUT_WIN_CAPTURE'];
    if (captureWin != null) {
      await tester.runAsync(() async {
        final boundary = tester.renderObject<RenderRepaintBoundary>(
          find.byType(RepaintBoundary).first,
        );
        final image = await boundary.toImage();
        final png = (await image.toByteData(format: ui.ImageByteFormat.png))!;
        await File(captureWin).writeAsBytes(png.buffer.asUint8List());
        image.dispose();
      });
    }
    expect(find.byKey(const ValueKey('completion-replay')), findsOneWidget);
    sounds.clear();
    await tester.tap(find.byKey(const ValueKey('completion-levels')));
    expect(sounds, ['panel-open']);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 950));
    expect(find.byKey(const ValueKey('level-select')), findsOneWidget);
    expect(find.text('Levels'), findsOneWidget);
    expect(find.bySemanticsLabel('Level 1, 3 of 3 stars'), findsOneWidget);
    expect(find.bySemanticsLabel('Level 2'), findsOneWidget);
    expect(
      find.bySemanticsLabel('Level 3, ${strings.text('locked')}'),
      findsOneWidget,
    );
    // The close button's outer edge hangs past the paper; taps there count.
    final close = tester.getRect(
      find.byKey(const ValueKey('level-select-close')),
    );
    final paper = tester.getRect(find.byKey(const ValueKey('level-select')));
    final edge = close.topRight + const Offset(-10, 10);
    expect(paper.contains(edge), isFalse);
    sounds.clear();
    await tester.tapAt(edge);
    expect(sounds, ['panel-close']);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 450));
    expect(find.byKey(const ValueKey('level-select')), findsNothing);
    sounds.clear();
    await tester.tap(find.byKey(const ValueKey('completion-replay')));
    expect(sounds, ['click']);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 210));
    expect(_levelNote('Level 1'), findsOneWidget);
    await tester.pump(const Duration(milliseconds: 760));
    for (final pencil in order) {
      await tester.tap(find.bySemanticsLabel('${names[pencil.color]} pencil'));
      await tester.pump();
      for (var i = 0; i < 60; i++) {
        await tester.pump(const Duration(milliseconds: 16));
      }
    }
    await tester.pump(const Duration(milliseconds: 850));
    await tester.pump(const Duration(milliseconds: 350));
    await tester.pump(const Duration(milliseconds: 380));
    sounds.clear();
    await tester.tap(find.byKey(const ValueKey('completion-next')));
    expect(sounds, ['click']);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 210));
    expect(_levelNote('Level 2'), findsOneWidget);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 760));
    await tester.runAsync(() async {
      final images = tester.widgetList<Image>(find.byType(Image)).toList();
      final context = tester.element(find.byType(Image).first);
      await Future.wait(
        images.map((image) => precacheImage(image.image, context)),
      );
    });
    // Level 2's four pencils make its intro 0.8 s; taps wait for it.
    await tester.pump(const Duration(milliseconds: 60));
    final frame = BoardFrame(levels[1], const Size(390, 844), EdgeInsets.zero);
    // A pencil free at the start, bent if there is one.
    final opening =
        Puzzle(levels[1]).freeMoves
            .map((move) => levels[1].pencils.firstWhere((p) => p.id == move.id))
            .toList()
          ..sort(
            (a, b) =>
                (b.cells.map((c) => c.x).toSet().length > 1 &&
                            b.cells.map((c) => c.y).toSet().length > 1
                        ? 1
                        : 0)
                    .compareTo(
                      a.cells.map((c) => c.x).toSet().length > 1 &&
                              a.cells.map((c) => c.y).toSet().length > 1
                          ? 1
                          : 0,
                    ),
          );
    final mover = opening.first;
    await tester.tapAt(frame.cellCenter(levels[1], mover.cells.last));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 240));
    final bend =
        tester
                .widget<CustomPaint>(
                  find.byKey(ValueKey('pencil-slide-${mover.id}')),
                )
                .painter!
            as EscapeSpritePainter;
    expect(bend.clip.trailSampleCount, greaterThan(1));
    expect(bend.clip.frames.toSet().length, greaterThan(2));
    final captureBend = Platform.environment['PENCIL_OUT_BEND_CAPTURE'];
    if (captureBend != null) {
      await tester.runAsync(() async {
        final boundary =
            key.currentContext!.findRenderObject()! as RenderRepaintBoundary;
        final image = await boundary.toImage();
        final png = (await image.toByteData(format: ui.ImageByteFormat.png))!;
        await File(captureBend).writeAsBytes(png.buffer.asUint8List());
        image.dispose();
      });
    }
    semantics.dispose();
  });
}

/// The level note: "Level" and the number side by side, labelled as one.
Finder _levelNote(String label) => find.byWidgetPredicate(
  (widget) => widget is Semantics && widget.properties.label == label,
);
