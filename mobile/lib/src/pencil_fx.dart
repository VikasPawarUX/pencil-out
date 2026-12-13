import 'dart:async';
import 'dart:math' as math;
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/widgets.dart';

import 'board_frame.dart';
import 'level.dart';

/// `smooth` from the original creatureGeometry.ts.
double _smooth(double t) => t <= 0
    ? 0
    : t >= 1
    ? 1
    : t * t * (3 - 2 * t);

/// One pencil's small reactions, stepped by the game's ticker:
/// the jelly wobble (`CreatureView.jiggle`), the angry face of a blocker
/// (`setMood('angry', 0.7)`) and its contact dent (`ContactDentAnim`).
class PencilFx extends ChangeNotifier {
  double jelly = 0;
  double _jellyV = 0;
  double _angry = 0;
  ({double x, double y, int dx, int dy})? contact;
  double _contactTime = 0;
  double depth = 0;

  bool get active =>
      jelly != 0 || _jellyV != 0 || _angry > 0 || contact != null;
  bool get angry => _angry > 0;

  /// A gentle jelly wobble: `peak` is roughly the first squash (0.07 = 7%).
  void jiggle(double peak) {
    _jellyV += peak * 14;
    notifyListeners();
  }

  /// Hit by another pencil at board point ([x], [y]) moving along [dir].
  void hit(double x, double y, Direction dir) {
    _angry = .7;
    contact = (x: x, y: y, dx: dir.dx, dy: dir.dy);
    _contactTime = 0;
    depth = 0;
    notifyListeners();
  }

  void step(double dt) {
    if (!active) return;
    if (jelly != 0 || _jellyV != 0) {
      // Damped spring (~2.3 Hz), integrated in small steps for stability.
      final n = (dt / (1 / 120)).ceil().clamp(1, 20);
      final h = dt / n;
      for (var i = 0; i < n; i++) {
        _jellyV += (-210 * jelly - 13 * _jellyV) * h;
        jelly += _jellyV * h;
      }
      if (jelly.abs() < 1e-4 && _jellyV.abs() < 1e-3) jelly = _jellyV = 0;
    }
    if (_angry > 0) _angry = math.max(0, _angry - dt);
    if (contact != null) {
      _contactTime += dt;
      final progress = math.min(1.0, _contactTime / .18);
      if (progress == 1) {
        contact = null;
        depth = 0;
      } else {
        depth = .105 * math.sin(math.pi * math.sqrt(progress));
      }
    }
    notifyListeners();
  }

  /// Where board point [b] (in cells) moves to, in cells.
  ({double x, double y}) displace(Pencil pencil, ({double x, double y}) b) {
    var x = 0.0;
    var y = 0.0;
    if (jelly != 0) {
      // widthScale = 1 + jelly * 0.55: everything moves away from the
      // centreline (the body widens, its length stays).
      final q = _nearest(pencil, b);
      final k = jelly * .55;
      x += (b.x - q.x) * k;
      y += (b.y - q.y) * k;
    }
    final c = contact;
    if (c != null) {
      final rx = b.x - c.x;
      final ry = b.y - c.y;
      final dent = depth * _smooth(1 - (rx * rx + ry * ry) / .1);
      x += c.dx * dent;
      y += c.dy * dent;
    }
    return (x: x, y: y);
  }

