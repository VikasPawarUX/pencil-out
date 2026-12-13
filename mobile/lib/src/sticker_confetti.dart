import 'dart:math' as math;

import 'package:flutter/scheduler.dart';
import 'package:flutter/widgets.dart';

/// The web result screen's sticker burst followed by its lighter drizzle.
class StickerConfetti extends StatefulWidget {
  const StickerConfetti({
    super.key,
    required this.stars,
    required this.closing,
  });
  final int stars;
  final bool closing;

  @override
  State<StickerConfetti> createState() => _StickerConfettiState();
}

class _StickerConfettiState extends State<StickerConfetti>
    with SingleTickerProviderStateMixin {
  final _field = _StickerField();
  late final Ticker _ticker = createTicker(_tick);
  Duration _previous = Duration.zero;
  Size _size = Size.zero;
  bool _drizzle = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _size = MediaQuery.sizeOf(context);
    _drizzle = !MediaQuery.disableAnimationsOf(context);
    if (!_ticker.isActive && !_field.started && !_size.isEmpty) {
      _field.burst(_size, widget.stars / 3, drizzle: _drizzle);
      _ticker.start();
    }
  }

  @override
  void didUpdateWidget(StickerConfetti oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.closing && !oldWidget.closing) _field.stopDrizzle();
  }

  void _tick(Duration elapsed) {
    final dt = math.min(.05, (elapsed - _previous).inMicroseconds / 1e6);
    _previous = elapsed;
    final active = _field.advance(dt, _size, _drizzle && !widget.closing);
    if (!active) _ticker.stop();
  }

  @override
  void dispose() {
    _ticker.dispose();
    _field.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => IgnorePointer(
    child: RepaintBoundary(
      child: CustomPaint(painter: _StickerPainter(_field)),
    ),
  );
}

enum _Shape { heart, star, dot, square, squiggle, triangle }

const _shapes = [..._Shape.values, _Shape.heart, _Shape.star];
const _colors = [
  Color(0xff3a8ff2),
  Color(0xfffbc935),
  Color(0xfff68bab),
  Color(0xff7fd24b),
  Color(0xff9a5fe0),
  Color(0xfff5923c),
  Color(0xff47d3ef),
  Color(0xffee4a4c),
  Color(0xffffffff),
];

class _Piece {
  _Piece(
    this.shape,
    this.color,
    this.x,
    this.y,
    this.vx,
    this.vy,
    this.delay,
    math.Random random,
  ) : rotation = (random.nextDouble() - .5) * 1.2,
      rotationSpeed = (random.nextDouble() - .5) * .6,
      flip = random.nextDouble() * math.pi * 2,
      flipSpeed = 1.4 + random.nextDouble() * 2.2,
      sway = random.nextDouble() * math.pi * 2,
      size = .9 + random.nextDouble() * .6,
      swayAmplitude = 25 + random.nextDouble() * 45,
      swayFrequency = 1.3 + random.nextDouble() * 1.1;

  final _Shape shape;
  final Color color;
  final double rotationSpeed, flipSpeed, swayAmplitude, swayFrequency;
  double x, y, vx, vy, delay, rotation, flip, sway, size;
  double fall = 110;
  double age = 0;
  double life = 2.5;
  bool drizzle = false;

  bool advance(double dt, Size viewport) {
    if (delay > 0) {
      delay -= dt;
      return true;
    }
    age += dt;
    if (age >= life) return false;
    vy += (fall - vy) * math.min(1, dt * 1.5);
    vx *= math.exp(-dt * 1.2);
    sway += dt * swayFrequency;
    final swing = math.cos(sway);
    x += (vx + swing * swayAmplitude * swayFrequency) * dt;
    y += vy * (.65 + .6 * swing.abs()) * dt;
    rotation += rotationSpeed * dt;
    flip += flipSpeed * dt;
    return y <= viewport.height + 50 && x >= -80 && x <= viewport.width + 80;
  }
}

class _StickerField extends ChangeNotifier {
  static const _drizzlePer1000Pixels = 1.75;
  final _random = math.Random();
  final pieces = <_Piece>[];
  bool started = false;
  double _drizzleIn = .25;

  _Piece _piece(double x, double y, double vx, double vy, double delay) =>
      _Piece(
        _shapes[_random.nextInt(_shapes.length)],
        _colors[_random.nextInt(_colors.length)],
        x,
        y,
        vx,
        vy,
        delay,
        _random,
      );

  void burst(Size size, double intensity, {required bool drizzle}) {
    started = true;
    final area = (size.width * size.height / (900 * 700)).clamp(.6, 1.25);
    final count = ((18 + 12 * intensity) * area).round();
    for (var i = 0; i < count; i++) {
      pieces.add(
        _piece(
            size.width * (.03 + .94 * (i + _random.nextDouble()) / count),
            size.height * (.03 + .67 * _random.nextDouble()),
            (_random.nextDouble() - .5) * 30,
            15 + _random.nextDouble() * 30,
            _random.nextDouble() * .75,
          )
          ..fall =
              (55 + _random.nextDouble() * 55) * math.max(.8, size.height / 800)
          ..life = 4.2 + _random.nextDouble() * .9,
      );
    }
    pieces.shuffle(_random);
    if (drizzle) {
      // Let a few stickers already in the air bridge the opening burst
      // and the time the top stream takes to reach the middle.
      for (var i = 0; i < 4; i++) {
        _addDrizzle(
          size,
          y: size.height * (.18 + i * .12),
          delay: 1.05 + i * .22,
        );
      }
    }
  }

