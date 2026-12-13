// Generates the 100-level campaign offline (never at runtime).
//
//   dart run tool/generate_campaign.dart [--per-slot=60] [--seed=8100]
//
// Writes design/campaign/: the selected campaign (curatedLevels format),
// per-level analysis, pool and rejection statistics, and the similarity
// report. `--install` also copies the campaign into assets/original after
// backing up the current one.
import 'dart:convert';
import 'dart:io';
import 'dart:isolate';
import 'dart:math';

import 'package:pencilout/src/level.dart';
import 'package:pencilout/src/puzzle.dart';

import 'campaign/build.dart';
import 'campaign/check.dart';
import 'campaign/geometry.dart';
import 'campaign/plan.dart';
import 'campaign/relevance.dart';

const out = 'design/campaign';

int option(List<String> args, String name, int fallback) =>
    int.tryParse(
      args
              .firstWhere((a) => a.startsWith('--$name='), orElse: () => '')
              .split('=')
              .last,
    ) ??
    fallback;

Future<void> main(List<String> args) async {
  final perSlot = option(args, 'per-slot', 60);
  final seed = option(args, 'seed', 8100);
  final only = args
      .where((a) => a.startsWith('--slots='))
      .expand((a) => a.split('=').last.split(',').map(int.parse))
      .toSet();
  Directory(out).createSync(recursive: true);
  final specs = campaignPlan(seed);
  final distribution = planErrors(specs);
  if (distribution.isNotEmpty) {
    stderr.writeln('Plan breaks the rules: $distribution');
    exit(1);
  }
  final watch = Stopwatch()..start();
  if (args.contains('--stale')) {
    // Slots whose plan no longer matches the pooled candidates' mechanics.
    final pool = (jsonDecode(File('$out/pool.json').readAsStringSync()) as List)
        .cast<Map<String, dynamic>>();
    final stale = [
      for (final spec in specs)
        if (!pool.any((r) =>
            r['slot'] == spec.slot &&
            (r['candidates'] as List).isNotEmpty &&
            mechanicsOf(Level.fromJson((r['candidates'] as List).first['board'])).toList().join() ==
                spec.mechanics.toList().join() &&
            (((r['candidates'] as List).first['board']['holes'] as List).length == spec.holes || !spec.hole)))
          spec.slot,
    ];
    stdout.writeln(stale.join(','));
    return;
  }
  if (args.contains('--select')) {
    final pool = (jsonDecode(File('$out/pool.json').readAsStringSync()) as List)
        .cast<Map<String, dynamic>>();
    final campaign = select(specs, pool);
    writeOutputs(specs, pool, campaign, seed);
    writeAudit(pool);
    stdout.writeln('selected in ${watch.elapsed.inSeconds}s');
    return;
  }
  final wanted = specs.where((s) => only.isEmpty || only.contains(s.slot)).toList();
  // A work queue: eight isolates, each taking the next slot when it is done.
  final results = <Map<String, dynamic>>[];
  final queue = [...wanted.reversed]; // big boards first
  Future<void> worker() async {
    while (queue.isNotEmpty) {
      final spec = queue.removeAt(0);
      final r = await Isolate.run(() => generateSlot(spec, seed, perSlot));
      results.add(r);
      stdout.writeln(
        'slot ${spec.slot}: ${(r['candidates'] as List).length} '
        '(${r['attempts']} attempts, ${watch.elapsed.inSeconds}s)',
      );
    }
  }

  await Future.wait([for (var i = 0; i < 8; i++) worker()]);
  results.sort((a, b) => (a['slot'] as int).compareTo(b['slot'] as int));
  final poolFile = File('$out/pool.json');
  if (only.isNotEmpty) {
    // Partial runs replace those slots in the existing pool.
    final pool = poolFile.existsSync()
        ? (jsonDecode(poolFile.readAsStringSync()) as List).cast<Map<String, dynamic>>()
        : <Map<String, dynamic>>[];
    pool
      ..removeWhere((r) => only.contains(r['slot']))
      ..addAll(results)
      ..sort((a, b) => (a['slot'] as int).compareTo(b['slot'] as int));
    poolFile.writeAsStringSync(jsonEncode(pool));
    return;
  }
  poolFile.writeAsStringSync(jsonEncode(results));
  final campaign = select(specs, results);
  writeOutputs(specs, results, campaign, seed);
  writeAudit(results);
  stdout.writeln('done in ${watch.elapsed.inSeconds}s');
}

