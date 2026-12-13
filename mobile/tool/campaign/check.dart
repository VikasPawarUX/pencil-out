// Export, engine validation and analysis of a constructed board.
//
// Everything here runs on the game's own engine (lib/src/puzzle.dart): the
// replay, the predecessor/successor check of every reverse step, the route
// equality across portal states, hints, and the counterfactual tests.
import 'dart:math';

import 'package:pencilout/src/level.dart';
import 'package:pencilout/src/level_validation.dart';
import 'package:pencilout/src/puzzle.dart';

import 'build.dart';

typedef Json = Map<String, dynamic>;

Json cellJson(Cell c) => {'x': c.x, 'y': c.y};

/// Board JSON in the campaign format. Pencil IDs follow board position, so
/// they reveal nothing about the solution.
({Json json, Map<int, int> ids}) export(
  Built built,
  int number,
  Random random,
) {
  final pens = built.pens;
  final order = [for (var i = 0; i < pens.length; i++) i]
    ..sort((a, b) {
      final pa = pens[a].cells.first, pb = pens[b].cells.first;
      return pa.y != pb.y ? pa.y.compareTo(pb.y) : pa.x.compareTo(pb.x);
    });
  final ids = {for (final (id, i) in order.indexed) i: id};
  // Colours: ghost pairs share one; touching pencils differ.
  final colors = <int, int>{};
  final touching = <int, Set<int>>{};
  final at = {
    for (final (i, p) in pens.indexed)
      for (final c in p.cells) c: i,
  };
  for (final (i, p) in pens.indexed) {
    for (final c in p.cells) {
      for (final d in Direction.values) {
        final j = at[d.step(c)];
        if (j != null && j != i) touching.putIfAbsent(i, () => {}).add(j);
      }
    }
  }
  final palette = [0, 1, 2, 3, 4, 5, 6, 7]..shuffle(random);
  final ghostColors = <int>[];
  var mark = 0;
  final marks = <int, int>{};
  for (final (i, p) in pens.indexed) {
    if (p.owner == null || p.owner! < 0) continue;
    final color = palette.firstWhere(
      (c) => !ghostColors.contains(c),
      orElse: () => palette.first,
    );
    ghostColors.add(color);
    colors[i] = colors[p.owner!] = color;
    marks[i] = marks[p.owner!] = ++mark;
  }
  var cursor = 0;
  for (final i in order) {
    if (colors.containsKey(i)) continue;
    final near = {for (final j in touching[i] ?? <int>{}) colors[j]};
    for (var k = 0; k < 8; k++) {
      final c = palette[(cursor + k) % 8];
      if (near.contains(c) || ghostColors.contains(c)) continue;
      colors[i] = c;
      cursor = (cursor + k + 1) % 8;
      break;
    }
    colors[i] ??= palette[cursor++ % 8];
  }
  final arrows = <Json>[
    for (final i in order)
      {
        'id': ids[i],
        'cells': pens[i].cells.map(cellJson).toList(),
        'dir': pens[i].dirOf(Tip.head).index,
        'color': colors[i],
        if (pens[i].dbl) 'double': true,
        if (pens[i].partner != null) 'tape': ids[pens[i].partner!],
        if (pens[i].owner != null && pens[i].owner! >= 0)
          'ghostFrom': ids[pens[i].owner!],
        if (marks.containsKey(i)) 'ghostMark': marks[i],
      },
  ];
  final json = <String, dynamic>{
    'level': number,
    'width': built.board.width,
    'height': built.board.height,
    if (built.board.mask.isNotEmpty) 'boardMask': built.board.mask,
    'arrows': arrows,
    'woodBlocks': [
      for (final (i, w) in built.props.woods.indexed)
        {'id': 1000 + i, 'x': w.x, 'y': w.y, 'w': 1, 'h': 1},
    ],
    'holes': [
      for (final p in built.props.portals)
        {'entrance': cellJson(p.a), 'exit': cellJson(p.b)},
    ],
    'bounces': [
      for (final (i, r) in built.props.rubbers.indexed)
        {
          'id': 2000 + i,
          'x': r.cell.x,
          'y': r.cell.y,
          'orientation': r.slash ? '/' : '\\',
        },
    ],
  };
  return (json: json, ids: ids);
}

