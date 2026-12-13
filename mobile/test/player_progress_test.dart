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

  test('skipped levels cannot unlock the campaign', () {
    final progress = PlayerProgress(level: 100, stars: {3: 2, 100: 3});
    expect(progress.unlockedLevel(100), 1);
    progress.stars[1] = 3;
    expect(progress.unlockedLevel(100), 2);
    progress.stars[2] = 2;
    expect(progress.unlockedLevel(100), 4);
    expect(progress.stars[100], 3);
  });

  test('saves from campaign 7 keep stars, unlocks and tips on campaign 8', () {
    final stars = {for (var n = 1; n <= 37; n++) n: 1 + n % 3};
    final progress = PlayerProgress.decode(
      '{"level":38,"hints":9,"stars":{${stars.entries.map((e) => '"${e.key}":${e.value}').join(',')}},'
      '"tutorials":["tipSlide","tipDouble","tipHole","tipTape"]}',
    );
    expect(progress.savedCampaign, 7);
    expect(PlayerProgress.campaignVersion, 8);
    expect(progress.stars, stars);
    expect(progress.unlockedLevel(100), 38);
    expect(progress.level, 38);
    expect(progress.tutorials, {'tipSlide', 'tipDouble', 'tipHole', 'tipTape'});
    expect(progress.tutorials.contains('tipBounce'), isFalse);
    expect(PlayerProgress().savedCampaign, 8);
  });

  test('unreadable progress starts fresh', () {
    expect(PlayerProgress.decode('not json').level, 1);
  });
}