  void _addDrizzle(Size size, {double y = -24, double delay = 0}) {
    pieces.add(
      _piece(
          size.width * (.02 + .96 * _random.nextDouble()),
          y,
          (_random.nextDouble() - .5) * 20,
          30,
          delay,
        )
        ..fall =
            (45 + _random.nextDouble() * 40) * math.max(.8, size.height / 800)
        ..size = .8 + _random.nextDouble() * .45
        ..life = 60
        ..drizzle = true,
    );
  }

  bool advance(double dt, Size size, bool drizzle) {
    if (drizzle) {
      _drizzleIn -= dt;
      while (_drizzleIn <= 0) {
        _addDrizzle(size);
        _drizzleIn +=
            (.5 + _random.nextDouble()) *
            (1000 / math.max(320, size.width)) /
            _drizzlePer1000Pixels;
      }
    }
    pieces.removeWhere((piece) => !piece.advance(dt, size));
    notifyListeners();
    return pieces.isNotEmpty || drizzle;
  }

  void stopDrizzle() {
    pieces.removeWhere((piece) => piece.drizzle && piece.delay > 0);
    for (final piece in pieces.where((piece) => piece.drizzle)) {
      piece.life = math.min(piece.life, piece.age + .35);
    }
  }
}

class _StickerPainter extends CustomPainter {
  _StickerPainter(this.field) : super(repaint: field);
  final _StickerField field;
  static final _paths = {
    for (final shape in _Shape.values) shape: _outline(shape),
  };

  static Path _outline(_Shape shape) {
    final path = Path();
    switch (shape) {
      case _Shape.heart:
        path.moveTo(0, 9);
        path.cubicTo(-13, 1, -11, -11, 0, -5);
        path.cubicTo(11, -11, 13, 1, 0, 9);
      case _Shape.star:
        for (var i = 0; i < 10; i++) {
          final angle = i / 10 * math.pi * 2 - math.pi / 2;
          final radius = i.isOdd ? 5 : 11;
          final x = math.cos(angle) * radius;
          final y = math.sin(angle) * radius;
          if (i == 0) {
            path.moveTo(x, y);
          } else {
            path.lineTo(x, y);
          }
        }
        path.close();
      case _Shape.dot:
        path.addOval(Rect.fromCircle(center: Offset.zero, radius: 8));
      case _Shape.square:
        path.addRRect(
          RRect.fromRectAndRadius(
            const Rect.fromLTWH(-8, -8, 16, 16),
            const Radius.circular(4),
          ),
        );
      case _Shape.squiggle:
        path.moveTo(-12, 2);
        path.cubicTo(-8, -8, -2, -8, 0, 0);
        path.cubicTo(2, 8, 8, 8, 12, -2);
      case _Shape.triangle:
        path.moveTo(0, -10);
        path.lineTo(10, 8);
        path.lineTo(-10, 8);
        path.close();
    }
    return path;
  }

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;
    for (final piece in field.pieces) {
      if (piece.age <= 0) continue;
      final alpha = math.min(
        1.0,
        math.min(
          piece.age / .22,
          (piece.life - piece.age) / (piece.drizzle ? .35 : .5),
        ),
      );
      final scale = piece.size * (.6 + .4 * math.min(1, piece.age / .25));
      canvas.save();
      canvas.translate(piece.x, piece.y);
      canvas.rotate(piece.rotation + math.sin(piece.sway) * .55);
      canvas.scale(scale * (math.cos(piece.flip).abs() * .85 + .15), scale);
      final path = _paths[piece.shape]!;
      final squiggle = piece.shape == _Shape.squiggle;
      canvas.saveLayer(
        const Rect.fromLTWH(-22, -22, 44, 44),
        Paint()..color = Color.from(alpha: alpha, red: 1, green: 1, blue: 1),
      );
      canvas.drawPath(
        path,
        paint
          ..style = PaintingStyle.stroke
          ..strokeWidth = squiggle ? 13 : 8
          ..color = const Color(0xffffffff),
      );
      canvas.drawPath(
        path,
        paint
          ..strokeWidth = squiggle ? 9 : 3.4
          ..color = const Color(0xff6b4239),
      );
      canvas.drawPath(
        path,
        paint
          ..style = squiggle ? PaintingStyle.stroke : PaintingStyle.fill
          ..strokeWidth = 5
          ..color = piece.color,
      );
      if (!squiggle) {
        canvas.save();
        canvas.translate(-3, -4);
        canvas.rotate(-.6);
        canvas.drawOval(
          const Rect.fromLTWH(-3, -1.8, 6, 3.6),
          paint..color = const Color(0x73ffffff),
        );
        canvas.restore();
      }
      canvas.restore();
      canvas.restore();
    }
  }

  @override
  bool shouldRepaint(_StickerPainter oldDelegate) => field != oldDelegate.field;
}
