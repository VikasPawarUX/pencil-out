import 'dart:convert';
import 'dart:io';
import 'dart:math';
import 'package:pencilout/src/level.dart';
import 'package:pencilout/src/level_validation.dart';
import 'package:pencilout/src/puzzle.dart';

typedef Json = Map<String, dynamic>;
typedef Rule = ({
  String title,
  String intent,
  int milestone,
  String size,
  String paths,
  String dependencies,
  String props,
});

// Tail-to-head XY pairs. A bar separates alternative tips. A plus joins
// simultaneous requirements. IDs are in intended removal order.
const plans = [
  (
    title: 'Switchback',
    intent: 'Unwind a five-link chain from its exposed end.',
    milestone: 2,
    size: '46',
    paths: '3130 1121 1312 3323 2524',
    dependencies: '- 0 1 2 1+3',
    props: '',
  ),
  (
    title: 'Two gates',
    intent: 'One key releases two rows. Both rows must clear the column.',
    milestone: 2,
    size: '55',
    paths: '43424140 021222 031323 0001',
    dependencies: '- 0 0 1+2',
    props: '',
  ),
  (
    title: 'Choose a tip',
    intent: 'Choose which end to free. Either gate opens the same pencil.',
    milestone: 3,
    size: '55',
    paths: '020100 424344 122232d 2021',
    dependencies: '- - 1|0 2',
    props: '',
  ),
  (
    title: 'Far shore',
    intent: 'Clear the far side to open the portal route.',
    milestone: 9,
    size: '55',
    paths: '4342 0111 0302',
    dependencies: '- 0 1',
    props: 'h2133',
  ),
  (
    title: 'Parallel lines',
    intent: 'One obstruction on each lane. The taped pair must leave together.',
    milestone: 12,
    size: '65',
    paths: '4140 525354 011121t3 021222t2 1413',
    dependencies: '- - 0 1 2+3',
    props: '',
  ),
  (
    title: 'Afterimage',
    intent: 'Wake the ghost and clear its lane to release a third pencil.',
    milestone: 15,
    size: '55',
    paths: '303141 424344 021222g0 0001',
    dependencies: '- - 0+1 2',
    props: '',
  ),
  (
    title: 'Hairpin',
    intent: 'Follow two turns to the gate on the upper row.',
    milestone: 22,
    size: '56',
    paths: '110100 0313 1514g0',
    dependencies: '- 0 0+1',
    props: 's33 b31',
  ),
  (
    title: 'Bank shot',
    intent: 'Turn into a portal, then clear its remote exit.',
    milestone: 27,
    size: '66',
    paths: '4252 0414 1213g0 0001',
    dependencies: '- 0 0+1 1',
    props: 's34 h3343',
  ),
  (
    title: 'Relay',
    intent: 'Wake the pencil, then look past the portal for the turn.',
    milestone: 42,
    size: '66',
    paths: '0100 4252 0414g0 1213 0203',
    dependencies: '- - 0+1 2 2',
    props: 'h2433 s43',
  ),
  (
    title: 'Bookends',
    intent:
        'Two gates, a linked pair, a sleeping mirror route and a blocked reverse tip.',
    milestone: 81,
    size: '77',
    paths: '5150 626364 011121t3 021222t2 151413 3545g4 0504d 3334',
    dependencies: '- - 0 1 2+3 2+3+4 2+3|1000 5',
    props: 's55 h5323 w06',
  ),
];

