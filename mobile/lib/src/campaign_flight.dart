import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/widgets.dart';

import 'board_frame.dart';
import 'centerline.dart';
import 'level.dart';
import 'pencil_motion.dart';
import 'puzzle.dart';

/// Camera-space movement of the source artwork for campaign boards.
class CampaignFlight {
  CampaignFlight(this.pencil, this.move, this.level, {this.bumpTarget});

  final double? bumpTarget;

  final Level level;

  final Pencil pencil;
  final MemberMove move;

  double get _travel => math.max(0, (move.transit?.entranceSteps ?? 0) - .42);
  double get _approach => .1 + _travel * .055;
  double get portalCloseTime => _approach + .17;

  double get _length {
    var length = pencil.cells.length - 1 + (pencil.doubleHeaded ? .84 : .78);
    for (var i = 1; i + 1 < pencil.cells.length; i++) {
      if (Direction.between(pencil.cells[i - 1], pencil.cells[i]) !=
          Direction.between(pencil.cells[i], pencil.cells[i + 1])) {
        length -= 1 - math.pi / 4;
      }
    }
    return length;
  }

  double get _leaveDistance => _length - .42 + move.route.length + .94;

  static const _wind = .14;
  static const _capTime = (34 - 10) / 85;
  double _timeAtDistance(double distance) {
    final capped = _distance(_wind + _capTime);
    return _wind +
        (distance < capped
            ? (math.sqrt(100 + 170 * distance) - 10) / 85
            : _capTime + (distance - capped) / 34);
  }

  /// When the sliding pencil passes each whole cell while it still drags
  /// on the board (until its tail hops over the page edge): the friction
  /// ticks. Empty for portal moves, which are pulled in rather than slid.
  List<double> get slideTicks {
    if (move.transit != null || bumpTarget != null) return const [];
    final hop = hopTime;
    return [
      for (var d = 1.0; _timeAtDistance(d) < hop; d += 1) _timeAtDistance(d),
    ];
  }

  /// Source event times: the bump's contact (`BumpAnim.onImpact`), the hop
  /// over the page edge (`EscapeAnim.onHop`), and the portal intake/emerge.
  double get impactTime => .07 + .045 * (bumpTarget ?? 0);
  double get hopTime =>
      _timeAtDistance(math.max(.25, _leaveDistance - _length + .3));
  double get portalInTime => _approach;

  double get leaveTime => move.transit != null
      ? portalCloseTime + .19 + (move.transit!.exitSteps + 1.15) / 16
      : _timeAtDistance(_leaveDistance);

  double get duration {
    final bump = bumpTarget;
    if (bump != null) return .31 + .08 * bump;
    // The run itself, and the trail it leaves until it has faded away.
    return math.max(
      move.transit != null ? leaveTime : _timeAtDistance(_leaveDistance + 14),
      trailFade + .55,
    );
  }

  /// When the pencil is gone from the board (the source disposes its view).
  double get _removedTime => move.transit != null
      ? leaveTime
      : math.min(3, _timeAtDistance(_leaveDistance + 14));

  /// The tip's travel along its exit at [time] (the trail's sample point).
  double _tipTravel(double time) {
    if (move.transit != null) {
      return _travel * math.pow((time / _approach).clamp(0.0, 1.0), 2);
    }
    return _distance(time);
  }

  List<TrailPoint>? _trail;
  double _trailFade = double.infinity;

  /// `PencilTrailAnim`, stepped at the source's 60 fps as the level 1–2 bake
  /// does: each frame samples the tip, adds a point after every 0.035 of
  /// stroke while the tip is on the page, and starts fading 0.3 s after the
  /// tip's last frame on the page (or the pencil has gone).
  List<TrailPoint> get trail {
    final cached = _trail;
    if (cached != null) return cached;
    final points = <TrailPoint>[];
    if (bumpTarget != null) return _trail = points;
    const dt = 1 / 60;
    final tipCell = move.tip == Tip.head
        ? pencil.cells.last
        : pencil.cells.first;
    final dx = move.direction.dx, dz = move.direction.dy;
    final startX = tipCell.x - (level.width - 1) / 2 + dx * .39;
    final startZ = tipCell.y - (level.height - 1) / 2 + dz * .39;
    final halfWidth = level.width / 2 + .34 - .04;
    final halfDepth = level.height / 2 + .34 - .04;
    double? lastOnPaper;
    for (var frame = 0; frame < 60 * 4; frame++) {
      final time = frame * dt;
      final travel = _tipTravel(time);
      final x = startX + dx * travel, z = startZ + dz * travel;
      final inside =
          x.abs() <= halfWidth && z.abs() <= halfDepth && time < _removedTime;
      if (inside) {
        lastOnPaper = time;
        final previous = points.isEmpty ? null : points.last;
        final step = previous == null
            ? 0.0
            : math.sqrt(
                (x - previous.x) * (x - previous.x) +
                    (z - previous.z) * (z - previous.z),
              );
        if ((previous == null || step > .035) && points.length < 160) {
          points.add((
            time: time,
            x: x,
            z: z,
            distance: (previous?.distance ?? 0) + step,
          ));
        }
      } else if (lastOnPaper != null) {
        break;
      }
    }
    // Faded 0.3 s after the tip's last frame on the paper.
    _trailFade = (lastOnPaper ?? 3) + .3;
    if (_trailFade.isInfinite) _trailFade = 4;
    return _trail = points;
  }

