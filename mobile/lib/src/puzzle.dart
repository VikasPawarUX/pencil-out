import 'dart:collection';

import 'level.dart';

enum Tip { head, tail }

typedef Move = ({int id, Tip tip});
typedef Transit = ({
  Cell entrance,
  Cell exit,
  int entranceSteps,
  int exitSteps,
  bool blockedAtExit,
});

typedef Bounce = ({int step, Mirror rubber, Direction outgoing});

Direction reflect(Direction incoming, bool slash) =>
    Direction.values[incoming.index ^ (slash ? 1 : 3)];

class MemberMove {
  const MemberMove({
    required this.id,
    required this.tip,
    required this.direction,
    required this.route,
    required this.freeSteps,
    this.blocker,
    this.blockerCell,
    this.transits = const [],
    this.cycle = false,
    this.collisionIndex,
    this.bounces = const [],
    this.failure,
    this.footprints = const [],
  });

  final int id;
  final Tip tip;
  final Direction direction;
  final List<Cell> route;
  final int freeSteps;
  final int? blocker;
  final Cell? blockerCell;
  final List<Transit> transits;
  Transit? get transit => transits.firstOrNull;
  final bool cycle;
  final int? collisionIndex;
  final List<Bounce> bounces;
  final String? failure;
  final List<List<Cell>> footprints;

  bool get free => blocker == null && failure == null;
}

class MoveCheck {
  MoveCheck(this.move, Iterable<MemberMove> members)
    : members = List.unmodifiable(members);

  final Move move;
  final List<MemberMove> members;
  bool get free => members.every((member) => member.free);
}

enum TapOutcome { ignored, blocked, escaped }

typedef TapResult = ({
  TapOutcome outcome,
  MoveCheck? check,
  List<Portal> closed,
});

/// Rules shared by play, hints and validation for the 100 curated boards.
/// Every curated portal is two-way and closes after its first successful use.
class Puzzle {
  Puzzle(this.level)
    : _live = {for (final pencil in level.pencils) pencil.id: pencil},
      _open = [...level.portals];

  final Level level;
  final Map<int, Pencil> _live;
  final List<Portal> _open;
  int _hearts = 3;

  Map<int, Pencil> get live => UnmodifiableMapView(_live);
  List<Portal> get openPortals => UnmodifiableListView(_open);
  int get hearts => _hearts;
  bool get won => _live.isEmpty;
  bool get lost => _hearts == 0;
  int get stars => won ? _hearts : 0;
  bool get stuck =>
      level.portals.isNotEmpty && !won && !_canFinish(_live, _open, {});

  Cell tipCell(Pencil pencil, Tip tip) =>
      tip == Tip.head ? pencil.cells.last : pencil.cells.first;

  Direction _direction(Pencil pencil, Tip tip) => tip == Tip.head
      ? pencil.direction
      : Direction.between(pencil.cells[1], pencil.cells[0]);

  Tip tipFor(int id, {double? x, double? y}) {
    final pencil = _live[id];
    if (pencil == null || !pencil.doubleHeaded) return Tip.head;
    if (x == null || y == null) {
      return check((id: id, tip: Tip.head))!.free
          ? Tip.head
          : check((id: id, tip: Tip.tail))!.free
          ? Tip.tail
          : Tip.head;
    }
    double distanceSquared(Cell cell) {
      final dx = cell.x - x;
      final dy = cell.y - y;
      return dx * dx + dy * dy;
    }

    return distanceSquared(pencil.cells.first) <
            distanceSquared(pencil.cells.last)
        ? Tip.tail
        : Tip.head;
  }

  List<Pencil> _group(Map<int, Pencil> live, Pencil pencil) {
    final partner = live[pencil.partner];
    if (partner == null) return [pencil];
    return partner.id < pencil.id ? [partner, pencil] : [pencil, partner];
  }

  Map<Cell, int> _occupancy(Map<int, Pencil> live) => {
    for (final block in level.woodBlocks)
      for (final cell in block.cells) cell: block.id,
    for (final pencil in live.values)
      for (final cell in pencil.cells) cell: pencil.id,
  };

