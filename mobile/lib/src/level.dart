import 'dart:convert';

typedef Cell = ({int x, int y});

Cell _cell(Map<String, dynamic> json) =>
    (x: json['x'] as int, y: json['y'] as int);

enum Direction {
  up(0, -1),
  right(1, 0),
  down(0, 1),
  left(-1, 0);

  const Direction(this.dx, this.dy);
  final int dx;
  final int dy;

  Cell step(Cell cell) => (x: cell.x + dx, y: cell.y + dy);

  static Direction between(Cell from, Cell to) =>
      values.firstWhere((direction) => direction.step(from) == to);
}

class Pencil {
  Pencil.fromJson(Map<String, dynamic> json)
    : id = json['id'] as int,
      cells = List.unmodifiable(
        (json['cells'] as List).cast<Map<String, dynamic>>().map(_cell),
      ),
      color = json['color'] as int,
      direction = Direction.values[json['dir'] as int],
      doubleHeaded = json['double'] == true,
      partner = json['tape'] as int?,
      ghostFrom = json['ghostFrom'] as int?,
      ghostMark = json['ghostMark'] as int?;

  final int id;
  final List<Cell> cells;
  final int color;
  final Direction direction;
  final bool doubleHeaded;
  final int? partner;
  final int? ghostFrom;
  final int? ghostMark;

  // A connected path with fewer than three cells cannot turn.
  bool get isShortDouble => doubleHeaded && cells.length < 3;

  bool get canBounce => partner == null;
}

/// A wooden block: a permanent, immovable obstacle. Pencils can't pass
/// through it, and it can't be selected, moved or removed. (The source and
/// older level data call it a rubber; the original rubber art is kept for
/// the coming Bouncy Rubber, see design/bouncy-rubber.)
class WoodBlock {
  WoodBlock.fromJson(Map<String, dynamic> json)
    : id = json['id'] as int,
      origin = _cell(json),
      width = json['w'] as int,
      height = json['h'] as int;

  final int id;
  final Cell origin;
  final int width;
  final int height;

  Iterable<Cell> get cells sync* {
    for (var y = origin.y; y < origin.y + height; y++) {
      for (var x = origin.x; x < origin.x + width; x++) {
        yield (x: x, y: y);
      }
    }
  }
}

typedef Portal = ({Cell entrance, Cell exit});

typedef Mirror = ({int id, Cell cell, bool slash});

class Level {
  Level.fromJson(Map<String, dynamic> json, {this.authored = false})
    : number = json['level'] as int,
      width = json['width'] as int,
      height = json['height'] as int,
      mask = List.unmodifiable(
        (json['boardMask'] as List? ?? []).cast<String>(),
      ),
      pencils = List.unmodifiable(
        (json['arrows'] as List).cast<Map<String, dynamic>>().map(
          Pencil.fromJson,
        ),
      ),
      // `woodBlocks`; level data from before the rename says `rubbers`.
      woodBlocks = List.unmodifiable(
        ((json['woodBlocks'] ?? json['rubbers']) as List? ?? const [])
            .cast<Map<String, dynamic>>()
            .map(WoodBlock.fromJson),
      ),
      mirrors = List.unmodifiable([
        for (final item
            in (json['bounces'] as List? ?? const [])
                .cast<Map<String, dynamic>>())
          (
            id: item['id'] as int,
            cell: _cell(item),
            slash: switch (item['orientation']) {
              '/' => true,
              '\\' => false,
              _ => throw FormatException('Bad rubber orientation'),
            },
          ),
      ]),
      portals = List.unmodifiable(
        (json['holes'] as List).cast<Map<String, dynamic>>().map(
          (portal) => (
            entrance: _cell(portal['entrance'] as Map<String, dynamic>),
            exit: _cell(portal['exit'] as Map<String, dynamic>),
          ),
        ),
      ),
      tutorial = switch (json['hand'] as String?) {
        'rubber' => 'woodBlock',
        final hand => hand,
      };

  final bool authored;
  bool get usePrototype => !authored && number <= 2;
  final int number;
  final int width;
  final int height;
  final List<String> mask;
  final List<Pencil> pencils;
  final List<WoodBlock> woodBlocks;
  final List<Mirror> mirrors;
  final List<Portal> portals;
  final String? tutorial;

  int get themeIndex => ((number - 1) ~/ 10) % 7;

  bool contains(Cell cell) =>
      cell.x >= 0 && cell.y >= 0 && cell.x < width && cell.y < height;

  bool hasPaper(Cell cell) =>
      contains(cell) && (mask.isEmpty || mask[cell.y][cell.x] == '#');

  /// Escape rays follow the rectangular grid even when the paper has a mask.
  Iterable<Cell> ray(Cell origin, Direction direction) sync* {
    for (
      var cell = direction.step(origin);
      contains(cell);
      cell = direction.step(cell)
    ) {
      yield cell;
    }
  }

  static List<Level> decodeCatalog(String source) => List.unmodifiable(
    (jsonDecode(source) as List).cast<Map<String, dynamic>>().map(
      Level.fromJson,
    ),
  );
}