  /// When the trail starts to fade and erase from its start (0.55 s).
  double get trailFade {
    trail;
    return _trailFade;
  }

  double _distance(double time) {
    final bump = bumpTarget;
    if (bump != null) {
      final approach = .07 + .045 * bump;
      if (time < approach) return bump * math.pow(time / approach, 2);
      final u = ((time - approach) / (.24 + .035 * bump)).clamp(0.0, 1.0);
      final retreat = math.max(0, (u - .16) / .84);
      return bump * math.pow(1 - retreat, 3);
    }
    if (time < _wind) return -.1 * math.sin(time / _wind * math.pi / 2);
    final t = time - _wind;
    final accelerating = math.min(t, _capTime);
    return 10 * accelerating +
        42.5 * accelerating * accelerating +
        34 * math.max(0, t - _capTime);
  }

  ({Offset offset, Offset pivot, double scale}) transform(
    BoardFrame frame,
    Level level,
    double time,
  ) {
    final startingTip = move.tip == Tip.head
        ? pencil.cells.last
        : pencil.cells.first;
    final portal = bumpTarget == null ? move.transit : null;
    final direction = move.direction;
    final initial = frame.cellCenter(level, startingTip);
    final deviceOrigin = frame.textureRect.topLeft;
    Offset shift(double steps) =>
        frame.project(direction.dx * steps, direction.dy * steps);
    if (portal != null) {
      if (time < _approach) {
        final part = (time / _approach).clamp(0.0, 1.0);
        return (
          offset: shift(_travel * part * part),
          pivot: initial - deviceOrigin,
          scale: 1,
        );
      }
      if (time < portalCloseTime) {
        final part = ((time - _approach) / .17).clamp(0.0, 1.0);
        return (
          offset: shift(_travel),
          pivot: initial - deviceOrigin,
          scale: 1 - part * part,
        );
      }
      final emerged = time - portalCloseTime;
      final part = (emerged / .19).clamp(0.0, 1.0);
      final scale = 1 - math.pow(1 - part, 3).toDouble();
      final exit = frame.cellCenter(level, portal.exit);
      return (
        offset:
            exit -
            initial +
            shift(scale * _length + math.max(0, emerged - .19) * 16),
        pivot: initial - deviceOrigin,
        scale: scale,
      );
    }
    if (bumpTarget != null) {
      return (
        offset: shift(_distance(time)),
        pivot: initial - deviceOrigin,
        scale: 1,
      );
    }
    final hopStart = _timeAtDistance(
      math.max(.25, _leaveDistance - _length + .3),
    );
    final hopPhase = ((time - hopStart) / .32).clamp(0.0, 1.0);
    final lift = math.sin(hopPhase * math.pi) * .55;
    return (
      offset: shift(
        _distance(time),
      ).translate(0, -lift * frame.pixelsPerUnit * .454),
      pivot: initial - deviceOrigin,
      scale: 1,
    );
  }
}

/// The pencil's exit trail on a campaign board: the source `PencilTrailAnim`.
class CampaignFlightTrail extends CustomPainter {
  const CampaignFlightTrail(
    this.frame,
    this.level,
    this.flight,
    this.time,
    this.graphite,
  );
  final BoardFrame frame;
  final Level level;
  final CampaignFlight flight;
  final double time;
  final ui.ImageShader graphite;

  @override
  void paint(Canvas canvas, Size size) {
    if (flight.bumpTarget != null) return;
    PencilTrailPainter.paintTrail(
      canvas,
      size,
      frame,
      flight.trail,
      time,
      flight.trailFade,
      flight.pencil.color,
      flight.pencil.id,
      graphite,
    );
  }

  @override
  bool shouldRepaint(CampaignFlightTrail oldDelegate) =>
      time != oldDelegate.time ||
      frame != oldDelegate.frame ||
      flight != oldDelegate.flight;
}

