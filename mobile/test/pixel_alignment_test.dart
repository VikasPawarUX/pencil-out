import 'dart:convert';
import 'dart:io';

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pencilout/src/board_frame.dart';
import 'package:pencilout/src/level.dart';

/// The pencils stay as crisp as the web game's native render only if they
/// draw 1:1: the board's cells span whole device pixels in steps of 4, the
/// board centre sits on a device pixel, and the detail atlas keeps every
/// sprite on the matching quarter-cell grid. Then the atlas, decoded at the
/// screen's own pixels per cell, maps every sprite edge onto a whole pixel.
void main() {
  final levels = Level.decodeCatalog(
    File('assets/original/curatedLevels.json').readAsStringSync(),
  );

  const screens = {
    'iPhone SE': (Size(375, 667), 2.0, EdgeInsets.only(top: 20)),
    'iPhone XR': (Size(414, 896), 2.0, EdgeInsets.only(top: 44, bottom: 34)),
    'iPhone 15 Pro': (
      Size(393, 852),
      3.0,
      EdgeInsets.only(top: 59, bottom: 34),
    ),
    'Pixel 8': (Size(412, 915), 2.625, EdgeInsets.only(top: 24, bottom: 24)),
    'small Android': (Size(360, 640), 1.5, EdgeInsets.only(top: 24)),
    'iPad landscape': (
      Size(1180, 820),
      2.0,
      EdgeInsets.only(top: 24, bottom: 20),
    ),
  };

  test('boards are sized and placed on whole device pixels', () {
    for (final MapEntry(key: name, value: (size, ratio, safe))
        in screens.entries) {
      for (final level in levels) {
        final loose = BoardFrame(level, size, safe);
        final frame = BoardFrame(level, size, safe, devicePixelRatio: ratio);
        final device = frame.pixelsPerUnit * ratio;
        final reason = '$name, level ${level.number}';
        expect(device.roundToDouble(), closeTo(device, 1e-6), reason: reason);
        expect(device.round() % BoardFrame.cellQuantum, 0, reason: reason);
        // Never larger than the fit (it must still clear the HUD), and at
        // most one quantum smaller.
        expect(frame.pixelsPerUnit, lessThanOrEqualTo(loose.pixelsPerUnit));
        expect(
          (loose.pixelsPerUnit - frame.pixelsPerUnit) * ratio,
          lessThan(BoardFrame.cellQuantum + 1e-6),
          reason: reason,
        );
        for (final value in [frame.boardCenter.dx, frame.boardCenter.dy]) {
          expect(
            (value * ratio).roundToDouble(),
            closeTo(value * ratio, 1e-6),
            reason: reason,
          );
        }
      }
    }
  });

  test('every detail sprite lands on whole pixels at any decode density', () {
    for (final level in levels) {
      final json =
          jsonDecode(
                File(
                  'assets/original/campaign/pencils-${level.number}.json',
                ).readAsStringSync(),
              )
              as Map<String, dynamic>;
      final density = (json['size'] as num) / (json['span'] as num);
      final grid = density.round() / BoardFrame.cellQuantum;
      final entries = (json['entries'] as Map<String, dynamic>)
          .cast<String, List<dynamic>>();
      for (final MapEntry(key: name, value: entry) in entries.entries) {
        for (final value in entry) {
          expect(
            (value as num) % grid,
            0,
            reason: '$name on level ${level.number} is off the grid',
          );
        }
      }
      // So a decode at d px per cell (a multiple of 4) scales every
      // position and size by d / density, a whole number of pixels.
      for (final device in [72, 92, 116, 140, 236]) {
        final scale = device / density.round();
        for (final entry in entries.values) {
          for (final value in entry) {
            final scaled = (value as num) * scale;
            expect(scaled, closeTo(scaled.roundToDouble(), 1e-6));
          }
        }
      }
    }
  });
}
