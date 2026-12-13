part of 'completion.dart';

/// Where a level stands for the player.
const double _closeSize = 46;

enum _LevelState {
  /// Won at least once: its best stars show.
  completed,

  /// The next level to play: the furthest one unlocked and not yet won.
  next,

  /// Unlocked but never won (an older save can leave gaps).
  open,

  /// Past the furthest unlocked level.
  locked,
}

/// The level list, opened from the win card: a notebook page of level
/// stickers. Won levels are yellow notes (like the HUD's level badge) with
/// their best stars, the next level is a green sticker (the Next button's
/// colour) that pulses, and locked levels are greyed with a padlock.
/// Enters and leaves like the other cards (`cardIn` and its reverse), and
/// the stickers pop onto the page row by row.
class LevelSelect extends StatefulWidget {
  const LevelSelect({
    super.key,
    required this.strings,
    required this.sounds,
    required this.count,
    required this.stars,
    required this.unlocked,
    required this.current,
    required this.onClose,
    required this.onChoose,
  });

  final GameStrings strings;
  final GameSounds sounds;

  /// How many levels there are, and the best stars of each won one.
  final int count;
  final Map<int, int> stars;

  /// The highest level that may be started.
  final int unlocked;

  /// The level just played.
  final int current;

  /// Called once the card has played its way back out: with no level, or
  /// with the level picked.
  final VoidCallback onClose;
  final ValueChanged<int> onChoose;

  @override
  State<LevelSelect> createState() => _LevelSelectState();
}