Json point(String xy) => {'x': int.parse(xy[0]), 'y': int.parse(xy[1])};
Cell cell(Json c) => (x: c['x'], y: c['y']);
String xy(Cell c) => '${c.x}${c.y}';
String key(Move m) => '${m.id}${m.tip == Tip.head ? "H" : "T"}';
Json makeBoard(Rule plan, int number) {
  final board = <String, dynamic>{
    'level': number,
    'width': int.parse(plan.size[0]),
    'height': int.parse(plan.size[1]),
    'idea': plan.intent,
    'arrows': <Json>[],
    'woodBlocks': <Json>[],
    'holes': <Json>[],
    'bounces': <Json>[],
  };
  for (final token in plan.props.split(' ').where((s) => s.isNotEmpty)) {
    final c = point(token.substring(1));
    switch (token[0]) {
      case 'h':
        board['holes'].add({'entrance': c, 'exit': point(token.substring(3))});
      case 'w':
        board['woodBlocks'].add({
          ...c,
          'id': 1000 + board['woodBlocks'].length,
          'w': 1,
          'h': 1,
        });
      default:
        board['bounces'].add({
          ...c,
          'id': 2000 + board['bounces'].length,
          'orientation': token[0] == 's' ? '/' : '\\',
        });
    }
  }
  for (final (i, path) in plan.paths.split(' ').indexed) {
    final coords = RegExp(r'^\d+').firstMatch(path)![0]!;
    final flags = path.substring(coords.length);
    final cells = [
      for (int k = 0; k < coords.length; k += 2) point(coords.substring(k)),
    ];
    final direction = Direction.between(
      cell(cells[cells.length - 2]),
      cell(cells.last),
    );
    board['arrows'].add(<String, dynamic>{
      'id': i,
      'dir': direction.index,
      'cells': cells,
      'color': [0, 3, 2, 4, 1, 7, 6, 5][i % 8],
      if (flags == 'd') 'double': true,
      if (flags.startsWith('t')) 'tape': int.parse(flags.substring(1)),
      if (flags.startsWith('g')) 'ghostFrom': int.parse(flags.substring(1)),
    });
  }
  for (final Json arrow in board['arrows']) {
    if (arrow.containsKey('ghostFrom')) {
      final owner = board['arrows'][arrow['ghostFrom']];
      arrow['color'] = owner['color'];
      arrow['ghostMark'] = owner['ghostMark'] = 1;
    }
  }
  return board;
}

List<String> dependencies(Level l) {
  final p = Puzzle(l);
  final occ = {
    for (final a in l.pencils)
      for (final c in a.cells) c: a.id,
    for (final w in l.woodBlocks)
      for (final c in w.cells) c: w.id,
  };
  return [
    for (final a in l.pencils)
      (a.doubleHeaded ? Tip.values : [Tip.head])
          .map((tip) {
            // Ask the engine for the complete route even for an inactive pencil.
            final m = p.trace(a.id, tip);
            final ids = {
              if (a.ghostFrom != null) a.ghostFrom!,
              for (final c in m.route)
                if (occ[c] != null && occ[c] != a.id) occ[c]!,
            }.toList()..sort();
            return ids.isEmpty ? '-' : ids.join('+');
          })
          .join('|'),
  ];
}

const schedule = {
  'double': 3,
  'wood': 6,
  'hole': 9,
  'tape': 12,
  'ghost': 15,
  'bounce': 20,
};
List<String> mechanics(Level l) => [
  if (l.pencils.any((a) => a.doubleHeaded)) 'double',
  if (l.woodBlocks.isNotEmpty) 'wood',
  if (l.portals.isNotEmpty) 'hole',
  if (l.pencils.any((a) => a.partner != null)) 'tape',
  if (l.pencils.any((a) => a.ghostFrom != null)) 'ghost',
  if (l.mirrors.isNotEmpty) 'bounce',
];
List<String> distributionErrors(List<List<String>> slots) {
  final errors = <String>[];
  if (slots.length != 100) errors.add('Expected 100 boards');
  var both = 0;
  for (final (i, features) in slots.indexed) {
    final slot = i + 1;
    for (final entry in schedule.entries) {
      if (slot < entry.value && features.contains(entry.key)) {
        errors.add('Early ${entry.key} at $slot');
      }
      if (slot == entry.value && !features.contains(entry.key)) {
        errors.add('Missing ${entry.key} at $slot');
      }
    }
    if (slot >= 15 &&
        !features.contains('hole') &&
        !features.contains('ghost')) {
      errors.add('Missing portal or ghost at $slot');
    }
    if (slot >= 21 && features.contains('hole') && features.contains('ghost')) {
      both++;
    }
  }
  if (both < 20) {
    errors.add('Only $both combined portal and ghost boards after 20');
  }
  return errors;
}

