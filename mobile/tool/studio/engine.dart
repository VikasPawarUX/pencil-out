import 'dart:convert';
import 'dart:js_interop';
import 'package:pencilout/src/level.dart';
import 'package:pencilout/src/level_validation.dart';
import 'package:pencilout/src/puzzle.dart';

import '../campaign/relevance.dart';

@JS('studioEngine')
external set bridge(JSFunction f);
String key(Move m) => '${m.id}${m.tip == Tip.head ? 'H' : 'T'}';
Move parse(String s) => (
  id: int.parse(s.substring(0, s.length - 1)),
  tip: s.endsWith('T') ? Tip.tail : Tip.head,
);
String xy(Cell c) => '${c.x},${c.y}';
Map edge(MemberMove m) => {
  'id': m.id,
  'direction': m.direction.index,
  'tip': m.tip.name,
  'path': m.route.map(xy).toList(),
  'body': [for (final f in m.footprints) f.map(xy).toList()],
  'blocker': m.blocker,
  'reason': m.failure,
  'freeSteps': m.freeSteps,
  'collisionIndex': m.collisionIndex,
  if (m.blockerCell != null) 'collision': xy(m.blockerCell!),
  'portals': [for (final t in m.transits) t.entranceSteps],
  'cycle': m.cycle,
  'turns': [
    for (final b in m.bounces) [b.step, b.rubber.id, b.outgoing.index],
  ],
};

Map inspect(Puzzle game) {
  final moves = <String, dynamic>{};
  for (final a in game.live.values) {
    if (a.partner != null && a.partner! < a.id) continue;
    for (final tip in a.doubleHeaded ? Tip.values : [Tip.head]) {
      final move = (id: a.id, tip: tip);
      final s = game.simulateMove(move);
      final members = s.result.check?.members;
      final details = members == null
          ? [
              {
                ...edge(game.trace(a.id, tip)),
                'blocker': a.ghostFrom,
                'reason': 'match',
              },
            ]
          : members.map(edge).toList();
      moves[key(move)] = {
        'outcome': s.result.outcome.name,
        'members': details,
        'wake': s.awakened,
        'closed': s.result.closed.map(game.level.portals.indexOf).toList(),
      };
    }
  }
  return {
    'live': game.live.keys.toList(),
    'open': game.openPortals.map(game.level.portals.indexOf).toList(),
    'moves': moves,
  };
}

Map run(Map<String, dynamic> request) {
  final json = request['board'] as Map<String, dynamic>;
  final level = Level.fromJson(json);
  final game = Puzzle(level);
  // Reverse insertion certificate: replay through one-use portal closures too.
  if (request['plan'] != null) {
    if (level.pencils.any((p) => p.isShortDouble)) {
      return {'ok': false};
    }
    final routes = <Map>[];
    final alternatives = <String>{};
    for (final k in request['plan'] as List) {
      final move = parse(k as String);
      if (request['alternatives'] == true) {
        for (final other in game.freeMoves) {
          if (other == move) continue;
          for (final m in game.check(other)!.members) {
            alternatives.addAll(m.route.map(xy));
          }
        }
      }
      final result = game.tap(move);
      if (result.outcome != TapOutcome.escaped) return {'ok': false};
      if (request['routes'] == true) {
        for (final m in result.check!.members) {
          routes.add({
            'id': m.id,
            'path': m.route.map(xy).toList(),
            'portals': [for (final t in m.transits) t.entranceSteps],
            'turns': [for (final b in m.bounces) b.rubber.id],
          });
        }
      }
    }
    return {
      'ok': game.won,
      if (request['routes'] == true) 'routes': routes,
      if (request['alternatives'] == true)
        'alternatives': alternatives.toList(),
    };
  }
  final audit = RouteAudit();
  final errors = levelErrors(level, audit: audit);
  if (level.pencils.isEmpty) errors.add('Add a pencil to the board.');
  final marks = <int>{};
  for (final a in level.pencils) {
    if (a.id < 0) errors.add('Negative pencil ID');
    if (a.ghostFrom != null && (a.doubleHeaded || a.partner != null)) {
      errors.add('Ghost ${a.id} must be single and untaped');
    }
    if (a.ghostMark != null &&
        a.ghostFrom == null &&
        (!marks.add(a.ghostMark!) ||
            level.pencils.where((b) => b.ghostFrom == a.id).length != 1)) {
      errors.add('Missing or ambiguous ghost for ${a.id}');
    }
  }
  if (errors.isNotEmpty) {
    return {
      'errors': errors,
      'conflicts': audit.conflicts.map(edge).toList(),
      if (audit.seen.isNotEmpty && request['rules'] == null)
        'inspection': inspect(game),
    };
  }
  final rules = request['rules'] as Map?;
  if (rules != null) {
    for (final m in audit.routes.values) {
      final n = m.transits.length;
      if (n > (rules['max'] as int) || n > 1 && n < (rules['min'] as int)) {
        errors.add('Portal traversal range violated');
      }
      if (n > 0 && m.bounces.isNotEmpty && rules['mixed'] == false) {
        errors.add('Portal and rubber on one route');
      }
      if (m.bounces.length > 1 && rules['multi'] == false) {
        errors.add('Multiple rubber turns');
      }
    }
    // Require a witness on one actual successful replay. A dependency
    // must affect the same tip and route before a blocker is removed.
    final replay = game.snapshot();
    var chained = false, dependent = false;
    for (final k in request['witness'] as List? ?? []) {
      final move = parse(k as String);
      final result = replay.tap(move);
      if (result.outcome != TapOutcome.escaped) break;
      for (final m in result.check!.members) {
        if (m.transits.length > 1) chained = true;
        if (m.transits.isEmpty) continue;
        final before = game.trace(m.id, m.tip);
        if (before.failure == 'pencil' &&
            before.transit?.blockedAtExit == true &&
            before.route.join() == m.route.join()) {
          dependent = true;
        }
      }
    }
    if (rules['required'] == true && (!chained || !replay.won)) {
      errors.add('No successful chained move');
    }
    if (rules['dependency'] == true && (!dependent || !replay.won)) {
      errors.add(
        'No successful portal move with a downstream pencil dependency',
      );
    }
    if (errors.isNotEmpty) return {'errors': errors};
  }
  if (request['witness'] != null) {
    final proof = relevanceErrors(
      json,
      (request['witness'] as List).cast<String>().map(parse).toList(),
    );
    if (proof.isNotEmpty) return {'errors': proof};
  }
  for (final k in request['path'] as List? ?? []) {
    game.tap(parse(k as String));
  }

  final frames = <Map>[];
  while (true) {
    final frame = inspect(game);
    frames.add(frame);
    final hint = game.hint();
    if (hint == null) break;
    frame['hint'] = key(hint);
    game.tap(hint);
  }
  if (!game.won) errors.add('No solution from this arrangement.');
  return {'errors': errors, 'frames': frames};
}

void main() {
  bridge = ((JSString input) {
    try {
      return jsonEncode(
        run(jsonDecode(input.toDart) as Map<String, dynamic>),
      ).toJS;
    } catch (e) {
      return jsonEncode({
        'errors': ['Invalid data: $e'],
      }).toJS;
    }
  }).toJS;
}
