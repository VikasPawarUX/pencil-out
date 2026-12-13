import 'dart:async';
import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/widgets.dart';

const _ink = Color(0xff6b4239);
const _white = Color(0xffffffff);
const _paper = Color(0xfffbf2e6);

/// Evaluates CSS keyframes whose segments share one timing function.
double keyframes(List<(double, double)> frames, double t, Curve curve) {
  if (t <= frames.first.$1) return frames.first.$2;
  for (var i = 1; i < frames.length; i++) {
    final (end, to) = frames[i];
    if (t <= end) {
      final (start, from) = frames[i - 1];
      final u = end == start
          ? 1.0
          : curve.transform((t - start) / (end - start));
      return from + (to - from) * u;
    }
  }
  return frames.last.$2;
}

/// `ctaNudge`: tip a few degrees one way and the other while growing a
/// touch, then rest. Returns (degrees, scale) for a phase in 0..1.
(double, double) ctaNudge(double t) {
  const ease = Curves.easeInOut;
  return (
    keyframes(const [(0, 0), (.1, -7), (.22, 5), (.34, -2), (.46, 0)], t, ease),
    keyframes(
      const [(0, 1), (.1, 1.08), (.22, 1.08), (.34, 1.03), (.46, 1)],
      t,
      ease,
    ),
  );
}

/// `hudPop`: grow from nothing, overshoot to 1.12, settle (0.38 s, ease-out).
/// `time` is seconds since the intro started. Returns (scale, opacity).
(double, double) hudPop(double time, double delay) {
  final t = ((time - delay) / .38).clamp(0.0, 1.0);
  const ease = Curves.easeOut;
  return (
    keyframes(const [(0, 0), (.6, 1.12), (1, 1)], t, ease),
    keyframes(const [(0, 0), (.6, 1), (1, 1)], t, ease),
  );
}

/// `heartLose` (0.55 s ease-out): returns (degrees, scale).
(double, double) heartLose(double t) {
  const ease = Curves.easeOut;
  return (
    keyframes(const [(0, 0), (.2, -14), (.4, 12), (.6, -6), (1, 0)], t, ease),
    keyframes(const [(0, 1), (.2, 1.4), (.4, .8), (.6, 1.05), (1, 1)], t, ease),
  );
}

/// `badgePop` (0.7 s): the hint count bounces in after a refill.
/// Returns (degrees, scale); the badge's resting tilt is 10°.
(double, double) badgePop(double t) {
  const curve = Cubic(.3, 1.8, .5, 1);
  return (
    keyframes(const [(0, -20), (.55, 8), (1, 10)], t, curve),
    keyframes(const [(0, .4), (.55, 1.35), (1, 1)], t, curve),
  );
}

/// The tutorial tip's info icon: a jiggle every 2.2 s, after 0.5 s.
class InfoIcon extends StatefulWidget {
  const InfoIcon({super.key, required this.size});
  final double size;

  @override
  State<InfoIcon> createState() => _InfoIconState();
}

class _InfoIconState extends State<InfoIcon>
    with SingleTickerProviderStateMixin {
  late final _jiggle = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 2200),
  );
  Timer? _delay;

  @override
  void initState() {
    super.initState();
    _delay = Timer(const Duration(milliseconds: 500), () {
      if (mounted) _jiggle.repeat();
    });
  }

  @override
  void dispose() {
    _delay?.cancel();
    _jiggle.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final icon = CustomPaint(
      size: Size.square(widget.size),
      painter: const _InfoPainter(),
    );
    if (MediaQuery.disableAnimationsOf(context)) return icon;
    return AnimatedBuilder(
      animation: _jiggle,
      child: icon,
      builder: (context, child) {
        const ease = Curves.easeInOut;
        final t = _jiggle.value;
        final angle = keyframes(
          const [(0, 0), (.08, -14), (.18, 11), (.28, -5), (.4, 0)],
          t,
          ease,
        );
        final scale = keyframes(
          const [(0, 1), (.08, 1.15), (.18, 1.15), (.28, 1.05), (.4, 1)],
          t,
          ease,
        );
        return Transform.rotate(
          angle: angle * math.pi / 180,
          child: Transform.scale(scale: scale, child: child),
        );
      },
    );
  }
}

