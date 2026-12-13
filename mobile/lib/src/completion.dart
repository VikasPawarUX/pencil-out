import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/widgets.dart';

import 'button_dots.dart';
import 'game_sounds.dart';
import 'game_strings.dart';
import 'sticker_confetti.dart';

part 'level_select.dart';

const _ink = Color(0xff6b4239);
const _paper = Color(0xfffffdf7);

class Completion extends StatefulWidget {
  const Completion({
    super.key,
    required this.strings,
    required this.sounds,
    required this.stars,
    required this.level,
    required this.cheer,
    required this.newBest,
    required this.levelCount,
    required this.bestStars,
    required this.unlocked,
    required this.onPlayLevel,
    this.onNext,
    this.finalLevelCount,
    required this.elapsed,
    required this.onReplay,
  });

  final GameStrings strings;
  final GameSounds sounds;
  final int stars, level, cheer;
  final bool newBest;

  /// The level list: how many levels, the best stars per completed level,
  /// and the highest level the player may start.
  final int levelCount, unlocked;
  final Map<int, int> bestStars;
  final ValueChanged<int> onPlayLevel;
  final VoidCallback? onNext;
  final int? finalLevelCount;
  final Duration elapsed;
  final VoidCallback onReplay;

  @override
  State<Completion> createState() => _CompletionState();
}

