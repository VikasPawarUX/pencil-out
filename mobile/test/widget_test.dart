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

void main() {
  testWidgets('the source level is framed on phones and wide windows', (
    tester,
  ) async {
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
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
      await library.prepareLevel(1);
      await library.prepareLevel(2);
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
    final blue = find.bySemanticsLabel('Blue pencil');
    final slide = find.byKey(const ValueKey('pencil-slide-0'));
    await tester.tap(blue);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 240));
    final sprite =
        tester.widget<CustomPaint>(slide).painter! as EscapeSpritePainter;
    expect(sprite.time, greaterThan(.20));
    expect(sprite.clip.frames[14].dx, greaterThan(sprite.clip.frames.first.dx));
    expect(sprite.clip.trailSampleCount, greaterThan(1));
    for (final color in ['Pink', 'Green']) {
      final target = find.bySemanticsLabel('$color pencil');
      expect(target, findsOneWidget);
      await tester.tap(target);
      await tester.pump();
    }
    await tester.pump(const Duration(milliseconds: 850));
    await tester.pump(const Duration(milliseconds: 350));
    for (var i = 0; i < 60; i++) {
      await tester.pump(const Duration(milliseconds: 16));
    }
    expect(find.bySemanticsLabel('3 of 3 stars'), findsOneWidget);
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
    await tester.tap(find.byKey(const ValueKey('completion-levels')));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 950));
    expect(find.byKey(const ValueKey('level-select')), findsOneWidget);
    expect(find.text('Levels'), findsOneWidget);
    expect(find.bySemanticsLabel('Level 1, 3 of 3 stars'), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('level-select-close')));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 450));
    expect(find.byKey(const ValueKey('level-select')), findsNothing);
    await tester.tap(find.byKey(const ValueKey('completion-replay')));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 210));
    expect(_levelNote('Level 1'), findsOneWidget);
    await tester.pump(const Duration(milliseconds: 760));
    for (final color in ['Blue', 'Pink', 'Green']) {
      await tester.tap(find.bySemanticsLabel('$color pencil'));
      await tester.pump();
    }
    await tester.pump(const Duration(milliseconds: 850));
    await tester.pump(const Duration(milliseconds: 350));
    await tester.pump(const Duration(milliseconds: 380));
    await tester.tap(find.byKey(const ValueKey('completion-next')));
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
    final blueTip = frame.cellCenter(levels[1], (x: 3, y: 2));
    await tester.tapAt(blueTip);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 240));
    final bend =
        tester
                .widget<CustomPaint>(
                  find.byKey(const ValueKey('pencil-slide-2')),
                )
                .painter!
            as EscapeSpritePainter;
    expect(bend.clip.trailSampleCount, greaterThan(1));
    expect(
      bend.clip.frames.map((point) => point.dx).toSet().length,
      greaterThan(2),
    );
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
