import 'package:flutter_test/flutter_test.dart';
import 'package:pencilout/src/player_progress.dart';

void main() {
  test('saves from before the wooden block rename keep their progress', () {
    final progress = PlayerProgress.decode(
      '{"level":12,"hints":4,"sound":false,"music":true,'
      '"stars":{"6":3,"11":2},"tutorials":["tipDouble","tipRubber"]}',
    );
    expect(progress.level, 12);
    expect(progress.hints, 4);
    expect(progress.sound, isFalse);
    expect(progress.haptics, isTrue);
    expect(progress.stars, {6: 3, 11: 2});
    expect(progress.tutorials, {'tipDouble', 'tipWoodBlock'});
  });

  test('unreadable progress starts fresh', () {
    expect(PlayerProgress.decode('not json').level, 1);
  });
}
