import 'level.dart';
import 'puzzle.dart';

/// Checks authored placement and relationships before solving a curated board.
List<String> placementErrors(Level level) {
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
  for (final mirror in level.mirrors) {
    if (mirror.id < 1000 || !ids.add(mirror.id)) {
      errors.add('Invalid rubber ID ${mirror.id}');
    }
    place(mirror.cell);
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
    if (pencil.isShortDouble) {
      errors.add(
        'Straight double-headed pencil ${pencil.id} needs at least 3 cells',
      );
      continue;
    }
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
      if (level.mirrors.any((m) => forward.contains(m.cell))) {
        errors.add('Rubber on the lane of taped pencil ${pencil.id}');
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

List<String> levelErrors(Level level, {RouteAudit? audit}) {
  final errors = placementErrors(level);
  if (errors.isEmpty) {
    final report = audit ?? RouteAudit();
    final error = report.validate(Puzzle(level));
    if (error != null) errors.add(error);
  }
  return errors;
}

/// One audit per authored board. The engine supplies both geometric paths
/// (including paths past removable blockers) and legal state transitions.
class RouteAudit {
  final seen = <String>{};
  final routes = <String, MemberMove>{};
  final conflicts = <MemberMove>[];
  String? validate(Puzzle game) {
    if (game.won) return null;
    final open = game.openPortals.map(game.level.portals.indexOf).join(',');
    if (!seen.add('$open/${game.live.keys.join(",")}')) return null;
    if (seen.length > 30000) {
      return 'Branch validation limit reached. Reduce competing portal routes.';
    }
    final owners = <Cell, int>{};
    var branch = false;
    for (final a in game.live.values) {
      for (final tip in a.doubleHeaded ? Tip.values : [Tip.head]) {
        final route = routes.putIfAbsent(
          '$open/${a.id}/${tip.index}',
          () => game.trace(a.id, tip, ignorePencils: true),
        );
        if (route.cycle) {
          final current = game.trace(a.id, tip);
          if (!game.live.containsKey(a.ghostFrom) &&
              current.failure != 'wood' &&
              current.failure != 'pencil') {
            conflicts.add(current);
            return 'Infinite loop on pencil ${a.id} ${tip.name} at ${current.route.last}';
          }
          if (current.failure != 'wood') branch = true;
        }
        for (final t in route.transits) {
          for (final c in [t.entrance, t.exit]) {
            if (owners.putIfAbsent(c, () => a.id) != a.id) branch = true;
          }
        }
      }
    }
    // Until two live pencils can use the same mouth no removal can
    // change another pencil's trajectory. Legal removals commute, so one
    // greedy traversal covers every ordering of these fixed paths.
    if (!branch) {
      final remaining = game.snapshot();
      while (!remaining.won) {
        final next = remaining.freeMoves.firstOrNull;
        if (next == null) {
          return 'No solution. Remaining pencils ${remaining.live.keys.join(", ")}';
        }
        remaining.tap(next);
      }
      return null;
    }
    final moves = game.freeMoves.toList();
    if (moves.isEmpty) {
      return 'No solution. Remaining pencils ${game.live.keys.join(", ")}';
    }
    for (final m in moves) {
      final sim = game.simulateMove(m);
      final problem = validate(sim.state);
      if (problem != null) return 'After ${m.id} ${m.tip.name} → $problem';
    }
    return null;
  }
}

Iterable<String> rubberCompatibilityErrors(Level level) sync* {
  final rubbers = level.mirrors.map((m) => m.cell).toSet();
  for (final a in level.pencils.where((p) => !p.canBounce)) {
    if (level.ray(a.cells.last, a.direction).any(rubbers.contains)) {
      yield 'Pencil ${a.id} has an incompatible rubber on its connected path';
    }
  }
}