String? constraints(Level l, int slot) {
  final features = mechanics(l);
  if (levelErrors(l).isNotEmpty) return levelErrors(l).first;
  if (features.any((k) => schedule[k]! > slot)) return 'early mechanic';
  if (slot >= 15 && !features.any((k) => k == 'hole' || k == 'ghost')) {
    return 'missing portal/ghost';
  }
  final taken = <Cell>{};
  final special = {
    for (final p in l.portals) ...[p.entrance, p.exit],
    for (final m in l.mirrors) m.cell,
  };
  for (final c in [
    ...l.pencils.expand((a) => a.cells),
    ...l.portals.expand((p) => [p.entrance, p.exit]),
    ...l.mirrors.map((m) => m.cell),
    ...l.woodBlocks.expand((b) => b.cells),
  ]) {
    if (!l.hasPaper(c) || !taken.add(c)) return 'overlap or mask';
  }
  final p = Puzzle(l);
  if (p.live.length != l.pencils.length) return 'duplicate ID';
  for (final a in l.pencils) {
    if (a.cells.length < 2 || a.cells.length > 5) return 'length';
    for (var i = 1; i < a.cells.length; i++) {
      final prev = a.cells[i - 1], cur = a.cells[i];
      if ((prev.x - cur.x).abs() + (prev.y - cur.y).abs() != 1) {
        return 'disconnected';
      }
    }
    if (Direction.between(a.cells[a.cells.length - 2], a.cells.last) !=
        a.direction) {
      return 'tip';
    }
    if (a.partner != null) {
      final b = p.live[a.partner];
      if (b == null ||
          b.partner != a.id ||
          b.direction != a.direction ||
          a.doubleHeaded ||
          a.ghostFrom != null) {
        return 'invalid tape';
      }
      if (l.ray(a.cells.last, a.direction).any(special.contains)) {
        return 'tape route';
      }
    }
    if (a.ghostFrom != null &&
        (p.live[a.ghostFrom] == null ||
            p.live[a.ghostFrom]!.ghostFrom != null)) {
      return 'ghost owner';
    }
  }
  return null;
}

String stateKey(Puzzle p) =>
    '${(p.live.keys.toList()..sort()).join(",")}/${p.openPortals.map(p.level.portals.indexOf).join(",")}';
Json edge(MemberMove m) => {
  'id': m.id,
  'direction': m.direction.index,
  'tip': m.tip.name,
  'path': m.route.map(xy).toList(),
  'body': [for (final f in m.footprints) f.map(xy).toList()],
  'blocker': m.blocker,
  'reason': m.failure,
  'freeSteps': m.freeSteps,
  if (m.blockerCell != null) 'collision': xy(m.blockerCell!),
  if (m.transit != null) 'portal': m.transit!.entranceSteps,
  'turns': [
    for (final b in m.bounces) [b.step, b.rubber.id, b.outgoing.index],
  ],
};