/// Intended solution: steps in descending order, one move per step.
List<Move> plannedSolution(Built built, Map<int, int> ids) {
  final steps = <int, List<int>>{};
  for (final (i, p) in built.pens.indexed) {
    steps.putIfAbsent(p.step, () => []).add(i);
  }
  final keys = steps.keys.toList()..sort((a, b) => b.compareTo(a));
  return [
    for (final s in keys)
      () {
        final lead = steps[s]!
            .map((i) => (i: i, id: ids[i]!))
            .reduce((a, b) => a.id < b.id ? a : b);
        return (id: lead.id, tip: built.pens[lead.i].tip);
      }(),
  ];
}

/// Engine checks. Returns the reasons a board is rejected (empty = valid).
List<String> engineErrors(Built built, Json json, Map<int, int> ids) {
  final level = Level.fromJson(json);
  final errors = levelErrors(level).map((e) => 'rule: $e').toList();
  if (errors.isNotEmpty) return errors;
  final pens = built.pens;
  final byId = {for (final e in ids.entries) e.value: e.key};
  final solution = plannedSolution(built, ids);

  // 1. Reverse steps: building each predecessor and successor board on its
  // own, the engine's move from one must give exactly the other.
  final steps = (pens.map((p) => p.step).toSet().toList()..sort());
  final arrows = (json['arrows'] as List).cast<Json>();
  Json subset(int upTo) {
    final keep = {
      for (final (i, p) in pens.indexed)
        if (p.step <= upTo) ids[i],
    };
    return {
      ...json,
      'arrows': [
        for (final a in arrows)
          if (keep.contains(a['id'])) a,
      ],
      'holes': [
        for (final (k, h) in (json['holes'] as List).indexed)
          if (pens[built.portalUser[k]!].step <= upTo) h,
      ],
    };
  }

  for (final s in steps) {
    final before = Puzzle(Level.fromJson(subset(s)));
    final after = Puzzle(Level.fromJson(subset(s - 1)));
    final move = solution[steps.length - 1 - steps.indexOf(s)];
    final sim = before.simulateMove(move);
    final expectedWake = [
      for (final (i, p) in pens.indexed)
        if (p.owner != null &&
            p.owner! >= 0 &&
            pens[p.owner!].step == s &&
            p.step < s)
          ids[i],
    ]..sort();
    if (sim.result.outcome != TapOutcome.escaped) {
      errors.add(
        'step $s: planned move ${move.id} is ${sim.result.outcome.name}',
      );
      return errors;
    }
    final live = sim.state.live.keys.toSet();
    if (live.length != after.live.length ||
        !live.containsAll(after.live.keys)) {
      errors.add('step $s: successor pencils differ');
    }
    final open = sim.state.openPortals.toSet();
    if (open.length != after.openPortals.length ||
        !open.containsAll(after.openPortals)) {
      errors.add('step $s: successor portals differ');
    }
    if (sim.state.hearts != after.hearts) errors.add('step $s: hearts differ');
    if ((sim.awakened.toList()..sort()).join() != expectedWake.join()) {
      errors.add(
        'step $s: ghosts woken ${sim.awakened} expected $expectedWake',
      );
    }
  }
  if (errors.isNotEmpty) return errors;

  // 2. Forward replay of the whole board.
  final game = Puzzle(level);
  for (final move in solution) {
    if (game.tap(move).outcome != TapOutcome.escaped) {
      errors.add('replay: ${move.id} blocked');
      return errors;
    }
  }
  if (!game.won || game.hearts != 3) {
    errors.add('replay did not finish cleanly');
  }

  // 3. Check every planned traversal against the engine.
  final start = Puzzle(level);
  final users = <int, Set<int>>{};
  for (final pencil in level.pencils) {
    final pen = pens[byId[pencil.id]!];
    for (final tip in pencil.doubleHeaded ? Tip.values : const [Tip.head]) {
      final all = start.trace(pencil.id, tip);
      if (all.route.join() != pen.routes[tip]!.cells.join()) {
        errors.add(
          'pencil ${pencil.id} ${tip.name}: generator route differs from engine',
        );
      }
      for (final transit in all.transits) {
        final k = level.portals.indexWhere(
          (p) => p.entrance == transit.entrance || p.exit == transit.entrance,
        );
        users.putIfAbsent(k, () => {}).add(pencil.id);
      }
      if (all.failure == 'cycle' ||
          all.failure == 'self' ||
          all.failure == 'incompatible rubber') {
        errors.add('pencil ${pencil.id} ${tip.name}: ${all.failure}');
      }
    }
  }
  for (var k = 0; k < level.portals.length; k++) {
    if ((users[k] ?? {}).length != 1) {
      errors.add('portal $k has ${users[k]?.length ?? 0} users');
    }
  }
  if (errors.isNotEmpty) return errors;

  // 4. Monotone play: from the start and after every hinted move, every
  // legal move is safe, and hints finish the board without a mistake.
  final hinted = Puzzle(level);
  var guard = 0;
  while (!hinted.won && guard++ < 60) {
    if (hinted.safeMoves.length != hinted.freeMoves.length) {
      errors.add('a legal move leads to a dead end');
      return errors;
    }
    final hint = hinted.hint();
    if (hint == null || hinted.tap(hint).outcome != TapOutcome.escaped) {
      errors.add('hint failed');
      return errors;
    }
  }
  if (!hinted.won || hinted.hearts != 3) errors.add('hints did not finish');

  // 5. Random orders of legal moves always finish (monotonicity in practice).
  final random = Random(json['arrows'].length * 7919 + level.width);
  for (var run = 0; run < 12; run++) {
    final play = Puzzle(level);
    var steps = 0;
    while (!play.won && steps++ < 80) {
      final moves = play.freeMoves.toList();
      if (moves.isEmpty) {
        errors.add('random play got stuck');
        return errors;
      }
      play.tap(moves[random.nextInt(moves.length)]);
    }
    if (!play.won) errors.add('random play did not finish');
  }
  return errors;
}

