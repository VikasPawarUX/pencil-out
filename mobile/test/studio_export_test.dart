import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:pencilout/src/level.dart';
import 'package:pencilout/src/level_validation.dart';
import 'package:pencilout/src/puzzle.dart';

void main() {
  test(
    'Flutter decodes and plays the numbered browser export without conversion',
    () {
      const source = String.fromEnvironment(
        'STUDIO_EXPORT',
        defaultValue: 'test/fixtures/Level_100.json',
      );
      final raw = File(source).readAsStringSync();
      final level = Level.fromJson(jsonDecode(raw) as Map<String, dynamic>);
      expect(level.number, 100);
      expect(levelErrors(level), isEmpty);
      final game = Puzzle(level);
      final result = game.tap(game.hint()!);
      expect(result.outcome, TapOutcome.escaped);
      expect(result.closed, hasLength(2));
      expect(result.check!.members.single.bounces, hasLength(1));
      expect(game.won, true);
      expect(game.hearts, 3);
    },
  );
}