/// Enumerate the complete acyclic removal graph, coalescing identical states.
Json solve(Level level) {
  final states = <String, Json>{};
  final root = Puzzle(level);
  int traps = 0;
  bool visit(Puzzle p) {
    final id = stateKey(p);
    if (states.containsKey(id)) return states[id]!['solved'];
    final moves = <String, Json>{};
    final safe = <String>[];
    final row = <String, dynamic>{
      'live': p.live.keys.toList(),
      'open': p.openPortals.map(level.portals.indexOf).toList(),
      'moves': moves,
      'safe': safe,
    };
    states[id] = row;
    for (final a in p.live.values) {
      if (a.partner != null && a.partner! < a.id) continue;
      for (final tip in a.doubleHeaded ? Tip.values : [Tip.head]) {
        final move = (id: a.id, tip: tip);
        final s = p.simulateMove(move);
        final ok = s.result.outcome == TapOutcome.escaped;
        final k = key(move);
        moves[k] = {
          'outcome': s.result.outcome.name,
          'members': [
            for (final m in s.result.check?.members ?? <MemberMove>[]) edge(m),
          ],
          'wake': s.awakened,
          if (ok) 'next': stateKey(s.state),
        };
        if (ok) {
          if (visit(s.state)) {
            safe.add(k);
          } else {
            traps++;
          }
        }
      }
    }
    if (safe.isNotEmpty) {
      final hint = key(p.hint()!);
      if (!safe.contains(hint)) throw StateError('Unsafe hint');
      row['hint'] = hint;
    }
    return row['solved'] = p.won || safe.isNotEmpty;
  }

  final solved = visit(root);
  var cursor = stateKey(root);
  final solution = <String>[];
  while (states[cursor]!['hint'] != null) {
    final hint = states[cursor]!['hint'];
    solution.add(hint);
    cursor = states[cursor]!['moves'][hint]['next'];
  }
  return {
    'root': stateKey(root),
    'states': states,
    'traps': traps,
    'solvable': solved,
    'solution': solution,
  };
}

List<List<Cell>> variants(Pencil a, Level level) {
  final paths = [a.cells];
  if (a.partner == null && !a.doubleHeaded) {
    for (final d in Direction.values) {
      final c = d.step(a.cells.first);
      if (level.hasPaper(c) && !a.cells.contains(c)) paths.add([c, ...a.cells]);
    }
    if (a.cells.length > 2) paths.add(a.cells.skip(1).toList());
  }
  return paths;
}

Json encodeCell(Cell c) => {'x': c.x, 'y': c.y};
String signature(Level l) {
  final forms = <String>[];
  for (var t = 0; t < 8; t++) {
    String flip(Cell c) {
      var x = t & 1 == 0 ? c.x : l.width - 1 - c.x;
      var y = t & 2 == 0 ? c.y : l.height - 1 - c.y;
      return t < 4 ? '$x$y' : '$y$x';
    }

    final parts = [
      for (final p in l.pencils)
        '${p.doubleHeaded ? "D" : ""}${p.cells.map(flip).join()}',
      for (final m in l.mirrors) 'R${flip(m.cell)}',
      for (final b in l.woodBlocks)
        for (final c in b.cells) 'W${flip(c)}',
      for (final h in l.portals)
        'P${([flip(h.entrance), flip(h.exit)]..sort()).join()}',
    ]..sort();
    forms.add(parts.join(':'));
  }
  return (forms..sort()).first;
}

String graphSignature(Level l, List<String> deps) {
  final colors = {
    for (final p in l.pencils)
      p.id:
          '${p.doubleHeaded ? "D" : "P"}${p.partner != null ? "T" : ""}${p.ghostFrom != null ? "G" : ""}',
  };
  var labels = Map.of(colors);
  for (int pass = 0; pass < l.pencils.length; pass++) {
    final next = <int, String>{};
    for (final (i, p) in l.pencils.indexed) {
      final alternatives =
          deps[i]
              .split('|')
              .map(
                (route) =>
                    (route
                            .split('+')
                            .map(
                              (token) => token == '-'
                                  ? '-'
                                  : labels[int.parse(token)] ?? 'W',
                            )
                            .toList()
                          ..sort())
                        .join('+'),
              )
              .toList()
            ..sort();
      final text =
          '${colors[p.id]}(${alternatives.join("|")})${labels[p.partner] ?? ""}';
      next[p.id] = text.codeUnits
          .fold<int>(7, (h, v) => (h * 31 + v) & 0x7fffffff)
          .toRadixString(36);
    }
    labels = next;
  }
  return (labels.values.toList()..sort()).join('.');
}

