// Board shapes, pieces and a fast route tracer for the campaign generator.
//
// The generator adapts its partial board to the same movement engine
// used by Flutter, then checks each completed predecessor in check.dart.
import 'dart:math';

import 'package:pencilout/src/level.dart';
import 'package:pencilout/src/puzzle.dart';

/// Board outlines. Cut-away paper is always open to the outside edge, so the
/// board never has an inner gap that could be mistaken for a portal.
enum Shape { rect, l, u, t, cross, stair, notch }

class Board {
  Board(this.width, this.height, this.mask, this.shape);

  final int width;
  final int height;
  final List<String> mask;
  final Shape shape;

  bool inside(Cell c) => c.x >= 0 && c.y >= 0 && c.x < width && c.y < height;
  bool paper(Cell c) => inside(c) && (mask.isEmpty || mask[c.y][c.x] == '#');

  Iterable<Cell> get cells sync* {
    for (var y = 0; y < height; y++) {
      for (var x = 0; x < width; x++) {
        final c = (x: x, y: y);
        if (paper(c)) yield c;
      }
    }
  }

  int get area => cells.length;

  static Board make(int w, int h, Shape shape, Random random) {
    final grid = List.generate(h, (_) => List.filled(w, true));
    void cut(int x0, int y0, int x1, int y1) {
      for (var y = max(0, y0); y < min(h, y1); y++) {
        for (var x = max(0, x0); x < min(w, x1); x++) {
          grid[y][x] = false;
        }
      }
    }

    final flipX = random.nextBool(), flipY = random.nextBool();
    switch (shape) {
      case Shape.rect:
        break;
      case Shape.l:
        // One corner cut away (about a quarter of the board).
        cut(w - max(1, w ~/ 3), 0, w, max(1, h ~/ 3));
      case Shape.u:
        // A notch out of the middle of one edge.
        final notch = w >= 6 ? 2 : 1;
        final left = (w - notch) ~/ 2;
        cut(left, 0, left + notch, max(1, h ~/ 3));
      case Shape.t:
        cut(0, h - max(1, h ~/ 3), max(1, w ~/ 4), h);
        cut(w - max(1, w ~/ 4), h - max(1, h ~/ 3), w, h);
      case Shape.cross:
        final corner = w >= 7 ? 2 : 1;
        cut(0, 0, corner, corner);
        cut(w - corner, 0, w, corner);
        cut(0, h - corner, corner, h);
        cut(w - corner, h - corner, w, h);
      case Shape.stair:
        // Steps down one side.
        final steps = min(3, min(w, h) - 3);
        for (var s = 0; s < steps; s++) {
          cut(w - steps + s, 0, w, s + 1);
        }
      case Shape.notch:
        // Asymmetric: one corner and an opposite side notch.
        cut(0, 0, 1, max(1, h ~/ 3));
        cut(w - 2, h - 1, w, h);
    }
    var rows = [
      for (var y = 0; y < h; y++)
        [for (var x = 0; x < w; x++) grid[y][x] ? '#' : '.'].join(),
    ];
    if (flipX) rows = [for (final r in rows) r.split('').reversed.join()];
    if (flipY) rows = rows.reversed.toList();
    if (rows.every((r) => !r.contains('.'))) rows = const [];
    return Board(w, h, rows, shape);
  }
}

typedef Rubber = ({Cell cell, bool slash});
typedef Hole = ({Cell a, Cell b});

/// Fixed pieces placed so far.
class Props {
  final portals = <Hole>[];
  final rubbers = <Rubber>[];
  final woods = <Cell>[];

  Map<Cell, (int, Cell)> get mouths => {
    for (final (i, p) in portals.indexed) ...{p.a: (i, p.b), p.b: (i, p.a)},
  };
  Map<Cell, Rubber> get rubberAt => {for (final r in rubbers) r.cell: r};

  Set<Cell> get cells => {
    for (final p in portals) ...[p.a, p.b],
    for (final r in rubbers) r.cell,
    ...woods,
  };

  Props copy() => Props()
    ..portals.addAll(portals)
    ..rubbers.addAll(rubbers)
    ..woods.addAll(woods);
}

class Route {
  Route(this.cells);
  final List<Cell> cells;
  final portals = <int>[];
  int? get portal => portals.firstOrNull;
  int entranceSteps = -1;
  final bounceAt = <int>[];
  bool cycle = false;
  bool self = false;
  bool badMouth = false;
  bool badRubber = false;