  static ({double x, double y}) _nearest(
    Pencil pencil,
    ({double x, double y}) p,
  ) {
    final cells = pencil.cells;
    final points = <({double x, double y})>[
      for (final cell in cells) (x: cell.x.toDouble(), y: cell.y.toDouble()),
    ];
    // The body runs half a cell past each end cell's centre.
    if (points.length >= 2) {
      final a = points[0], b = points[1];
      points[0] = (x: a.x + (a.x - b.x) * .5, y: a.y + (a.y - b.y) * .5);
      final z = points[points.length - 1], w = points[points.length - 2];
      points[points.length - 1] = (
        x: z.x + (z.x - w.x) * .5,
        y: z.y + (z.y - w.y) * .5,
      );
    } else {
      return points.first;
    }
    var best = points.first;
    var bestDistance = double.infinity;
    for (var i = 0; i + 1 < points.length; i++) {
      final a = points[i], b = points[i + 1];
      final vx = b.x - a.x, vy = b.y - a.y;
      final length = vx * vx + vy * vy;
      final t = length == 0
          ? 0.0
          : (((p.x - a.x) * vx + (p.y - a.y) * vy) / length).clamp(0.0, 1.0);
      final q = (x: a.x + vx * t, y: a.y + vy * t);
      final d = (p.x - q.x) * (p.x - q.x) + (p.y - q.y) * (p.y - q.y);
      if (d < bestDistance) {
        bestDistance = d;
        best = q;
      }
    }
    return best;
  }
}

/// How a board obstacle reacts to a bump or a tap: a board-axis scale and a
/// nudge (in cells), drawn by the obstacle painter.
typedef ObstacleShape = ({double sx, double sy, double nx, double ny});

abstract class ObstacleFx extends ChangeNotifier {
  bool get active;
  void bump(int dx, int dy, {bool soft = false});
  void step(double dt);
  ObstacleShape get shape;
}

/// The wooden block's reaction: it is solid, so it never squashes. A pencil
/// knocking into it gives it a tiny, quickly damped knock along the hit; a
/// direct tap gives the faintest press. Same 0.34 s as the rubber's.
class WoodBlockFx extends ObstacleFx {
  double _t = 1;
  int _dx = 0;
  int _dy = 0;
  bool _soft = false;

  @override
  bool get active => _t < 1;

  @override
  void bump(int dx, int dy, {bool soft = false}) {
    _t = 0;
    _dx = dx;
    _dy = dy;
    _soft = soft;
    notifyListeners();
  }

  @override
  void step(double dt) {
    if (!active) return;
    _t = math.min(1, _t + dt / .34);
    notifyListeners();
  }

  @override
  ObstacleShape get shape {
    if (!active) return (sx: 1, sy: 1, nx: 0, ny: 0);
    final u = _t;
    if (_soft) {
      final press = 1 - .025 * math.sin(u * math.pi);
      return (sx: press, sy: press, nx: 0, ny: 0);
    }
    // A short shove away from the pencil, a small rebound, then still.
    final knock = .035 * math.sin(u * math.pi * 3) * math.exp(-4.5 * u);
    return (sx: 1, sy: 1, nx: _dx * knock, ny: _dy * knock);
  }
}

/// The source's `RubberBumpAnim`, kept as it is for the coming Bouncy Rubber
/// (not on any board today): the rubber gives a little and springs back;
/// `soft` is a direct tap (squash only, no push).
class RubberFx extends ObstacleFx {
  double _t = 1;
  int _dx = 0;
  int _dy = 0;
  bool _soft = false;

  @override
  bool get active => _t < 1;

  @override
  void bump(int dx, int dy, {bool soft = false}) {
    _t = 0;
    _dx = dx;
    _dy = dy;
    _soft = soft;
    notifyListeners();
  }

  @override
  void step(double dt) {
    if (!active) return;
    _t = math.min(1, _t + dt / .34);
    notifyListeners();
  }

  /// Board-axis scale and nudge (in cells) for the rubber block.
  @override
  ObstacleShape get shape {
    if (!active) return (sx: 1, sy: 1, nx: 0, ny: 0);
    final u = _t;
    final k = math.sin(u * math.pi) * (1 - u * .5);
    final squash = .07 * k;
    final press = _soft ? 0.0 : math.sin(math.pi * math.sqrt(u)) * .14;
    final spread = 1 + squash * .35;
    return (
      sx: spread - _dx.abs() * press,
      sy: spread - _dy.abs() * press,
      nx: _dx * press * .16,
      ny: _dy * press * .16,
    );
  }
}

/// `PopInAnim`: an elastic pop from nothing over 0.45 s after [delay], as
/// board obstacles appear with the board.
double obstaclePopIn(double time, double delay) {
  final u = (time - delay) / .45;
  if (u < 0) return 0;
  final k = math.min(1.0, u);
  return u >= 1 ? 1 : math.max(0, 1 - math.exp(-6 * k) * math.cos(k * 10));
}