/// Exhaustive check of every reachable state (removal sets and open portals)
/// for boards small enough: no reachable state is a dead end.
({int states, bool ok}) exhaustive(Level level, {int cap = 40000}) {
  final seen = <String, bool>{};
  var count = 0;
  bool visit(Puzzle p) {
    final key =
        '${(p.live.keys.toList()..sort()).join(",")}/${p.openPortals.map(level.portals.indexOf).join(",")}';
    final known = seen[key];
    if (known != null) return known;
    if (++count > cap) return true;
    if (p.won) return seen[key] = true;
    var any = false;
    var all = true;
    for (final move in p.freeMoves) {
      final next = p.simulateMove(move).state;
      final ok = visit(next);
      any = any || ok;
      all = all && ok;
    }
    return seen[key] = any && all;
  }

  final ok = visit(Puzzle(level));
  return (states: min(count, cap), ok: ok);
}

// ---------------------------------------------------------------------------
// Analysis

class Analysis {
  final deps = <String>[]; // per pencil, ends joined by '|'
  final features = <String, double>{};
  final ablation = <String, bool>{};
  final strategies = <String, int>{};
  final notes = <String>[];
  late List<Move> solution;
  late List<int> waves;
  double difficultyRaw = 0;
  double quality = 0;
  String graph = '';
  String geometry = '';
}

String moveKey(Move m) => '${m.id}${m.tip == Tip.head ? "H" : "T"}';

/// Static blockers of each end in the starting position (engine routes).
List<String> dependencies(Level level) {
  final p = Puzzle(level);
  final occ = {
    for (final a in level.pencils)
      for (final c in a.cells) c: a.id,
    for (final w in level.woodBlocks)
      for (final c in w.cells) c: w.id,
  };
  return [
    for (final a in level.pencils)
      (a.doubleHeaded ? Tip.values : [Tip.head])
          .map((tip) {
            final m = p.trace(a.id, tip);
            final ids = {
              if (a.ghostFrom != null) a.ghostFrom!,
              for (final c in m.route)
                if (occ[c] != null && occ[c] != a.id && occ[c] != a.partner)
                  occ[c]!,
            }.toList()..sort();
            return ids.isEmpty ? '-' : ids.join('+');
          })
          .join('|'),
  ];
}

