import 'dart:ui' as ui;

import 'package:flutter/rendering.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pencilout/src/sticker_confetti.dart';

void main() {
  testWidgets('the original burst stays visible beyond its old cutoff', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final boundaryKey = GlobalKey();

    Widget scene({required bool reduceMotion}) => WidgetsApp(
      color: const Color(0xff000000),
      builder: (_, _) => RepaintBoundary(
        key: boundaryKey,
        child: MediaQuery(
          data: MediaQueryData(
            size: const Size(390, 844),
            disableAnimations: reduceMotion,
          ),
          child: const StickerConfetti(stars: 3, closing: false),
        ),
      ),
    );

    Future<bool> hasStickers({double top = 0, double bottom = 1}) async {
      final boundary = tester.renderObject<RenderRepaintBoundary>(
        find.byKey(boundaryKey),
      );
      return (await tester.runAsync(() async {
        final image = await boundary.toImage();
        try {
          final pixels = (await image.toByteData(
            format: ui.ImageByteFormat.rawRgba,
          ))!;
          final rowBytes = image.width * 4;
          final start = (top * image.height).floor() * rowBytes;
          final end = (bottom * image.height).ceil() * rowBytes;
          for (var i = start + 3; i < end; i += 4) {
            if (pixels.getUint8(i) != 0) return true;
          }
          return false;
        } finally {
          image.dispose();
        }
      }))!;
    }

    Future<void> tickFrames(int count) async {
      for (var i = 0; i < count; i++) {
        await tester.pump(const Duration(milliseconds: 50));
      }
    }

    await tester.pumpWidget(scene(reduceMotion: true));
    await tickFrames(25);
    expect(await hasStickers(), isTrue);
    await tickFrames(53);
    expect(await hasStickers(), isTrue);
    await tickFrames(48);
    expect(await hasStickers(), isFalse);

    await tester.pumpWidget(const SizedBox.shrink());
    await tester.pumpWidget(scene(reduceMotion: false));
    await tickFrames(110);
    expect(await hasStickers(top: .4, bottom: .75), isTrue);
  });
}