/// A baked sprite: [source] in [image], drawn at [dst] in layer space.
class FxSprite {
  const FxSprite(this.image, this.source, this.dst);
  final ui.Image image;
  final Rect source;
  final Rect dst;
}

typedef FxSpriteLookup = FxSprite? Function(String layer, Size size);

/// Draws a pencil sprite through [PencilFx]: warped by the jelly and dent,
/// with the baked angry face on top while it lasts.
class PencilFxPainter extends CustomPainter {
  PencilFxPainter({
    required this.fx,
    required this.lookup,
    required this.layer,
    required this.angryLayer,
    required this.frame,
    required this.level,
    required this.pencil,
    required this.origin,
    this.wake,
    this.ghostLayer,
  }) : super(repaint: Listenable.merge([fx, ?wake]));

  final PencilFx fx;
  final FxSpriteLookup lookup;
  final String layer;
  final String? angryLayer;
  final BoardFrame frame;
  final Level level;
  final Pencil pencil;

  /// The layer's top-left in board-frame coordinates.
  final Offset origin;
  final Animation<double>? wake;
  final String? ghostLayer;

  Offset _warp(Offset local) {
    final b = frame.boardPoint(level, local + origin);
    final d = fx.displace(pencil, b);
    return local + frame.project(d.x, d.y);
  }

  @override
  void paint(Canvas canvas, Size size) {
    final warp = fx.jelly != 0 || fx.contact != null ? _warp : null;
    final fade = wake?.value;
    if (fade != null && ghostLayer != null) {
      final shown = 1 - (1 - fade) * (1 - fade);
      final ghost = lookup(ghostLayer!, size);
      if (ghost != null) drawSprite(canvas, ghost, warp, 1 - shown);
      final body = lookup(layer, size);
      if (body != null) drawSprite(canvas, body, warp, shown);
      return;
    }
    final body = lookup(layer, size);
    if (body != null) drawSprite(canvas, body, warp);
    if (fx.angry && angryLayer != null) {
      final face = lookup(angryLayer!, size);
      if (face != null) drawSprite(canvas, face, warp);
    }
  }

  @override
  bool shouldRepaint(PencilFxPainter oldDelegate) => true;
}

/// Draws [sprite], optionally through a mesh warp of its destination.
void drawSprite(
  Canvas canvas,
  FxSprite sprite,
  Offset Function(Offset)? warp, [
  double opacity = 1,
]) {
  if (opacity <= 0) return;
  if (opacity < 1) {
    canvas.saveLayer(null, Paint()..color = Color.fromRGBO(0, 0, 0, opacity));
  }
  if (warp == null) {
    canvas.drawImageRect(
      sprite.image,
      sprite.source,
      sprite.dst,
      Paint()..filterQuality = FilterQuality.medium,
    );
  } else {
    final dst = sprite.dst;
    final src = sprite.source;
    final columns = (dst.width / 5).ceil().clamp(2, 80);
    final rows = (dst.height / 5).ceil().clamp(2, 80);
    final positions = Float32List((columns + 1) * (rows + 1) * 2);
    final coordinates = Float32List(positions.length);
    var o = 0;
    for (var j = 0; j <= rows; j++) {
      for (var i = 0; i <= columns; i++) {
        final u = i / columns, v = j / rows;
        final p = warp(
          Offset(dst.left + dst.width * u, dst.top + dst.height * v),
        );
        positions[o] = p.dx;
        positions[o + 1] = p.dy;
        coordinates[o] = src.left + src.width * u;
        coordinates[o + 1] = src.top + src.height * v;
        o += 2;
      }
    }
    final indices = Uint16List(columns * rows * 6);
    o = 0;
    for (var j = 0; j < rows; j++) {
      for (var i = 0; i < columns; i++) {
        final a = j * (columns + 1) + i;
        final b = a + 1;
        final c = a + columns + 1;
        final d = c + 1;
        indices.setAll(o, [a, b, c, b, d, c]);
        o += 6;
      }
    }
    final vertices = ui.Vertices.raw(
      VertexMode.triangles,
      positions,
      textureCoordinates: coordinates,
      indices: indices,
    );
    canvas.drawVertices(
      vertices,
      BlendMode.srcOver,
      Paint()
        ..filterQuality = FilterQuality.medium
        ..shader = ImageShader(
          sprite.image,
          TileMode.decal,
          TileMode.decal,
          Matrix4.identity().storage,
          filterQuality: FilterQuality.medium,
        ),
    );
    vertices.dispose();
  }
  if (opacity < 1) canvas.restore();
}

