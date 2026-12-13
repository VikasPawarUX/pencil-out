import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:pencilout/src/level.dart';
import 'package:pencilout/src/level_validation.dart';
import 'package:pencilout/src/puzzle.dart';

Map<String, int>? cellJson(Cell? cell) =>
    cell == null ? null : {'x': cell.x, 'y': cell.y};

Map<String, Object?> portalJson(Portal portal) => {
  'entrance': cellJson(portal.entrance),
  'exit': cellJson(portal.exit),
};

Map<String, int> moveJson(Move move) => {'id': move.id, 'end': move.tip.index};

Object? transitJson(Transit? transit, Direction direction) => transit == null
    ? null
    : {
        'entrance': cellJson(transit.entrance),
        'exit': cellJson(transit.exit),
        'exitDir': direction.index,
        'entranceSteps': transit.entranceSteps,
        'exitSteps': transit.exitSteps,
        'blockedAtExit': transit.blockedAtExit,
      };

void main() {
  // Engine parity with the source game: its recorded move checks
  // (source_rule_fixtures.json) are for the v7 boards, kept as a backup since
  // campaign v8 replaced them (see test/campaign_v8_test.dart).
  final levels = Level.decodeCatalog(
    File(
      'design/campaign/backup/curatedLevels-installed-before-v8.json',
    ).readAsStringSync(),
  );
  final fixtures =
      (jsonDecode(File('test/source_rule_fixtures.json').readAsStringSync())
              as List)
          .cast<Map<String, dynamic>>();

  test('campaign placement and mechanic introductions match the source', () {
    expect(
      levels.map((level) => level.number),
      List.generate(100, (i) => i + 1),
    );
    expect(
      levels.firstWhere((l) => l.pencils.any((p) => p.doubleHeaded)).number,
      3,
    );
    expect(levels.firstWhere((l) => l.woodBlocks.isNotEmpty).number, 6);
    expect(levels.firstWhere((l) => l.portals.isNotEmpty).number, 10);
    expect(
      levels.firstWhere((l) => l.pencils.any((p) => p.partner != null)).number,
      15,
    );
    expect(
      levels
          .firstWhere((l) => l.pencils.any((p) => p.ghostFrom != null))
          .number,
      20,
    );

    for (final level in levels) {
      // The archived catalog deliberately contains traps, exercised below.
      expect(placementErrors(level), isEmpty, reason: 'Level ${level.number}');
    }
  });

  for (final (index, fixture) in fixtures.indexed) {
    test(
      'level ${index + 1} matches original move checks and hints through completion',
      () {
        final puzzle = Puzzle(levels[index]);
        expect(puzzle.level.number, fixture['level']);
        expect(puzzle.solvable, isTrue);
        for (final position in fixture['positions'] as List) {
          expect(puzzle.freeMoves.map(moveJson), position['legal']);
          expect(puzzle.safeMoves.map(moveJson), position['safe']);
          for (final check in position['checks'] as List) {
            final move = (
              id: check[0] as int,
              tip: Tip.values[check[1] as int],
            );
            expect(
              puzzle
                  .check(move)!
                  .members
                  .map(
                    (member) => [
                      member.id,
                      member.tip.index,
                      member.direction.index,
                      member.blocker ?? -1,
                      member.freeSteps,
                      member.route.length,
                      cellJson(member.blockerCell),
                      transitJson(member.transit, member.direction),
                    ],
                  ),
              check[2],
              reason: 'Checking $move on level ${puzzle.level.number}',
            );
          }

          final hint = puzzle.hint()!;
          expect(moveJson(hint), position['hint']);
          final result = puzzle.tap(hint);
          expect(result.outcome, TapOutcome.escaped);
          expect(result.closed.map(portalJson), position['closed']);
        }
        expect(puzzle.won, isTrue);
        expect(puzzle.stars, 3);
      },
    );
  }

  test('level data from before the wooden block rename still loads', () {
    final legacy = Level.fromJson({
      'level': 6,
      'width': 3,
      'height': 1,
      'arrows': [
        {
          'id': 0,
          'color': 0,
          'cells': [
            {'x': 0, 'y': 0},
          ],
          'dir': 1,
        },
      ],
      'rubbers': [
        {'id': 1000, 'x': 2, 'y': 0, 'w': 1, 'h': 1},
      ],
      'holes': [],
      'hand': 'rubber',
    });
    expect(legacy.woodBlocks.single.cells, [(x: 2, y: 0)]);
    expect(legacy.tutorial, 'woodBlock');
    final puzzle = Puzzle(legacy);
    final blocked = puzzle.check((id: 0, tip: Tip.head))!;
    expect(blocked.members.single.blocker, 1000);
  });

  test('blocked attempts deduct hearts and stars depend only on hearts', () {
    final level = levels[1];
    final initial = Puzzle(level);
    final blocked = level.pencils
        .map((p) => (id: p.id, tip: Tip.head))
        .firstWhere((move) => !initial.check(move)!.free);
    for (var heartsLost = 0; heartsLost <= 3; heartsLost++) {
      final puzzle = Puzzle(level);
      for (var i = 0; i < heartsLost; i++) {
        expect(puzzle.tap(blocked).outcome, TapOutcome.blocked);
      }
      if (heartsLost == 3) {
        expect(puzzle.lost, isTrue);
        expect(puzzle.tap(puzzle.freeMoves.first).outcome, TapOutcome.ignored);
      } else {
        while (!puzzle.won) {
          puzzle.tap(puzzle.hint()!);
        }
      }
      expect(puzzle.stars, 3 - heartsLost);
    }
  });

  test('spending a needed one-use portal can leave the board stuck', () {
    var trapsChecked = 0;
    for (final level in levels.where((level) => level.portals.isNotEmpty)) {
      final puzzle = Puzzle(level);
      final safe = puzzle.safeMoves.toSet();
      final trap = puzzle.freeMoves
          .where(
            (move) =>
                !safe.contains(move) &&
                puzzle
                    .check(move)!
                    .members
                    .any((member) => member.transit != null),
          )
          .firstOrNull;
      if (trap == null) continue;
      expect(levelErrors(level).join(), contains('No solution'));
      final result = puzzle.tap(trap);
      expect(result.outcome, TapOutcome.escaped);
      expect(result.closed, isNotEmpty);
      expect(puzzle.stuck, isTrue);
      expect(puzzle.hearts, 3);
      expect(puzzle.hint(), isNull);
      trapsChecked++;
    }
    expect(trapsChecked, greaterThan(10));
  });

  test('a direct tap on a locked ghost preserves hearts', () {
    final puzzle = Puzzle(levels[19]);
    final ghost = puzzle.live.values.firstWhere((p) => p.ghostFrom != null);
    expect(
      puzzle.tap((id: ghost.id, tip: Tip.head)).outcome,
      TapOutcome.ignored,
    );
    expect(puzzle.hearts, 3);
    expect(puzzle.live.containsKey(ghost.id), isTrue);
  });
}
