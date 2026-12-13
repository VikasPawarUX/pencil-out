import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:pencilout/src/level.dart';
import 'package:pencilout/src/puzzle.dart';
import 'package:pencilout/src/level_validation.dart';
import '../tool/campaign/relevance.dart';

typedef Json = Map<String, dynamic>;
Json cell(int x, int y) => {'x': x, 'y': y};
Json pen(
  int id,
  int x,
  int y, {
  bool doubleTip = false,
  int? tape,
  int? owner,
  int? mark,
  int dir = 1,
}) => {
  'id': id,
  'dir': dir,
  'color': 1,
  'cells': [
    for (var i = 0; i < (doubleTip ? 3 : 2); i++)
      cell(x + i * Direction.values[dir].dx, y + i * Direction.values[dir].dy),
  ],
  if (doubleTip) 'double': true,
  'tape': ?tape,
  'ghostFrom': ?owner,
  'ghostMark': ?mark,
};
Json portal(int x, int y, int u, int v) => {
  'entrance': cell(x, y),
  'exit': cell(u, v),
};
Json block(int id, int x, int y) => {...cell(x, y), 'id': id, 'w': 1, 'h': 1};
Json rubber(int id, int x, int y) => {
  ...cell(x, y),
  'id': id,
  'orientation': '/',
};
Move head(int id) => (id: id, tip: Tip.head);
Move tail(int id) => (id: id, tip: Tip.tail);

List<String> verify(
  List<Json> arrows,
  List<Move> moves, {
  List<Json> wood = const [],
  List<Json> holes = const [],
  List<Json> turns = const [],
}) {
  final board = {
    'level': 1,
    'width': 9,
    'height': 9,
    'arrows': arrows,
    'woodBlocks': wood,
    'holes': holes,
    'bounces': turns,
  };
  final original = jsonEncode(board);
  expect(levelErrors(Level.fromJson(board)), isEmpty);
  final result = relevanceErrors(board, moves);
  expect(jsonEncode(board), original);
  return result;
}

void main() {
  test(
    'wood must independently open an escape and doubles must face a choice',
    () {
      final a = pen(0, 2, 1, doubleTip: true);
      expect(verify([a], [tail(0)], wood: [block(1000, 6, 1)]), isEmpty);
      final errors = verify(
        [a, pen(1, 2, 3, doubleTip: true)],
        [tail(0), head(1)],
        wood: [block(1000, 6, 1), block(1001, 2, 4)],
      );
      expect(
        errors.map((e) => e.split(' has').first),
        unorderedEquals(['Wood 1001', 'Double 1']),
      );
      expect(
        verify([a], [tail(0)], wood: [block(1000, 6, 1), block(1001, 7, 1)]),
        hasLength(2),
      );
    },
  );
  test(
    'both mouths and every turn need a route-changing successful escape',
    () {
      final arrows = [pen(0, 0, 4), pen(1, 3, 4, dir: 0)];
      final plan = [head(1), head(0)];
      final used = portal(4, 4, 3, 7);
      final turn = rubber(1000, 6, 7);
      expect(verify(arrows, plan, holes: [used], turns: [turn]), isEmpty);
      final errors = verify(
        arrows,
        plan,
        holes: [used, portal(0, 8, 7, 8)],
        turns: [turn, rubber(1001, 1, 1)],
      );
      expect(
        errors.map((e) => e.split(' has').first),
        unorderedEquals(['Portal 2', 'Rubber 1001']),
      );
      expect(
        verify(arrows, plan, holes: [portal(4, 4, 5, 4)]).single,
        startsWith('Portal'),
      );
      expect(
        verify(
          [pen(0, 0, 0), pen(1, 3, 0, dir: 2)],
          plan,
          turns: [rubber(1000, 8, 0)],
        ).single,
        startsWith('Rubber'),
      );
    },
  );
  test(
    'a physically obstructed ghost cannot claim a redundant activation lock',
    () {
      final errors = verify(
        [
          pen(0, 0, 0, mark: 1),
          pen(1, 0, 1, mark: 1, owner: 0),
          pen(2, 5, 2, mark: 2),
          pen(3, 0, 2, mark: 2, owner: 2),
        ],
        [head(0), head(1), head(2), head(3)],
      );
      expect(errors.single, startsWith('Ghost 3'));
    },
  );
  test('only the taped pair that waits for the other lane qualifies', () {
    final errors = verify(
      [
        pen(0, 0, 0, tape: 1),
        pen(1, 0, 1, tape: 0),
        pen(2, 4, 1, dir: 2),
        pen(3, 0, 4, tape: 4),
        pen(4, 0, 5, tape: 3),
      ],
      [head(2), head(0), head(3)],
    );
    expect(errors.single, startsWith('Tape 3+4'));
  });
  test('check dependencies after a one-use portal is spent', () {
    final errors = verify(
      [pen(0, 3, 0, dir: 2), pen(1, 0, 4, doubleTip: true)],
      [head(0), tail(1)],
      holes: [portal(3, 2, 3, 4)],
      wood: [block(1000, 5, 4)],
    );
    expect(errors, isEmpty);
  });
  test('reject a partial replay and unrelated free pieces', () {
    final arrows = [pen(0, 0, 1), pen(1, 4, 1, dir: 2), pen(2, 0, 6)];
    expect(verify(arrows, [head(1)]), contains('Incomplete solution'));
    expect(
      verify(arrows, [head(1), head(0), head(2)]).single,
      startsWith('Pencil 2'),
    );
  });
}