/// Idle life (`CreatureView.updateIdle`): each pencil blinks for 0.13 s
/// every 2.4–5.9 s and now and then glances straight ahead ('center') for
/// 0.7–1.4 s every 3.5–8.5 s, starting at the source's per-pencil offsets.
/// Stepped at 20 Hz while play is live; notifies only when a face changes.
class IdleEyes extends ChangeNotifier {
  final _eyes = <int, _Eyes>{};
  final _random = math.Random();
  Timer? _timer;
  bool Function() _active = () => false;
  Iterable<int> Function() _pencils = () => const [];

  /// The face frame [id] shows now: 'blink', 'center' or null (its look).
  String? frameOf(int id) => _eyes[id]?.frame;

  /// Runs while [active], for the pencils [pencils] gives.
  void start({
    required bool Function() active,
    required Iterable<int> Function() pencils,
  }) {
    _active = active;
    _pencils = pencils;
    _timer ??= Timer.periodic(const Duration(milliseconds: 50), (_) {
      if (_active()) step(.05, _pencils());
    });
  }

  void step(double dt, Iterable<int> ids) {
    var changed = false;
    final live = ids.toSet();
    _eyes.removeWhere((id, eyes) {
      if (live.contains(id)) return false;
      changed |= eyes.frame != null;
      return true;
    });
    for (final id in live) {
      final eyes = _eyes.putIfAbsent(id, () => _Eyes(id));
      final before = eyes.frame;
      eyes.step(dt, _random);
      changed |= eyes.frame != before;
    }
    if (changed) notifyListeners();
  }

  /// A new board: every pencil back to its look and its first-blink delay.
  void reset() {
    final shown = _eyes.values.any((eyes) => eyes.frame != null);
    _eyes.clear();
    if (shown) notifyListeners();
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }
}

class _Eyes {
  _Eyes(int id)
    : _blinkIn = 1 + (id * .73) % 3.5,
      _glanceIn = 2.5 + (id * 1.37) % 5;

  double _blinkIn, _glanceIn;
  double _blinkLeft = 0, _glanceLeft = 0;

  String? get frame => _blinkLeft > 0
      ? 'blink'
      : _glanceLeft > 0
      ? 'center'
      : null;

  void step(double dt, math.Random random) {
    _blinkIn -= dt;
    if (_blinkIn <= 0) {
      _blinkLeft = .13;
      _blinkIn = 2.4 + random.nextDouble() * 3.5;
    }
    if (_blinkLeft > 0) _blinkLeft -= dt;
    _glanceIn -= dt;
    if (_glanceIn <= 0) {
      _glanceLeft = .7 + random.nextDouble() * .7;
      _glanceIn = 3.5 + random.nextDouble() * 5;
    }
    if (_glanceLeft > 0) _glanceLeft -= dt;
  }
}

/// Draws one baked face overlay (a blink or a glance) over a pencil.
class FaceOverlayPainter extends CustomPainter {
  FaceOverlayPainter({required this.lookup, required this.layer});
  final FxSpriteLookup lookup;
  final String layer;

  @override
  void paint(Canvas canvas, Size size) {
    final face = lookup(layer, size);
    if (face != null) drawSprite(canvas, face, null);
  }

  @override
  bool shouldRepaint(FaceOverlayPainter oldDelegate) =>
      layer != oldDelegate.layer;
}
