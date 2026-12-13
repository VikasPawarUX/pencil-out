// Writes design/campaign/REPORT.md from the generator's outputs:
// curatedLevels.json, campaign.json, stats.json, old-campaign-audit.json.
//
//   dart run tool/campaign/report.dart
import 'dart:convert';
import 'dart:io';
import 'dart:math';

const dir = 'design/campaign';

dynamic load(String name) => jsonDecode(File('$dir/$name').readAsStringSync());

String pct(num part, num whole) => '${(100 * part / whole).toStringAsFixed(0)}%';

void main() {
  final levels = (load('curatedLevels.json') as List).cast<Map<String, dynamic>>();
  final analysis = (load('campaign.json') as List).cast<Map<String, dynamic>>();
  final stats = (load('stats.json') as Map).cast<String, dynamic>();
  final old = (load('old-campaign-audit.json') as List).cast<Map<String, dynamic>>();
  final b = StringBuffer();
  Set<String> mech(Map<String, dynamic> a) => (a['mechanics'] as List).cast<String>().toSet();
  Map<String, num> feat(Map<String, dynamic> a) => (a['features'] as Map).cast<String, num>();

  b.writeln('# Pencil Out! · Campaign v8 (100 levels)\n');
  b.writeln(
    'Every level was rebuilt by reverse construction (tool/generate_campaign.dart). '
    'The Flutter app plays this catalog; the web game keeps its own 100 levels. '
    'Open [play.html](play.html) in Chrome to play any level with the web renderer and the app\'s own engine '
    '(compiled to JavaScript). *Inspect paths and dependencies* shows ids, routes, blockers and the solution from any position. '
    'Screenshots are in [screens/](screens/), one per level, taken before a full hint-driven playthrough.\n',
  );

  // ---- distribution
  final n = levels.length;
  int count(bool Function(Map<String, dynamic>) test) => analysis.where(test).length;
  final p = (Map<String, dynamic> a) => mech(a).contains('hole');
  final g = (Map<String, dynamic> a) => mech(a).contains('ghost');
  final bo = (Map<String, dynamic> a) => mech(a).contains('bounce');
  final rows = <(String, int, String)>[
    ('Double-headed', count((a) => mech(a).contains('double')), '65–75%'),
    ('Wooden blocks', count((a) => mech(a).contains('wood')), '45–55%'),
    ('Portals', count(p), '65–75%'),
    ('Taped pencils', count((a) => mech(a).contains('tape')), '40–50%'),
    ('Ghosts', count(g), '55–65%'),
    ('Bouncy rubbers', count(bo), '50–60%'),
    ('Portal + ghost', count((a) => p(a) && g(a)), '35–45%'),
    ('Portal + bounce', count((a) => p(a) && bo(a)), '30–40%'),
    ('Ghost + bounce', count((a) => g(a) && bo(a)), '30–40%'),
    ('Portal + ghost + bounce', count((a) => p(a) && g(a) && bo(a)), '20–25%'),
    ('Two or more bounces in one move', count((a) => feat(a)['multiBounce']! > 0), '10–15%'),
    ('All six mechanics', count((a) => mech(a).length == 6), '5–8%'),
  ];
  b.writeln('## Mechanic distribution\n');
  b.writeln('|Mechanic|Levels|Share|Target|');
  b.writeln('|---|---|---|---|');
  for (final (name, c, target) in rows) {
    b.writeln('|$name|$c|${pct(c, n)}|$target|');
  }
  b.writeln(
    '\nShares are of all 100 levels, as the brief states them. A level counts a mechanic when it is on the board; '
    'the ablation check (below) confirms each one changes the solution.\n',
  );

  // ---- rules
  final intro = {'double': 3, 'wood': 6, 'hole': 9, 'tape': 12, 'ghost': 15, 'bounce': 20};
  final broken = <String>[];
  for (final a in analysis) {
    final lv = a['level'] as int, m = mech(a);
    for (final e in intro.entries) {
      if (lv < e.value && m.contains(e.key)) broken.add('$lv has ${e.key} early');
      if (lv == e.value && !m.contains(e.key)) broken.add('$lv misses its introduction');
    }
    final pgb = ['hole', 'ghost', 'bounce'].where(m.contains).length;
    if (lv >= 15 && lv <= 19 && !m.contains('hole') && !m.contains('ghost')) broken.add('$lv: 15–19 rule');
    if (lv >= 20 && pgb < 1) broken.add('$lv: 20+ rule');
    if (lv >= 35 && pgb < 2) broken.add('$lv: 35+ rule');
    if (lv > 1) {
      final before = mech(analysis[lv - 2]);
      if (before.length == m.length && before.containsAll(m) && lv > 2) broken.add('$lv repeats ${lv - 1}\'s combination');
    }
  }
  b.writeln('## Mandatory rules\n');
  b.writeln('- Introductions at 1, 3, 6, 9, 12, 15 and 20, with nothing earlier: ${broken.where((x) => x.contains('early') || x.contains('introduction')).isEmpty ? 'met' : 'BROKEN'}.');
  b.writeln('- 15–19 contain a portal or a ghost; 20–100 at least one of portal/ghost/bounce; 35–100 at least two: ${broken.where((x) => x.contains('rule')).isEmpty ? 'met' : 'BROKEN'}.');
  final repeats = broken.where((x) => x.contains('repeats')).toList();
  b.writeln('- No two consecutive levels share a mechanic combination: ${repeats.isEmpty ? 'met' : '${repeats.length} repeats (${repeats.join('; ')})'}.');
  b.writeln(
    '- Every level passes, at build time: the editor validation (`levelErrors`), the rubber-compatibility check, '
    'an independent reverse-step check (`simulateMove(predecessor, move) == successor` for every planned step), '
    'forward replay, static-route checks, hint-driven play where every legal move is also safe, and 12 random-order playouts. '
    '`dart run tool/validate_campaign.dart` repeats the catalog checks, and the review capture plays every level to the end in the browser.\n',
  );
  if (broken.isNotEmpty) b.writeln('Problems: ${broken.join('; ')}\n');

  // ---- generation
  var attempts = 0, built = 0, accepted = 0;
  final reasons = <String, int>{};
  for (final s in stats.values) {
    attempts += s['attempts'] as int;
    built += s['built'] as int;
    accepted += s['accepted'] as int;
    (s['rejected'] as Map).forEach((k, v) => reasons[k] = (reasons[k] ?? 0) + (v as int));
  }
  b.writeln('## Generation\n');
  b.writeln(
    '$attempts board plans were attempted for the 100 slots; $built were built completely and $accepted passed every check '
    'and joined the candidate pool. The pool sets the difficulty scale, and one board was selected per slot.\n',
  );
  b.writeln('|Rejection reason|Count|');
  b.writeln('|---|---|');
  final sorted = reasons.entries.toList()..sort((a, b) => b.value.compareTo(a.value));
  for (final e in sorted.take(25)) {
    b.writeln('|${e.key}|${e.value}|');
  }
  b.writeln(
    '\n"No placement" counts single pencil placements the backtracking search abandoned, not whole boards. '
    'Boards whose constructed shape needed a mechanic it then did not use, that had a pencil with no dependency, '
    'or that a naive player could not get wrong are rejected as trivial.\n',
  );

  // ---- similarity
  final graphs = analysis.map((a) => a['graph']).toSet().length;
  final shapes = analysis.map((a) => a['geometry']).toSet().length;
  final oldGraphs = old.map((a) => a['graph']).toSet().length;
  b.writeln('## Similarity\n');
  b.writeln(
    '- $graphs distinct dependency-graph signatures in 100 levels (Weisfeiler–Lehman hashing over the dependency graph, '
    'labelled by mechanic and number of turns). The old campaign had $oldGraphs.',
  );
  b.writeln('- $shapes distinct board geometries under all 8 rotations and reflections.');
  var close = 0;
  for (var i = 1; i < analysis.length; i++) {
    final x = (analysis[i]['archetypes'] as List).toSet(), y = (analysis[i - 1]['archetypes'] as List).toSet();
    if (x.length == y.length && x.containsAll(y)) close++;
  }
  b.writeln('- $close consecutive pairs share the exact same archetype set.\n');

  // ---- difficulty curve
  b.writeln('## Difficulty and quality\n');
  b.writeln(
    'Difficulty (0–100) weights: logic depth 25, mechanic interactions 25, escape complexity 20, move availability 15, '
    'decisions 10, visual density 5. Each factor is scaled between the pool\'s 5th and 95th percentiles. '
    'Quality (0–100), a separate model: discoveries 25, mechanic relevance 20, originality 20, clarity 15, '
    'unlocking moments 15, efficiency 5.\n',
  );
  b.writeln('|Levels|Mean difficulty|Mean quality|Old mean difficulty|Old mean quality|');
  b.writeln('|---|---|---|---|---|');
  for (var lo = 1; lo <= 100; lo += 10) {
    final band = analysis.where((a) => (a['level'] as int) >= lo && (a['level'] as int) < lo + 10).toList();
    final oband = old.where((a) => (a['level'] as int) >= lo && (a['level'] as int) < lo + 10).toList();
    double mean(List<Map<String, dynamic>> l, String k) => l.map((a) => (a[k] as num).toDouble()).reduce((a, b) => a + b) / l.length;
    b.writeln(
      '|$lo–${lo + 9}|${mean(band, 'difficulty').toStringAsFixed(0)}|${mean(band, 'quality').toStringAsFixed(0)}|'
      '${mean(oband, 'difficulty').toStringAsFixed(0)}|${mean(oband, 'quality').toStringAsFixed(0)}|',
    );
  }
  b.writeln('\n${sparkline(analysis.map((a) => (a['difficulty'] as num).toDouble()).toList())}  (new, levels 1→100)\n');
  b.writeln('${sparkline(old.map((a) => (a['difficulty'] as num).toDouble()).toList())}  (old)\n');

  // ---- old vs new
  b.writeln('## Old and new campaign\n');
  double avg(List<Map<String, dynamic>> l, num Function(Map<String, dynamic>) f) =>
      l.map(f).fold<num>(0, (a, b) => a + b) / l.length;
  int trivial(List<Map<String, dynamic>> l) => l.where((a) => (a['level'] as int) > 8 && (a['naive'] as Map).values.every((v) => v == 0)).length;
  int idle(List<Map<String, dynamic>> l) => l.where((a) => (a['ablation'] as Map).values.any((v) => v == false)).length;
  b.writeln('|Measure|Old (v7)|New (v8)|');
  b.writeln('|---|---|---|');
  for (final (name, f) in <(String, num Function(Map<String, dynamic>))>[
    ('Pencils per level', (a) => feat(a)['pencils']!),
    ('Longest dependency chain', (a) => feat(a)['chain']!),
    ('Pencils free at the start', (a) => feat(a)['initialFree']!),
    ('Dependencies through a portal exit', (a) => feat(a)['portalDeps']!),
    ('Dependencies after a bounce', (a) => feat(a)['bounceDeps']!),
    ('Ghost keys that are themselves blocked', (a) => feat(a)['ghostKeys']!),
    ('Mean naive-player mistakes', (a) => feat(a)['naive']!),
  ]) {
    b.writeln('|$name|${avg(old, f).toStringAsFixed(2)}|${avg(analysis, f).toStringAsFixed(2)}|');
  }
  b.writeln('|Levels after 8 that every naive strategy solves|${trivial(old)}|${trivial(analysis)}|');
  b.writeln('|Levels with a mechanic that changes nothing|${idle(old)}|${idle(analysis)}|');
  b.writeln('|Distinct dependency structures|$oldGraphs|$graphs|');
  b.writeln(
    '\nThe old catalog is measured with the same code and on the same difficulty scale (design/campaign/old-campaign-audit.json). '
    'Its originality is fixed at 0.5 because it has no archetype labels.\n',
  );

  // ---- per level
  b.writeln('## Levels\n');
  b.writeln(
    'D = difficulty, Q = quality, Pct = difficulty percentile in the pool against the slot\'s target. '
    'Dependencies: `a ← b+c` needs both b and c gone, `|` separates a double pencil\'s tips, 1000+ is wood, `-` is free. '
    'Solution: H = head, T = tail. Naive = mistakes by the five naive strategies (30 = gives up).\n',
  );
  b.writeln('|#|Board|Pencils|Mechanics|Archetypes|D|Q|Pct / target|Chain|Naive|Dependencies|Solution|');
  b.writeln('|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (final (i, a) in analysis.indexed) {
    final l = levels[i];
    final shape = l['boardMask'] == null ? 'rect' : 'shaped';
    b.writeln(
      '|[${a['level']}](screens/${a['level']}.png)|${l['width']}×${l['height']} $shape|${(l['arrows'] as List).length}|'
      '${mech(a).join(', ')}|${(a['archetypes'] as List).join(', ')}|${a['difficulty']}|${a['quality']}|'
      '${a['percentile']} / ${(a['target'] as num).toStringAsFixed(2)}|${feat(a)['chain']}|${(a['naive'] as Map).values.join(' ')}|'
      '`${(a['deps'] as List).asMap().entries.map((e) => '${e.key}←${e.value}').join(' ')}`|${(a['solution'] as List).join(' ')}|',
    );
  }
  b.writeln(r'''
## Rules the campaign is built on

These are the app engine's rules (lib/src/puzzle.dart), which the generator mirrors (tool/campaign/geometry.dart `trace`) and then checks against the engine itself:

- A tapped pencil slides along its tip's ray to the board edge. Gaps in a shaped board can be crossed. A blocked slide costs a heart. Tapping a locked ghost does nothing and costs nothing.
- Portals work both ways and once only: all used pairs close on successful escape. A move can traverse multiple pairs while preserving its heading. Taped pencils cannot encounter portals.
- Rubbers turn an untaped pencil 90° in the rubber's cell ('/' or '\'). Taped pencils are stopped by a rubber ("incompatible rubber").
- A ghost blocks like any pencil until its owner leaves, then wakes.
- Wood never moves.

**How the generator guarantees the compatibility rules in every reachable state ("static routes").** Each portal pair is used by exactly one pencil end, and no other route touches its mouths. Portals, rubbers and wood are never placed on the cells of a route that is already traced, so pencils only ever block routes, never change them. Every route is therefore the same in every state. That makes compatibility (taped pencils meet no portal or rubber), checked once on the static routes, hold in all states. It also makes the puzzle monotone: every legal move is safe, there are no traps, and the hint is always correct. The engine check confirms this at every state of the hint path (`safeMoves == freeMoves`).

**Inconsistencies found and resolved**

- The app had the bounce engine but did not draw rubbers or animate bounces. Rubbers are now baked (`bounce-<id>` layers) and drawn, and bounced pencils follow their route, including turns after a portal, with a squash, sound and haptic.
- The tutorial schedule in the app (portal 10, tape 15, ghost 20) did not match the brief. It is now portal 9, tape 12, ghost 15 and rubber 20, with a rubber tip in all 20 languages.
- `hand: 'rubber'` in level JSON is read as the legacy wood tutorial. New levels use `bounce` for the rubber introduction.
- Introductions (3, 6, 9, 15, 20) open with the new piece playable, so each tip points at a real move. The way out without the new piece is blocked: a pencil on a double's head side or on the straight line past a portal or rubber, or wood on one end. On 9 and 20 that pencil is there only to show why the portal or rubber is needed. Levels 1–2 keep pencils of at most three cells, because their escape clips are pre-baked.
- A tip shown only because its feature is still unseen (for example the rubber tip for a save that skipped level 20) now waits for a board where the feature can be played, instead of pointing at another pencil.
- App bugs found while testing the new boards, and fixed: warped pencils (bent pencils escaping, and now bounces) were drawn at the wrong size whenever the detail atlas was decoded below its baked density; a queued tap released during an escape could modify the escape list while it was being iterated (crash); levels 1–2 named only five pencil colours for accessibility (crash with colours 5–7).
- The level 1–2 art bakes (bake_prototype.mjs, bake_escape.mjs) read the web game's catalog; they now read the mobile catalog like the main bake.
- The pilot validator only traced routes from the start state. The generator adds the static-route checks above and per-state hint checks.

## Player progress

Saves now record the catalog version (`campaign: 8`). A save from the old catalog keeps everything: stars by level number, the unlock frontier, hints, settings and seen tips. Nothing is reset; the rubber tip shows once when first met. Backups of the replaced catalogs are in design/review/backup/ (flutter-v7.json, web-v7.json).

## Limitations

- Static routes rule out some ideas the engine allows: a portal closing to change another pencil's route, two pencils sharing one portal, or a rubber placed after a route was planned. That trade buys guaranteed compatibility and trap-free boards.
- Difficulty and quality are models, calibrated on the candidate pool, not on playtests. The naive players are simulations of simple strategies.
- Monotone boards have no dead ends, so mistakes only cost hearts; difficulty comes from reading routes and order, not from avoiding traps.
- The rubber art is the source game's eraser laid at 45°, not a purpose-made asset. The review page draws its own stripe cue.
- The web game still plays the old catalog (by decision); play.html uses the web renderer with the app's engine compiled to JavaScript.
''');
  File('$dir/REPORT.md').writeAsStringSync(b.toString());
  stdout.writeln('wrote $dir/REPORT.md');
}

String sparkline(List<double> values) {
  const bars = '▁▂▃▄▅▆▇█';
  final hi = values.reduce(max), lo = values.reduce(min);
  return values.map((v) => bars[((v - lo) / max(1e-9, hi - lo) * 7).round()]).join();
}