Json metrics(Level l, List<String> deps, List<Move> solution) {
  final p = Puzzle(l);
  final arrows = l.pencils;
  final depth = <int, int>{}, out = <int, int>{};
  final counts = <int>[];
  int redirects = 0,
      combined = 0,
      portals = 0,
      turns = 0,
      links = 0,
      ghosts = 0,
      branches = 0,
      alternatives = 0,
      converge = 0,
      distant = 0,
      totalPath = 0;
  double ambiguity = 0;
  for (final move in solution) {
    final checks = p.check(move)!.members;
    final options = p.freeMoves.toList();
    counts.add(options.length);
    final active = p.live.values
        .where(
          (a) =>
              !p.live.containsKey(a.ghostFrom) &&
              (a.partner == null || a.partner! > a.id),
        )
        .length;
    ambiguity += 1 - options.map((m) => m.id).toSet().length / max(1, active);
    if (options.any((m) => m.id == move.id && m.tip != move.tip)) {
      alternatives++;
    }
    final blockers = <int>{};
    for (final m in checks) {
      final a = p.live[m.id]!;
      if (a.ghostFrom != null) {
        ghosts++;
        blockers.add(a.ghostFrom!);
      }
      portals += m.transits.length;
      if (m.bounces.isNotEmpty && m.transit != null) combined++;
      redirects += m.bounces.length;
      totalPath += m.route.length;
      for (final (distance, c) in m.route.indexed) {
        for (final other in arrows) {
          if (other.id != m.id && other.cells.contains(c)) {
            blockers.add(other.id);
            if (distance >= 2) distant++;
          }
        }
      }
      for (var i = 2; i < a.cells.length; i++) {
        if (Direction.between(a.cells[i - 2], a.cells[i - 1]) !=
            Direction.between(a.cells[i - 1], a.cells[i])) {
          turns++;
        }
      }
    }
    if (checks.length == 2) links++;
    if (blockers.length > 1) converge++;
    for (final id in blockers) {
      out[id] = (out[id] ?? 0) + 1;
    }
    final d = 1 + blockers.map((id) => depth[id] ?? 0).fold<int>(0, max);
    for (final m in checks) {
      depth[m.id] = d;
    }
    p.tap(move);
  }
  branches = out.values.where((v) => v > 1).length;
  final longest = depth.values.fold<int>(0, max);
  final n = max(1, solution.length);
  final occupied = arrows.fold<int>(0, (v, a) => v + a.cells.length);
  final density = occupied / (l.width * l.height);
  alternatives = max(
    alternatives,
    deps.where((d) => d.contains('|') && !d.contains('1000')).length,
  );
  final factors = [
    (longest + branches + converge) / 10,
    (ghosts + links + portals + redirects + combined * 2) / 6,
    (totalPath / n + turns * .3 + redirects + portals) / 8,
    ambiguity / n,
    (alternatives + converge + branches + distant * .5) / 6,
    min(1, density / .6),
  ];
  final weights = [25, 25, 20, 15, 10, 5];
  final score = weights.indexed.fold<double>(
    0,
    (sum, e) => sum + e.$2 * factors[e.$1].clamp(0, 1),
  );
  final quality =
      92 -
      (density - .55).abs() * 65 -
      8 * max(0, counts.first / max(1, n) - .5) +
      min(5, turns) * 1.4;
  return {
    'difficulty': score.round(),
    'quality': quality.round().clamp(0, 100),
    'depth': longest,
    'branches': branches,
    'converging': converge,
    'directions': alternatives,
    'distant': distant,
    'portal': portals,
    'bounces': redirects,
    'combined': combined,
    'ghosts': ghosts,
    'pairs': links,
    'bends': turns,
    'occupancy': density.toStringAsFixed(2),
    'options': counts,
    'moves': solution.map(key).toList(),
  };
}

List<Move> solvePath(Level level) {
  final p = Puzzle(level);
  final result = <Move>[];
  while (!p.won) {
    final move = p.hint();
    if (move == null) break;
    result.add(move);
    p.tap(move);
  }
  return result;
}

