import 'dart:math' as math;
import 'dart:ui';

import 'level.dart';

typedef CenterlineSample = ({Offset position, Offset tangent});

/// Arc-length parameterization of the original rounded grid route.
///
/// [route] continues the line past the head: the cells the tip passes on
/// its way out, so a bounced pencil follows its rubber turns. [head] stays
/// the arc length of the pencil's own head cell; [end] is where the given
/// points stop (past it the line runs straight on).
class PencilCenterline {
  PencilCenterline(
    List<Cell> cells, {
    required int width,
    required int height,
    required double tail,
    List<Cell> route = const [],
  }) {
    final points = [...cells, ...route]
        .map(
          (cell) => Offset(cell.x - (width - 1) / 2, cell.y - (height - 1) / 2),
        )
        .toList(growable: false);
    final headIndex = cells.length - 1;
    _initial = points[1] - points.first;
    _endDirection = points.last - points[points.length - 2];
    _start = points.first - _initial * tail;
    _end = points.last;
    var current = _start;
    var distance = 0.0;
    void line(Offset end) {
      final delta = end - current;
      final length = delta.distance;
      if (length > 1e-6) {
        _segments.add(_Straight(distance, length, current, delta / length));
        distance += length;
      }
      current = end;
    }

    const radius = .5;
    double? headAt;
    for (var i = 1; i + 1 < points.length; i++) {
      final before = points[i] - points[i - 1];
      final after = points[i + 1] - points[i];
      if (i == headIndex) headAt = distance + (points[i] - current).distance;
      if (before == after) continue;
      final corner = points[i];
      line(corner - before * radius);
      const turnLength = math.pi / 2 * radius;
      _segments.add(
        _Turn(
          distance,
          turnLength,
          corner - before * radius + after * radius,
          before,
          after,
        ),
      );
      distance += turnLength;
      current = corner + after * radius;
    }
    line(_end);
    end = distance;
    head = headAt ?? distance;
  }

  late final Offset _start, _initial, _end, _endDirection;
  late final double head;
  late final double end;
  final _segments = <_Segment>[];

  CenterlineSample sample(double distance) {
    if (distance <= 0) {
      return (position: _start + _initial * distance, tangent: _initial);
    }
    if (distance >= end) {
      return (
        position: _end + _endDirection * (distance - end),
        tangent: _endDirection,
      );
    }
    final segment = _segments.firstWhere(
      (segment) => distance <= segment.start + segment.length,
    );
    return segment.sample(distance - segment.start);
  }
}

sealed class _Segment {
  const _Segment(this.start, this.length);
  final double start, length;
  CenterlineSample sample(double distance);
}

class _Straight extends _Segment {
  const _Straight(super.start, super.length, this.origin, this.direction);
  final Offset origin, direction;

  @override
  CenterlineSample sample(double distance) =>
      (position: origin + direction * distance, tangent: direction);
}

class _Turn extends _Segment {
  const _Turn(super.start, super.length, this.center, this.before, this.after);
  final Offset center, before, after;

  @override
  CenterlineSample sample(double distance) {
    final angle = distance / length * math.pi / 2;
    final cosine = math.cos(angle);
    final sine = math.sin(angle);
    return (
      position: center + ((before * sine) - (after * cosine)) * .5,
      tangent: before * cosine + after * sine,
    );
  }
}
