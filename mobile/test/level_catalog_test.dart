import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pencilout/main.dart';
import 'package:pencilout/src/board_frame.dart';
import 'package:pencilout/src/campaign_art.dart';
import 'package:pencilout/src/campaign_flight.dart';
import 'package:pencilout/src/game_strings.dart';
import 'package:pencilout/src/level_catalog.dart';
import 'package:pencilout/src/pencil_motion.dart';
import 'package:pencilout/src/play_effects.dart';
import 'package:pencilout/src/puzzle.dart';

void main() {
  test('file numbers must match the playable sequence', () async {
    Future<String> read(String name) async =>
        name == 'Level_02.json' ? '{"level":2}' : '{"level":1}';
    final boards = await readLevelFiles([
      'Level_02.json',
      'Level_01.json',
    ], read);
    expect(boards.map((b) => b['level']), [1, 2]);
    for (final paths in [
      ['Level_02.json'],
      ['Level_01.json', 'Level_1.json'],
      ['Level_01.json', 'Level_2.json'],
    ]) {
      await expectLater(readLevelFiles(paths, read), throwsFormatException);
    }
  });
  testWidgets('every installed level has both rendered atlases', (
    tester,
  ) async {
    await tester.runAsync(() async {
      final levels = await loadCampaign(rootBundle);
      expect(levels.length, greaterThanOrEqualTo(11));
      for (final level in levels) {
        for (final detail in [false, true]) {
          final art = await CampaignArt.load(
            level.number,
            pencilDetail: detail,
          );
          try {
            if (!detail) {
              expect(art.hasLayer('board'), isTrue);
              for (var i = 0; i < level.portals.length; i++) {
                expect(art.hasLayer('portal-$i-open'), isTrue);
                expect(art.hasLayer('portal-$i-closed'), isTrue);
              }
              for (final block in level.woodBlocks) {
                expect(art.hasLayer('block-${block.id}'), isTrue);
              }
            }
            for (final pencil in level.pencils) {
              expect(
                art.hasLayer('pencil-${pencil.id}'),
                isTrue,
                reason: 'Level ${level.number}',
              );
            }
          } finally {
            art.dispose();
          }
        }
      }
    });
  });
  testWidgets('all installed levels can be cleared using hints', (
    tester,
  ) async {
    final levels = (await tester.runAsync(() => loadCampaign(rootBundle)))!;
    for (final level in levels) {
      final game = Puzzle(level);
      while (!game.won) {
        final move = game.hint();
        expect(move, isNotNull, reason: 'Level ${level.number}');
        expect(game.tap(move!).outcome, TapOutcome.escaped);
      }
      expect(game.hearts, 3);
    }
  });
  testWidgets(
    'Level 9 tail keeps moving beyond the exit until off the XR screen',
    (tester) async {
      final level = (await tester.runAsync(() => loadCampaign(rootBundle)))![8];
      final game = Puzzle(level);
      final move = game.safeMoves.firstWhere(
        (m) =>
            m.tip == Tip.tail && game.check(m)!.members.single.transit != null,
      );
      final pencil = game.live[move.id]!;
      final member = game.tap(move).check!.members.single;
      const size = Size(414, 896);
      final frame = BoardFrame(
        level,
        size,
        const EdgeInsets.only(top: 44, bottom: 34),
        devicePixelRatio: 2,
      );
      final flight = CampaignFlight(
        pencil,
        member,
        level,
        viewportReach: frame.viewportReach,
      );
      final leg = flight.legs.last;
      final leave = flight.journey(flight.leaveTime);
      for (var tick = 1; tick <= 10; tick++) {
        final sample = flight.journey(flight.leaveTime + tick / 60);
        expect(
          sample.distance,
          closeTo(leave.distance + CampaignFlight.speed * tick / 60, 1e-6),
        );
      }
      final end = flight.journey(flight.duration);
      final tail = leg.line
          .sample(leg.line.head + end.distance - pencil.cells.length)
          .position;
      expect(
        (frame.boardCenter + frame.project(tail.dx, tail.dy)).dy,
        greaterThan(size.height),
      );
      expect(game.openPortals, isEmpty);
      expect(game.solvable, isTrue);
    },
  );
  for (final entry in {
    1: 'tipSlide',
    2: 'tipBump',
    3: 'tipDouble',
    6: 'tipWoodBlock',
    9: 'tipHole',
  }.entries) {
    testWidgets('installed level ${entry.key} renders with ${entry.value}', (
      tester,
    ) async {
      final (levels, strings, library, art) = (await tester.runAsync(() async {
        final levels = await loadCampaign(rootBundle);
        final strings = GameStrings.decode(
          await rootBundle.loadString('assets/original/localization.json'),
          [const Locale('en')],
        );
        return (
          levels,
          strings,
          await EscapeLibrary.load(),
          await CampaignArt.load(entry.key),
        );
      }))!;
      final level = levels[entry.key - 1];
      expect(level.usePrototype, isFalse);
      if (entry.key == 6) expect(level.woodBlocks, isNotEmpty);
      for (final pencil in level.pencils) {
        expect(art.layers, contains('pencil-${pencil.id}'));
      }
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(390, 844);
      addTearDown(tester.view.reset);
      await tester.pumpWidget(
        PencilOut(
          level: level,
          campaign: levels,
          strings: strings,
          escapeLibrary: library,
          initialArt: art,
        ),
      );
      await tester.pump(const Duration(seconds: 2));
      final tip = tester.widget<TeachingTip>(find.byType(TeachingTip));
      expect(tip.label, strings.text(entry.value));
      expect(tip.anchor, isNotNull);
      expect(tip.hand, entry.key != 2);
      if (entry.key == 9) {
        expect(tip.belowFirst, isTrue);
        final puzzle = Puzzle(level);
        final transit = puzzle.safeMoves
            .expand((move) => puzzle.check(move)!.members)
            .map((member) => member.transit)
            .nonNulls
            .first;
        final exit = BoardFrame(
          level,
          tester.view.physicalSize,
          EdgeInsets.zero,
          devicePixelRatio: tester.view.devicePixelRatio,
        ).cellCenter(level, transit.exit);
        expect(tip.anchor!.top.dx, closeTo(exit.dx, .001));
        expect(tip.anchor!.left.dy, closeTo(exit.dy, .001));
        await tester.pump(const Duration(seconds: 1));
        final bubble = tester.getRect(
          find.descendant(
            of: find.byType(TeachingTip),
            matching: find.byType(TipSticker),
          ),
        );
        expect(bubble.top, greaterThan(tip.anchor!.bottom.dy));
      }
    });
  }
}