/// Fingerprint of the dependency structure, independent of IDs, colours and
/// geometry (Weisfeiler-Lehman style relabelling).
String graphSignature(Level l, List<String> deps) {
  final mech = {
    for (final p in l.pencils)
      p.id:
          '${p.doubleHeaded ? "D" : "P"}${p.partner != null ? "T" : ""}${p.ghostFrom != null ? "G" : ""}',
  };
  final p = Puzzle(l);
  for (final a in l.pencils) {
    for (final tip in a.doubleHeaded ? Tip.values : [Tip.head]) {
      final m = p.trace(a.id, tip);
      if (m.transit != null) mech[a.id] = '${mech[a.id]}h';
      if (m.bounces.isNotEmpty) {
        mech[a.id] = '${mech[a.id]}b${m.bounces.length}';
      }
    }
  }
  var labels = Map.of(mech);
  for (var pass = 0; pass < 4; pass++) {
    final next = <int, String>{};
    for (final (i, a) in l.pencils.indexed) {
      final alts = deps[i].split('|').map((route) {
        final parts =
            route
                .split('+')
                .map((t) => t == '-' ? '-' : labels[int.parse(t)] ?? 'W')
                .toList()
              ..sort();
        return parts.join('+');
      }).toList()..sort();
      final text = '${mech[a.id]}(${alts.join("|")})${labels[a.partner] ?? ""}';
      next[a.id] = text.codeUnits
          .fold<int>(7, (h, v) => (h * 31 + v) & 0x7fffffff)
          .toRadixString(36);
    }
    labels = next;
  }
  return (labels.values.toList()..sort()).join('.');
}

/// Canonical geometry over the eight rotations and reflections.
String geometrySignature(Level l) {
  final forms = <String>[];
  for (var t = 0; t < 8; t++) {
    String f(Cell c) {
      final x = t & 1 == 0 ? c.x : l.width - 1 - c.x;
      final y = t & 2 == 0 ? c.y : l.height - 1 - c.y;
      return t < 4 ? '$x,$y' : '$y,$x';
    }

    final parts = [
      for (final p in l.pencils)
        '${p.doubleHeaded ? "D" : ""}${p.cells.map(f).join(";")}',
      for (final m in l.mirrors) 'R${f(m.cell)}',
      for (final b in l.woodBlocks)
        for (final c in b.cells) 'W${f(c)}',
      for (final h in l.portals)
        'P${([f(h.entrance), f(h.exit)]..sort()).join()}',
    ]..sort();
    forms.add(parts.join(':'));
  }
  return (forms..sort()).first;
}