class _InfoPainter extends CustomPainter {
  const _InfoPainter();

  @override
  void paint(Canvas canvas, Size size) {
    canvas.scale(size.width / 24);
    final paper = Paint()..color = const Color(0xfffffdf7);
    canvas.drawCircle(const Offset(12, 12), 11, Paint()..color = _ink);
    canvas.drawCircle(const Offset(12, 7.2), 1.9, paper);
    canvas.drawRRect(
      RRect.fromRectAndRadius(
        const Rect.fromLTWH(10.3, 10.4, 3.4, 8.4),
        const Radius.circular(1.7),
      ),
      paper,
    );
  }

  @override
  bool shouldRepaint(_InfoPainter oldDelegate) => false;
}

/// The sticker bubble both tip styles share (`#toast.anchored`).
class TipSticker extends StatelessWidget {
  const TipSticker({
    super.key,
    required this.label,
    required this.maxWidth,
    this.hasPointer = false,
  });
  final bool hasPointer;
  final String label;
  final double maxWidth;

  @override
  Widget build(BuildContext context) {
    final mobile = MediaQuery.sizeOf(context).width <= 600;
    return ConstrainedBox(
      constraints: BoxConstraints(maxWidth: maxWidth),
      child: DecoratedBox(
        // Pointed stickers paint the bubble and arrow as one outline.
        decoration: hasPointer
            ? const BoxDecoration()
            : BoxDecoration(
                color: _paper,
                border: Border.all(color: _ink, width: 3.5),
                borderRadius: BorderRadius.circular(20),
                boxShadow: const [
                  BoxShadow(
                    color: Color(0x476b4239),
                    spreadRadius: 4,
                    offset: Offset(0, 7),
                  ),
                  BoxShadow(color: _white, spreadRadius: 4),
                ],
              ),
        child: Padding(
          padding: mobile
              ? const EdgeInsets.symmetric(horizontal: 12, vertical: 8)
              : const EdgeInsets.fromLTRB(12, 9, 18, 10),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              InfoIcon(size: mobile ? 18 : 22),
              const SizedBox(width: 8),
              Flexible(
                child: Text(
                  label,
                  style: const TextStyle(
                    color: _ink,
                    fontFamily: 'Pally',
                    fontSize: 16,
                    fontWeight: FontWeight.w700,
                    height: 1.2,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// `max-width: min(Nch, 100vw - 32px)` for Pally at 16 px.
double tipWidth(BuildContext context, double characters) {
  final width = MediaQuery.sizeOf(context).width;
  if (width > 600) return math.min(width - 24, 520);
  return math.min(characters * 9.6, width - 32);
}

/// A short-lived speech bubble whose bottom centre sits at [anchor]
/// (`showTipAt`), clamped 12 px inside the screen, entering with `tipIn`.
class AnchoredTip extends StatelessWidget {
  const AnchoredTip({super.key, required this.label, required this.anchor});
  final String label;
  final Offset anchor;

  @override
  Widget build(BuildContext context) => CustomSingleChildLayout(
    delegate: _TipLayout(anchor),
    child: TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: 1),
      duration: MediaQuery.disableAnimationsOf(context)
          ? Duration.zero
          : const Duration(milliseconds: 400),
      curve: const Cubic(.3, 1.7, .5, 1),
      builder: (context, t, child) => Opacity(
        opacity: t.clamp(0.0, 1.0),
        child: Transform.translate(
          offset: Offset(0, 12 * (1 - t)),
          child: Transform.rotate(
            angle: (3 - 4.5 * t) * math.pi / 180,
            child: Transform.scale(scale: .8 + .2 * t, child: child),
          ),
        ),
      ),
      child: TipSticker(label: label, maxWidth: tipWidth(context, 23)),
    ),
  );
}

class _TipLayout extends SingleChildLayoutDelegate {
  const _TipLayout(this.anchor);
  final Offset anchor;

  @override
  BoxConstraints getConstraintsForChild(BoxConstraints constraints) =>
      constraints.loosen();

  @override
  Offset getPositionForChild(Size size, Size childSize) {
    const margin = 12.0;
    final x = anchor.dx.clamp(
      margin + childSize.width / 2,
      math.max(
        margin + childSize.width / 2,
        size.width - margin - childSize.width / 2,
      ),
    );
    final bottom = math.max(margin + childSize.height, anchor.dy);
    return Offset(x - childSize.width / 2, bottom - childSize.height);
  }

  @override
  bool shouldRelayout(_TipLayout oldDelegate) => anchor != oldDelegate.anchor;
}

/// The four points a teaching tip can point at: the middle of each side of
/// the pencil it is about (screen coordinates).
typedef TipAnchor = ({Offset top, Offset bottom, Offset left, Offset right});

/// The teaching tip, pinned to the pencil it is about: the tip sticker with
/// the source toast's pointer (`#toast::after`) aimed at the pencil. It goes
/// on whichever side of the pencil (above first, then below, right, left)
/// covers the least of the board's other pieces, pops in with `tipIn` and
/// pops back out the same way when [anchor] goes away.
class TeachingTip extends StatefulWidget {
  const TeachingTip({
    super.key,
    required this.label,
    required this.anchor,
    required this.obstacles,
    required this.minTop,
    required this.maxBottom,
    this.hand = false,
    this.belowFirst = false,
  });

  final String? label;

  /// Try the bubble under the target first, pointing up, so it leaves the
  /// pieces above the target in view.
  final bool belowFirst;

  /// Whether the last obstacle is the guide hand.
  final bool hand;

  /// The target's sides, or null to hide.
  final TipAnchor? anchor;

  /// What the bubble should rather not cover: the other pieces, the hand.
  final List<Rect> obstacles;

  /// The free band between the HUDs the bubble must stay inside.
  final double minTop;
  final double maxBottom;

  @override
  State<TeachingTip> createState() => _TeachingTipState();
}

class _TeachingTipState extends State<TeachingTip>
    with SingleTickerProviderStateMixin {
  late final AnimationController _pop;
  String? _label;
  TipAnchor? _anchor;
  List<Rect> _obstacles = const [];
  bool _leaving = false;

  static const _popCurve = Cubic(.3, 1.7, .5, 1);

  @override
  void initState() {
    super.initState();
    _pop = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 400),
    );
    if (widget.anchor != null && widget.label != null) _enter();
  }

  void _enter() {
    _label = widget.label;
    _anchor = widget.anchor;
    _obstacles = widget.obstacles;
    _leaving = false;
    _pop.duration = const Duration(milliseconds: 400);
    _pop.forward(from: 0);
  }

  @override
  void didUpdateWidget(TeachingTip oldWidget) {
    super.didUpdateWidget(oldWidget);
    final showing = widget.anchor != null && widget.label != null;
    if (showing) {
      if (_label == null || _leaving || widget.label != _label) {
        _enter();
      } else {
        _anchor = widget.anchor;
        _obstacles = widget.obstacles;
      }
    } else if (_label != null && !_leaving) {
      // The reverse pop: the same overshoot played backwards, a touch quicker.
      _leaving = true;
      _pop.duration = const Duration(milliseconds: 300);
      _pop.reverse(from: 1).whenComplete(() {
        if (mounted && _leaving) setState(() => _label = null);
      });
    }
  }

  @override
  void dispose() {
    _pop.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final label = _label;
    final anchor = _anchor;
    if (label == null || anchor == null) return const SizedBox.shrink();
    final reduced = MediaQuery.disableAnimationsOf(context);
    final layout = _PointerLayout(
      anchor,
      _obstacles,
      widget.minTop,
      widget.maxBottom,
      hand: widget.hand,
      belowFirst: widget.belowFirst,
    );
    return AnimatedBuilder(
      animation: _pop,
      builder: (context, child) {
        // Forwards: `tipIn`. Backwards: the curve mirrored, so it plays the
        // pop in reverse (a small swell, then shrinking away).
        final t = reduced
            ? (_leaving ? 0.0 : 1.0)
            : _leaving
            ? 1 - _popCurve.transform(1 - _pop.value)
            : _popCurve.transform(_pop.value);
        // Pop out from the pointer's tip.
        final origin = layout.lastTip ?? anchor.top;
        return Opacity(
          opacity: t.clamp(0.0, 1.0),
          child: Transform(
            alignment: Alignment.topLeft,
            transform: Matrix4.identity()
              ..translateByDouble(origin.dx, origin.dy, 0, 1)
              ..rotateZ((3 - 4.5 * t) * math.pi / 180)
              ..scaleByDouble(.8 + .2 * t, .8 + .2 * t, 1, 1)
              ..translateByDouble(-origin.dx, -origin.dy, 0, 1),
            child: child,
          ),
        );
      },
      child: CustomPaint(
        painter: _PointerPainter(layout),
        child: CustomSingleChildLayout(
          delegate: layout,
          child: TipSticker(
            label: label,
            maxWidth: tipWidth(context, 32),
            hasPointer: true,
          ),
        ),
      ),
    );
  }
}

/// Where the bubble sits relative to its target.
enum _TipSide {
  above(0),
  below(math.pi),
  right(math.pi / 2),
  left(-math.pi / 2);

  const _TipSide(this.turn);

  /// How far the downward pointer is turned to point back at the target.
  final double turn;

  static const pointers = [above, below, right, left];
  static const belowFirst = [below, above, right, left];
}

/// Lays the bubble out on each side of the target, keeps the placements that
/// fit (12 px inside the screen, inside the HUD band), and uses the one that
/// covers the least of [obstacles]; the pointer sits at the target.
class _PointerLayout extends SingleChildLayoutDelegate {
  _PointerLayout(
    this.anchor,
    this.obstacles,
    this.minTop,
    this.maxBottom, {
    required this.hand,
    this.belowFirst = false,
  });

  final bool belowFirst;

  final TipAnchor anchor;

  /// The target's footprint first, then the other pieces, then (with
  /// [hand]) the guide hand last.
  final List<Rect> obstacles;
  final bool hand;
  final double minTop;
  final double maxBottom;

  /// Where the pointer's tip ended up in the last layout.
  Offset? lastTip;

  /// Measured sticker geometry shared with the painter.
  late Rect bubbleRect;
  late _TipSide placement;
  static const reach = 13.0;
  static const margin = 12.0;

  @override
  BoxConstraints getConstraintsForChild(BoxConstraints constraints) =>
      BoxConstraints.loose(
        Size(
          math.max(0, constraints.maxWidth - 2 * margin),
          constraints.maxHeight,
        ),
      );

  @override
  Offset getPositionForChild(Size size, Size bubble) {
    double clampX(double x) => x
        .clamp(margin, math.max(margin, size.width - margin - bubble.width))
        .toDouble();
    double clampY(double y) =>
        y.clamp(minTop, math.max(minTop, maxBottom - bubble.height)).toDouble();
    Rect? place(_TipSide side) {
      final Rect rect;
      switch (side) {
        case _TipSide.above:
          final top = anchor.top.dy - reach - bubble.height;
          if (top < minTop) return null;
          rect = Offset(clampX(anchor.top.dx - bubble.width / 2), top) & bubble;
        case _TipSide.below:
          final top = anchor.bottom.dy + reach;
          if (top + bubble.height > maxBottom) return null;
          rect =
              Offset(clampX(anchor.bottom.dx - bubble.width / 2), top) & bubble;
        case _TipSide.right:
          final left = anchor.right.dx + reach;
          if (left + bubble.width > size.width - margin) return null;
          rect =
              Offset(left, clampY(anchor.right.dy - bubble.height / 2)) &
              bubble;
        case _TipSide.left:
          final left = anchor.left.dx - reach - bubble.width;
          if (left < margin) return null;
          rect =
              Offset(left, clampY(anchor.left.dy - bubble.height / 2)) & bubble;
      }
      return rect;
    }

    double covered(Rect rect) {
      var area = 0.0;
      for (final (index, obstacle) in obstacles.indexed) {
        final overlap = rect.intersect(obstacle);
        if (overlap.width > 0 && overlap.height > 0) {
          // The target and the guide hand matter most.
          final weight = index == 0 || index == obstacles.length - 1 && hand
              ? 4
              : 1;
          area += overlap.width * overlap.height * weight;
        }
      }
      return area;
    }

    var side = _TipSide.above;
    Rect? best;
    var least = double.infinity;
    final order = belowFirst ? _TipSide.belowFirst : _TipSide.pointers;
    for (final candidate in order) {
      final rect = place(candidate);
      if (rect == null) continue;
      // A small bias keeps the natural order (above, below, right, left)
      // when the choices cover about as much.
      final cost = covered(rect) + order.indexOf(candidate) * 40;
      if (cost < least) {
        least = cost;
        best = rect;
        side = candidate;
      }
    }
    // Nowhere fits: above, held inside the band.
    best ??=
        Offset(
          clampX(anchor.top.dx - bubble.width / 2),
          clampY(anchor.top.dy - reach - bubble.height),
        ) &
        bubble;
    bubbleRect = best;
    placement = side;
    double alongX(double x) => x.clamp(
      bubbleRect.left + 26,
      math.max(bubbleRect.left + 26, bubbleRect.right - 26),
    );
    double alongY(double y) => y.clamp(
      bubbleRect.top + 18,
      math.max(bubbleRect.top + 18, bubbleRect.bottom - 18),
    );
    lastTip = switch (side) {
      _TipSide.above => Offset(alongX(anchor.top.dx), best.bottom + reach),
      _TipSide.below => Offset(alongX(anchor.bottom.dx), best.top - reach),
      _TipSide.right => Offset(best.left - reach, alongY(anchor.right.dy)),
      _TipSide.left => Offset(best.right + reach, alongY(anchor.left.dy)),
    };
    return best.topLeft;
  }

  // The matching painter reads the measured geometry of this delegate.
  @override
  bool shouldRelayout(_PointerLayout oldDelegate) => true;
}

/// Stroke the combined silhouette once. A separate pointer overlay leaves
/// the rounded end of a single-line sticker visible inside the arrow.
class _PointerPainter extends CustomPainter {
  const _PointerPainter(this.layout);
  final _PointerLayout layout;

  @override
  void paint(Canvas canvas, Size size) {
    final tip = layout.lastTip;
    if (tip == null) return;
    const inkWidth = 3.5;
    final body = Path()
      ..addRRect(
        RRect.fromRectAndRadius(
          layout.bubbleRect,
          const Radius.circular(20),
        ).deflate(inkWidth / 2),
      );
    final arrow = Path()
      ..moveTo(-14, -24)
      ..lineTo(-14, -20)
      ..lineTo(-2.5, -3)
      ..quadraticBezierTo(0, -.5, 2.5, -3)
      ..lineTo(14, -20)
      ..lineTo(14, -24)
      ..close();
    final transform = Matrix4.identity()
      ..translateByDouble(tip.dx, tip.dy, 0, 1)
      ..rotateZ(layout.placement.turn);
    final sticker = Path.combine(
      PathOperation.union,
      body,
      arrow.transform(transform.storage),
    );
    void layer(Color color, double width) {
      canvas.drawPath(sticker, Paint()..color = color);
      canvas.drawPath(
        sticker,
        Paint()
          ..color = color
          ..style = PaintingStyle.stroke
          ..strokeJoin = StrokeJoin.round
          ..strokeWidth = width,
      );
    }

    canvas.save();
    canvas.translate(0, 7);
    // Use a single composited shadow so the stroke and fill never darken
    // one another where they meet.
    canvas.saveLayer(
      layout.bubbleRect.inflate(24),
      Paint()..color = const Color(0x47ffffff),
    );
    layer(_ink, inkWidth + 8);
    canvas.restore();
    canvas.restore();
    layer(_white, inkWidth + 8);
    canvas.drawPath(sticker, Paint()..color = _paper);
    canvas.drawPath(
      sticker,
      Paint()
        ..color = _ink
        ..style = PaintingStyle.stroke
        ..strokeJoin = StrokeJoin.round
        ..strokeWidth = inkWidth,
    );
  }

  @override
  bool shouldRepaint(_PointerPainter oldDelegate) =>
      layout != oldDelegate.layout;
}

/// The start-up splash: the title sticker and a ring of ink dots on the desk
/// tone (`#splash`). [leaving] plays the exit (`spOut`, loader fade).
class Splash extends StatefulWidget {
  const Splash({super.key, required this.leaving});
  final bool leaving;

  /// The dissolve: the loader goes first, then the title softly fades out.
  static const leaveDuration = Duration(milliseconds: 650);

  @override
  State<Splash> createState() => _SplashState();
}

class _SplashState extends State<Splash> with TickerProviderStateMixin {
  late final _enter = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 450),
  )..forward();
  late final _leave = AnimationController(
    vsync: this,
    duration: Splash.leaveDuration,
  );
  late final _sketch = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1800),
  )..repeat();