  MemberMove _member(
    Pencil pencil,
    Tip tip,
    Map<Cell, int> occupied,
    List<Portal> portals, {
    bool record = true,
  }) {
    final direction = _direction(pencil, tip);
    final route = <Cell>[];
    final turns = <Bounce>[];
    final mirrors = {for (final m in level.mirrors) m.cell: m};
    final canBounce = mirrors.isNotEmpty && pencil.canBounce;
    final exits = {
      for (final portal in portals) ...{
        portal.entrance: portal.exit,
        portal.exit: portal.entrance,
      },
    };
    var heading = direction;
    var body = (tip == Tip.head ? pencil.cells : pencil.cells.reversed)
        .toList();
    final footprints = <List<Cell>>[if (record) List.unmodifiable(body)];
    final seen = <String>{};
    final crossings = <({Cell entrance, Cell exit, int step})>[];
    var cycle = false;
    String? failure;
    int? obstacle;
    var blockedAt = -1;
    void block(String reason, int? id) {
      if (failure != null) return;
      failure = reason;
      obstacle = id;
      blockedAt = route.length - 1;
    }

    void step(Cell next) {
      route.add(next);
      body = [...body.skip(1), next];
      if (failure != null) return;
      if (body.toSet().length != body.length &&
          (mirrors.isNotEmpty || exits.isNotEmpty)) {
        block('self', pencil.id);
        return;
      }
      for (final cell in body) {
        final rubber = canBounce ? null : mirrors[cell];
        if (rubber != null) {
          block('incompatible rubber', rubber.id);
          return;
        }
        final id = occupied[cell];
        if (id != null && id != pencil.id) {
          block(id >= 1000 ? 'wood' : 'pencil', id);
          return;
        }
      }
      if (record) footprints.add(List.unmodifiable(body));
    }

    // State is sampled after arrival effects. Portals remain open until
    // commit. Reflectors are static, and ordered body cells encode orientation.
    // Once a tip/heading repeats, at most one body length of steps is
    // needed to flush the initial geometry. This bound is independent of
    // the number of portals and backs up the exact state check.
    final limit = 4 * level.width * level.height + body.length + 1;
    var ticks = 0;
    while (true) {
      final cell = heading.step(body.last);
      if (!level.contains(cell)) break;
      if (mirrors.isNotEmpty || exits.isNotEmpty) {
        final key = '${tip.index}:${heading.index}:${body.join(";")}';
        if (!seen.add(key) || ++ticks > limit) {
          cycle = true;
          block('cycle', null);
          break;
        }
      }
      step(cell);
      final mirror = mirrors[cell];
      if (mirror != null) {
        if (!canBounce) break;
        heading = reflect(heading, mirror.slash);
        turns.add((step: route.length, rubber: mirror, outgoing: heading));
      }
      final exit = exits[cell];
      if (exit != null) {
        if (pencil.partner != null) {
          block('connected portal', null);
          break;
        }
        crossings.add((entrance: cell, exit: exit, step: route.length));
        // Arrival is part of this step, never another entrance.
        step(exit);
      }
    }
    if (record && failure == null) {
      for (var i = 0; i < pencil.cells.length; i++) {
        body = [...body.skip(1), heading.step(body.last)];
        footprints.add(List.unmodifiable(body));
      }
    }
    final transits = <Transit>[
      for (final (i, t) in crossings.indexed)
        (
          entrance: t.entrance,
          exit: t.exit,
          entranceSteps: t.step,
          exitSteps:
              (i + 1 < crossings.length
                  ? crossings[i + 1].step
                  : route.length) -
              t.step -
              1,
          blockedAtExit: blockedAt >= t.step,
        ),
    ];
    final transit = transits.firstOrNull;
    final blockedAtExit = transit?.blockedAtExit ?? false;
    return MemberMove(
      id: pencil.id,
      tip: tip,
      direction: direction,
      route: List.unmodifiable(route),
      freeSteps: blockedAt < 0
          ? route.length
          : blockedAtExit
          ? transit!.entranceSteps - 1
          : blockedAt,
      blockerCell: blockedAt < 0 ? null : route[blockedAt],
      blocker: obstacle,
      bounces: List.unmodifiable(turns),
      footprints: List.unmodifiable(footprints),
      failure: failure,
      transits: List.unmodifiable(transits),
      cycle: cycle,
      collisionIndex: blockedAt < 0 ? null : blockedAt,
    );
  }

