import 'dart:convert';
import 'dart:io';
import 'package:flutter_test/flutter_test.dart';
import 'package:pencilout/src/campaign_flight.dart';
import 'package:pencilout/src/level.dart';
import 'package:pencilout/src/level_validation.dart';
import 'package:pencilout/src/puzzle.dart';
import '../tool/review_levels.dart' as lab;

Level fixture(String paths, String props) => Level.fromJson(
  lab.makeBoard((
    title: '',
    intent: '',
    paths: paths,
    props: props,
    milestone: 25,
    size: '66',
    dependencies: '',
  ), 1),
);
const head = (id: 0, tip: Tip.head);
void main() {
  const two = 'h2002 h3204';
  const three = '$two h3415';
  test('two and three pairs commit once with no immediate retrigger', () {
    for (final paths in ['0010', '010010', '0010d']) {
      for (final props in [two, three]) {
        final p = Puzzle(fixture(paths, props));
        final result = p.tap(head);
        final member = result.check!.members.single;
        expect(result.outcome, TapOutcome.escaped);
        expect(member.transits.length, props == two ? 2 : 3);
        expect(result.closed.length, member.transits.length);
        expect(p.openPortals, isEmpty);
        expect(p.hearts, 3);
        expect(
          member.footprints.every(
            (f) => f.length == p.level.pencils.single.cells.length,
          ),
          isTrue,
        );
        final flight = CampaignFlight(p.level.pencils.single, member, p.level);
        expect(flight.legs.length, member.transits.length + 1);
        for (final leg in flight.legs.skip(1)) {
          expect(flight.journey(leg.start).scale, closeTo(0, 1e-7));
        }
        expect(flight.journey(flight.leaveTime).scale, 1);
      }
    }
    final p = Puzzle(fixture('1000d', three));
    expect(p.check(head)!.members.single.transits, isEmpty);
    expect(p.tap((id: 0, tip: Tip.tail)).closed, hasLength(3));
  });
  test('ghost waits for matching success then uses the entire chain', () {
    final p = Puzzle(fixture('5150 0010g0', three));
    const ghost = (id: 1, tip: Tip.head);
    expect(p.tap(ghost).outcome, TapOutcome.ignored);
    expect(p.simulateMove(head).awakened, [1]);
    p.tap(head);
    expect(p.tap(ghost).closed, hasLength(3));
  });
  test('late blockers restore body, portals and sleeping ghost atomically', () {
    for (final props in ['$two w24', '$three w35']) {
      final game = Puzzle(fixture('010010 5150g0', props));
      final original = game.live[0]!;
      final sim = game.simulateMove(head);
      expect(sim.awakened, isEmpty);
      final m = game.tap(head).check!.members.single;
      expect(m.transits.last.blockedAtExit, isTrue);
      expect(m.failure, 'wood');
      expect(game.openPortals, game.level.portals);
      expect(game.live[0], same(original));
      expect(game.hearts, 2);
      expect(game.tap((id: 1, tip: Tip.head)).outcome, TapOutcome.ignored);
      final flight = CampaignFlight(original, m, game.level, bumpTarget: 0);
      expect(flight.journey(flight.duration), flight.journey(0));
      expect(flight.legs.length, game.level.portals.length + 1);
    }
  });
  test('alternating portals and reflected turns preserve heading', () {
    for (final props in [
      'h2004 s24 h2255',
      'b20 h2242 b44',
      'b20 h2242 h4401',
    ]) {
      final p = Puzzle(fixture('010010', props));
      final m = p.tap(head).check!.members.single;
      expect(p.won, isTrue, reason: props);
      expect(m.transits.length + m.bounces.length, 3);
      final flight = CampaignFlight(p.level.pencils.single, m, p.level);
      expect(flight.bounceTimes.length, m.bounces.length);
      for (final event in flight.bounceTimes) {
        expect(event.time, lessThan(flight.leaveTime));
      }
    }
  });
  test(
    'portal and portal-rubber cycles are rejected even with a free opposite tip',
    () {
      for (final props in ['h4000', 'h4023 b43 s45 b05 s00']) {
        final p = Puzzle(fixture('102030d', props));
        expect(p.check(head)!.members.single.cycle, isTrue, reason: props);
        expect(levelErrors(p.level).join(), contains('Infinite loop'));
        expect(p.tap(head).outcome, TapOutcome.blocked);
        expect(p.hearts, 2);
      }
    },
  );
  test('a portal consumed by a different pencil exposes a future loop', () {
    final level = fixture('111020d 3231', 'h3052 h4000');
    final game = Puzzle(level);
    expect(game.trace(0, Tip.head).cycle, isFalse);
    expect(game.tap((id: 1, tip: Tip.head)).outcome, TapOutcome.escaped);
    expect(game.trace(0, Tip.head).cycle, isTrue);
    expect(levelErrors(level).join(), contains('Infinite loop'));
  });
  test('connected pencils cannot pass through a portal in either lane', () {
    final p = Puzzle(fixture('0111t1 0212t0', 'h4253'));
    final result = p.tap(head);
    expect(result.outcome, TapOutcome.blocked);
    expect(result.check!.members.last.failure, 'connected portal');
    expect(p.hearts, 2);
    expect(p.openPortals, hasLength(1));
  });
  test('a bounced pencil is drawn along its turn and out the new way', () {
    final level = Level.fromJson({
      'level': 40,
      'width': 5,
      'height': 5,
      'arrows': [
        {
          'id': 0,
          'dir': 1,
          'color': 0,
          'cells': [
            {'x': 0, 'y': 2},
            {'x': 1, 'y': 2},
          ],
        },
      ],
      'woodBlocks': [],
      'holes': [],
      'bounces': [
        {'id': 2000, 'x': 3, 'y': 2, 'orientation': '/'},
      ],
    });
    final move = Puzzle(level).check(head)!.members.single;
    expect(move.free, isTrue);
    expect(move.bounces.single.outgoing, Direction.up);
    final flight = CampaignFlight(level.pencils.single, move, level);
    expect(flight.routed, isTrue);
    // Board-centred coordinates: column 3 is x = 1, row 2 is y = 0.
    final past = flight.path.sample(flight.path.end + 2);
    expect(past.position.dx, closeTo(1, 1e-9));
    expect(past.tangent.dy, lessThan(-.99));
    final atHead = flight.path.sample(flight.path.head);
    expect(atHead.position, const Offset(-1, 0));
    final turn = flight.bounceTimes.single;
    expect(turn.rubber, 2000);
    expect(turn.time, greaterThan(0));
    expect(turn.time, lessThan(flight.leaveTime));
    // The trail follows the turn too.
    expect(flight.trail.last.x, closeTo(1, .05));
  });

  test('curved bodies turn and linked pencils remain incompatible', () {
    for (final (paths, props, id, tip, blocker) in [
      ('030212', 's32', 0, Tip.head, null),
      ('030212', 'h2204 s34', 0, Tip.head, null),
      ('030212d', 's32', 0, Tip.head, null),
      ('030212d', 's04', 0, Tip.tail, null),
      ('5150 030212g0', 's32', 1, Tip.head, 0),
      ('030212 2221', 's32', 0, Tip.head, 1),
      ('0111t1 0212t0', 's41', 0, Tip.head, null),
    ]) {
      final board = fixture(paths, props);
      final linked = paths.contains('t');
      expect(
        rubberCompatibilityErrors(board),
        linked ? isNotEmpty : isEmpty,
        reason: props,
      );
      final puzzle = Puzzle(board);
      if (blocker != null) {
        expect(
          puzzle.tap((id: blocker, tip: Tip.head)).outcome,
          TapOutcome.escaped,
        );
      }
      final result = puzzle.tap((id: id, tip: tip));
      if (!linked) {
        expect(result.outcome, TapOutcome.escaped, reason: paths);
        expect(result.check!.members.single.bounces, isNotEmpty);
        continue;
      }
      expect(result.outcome, TapOutcome.blocked);
      expect(result.check!.members.first.failure, 'incompatible rubber');
      expect(result.check!.members.first.bounces, isEmpty);
    }
    final valid = fixture('0212 5150 242535', 's32');
    expect(rubberCompatibilityErrors(valid), isEmpty);
    expect(Puzzle(valid).tap(head).outcome, TapOutcome.escaped);
  });

  test('allow portal chains in authoring and reverse generation', () {
    for (final (paths, props) in [
      ('0010', 'h2002 h3255'), // Straight across a second pair.
      ('302010d', 'h4002 h5532'), // Tail, crossing the other end.
      ('0010', 'h0220 h3255'), // Reverse portal traversal.
      ('0010', 'h2055 h3002 h3254'), // First pair may already be closed.
      ('0010', 'h2004 s24 h2255'), // Exit turns at a rubber.
      ('5150 0010g0', 'h2002 h3255'), // Dormant ghost.
      ('0010 2223', 'h2002 h3255'), // Removable blocker.
    ]) {
      final board = fixture(paths, props);
      expect(levelErrors(board), isEmpty, reason: props);
      expect(lab.constraints(board, 25), isNull);
    }
    expect(levelErrors(fixture('0010', 'h2002 h0355')), isEmpty);
  });
  test('original Level 93 and archived v8 routes remain playable', () {
    final archived = Level.decodeCatalog(
      File('design/review/backup/flutter-v7.json').readAsStringSync(),
    );
    expect(levelErrors(archived[92]), isEmpty);
    final live = Level.decodeCatalog(
      File('assets/original/curatedLevels.json').readAsStringSync(),
    );
    expect(live, hasLength(100));
    for (final l in live) {
      expect(
        RouteAudit().validate(Puzzle(l)),
        isNull,
        reason: 'Level ${l.number}',
      );
    }
  });
  test('fixed introduction slots and twenty mixed boards after slot 20', () {
    final slots = [
      for (int i = 1; i <= 100; i++)
        [
          for (final e in lab.schedule.entries)
            if (e.value <= i && (e.key != 'hole' || i <= 40)) e.key,
        ],
    ];
    expect(lab.distributionErrors(slots), isEmpty);
    slots[39].remove('hole');
    expect(lab.distributionErrors(slots), hasLength(1));
    slots[19].remove('bounce');
    slots[18].add('bounce');
    expect(lab.distributionErrors(slots), hasLength(3));
  });
  test('all eight contacts and flexible two-turn body', () {
    expect(Direction.values.map((d) => reflect(d, true).index), [1, 0, 3, 2]);
    expect(Direction.values.map((d) => reflect(d, false).index), [3, 2, 1, 0]);
    final p = Puzzle(fixture('021222', 's32 b30'));
    final m = p.check(head)!.members.single;
    expect(m.route.map(lab.xy), ['32', '31', '30', '20', '10', '00']);
    expect(m.footprints[2].map(lab.xy), ['22', '32', '31']);
    expect(m.footprints.last.any(p.level.contains), false);
    expect(p.simulateMove(head).state.stars, 3);
    expect(p.live, isNotEmpty);
  });
  test(
    'double tip chooses an independent reflected lane, wood loses one heart',
    () {
      final p = Puzzle(fixture('2232d', 's42 w41 b12'));
      expect(p.hint(), (id: 0, tip: Tip.tail));
      expect(p.tap(head).outcome, TapOutcome.blocked);
      expect(p.hearts, 2);
      expect(
        p
            .tap((id: 0, tip: Tip.tail))
            .check!
            .members
            .single
            .bounces
            .single
            .outgoing,
        Direction.up,
      );
      expect(p.stars, 2);
    },
  );
  test(
    'both portal orders retain obstruction, entrance and hearts on simulation',
    () {
      for (final props in ['s22 h2143 w42', 'h2233 s43 w42']) {
        final p = Puzzle(fixture('0212', props));
        final s = p.simulateMove(head);
        final m = s.result.check!.members.single;
        expect(m.failure, 'wood');
        expect(m.transit!.blockedAtExit, true);
        expect(m.bounces, hasLength(1));
        expect(s.state.openPortals, p.openPortals);
        expect(s.state.hearts, 2);
        expect(p.hearts, 3);
      }
    },
  );
  test('loop and incompatible contact fail atomically', () {
    for (final (paths, props, reason) in [
      ('1020', 's00 b40 s44 b04', 'cycle'),
      ('0111t1 0212t0', 's41', 'incompatible rubber'),
    ]) {
      final p = Puzzle(fixture(paths, props));
      expect(p.tap(head).check!.members.first.failure, reason);
      expect(p.live.length, p.level.pencils.length);
      expect(p.hearts, 2);
      expect(p.hint(), isNull);
    }
  });
  test('sleeping body obstructs a reflected path until unlocked and moved', () {
    final p = Puzzle(fixture('0212 5150 2120g1', 's22'));
    expect(p.tap((id: 2, tip: Tip.head)).outcome, TapOutcome.ignored);
    expect(p.hearts, 3);
    expect(p.check(head)!.members.single.blocker, 2);
    expect(p.simulateMove((id: 1, tip: Tip.head)).awakened, [2]);
    p.tap((id: 1, tip: Tip.head));
    p.tap((id: 2, tip: Tip.head));
    expect(p.tap(head).outcome, TapOutcome.escaped);
  });
  test('either taped lane rejects routing props, one jam costs one heart', () {
    for (final props in ['s41', 'b42', 'h4153', 'h4253']) {
      expect(lab.constraints(fixture('0111t1 0212t0', props), 25), isNotNull);
    }
    final p = Puzzle(fixture('0111t1 0212t0', 'w42'));
    expect(p.tap(head).outcome, TapOutcome.blocked);
    expect(p.live.length, 2);
    expect(p.hearts, 2);
  });
  test(
    'schedule, review eligibility and deterministic reverse search with safe hints',
    () {
      expect(lab.constraints(fixture('0111', ''), 15), isNotNull);
      final expected = jsonDecode(
        File('design/review/experiments.json').readAsStringSync(),
      );
      final shapes = <String>{}, graphs = <String>{};
      for (final (i, rule) in lab.plans.indexed) {
        if (rule.title == 'Bookends') {
          // This archived blueprint contains a two-cell double. Keep it intact.
          expect(
            () => lab.build(rule, i + 1),
            throwsA(
              isA<FormatException>().having(
                (e) => e.message,
                'spacing',
                contains('pencil 6'),
              ),
            ),
          );
          continue;
        }
        final item = lab.build(rule, i + 1);
        expect(
          jsonEncode(item),
          // Curved turns change reverse search choices on rubber boards.
          jsonEncode(
            rule.props.contains(RegExp('[sb]'))
                ? lab.build(rule, i + 1)
                : expected[i],
          ),
          reason: rule.title,
        );
        final l = Level.fromJson(item['board']);
        expect(shapes.add(lab.signature(l)), true);
        expect(graphs.add(item['signature']), true);
        expect(item['traps'], 0);
        expect(item['solvable'], true);
        for (final k in lab.mechanics(l)) {
          expect(lab.constraints(l, lab.schedule[k]! - 1), isNotNull);
        }
      }
    },
  );
}