final rejected = <String, int>{};
int proposals = 0, completed = 0;
void reject(String why) => rejected[why] = (rejected[why] ?? 0) + 1;

// Remove each feature independently, keeping geometry of other pieces fixed.
Json ablations(Json board, List<String> deps) {
  final report = <String, dynamic>{};
  void compare(String name, Json candidate) {
    final next = dependencies(Level.fromJson(candidate));
    report[name] = [
      for (final (i, d) in deps.indexed)
        if (next[i] != d) '$i ${next[i]}',
    ];
  }

  for (final field in ['bounces', 'holes', 'woodBlocks']) {
    final items = board[field] as List;
    for (int i = 0; i < items.length; i++) {
      compare('$field $i', {
        ...board,
        field: [...items]..removeAt(i),
      });
    }
  }
  for (final Json a in board['arrows']) {
    for (final field in ['ghostFrom', 'double', 'tape']) {
      if (!a.containsKey(field)) continue;
      final id = a['id'] as int;
      if (field == 'tape') {
        if (id < a[field]) {
          report['tape $id'] = [
            if (deps[id] != deps[a[field]])
              'separate lanes ${deps[id]} and ${deps[a[field]]}',
          ];
        }
        continue;
      }
      final arrows = [
        for (final Json b in board['arrows']) {...b},
      ];
      arrows[id].remove(field);
      compare('$field $id', {...board, 'arrows': arrows});
    }
  }
  return report;
}

bool sameSequence<T>(Iterable<T> a, Iterable<T> b) {
  final it = b.iterator;
  for (final item in a) {
    if (!it.moveNext() || it.current != item) return false;
  }
  return !it.moveNext();
}