  bool get valid => !cycle && !self && !badMouth && !badRubber;

  /// Cells after the portal (the far side), or none.
  Iterable<Cell> get afterExit =>
      portal == null ? const [] : cells.skip(entranceSteps);

  /// Cells after the first turn, or none.
  Iterable<Cell> get afterBounce =>
      bounceAt.isEmpty ? const [] : cells.skip(bounceAt.first + 1);
}

/// The route of a tip leaving along [body] (tip last).
Route trace(
  Board board,
  Props props,
  List<Cell> body,
  Direction heading, {
  required bool canBounce,
  required bool taped,
}) {
  Map<String, int> point(Cell c) => {'x': c.x, 'y': c.y};
  final level = Level.fromJson({
    'width': board.width,
    'height': board.height,
    'level': 1,
    'arrows': [
      {
        'id': 0,
        'color': 0,
        'dir': heading.index,
        'cells': body.map(point).toList(),
        if (taped) 'tape': 1,
      },
    ],
    'holes': [
      for (final p in props.portals)
        {'entrance': point(p.a), 'exit': point(p.b)},
    ],
    'bounces': [
      for (final (i, r) in props.rubbers.indexed)
        {...point(r.cell), 'id': 2000 + i, 'orientation': r.slash ? '/' : '\\'},
    ],
  });
  final m = Puzzle(level).trace(0, Tip.head);
  final route = Route(m.route)
    ..cycle = m.cycle
    ..self = m.failure == 'self'
    ..badMouth = m.failure == 'connected portal'
    ..badRubber =
        m.failure == 'incompatible rubber' ||
        (!canBounce && m.bounces.isNotEmpty)
    ..entranceSteps = m.transit?.entranceSteps ?? -1;
  final mouths = props.mouths;
  route.portals.addAll(m.transits.map((t) => mouths[t.entrance]!.$1));
  route.bounceAt.addAll(m.bounces.map((b) => b.step - 1));
  return route;
}

bool isStraight(List<Cell> cells) =>
    cells.every((c) => c.x == cells.first.x) ||
    cells.every((c) => c.y == cells.first.y);

int bends(List<Cell> cells) {
  var n = 0;
  for (var i = 2; i < cells.length; i++) {
    if (Direction.between(cells[i - 2], cells[i - 1]) !=
        Direction.between(cells[i - 1], cells[i])) {
      n++;
    }
  }
  return n;
}

/// Every self-avoiding path of [length] cells on paper, tail first.
List<List<Cell>> pathsThrough(Board board, Cell through, int length) {
  final out = <List<Cell>>[];
  final seen = <String>{};
  void grow(List<Cell> path) {
    if (path.length == length) {
      if (path.contains(through)) {
        final key = path.join();
        if (seen.add(key)) out.add(List.of(path));
      }
      return;
    }
    for (final d in Direction.values) {
      final next = d.step(path.last);
      if (!board.paper(next) || path.contains(next)) continue;
      // Stay close enough to still reach the required cell.
      final far = (next.x - through.x).abs() + (next.y - through.y).abs();
      if (!path.contains(through) && far > length - path.length - 1) continue;
      path.add(next);
      grow(path);
      path.removeLast();
    }
  }

  for (final start in board.cells) {
    final far = (start.x - through.x).abs() + (start.y - through.y).abs();
    if (far >= length) continue;
    grow([start]);
  }
  return out;
}

List<List<Cell>> pathsAnywhere(
  Board board,
  int length,
  Random random,
  int count,
) {
  final cells = board.cells.toList();
  final out = <List<Cell>>[];
  for (var tries = 0; tries < count * 6 && out.length < count; tries++) {
    final path = [cells[random.nextInt(cells.length)]];
    final straight = random.nextDouble() < .5;
    var dir = Direction.values[random.nextInt(4)];
    while (path.length < length) {
      final options = [
        for (final d in Direction.values)
          if (board.paper(d.step(path.last)) &&
              !path.contains(d.step(path.last)))
            d,
      ];
      if (options.isEmpty) break;
      if (!(straight && options.contains(dir))) {
        dir = options[random.nextInt(options.length)];
      }
      path.add(dir.step(path.last));
    }
    if (path.length == length) out.add(path);
  }
  return out;
}
