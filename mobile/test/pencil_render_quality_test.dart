import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter_test/flutter_test.dart';

import 'legacy_art.dart';

void main() {
  testWidgets('detail artwork preserves pencil placement at higher density', (
    tester,
  ) async {
    await tester.runAsync(() async {
      final base = await legacyArt(6);
      final detail = await legacyArt(6, pencilDetail: true);
      try {
        expect(detail.sourceScale, greaterThan(base.sourceScale * 2.6));
        for (final key in base.layers.keys.where(
          (key) => key.startsWith('pencil-'),
        )) {
          // Detail crops are padded out to the quarter-cell grid, so they
          // contain the base crop and overhang it by less than a quarter cell.
          final old = base.bounds(key)!.world;
          final current = detail.bounds(key)!.world;
          final tolerance = 4 / base.sourceScale;
          expect(current.left, lessThanOrEqualTo(old.left + tolerance));
          expect(current.top, lessThanOrEqualTo(old.top + tolerance));
          expect(current.right, greaterThanOrEqualTo(old.right - tolerance));
          expect(current.bottom, greaterThanOrEqualTo(old.bottom - tolerance));
          expect(old.left - current.left, lessThan(.25 + tolerance));
          expect(old.top - current.top, lessThan(.25 + tolerance));
        }

        final directory = Platform.environment['PENCIL_OUT_QUALITY_CAPTURE'];
        if (directory != null) {
          for (final scale in [50, 100, 150, 236]) {
            final sized = await legacyArt(
              6,
              pencilDetail: true,
              decodeDensity: scale,
            );
            expect(
              sized.bounds('pencil-2')!.world,
              detail.bounds('pencil-2')!.world,
            );
            expect(sized.decodedDensity, greaterThanOrEqualTo(scale));
            for (final (name, art) in [
              ('before', scale <= base.sourceScale ? base : detail),
              ('after', sized),
            ]) {
              final recorder = ui.PictureRecorder();
              final canvas = ui.Canvas(recorder);
              final width = scale * 4;
              final height = scale * 2;
              canvas.drawColor(const ui.Color(0xfffcf1d6), ui.BlendMode.src);
              art.draw(
                canvas,
                'pencil-2',
                ui.Offset(width / 2 + 2.4 * scale, height / 2 + .4 * scale),
                scale.toDouble(),
              );
              final picture = recorder.endRecording();
              final image = await picture.toImage(width, height);
              try {
                final bytes = (await image.toByteData(
                  format: ui.ImageByteFormat.png,
                ))!;
                await File(
                  '$directory/$name-$scale.png',
                ).writeAsBytes(bytes.buffer.asUint8List());
              } finally {
                image.dispose();
                picture.dispose();
              }
            }
            sized.dispose();
          }
        }
      } finally {
        detail.dispose();
        base.dispose();
      }
    });
    expect(tester.takeException(), isNull);
  });
}