List<String> planErrors(List<SlotSpec> specs) {
  final errors = <String>[];
  for (final s in specs) {
    for (final e in intros.entries) {
      if (s.slot < e.value && s.mechanics.contains(e.key)) errors.add('early ${e.key} at ${s.slot}');
      if (s.slot == e.value && !s.mechanics.contains(e.key)) errors.add('missing ${e.key} at ${s.slot}');
    }
    if (s.slot >= 15 && s.slot <= 19 && !s.hole && !s.ghost) errors.add('15-19 rule at ${s.slot}');
    if (s.slot >= 20 && s.signature < 1) errors.add('20+ rule at ${s.slot}');
    if (s.slot >= 35 && s.signature < 2) errors.add('35+ rule at ${s.slot}');
  }
  return errors;
}

/// Pool generation for one slot, in its own isolate.
Map<String, dynamic> generateSlot(SlotSpec spec, int seed, int perSlot) {
  final rejected = <String, int>{};
  void reject(String why) => rejected[why] = (rejected[why] ?? 0) + 1;
  final candidates = <Map<String, dynamic>>[];
  final graphs = <String>{};
  final shapes = <String>{};
  var attempts = 0, built = 0;
  final cap = perSlot * 14 + 120;
  final clock = Stopwatch()..start();
  while (candidates.length < perSlot && attempts < cap) {
    // Time budget: enough candidates after 3 minutes, or 6 minutes in all.
    final spent = clock.elapsed.inSeconds;
    if ((spent > 180 && candidates.length >= 12) || spent > 360) break;
    attempts++;
    final random = Random(seed * 1000 + spec.slot * 37 + attempts * 7919);
    final plan = makePlan(spec, random);
    final board = Board.make(spec.width, spec.height, attempts < 3 || spec.slot <= 2 ? spec.shape : Shape.values[(spec.shape.index + attempts) % Shape.values.length], random);
    final builder = Builder(board, plan, random, reject);
    final result = builder.run();
    if (result == null) {
      reject('construction failed');
      continue;
    }
    built++;
    linkGhosts(result);
    final exported = export(result, spec.slot, random);
    final json = exported.json;
    final errors = engineErrors(result, json, exported.ids);
    if (errors.isNotEmpty) {
      reject('engine: ${errors.first.replaceAll(RegExp(r'\d+'), '#')}');
      continue;
    }
    final level = Level.fromJson(json);
    final mech = mechanicsOf(level);
    if (!mech.containsAll(spec.mechanics) || !spec.mechanics.containsAll(mech)) {
      reject('mechanics differ from the plan');
      continue;
    }
    if (!introPlayable(spec, level)) {
      reject('introduced mechanic not playable at the start');
      continue;
    }
    final intended = plannedSolution(result, exported.ids);
    if (relevanceErrors(json, intended).isNotEmpty) {
      reject('missing gameplay role');
      continue;
    }
    final analysis = analyse(level, json, intended, plan);
    final why = triviality(analysis, spec);
    if (why != null) {
      reject(why);
      continue;
    }
    if (!graphs.add(analysis['graph']) && spec.slot > 2) {
      reject('same dependency structure as another candidate');
      continue;
    }
    if (!shapes.add(analysis['geometry'])) {
      reject('same geometry as another candidate');
      continue;
    }
    candidates.add({'board': json, 'analysis': analysis});
  }
  return {
    'slot': spec.slot,
    'attempts': attempts,
    'built': built,
    'rejected': rejected,
    'candidates': candidates,
  };
}

Set<String> mechanicsOf(Level l) => {
  if (l.pencils.any((a) => a.doubleHeaded)) 'double',
  if (l.woodBlocks.isNotEmpty) 'wood',
  if (l.portals.isNotEmpty) 'hole',
  if (l.pencils.any((a) => a.partner != null)) 'tape',
  if (l.pencils.any((a) => a.ghostFrom != null)) 'ghost',
  if (l.mirrors.isNotEmpty) 'bounce',
};

/// Reasons to drop an otherwise valid board.
String? triviality(Map<String, dynamic> a, SlotSpec spec) {
  final ablation = (a['ablation'] as Map).cast<String, bool>();
  final idle = ablation.entries.where((e) => !e.value).map((e) => e.key.split(' ').first);
  if (idle.isNotEmpty) return 'mechanic without effect: ${idle.first}';
  final f = (a['features'] as Map).cast<String, num>();
  // A portal or rubber introduction keeps one pencil that only blocks the
  // straight way out, to show why the new piece is needed.
  final allowedLoose = spec.intro == 'hole' || spec.intro == 'bounce' ? 1 : 0;
  if (spec.slot >= 3 && f['loose']! > allowedLoose) return 'pencil with no dependency';
  if (spec.multiBounce && f['multiBounce']! < 1) return 'no double bounce';
  if (spec.slot > 8) {
    final naive = (a['naive'] as Map).cast<String, int>();
    final fooled = naive.values.where((m) => m > 0).length;
    if (f['chain']! <= 2 && fooled == 0) return 'trivial: obvious order';
    if (f['initialFree']! > .6 && f['chain']! <= 3) return 'trivial: most pencils free';
  }
  if (spec.slot > 20 && f['chain']! < 3) return 'too shallow for its slot';
  return null;
}

/// Everything measured about one board (raw values; difficulty and quality
/// are normalised over the whole pool later).
Map<String, dynamic> analyse(
  Level level,
  Map<String, dynamic> json,
  List<Move> planned,
  Plan plan,
) {
  final deps = dependencies(level);
  final game = Puzzle(level);
  final byId = {for (final p in level.pencils) p.id: p};
  final routes = <int, Map<Tip, MemberMove>>{
    for (final p in level.pencils)
      p.id: {
        for (final t in p.doubleHeaded ? Tip.values : const [Tip.head])
          t: game.trace(p.id, t),
      },
  };
  final occ = {
    for (final a in level.pencils)
      for (final c in a.cells) c: a.id,
    for (final w in level.woodBlocks)
      for (final c in w.cells) c: w.id,
  };
  Set<int> blockersOf(int id, Tip t) => {
    for (final c in routes[id]![t]!.route)
      if (occ[c] != null && occ[c] != id && occ[c] != byId[id]!.partner) occ[c]!,
  };
  final plannedTip = {for (final m in planned) m.id: m.tip};
  for (final p in level.pencils) {
    if (p.partner != null) plannedTip[p.id] ??= Tip.head;
  }

  // Longest chain: a pencil waits for the blockers of its quicker end
  // (wood never clears), for its taped partner's blockers, and for its owner.
  final memo = <int, int>{};
  int chain(int id, [Set<int>? stack]) {
    final known = memo[id];
    if (known != null) return known;
    stack ??= {};
    if (!stack.add(id)) return 99;
    final p = byId[id]!;
    int endCost(Tip t) {
      final b = blockersOf(id, t);
      if (b.any((x) => x >= 1000)) return 999;
      return b.isEmpty ? 0 : b.map((x) => chain(x, stack)).reduce(max);
    }

    var cost = (p.doubleHeaded ? Tip.values : [Tip.head]).map(endCost).reduce(min);
    if (p.partner != null) {
      final b = blockersOf(p.partner!, Tip.head);
      if (b.isNotEmpty) cost = max(cost, b.map((x) => chain(x, stack)).reduce(max));
    }
    if (p.ghostFrom != null) cost = max(cost, chain(p.ghostFrom!, stack));
    stack.remove(id);
    return memo[id] = cost + 1;
  }

  final chainLen = level.pencils.map((p) => chain(p.id)).reduce(max);

  var and = 0, or = 0, ghostKeys = 0, cross = 0, portalDeps = 0, bounceDeps = 0;
  var combo = 0, multi = 0, ghostMix = 0, tapeAnd = 0, woodForce = 0, distant = 0;
  var bendTotal = 0, bounceTotal = 0, portalUsed = 0, routeTotal = 0;
  final related = <int>{};
  for (final p in level.pencils) {
    final t = plannedTip[p.id] ?? Tip.head;
    final m = routes[p.id]![t]!;
    final b = blockersOf(p.id, t);
    routeTotal += m.route.length;
    bendTotal += _bends(p.cells);
    bounceTotal += m.bounces.length;
    portalUsed+=m.transits.length;
    if (m.transit != null && m.bounces.isNotEmpty) combo++;
    if (m.bounces.length >= 2) multi++;
    if (b.where((x) => x < 1000).length >= 2) and++;
    if (p.ghostFrom != null) {
      related
        ..add(p.id)
        ..add(p.ghostFrom!);
      if (blockersOf(p.ghostFrom!, Tip.head).isNotEmpty) ghostKeys++;
      if (m.transit != null || m.bounces.isNotEmpty) ghostMix++;
    }
    for (final (i, c) in m.route.indexed) {
      final who = occ[c];
      if (who == null || who == p.id || who == p.partner) continue;
      if (who < 1000) {
        related
          ..add(who)
          ..add(p.id);
      }
      if (i >= 2) distant++;
      if (m.transit != null && i >= m.transit!.entranceSteps) {
        portalDeps++;
        cross++;
        if (byId[who]?.ghostFrom != null) ghostMix++;
      }
      if (m.bounces.isNotEmpty && i >= m.bounces.first.step) {
        bounceDeps++;
        if (byId[who]?.ghostFrom != null) ghostMix++;
      }
      final other = byId[who];
      if (other != null) {
        final d = p.cells
            .expand((a) => other.cells.map((o) => (a.x - o.x).abs() + (a.y - o.y).abs()))
            .reduce(min);
        if (d >= 3) cross++;
      }
    }
    if (p.doubleHeaded) {
      final head = blockersOf(p.id, Tip.head), tail = blockersOf(p.id, Tip.tail);
      if (head.any((x) => x >= 1000) || tail.any((x) => x >= 1000)) {
        woodForce++;
      } else if (head.isNotEmpty && tail.isNotEmpty && head.join() != tail.join()) {
        or++;
      }
    }
    if (p.partner != null && p.id < p.partner!) {
      final mine = blockersOf(p.id, Tip.head), theirs = blockersOf(p.partner!, Tip.head);
      if (mine.isNotEmpty && theirs.isNotEmpty && mine.join() != theirs.join()) tapeAnd++;
    }
  }
  final loose = level.pencils.length > 2
      ? level.pencils.where((p) => !related.contains(p.id)).length
      : 0;

  // Play along the hints: free moves, what each move unlocks.
  final play = Puzzle(level);
  final freeRatios = <double>[];
  final unlocked = <int>[];
  final options = <int>[];
  var plausible = 0;
  for (final p in level.pencils) {
    for (final t in p.doubleHeaded ? Tip.values : const [Tip.head]) {
      if (play.live.containsKey(p.ghostFrom)) continue;
      final m = play.check((id: p.id, tip: t))!.members.firstWhere((x) => x.id == p.id);
      if (m.free) continue;
      final stops = [
        if (m.transit != null) m.transit!.entranceSteps - 1,
        if (m.bounces.isNotEmpty) m.bounces.first.step - 1,
      ];
      if (stops.isNotEmpty && m.blockerCell != null && m.route.indexOf(m.blockerCell!) > stops.reduce(min)) {
        plausible++;
      }
    }
  }
  final initialFree = play.freeMoves.map((m) => m.id).toSet().length /
      max(1, play.live.values.where((p) => !play.live.containsKey(p.ghostFrom)).length);
  final solution = <Move>[];
  while (!play.won && play.hint() != null) {
    final before = play.freeMoves.map((m) => m.id).toSet();
    final active = play.live.values.where((p) => !play.live.containsKey(p.ghostFrom)).length;
    freeRatios.add(before.length / max(1, active));
    options.add(before.length);
    final hint = play.hint()!;
    solution.add(hint);
    final gone = play.check(hint)!.members.map((m) => m.id).toSet();
    play.tap(hint);
    final after = play.freeMoves.map((m) => m.id).toSet();
    unlocked.add(after.difference(before.difference(gone)).length);
  }
  // Greedy waves: how many rounds of simultaneous removals the board needs.
  final waves = <int>[];
  final wave = Puzzle(level);
  while (!wave.won) {
    final free = wave.freeMoves.toList();
    final ids = <int>{};
    for (final m in free) {
      if (ids.contains(m.id)) continue;
      final r = wave.tap(m);
      if (r.outcome == TapOutcome.escaped) ids.addAll(r.check!.members.map((x) => x.id));
    }
    if (ids.isEmpty) break; // a dead end (only in older catalogs)
    waves.add(ids.length);
  }

  final naive = naivePlayers(level);
  final cells = level.pencils.fold<int>(0, (v, p) => v + p.cells.length);
  final area = [
    for (var y = 0; y < level.height; y++)
      for (var x = 0; x < level.width; x++)
        if (level.hasPaper((x: x, y: y))) 1,
  ].length;
  final features = <String, num>{
    'pencils': level.pencils.length,
    'chain': chainLen,
    'waves': waves.length,
    'and': and,
    'or': or,
    'ghostKeys': ghostKeys,
    'crossRegion': cross,
    'portalDeps': portalDeps,
    'bounceDeps': bounceDeps,
    'combined': combo,
    'multiBounce': multi,
    'ghostMix': ghostMix,
    'tapeAnd': tapeAnd,
    'woodForce': woodForce,
    'distant': distant,
    'bends': bendTotal,
    'bounces': bounceTotal,
    'portals': portalUsed,
    'route': routeTotal / level.pencils.length,
    'initialFree': initialFree,
    'freeRatio': freeRatios.reduce((a, b) => a + b) / freeRatios.length,
    'plausible': plausible,
    'naive': naive.values.fold<int>(0, (a, b) => a + b) / naive.length,
    'unlockTwo': unlocked.where((u) => u >= 2).length,
    'unlockShare': unlocked.where((u) => u >= 1).length / unlocked.length,
    'occupancy': cells / area,
    'loose': loose,
  };
  final ablation = ablations(json, deps);
  return {
    'deps': deps,
    'features': features,
    'ablation': ablation,
    'naive': naive,
    'solution': solution.map(moveKey).toList(),
    'planned': planned.map(moveKey).toList(),
    'options': options,
    'unlocked': unlocked,
    'waves': waves,
    'archetypes': plan.archetypes,
    'plan': [
      for (final s in plan.steps)
        {
          'kind': s.kind.name,
          'role': s.role,
          if (s.hole) 'portal': true,
          if (s.bounces > 0) 'bounces': s.bounces,
          'blocks': [for (final (t, seg) in s.blocks) '$t:${seg.name}'],
        },
    ],
    'graph': graphSignature(level, deps),
    'geometry': geometrySignature(level),
  };
}

int _bends(List<Cell> cells) {
  var n = 0;
  for (var i = 2; i < cells.length; i++) {
    if (Direction.between(cells[i - 2], cells[i - 1]) != Direction.between(cells[i - 1], cells[i])) n++;
  }
  return n;
}

// ---------------------------------------------------------------------------
// Scoring and selection

const difficultyWeights = {
  'logic': 25,
  'interactions': 25,
  'escape': 20,
  'availability': 15,
  'decisions': 10,
  'visual': 5,
};

Map<String, double> difficultyFactors(Map<String, num> f) => {
  'logic': f['chain']! * 1.0 + f['and']! * .6 + f['or']! * .6 + f['ghostKeys']! * .7 + f['crossRegion']! * .15 + f['tapeAnd']! * .5,
  'interactions': f['portalDeps']! * 1.0 + f['bounceDeps']! * 1.0 + f['combined']! * 1.2 + f['multiBounce']! * 1.0 + f['ghostMix']! * .8 + f['woodForce']! * .5,
  'escape': f['route']! * .3 + f['bends']! * .12 + f['bounces']! * .5 + f['portals']! * .5 + f['distant']! * .12,
  'availability': (1 - f['freeRatio']!) * 2 + f['plausible']! * .5 + f['naive']! * .3,
  'decisions': f['or']! * 1.0 + (1 - f['initialFree']!) + f['woodForce']! * .5 + f['and']! * .3,
  'visual': f['pencils']! * .1 + f['occupancy']!,
};

Map<String, double> qualityFactors(Map<String, num> f, Map<String, bool> ablation) => {
  // Moments where a hidden relation shows up.
  'discoveries': min(1.0, (f['portalDeps']! + f['bounceDeps']! + f['ghostKeys']! + f['plausible']! + f['or']! + f['woodForce']! * .5) / 4),
  'relevance': ablation.isEmpty ? .8 : ablation.values.where((v) => v).length / ablation.length,
  'originality': 1, // set during selection
  'clarity': (1 - ((f['occupancy']! - .5).abs() * 1.6) - max(0, f['bends']! / f['pencils']! - .6) * .5).clamp(0.0, 1.0).toDouble(),
  'unlocking': (f['unlockShare']! * .6 + min(1, f['unlockTwo']! / 2) * .4).toDouble(),
  'efficiency': (1 - f['loose']! / f['pencils']!).toDouble(),
};

const qualityWeights = {
  'discoveries': 25,
  'relevance': 20,
  'originality': 20,
  'clarity': 15,
  'unlocking': 15,
  'efficiency': 5,
};

List<Map<String, dynamic>> select(
  List<SlotSpec> specs,
  List<Map<String, dynamic>> results,
) {
  // Normalise each difficulty factor over the whole pool (5th-95th
  // percentile), then rank boards by the weighted sum.
  final all = [
    for (final r in results) ...(r['candidates'] as List).cast<Map<String, dynamic>>(),
  ];
  for (final c in all) {
    final a = c['analysis'] as Map<String, dynamic>;
    (a['features'] as Map)['chain'] = solutionDepth(
      Level.fromJson(c['board'] as Map<String, dynamic>),
      (a['solution'] as List).cast<String>(),
    );
  }
  final raw = [
    for (final c in all)
      difficultyFactors((c['analysis']['features'] as Map).cast<String, num>()),
  ];
  final bounds = <String, (double, double)>{};
  for (final k in difficultyWeights.keys) {
    final values = raw.map((r) => r[k]!).toList()..sort();
    double at(double q) => values[(q * (values.length - 1)).round()];
    bounds[k] = (at(.05), at(.95));
  }
  for (final (i, c) in all.indexed) {
    var score = 0.0;
    final parts = <String, double>{};
    for (final e in difficultyWeights.entries) {
      final (lo, hi) = bounds[e.key]!;
      final v = ((raw[i][e.key]! - lo) / max(1e-9, hi - lo)).clamp(0.0, 1.0);
      parts[e.key] = double.parse(v.toStringAsFixed(3));
      score += e.value * v;
    }
    c['analysis']['difficultyParts'] = parts;
    c['analysis']['difficulty'] = double.parse(score.toStringAsFixed(1));
  }
  final sorted = all.map((c) => c['analysis']['difficulty'] as double).toList()..sort();
  double percentile(double d) => sorted.indexWhere((v) => v >= d) / max(1, sorted.length - 1);

  final chosen = <Map<String, dynamic>>[];
  final graphs = <String>{}, shapes = <String>{};
  for (final spec in specs) {
    final pool = (results.firstWhere((r) => r['slot'] == spec.slot)['candidates'] as List)
        .cast<Map<String, dynamic>>();
    if (pool.isEmpty) throw StateError('No candidates for slot ${spec.slot}');
    Map<String, dynamic>? best;
    var bestScore = -1e9;
    for (final c in pool) {
      final a = c['analysis'] as Map<String, dynamic>;
      if (graphs.contains(a['graph']) || shapes.contains(a['geometry'])) continue;
      // An introduction opens with its new mechanic playable, so its tip
      // can point at a real move.
      final level = Level.fromJson(c['board'] as Map<String, dynamic>);
      // Cached candidate pools may predate the double-headed spacing rule.
      if (level.pencils.any((p) => p.isShortDouble)) continue;
      if (!introPlayable(spec, level)) continue;
      final intended = (a['planned'] as List).cast<String>().map((k) => (
        id: int.parse(k.substring(0, k.length - 1)),
        tip: k.endsWith('T') ? Tip.tail : Tip.head,
      )).toList();
      if (relevanceErrors(c['board'] as Map<String, dynamic>, intended).isNotEmpty) continue;
      // Levels 1–2 play pre-baked escape clips (tool/bake_escape.mjs), whose
      // atlas fits pencils of up to three cells.
      if (spec.slot <= 2 &&
          ((c['board'] as Map)['arrows'] as List).any((p) => (p['cells'] as List).length > 3)) {
        continue;
      }
      final f = (a['features'] as Map).cast<String, num>();
      final q = qualityFactors(f, (a['ablation'] as Map).cast<String, bool>());
      // Originality: how different the structure is from the last few
      // chosen boards (archetypes and graph shape).
      final recent = chosen.reversed.take(4).map((x) => x['analysis'] as Map<String, dynamic>).toList();
      final arche = (a['archetypes'] as List).toSet();
      var overlap = 0.0;
      for (final r in recent) {
        final other = (r['archetypes'] as List).toSet();
        final union = arche.union(other).length;
        overlap = max(overlap, union == 0 ? 0 : arche.intersection(other).length / union);
      }
      q['originality'] = 1 - overlap;
      var quality = 0.0;
      for (final e in qualityWeights.entries) {
        quality += e.value * q[e.key]!;
      }
      final p = percentile(a['difficulty'] as double);
      final fit = 1 - (p - spec.target).abs() * 2.5;
      final score = quality / 100 * .55 + fit * .45;
      if (score > bestScore) {
        bestScore = score;
        best = c;
        a['qualityParts'] = q.map((k, v) => MapEntry(k, double.parse(v.toStringAsFixed(3))));
        a['quality'] = double.parse(quality.toStringAsFixed(1));
        a['percentile'] = double.parse(p.toStringAsFixed(3));
      }
    }
    if (best == null) throw StateError('Slot ${spec.slot}: no suitable distinct candidate within the generation budget');
    // Recompute the stored parts for the winner (the loop kept the last).
    final a = best['analysis'] as Map<String, dynamic>;
    final f = (a['features'] as Map).cast<String, num>();
    final q = qualityFactors(f, (a['ablation'] as Map).cast<String, bool>());
    final recent = chosen.reversed.take(4).map((x) => x['analysis'] as Map<String, dynamic>).toList();
    final arche = (a['archetypes'] as List).toSet();
    var overlap = 0.0;
    for (final r in recent) {
      final other = (r['archetypes'] as List).toSet();
      final union = arche.union(other).length;
      overlap = max(overlap, union == 0 ? 0 : arche.intersection(other).length / union);
    }
    q['originality'] = 1 - overlap;
    var quality = 0.0;
    for (final e in qualityWeights.entries) {
      quality += e.value * q[e.key]!;
    }
    a['qualityParts'] = q.map((k, v) => MapEntry(k, double.parse(v.toStringAsFixed(3))));
    a['quality'] = double.parse(quality.toStringAsFixed(1));
    a['percentile'] = double.parse(percentile(a['difficulty'] as double).toStringAsFixed(3));
    graphs.add(a['graph']);
    shapes.add(a['geometry']);
    chosen.add(best);
  }
  return chosen;
}

void writeOutputs(
  List<SlotSpec> specs,
  List<Map<String, dynamic>> results,
  List<Map<String, dynamic>> campaign,
  int seed,
) {
  const hands = {1: 'tutorial1', 2: 'tutorial2', 3: 'double', 6: 'woodBlock', 9: 'hole', 12: 'tape', 15: 'ghost', 20: 'bounce'};
  final levels = <Map<String, dynamic>>[];
  for (final (i, c) in campaign.indexed) {
    final spec = specs[i];
    final board = Map<String, dynamic>.of(c['board'] as Map<String, dynamic>);
    final a = c['analysis'] as Map<String, dynamic>;
    board['level'] = spec.slot;
    board['idea'] = idea(spec, a);
    if (hands[spec.slot] != null) board['hand'] = hands[spec.slot];
    board['breather'] = spec.breather;
    board['showcase'] = spec.showcase;
    board['seed'] = seed;
    board['candidates'] = (results[i]['candidates'] as List).length;
    board['schema'] = 8;
    if (Level.fromJson(board).pencils.any((p) => p.isShortDouble)) {
      throw StateError('Level ${spec.slot} contains a short double-headed pencil');
    }
    levels.add(board);
  }
  const encoder = JsonEncoder.withIndent(' ');
  File('$out/curatedLevels.json').writeAsStringSync(encoder.convert(levels));
  File('$out/campaign.json').writeAsStringSync(
    jsonEncode([
      for (final (i, c) in campaign.indexed)
        {
          'level': i + 1,
          'mechanics': mechanicsOf(Level.fromJson(levels[i])).toList(),
          'target': specs[i].target,
          ...(c['analysis'] as Map<String, dynamic>),
        },
    ]),
  );
  File('$out/stats.json').writeAsStringSync(
    jsonEncode({
      for (final r in results)
        '${r['slot']}': {
          'attempts': r['attempts'],
          'built': r['built'],
          'accepted': (r['candidates'] as List).length,
          'rejected': r['rejected'],
        },
    }),
  );
}

String idea(SlotSpec spec, Map<String, dynamic> a) {
  final f = (a['features'] as Map).cast<String, num>();
  if (spec.intro != null) {
    return switch (spec.intro!) {
      'double' => 'Either end of a double-headed pencil can lead',
      'wood' => 'A wooden block never moves: use the other end',
      'hole' => 'A pencil can travel through a portal, if its far side is clear',
      'tape' => 'Taped pencils leave together: clear both lanes',
      'ghost' => 'A faded pencil wakes when its twin leaves',
      _ => 'A rubber turns an untaped pencil by 90°',
    };
  }
  if (spec.slot <= 2) return spec.slot == 1 ? 'Tap a pencil and it slides out' : 'A pencil in the way stops the slide';
  final parts = <String>[
    if (f['combined']! > 0) 'a route through a turn and a portal',
    if (f['multiBounce']! > 0) 'a double bounce',
    if (f['portalDeps']! > 0 && f['combined'] == 0) 'a blocked portal exit',
    if (f['bounceDeps']! > 0 && f['multiBounce'] == 0) 'a blocked bounce',
    if (f['ghostKeys']! > 0) 'a ghost with a locked key',
    if (f['tapeAnd']! > 0) 'two lanes to clear',
    if (f['or']! > 0) 'a choice of tips',
    if (f['woodForce']! > 0) 'one tip walled off',
    if (f['unlockTwo']! > 0) 'a move that opens two',
  ];
  if (parts.isEmpty) parts.add('a chain of ${f['chain']} moves');
  final text = parts.take(2).join(' and ');
  return text[0].toUpperCase() + text.substring(1);
}

/// The same measurements for the catalog this one replaces
/// (design/campaign/backup/curatedLevels-installed-before-v8.json), on the pool's difficulty scale.
void writeAudit(List<Map<String, dynamic>> pool) {
  final old = (jsonDecode(File('design/campaign/backup/curatedLevels-installed-before-v8.json').readAsStringSync()) as List)
      .cast<Map<String, dynamic>>();
  final all = [
    for (final r in pool) ...(r['candidates'] as List).cast<Map<String, dynamic>>(),
  ];
  final raw = [
    for (final c in all) difficultyFactors((c['analysis']['features'] as Map).cast<String, num>()),
  ];
  final bounds = <String, (double, double)>{};
  for (final k in difficultyWeights.keys) {
    final values = raw.map((r) => r[k]!).toList()..sort();
    double at(double q) => values[(q * (values.length - 1)).round()];
    bounds[k] = (at(.05), at(.95));
  }
  final rows = <Map<String, dynamic>>[];
  for (final json in old) {
    final level = Level.fromJson(json);
    final hints = <Move>[];
    final p = Puzzle(level);
    while (!p.won) {
      final h = p.hint();
      if (h == null) break;
      hints.add(h);
      p.tap(h);
    }
    final a = analyse(level, json, hints, Plan(const [], const []));
    (a['features'] as Map)['chain'] = solutionDepth(level, hints.map(moveKey).toList());
    final f = (a['features'] as Map).cast<String, num>();
    final factors = difficultyFactors(f);
    var difficulty = 0.0;
    for (final e in difficultyWeights.entries) {
      final (lo, hi) = bounds[e.key]!;
      difficulty += e.value * ((factors[e.key]! - lo) / max(1e-9, hi - lo)).clamp(0.0, 1.0);
    }
    final q = qualityFactors(f, (a['ablation'] as Map).cast<String, bool>());
    q['originality'] = .5;
    var quality = 0.0;
    for (final e in qualityWeights.entries) {
      quality += e.value * q[e.key]!;
    }
    rows.add({
      'level': json['level'],
      'mechanics': mechanicsOf(level).toList(),
      'difficulty': double.parse(difficulty.toStringAsFixed(1)),
      'quality': double.parse(quality.toStringAsFixed(1)),
      'features': f,
      'naive': a['naive'],
      'ablation': a['ablation'],
      'graph': a['graph'],
      'geometry': a['geometry'],
    });
  }
  File('$out/old-campaign-audit.json').writeAsStringSync(jsonEncode(rows));
}

/// Dependency depth along the solution: a pencil sits one level above the
/// deepest pencil on its chosen route, its taped partner's route, or its
/// ghost owner (wood does not count).
int solutionDepth(Level level, List<String> solution) {
  final game = Puzzle(level);
  final byId = {for (final p in level.pencils) p.id: p};
  final occ = {
    for (final a in level.pencils)
      for (final c in a.cells) c: a.id,
  };
  final depth = <int, int>{};
  Set<int> blockers(int id, Tip tip) => {
    for (final c in game.trace(id, tip).route)
      if (occ[c] != null && occ[c] != id && occ[c] != byId[id]!.partner) occ[c]!,
  };
  for (final key in solution) {
    final id = int.parse(key.substring(0, key.length - 1));
    final tip = key.endsWith('H') ? Tip.head : Tip.tail;
    final p = byId[id]!;
    final before = {
      ...blockers(id, tip),
      if (p.partner != null) ...blockers(p.partner!, Tip.head),
      if (p.ghostFrom != null) p.ghostFrom!,
    };
    final d = 1 + before.map((b) => depth[b] ?? 0).fold<int>(0, (a, b) => max(a, b));
    depth[id] = d;
    if (p.partner != null) depth[p.partner!] = d;
  }
  return depth.values.fold<int>(0, (a, b) => max(a, b));
}

bool introPlayable(SlotSpec spec, Level level) {
  final intro = spec.intro;
  if (intro == null) return true;
  final game = Puzzle(level);
  final moves = game.freeMoves.map((m) => game.check(m)!).toList();
  return switch (intro) {
    'hole' => moves.any((c) => c.members.any((m) => m.transit != null)),
    'bounce' => moves.any((c) => c.members.any((m) => m.bounces.isNotEmpty)),
    'ghost' => level.pencils.any(
      (g) => g.ghostFrom != null && moves.any((c) => c.members.any((m) => m.id == g.ghostFrom)),
    ),
    'double' || 'wood' => moves.any(
      (c) => c.members.any((m) => level.pencils.firstWhere((p) => p.id == m.id).doubleHeaded),
    ),
    _ => true,
  };
}
