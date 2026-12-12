import 'package:flutter/widgets.dart';

class ButtonDotPhase extends InheritedWidget {
  const ButtonDotPhase({super.key, required this.phase, required super.child});

  final Animation<double> phase;

  static Animation<double> of(BuildContext context) {
    if (MediaQuery.disableAnimationsOf(context)) {
      return const AlwaysStoppedAnimation(0);
    }
    return context
            .dependOnInheritedWidgetOfExactType<ButtonDotPhase>()
            ?.phase ??
        const AlwaysStoppedAnimation(0);
  }

  @override
  bool updateShouldNotify(ButtonDotPhase oldWidget) => oldWidget.phase != phase;
}

final _dot = RadialGradient(
  colors: const [Color(0x52ffffff), Color(0x52ffffff), Color(0x00ffffff)],
  stops: const [0, 1.3 / 1.7, 1],
).createShader(const Rect.fromLTWH(-1.7, -1.7, 3.4, 3.4));

/// CSS tile: 9 px grid, translating (+9, -9) px every 1.6 s.
void paintButtonDots(
  Canvas canvas,
  Offset center,
  double radius,
  double phase,
) {
  canvas.save();
  canvas.translate(center.dx, center.dy);
  canvas.clipPath(
    Path()..addOval(Rect.fromCircle(center: Offset.zero, radius: radius)),
  );
  final shift = phase * 9;
  final brush = Paint()..shader = _dot;
  for (var x = -radius - 13.5; x < radius + 9; x += 9) {
    for (var y = -radius - 4.5; y < radius + 18; y += 9) {
      canvas.save();
      canvas.translate(x + shift, y - shift);
      canvas.drawCircle(Offset.zero, 1.7, brush);
      canvas.restore();
    }
  }
  canvas.restore();
}
