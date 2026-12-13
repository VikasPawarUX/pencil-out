import 'dart:math' as math;

import 'package:flutter/widgets.dart';

import 'level.dart';

/// Source camera fit in logical pixels. The baked layers already contain the
/// 27° orthographic projection and 0.035-radian notebook rotation.
class BoardFrame {
  /// With [devicePixelRatio], the board is pixel-aligned for crisp art:
  /// a cell spans a whole multiple of [cellQuantum] device pixels (rounded
  /// down, so it still fits) and the board centre sits on a device pixel.
  /// The detail artwork is baked on a matching grid, so every sprite then
  /// lands exactly on the screen's pixels with no resampling blur.
  BoardFrame(
    Level level,
    Size viewport,
    EdgeInsets safeArea, {
    double? devicePixelRatio,
  }) : this._(level, viewport, safeArea, _halfExtent(level), devicePixelRatio);

  BoardFrame._(
    Level level,
    Size viewport,
    EdgeInsets safe,
    Offset halfExtent,
    double? ratio,
  ) : this._fit(
        level,
        viewport,
        _aligned(_scale(viewport, safe, halfExtent), ratio),
        ratio,
      );

  BoardFrame._fit(Level level, Size viewport, double scale, double? ratio)
    : viewportReach =
          viewport.longestSide / (2 * scale * math.cos(27 * math.pi / 180)) + 1,
      textureSpan = level.usePrototype
          ? 6
          : math.max(level.width, level.height) + 2.6,
      // The visible board (paper, frame, its thickness and shadow) sits
      // [visualDrop] below the camera centre: lift it so the board itself is
      // centred on the screen.
      boardCenter = _snap(
        Offset(viewport.width / 2, viewport.height / 2 - visualDrop * scale),
        ratio,
      ),
      pixelsPerUnit = scale;

  /// Device pixels per cell come in steps of this many (see the constructor).
  static const cellQuantum = 4;

  static double _aligned(double scale, double? ratio) {
    if (ratio == null || ratio <= 0) return scale;
    final device = scale * ratio;
    final steps = math.max(1, (device / cellQuantum + 1e-6).floor());
    return steps * cellQuantum / ratio;
  }

  static Offset _snap(Offset point, double? ratio) =>
      ratio == null || ratio <= 0
      ? point
      : Offset(
          (point.dx * ratio).roundToDouble() / ratio,
          (point.dy * ratio).roundToDouble() / ratio,
        );

  /// How far below the camera centre the baked board's visible bounds are
  /// centred, in board units (0.13–0.16 across every baked board).
  static const visualDrop = .14;

  final Offset boardCenter;

  /// Projected half-screen plus one cell for the shadow and board offset.
  final double viewportReach;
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

  static Offset _halfExtent(Level level) {
    final frame = (3.2 + level.pencils.length * .42).clamp(4.2, 6.5);
    final halfWidth = math.max(level.width, frame) / 2 + .34 + .44;
    final halfDepth = math.max(level.height, frame) / 2 + .34 + .46 + .19;
    final halfX = halfWidth * math.cos(.035) + halfDepth * math.sin(.035);
    final halfY =
        (halfDepth * math.cos(.035) + halfWidth * math.sin(.035)) *
            math.cos(27 * math.pi / 180) +
        .06 * math.sin(27 * math.pi / 180);
    return Offset(halfX, halfY);
  }

  static double _scale(Size size, EdgeInsets safe, Offset halfExtent) {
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
    return math.min(
      118,
      math.min(
        availableWidth / (2 * halfExtent.dx),
        availableHeight / (2 * halfExtent.dy),
      ),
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
