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
  CampaignFlight(
    this.pencil,
    this.move,
    this.level, {
    this.bumpTarget,
    this.viewportReach = 14,
  });

  /// Extra travel in board cells to clear the viewport after leaving paper.
  final double viewportReach;

  final double? bumpTarget;

  final Level level;

  final Pencil pencil;
  final MemberMove move;

  // Each leg has its own centreline. No interpolated segment ever spans
  // the gap between a pair of mouths. A failed trip rewinds the same clock.
  static const speed = 12.0;
  static const intake = .13;
  late final legs = _legs();
  List<
    ({
      PencilCenterline line,
      double start,
      double end,
      double distance,
      Transit? portal,
      int offset,
    })
  >
  _legs() {
    final result =
        <
          ({
            PencilCenterline line,
            double start,
            double end,
            double distance,
            Transit? portal,
            int offset,
          })
        >[];
    final stop = move.collisionIndex ?? move.route.length;
    var start = 0.0;
    var offset = 0;
    var body = _body;
    for (final portal in <Transit?>[
      ...move.transits.where((t) => t.entranceSteps <= stop),
      null,
    ]) {
      final end = portal?.entranceSteps ?? stop;
      final segment = move.route.sublist(offset, end);
      final last = segment.lastOrNull ?? body.last;
      final turns = move.bounces.where((b) => b.step > offset && b.step <= end);
      final extra = turns.lastOrNull?.step == end;
      if (extra) segment.add(turns.last.outgoing.step(last));
      final line = PencilCenterline(
        body,
        width: level.width,
        height: level.height,
        tail: pencil.doubleHeaded ? .42 : .36,
        route: segment,
      );
      final distance =
          line.end -
          line.head -
          (extra ? 1 : 0) +
          (portal != null
              ? 0
              : bumpTarget == null
              ? _length + 1.2
              : .18);
      final until = start + distance / speed;
      result.add((
        line: line,
        start: start,
        end: until,
        distance: distance,
        portal: portal,
        offset: offset,
      ));
      if (portal == null) break;
      start = until + intake;
      offset = end + 1;
      final dir = Direction.between(
        segment.length > 1 ? segment[segment.length - 2] : body.last,
        portal.entrance,
      );
      body = [
        for (int k = pencil.cells.length - 1; k >= 0; k--)
          (x: portal.exit.x - dir.dx * k, y: portal.exit.y - dir.dy * k),
      ];
    }
    return result;
  }

  ({PencilCenterline line, double distance, double scale}) journey(
    double time,
  ) {
    final clock = bumpTarget == null
        ? time
        : math.min(time, math.max(0.0, duration - time));
    final leg = legs.lastWhere((l) => clock >= l.start);
    // A successful final leg continues on its outgoing tangent while the
    // trail fades. Only intake and collision legs stop at their endpoint.
    final travel = (clock - leg.start) * speed;
    final d = leg.portal == null && bumpTarget == null
        ? travel
        : travel.clamp(0.0, leg.distance);
    final emerge = leg.offset == 0 ? 1.0 : (d / _length).clamp(0.0, 1.0);
    final enter = leg.portal == null
        ? 1.0
        : 1 -
              math
                  .pow(((clock - leg.end) / intake).clamp(0.0, 1.0), 2)
                  .toDouble();
    return (line: leg.line, distance: d, scale: emerge * enter);
  }

  double get portalCloseTime => legs.first.end + intake;
  double get _travel => legs.first.distance;
  double get _approach => legs.first.end;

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

  double get _leaveDistance =>
      _length -
      .42 +
      move.route.length -
      move.bounces.length * (1 - math.pi / 4) +
      .94;

  /// A move that turns on a rubber: drawn along its route (see
  /// [CampaignPencilWarp]) instead of sliding straight.
  bool get routed => move.bounces.isNotEmpty || move.transits.isNotEmpty;

  List<Cell> get _body =>
      move.tip == Tip.head ? pencil.cells : pencil.cells.reversed.toList();

  /// The route up to its last turn before the portal (or the end), plus one
  /// cell past that turn so the line leaves in the new direction.
  static List<Cell> _turning(List<Cell> route, Iterable<Bounce> turns) {
    if (turns.isEmpty) return const [];
    final last = turns.map((b) => b.step).reduce(math.max) - 1;
    final outgoing = turns.firstWhere((b) => b.step - 1 == last).outgoing;
    return [...route.take(last + 1), outgoing.step(route[last])];
  }

  /// The centreline the pencil follows from where it lies: through its
  /// turns, and for a portal move up to the entrance.
  late final PencilCenterline path = PencilCenterline(
    _body,
    width: level.width,
    height: level.height,
    tail: pencil.doubleHeaded ? .42 : .36,
    route: move.transit != null
        ? move.route.take(move.transit!.entranceSteps).toList()
        : _turning(move.route, move.bounces),
  );

  double get entranceArc => path.end;

  List<({double time, int rubber})> get bounceTimes {
    final out = <({double time, int rubber})>[];
    for (final b in move.bounces) {
      if (b.step > (move.collisionIndex ?? move.route.length)) continue;
      final leg = move.transit == null
          ? null
          : legs.lastWhere((l) => l.offset < b.step);
      final offset = leg?.offset ?? 0;
      final d = math.max(
        .05,
        b.step -
            offset -
            .45 -
            move.bounces
                    .where((o) => o.step > offset && o.step < b.step)
                    .length *
                (1 - math.pi / 4),
      );
      out.add((
        time: leg == null ? _timeAtDistance(d) : leg.start + d / speed,
        rubber: b.rubber.id,
      ));
    }
    return out;
  }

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
  double get impactTime =>
      move.transit != null ? legs.last.end : .07 + .045 * (bumpTarget ?? 0);
  double get hopTime =>
      _timeAtDistance(math.max(.25, _leaveDistance - _length + .3));
  double get portalInTime => _approach;

  double get leaveTime =>
      move.transit != null ? legs.last.end : _timeAtDistance(_leaveDistance);

  double get duration {
    final bump = bumpTarget;
    if (bump != null && move.transit != null) return impactTime * 2 + .09;
    if (bump != null) return .31 + .08 * bump;
    // The run itself, and the trail it leaves until it has faded away.
    return math.max(
      move.transit != null
          ? leaveTime + viewportReach / speed
          : _timeAtDistance(_leaveDistance + 14),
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
      return math.min(_travel, time * speed);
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
      var x = startX + dx * travel, z = startZ + dz * travel;
      if (routed) {
        final at = path.sample(path.head + .39 + travel).position;
        x = at.dx;
        z = at.dy;
      }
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
    final portal = move.transit;
    final direction = move.direction;
    final initial = frame.cellCenter(level, startingTip);
    final deviceOrigin = frame.textureRect.topLeft;
    Offset shift(double steps) =>
        frame.project(direction.dx * steps, direction.dy * steps);
    if (portal != null) {
      final sample = journey(time);
      final pos = sample.line
          .sample(sample.line.head + sample.distance)
          .position;
      return (
        offset:
            frame.textureRect.center + frame.project(pos.dx, pos.dy) - initial,
        pivot: initial - deviceOrigin,
        scale: sample.scale,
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
  }) : line = flight.routed
           ? flight.path
           : PencilCenterline(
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

  /// A move that turns on rubbers: every phase is drawn along centrelines
  /// (the path to the portal or out, and the path beyond the exit), each
  /// texture point keeping its arc position along the (straight) pencil.
  void _paintRouted(Canvas canvas, BoardFrame frame, Size size, double time) {
    final portal = flight.move.transit;
    var target = line;
    var distance = flight._distance(time);
    var scale = 1.0;
    double lift = 0;
    if (portal != null) {
      final state = flight.journey(time);
      target = state.line;
      distance = state.distance;
      scale = state.scale;
      if (scale <= .001) return;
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
      final moved = target.sample(
        target.head + distance + (arc - line.head) * scale,
      );
      for (final side in [-.47, .47]) {
        Offset edge(CenterlineSample sample) =>
            sample.position +
            Offset(-sample.tangent.dy, sample.tangent.dx) * side;
        final previous = edge(original);
        final current = moved.position + (edge(moved) - moved.position) * scale;
        final sourcePoint =
            frame.project(previous.dx, previous.dy) / frame.pixelsPerUnit;
        positions.add(
          center +
              frame
                  .project(current.dx, current.dy)
                  .translate(0, -lift * frame.pixelsPerUnit),
        );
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
        ..filterQuality = FilterQuality.medium,
    );
    vertices.dispose();
  }

  void paint(Canvas canvas, BoardFrame frame, Size size, double time) {
    if (flight.routed) return _paintRouted(canvas, frame, size, time);
    final distance = flight._distance(time);
    double lift = 0;
    if (flight.bumpTarget == null) {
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
        final target =
            center + movedPoint.translate(0, -lift * frame.pixelsPerUnit);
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
        ..filterQuality = FilterQuality.medium,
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