class _CompletionState extends State<Completion> with TickerProviderStateMixin {
  late final AnimationController _reveal = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1410),
  )..forward();

  late final AnimationController _starIdle = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 3000),
  );
  bool _reduceStarMotion = false;

  void _updateStarIdle() {
    if (_reveal.isCompleted && !_reduceStarMotion && widget.stars > 0) {
      if (!_starIdle.isAnimating) _starIdle.repeat();
    } else {
      _starIdle.reset();
    }
  }

  late final AnimationController _close = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 200),
  );

  bool _levels = false;

  /// A light tick as each earned star presses onto the page.
  late final List<Timer> _starTicks = [
    for (var i = 0; i < widget.stars; i++)
      Timer(Duration(milliseconds: 240 + i * 160), () {
        if (mounted) widget.sounds.feel(Haptic.light);
      }),
  ];

  @override
  void initState() {
    super.initState();
    _starTicks;
    _reveal.addStatusListener((_) => _updateStarIdle());
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _reduceStarMotion = MediaQuery.disableAnimationsOf(context);
    _updateStarIdle();
  }

  Future<void> _leave(VoidCallback action, {bool click = true}) async {
    if (_close.isAnimating) return;
    if (click) widget.sounds.click();
    _starIdle.stop();
    try {
      await _close.forward().orCancel;
      if (mounted) action();
    } on TickerCanceled {
      // The overlay closed before the exit animation could finish.
    }
  }

  @override
  void dispose() {
    for (final tick in _starTicks) {
      tick.cancel();
    }
    _close.dispose();
    _reveal.dispose();
    _starIdle.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final viewport = MediaQuery.sizeOf(context);
    final phone = viewport.width <= 600 && viewport.height >= 560;
    final short = viewport.height <= 460;
    final headingGap = short ? 5.0 : 8.0;
    final text = widget.strings.text;
    final title = widget.finalLevelCount == null
        ? text('cheer${widget.cheer}')
        : text('allLevelsComplete', {'n': widget.finalLevelCount!});
    final minutes = widget.elapsed.inMinutes.toString().padLeft(2, '0');
    final seconds = (widget.elapsed.inSeconds % 60).toString().padLeft(2, '0');
    return AnimatedBuilder(
      animation: Listenable.merge([_reveal, _close]),
      builder: (context, _) {
        final t = _reveal.value * 1.41;
        final fade =
            Curves.easeOut.transform((t / .25).clamp(0, 1)) *
            (1 - Curves.easeIn.transform(_close.value));
        final closing = const Cubic(.5, 0, .75, 0).transform(_close.value);
        final card = const Cubic(
          .25,
          1.6,
          .45,
          1,
        ).transform((t / .34).clamp(0, 1));
        return Stack(
          fit: StackFit.expand,
          children: [
            ModalBarrier(color: _ink.withValues(alpha: .12 * fade)),
            IgnorePointer(
              child: CustomPaint(painter: _PaperPrint(fade, grid: false)),
            ),
            SafeArea(
              child: Center(
                child: Transform.translate(
                  offset: Offset(0, 40 * (1 - card) + 26 * closing),
                  child: Transform.rotate(
                    angle: (8 - 9.5 * card + 3.5 * closing) * math.pi / 180,
                    child: Transform.scale(
                      key: const ValueKey('completion-card-scale'),
                      scale: .9 * (.7 + .3 * card - .14 * closing),
                      child: Opacity(
                        opacity: (card * (1 - closing)).clamp(0, 1),
                        child: _BoundNotebook(
                          child: DecoratedBox(
                            decoration: BoxDecoration(
                              color: _paper,
                              borderRadius: BorderRadius.circular(26),
                              border: Border.all(
                                color: const Color(0xffbba78f),
                                width: 3,
                              ),
                              boxShadow: const [
                                BoxShadow(
                                  color: Color(0x4d6b4239),
                                  offset: Offset(0, 12),
                                  spreadRadius: 5,
                                ),
                                BoxShadow(
                                  color: Color(0xffffffff),
                                  spreadRadius: 5,
                                ),
                              ],
                            ),
                            child: ClipRRect(
                              borderRadius: BorderRadius.circular(23),
                              child: CustomPaint(
                                painter: const _PaperPrint(1, grid: true),
                                child: SizedBox(
                                  width: math.min(
                                    viewport.width * .86,
                                    phone ? 330 : 280,
                                  ),
                                  child: Padding(
                                    padding: EdgeInsets.fromLTRB(
                                      14,
                                      12 + headingGap,
                                      14,
                                      short ? 10 : 18,
                                    ),
                                    child: SingleChildScrollView(
                                      child: _SettingsResize(
                                        open: false,
                                        child: Column(
                                          mainAxisSize: MainAxisSize.min,
                                          children: [
                                            Semantics(
                                              label:
                                                  '$title ${text('levelComplete', {'n': widget.level})}',
                                              excludeSemantics: true,
                                              child: Transform.rotate(
                                                angle: -1.5 * math.pi / 180,
                                                child: Text(
                                                  title,
                                                  textAlign: TextAlign.center,
                                                  style:
                                                      _style(
                                                        short
                                                            ? 22
                                                            : phone
                                                            ? 29
                                                            : 28,
                                                      ).copyWith(
                                                        height: 1,
                                                        leadingDistribution:
                                                            TextLeadingDistribution
                                                                .even,
                                                      ),
                                                ),
                                              ),
                                            ),
                                            SizedBox(
                                              // The center star's outline starts below its paint box.
                                              height:
                                                  headingGap - (short ? 3 : 4),
                                            ),
                                            Semantics(
                                              container: true,
                                              label: text('starsEarned', {
                                                'n': widget.stars,
                                              }),
                                              child: CustomPaint(
                                                foregroundPainter:
                                                    widget.stars == 3
                                                    ? _StarSparkle(t)
                                                    : null,
                                                child: Row(
                                                  mainAxisSize:
                                                      MainAxisSize.min,
                                                  crossAxisAlignment:
                                                      CrossAxisAlignment.end,
                                                  children: [
                                                    for (var i = 0; i < 3; i++)
                                                      _ResultStar(
                                                        index: i,
                                                        elapsed: t,
                                                        idle: _reduceStarMotion
                                                            ? null
                                                            : _starIdle,
                                                        earned:
                                                            i < widget.stars,
                                                        size: short
                                                            ? (i == 1 ? 54 : 44)
                                                            : phone
                                                            ? (i == 1 ? 86 : 70)
                                                            : (i == 1
                                                                  ? 78
                                                                  : 64),
                                                      ),
                                                  ],
                                                ),
                                              ),
                                            ),
                                            SizedBox(height: short ? 4 : 10),
                                            if (widget.newBest)
                                              Padding(
                                                padding: const EdgeInsets.only(
                                                  bottom: 6,
                                                ),
                                                child: Transform.rotate(
                                                  angle: -2 * math.pi / 180,
                                                  child: DecoratedBox(
                                                    decoration: BoxDecoration(
                                                      color: const Color(
                                                        0xffffe9a8,
                                                      ),
                                                      borderRadius:
                                                          BorderRadius.circular(
                                                            6,
                                                          ),
                                                      border: Border.all(
                                                        color: const Color(
                                                          0xffffffff,
                                                        ),
                                                        width: 2,
                                                      ),
                                                    ),
                                                    child: Padding(
                                                      padding:
                                                          const EdgeInsets.symmetric(
                                                            horizontal: 12,
                                                            vertical: 3,
                                                          ),
                                                      child: Text(
                                                        text('newBest'),
                                                        style: _style(14),
                                                      ),
                                                    ),
                                                  ),
                                                ),
                                              ),
                                            Row(
                                              mainAxisAlignment:
                                                  MainAxisAlignment.center,
                                              children: [
                                                _Stat(
                                                  _Glyph.time,
                                                  '$minutes:$seconds',
                                                  text('timeTaken'),
                                                ),
                                                const SizedBox(width: 10),
                                                _Stat(
                                                  _Glyph.heart,
                                                  '${widget.stars}/3',
                                                  text('heartsLeft'),
                                                ),
                                              ],
                                            ),
                                            SizedBox(
                                              height: short
                                                  ? 6
                                                  : phone
                                                  ? 16
                                                  : 12,
                                            ),
                                            FittedBox(
                                              fit: BoxFit.scaleDown,
                                              child: Row(
                                                mainAxisAlignment:
                                                    MainAxisAlignment.center,
                                                children: [
                                                  _ResultButton(
                                                    key: const ValueKey(
                                                      'completion-replay',
                                                    ),
                                                    glyph: _Glyph.replay,
                                                    label: text('replay'),
                                                    size: short
                                                        ? 44
                                                        : phone
                                                        ? 60
                                                        : 54,
                                                    onTap: () =>
                                                        _leave(widget.onReplay),
                                                  ),
                                                  if (widget.onNext !=
                                                      null) ...[
                                                    const SizedBox(width: 18),
                                                    _ResultButton(
                                                      key: const ValueKey(
                                                        'completion-next',
                                                      ),
                                                      glyph: _Glyph.next,
                                                      label: text('next'),
                                                      size: short
                                                          ? 64
                                                          : phone
                                                          ? 96
                                                          : 92,
                                                      onTap: () => _leave(
                                                        widget.onNext!,
                                                      ),
                                                      pulse: true,
                                                    ),
                                                  ],
                                                  const SizedBox(width: 18),
                                                  _ResultButton(
                                                    key: const ValueKey(
                                                      'completion-levels',
                                                    ),
                                                    glyph: _Glyph.levels,
                                                    label: text('levels'),
                                                    size: short
                                                        ? 44
                                                        : phone
                                                        ? 60
                                                        : 54,
                                                    onTap: () {
                                                      if (_levels ||
                                                          _close.isAnimating) {
                                                        return;
                                                      }
                                                      widget.sounds.uiPanel(
                                                        true,
                                                      );
                                                      setState(
                                                        () => _levels = true,
                                                      );
                                                    },
                                                  ),
                                                ],
                                              ),
                                            ),
                                          ],
                                        ),
                                      ),
                                    ),
                                  ),
                                ),
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
            StickerConfetti(stars: widget.stars, closing: _close.isAnimating),
            if (_levels)
              LevelSelect(
                strings: widget.strings,
                sounds: widget.sounds,
                count: widget.levelCount,
                stars: widget.bestStars,
                unlocked: widget.unlocked,
                current: widget.level,
                onClose: () {
                  if (mounted) setState(() => _levels = false);
                },
                onChoose: (number) {
                  setState(() => _levels = false);
                  _leave(() => widget.onPlayLevel(number), click: false);
                },
              ),
          ],
        );
      },
    );
  }
}

TextStyle _style(double size) => TextStyle(
  color: _ink,
  fontFamily: 'Pally',
  fontSize: size,
  fontWeight: FontWeight.w700,
  height: 1.05,
);

class _Stat extends StatelessWidget {
  const _Stat(this.glyph, this.value, this.label);
  final _Glyph glyph;
  final String value;
  final String label;

  @override
  Widget build(BuildContext context) => Semantics(
    label: label,
    child: DecoratedBox(
      decoration: BoxDecoration(
        color: const Color(0xd9ffffff),
        borderRadius: BorderRadius.circular(26),
        border: Border.all(color: const Color(0x8cbba78f), width: 1.5),
      ),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(10, 6, 14, 6),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            CustomPaint(
              size: const Size.square(22),
              painter: _ResultGlyph(glyph),
            ),
            const SizedBox(width: 6),
            Text(value, style: _style(19.5)),
          ],
        ),
      ),
    ),
  );
}

class _ResultStar extends StatelessWidget {
  const _ResultStar({
    required this.index,
    required this.elapsed,
    required this.idle,
    required this.earned,
    required this.size,
  });
  final int index;
  final double elapsed;
  final AnimationController? idle;
  final bool earned;
  final double size;

  @override
  Widget build(BuildContext context) {
    final fraction = ((elapsed - .14 - index * .16) / .42).clamp(0.0, 1.0);
    final place = const Cubic(
      .2,
      1.7,
      .45,
      1,
    ).transform(fraction).clamp(0.0, 1.0);
    final pressing = (place / .55).clamp(0.0, 1.0);
    final settle = ((place - .55) / .45).clamp(0.0, 1.0);
    final scale = earned ? 1.7 - .8 * pressing + .1 * settle : 1.0;
    final angle = earned ? -22 + 26 * pressing - 4 * settle : 0.0;
    final sticker = CustomPaint(
      size: Size.square(size),
      painter: _ResultGlyph(earned ? _Glyph.star : _Glyph.emptyStar),
    );
    final motion = idle;
    final face = earned && motion != null
        ? AnimatedBuilder(
            animation: motion,
            child: sticker,
            builder: (context, child) {
              final elapsed = motion.lastElapsedDuration;
              final seconds = elapsed == null
                  ? (motion.value == 0 ? 0.0 : .6)
                  : elapsed.inMicroseconds / 1e6;
              final ramp = Curves.easeOut.transform(
                (seconds / .6).clamp(0.0, 1.0),
              );
              final phase = 2 * math.pi * motion.value - index * .8;
              return Transform(
                key: ValueKey('result-star-idle-$index'),
                alignment: Alignment.center,
                transform: Matrix4.identity()
                  ..translateByDouble(0, 1.6 * ramp * math.sin(phase), 0, 1)
                  ..rotateZ(.033 * ramp * math.sin(phase + .65)),
                child: child,
              );
            },
          )
        : sticker;
    return Padding(
      padding: EdgeInsets.only(
        bottom: index == 1
            ? (size == 86
                  ? 6
                  : size == 54
                  ? 6
                  : 8)
            : 0,
      ),
      child: Align(
        widthFactor: index == 1 ? 1 : (size - 5) / size,
        child: Opacity(
          opacity: earned ? pressing : 1,
          child: Transform.rotate(
            angle: angle * math.pi / 180,
            child: Transform.scale(scale: scale, child: face),
          ),
        ),
      ),
    );
  }
}

enum _Glyph {
  star,
  emptyStar,
  heart,
  time,
  replay,
  next,
  settings,
  close,
  resume,
  retry,
  confirm,
  sound,
  music,
  levels,
  lock,
  haptics,
}

class _ResultGlyph extends CustomPainter {
  const _ResultGlyph(this.glyph);
  final _Glyph glyph;

  @override
  void paint(Canvas canvas, Size size) {
    canvas.scale(size.width / 24);
    final ink = Paint()
      ..color = _ink
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.6
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;
    switch (glyph) {
      case _Glyph.star:
      case _Glyph.emptyStar:
        final path = Path()
          ..moveTo(12, 2.6)
          ..lineTo(14.9, 8.5)
          ..lineTo(21.4, 9.4)
          ..lineTo(16.7, 14)
          ..lineTo(17.8, 20.5)
          ..lineTo(12, 17.4)
          ..lineTo(6.2, 20.5)
          ..lineTo(7.3, 14)
          ..lineTo(2.6, 9.4)
          ..lineTo(9.1, 8.5)
          ..close();
        if (glyph == _Glyph.emptyStar) {
          canvas.drawPath(path, Paint()..color = const Color(0x24bba78f));
          canvas.drawPath(path, ink..color = const Color(0x7396785f));
        } else {
          canvas.drawPath(
            path.shift(const Offset(0, 1.2)),
            ink
              ..strokeWidth = 4.2
              ..color = const Color(0x386b4239),
          );
          canvas.drawPath(path, ink..color = const Color(0xffffffff));
          canvas.drawPath(path, Paint()..color = const Color(0xffffc93c));
          canvas.drawPath(
            path,
            ink
              ..color = _ink
              ..strokeWidth = 1.6,
          );
          canvas.drawOval(
            const Rect.fromLTWH(8.8, 10.0, 3.4, 2),
            Paint()..color = const Color(0xbfffffff),
          );
        }
      case _Glyph.heart:
        final path = Path()
          ..moveTo(12, 20.4)
          ..cubicTo(9.5, 18.6, 3.8, 14, 3.8, 9.3)
          ..cubicTo(3.8, 4.9, 9.4, 2.8, 12, 6.2)
          ..cubicTo(14.6, 2.8, 20.2, 4.9, 20.2, 9.3)
          ..cubicTo(20.2, 14, 14.5, 18.6, 12, 20.4)
          ..close();
        canvas.drawPath(path, Paint()..color = const Color(0xffff4f6e));
        canvas.drawPath(path, ink);
      case _Glyph.time:
        canvas.drawCircle(const Offset(12, 13.5), 7.6, ink..strokeWidth = 2.2);
        canvas.drawPath(
          Path()
            ..moveTo(12, 13.5)
            ..lineTo(12, 9.6)
            ..moveTo(10, 3.2)
            ..lineTo(14, 3.2)
            ..moveTo(12, 3.2)
            ..lineTo(12, 5.8)
            ..moveTo(18.2, 6.6)
            ..lineTo(19.5, 5.3),
          ink,
        );
      case _Glyph.replay:
      case _Glyph.retry:
        canvas.drawArc(
          const Rect.fromLTWH(4.7, 5.2, 14.8, 14.8),
          .16,
          5.2,
          false,
          ink..strokeWidth = 3.2,
        );
        canvas.drawPath(
          Path()
            ..moveTo(13.1, 7.4)
            ..lineTo(17.7, 7.4)
            ..lineTo(17.7, 2.8),
          ink,
        );
      case _Glyph.resume:
        canvas.drawPath(
          Path()
            ..moveTo(8, 5.2)
            ..lineTo(8, 18.8)
            ..quadraticBezierTo(8, 20, 9.6, 19.7)
            ..lineTo(20, 12.9)
            ..quadraticBezierTo(21.4, 12, 20, 11.2)
            ..lineTo(9.6, 4.3)
            ..quadraticBezierTo(8, 3.8, 8, 5.2)
            ..close(),
          Paint()..color = _ink,
        );
      case _Glyph.confirm:
        canvas.drawPath(
          Path()
            ..moveTo(5, 12.5)
            ..lineTo(9.6, 17.1)
            ..lineTo(19, 7.5),
          ink..strokeWidth = 3.2,
        );
      case _Glyph.next:
        canvas.drawPath(
          Path()
            ..moveTo(4.5, 12)
            ..lineTo(17.5, 12)
            ..moveTo(12.5, 5.5)
            ..lineTo(19, 12)
            ..lineTo(12.5, 18.5),
          ink..strokeWidth = 3.6,
        );
      case _Glyph.settings:
        final gear = Path()..fillType = PathFillType.evenOdd;
        const points = [
          19.57,
          10.12,
          22.31,
          10.62,
          22.31,
          13.38,
          19.57,
          13.88,
          18.68,
          16.02,
          20.27,
          18.31,
          18.31,
          20.27,
          16.02,
          18.68,
          13.88,
          19.57,
          13.38,
          22.31,
          10.62,
          22.31,
          10.12,
          19.57,
          7.98,
          18.68,
          5.69,
          20.27,
          3.73,
          18.31,
          5.32,
          16.02,
          4.43,
          13.88,
          1.69,
          13.38,
          1.69,
          10.62,
          4.43,
          10.12,
          5.32,
          7.98,
          3.73,
          5.69,
          5.69,
          3.73,
          7.98,
          5.32,
          10.12,
          4.43,
          10.62,
          1.69,
          13.38,
          1.69,
          13.88,
          4.43,
          16.02,
          5.32,
          18.31,
          3.73,
          20.27,
          5.69,
          18.68,
          7.98,
        ];
        gear.moveTo(points[0], points[1]);
        for (var i = 2; i < points.length; i += 2) {
          gear.lineTo(points[i], points[i + 1]);
        }
        gear.close();
        gear.addOval(
          Rect.fromCircle(center: const Offset(12, 12), radius: 3.4),
        );
        canvas.drawPath(gear, Paint()..color = _ink);
        canvas.drawPath(gear, ink);
      case _Glyph.close:
        canvas.drawPath(
          Path()
            ..moveTo(6.5, 6.5)
            ..lineTo(17.5, 17.5)
            ..moveTo(17.5, 6.5)
            ..lineTo(6.5, 17.5),
          ink..strokeWidth = 3.6,
        );
      case _Glyph.sound:
        canvas.drawPath(
          Path()
            ..moveTo(4, 9.5)
            ..lineTo(7.5, 9.5)
            ..lineTo(12, 5.5)
            ..lineTo(12, 18.5)
            ..lineTo(7.5, 14.5)
            ..lineTo(4, 14.5)
            ..close(),
          Paint()..color = _ink,
        );
        canvas.drawPath(
          Path()
            ..moveTo(15.5, 9)
            ..quadraticBezierTo(18.1, 12, 15.5, 15)
            ..moveTo(18, 6.5)
            ..quadraticBezierTo(22, 12, 18, 17.5),
          ink..strokeWidth = 2.2,
        );
      case _Glyph.levels:
        // A 3 × 3 sheet of level stickers.
        final fill = Paint()..color = _ink;
        for (var row = 0; row < 3; row++) {
          for (var column = 0; column < 3; column++) {
            canvas.drawRRect(
              RRect.fromRectAndRadius(
                Rect.fromLTWH(3.4 + column * 6.1, 3.4 + row * 6.1, 4.9, 4.9),
                const Radius.circular(1.4),
              ),
              fill,
            );
          }
        }
      case _Glyph.haptics:
        // A phone buzzing.
        canvas.drawRRect(
          RRect.fromRectAndRadius(
            const Rect.fromLTWH(8, 3.5, 8, 17),
            const Radius.circular(2.2),
          ),
          ink..strokeWidth = 2.2,
        );
        canvas.drawLine(
          const Offset(11, 17.2),
          const Offset(13, 17.2),
          ink..strokeWidth = 1.8,
        );
        canvas.drawPath(
          Path()
            ..moveTo(4.6, 8.5)
            ..lineTo(4.6, 15.5)
            ..moveTo(19.4, 8.5)
            ..lineTo(19.4, 15.5)
            ..moveTo(1.8, 10.2)
            ..lineTo(1.8, 13.8)
            ..moveTo(22.2, 10.2)
            ..lineTo(22.2, 13.8),
          ink..strokeWidth = 2,
        );
      case _Glyph.lock:
        canvas.drawPath(
          Path()
            ..moveTo(8, 11)
            ..lineTo(8, 8)
            ..arcToPoint(const Offset(16, 8), radius: const Radius.circular(4))
            ..lineTo(16, 11),
          ink..strokeWidth = 2.6,
        );
        canvas.drawRRect(
          RRect.fromRectAndRadius(
            const Rect.fromLTWH(5, 10.5, 14, 10.5),
            const Radius.circular(2.6),
          ),
          Paint()..color = ink.color,
        );
        canvas.drawCircle(
          const Offset(12, 15.2),
          1.6,
          Paint()..color = const Color(0xffe9dfd2),
        );
      case _Glyph.music:
        canvas.drawPath(
          Path()
            ..moveTo(9, 17.5)
            ..lineTo(9, 6)
            ..lineTo(19, 4)
            ..lineTo(19, 15.5),
          ink..strokeWidth = 2.4,
        );
        final fill = Paint()..color = _ink;
        canvas.drawCircle(const Offset(6.6, 17.6), 2.7, fill);
        canvas.drawCircle(const Offset(16.6, 15.6), 2.7, fill);
    }
  }

  @override
  bool shouldRepaint(_ResultGlyph oldDelegate) => glyph != oldDelegate.glyph;
}

class _PaperPrint extends CustomPainter {
  const _PaperPrint(this.opacity, {required this.grid});
  final double opacity;
  final bool grid;

  @override
  void paint(Canvas canvas, Size size) {
    if (grid) {
      final ink = Paint()
        ..color = const Color(0x385a96d7)
        ..strokeWidth = 1;
      for (var x = 23.5; x < size.width; x += 24) {
        canvas.drawLine(Offset(x, 0), Offset(x, size.height), ink);
      }
      for (var y = 23.5; y < size.height; y += 24) {
        canvas.drawLine(Offset(0, y), Offset(size.width, y), ink);
      }
    } else {
      final ink = Paint()..color = _ink.withValues(alpha: opacity * .10);
      for (var x = 7.0; x < size.width; x += 14) {
        for (var y = 7.0; y < size.height; y += 14) {
          canvas.drawCircle(Offset(x, y), 1.4, ink);
        }
      }
    }
  }

  @override
  bool shouldRepaint(_PaperPrint oldDelegate) =>
      grid != oldDelegate.grid || opacity != oldDelegate.opacity;
}

class _StarSparkle extends CustomPainter {
  const _StarSparkle(this.elapsed);
  final double elapsed;

  @override
  void paint(Canvas canvas, Size size) {
    final t = ((elapsed - .71) / .7).clamp(0.0, 1.0);
    if (t == 0 || t == 1) return;
    final eased = Curves.easeOut.transform(t);
    final alpha = eased < .3 ? eased / .3 : (1 - eased) / .7;
    final scale = .6 + .55 * eased;
    final center = size.center(Offset.zero);
    canvas.save();
    canvas.translate(center.dx, center.dy);
    canvas.scale(scale);
    const spots = [
      (.08, .30, Color(0xffffd84d)),
      (.30, .02, Color(0xffff8fab)),
      (.62, 0.0, Color(0xff5cc8ff)),
      (.94, .24, Color(0xffffd84d)),
      (.02, .80, Color(0xff7fd24b)),
      (.98, .78, Color(0xffff8fab)),
    ];
    for (final (x, y, color) in spots) {
      canvas.drawCircle(
        Offset((x - .5) * size.width * 1.12, (y - .5) * size.height * 1.5),
        3.5,
        Paint()..color = color.withValues(alpha: alpha),
      );
    }
    canvas.restore();
  }

  @override
  bool shouldRepaint(_StarSparkle oldDelegate) =>
      elapsed != oldDelegate.elapsed;
}

enum ModalAction { resume, retry, confirm }

class ModalActionButton extends StatelessWidget {
  const ModalActionButton({
    super.key,
    required this.action,
    required this.label,
    required this.onTap,
  });

  final ModalAction action;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final size = MediaQuery.sizeOf(context);
    final glyph = switch (action) {
      ModalAction.resume => _Glyph.resume,
      ModalAction.retry => _Glyph.retry,
      ModalAction.confirm => _Glyph.confirm,
    };
    return _ResultButton(
      glyph: glyph,
      label: label,
      size: action == ModalAction.confirm
          ? 60
          : size.height <= 460
          ? 64
          : size.width <= 420
          ? 84
          : 92,
      onTap: onTap,
    );
  }
}

class _ResultButton extends StatefulWidget {
  const _ResultButton({
    super.key,
    required this.glyph,
    required this.label,
    required this.size,
    required this.onTap,
    this.enabledPreference,
    this.pulse = false,
  });
  final _Glyph glyph;
  final String label;
  final double size;
  final VoidCallback onTap;
  final bool? enabledPreference;

  /// The source's `nextPulse`: 1 → 1.07 → 1 every 0.85 s, after 0.2 s.
  final bool pulse;

  @override
  State<_ResultButton> createState() => _ResultButtonState();
}

class _ResultButtonState extends State<_ResultButton>
    with SingleTickerProviderStateMixin {
  bool _hover = false;
  bool _pressed = false;
  AnimationController? _pulse;
  Timer? _pulseDelay;
  Timer? _release;

  // A quick tap lands its down and up together: hold the pressed look a
  // moment so every tap visibly pushes the button in.
  void _press(bool down) {
    _release?.cancel();
    if (down) {
      setState(() => _pressed = true);
    } else {
      _release = Timer(const Duration(milliseconds: 110), () {
        if (mounted) setState(() => _pressed = false);
      });
    }
  }

  @override
  void initState() {
    super.initState();
    if (widget.pulse) {
      _pulse = AnimationController(
        vsync: this,
        duration: const Duration(milliseconds: 850),
      );
      _pulseDelay = Timer(const Duration(milliseconds: 200), () {
        if (mounted) _pulse?.repeat();
      });
    }
  }

  @override
  void dispose() {
    _pulseDelay?.cancel();
    _release?.cancel();
    _pulse?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final size = widget.size;
    final glyph = widget.glyph;
    final off = widget.enabledPreference == false;
    final tilt = glyph == _Glyph.replay ? -.087 : .087;
    return Semantics(
      container: true,
      button: true,
      label: widget.label,
      toggled: widget.enabledPreference,
      child: MouseRegion(
        cursor: SystemMouseCursors.click,
        onEnter: (_) => setState(() => _hover = true),
        onExit: (_) => setState(() => _hover = false),
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTapDown: (_) => _press(true),
          onTapUp: (_) => _press(false),
          onTapCancel: () => _press(false),
          onTap: widget.onTap,
          child: TweenAnimationBuilder<double>(
            tween: Tween(
              end: _pressed
                  ? -1
                  : _hover
                  ? 1
                  : 0,
            ),
            duration: const Duration(milliseconds: 150),
            curve: const Cubic(.3, 1.8, .5, 1),
            builder: (context, value, child) {
              final press = math.max(0.0, -value);
              final hover = math.max(0.0, value);
              return Transform.translate(
                offset: Offset(0, 4 * press),
                child: Transform.rotate(
                  angle: tilt * (1 - 2 * hover),
                  child: Transform.scale(
                    scale: 1 + .05 * hover - .04 * press,
                    child: child,
                  ),
                ),
              );
            },
            child: _PulseScale(
              animation: MediaQuery.disableAnimationsOf(context)
                  ? null
                  : _pulse,
              child: CustomPaint(
                size: Size.square(size),
                painter: _ButtonPrint(
                  glyph,
                  _pressed,
                  off,
                  ButtonDotPhase.of(context),
                ),
                child: SizedBox.square(
                  dimension: size,
                  child: Center(
                    child: CustomPaint(
                      size: Size.square(
                        size * (glyph == _Glyph.replay ? .58 : .49),
                      ),
                      painter: _ResultGlyph(glyph),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _PulseScale extends StatelessWidget {
  const _PulseScale({required this.animation, required this.child});
  final Animation<double>? animation;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final pulse = animation;
    if (pulse == null) return child;
    return AnimatedBuilder(
      animation: pulse,
      child: child,
      builder: (context, child) {
        // ease-in-out on each half of the 0% → 50% → 100% keyframes.
        final t = pulse.value;
        final half = Curves.easeInOut.transform(t < .5 ? t * 2 : 2 - t * 2);
        return Transform.scale(scale: 1 + .07 * half, child: child);
      },
    );
  }
}

class _ButtonPrint extends CustomPainter {
  _ButtonPrint(this.glyph, this.pressed, this.off, this.dots)
    : super(repaint: dots);
  final Animation<double> dots;
  final _Glyph glyph;
  final bool pressed, off;

  @override
  void paint(Canvas canvas, Size size) {
    final center = size.center(Offset.zero);
    final radius = size.width / 2;
    final (face, edge) = off
        ? (const Color(0xffe9dfd2), const Color(0xffa8998a))
        : switch (glyph) {
            _Glyph.next || _Glyph.resume || _Glyph.retry || _Glyph.confirm => (
              const Color(0xff6ddc5a),
              const Color(0xff3b9a30),
            ),
            _Glyph.replay || _Glyph.haptics => (
              const Color(0xff5cc8ff),
              const Color(0xff2f86bf),
            ),
            _Glyph.close => (const Color(0xffff6b5b), const Color(0xffd94a3c)),
            _Glyph.music => (const Color(0xff7ee0a4), const Color(0xff3a9f66)),
            _ => (const Color(0xffffd23f), const Color(0xffb98a12)),
          };
    final paint = Paint();
    canvas.drawCircle(
      center.translate(0, pressed ? 2 : 7),
      radius + 4,
      paint..color = const Color(0x476b4239),
    );
    canvas.drawCircle(
      center,
      radius + 4,
      paint..color = const Color(0xffffffff),
    );
    canvas.drawCircle(center, radius, paint..color = edge);
    canvas.drawCircle(center, radius - 3.5, paint..color = face);
    paintButtonDots(canvas, center, radius - 3.5, dots.value);
    canvas.save();
    canvas.translate(size.width * .31, size.height * .22);
    canvas.rotate(-25 * math.pi / 180);
    canvas.drawOval(
      Rect.fromCenter(
        center: Offset.zero,
        width: size.width * .34,
        height: size.height * .22,
      ),
      paint..color = const Color(0x8cffffff),
    );
    canvas.restore();
  }

  @override
  bool shouldRepaint(_ButtonPrint oldDelegate) =>
      glyph != oldDelegate.glyph ||
      pressed != oldDelegate.pressed ||
      off != oldDelegate.off ||
      dots != oldDelegate.dots;
}

/// The source build's version line, shown under the settings credit.
const appVersion = '1.13';

/// The source's `.lang-chip`: the current language as a tilted sticker.
class _LanguageChip extends StatefulWidget {
  const _LanguageChip({
    required this.code,
    required this.name,
    required this.label,
    required this.onTap,
    required this.short,
    this.width,
  });
  final String code, name, label;
  final VoidCallback onTap;
  final bool short;

  /// A set width (the row of toggles above it), or hug the name.
  final double? width;

  @override
  State<_LanguageChip> createState() => _LanguageChipState();
}

class _LanguageChipState extends State<_LanguageChip> {
  bool _pressed = false;

  @override
  Widget build(BuildContext context) => Semantics(
    label: widget.label,
    button: true,
    child: GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTapDown: (_) => setState(() => _pressed = true),
      onTapUp: (_) => setState(() => _pressed = false),
      onTapCancel: () => setState(() => _pressed = false),
      onTap: widget.onTap,
      child: AnimatedSlide(
        duration: const Duration(milliseconds: 150),
        curve: const Cubic(.3, 1.8, .5, 1),
        offset: Offset(0, _pressed ? .07 : 0),
        child: Transform.rotate(
          angle: -1.5 * math.pi / 180,
          child: Container(
            width: widget.width,
            height: widget.short ? 40 : 46,
            padding: const EdgeInsets.fromLTRB(10, 0, 12, 0),
            decoration: BoxDecoration(
              color: const Color(0xffffffff),
              border: Border.all(color: _ink, width: 3),
              borderRadius: BorderRadius.circular(14),
              boxShadow: [
                BoxShadow(
                  color: const Color(0x386b4239),
                  offset: Offset(0, _pressed ? 2 : 5),
                  spreadRadius: 3,
                ),
                const BoxShadow(color: Color(0xffffffff), spreadRadius: 3),
              ],
            ),
            child: Row(
              mainAxisSize: widget.width == null
                  ? MainAxisSize.min
                  : MainAxisSize.max,
              children: [
                _LanguageFlag(widget.code),
                const SizedBox(width: 8),
                Flexible(
                  fit: widget.width == null ? FlexFit.loose : FlexFit.tight,
                  child: Text(
                    widget.name,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: _style(widget.short ? 15 : 16),
                  ),
                ),
                const SizedBox(width: 8),
                const CustomPaint(
                  size: Size.square(16),
                  painter: _IconPrint(_Icon.chevron),
                ),
              ],
            ),
          ),
        ),
      ),
    ),
  );
}

enum _Icon { chevron, globe, tick, noAds }

class _IconPrint extends CustomPainter {
  const _IconPrint(this.icon);
  final _Icon icon;

  @override
  void paint(Canvas canvas, Size size) {
    canvas.scale(size.width / 24);
    Paint stroke(double width) => Paint()
      ..color = _ink
      ..style = PaintingStyle.stroke
      ..strokeWidth = width
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;
    switch (icon) {
      case _Icon.chevron:
        canvas.drawPath(
          Path()
            ..moveTo(9, 6)
            ..lineTo(15, 12)
            ..lineTo(9, 18),
          stroke(3),
        );
      case _Icon.globe:
        canvas.drawCircle(const Offset(12, 12), 9, stroke(2));
        canvas.drawPath(
          Path()
            ..moveTo(3, 12)
            ..lineTo(21, 12)
            ..moveTo(12, 3)
            ..cubicTo(14.6, 5.6, 15.8, 8.6, 15.8, 12)
            ..cubicTo(15.8, 15.4, 14.6, 18.4, 12, 21)
            ..cubicTo(9.4, 18.4, 8.2, 15.4, 8.2, 12)
            ..cubicTo(8.2, 8.6, 9.4, 5.6, 12, 3)
            ..close(),
          stroke(2),
        );
      case _Icon.tick:
        canvas.drawPath(
          Path()
            ..moveTo(4.5, 12.5)
            ..lineTo(9.5, 17.5)
            ..lineTo(19.5, 6.5),
          stroke(3.6),
        );
      case _Icon.noAds:
        final frame = RRect.fromRectAndRadius(
          const Rect.fromLTWH(3, 5.5, 18, 13),
          const Radius.circular(3),
        );
        canvas.drawRRect(frame, Paint()..color = const Color(0xffe2d9cb));
        canvas.drawRRect(frame, stroke(2));
        canvas.drawPath(
          Path()
            ..moveTo(10, 9.2)
            ..lineTo(10, 14.8)
            ..lineTo(14.6, 12)
            ..close(),
          Paint()..color = _ink,
        );
    }
  }

  @override
  bool shouldRepaint(_IconPrint oldDelegate) => icon != oldDelegate.icon;
}

/// The settings panel shared by the pause and win cards: sound and music
/// toggles, the language chip, the credit and the version (`panelIn`).
class _SettingsPanel extends StatelessWidget {
  const _SettingsPanel({
    required this.strings,
    required this.sound,
    required this.music,
    required this.haptics,
    required this.onSound,
    required this.onMusic,
    required this.onHaptics,
    required this.onLanguages,
    required this.toggleSize,
    required this.gap,
  });

  final GameStrings strings;
  final bool sound, music, haptics;
  final VoidCallback onSound, onMusic, onHaptics, onLanguages;

  /// The round toggles' size and the space between them; the language
  /// button spans the whole row.
  final double toggleSize, gap;

  @override
  Widget build(BuildContext context) {
    final short = MediaQuery.sizeOf(context).height <= 460;
    final text = strings.text;
    final width = toggleSize * 3 + gap * 2;
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        SizedBox(
          width: width,
          child: Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              _ResultButton(
                key: const ValueKey('settings-music'),
                glyph: _Glyph.music,
                label: text('music'),
                size: toggleSize,
                onTap: onMusic,
                enabledPreference: music,
              ),
              _ResultButton(
                key: const ValueKey('settings-sound'),
                glyph: _Glyph.sound,
                label: text('sound'),
                size: toggleSize,
                onTap: onSound,
                enabledPreference: sound,
              ),
              _ResultButton(
                key: const ValueKey('settings-haptics'),
                glyph: _Glyph.haptics,
                label: text('haptics'),
                size: toggleSize,
                onTap: onHaptics,
                enabledPreference: haptics,
              ),
            ],
          ),
        ),
        SizedBox(height: short ? 18 : 24),
        _LanguageChip(
          code: strings.code,
          name: strings.languageName,
          label: text('language'),
          onTap: onLanguages,
          short: short,
          width: width,
        ),
        SizedBox(height: short ? 14 : 22),
        Text(
          '${text('settingsCredit')}\n${text('settingsCreditRole')}',
          style: _style(13).copyWith(height: 1.45),
          textAlign: TextAlign.center,
        ),
        SizedBox(height: short ? 8 : 10),
        Text(
          'v$appVersion',
          style: _style(12).copyWith(
            color: _ink.withValues(alpha: .5),
            letterSpacing: .4,
            height: 1,
          ),
        ),
      ],
    );
  }
}

/// Fades a scrolling list out at the page's top and bottom edges, so rows
/// slide under the paper rather than being cut off (as in the level list).
class _EdgeFade extends StatelessWidget {
  const _EdgeFade({required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) => ShaderMask(
    blendMode: BlendMode.dstIn,
    shaderCallback: (bounds) => const LinearGradient(
      begin: Alignment.topCenter,
      end: Alignment.bottomCenter,
      colors: [
        Color(0x00000000),
        Color(0xff000000),
        Color(0xff000000),
        Color(0x00000000),
      ],
      stops: [0, .03, .95, 1],
    ).createShader(bounds),
    child: child,
  );
}

/// The source's `.overlay` backdrop: dotted dim that fades in over 0.25 s.
class _Backdrop extends StatelessWidget {
  const _Backdrop({this.onTap, this.leaving = false});
  final VoidCallback? onTap;

  /// Fades back out (the reverse of its fade in).
  final bool leaving;
  static const dim = .34, dots = .16;

  @override
  Widget build(BuildContext context) => TweenAnimationBuilder<double>(
    tween: Tween(begin: 0, end: leaving ? 0 : 1),
    duration: MediaQuery.disableAnimationsOf(context)
        ? Duration.zero
        : const Duration(milliseconds: 250),
    curve: Curves.easeOut,
    builder: (context, t, _) => Stack(
      fit: StackFit.expand,
      children: [
        ModalBarrier(
          color: _ink.withValues(alpha: dim * t),
          dismissible: onTap != null && !leaving,
          onDismiss: onTap,
        ),
        IgnorePointer(
          child: CustomPaint(painter: _PaperPrint(t * dots / .10, grid: false)),
        ),
      ],
    ),
  );
}

/// A graph-paper notebook card (`.card`), entering with `cardIn`, with the
/// spiral binding the source draws on its notebook cards. With [leaving] it
/// plays `cardIn` backwards (a small swell, then dropping away) and then
/// calls [onLeft].
class PaperCard extends StatefulWidget {
  const PaperCard({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.fromLTRB(34, 42, 34, 32),
    this.width,
    this.overlay,
    this.leaving = false,
    this.onLeft,
  });

  final Widget child;
  final EdgeInsets padding;
  final double? width;
  final Widget? overlay;
  final bool leaving;
  final VoidCallback? onLeft;

  @override
  State<PaperCard> createState() => _PaperCardState();
}

class _PaperCardState extends State<PaperCard>
    with SingleTickerProviderStateMixin {
  late final AnimationController _enter = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 500),
    reverseDuration: const Duration(milliseconds: 420),
  );
  static const _curve = Cubic(.25, 1.6, .45, 1);

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_enter.isDismissed && !widget.leaving) {
      if (MediaQuery.disableAnimationsOf(context)) {
        _enter.value = 1;
      } else {
        _enter.forward();
      }
    }
  }

  @override
  void didUpdateWidget(PaperCard oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.leaving && !oldWidget.leaving) {
      if (MediaQuery.disableAnimationsOf(context)) _enter.value = 0;
      _enter.reverse().whenComplete(() {
        if (mounted) widget.onLeft?.call();
      });
    }
  }

  @override
  void dispose() {
    _enter.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AnimatedBuilder(
    animation: _enter,
    builder: (context, child) {
      final t = _curve.transform(_enter.value);
      return Transform.translate(
        offset: Offset(0, 40 * (1 - t)),
        child: Transform.rotate(
          angle: (8 - 9.5 * t) * math.pi / 180,
          child: Transform.scale(
            scale: .7 + .3 * t,
            child: Opacity(opacity: t.clamp(0.0, 1.0), child: child),
          ),
        ),
      );
    },
    child: IgnorePointer(
      ignoring: widget.leaving,
      child: _BoundNotebook(
        child: Container(
          width: widget.width,
          constraints: BoxConstraints(
            minWidth: 260,
            maxWidth: MediaQuery.sizeOf(context).width * .88,
          ),
          decoration: BoxDecoration(
            color: _paper,
            border: Border.all(color: const Color(0xffbba78f), width: 3),
            borderRadius: BorderRadius.circular(26),
            boxShadow: const [
              BoxShadow(
                color: Color(0x4d6b4239),
                offset: Offset(0, 12),
                spreadRadius: 5,
              ),
              BoxShadow(color: Color(0xffffffff), spreadRadius: 5),
            ],
          ),
          child: ClipRRect(
            borderRadius: BorderRadius.circular(23),
            child: CustomPaint(
              painter: const _PaperPrint(1, grid: true),
              child: Padding(padding: widget.padding, child: widget.child),
            ),
          ),
        ),
        overlay: widget.overlay,
      ),
    ),
  );
}

class _BoundNotebook extends StatelessWidget {
  const _BoundNotebook({required this.child, this.overlay});

  final Widget child;
  final Widget? overlay;

  @override
  Widget build(BuildContext context) => Stack(
    clipBehavior: Clip.none,
    children: [
      child,
      const Positioned(
        top: -16,
        left: 18,
        right: 18,
        height: 34,
        child: IgnorePointer(
          child: CustomPaint(
            key: ValueKey('notebook-binding'),
            painter: _Spiral(),
          ),
        ),
      ),
      ?overlay,
    ],
  );
}

class _Spiral extends CustomPainter {
  const _Spiral();

  @override
  void paint(Canvas canvas, Size size) {
    canvas.clipRect(Offset.zero & size);
    const spacing = 30;
    final count = math.max(1, size.width ~/ spacing);
    final first = (size.width - (count - 1) * spacing) / 2;
    final hole = Paint()..color = const Color(0xff6b5a52);
    final ring = Paint()..color = const Color(0xffeef1f5);
    final rim = Paint()
      ..color = const Color(0xff5d6672)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 2;
    final shine = Paint()..color = const Color(0xffffffff);
    for (var i = 0; i < count; i++) {
      final x = first + i * spacing;
      canvas.drawCircle(Offset(x, 25), 4.5, hole);
      final body = RRect.fromRectAndRadius(
        Rect.fromLTWH(x - 4.5, 2, 9, 25),
        const Radius.circular(4.5),
      );
      canvas.drawRRect(body, ring);
      canvas.drawRRect(body, rim);
      canvas.drawRRect(
        RRect.fromRectAndRadius(
          Rect.fromLTWH(x - 2.4, 5, 2.6, 11),
          const Radius.circular(1.3),
        ),
        shine,
      );
    }
  }

  @override
  bool shouldRepaint(_Spiral oldDelegate) => false;
}

/// The language sheet (`#overlay-lang`): a notebook page with every
/// language as a sticker row, a globe header and a coral close button.
class _LanguagePicker extends StatefulWidget {
  const _LanguagePicker({
    required this.strings,
    required this.sounds,
    required this.onClose,
    required this.onChoose,
  });
  final GameStrings strings;
  final GameSounds sounds;

  /// Called once the card has played its way back out.
  final VoidCallback onClose;
  final ValueChanged<String> onChoose;

  @override
  State<_LanguagePicker> createState() => _LanguagePickerState();
}

class _LanguagePickerState extends State<_LanguagePicker> {
  Timer? _closing;
  bool _leaving = false;

  void _close() {
    if (_leaving) return;
    widget.sounds.uiPanel(false);
    setState(() => _leaving = true);
  }

  @override
  void dispose() {
    _closing?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final viewport = MediaQuery.sizeOf(context);
    final narrow = viewport.width <= 420;
    final short = viewport.height <= 460;
    final strings = widget.strings;
    return Stack(
      fit: StackFit.expand,
      children: [
        _Backdrop(onTap: _close, leaving: _leaving),
        SafeArea(
          minimum: const EdgeInsets.symmetric(vertical: 14),
          child: Center(
            child: ConstrainedBox(
              constraints: BoxConstraints(maxHeight: _modalHeight(context)),
              child: PaperCard(
                leaving: _leaving,
                onLeft: widget.onClose,
                width: math.min(viewport.width * .92, 470),
                padding: short
                    ? const EdgeInsets.fromLTRB(14, 14, 14, 12)
                    : const EdgeInsets.fromLTRB(18, 22, 18, 18),
                overlay: Positioned(
                  top: -16,
                  right: -16,
                  child: _ResultButton(
                    glyph: _Glyph.close,
                    label: strings.text('closeLanguage'),
                    onTap: _close,
                    size: 46,
                  ),
                ),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    CustomPaint(
                      size: Size.square(short ? 24 : 30),
                      painter: const _IconPrint(_Icon.globe),
                    ),
                    SizedBox(height: short ? 6 : 12),
                    Flexible(
                      child: _EdgeFade(
                        child: SingleChildScrollView(
                          padding: const EdgeInsets.fromLTRB(6, 8, 6, 16),
                          child: LayoutBuilder(
                            builder: (context, constraints) {
                              final gap = narrow || short ? 8.0 : 10.0;
                              final columns = narrow
                                  ? 2
                                  : math.max(
                                      1,
                                      ((constraints.maxWidth + gap) /
                                              (180 + gap))
                                          .floor(),
                                    );
                              final cell =
                                  (constraints.maxWidth - gap * (columns - 1)) /
                                  columns;
                              final languages = strings.languages;
                              Widget item(int index) {
                                final language = languages[index];
                                return _LanguageItem(
                                  code: language.code,
                                  name: language.name,
                                  selected: language.code == strings.code,
                                  narrow: narrow,
                                  short: short,
                                  onTap: () {
                                    widget.onChoose(language.code);
                                    // A beat to see the tick land, then back to settings.
                                    _closing?.cancel();
                                    _closing = Timer(
                                      const Duration(milliseconds: 180),
                                      _close,
                                    );
                                  },
                                );
                              }

                              // Grid rows stretch every item to the tallest one.
                              return Column(
                                children: [
                                  for (
                                    var row = 0;
                                    row < languages.length;
                                    row += columns
                                  ) ...[
                                    if (row > 0) SizedBox(height: gap),
                                    IntrinsicHeight(
                                      child: Row(
                                        crossAxisAlignment:
                                            CrossAxisAlignment.stretch,
                                        children: [
                                          for (var c = 0; c < columns; c++) ...[
                                            if (c > 0) SizedBox(width: gap),
                                            SizedBox(
                                              width: cell,
                                              child: row + c < languages.length
                                                  ? item(row + c)
                                                  : null,
                                            ),
                                          ],
                                        ],
                                      ),
                                    ),
                                  ],
                                ],
                              );
                            },
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ],
    );
  }
}

class _LanguageItem extends StatefulWidget {
  const _LanguageItem({
    required this.code,
    required this.name,
    required this.selected,
    required this.narrow,
    required this.short,
    required this.onTap,
  });
  final String code, name;
  final bool selected, narrow, short;
  final VoidCallback onTap;

  @override
  State<_LanguageItem> createState() => _LanguageItemState();
}

class _LanguageItemState extends State<_LanguageItem> {
  bool _hover = false;

  @override
  Widget build(BuildContext context) => Semantics(
    button: true,
    selected: widget.selected,
    label: widget.name,
    excludeSemantics: true,
    child: MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hover = true),
      onExit: (_) => setState(() => _hover = false),
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: widget.onTap,
        child: AnimatedScale(
          scale: _hover ? 1.03 : 1,
          duration: const Duration(milliseconds: 150),
          curve: const Cubic(.3, 1.8, .5, 1),
          child: AnimatedContainer(
            duration: const Duration(milliseconds: 150),
            constraints: BoxConstraints(minHeight: widget.short ? 38 : 44),
            padding: widget.narrow
                ? const EdgeInsets.symmetric(horizontal: 8, vertical: 6)
                : const EdgeInsets.fromLTRB(10, 6, 12, 6),
            decoration: BoxDecoration(
              color: widget.selected
                  ? const Color(0xfffde596)
                  : const Color(0xffffffff),
              border: Border.all(
                color: widget.selected ? _ink : const Color(0x596b4239),
                width: 2.5,
              ),
              borderRadius: BorderRadius.circular(12),
              boxShadow: widget.selected
                  ? const [
                      BoxShadow(color: Color(0x406b4239), offset: Offset(0, 3)),
                    ]
                  : null,
            ),
            child: Row(
              children: [
                _LanguageFlag(widget.code, small: widget.narrow),
                SizedBox(width: widget.narrow ? 7 : 10),
                Expanded(
                  child: Text(
                    widget.name,
                    style: _style(
                      widget.narrow
                          ? 14
                          : widget.short
                          ? 15
                          : 16,
                    ).copyWith(height: 1.15),
                  ),
                ),
                if (widget.selected)
                  const CustomPaint(
                    size: Size.square(18),
                    painter: _IconPrint(_Icon.tick),
                  ),
              ],
            ),
          ),
        ),
      ),
    ),
  );
}

class _LanguageFlag extends StatelessWidget {
  const _LanguageFlag(this.code, {this.small = false});
  final String code;
  final bool small;

  @override
  Widget build(BuildContext context) => DecoratedBox(
    decoration: BoxDecoration(
      borderRadius: BorderRadius.circular(4),
      boxShadow: const [
        BoxShadow(color: Color(0xffffffff), spreadRadius: 3),
        BoxShadow(color: _ink, spreadRadius: 1.5),
      ],
    ),
    child: ClipRRect(
      borderRadius: BorderRadius.circular(4),
      child: Image.asset(
        'assets/original/prototype/flag-$code.png',
        width: small ? 24 : 30,
        height: small ? 16 : 20,
        fit: BoxFit.cover,
      ),
    ),
  );
}

/// The in-game settings card (opened from the HUD gear, which also pauses):
/// Resume on top, then Music, Sound and Haptics in one row, the language
/// button as wide as that row, and the credit underneath. Resume closes it.
class PauseOverlay extends StatefulWidget {
  const PauseOverlay({
    super.key,
    required this.strings,
    required this.sounds,
    required this.sound,
    required this.music,
    required this.haptics,
    required this.onResume,
    required this.onSound,
    required this.onMusic,
    required this.onHaptics,
    required this.onLanguage,
  });

  final GameStrings strings;
  final GameSounds sounds;
  final bool sound, music, haptics;
  final VoidCallback onResume, onSound, onMusic, onHaptics;
  final ValueChanged<String> onLanguage;

  @override
  State<PauseOverlay> createState() => _PauseOverlayState();
}

class _PauseOverlayState extends State<PauseOverlay> {
  bool _languages = false;

  /// Resume plays the card back out first, then play goes on.
  bool _leaving = false;

  void _resume() {
    if (_leaving) return;
    widget.sounds.click();
    setState(() => _leaving = true);
  }

  @override
  Widget build(BuildContext context) {
    final viewport = MediaQuery.sizeOf(context);
    final compact = viewport.width <= 420;
    final short = viewport.height <= 460;
    final text = widget.strings.text;
    final resumeSize = short
        ? 72.0
        : compact
        ? 84.0
        : 92.0;
    final toggleSize = short
        ? 48.0
        : compact
        ? 56.0
        : 60.0;
    final gap = compact ? 22.0 : 26.0;
    final side = compact ? 26.0 : 34.0;
    return Stack(
      fit: StackFit.expand,
      children: [
        _Backdrop(leaving: _leaving),
        SafeArea(
          minimum: const EdgeInsets.symmetric(horizontal: 10, vertical: 12),
          child: Center(
            child: PaperCard(
              leaving: _leaving,
              onLeft: widget.onResume,
              padding: EdgeInsets.zero,
              child: SingleChildScrollView(
                key: const ValueKey('pause-card'),
                padding: EdgeInsets.fromLTRB(
                  side,
                  short ? 26 : 38,
                  side,
                  short ? 16 : 26,
                ),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    _ResultButton(
                      key: const ValueKey('pause-resume'),
                      glyph: _Glyph.resume,
                      label: text('resume'),
                      size: resumeSize,
                      onTap: _resume,
                    ),
                    SizedBox(height: short ? 20 : 30),
                    _SettingsPanel(
                      strings: widget.strings,
                      sound: widget.sound,
                      music: widget.music,
                      haptics: widget.haptics,
                      onSound: widget.onSound,
                      onMusic: widget.onMusic,
                      onHaptics: widget.onHaptics,
                      toggleSize: toggleSize,
                      gap: gap,
                      onLanguages: () {
                        widget.sounds.uiPanel(true);
                        setState(() => _languages = true);
                      },
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
        if (_languages)
          _LanguagePicker(
            strings: widget.strings,
            sounds: widget.sounds,
            onClose: () {
              if (mounted) setState(() => _languages = false);
            },
            onChoose: (code) {
              widget.sounds.uiSelect();
              widget.onLanguage(code);
            },
          ),
      ],
    );
  }
}

/// The card's settings bounce (`bounceSettingsCard`): the size eases to the
/// new layout over 330 ms, overshooting by up to 12 px at 72 %.
class _SettingsResize extends StatefulWidget {
  const _SettingsResize({required this.open, required this.child});
  final bool open;
  final Widget child;

  @override
  State<_SettingsResize> createState() => _SettingsResizeState();
}

class _SettingsResizeState extends State<_SettingsResize> {
  @override
  Widget build(BuildContext context) => AnimatedSize(
    duration: MediaQuery.disableAnimationsOf(context)
        ? Duration.zero
        : const Duration(milliseconds: 330),
    curve: _SettingsBounce(widget.open),
    alignment: Alignment.topCenter,
    child: widget.child,
  );
}

class _SettingsBounce extends Curve {
  const _SettingsBounce(this.open);
  final bool open;

  @override
  double transformInternal(double t) {
    // 0 → 72 %: cubic-bezier(.2, .8, .35, 1) to a slight overshoot,
    // 72 % → 100 %: ease-out back onto the final size.
    const overshoot = .06;
    final target = 1 + (open ? overshoot : -overshoot);
    if (t < .72) {
      return target * const Cubic(.2, .8, .35, 1).transform(t / .72);
    }
    return target + (1 - target) * Curves.easeOut.transform((t - .72) / .28);
  }
}

/// Out of hearts (`#overlay-fail`): the HUD heart, lost, stamped onto the
/// page, and one big retry button.
class FailCard extends StatefulWidget {
  const FailCard({
    super.key,
    required this.strings,
    required this.sounds,
    required this.onRetry,
  });
  final GameStrings strings;
  final GameSounds sounds;

  /// Called once the card has played its way out.
  final VoidCallback onRetry;

  @override
  State<FailCard> createState() => _FailCardState();
}

class _FailCardState extends State<FailCard> {
  bool _leaving = false;

  @override
  Widget build(BuildContext context) => Stack(
    fit: StackFit.expand,
    children: [
      _Backdrop(leaving: _leaving),
      Center(
        child: PaperCard(
          leaving: _leaving,
          onLeft: widget.onRetry,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Semantics(
                label: widget.strings.text('outOfHearts'),
                child: TweenAnimationBuilder<double>(
                  tween: Tween(begin: 0, end: 1),
                  duration: MediaQuery.disableAnimationsOf(context)
                      ? Duration.zero
                      : const Duration(milliseconds: 400),
                  curve: const Cubic(.2, 1.9, .4, 1),
                  builder: (context, t, child) => Transform.rotate(
                    angle: (-8 - 50 * (1 - t)) * math.pi / 180,
                    child: Transform.scale(scale: math.max(0, t), child: child),
                  ),
                  child: const Padding(
                    padding: EdgeInsets.only(top: 4),
                    child: CustomPaint(
                      size: Size.square(104),
                      painter: HeartSticker(filled: false),
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 24),
              ModalActionButton(
                action: ModalAction.retry,
                label: widget.strings.text('tryAgain'),
                onTap: () {
                  if (_leaving) return;
                  widget.sounds.click();
                  setState(() => _leaving = true);
                },
              ),
            ],
          ),
        ),
      ),
    ],
  );
}

/// "No ads right now" (`#overlay-noads`); a tap on the backdrop also closes it.
class NoAdsCard extends StatefulWidget {
  const NoAdsCard({
    super.key,
    required this.strings,
    required this.sounds,
    required this.onClose,
  });
  final GameStrings strings;
  final GameSounds sounds;

  /// Called once the card has played its way out.
  final VoidCallback onClose;

  @override
  State<NoAdsCard> createState() => _NoAdsCardState();
}

class _NoAdsCardState extends State<NoAdsCard> {
  bool _leaving = false;

  void _close() {
    if (_leaving) return;
    widget.sounds.uiPanel(false);
    setState(() => _leaving = true);
  }

  @override
  Widget build(BuildContext context) {
    final strings = widget.strings;
    final short = MediaQuery.sizeOf(context).height <= 460;
    final width = MediaQuery.sizeOf(context).width;
    return Stack(
      fit: StackFit.expand,
      children: [
        _Backdrop(onTap: _close, leaving: _leaving),
        Center(
          child: ConstrainedBox(
            constraints: BoxConstraints(maxWidth: math.min(width * .88, 360)),
            child: PaperCard(
              leaving: _leaving,
              onLeft: widget.onClose,
              padding: short
                  ? const EdgeInsets.fromLTRB(20, 20, 20, 16)
                  : const EdgeInsets.fromLTRB(26, 30, 26, 24),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  const CustomPaint(
                    size: Size.square(44),
                    painter: _IconPrint(_Icon.noAds),
                  ),
                  SizedBox(height: short ? 10 : 14),
                  Text(
                    strings.text('noAds'),
                    textAlign: TextAlign.center,
                    style: _style(short ? 16 : 18).copyWith(height: 1.3),
                  ),
                  SizedBox(height: short ? 10 : 14),
                  ModalActionButton(
                    action: ModalAction.confirm,
                    label: strings.text('close'),
                    onTap: _close,
                  ),
                ],
              ),
            ),
          ),
        ),
      ],
    );
  }
}

/// The source's `#ad-overlay`, shown while the stand-in rewarded ad plays.
class AdOverlay extends StatelessWidget {
  const AdOverlay({super.key, required this.strings});
  final GameStrings strings;

  @override
  Widget build(BuildContext context) => Stack(
    fit: StackFit.expand,
    children: [
      const ModalBarrier(color: Color(0xe06b4239)),
      Center(
        child: PaperCard(
          padding: const EdgeInsets.fromLTRB(25, 29, 25, 23),
          child: Text(
            strings.text('adPlaying'),
            textAlign: TextAlign.center,
            style: _style(22),
          ),
        ),
      ),
    ],
  );
}

/// The HUD heart sticker: white die-cut margin, ink-outlined fill and shine.
/// Lost hearts use the pale fill with a dashed outline and no shine.
class HeartSticker extends CustomPainter {
  const HeartSticker({required this.filled, this.shadow = false});
  final bool filled, shadow;

  static Path get outline => Path()
    ..moveTo(12, 21.2)
    ..cubicTo(12, 21.2, 3, 15.6, 3, 9)
    ..arcToPoint(const Offset(12, 5.6), radius: const Radius.circular(5.1))
    ..arcToPoint(const Offset(21, 9), radius: const Radius.circular(5.1))
    ..cubicTo(21, 15.6, 12, 21.2, 12, 21.2)
    ..close();

  @override
  void paint(Canvas canvas, Size size) {
    canvas.scale(size.width / 24);
    final heart = outline;
    Paint stroke(double width, Color color) => Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeWidth = width
      ..strokeJoin = StrokeJoin.round;
    if (filled && shadow) {
      final drop = heart.shift(Offset(0, 4 * 24 / size.width));
      canvas.drawPath(drop, Paint()..color = const Color(0x476b4239));
      canvas.drawPath(drop, stroke(5, const Color(0x476b4239)));
    }
    if (!filled) {
      canvas.saveLayer(null, Paint()..color = const Color(0xe6ffffff));
    }
    canvas.drawPath(heart, Paint()..color = const Color(0xffffffff));
    canvas.drawPath(heart, stroke(5, const Color(0xffffffff)));
    canvas.drawPath(
      heart,
      Paint()
        ..color = filled ? const Color(0xffff4f6e) : const Color(0xfff1e6d6),
    );
    canvas.drawPath(
      filled ? heart : dashed(heart, 2.6, 2.2),
      stroke(2, _ink)..strokeCap = filled ? StrokeCap.butt : StrokeCap.butt,
    );
    if (filled) {
      canvas.save();
      canvas.translate(7.8, 8.8);
      canvas.rotate(-35 * math.pi / 180);
      canvas.drawOval(
        const Rect.fromLTWH(-2.1, -1.3, 4.2, 2.6),
        Paint()..color = const Color(0xbfffffff),
      );
      canvas.restore();
    }
    if (!filled) canvas.restore();
  }

  static Path dashed(Path source, double on, double off) {
    final result = Path();
    for (final metric in source.computeMetrics()) {
      var distance = 0.0;
      while (distance < metric.length) {
        result.addPath(
          metric.extractPath(distance, math.min(metric.length, distance + on)),
          Offset.zero,
        );
        distance += on + off;
      }
    }
    return result;
  }

  @override
  bool shouldRepaint(HeartSticker oldDelegate) =>
      filled != oldDelegate.filled || shadow != oldDelegate.shadow;
}
