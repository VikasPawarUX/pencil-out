// The game engine for the campaign review page, compiled to JavaScript by
// tool/build_campaign_review.mjs. The page asks it for one state at a time
// (keyed by the moves that led there, '' for the start), so it can play any
// level without a precomputed state graph.
import 'dart:convert';
import 'dart:js_interop';

import 'package:pencilout/src/level.dart';
import 'package:pencilout/src/puzzle.dart';

@JS('pencilState')
external set _pencilState(JSFunction f);

String _key(Move m) => '${m.id}${m.tip == Tip.head ? "H" : "T"}';
String _xy(Cell c) => '${c.x}${c.y}';

Map<String, dynamic> _edge(MemberMove m) => {
  'id': m.id,
  'direction': m.direction.index,
  'tip': m.tip.name,
  'path': m.route.map(_xy).toList(),
  'body': [for (final f in m.footprints) f.map(_xy).toList()],
  'blocker': m.blocker,
  'reason': m.failure,
  'freeSteps': m.freeSteps,
  if (m.blockerCell != null) 'collision': _xy(m.blockerCell!),
  if (m.transit != null) 'portal': m.transit!.entranceSteps,
  'turns': [
    for (final b in m.bounces) [b.step, b.rubber.id, b.outgoing.index],
  ],
};

final _levels = <String, Level>{};

String state(String levelJson, String path) {
  final level = _levels[levelJson] ??= Level.fromJson(
    jsonDecode(levelJson) as Map<String, dynamic>,
  );
  var game = Puzzle(level);
  for (final step in path.split('.').where((s) => s.isNotEmpty)) {
    final move = (
      id: int.parse(step.substring(0, step.length - 1)),
      tip: step.endsWith('H') ? Tip.head : Tip.tail,
    );
    game = game.simulateMove(move).state;
  }
  final moves = <String, dynamic>{};
  for (final a in game.live.values) {
    if (a.partner != null && a.partner! < a.id) continue;
    for (final tip in a.doubleHeaded ? Tip.values : const [Tip.head]) {
      final move = (id: a.id, tip: tip);
      final s = game.simulateMove(move);
      final k = _key(move);
      moves[k] = {
        'outcome': s.result.outcome.name,
        'members': [
          for (final m in s.result.check?.members ?? <MemberMove>[]) _edge(m),
        ],
        'wake': s.awakened,
        if (s.result.outcome == TapOutcome.escaped)
          'next': path.isEmpty ? k : '$path.$k',
      };
    }
  }
  final hint = game.won ? null : game.hint();
  return jsonEncode({
    'live': game.live.keys.toList(),
    'open': game.openPortals.map(level.portals.indexOf).toList(),
    'moves': moves,
    'safe': game.safeMoves.map(_key).toList(),
    if (hint != null) 'hint': _key(hint),
    'solved': true,
  });
}

void main() {
  _pencilState = ((JSString level, JSString path) =>
      state(level.toDart, path.toDart).toJS).toJS;
}
