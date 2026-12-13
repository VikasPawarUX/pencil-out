import 'package:pencilout/src/level.dart';
import 'package:pencilout/src/puzzle.dart';

/// Generation-only proof. A positive witness on one complete legal path is
/// sufficient. Missing evidence rejects the candidate, even if another
/// ordering might have demonstrated the interaction.
List<String> relevanceErrors(Map<String, dynamic> source, List<Move> solution) {
  final level = Level.fromJson(source);
  final game = Puzzle(level);
  final required = <String>{
    for (final block in level.woodBlocks) 'Wood ${block.id}',
    for (final m in level.mirrors) 'Rubber ${m.id}',
    for (final i in level.portals.indexed) 'Portal ${i.$1 + 1}',
    for (final p in level.pencils) ...[
      if (p.doubleHeaded) 'Double ${p.id}',
      if (p.ghostFrom != null) 'Ghost ${p.id}',
      if (p.partner != null && p.id < p.partner!) 'Tape ${p.id}+${p.partner}',
    ],
  };
  final involved = <int>{};
  var dependency = false;
  // Reconstruct the SAME reachable position, including spent portal pairs.
  // Only the tested mechanic changes. Never replay an altered prefix.
  Puzzle without({
    int? wood,
    int? rubber,
    int? portal,
    int? doubleId,
    bool reverse = false,
    Set<int> untape = const {},
    Set<int> wake = const {},
  }) {
    final arrows = <Map<String, dynamic>>[];
    for (final raw in source['arrows'] as List) {
      final a = Map<String, dynamic>.from(raw as Map);
      final id = a['id'] as int;
      if (!game.live.containsKey(id)) continue;
      if (id == doubleId) {
        a.remove('double');
        if (reverse) {
          final cells = game.live[id]!.cells;
          a['cells'] = (a['cells'] as List).reversed.toList();
          a['dir'] = Direction.between(cells[1], cells[0]).index;
        }
      }
      if (untape.contains(id)) a.remove('tape');
      if (wake.contains(id) ||
          (a['ghostFrom'] != null && !game.live.containsKey(a['ghostFrom']))) {
        a.remove('ghostFrom');
        a.remove('ghostMark');
      }
      arrows.add(a);
    }
    return Puzzle(
      Level.fromJson({
        ...source,
        'arrows': arrows,
        'woodBlocks': [
          for (final a
              in (source['woodBlocks'] ?? source['rubbers'] ?? []) as List)
            if (a['id'] != wood) a,
        ],
        'bounces': [
          for (final a in (source['bounces'] ?? []) as List)
            if (a['id'] != rubber) a,
        ],
        'holes': [
          for (final i in level.portals.indexed)
            if (i.$1 != portal && game.openPortals.contains(i.$2))
              source['holes'][i.$1],
        ],
      }),
    );
  }

  for (final move in solution) {
    final actor = game.live[move.id];
    if (actor == null || move.tip == Tip.tail && !actor.doubleHeaded) {
      return ['Invalid solution move'];
    }
    final checked = game.check(move)!;
    if (!checked.free) return ['Blocked solution move'];
    for (final p in game.live.values) {
      final head = (id: p.id, tip: Tip.head);
      if (game.live.containsKey(p.ghostFrom)) {
        final key = 'Ghost ${p.id}';
        if (required.contains(key) &&
            without(wake: {p.id, p.ghostFrom!}).check(head)!.free) {
          required.remove(key);
          dependency = true;
        }
        continue;
      }
      final front = game.check(head)!;
      if (p.partner != null && p.id < p.partner! && !front.free) {
        final key = 'Tape ${p.id}+${p.partner}';
        if (required.contains(key)) {
          final separate = without(untape: {p.id, p.partner!});
          final a = separate.check(head)!.free;
          final b = separate.check((id: p.partner!, tip: Tip.head))!.free;
          if (a != b &&
              front.members.any(
                (m) =>
                    m.failure == 'pencil' &&
                    m.blocker != p.id &&
                    m.blocker != p.partner,
              )) {
            required.remove(key);
            dependency = true;
          }
        }
      }
      for (final tip in p.doubleHeaded ? Tip.values : const [Tip.head]) {
        final action = (id: p.id, tip: tip);
        final check = tip == Tip.head ? front : game.check(action)!;
        for (final m in check.members) {
          if (m.failure == 'wood' &&
              required.contains('Wood ${m.blocker}') &&
              without(wood: m.blocker).check(action)!.free) {
            required.remove('Wood ${m.blocker}');
            involved.add(m.id);
            dependency = true;
          }
          if (m.failure == 'pencil' &&
              checked.members.any((x) => x.id == m.blocker)) {
            involved.addAll([m.id, m.blocker!]);
            dependency = true;
          }
        }
      }
      if (p.doubleHeaded && required.contains('Double ${p.id}')) {
        final tail = game.check((id: p.id, tip: Tip.tail))!;
        // Neutralize the available end and retain the blocked direction.
        if (front.free != tail.free &&
            !without(doubleId: p.id, reverse: front.free).check(head)!.free) {
          required.remove('Double ${p.id}');
          dependency = true;
        }
      }
    }
    for (final m in checked.members) {
      bool changes(Puzzle altered) {
        final alt = altered.trace(m.id, m.tip);
        return !alt.free ||
            alt.route.length != m.route.length ||
            m.route.indexed.any((entry) => entry.$2 != alt.route[entry.$1]);
      }

      for (final transit in m.transits) {
        final index = level.portals.indexWhere(
          (p) => p.entrance == transit.entrance || p.exit == transit.entrance,
        );
        if (changes(without(portal: index))) {
          required.remove('Portal ${index + 1}');
          involved.add(m.id);
        }
      }
      for (final turn in m.bounces) {
        if (changes(without(rubber: turn.rubber.id))) {
          required.remove('Rubber ${turn.rubber.id}');
          involved.add(m.id);
        }
      }
    }
    game.tap(move);
  }
  if (!game.won) return ['Incomplete solution'];
  return [
    for (final key in required) '$key has no demonstrated gameplay effect',
    if (!dependency) 'No blocking or unlocking relationship',
    for (final p in level.pencils)
      if (!p.doubleHeaded &&
          p.partner == null &&
          p.ghostMark == null &&
          !involved.contains(p.id))
        'Pencil ${p.id} has no route or dependency role',
  ];
}
