import 'dart:math' as math;

import 'package:flutter_test/flutter_test.dart';
import 'package:pencilout/src/level.dart';
import 'package:pencilout/src/pencil_fx.dart';

void main() {
  test('the jelly wobble squashes, overshoots and settles', () {
    final fx = PencilFx()..jiggle(.07);
    var peak = 0.0, low = 0.0;
    for (var i = 0; i < 120; i++) {
      fx.step(1 / 60);
      if (fx.jelly > peak) peak = fx.jelly;
      if (fx.jelly < low) low = fx.jelly;
    }
    expect(peak, closeTo(.035, .005));
    expect(low, lessThan(0));
    expect(fx.active, isFalse);
  });

  test('a hit blocker frowns for 0.7 s and dents for 0.18 s', () {
    final fx = PencilFx()..hit(1, 1, Direction.right);
    var deepest = 0.0;
    for (var i = 0; i < 11; i++) {
      fx.step(.018);
      if (fx.depth > deepest) deepest = fx.depth;
    }
    expect(deepest, closeTo(.105, .01));
    expect(fx.contact, isNull);
    expect(fx.angry, isTrue);
    for (var i = 0; i < 30; i++) {
      fx.step(.018);
    }
    expect(fx.angry, isFalse);
    expect(fx.active, isFalse);
  });

  test('a wooden block knocks along the hit without squashing', () {
    final fx = WoodBlockFx()..bump(1, 0);
    var pushed = 0.0;
    for (var i = 0; i < 6; i++) {
      fx.step(.02);
      final shape = fx.shape;
      expect(shape.sx, 1);
      expect(shape.sy, 1);
      expect(shape.ny, 0);
      pushed = math.max(pushed, shape.nx);
    }
    expect(pushed, greaterThan(0));
    expect(pushed, lessThan(.05));
    final tap = WoodBlockFx()..bump(0, 0, soft: true);
    tap.step(.17);
    expect(tap.shape.sx, lessThan(1));
    expect(tap.shape.sx, greaterThan(.97));
    fx.step(.3);
    expect(fx.active, isFalse);
  });

  test('the original rubber still squishes and obstacles pop in', () {
    final fx = RubberFx()..bump(1, 0);
    fx.step(.1);
    final shape = fx.shape;
    expect(shape.sx, lessThan(1));
    expect(shape.sy, greaterThan(1));
    expect(shape.nx, greaterThan(0));
    fx.step(.3);
    expect(fx.active, isFalse);
    expect(obstaclePopIn(.05, .08), 0);
    expect(obstaclePopIn(.08 + .45 * .35, .08), greaterThan(1));
    expect(obstaclePopIn(1, .08), 1);
  });
}