/// Reprojects the source pencil texture along its rounded path as it exits.
/// The atlas contains the actual Three.js paint, face, and sticker outline.
class CampaignPencilWarp {
  CampaignPencilWarp({
    required this.flight,
    required Level level,
    required this.image,
    required this.world,
    required this.sourceScale,
  }) : line = PencilCenterline(
         flight.move.tip == Tip.head
             ? flight.pencil.cells
             : flight.pencil.cells.reversed.toList(growable: false),
         width: level.width,
         height: level.height,
         tail: flight.pencil.doubleHeaded ? .42 : .36,
       ),
       shader = ui.ImageShader(
         image,
         TileMode.decal,
         TileMode.decal,
         Matrix4.identity().storage,
       );

  final CampaignFlight flight;
  final ui.Image image;
  final Rect world;
  final double sourceScale;
  final PencilCenterline line;
  final ui.ImageShader shader;

  void dispose() {
    shader.dispose();
    image.dispose();
  }

  void paint(Canvas canvas, BoardFrame frame, Size size, double time) {
    final portal = flight.bumpTarget == null ? flight.move.transit : null;
    final transform = flight.transform(frame, flight.level, time);
    var distance = flight._distance(time);
    double lift = 0;
    if (portal != null) {
      if (time < flight._approach) {
        final u = time / flight._approach;
        distance = flight._travel * u * u;
      } else if (time < flight.portalCloseTime) {
        distance = flight._travel;
      } else {
        distance = line.head + .50;
      }
    } else if (flight.bumpTarget == null) {
      final hopStart = flight._timeAtDistance(
        math.max(.25, flight._leaveDistance - flight._length + .3),
      );
      final phase = ((time - hopStart) / .32).clamp(0.0, 1.0);
      lift = math.sin(phase * math.pi) * .55 * .454;
    }
    final center = size.center(Offset.zero);
    final positions = <Offset>[];
    final uv = <Offset>[];
    final length = line.head + .42;
    final count = (length * 16).ceil();
    for (var i = 0; i <= count; i++) {
      final arc = -.18 + i / count * (length + .48);
      final original = line.sample(arc);
      final moved = line.sample(arc + distance);
      for (final side in [-.47, .47]) {
        Offset edge(CenterlineSample sample) =>
            sample.position +
            Offset(-sample.tangent.dy, sample.tangent.dx) * side;
        final previous = edge(original);
        final current = edge(moved);
        final sourcePoint =
            frame.project(previous.dx, previous.dy) / frame.pixelsPerUnit;
        final movedPoint = frame.project(current.dx, current.dy);
        var target =
            center + movedPoint.translate(0, -lift * frame.pixelsPerUnit);
        if (portal != null && time >= flight._approach) {
          final direction = flight.move.direction;
          final wasStraightened = time >= flight.portalCloseTime;
          final devicePivot = transform.pivot;
          if (wasStraightened) {
            final straightened = line.sample(line.head + .5);
            final shift = frame.project(
              straightened.position.dx - line.sample(line.head).position.dx,
              straightened.position.dy - line.sample(line.head).position.dy,
            );
            final advance = frame.project(
              direction.dx * length,
              direction.dy * length,
            );
            target =
                devicePivot +
                (target - devicePivot - shift - advance) * transform.scale +
                transform.offset;
          } else {
            target =
                devicePivot +
                (target - devicePivot) * transform.scale +
                transform.offset * (1 - transform.scale);
          }
        }
        positions.add(target);
        uv.add(
          Offset(
            (sourcePoint.dx - world.left) * sourceScale,
            (sourcePoint.dy - world.top) * sourceScale,
          ),
        );
      }
    }
    final vertices = ui.Vertices(
      ui.VertexMode.triangleStrip,
      positions,
      textureCoordinates: uv,
    );
    canvas.drawVertices(
      vertices,
      BlendMode.src,
      Paint()
        ..shader = shader
        ..filterQuality = FilterQuality.low,
    );
    vertices.dispose();
  }
}

class CampaignWarpPainter extends CustomPainter {
  const CampaignWarpPainter(this.frame, this.warp, this.time);
  final BoardFrame frame;
  final CampaignPencilWarp warp;
  final double time;

  @override
  void paint(Canvas canvas, Size size) => warp.paint(canvas, frame, size, time);

  @override
  bool shouldRepaint(CampaignWarpPainter oldDelegate) =>
      oldDelegate.frame != frame ||
      oldDelegate.warp != warp ||
      oldDelegate.time != time;
}