  /// Geometric route for authoring, including the paths of dormant ghosts.
  MemberMove trace(
    int id,
    Tip tip, {
    Portal? onlyPortal,
    bool ignorePortals = false,
    bool ignorePencils = false,
  }) => _member(
    _live[id]!,
    tip,
    _occupancy(ignorePencils ? {} : _live),
    ignorePortals
        ? const []
        : onlyPortal == null
        ? _open
        : [onlyPortal],
    record: false,
  );

  MoveCheck? check(Move move) => _check(move, _live, _open, _occupancy(_live));

  MoveCheck? _check(
    Move move,
    Map<int, Pencil> live,
    List<Portal> portals,
    Map<Cell, int> occupied, {
    bool record = true,
  }) {
    final pencil = live[move.id];
    if (pencil == null) return null;
    final tip = pencil.doubleHeaded ? move.tip : Tip.head;
    final actualMove = (id: move.id, tip: tip);
    if (live.containsKey(pencil.ghostFrom)) {
      return MoveCheck(actualMove, [
        MemberMove(
          id: pencil.id,
          tip: tip,
          direction: _direction(pencil, tip),
          route: const [],
          freeSteps: 0,
          blocker: pencil.ghostFrom,
        ),
      ]);
    }
    return MoveCheck(actualMove, [
      for (final member in _group(live, pencil))
        _member(
          member,
          member.id == pencil.id ? tip : Tip.head,
          occupied,
          portals,
          record: record,
        ),
    ]);
  }

  List<Portal> _closedBy(MoveCheck check, List<Portal> portals) => [
    for (final portal in portals)
      if (check.members.any(
        (member) => member.transits.any(
          (t) => t.entrance == portal.entrance || t.entrance == portal.exit,
        ),
      ))
        portal,
  ];

  Puzzle snapshot() {
    final copy = Puzzle(level);
    copy._live.removeWhere((id, _) => !_live.containsKey(id));
    copy._open.removeWhere((portal) => !_open.contains(portal));
    copy._hearts = _hearts;
    return copy;
  }

  ({Puzzle state, TapResult result, List<int> awakened}) simulateMove(
    Move move,
  ) {
    final next = snapshot();
    final result = next._apply(move);
    return (
      state: next,
      result: result,
      awakened: [
        for (final pencil in next._live.values)
          if (_live.containsKey(pencil.ghostFrom) &&
              !next._live.containsKey(pencil.ghostFrom))
            pencil.id,
      ],
    );
  }

  TapResult tap(Move move) {
    final simulation = simulateMove(move);
    _hearts = simulation.state.hearts;
    _live.removeWhere((id, _) => !simulation.state._live.containsKey(id));
    _open.removeWhere(simulation.result.closed.contains);
    return simulation.result;
  }

  TapResult _apply(Move move) {
    final pencil = _live[move.id];
    if (lost || pencil == null || _live.containsKey(pencil.ghostFrom)) {
      return (outcome: TapOutcome.ignored, check: null, closed: const []);
    }
    final checked = check(move)!;
    if (!checked.free) {
      _hearts--;
      return (outcome: TapOutcome.blocked, check: checked, closed: const []);
    }
    final closed = _closedBy(checked, _open);
    for (final member in checked.members) {
      _live.remove(member.id);
    }
    _open.removeWhere(closed.contains);
    return (outcome: TapOutcome.escaped, check: checked, closed: closed);
  }

  Iterable<MoveCheck> _legal(
    Map<int, Pencil> live,
    List<Portal> portals,
  ) sync* {
    final occupied = _occupancy(live);
    final listed = <int>{};
    for (final pencil in live.values) {
      if (listed.contains(pencil.partner)) continue;
      listed.add(pencil.id);
      for (final tip in pencil.doubleHeaded ? Tip.values : const [Tip.head]) {
        final checked = _check(
          (id: pencil.id, tip: tip),
          live,
          portals,
          occupied,
          record: false,
        )!;
        if (checked.free) yield checked;
      }
    }
  }

