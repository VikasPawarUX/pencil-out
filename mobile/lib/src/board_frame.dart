import 'dart:math' as math;

import 'package:flutter/widgets.dart';

import 'level.dart';

/// Source camera fit in logical pixels. The baked layers already contain the
/// 27° orthographic projection and 0.035-radian notebook rotation.
class BoardFrame {
  BoardFrame(Level level, Size viewport, EdgeInsets safeArea)
    : this._(level, viewport, _scale(level, viewport, safeArea));

  BoardFrame._(Level level, Size viewport, double scale)
    : textureSpan = level.number <= 2
          ? 6
          : math.max(level.width, level.height) + 2.6,
      // The visible board (paper, frame, its thickness and shadow) sits
      // [visualDrop] below the camera centre: lift it so the board itself is
      // centred on the screen.
      boardCenter = Offset(
        viewport.width / 2,
        viewport.height / 2 - visualDrop * scale,
      ),
      pixelsPerUnit = scale;

  /// How far below the camera centre the baked board's visible bounds are
  /// centred, in board units (0.13–0.16 across every baked board).
  static const visualDrop = .14;

  final Offset boardCenter;
  final double textureSpan;
  final double pixelsPerUnit;

  static double topInset(Size size, EdgeInsets safe) =>
      safe.top +
      (size.width <= 350
          ? 97
          : size.width <= 420
          ? 100
          : 110);

  static double bottomInset(Size size, EdgeInsets safe) =>
      safe.bottom + (size.width <= 420 ? 94 : 102);

  static double _scale(Level level, Size size, EdgeInsets safe) {
    final availableWidth = math.max(
      1,
      size.width - 2 * (math.max(safe.left, safe.right) + 12),
    );
    // Centred on the screen, so it must clear the taller of the two HUD
    // bands on both sides.
    final availableHeight = math.max(
      1,
      size.height - 2 * math.max(topInset(size, safe), bottomInset(size, safe)),
    );
    final frame = (3.2 + level.pencils.length * .42).clamp(4.2, 6.5);
    final halfWidth = math.max(level.width, frame) / 2 + .34 + .44;
    final halfDepth = math.max(level.height, frame) / 2 + .34 + .46 + .19;
    final halfX = halfWidth * math.cos(.035) + halfDepth * math.sin(.035);
    final halfY =
        (halfDepth * math.cos(.035) + halfWidth * math.sin(.035)) *
            math.cos(27 * math.pi / 180) +
        .06 * math.sin(27 * math.pi / 180);
    return math.min(
      118,
      math.min(availableWidth / (2 * halfX), availableHeight / (2 * halfY)),
    );
  }

  Offset project(double x, double z) => Offset(
    (x * math.cos(.035) + z * math.sin(.035)) * pixelsPerUnit,
    (-x * math.sin(.035) + z * math.cos(.035)) *
        math.cos(27 * math.pi / 180) *
        pixelsPerUnit,
  );

  Offset cellCenter(Level level, Cell cell) =>
      boardCenter +
      project(cell.x - (level.width - 1) / 2, cell.y - (level.height - 1) / 2) -
      Offset(0, pixelsPerUnit * .10);

  ({double x, double y}) boardPoint(Level level, Offset point) {
    final relative = (point - boardCenter) / pixelsPerUnit;
    final x = relative.dx;
    final z =
        (relative.dy + .229 * math.sin(27 * math.pi / 180)) /
        math.cos(27 * math.pi / 180);
    return (
      x: x * math.cos(.035) - z * math.sin(.035) + (level.width - 1) / 2,
      y: x * math.sin(.035) + z * math.cos(.035) + (level.height - 1) / 2,
    );
  }

  Rect get textureRect => Rect.fromCenter(
    center: boardCenter,
    width: pixelsPerUnit * textureSpan,
    height: pixelsPerUnit * textureSpan,
  );
}
