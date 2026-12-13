import 'package:flutter_test/flutter_test.dart';
import 'package:pencilout/src/level.dart';
import 'package:pencilout/src/level_validation.dart';

void main() {
  Level board(
    List<(int, int)> cells, {
    int color = 0,
    bool twoTips = true,
    int dir = 1,
  }) => Level.fromJson({
    'width': 5,
    'height': 5,
    'level': 1,
    'arrows': [
      {
        'id': 4,
        'dir': dir,
        'color': color,
        'double': twoTips,
        'cells': [
          for (final (x, y) in cells) {'x': x, 'y': y},
        ],
      },
    ],
    'holes': [],
  });
  test('straight doubles need three cells in every color and direction', () {
    for (final dir in Direction.values) {
      final line = [
        for (var i = -1; i <= 1; i++) (2 + i * dir.dx, 2 + i * dir.dy),
      ];
      for (var color = 0; color < 8; color++) {
        for (final n in [1, 2]) {
          final l = board(line.take(n).toList(), color: color, dir: dir.index);
          expect(
            levelErrors(l).single,
            contains('pencil 4 needs at least 3 cells'),
          );
          expect(l.pencils.single.cells, hasLength(n));
        }
        expect(levelErrors(board(line, color: color, dir: dir.index)), isEmpty);
        expect(
          levelErrors(
            board(
              line.take(2).toList(),
              color: color,
              dir: dir.index,
              twoTips: false,
            ),
          ),
          isEmpty,
        );
      }
    }
  });
  test('a three-cell bend may span just two rows and two columns', () {
    for (final twoTips in [true, false]) {
      expect(
        levelErrors(board([(0, 0), (0, 1), (1, 1)], twoTips: twoTips)),
        isEmpty,
      );
    }
  });
}
