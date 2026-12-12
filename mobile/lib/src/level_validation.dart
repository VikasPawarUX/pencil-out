import 'level.dart';

/// Checks authored placement and relationships before solving a curated board.
List<String> levelErrors(Level level) {
  if (level.width < 1 || level.height < 1) {
    return ['Board dimensions must be positive'];
  }
  final mask = level.mask;
  if (mask.isNotEmpty &&
      (mask.length != level.height ||
          mask.any(
            (row) =>
                row.length != level.width || !RegExp(r'^[.#]+$').hasMatch(row),
          ) ||
          !mask.any((row) => row.contains('#')))) {
    return ['Board mask must match the board dimensions and contain paper'];
  }

  final errors = <String>[];
  final ids = <int>{};
  final occupied = <Cell>{};
  void place(Cell cell) {
    if (!level.hasPaper(cell)) errors.add('Piece outside the paper at $cell');
    if (!occupied.add(cell)) errors.add('Pieces overlap at $cell');
  }

  for (final block in level.woodBlocks) {
    if (block.id < 1000 || !ids.add(block.id)) {
      errors.add('Invalid wooden block ID ${block.id}');
    }
    if (block.width < 1 || block.height < 1) {
      errors.add('Invalid dimensions for wooden block ${block.id}');
    }
    block.cells.forEach(place);
  }
  final pencils = {for (final pencil in level.pencils) pencil.id: pencil};
  final mouths = {
    for (final portal in level.portals) ...[portal.entrance, portal.exit],
  };
  for (final pencil in level.pencils) {
    if (pencil.id >= 1000 || !ids.add(pencil.id)) {
      errors.add('Invalid pencil ID ${pencil.id}');
    }
    if (pencil.color < 0 || pencil.color > 7) {
      errors.add('Invalid palette index for pencil ${pencil.id}');
    }
    pencil.cells.forEach(place);
    final cells = pencil.cells;
    if (cells.length < 2) {
      errors.add('Pencil ${pencil.id} is too short');
      continue;
    }
    for (var i = 1; i < cells.length; i++) {
      final distance =
          (cells[i].x - cells[i - 1].x).abs() +
          (cells[i].y - cells[i - 1].y).abs();
      if (distance != 1) {
        errors.add('Non-adjacent cells for pencil ${pencil.id}');
      }
    }
    if (pencil.direction.step(cells[cells.length - 2]) != cells.last) {
      errors.add(
        'Pencil ${pencil.id} direction differs from its final segment',
      );
    }

    final forward = level.ray(cells.last, pencil.direction).toList();
    if (forward.any(cells.contains)) {
      errors.add('Pencil ${pencil.id} intersects its own escape lane');
    }
    if (pencil.doubleHeaded) {
      final back = Direction.values
          .where((direction) => direction.step(cells[1]) == cells.first)
          .firstOrNull;
      if (back != null && level.ray(cells.first, back).any(cells.contains)) {
        errors.add('Pencil ${pencil.id} intersects its tail escape lane');
      }
    }
    if (pencil.partner != null) {
      final partner = pencils[pencil.partner];
      if (partner == null ||
          partner.id == pencil.id ||
          partner.partner != pencil.id ||
          partner.direction != pencil.direction ||
          pencil.doubleHeaded) {
        errors.add('Invalid taped pair for pencil ${pencil.id}');
      }
      if (forward.any(mouths.contains)) {
        errors.add('Portal on the lane of taped pencil ${pencil.id}');
      }
    }
    if (pencil.ghostFrom != null) {
      final match = pencils[pencil.ghostFrom];
      if (match == null ||
          match.ghostFrom != null ||
          match.partner != null ||
          match.doubleHeaded ||
          match.color != pencil.color ||
          match.ghostMark == null ||
          match.ghostMark != pencil.ghostMark) {
        errors.add('Invalid match for ghost pencil ${pencil.id}');
      }
    }
  }
  for (final portal in level.portals) {
    place(portal.entrance);
    place(portal.exit);
  }
  return errors;
}