class _LevelSelectState extends State<LevelSelect>
    with SingleTickerProviderStateMixin {
  late final AnimationController _stickers = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 900),
  );
  final _focus = GlobalKey();

  /// Pins the close button, a layer of its own above the window, to the
  /// paper's top-right corner.
  final _closeCorner = LayerLink();
  bool _leaving = false;
  int? _chosen;

  /// The level the list opens on: the next one to play.
  int get _focusLevel => math.min(widget.unlocked, widget.count);

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final target = _focus.currentContext;
      if (mounted && target != null) {
        Scrollable.ensureVisible(target, alignment: .4);
      }
    });
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_stickers.isDismissed) {
      if (MediaQuery.disableAnimationsOf(context)) {
        _stickers.value = 1;
      } else {
        _stickers.forward();
      }
    }
  }

  @override
  void dispose() {
    _stickers.dispose();
    super.dispose();
  }

  void _close() {
    if (_leaving) return;
    widget.sounds
      ..feel(Haptic.light)
      ..uiPanel(false);
    setState(() => _leaving = true);
  }

  void _choose(int level) {
    if (_leaving) return;
    widget.sounds.uiSelect();
    setState(() {
      _leaving = true;
      _chosen = level;
    });
  }

  _LevelState _state(int level) {
    if (level > widget.unlocked) return _LevelState.locked;
    if ((widget.stars[level] ?? 0) > 0) return _LevelState.completed;
    return level == _focusLevel ? _LevelState.next : _LevelState.open;
  }

  @override
  Widget build(BuildContext context) {
    final viewport = MediaQuery.sizeOf(context);
    final short = viewport.height <= 460;
    final text = widget.strings.text;
    final total = widget.stars.values.fold(0, (sum, stars) => sum + stars);
    return Stack(
      fit: StackFit.expand,
      children: [
        _Backdrop(onTap: _close, leaving: _leaving),
        SafeArea(
          minimum: EdgeInsets.fromLTRB(12, short ? 22 : 30, 12, 14),
          child: Center(
            child: ConstrainedBox(
              // At most 70 % of the screen's free height, centred; the
              // stickers scroll inside.
              constraints: BoxConstraints(maxHeight: _modalHeight(context)),
              child: PaperCard(
                key: const ValueKey('level-select'),
                leaving: _leaving,
                onLeft: () {
                  final chosen = _chosen;
                  if (chosen == null) {
                    widget.onClose();
                  } else {
                    widget.onChoose(chosen);
                  }
                },
                width: math.min(viewport.width * .92, 640),
                padding: short
                    ? const EdgeInsets.fromLTRB(12, 16, 12, 4)
                    : const EdgeInsets.fromLTRB(14, 20, 14, 6),
                // Only marks where the close button goes: hanging past the
                // paper's edge, it would get no taps inside the card.
                overlay: Positioned(
                  top: -16,
                  right: -16,
                  child: CompositedTransformTarget(
                    link: _closeCorner,
                    child: const SizedBox.square(dimension: _closeSize),
                  ),
                ),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    // Title over the star count; side by side on short
                    // (landscape) screens to leave room for the stickers.
                    Flex(
                      direction: short ? Axis.horizontal : Axis.vertical,
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Transform.rotate(
                          angle: -2 * math.pi / 180,
                          child: Text(
                            text('levels'),
                            textAlign: TextAlign.center,
                            style: _style(short ? 24 : 32),
                          ),
                        ),
                        SizedBox(width: 14, height: short ? 0 : 10),
                        _Stat(
                          _Glyph.star,
                          '$total/${widget.count * 3}',
                          '$total / ${widget.count * 3}',
                        ),
                      ],
                    ),
                    SizedBox(height: short ? 6 : 10),
                    Flexible(
                      // The page's edges fade the stickers as they scroll by.
                      child: ShaderMask(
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
                          stops: [0, .05, .94, 1],
                        ).createShader(bounds),
                        child: SingleChildScrollView(
                          padding: const EdgeInsets.fromLTRB(6, 14, 6, 22),
                          child: LayoutBuilder(
                            builder: (context, constraints) {
                              final gap = short ? 9.0 : 11.0;
                              // Stickers a thumb wide on phones, larger on
                              // tablets.
                              final target = viewport.shortestSide >= 600
                                  ? 74.0
                                  : 50.0;
                              final columns =
                                  ((constraints.maxWidth + gap) /
                                          (target + gap))
                                      .floor()
                                      .clamp(4, 8);
                              final cell =
                                  (constraints.maxWidth - gap * (columns - 1)) /
                                  columns;
                              return Wrap(
                                spacing: gap,
                                runSpacing: gap + 2,
                                children: [
                                  for (
                                    var level = 1;
                                    level <= widget.count;
                                    level++
                                  )
                                    SizedBox(
                                      key: level == _focusLevel ? _focus : null,
                                      width: cell,
                                      height: cell * 1.1,
                                      child: _LevelSticker(
                                        level: level,
                                        state: _state(level),
                                        stars: widget.stars[level] ?? 0,
                                        current: level == widget.current,
                                        size: cell,
                                        appear: _stickers,
                                        row: (level - 1) ~/ columns,
                                        strings: widget.strings,
                                        onTap: () => _choose(level),
                                        onLocked: () {
                                          widget.sounds
                                            ..feel(Haptic.medium)
                                            ..uiSelect(false);
                                        },
                                      ),
                                    ),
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
        // The close button follows the paper through its pop-in, on top of
        // everything, so its whole circle takes the tap.
        Positioned(
          left: 0,
          top: 0,
          child: CompositedTransformFollower(
            link: _closeCorner,
            showWhenUnlinked: false,
            child: IgnorePointer(
              ignoring: _leaving,
              child: TweenAnimationBuilder<double>(
                tween: Tween(begin: 0, end: _leaving ? 0 : 1),
                duration: Duration(milliseconds: _leaving ? 260 : 200),
                curve: Curves.easeOut,
                builder: (context, shown, child) =>
                    Opacity(opacity: shown, child: child),
                child: _ResultButton(
                  key: const ValueKey('level-select-close'),
                  glyph: _Glyph.close,
                  label: text('closeLevels'),
                  onTap: _close,
                  size: _closeSize,
                ),
              ),
            ),
          ),
        ),
      ],
    );
  }
}

/// The level and language lists' height cap: 70 % of the screen height
/// left between the safe-area insets.
double _modalHeight(BuildContext context) {
  final media = MediaQuery.of(context);
  return (media.size.height - media.padding.vertical) * .7;
}

class _LevelSticker extends StatefulWidget {
  const _LevelSticker({
    required this.level,
    required this.state,
    required this.stars,
    required this.current,
    required this.size,
    required this.appear,
    required this.row,
    required this.strings,
    required this.onTap,
    required this.onLocked,
  });

  final int level, stars, row;

  /// A locked sticker was tapped: it wobbles and says no.
  final VoidCallback onLocked;
  final _LevelState state;

  /// The level just played gets a dashed ring.
  final bool current;
  final double size;
  final Animation<double> appear;
  final GameStrings strings;
  final VoidCallback onTap;

  @override
  State<_LevelSticker> createState() => _LevelStickerState();
}

class _LevelStickerState extends State<_LevelSticker>
    with SingleTickerProviderStateMixin {
  bool _pressed = false;

  /// The next level's `nextPulse`, or a locked level's refusal wobble.
  AnimationController? _motion;

  bool get _locked => widget.state == _LevelState.locked;

  @override
  void initState() {
    super.initState();
    if (widget.state == _LevelState.next) {
      _motion = AnimationController(
        vsync: this,
        duration: const Duration(milliseconds: 850),
      );
    } else if (_locked) {
      _motion = AnimationController(
        vsync: this,
        duration: const Duration(milliseconds: 360),
      );
    }
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (widget.state == _LevelState.next &&
        !MediaQuery.disableAnimationsOf(context) &&
        !(_motion?.isAnimating ?? false)) {
      _motion?.repeat();
    }
  }

  @override
  void dispose() {
    _motion?.dispose();
    super.dispose();
  }

  void _tap() {
    if (_locked) {
      _motion?.forward(from: 0);
      widget.onLocked();
      return;
    }
    widget.onTap();
  }

  @override
  Widget build(BuildContext context) {
    final size = widget.size;
    final state = widget.state;
    final text = widget.strings.text;
    final name = text('levelAria', {'n': widget.level});
    final label = switch (state) {
      _LevelState.completed =>
        '$name, ${text('starsEarned', {'n': widget.stars})}',
      _LevelState.locked => '$name, ${text('locked')}',
      _ => name,
    };
    // Hand-placed: each sticker sits at its own small tilt.
    final tilt = ((widget.level * 37) % 5 - 2) * .6;
    final (
      Color? face,
      Gradient? gradient,
      Color edge,
      double edgeWidth,
    ) = switch (state) {
      _LevelState.completed => (
        null,
        const LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [Color(0xfffbe692), Color(0xfff8de7e)],
        ),
        const Color(0x00000000),
        0.0,
      ),
      _LevelState.next => (
        const Color(0xff6ddc5a),
        null,
        const Color(0xff3b9a30),
        3.0,
      ),
      _LevelState.open => (
        const Color(0xffffffff),
        null,
        const Color(0x596b4239),
        2.5,
      ),
      _LevelState.locked => (
        const Color(0xffe9dfd2),
        null,
        const Color(0xffcbbca9),
        2.5,
      ),
    };
    final ink = _locked ? const Color(0x806b4239) : _ink;
    final sticker = DecoratedBox(
      decoration: BoxDecoration(
        color: face,
        gradient: gradient,
        borderRadius: BorderRadius.circular(size * .22),
        border: edgeWidth > 0
            ? Border.all(color: edge, width: edgeWidth)
            : null,
        boxShadow: [
          BoxShadow(
            color: Color(_locked ? 0x1f6b4239 : 0x386b4239),
            offset: Offset(0, _pressed ? 1.5 : 4.5),
            spreadRadius: 3,
          ),
          const BoxShadow(color: Color(0xffffffff), spreadRadius: 3),
        ],
      ),
      child: Stack(
        children: [
          // The sticker's gloss, as on the round buttons.
          Positioned(
            left: size * .12,
            top: size * .08,
            child: Transform.rotate(
              angle: -25 * math.pi / 180,
              child: Container(
                width: size * .26,
                height: size * .12,
                decoration: BoxDecoration(
                  color: Color(_locked ? 0x40ffffff : 0x80ffffff),
                  borderRadius: BorderRadius.circular(size),
                ),
              ),
            ),
          ),
          Center(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  '${widget.level}',
                  style: _style(size * .36).copyWith(
                    color: ink,
                    height: 1,
                    leadingDistribution: TextLeadingDistribution.even,
                  ),
                ),
                SizedBox(height: size * .06),
                if (_locked)
                  CustomPaint(
                    size: Size.square(size * .26),
                    painter: const _ResultGlyph(_Glyph.lock),
                  )
                else
                  Row(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.end,
                    children: [
                      for (var i = 0; i < 3; i++)
                        Padding(
                          padding: EdgeInsets.only(
                            bottom: i == 1 ? size * .04 : 0,
                          ),
                          child: CustomPaint(
                            size: Size.square(size * (i == 1 ? .25 : .22)),
                            painter: _ResultGlyph(
                              i < widget.stars ? _Glyph.star : _Glyph.emptyStar,
                            ),
                          ),
                        ),
                    ],
                  ),
              ],
            ),
          ),
        ],
      ),
    );
    return Semantics(
      button: !_locked,
      enabled: !_locked,
      label: label,
      excludeSemantics: true,
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTapDown: _locked ? null : (_) => setState(() => _pressed = true),
        onTapUp: _locked ? null : (_) => setState(() => _pressed = false),
        onTapCancel: () => setState(() => _pressed = false),
        onTap: _tap,
        child: AnimatedBuilder(
          animation: Listenable.merge([widget.appear, ?_motion]),
          builder: (context, child) {
            // Popping onto the page row by row (`tipIn`'s overshoot).
            final local =
                ((widget.appear.value * .9 - math.min(widget.row, 8) * .045) /
                        .4)
                    .clamp(0.0, 1.0);
            final pop = const Cubic(.3, 1.7, .5, 1).transform(local);
            var scale = .6 + .4 * pop;
            var dx = 0.0;
            final motion = _motion?.value ?? 0;
            if (widget.state == _LevelState.next) {
              scale *= 1 + .06 * math.sin(math.pi * motion);
            } else if (_locked && motion > 0) {
              dx = 4 * math.sin(motion * math.pi * 4) * (1 - motion);
            }
            return Opacity(
              opacity: local,
              child: Transform.translate(
                offset: Offset(dx, _pressed ? 3 : 0),
                child: Transform.rotate(
                  angle: tilt * math.pi / 180,
                  child: Transform.scale(
                    scale: scale * (_pressed ? .95 : 1),
                    child: child,
                  ),
                ),
              ),
            );
          },
          child: widget.current
              ? CustomPaint(
                  foregroundPainter: const _DashedRing(),
                  child: sticker,
                )
              : sticker,
        ),
      ),
    );
  }
}

/// A pencilled dashed ring round the level just played.
class _DashedRing extends CustomPainter {
  const _DashedRing();

  @override
  void paint(Canvas canvas, Size size) {
    final rect = (Offset.zero & size).inflate(5.5);
    final path = Path()
      ..addRRect(
        RRect.fromRectAndRadius(rect, Radius.circular(size.width * .22 + 5)),
      );
    final paint = Paint()
      ..color = const Color(0xb36b4239)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 2
      ..strokeCap = StrokeCap.round;
    for (final metric in path.computeMetrics()) {
      for (var d = 0.0; d < metric.length; d += 9) {
        canvas.drawPath(metric.extractPath(d, d + 4.5), paint);
      }
    }
  }

  @override
  bool shouldRepaint(_DashedRing oldDelegate) => false;
}