  Iterable<Move> get freeMoves =>
      _legal(_live, _open).map((checked) => checked.move);

  bool get solvable => _canFinish(_live, _open, {});

  bool _canFinish(
    Map<int, Pencil> live,
    List<Portal> open,
    Map<String, bool> visited,
  ) {
    if (live.isEmpty) return true;
    // Fixed routes can only lose blockers. A one-use portal can invalidate
    // a route, so only collapse independent waves after all portals close.
    if (open.isEmpty) {
      final remaining = Map<int, Pencil>.of(live);
      while (remaining.isNotEmpty) {
        final wave = _legal(remaining, open).toList();
        if (wave.isEmpty) return false;
        for (final check in wave) {
          for (final member in check.members) {
            remaining.remove(member.id);
          }
        }
      }
      return true;
    }
    final key =
        '${live.keys.join(',')}/${open.map(level.portals.indexOf).join(',')}';
    return visited.putIfAbsent(
      key,
      () => _legal(
        live,
        open,
      ).any((move) => _canFinishAfter(move, live, open, visited)),
    );
  }

  bool _canFinishAfter(
    MoveCheck move,
    Map<int, Pencil> live,
    List<Portal> open,
    Map<String, bool> visited,
  ) {
    final remaining = Map<int, Pencil>.of(live);
    for (final member in move.members) {
      remaining.remove(member.id);
    }
    final closed = _closedBy(move, open);
    return _canFinish(
      remaining,
      open.where((portal) => !closed.contains(portal)).toList(),
      visited,
    );
  }

  List<MoveCheck> _safeChecks() {
    final visited = <String, bool>{};
    return _legal(_live, _open)
        .where(
          (move) =>
              level.portals.isEmpty ||
              _canFinishAfter(move, _live, _open, visited),
        )
        .toList();
  }

  Iterable<Move> get safeMoves => _safeChecks().map((move) => move.move);

  Move? hint() {
    final safe = _safeChecks();
    if (safe.isEmpty) return null;
    final dependencies = _solverBlockers();
    var best = safe.first.move;
    var bestScore = -1;
    for (final checked in safe) {
      final ids = checked.members.map((member) => member.id).toSet();
      final score = dependencies.values
          .where((blockers) => blockers.any(ids.contains))
          .length;
      if (score > bestScore) {
        best = checked.move;
        bestScore = score;
      }
    }
    return best;
  }

  // The original hint ranking uses the removal waves of the greedy solver
  // with the current portal routes held fixed. Exact search above determines
  // which moves are actually safe when portals can close.
  Map<int, Set<int>> _solverBlockers() {
    final live = Map<int, Pencil>.of(_live);
    final tipUsed = <int, Tip>{};
    while (live.isNotEmpty) {
      final wave = _legal(live, _open).toList();
      if (wave.isEmpty) break;
      for (final move in wave) {
        tipUsed.putIfAbsent(move.move.id, () => move.move.tip);
        for (final member in move.members) {
          live.remove(member.id);
        }
      }
    }
    final occupied = _occupancy(_live);
    Set<int> blockers(Pencil pencil, Tip tip) =>
        _member(pencil, tip, occupied, _open, record: false).route
            .map((cell) => occupied[cell])
            .whereType<int>()
            .where((id) => id != pencil.id && _live.containsKey(id))
            .toSet();

    final result = <int, Set<int>>{};
    for (final pencil in _live.values) {
      var dependency = blockers(pencil, tipUsed[pencil.id] ?? Tip.head);
      if (pencil.doubleHeaded && !tipUsed.containsKey(pencil.id)) {
        final tail = blockers(pencil, Tip.tail);
        if (tail.length < dependency.length) dependency = tail;
      }
      final match = pencil.ghostFrom;
      if (match != null && _live.containsKey(match)) dependency.add(match);
      result[pencil.id] = dependency;
    }
    for (final pencil in _live.values) {
      final partner = pencil.partner;
      if (partner == null ||
          partner < pencil.id ||
          !result.containsKey(partner)) {
        continue;
      }
      final combined = {...result[pencil.id]!, ...result[partner]!}
        ..remove(pencil.id)
        ..remove(partner);
      result[pencil.id] = result[partner] = combined;
    }
    return result;
  }
}