Json build(Rule plan, int number) {
  final blueprint = makeBoard(plan, number);
  final seed = 7100 + number;
  final random = Random(seed);
  final template = Level.fromJson(blueprint);
  for (final pencil in template.pencils.where((p) => p.isShortDouble)) {
    throw FormatException(
      '${plan.title} double-headed pencil ${pencil.id} needs at least 3 cells',
    );
  }
  final order = template.pencils
      .where((a) => a.partner == null || a.partner! > a.id)
      .toList()
      .reversed;
  final seen = <String>{};
  final candidates = <Json>[];
  var budget = 400;
  void search(List<Json> arranged, int index, bool portalRestored) {
    if (budget-- <= 0) return;
    if (index == order.length) {
      completed++;
      final board = <String, dynamic>{
        ...blueprint,
        'arrows': arranged,
        'seed': seed,
        'schema': 8,
        'slot': plan.milestone,
      };
      final l = Level.fromJson(board);
      final deps = dependencies(l);
      if (deps.join(' ') != plan.dependencies) {
        reject('dependency mismatch');
        return;
      }
      final invalid = constraints(l, plan.milestone);
      if (invalid != null) {
        reject(invalid);
        return;
      }
      if (!seen.add(signature(l))) {
        reject('equivalent geometry');
        return;
      }
      final changes = ablations(board, deps);
      if (changes.values.any((v) => v.isEmpty)) {
        reject('no dependency change');
        return;
      }
      final result = solve(l);
      if (!result['solvable'] || result['traps'] != 0) {
        reject('trap');
        return;
      }
      final score = metrics(l, deps, solvePath(l));
      if (score['portal'] != l.portals.length ||
          score['bounces'] < l.mirrors.length) {
        reject('unused route');
        return;
      }
      candidates.add({
        'counterfactuals': changes,
        'board': board,
        'metrics': score,
        'deps': deps,
        'signature': graphSignature(l, deps),
        'solution': result['solution'],
      });
      return;
    }
    final a = order.elementAt(index);
    final choices = variants(a, template)..shuffle(random);
    for (final path in choices) {
      if (budget <= 0) return;
      proposals++;
      final addition = <Json>[
        {...blueprint['arrows'][a.id], 'cells': path.map(encodeCell).toList()},
        if (a.partner != null) blueprint['arrows'][a.partner],
      ];
      final all = [...addition, ...arranged];
      final restore =
          portalRestored ||
          Puzzle(template).trace(a.id, Tip.head).transit != null;
      final before = Level.fromJson({
        ...blueprint,
        'arrows': all,
        if (!restore) 'holes': [],
      });
      final after = Level.fromJson({
        ...blueprint,
        'arrows': arranged,
        if (!portalRestored) 'holes': [],
      });
      final occupied = <Cell>{};
      final cells = [
        ...before.pencils.expand((a) => a.cells),
        ...template.portals.expand((h) => [h.entrance, h.exit]),
        ...template.mirrors.map((m) => m.cell),
        ...template.woodBlocks.expand((w) => w.cells),
      ];
      if (cells.any((c) => !before.hasPaper(c) || !occupied.add(c))) {
        reject('overlap');
        continue;
      }
      if (rubberCompatibilityErrors(
        Level.fromJson({...blueprint, 'arrows': all}),
      ).isNotEmpty) {
        reject('incompatible rubber');
        continue;
      }
      final sim = Puzzle(before).simulateMove((id: a.id, tip: Tip.head));
      // The immutable pieces in both states share the same arrangement.
      // Check every dynamic field, including activation of remaining ghosts.
      final successor = Puzzle(after);
      final expectedWake = [
        for (final p in after.pencils)
          if (p.ghostFrom != null &&
              before.pencils.any((q) => q.id == p.ghostFrom) &&
              !successor.live.containsKey(p.ghostFrom))
            p.id,
      ];
      if (sim.result.outcome != TapOutcome.escaped ||
          sim.state.hearts != successor.hearts ||
          !sameSequence(sim.awakened, expectedWake) ||
          !sameSequence(sim.state.live.keys, successor.live.keys) ||
          !sameSequence(sim.state.openPortals, after.portals)) {
        reject('predecessor');
        continue;
      }
      search(all, index + 1, restore);
    }
  }

  search([], 0, false);
  if (candidates.isEmpty) {
    throw StateError('${plan.title}: ${dependencies(template)} $rejected');
  }
  candidates.sort(
    (a, b) =>
        (b['metrics']['quality'] as int).compareTo(a['metrics']['quality']),
  );
  final best = candidates.first;
  final level = Level.fromJson(best['board']);
  return {
    ...best,
    'mechanics': mechanics(level),
    'title': plan.title,
    'intent': plan.intent,
    'eligible': candidates.length,
    ...solve(level),
  };
}

void write(String file, Object data) =>
    File('design/review/$file').writeAsStringSync(jsonEncode(data));
void main() {
  final original = Level.decodeCatalog(
    File('design/review/backup/flutter-v7.json').readAsStringSync(),
  );
  final audit = [
    for (final l in original)
      {
        'level': l.number,
        'mechanics': mechanics(l),
        'size': '${l.width}x${l.height}',
        'pencils': l.pencils.length,
        'ids': l.pencils.map((a) => a.id).toList(),
        'dependencies': dependencies(l),
        'solved': Puzzle(l).solvable,
        ...metrics(l, dependencies(l), solvePath(l)),
      },
  ];
  write('original-audit.json', audit);
  write('progression.json', {
    'introductions': schedule,
    'originalViolations': distributionErrors(original.map(mechanics).toList()),
  });
  final experiments = <Json>[];
  for (final (i, plan) in plans.indexed) {
    final Json result;
    try {
      result = build(plan, i + 1);
    } on FormatException catch (error) {
      stderr.writeln('Excluded review template: ${error.message}');
      continue;
    }
    stdout.writeln('${plan.title}: ${result["eligible"]} ${result["metrics"]}');
    experiments.add(result);
  }
  write('experiments.json', experiments);
  write('levels-v8-review.json', experiments.map((e) => e['board']).toList());
  write('search.json', {
    'proposals': proposals,
    'finished': completed,
    'rejected': rejected,
    'accepted': experiments.fold<int>(0, (v, e) => v + (e['eligible'] as int)),
  });
}