/// Simple-minded players: how many blocked taps each makes before winning.
Map<String, int> naivePlayers(Level level) {
  final out = <String, int>{};
  Cell tip(Pencil p, Tip t) => t == Tip.head ? p.cells.last : p.cells.first;
  Direction dir(Pencil p, Tip t) => t == Tip.head
      ? p.direction
      : Direction.between(p.cells[1], p.cells.first);
  int edge(Pencil p, Tip t) => level.ray(tip(p, t), dir(p, t)).length;

  // What a glance shows: the straight run from the tip up to the first
  // portal mouth or rubber, or the edge.
  bool looksClear(
    Puzzle game,
    Pencil p,
    Tip t, {
    required bool portals,
    required bool bounces,
  }) {
    final m = game.check((id: p.id, tip: t))!;
    final member = m.members.firstWhere((x) => x.id == p.id);
    if (member.free) return true;
    final stop = <int>[
      if (!portals && member.transit != null) member.transit!.entranceSteps - 1,
      if (!bounces && member.bounces.isNotEmpty) member.bounces.first.step - 1,
    ];
    if (stop.isEmpty) return false;
    final until = stop.reduce(min);
    return member.blockerCell == null ||
        member.route.indexOf(member.blockerCell!) > until;
  }

  int play(
    String name,
    double Function(Puzzle, Pencil, Tip) rank,
    bool Function(Puzzle, Pencil, Tip) believes,
  ) {
    final game = Puzzle(level);
    var mistakes = 0;
    while (!game.won && mistakes < 30) {
      final options = <(Pencil, Tip, double)>[];
      for (final p in game.live.values) {
        if (game.live.containsKey(p.ghostFrom)) continue; // faded: not tapped
        if (p.partner != null &&
            p.partner! < p.id &&
            game.live.containsKey(p.partner)) {
          continue;
        }
        for (final t in p.doubleHeaded ? Tip.values : const [Tip.head]) {
          if (!believes(game, p, t)) continue;
          options.add((p, t, rank(game, p, t)));
        }
      }
      if (options.isEmpty) return 30;
      options.sort((a, b) => a.$3.compareTo(b.$3));
      var progressed = false;
      for (final (p, t, _) in options) {
        final r = game.tap((id: p.id, tip: t));
        if (r.outcome == TapOutcome.escaped) {
          progressed = true;
          break;
        }
        if (r.outcome == TapOutcome.blocked) mistakes++;
        if (mistakes >= 30) break;
      }
      if (!progressed) return 30;
    }
    return mistakes;
  }

  out['nearest edge'] = play(
    'edge',
    (g, p, t) => edge(p, t).toDouble(),
    (g, p, t) => true,
  );
  out['clear-looking'] = play(
    'look',
    (g, p, t) => edge(p, t).toDouble(),
    (g, p, t) => looksClear(g, p, t, portals: false, bounces: false),
  );
  out['ignores portal exits'] = play(
    'portal',
    (g, p, t) => edge(p, t).toDouble(),
    (g, p, t) => looksClear(g, p, t, portals: false, bounces: true),
  );
  out['ignores bounces'] = play(
    'bounce',
    (g, p, t) => edge(p, t).toDouble(),
    (g, p, t) => looksClear(g, p, t, portals: true, bounces: false),
  );
  out['top to bottom'] = play(
    'scan',
    (g, p, t) => tip(p, t).y * 10.0 + tip(p, t).x,
    (g, p, t) => true,
  );
  return out;
}

/// Feature removal: does taking each special piece away change what blocks
/// what (or make the board unsolvable)?
Map<String, bool> ablations(Json board, List<String> deps) {
  final out = <String, bool>{};
  bool changes(Json candidate) {
    try {
      final level = Level.fromJson(candidate);
      final next = dependencies(level);
      if (next.join() != deps.join()) return true;
      return !Puzzle(level).solvable;
    } catch (_) {
      return true;
    }
  }

  for (final field in ['bounces', 'holes', 'woodBlocks']) {
    final items = (board[field] as List?) ?? const [];
    for (var i = 0; i < items.length; i++) {
      out['$field $i'] = changes({
        ...board,
        field: [...items]..removeAt(i),
      });
    }
  }
  final arrows = (board['arrows'] as List).cast<Json>();
  for (final a in arrows) {
    final id = a['id'] as int;
    if (a.containsKey('ghostFrom')) {
      // A ghost matters when something besides its owner holds it, or it
      // holds something itself.
      final own = deps[id]
          .split('|')
          .any(
            (d) => d
                .split('+')
                .any((t) => t != '-' && int.parse(t) != a['ghostFrom']),
          );
      final holds = deps.any((d) => d.split(RegExp('[|+]')).contains('$id'));
      out['ghost $id'] = own || holds;
    }
    if (a['double'] == true) {
      final ends = deps[id].split('|');
      final both = ends.every(
        (e) =>
            !e.contains('1000') &&
            !e.split('+').any((t) => t != '-' && int.parse(t) >= 1000),
      );
      // Either end is a real option, or one end is walled off for good.
      out['double $id'] =
          ends[0] != ends[1] &&
          (both ||
              ends.any(
                (e) =>
                    e.split('+').any((t) => t != '-' && int.parse(t) >= 1000),
              ));
    }
    if (a.containsKey('tape') && id < (a['tape'] as int)) {
      final mine = deps[id], theirs = deps[a['tape'] as int];
      out['tape $id'] = mine != theirs && mine != '-' && theirs != '-';
    }
  }
  return out;
}