  @override
  void didUpdateWidget(Splash oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.leaving && !oldWidget.leaving) _leave.forward();
  }

  @override
  void dispose() {
    _enter.dispose();
    _leave.dispose();
    _sketch.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final size = MediaQuery.sizeOf(context);
    final logoWidth = math.min(
      math.min(size.width * .92, math.max(0.0, size.height - 88) * 1.85),
      600.0,
    );
    final reduced = MediaQuery.disableAnimationsOf(context);
    final logo = Image.asset(
      'assets/original/game-title.png',
      width: logoWidth,
      filterQuality: FilterQuality.medium,
    );
    return IgnorePointer(
      child: AnimatedBuilder(
        animation: Listenable.merge([_enter, _leave]),
        builder: (context, _) {
          final enter = reduced
              ? 1.0
              : const Cubic(.3, 1.5, .5, 1).transform(_enter.value);
          // A gentle dissolve: the loader fades over the first 40 %, the
          // title over the whole, settling back a touch as it goes.
          final leave = Curves.easeInOut.transform(_leave.value);
          final loader =
              1 - Curves.easeOut.transform((_leave.value / .4).clamp(0.0, 1.0));
          return Center(
            child: Opacity(
              opacity: (enter.clamp(0.0, 1.0) * (1 - leave)).clamp(0.0, 1.0),
              child: Transform.scale(
                scale: reduced ? 1 : (.92 + .08 * enter) * (1 - .04 * leave),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    // drop-shadow(0 8px 10px rgba(107, 66, 57, .28))
                    Stack(
                      clipBehavior: Clip.none,
                      children: [
                        Transform.translate(
                          offset: const Offset(0, 8),
                          child: ImageFiltered(
                            imageFilter: ui.ImageFilter.blur(
                              sigmaX: 5,
                              sigmaY: 5,
                            ),
                            child: ColorFiltered(
                              colorFilter: const ColorFilter.mode(
                                Color(0x476b4239),
                                BlendMode.srcIn,
                              ),
                              child: logo,
                            ),
                          ),
                        ),
                        logo,
                      ],
                    ),
                    const SizedBox(height: 18),
                    Opacity(
                      opacity: loader,
                      child: Semantics(
                        label: 'Loading',
                        child: RepaintBoundary(
                          child: CustomPaint(
                            size: const Size(184, 64),
                            painter: _SketchLoader(reduced ? null : _sketch),
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          );
        },
      ),
    );
  }
}

/// The point follows the stroke, then lifts back to the starting edge.
class _SketchLoader extends CustomPainter {
  _SketchLoader(this.phase) : super(repaint: phase);
  final Animation<double>? phase;

  static Offset point(double u) =>
      Offset(17 + 116 * u, 51 - 3 * u + 3 * math.sin(u * math.pi * 6));

  @override
  void paint(Canvas canvas, Size size) {
    final t = phase?.value ?? .64;
    final back = Curves.easeInOut.transform(((t - .72) / .28).clamp(0.0, 1.0));
    final u = Curves.easeInOut.transform((t / .72).clamp(0.0, 1.0));
    final lift = math.sin(math.pi * back);
    final tip = point(u - back) - Offset(0, 10 * lift);
    final path = Path()..moveTo(point(0).dx, point(0).dy);
    for (var i = 1; i <= 60; i++) {
      final p = point(u * i / 60);
      path.lineTo(p.dx, p.dy);
    }
    final pen = Paint()..isAntiAlias = true;
    canvas.drawPath(
      path,
      pen
        ..style = PaintingStyle.stroke
        ..strokeCap = StrokeCap.round
        ..strokeWidth = 3
        ..color = _ink.withValues(alpha: .88 * (1 - back)),
    );
    pen.style = PaintingStyle.fill;
    canvas.drawOval(
      Rect.fromCenter(center: Offset(tip.dx + 17, 55), width: 42, height: 5),
      pen
        ..color = _ink.withValues(alpha: .16 - .08 * lift)
        ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 2),
    );
    pen.maskFilter = null;
    canvas.save();
    canvas.translate(tip.dx, tip.dy);
    canvas.rotate(-.92 + .07 * math.sin(6 * math.pi * u) - .2 * lift);
    void band(
      double x,
      double y,
      double w,
      double h,
      double radius,
      Color color,
    ) {
      canvas.drawRRect(
        RRect.fromRectAndRadius(
          Rect.fromLTWH(x, y, w, h),
          Radius.circular(radius),
        ),
        pen..color = color,
      );
    }

    final shape = Path()
      ..moveTo(0, 0)
      ..lineTo(12, -6)
      ..lineTo(52, -6)
      ..quadraticBezierTo(57, -6, 57, -1)
      ..lineTo(57, 1)
      ..quadraticBezierTo(57, 6, 52, 6)
      ..lineTo(12, 6)
      ..close();
    canvas.drawPath(shape, pen..color = const Color(0xffffe0ae));
    band(43, -6, 14, 12, 5, const Color(0xffff8185));
    band(12, -6, 31, 12, 1, const Color(0xffffb32e));
    band(12, -5, 29, 4, 1, const Color(0xffffe374));
    band(12, 3, 29, 3, 1, const Color(0xffef8525));
    band(40, -6, 7, 12, 1, const Color(0xff80c7c5));
    band(41, -4, 5, 2, 1, _paper);
    band(49, -4, 5, 2, 1, const Color(0xffffc2bd));
    canvas.drawPath(
      Path()
        ..moveTo(0, 0)
        ..lineTo(5, -2.5)
        ..lineTo(5, 2.5)
        ..close(),
      pen..color = _ink,
    );
    canvas.drawPath(
      shape,
      pen
        ..style = PaintingStyle.stroke
        ..strokeJoin = StrokeJoin.round
        ..strokeWidth = 1.7,
    );
    canvas.restore();
  }

  @override
  bool shouldRepaint(_SketchLoader oldDelegate) => phase != oldDelegate.phase;
}

class SplashBackdrop extends StatelessWidget {
  const SplashBackdrop({super.key});

  @override
  Widget build(BuildContext context) => const DecoratedBox(
    decoration: BoxDecoration(
      gradient: LinearGradient(
        begin: Alignment.topCenter,
        end: Alignment.bottomCenter,
        colors: [Color(0xffefc79f), Color(0xffe7b88b), Color(0xffdfab7c)],
        stops: [0, .55, 1],
      ),
    ),
    child: DecoratedBox(
      decoration: BoxDecoration(
        gradient: RadialGradient(
          center: Alignment(-.64, -.84),
          radius: .8,
          colors: [Color(0xbfffeed6), Color(0x00ffeed6)],
          stops: [0, .7],
        ),
      ),
    ),
  );
}

/// Stand-in for the rewarded ad service (the source's Poki `rewardedBreak`).
/// Mobile builds have no ad SDK yet: like the source's development fallback,
/// it plays a short "Ad playing…" break and grants the reward.
enum RewardResult { rewarded, declined, unavailable }

class RewardedBreak {
  const RewardedBreak({this.simulate = true});

  /// false: report 'unavailable', as the production web build does without an SDK.
  final bool simulate;

  Future<RewardResult> show({required VoidCallback onStart}) async {
    if (!simulate) return RewardResult.unavailable;
    onStart();
    await Future<void>.delayed(const Duration(milliseconds: 700));
    return RewardResult.rewarded;
  }
}
