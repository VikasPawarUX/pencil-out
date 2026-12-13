import 'dart:async';
import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/scheduler.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import 'board_frame.dart';
import 'board_tap_region.dart';
import 'button_dots.dart';
import 'campaign_art.dart';
import 'campaign_flight.dart';
import 'completion.dart';
import 'game_music.dart';
import 'game_sounds.dart';
import 'game_strings.dart';
import 'level.dart';
import 'level_catalog.dart';
import 'pencil_fx.dart';
import 'pencil_motion.dart';
import 'play_effects.dart';
import 'player_progress.dart';
import 'puzzle.dart';

const _textures = 'assets/original/prototype';

/// The desk photo behind [level] for a viewport of [size].
String deskAsset(Level level, Size size) {
  final orientation = size.width <= size.height ? 'portrait' : 'landscape';
  return level.usePrototype
      ? '$_textures/desk-$orientation.png'
      : '$levelArtFolder/desk-${level.themeIndex}-$orientation.png';
}

class Prototype extends StatefulWidget {
  const Prototype({
    super.key,
    required this.level,
    this.nextLevel,
    this.progress,
    this.music,
    this.initialArt,
    this.campaign = const [],
    required this.strings,
    required this.escapeLibrary,
  });

  final Level level;
  final Level? nextLevel;
  final PlayerProgress? progress;
  final GameMusic? music;
  final CampaignArt? initialArt;
  final List<Level> campaign;
  final GameStrings strings;
  final EscapeLibrary escapeLibrary;

  @override
  State<Prototype> createState() => _PrototypeState();
}

class _PrototypeState extends State<Prototype> with TickerProviderStateMixin {
  late Puzzle _puzzle = Puzzle(widget.level);
  late final _progress = widget.progress ?? PlayerProgress();
  late GameStrings _strings = _progress.language == null
      ? widget.strings
      : widget.strings.select(_progress.language!);
  late bool _sound = _progress.sound;
  late bool _music = _progress.music;
  late final _gameMusic = widget.music ?? GameMusic();
  late final _sounds = GameSounds(
    enabled: _progress.sound,
    haptics: _progress.haptics,
  );
  late bool _haptics = _progress.haptics;
  final _rewards = const RewardedBreak();
  int _combo = 0;
  bool _bumpedThisLevel = false;
  int _shownHearts = 3;
  int? _lostHeart;
  late final AnimationController _heartLoss;
  late final AnimationController _hudIntro;
  late final AnimationController _restartNudge;
  late final AnimationController _badgeRefill;
  late final AnimationController _boardOut;
  bool _stuckNudge = false;
  bool _adPlaying = false;
  bool _failed = false;
  bool _restarting = false;
  Timer? _failTimer;
  ({String key, Offset anchor, int id})? _tip;
  Timer? _tipTimer;
  int _tipSerial = 0;
  final _ghostWake = <int, AnimationController>{};
  List<Pencil> _spawnOrder = const [];
  int _spawned = 0;
  Map<int, int> get _bestStars => _progress.stars;
  bool _newBest = false;
  final _cheers = math.Random();
  int? _lastCheer;
  final _escaping = <int, AnimationController>{};
  final _leavingBoard = <int>{};
  final _flights = <int, CampaignFlight>{};
  final _warps = <int, CampaignPencilWarp>{};
  final _pendingPortals = <Portal>{};
  late CampaignArt? _art = widget.initialArt;
  CampaignArt? _pencilDetail;
  int _requestedPencilDensity = 0;
  int _detailGeneration = 0;

  void _requestPencilDetail(Level level, BoardFrame frame, double pixelRatio) {
    // Decode the 288 px-per-cell pencil art straight to this screen's own
    // pixels per cell. The frame keeps that a multiple of 4 and the atlas is
    // laid out on a matching grid, so pencils draw 1:1, pixel for pixel,
    // like the web game's native render: no GPU shrinking, no mipmap blur.
    // Smaller screens also decode less, so memory drops with them.
    final density = math.min(288, (frame.pixelsPerUnit * pixelRatio).round());
    if (density == _requestedPencilDensity) return;
    _requestedPencilDensity = density;
    unawaited(_loadPencilDetail(level, density, ++_detailGeneration));
  }

  Future<void> _loadPencilDetail(
    Level level,
    int density,
    int generation,
  ) async {
    CampaignArt detail;
    try {
      detail = await CampaignArt.load(
        level.number,
        bundle: _art?.bundle,
        pencilDetail: true,
        decodeDensity: density,
      );
    } catch (error) {
      debugPrint('Pencil Out detail artwork for level ${level.number}: $error');
      return;
    }
    if (!mounted || generation != _detailGeneration) {
      detail.dispose();
      return;
    }
    final previous = _pencilDetail;
    setState(() => _pencilDetail = detail);
    if (previous != null) {
      SchedulerBinding.instance.addPostFrameCallback((_) => previous.dispose());
    }
  }

  /// Levels 1–2: the full-board pencil textures (and angry faces) as images.
  Map<String, ui.Image> _sprites = {};

  /// Face overlays are cropped to their pixels on load: where each crop sits
  /// in its full board texture (fractions of it).
  Map<String, Rect> _spriteCrops = {};

  /// Blinks and glances (`updateIdle`).
  final _idleEyes = IdleEyes();
  final _pencilFx = <int, PencilFx>{};
  final _blockFx = <int, ObstacleFx>{};
  late final Ticker _fxTicker = createTicker(_tickFx);

  /// The board's slide rumble: each slide pushes the board a little along
  /// its direction and leaves a fading friction grain while it drags.
  final _rumbles = <({double start, Offset dir, double slide})>[];
  final _rumble = ValueNotifier<Offset>(Offset.zero);
  final _rumbleClock = Stopwatch()..start();
  late final Ticker _rumbleTicker = createTicker(_tickRumble);
  final _slideTicks = <Timer>[];
  Duration _fxClock = Duration.zero;
  final _reserved = <Cell, int>{};
  Move? _pendingMove;
  Map<int, EscapeClip> _clips = {};
  int _loadingClips = 0;
  late final AnimationController _boardMotion;
  late final AnimationController _buttonPhase;
  late final AnimationController _hintNudge;
  late final List<AnimationController> _hudPress;
  final _hudHovered = [false, false, false];
  Timer? _hintIdle;
  bool _boardLeaving = false;
  bool _firstEntrance = true;
  final _watch = Stopwatch();
  late int _hints = _progress.hints;
  Move? _guidedMove;
  bool _showIntro = true;
  bool _paused = false;
  bool _complete = false;
  bool _rewardUnavailable = false;
  bool _foreground = true;
  late final AppLifecycleListener _lifecycle;
  BoardFrame? _frame;
  int _tapSession = 0;
  final _activePointers = <int>{};
  bool _multiTouch = false;

  void _endPointer(PointerEvent event) {
    _activePointers.remove(event.pointer);
    if (_activePointers.isEmpty) _multiTouch = false;
  }

  @override
  void initState() {
    super.initState();
    _idleEyes.start(
      active: () =>
          !_paused && _foreground && !_adPlaying && !_complete && !_failed,
      pencils: () => [
        for (final pencil in _puzzle.live.values)
          if (!_escaping.containsKey(pencil.id) && !_isDormant(pencil))
            pencil.id,
      ],
    );
    if (widget.music == null) _gameMusic.setEnabled(_music);
    _sounds.prepare();
    if (_art == null) _loadArtwork(widget.level);
    _buttonPhase = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 1600),
    )..repeat();
    _hintNudge = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 2400),
    );
    _heartLoss = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 550),
    );
    _hudIntro = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 700),
    );
    _restartNudge = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 1800),
    );
    _badgeRefill = AnimationController(
      vsync: this,
      value: 1,
      duration: const Duration(milliseconds: 700),
    );
    _boardOut = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 200),
    );
    _spawnOrder = _orderForSpawn(widget.level);
    _hudPress = List.generate(
      3,
      (_) => AnimationController(
        vsync: this,
        lowerBound: -1,
        upperBound: 1,
        value: 0,
        duration: const Duration(milliseconds: 150),
      ),
    );
    _boardMotion =
        AnimationController(vsync: this, duration: _introDuration(widget.level))
          ..addStatusListener((status) {
            if (status == AnimationStatus.completed && !_boardLeaving) {
              _syncMotion();
            }
          })
          ..addListener(_spawnTick)
          ..forward();
    _hudIntro.forward(from: 0);
    _lifecycle = AppLifecycleListener(
      onStateChange: (state) {
        setState(() => _foreground = state == AppLifecycleState.resumed);
        _syncMotion();
        _gameMusic.setForeground(_foreground && !_adPlaying);
        _sounds.setForeground(_foreground && !_adPlaying);
        _noteActivity();
        if (_foreground) {
          _buttonPhase.repeat();
        } else {
          _buttonPhase.stop();
        }
      },
    );
  }

  /// `DropInAnim.onLand`: each pencil taps onto the page with its own note.
  void _spawnTick() {
    if (_boardLeaving || _spawned >= _spawnOrder.length) return;
    final time =
        _boardMotion.value *
        _introDuration(_puzzle.level).inMilliseconds /
        1000;
    final gap = math.min(.06, .75 / _spawnOrder.length);
    while (_spawned < _spawnOrder.length && time >= .12 + _spawned * gap) {
      _sounds.spawn(_spawned, _spawnOrder.length);
      _spawned++;
    }
  }

  /// `showTipAt`: a short-lived bubble whose bottom centre touches [anchor].
  void _showTipAt(String key, Offset anchor, int milliseconds) {
    _tipTimer?.cancel();
    final id = ++_tipSerial;
    setState(() => _tip = (key: key, anchor: anchor, id: id));
    _tipTimer = Timer(Duration(milliseconds: milliseconds), () {
      if (mounted && _tip?.id == id) setState(() => _tip = null);
    });
  }

  /// Stuck on a one-use-portal board: the restart button keeps nudging.
  void _nudgeRestart() {
    if (_stuckNudge) return;
    setState(() => _stuckNudge = true);
    if (!MediaQuery.disableAnimationsOf(context)) _restartNudge.repeat();
  }

  void _checkStuck() {
    if (_complete ||
        _boardLeaving ||
        _leavingBoard.isNotEmpty ||
        _escaping.isNotEmpty ||
        _puzzle.won ||
        !_puzzle.stuck ||
        _puzzle.freeMoves.isNotEmpty) {
      return;
    }
    setState(() => _guidedMove = null);
    _sounds.fail();
    _nudgeRestart();
  }

  PencilFx _fx(int id) => _pencilFx.putIfAbsent(id, PencilFx.new);
  ObstacleFx _blockReaction(int id) =>
      _blockFx.putIfAbsent(id, WoodBlockFx.new);

  ObstacleFx _rubberReaction(int id) => _blockFx.putIfAbsent(id, RubberFx.new);

  void _kickFx() {
    if (_fxTicker.isActive) return;
    _fxClock = Duration.zero;
    _fxTicker.start();
  }

  void _tickFx(Duration elapsed) {
    final dt = ((elapsed - _fxClock).inMicroseconds / 1e6).clamp(0.0, .05);
    _fxClock = elapsed;
    var busy = false;
    for (final fx in _pencilFx.values) {
      fx.step(dt);
      busy |= fx.active;
    }
    for (final fx in _blockFx.values) {
      fx.step(dt);
      busy |= fx.active;
    }
    if (!busy) _fxTicker.stop();
  }

  FxSprite? _sprite(BoardFrame frame, String layer, Size size) {
    final detail = _pencilDetail;
    final detailedArea = detail?.bounds(layer);
    if (detail != null && detailedArea != null) {
      final center = size.center(Offset.zero);
      final world = detailedArea.world;
      final scale = frame.pixelsPerUnit;
      return FxSprite(
        detail.image,
        detailedArea.source,
        (center + world.topLeft * scale) &
            Size(world.width * scale, world.height * scale),
      );
    }
    final image = _sprites[layer];
    if (image != null) {
      final crop = _spriteCrops[layer];
      return FxSprite(
        image,
        Offset.zero & Size(image.width.toDouble(), image.height.toDouble()),
        crop == null
            ? Offset.zero & size
            : Rect.fromLTRB(
                crop.left * size.width,
                crop.top * size.height,
                crop.right * size.width,
                crop.bottom * size.height,
              ),
      );
    }
    final area = _art?.bounds(layer);
    if (area == null) return null;
    final center = size.center(Offset.zero);
    final ppu = frame.pixelsPerUnit;
    return FxSprite(
      _art!.image,
      area.source,
      Rect.fromLTRB(
        center.dx + area.world.left * ppu,
        center.dy + area.world.top * ppu,
        center.dx + area.world.right * ppu,
        center.dy + area.world.bottom * ppu,
      ),
    );
  }

  Future<(Map<String, ui.Image>, Map<String, Rect>)> _loadSprites(
    Level level,
  ) async {
    final prefix = level.number == 1 ? '' : 'level-${level.number}-';
    final out = <String, ui.Image>{};
    final crops = <String, Rect>{};
    for (final pencil in level.pencils) {
      for (final (key, name, face) in [
        ('pencil-${pencil.id}', '${prefix}pencil-${pencil.id}', false),
        ('angry-${pencil.id}', '${prefix}angry-pencil-${pencil.id}', true),
        ('blink-${pencil.id}', '${prefix}blink-pencil-${pencil.id}', true),
        ('center-${pencil.id}', '${prefix}center-pencil-${pencil.id}', true),
      ]) {
        try {
          final data = await rootBundle.load('$_textures/$name.png');
          final codec = await ui.instantiateImageCodec(
            data.buffer.asUint8List(data.offsetInBytes, data.lengthInBytes),
          );
          final image = (await codec.getNextFrame()).image;
          codec.dispose();
          if (!face) {
            out[key] = image;
            continue;
          }
          final cropped = await _cropToPixels(image);
          if (cropped != null) {
            out[key] = cropped.$1;
            crops[key] = cropped.$2;
          }
        } catch (_) {
          // A missing texture only loses that reaction.
        }
      }
    }
    return (out, crops);
  }

  /// A face overlay is a full board texture with only the face drawn: keep
  /// just its pixels (and where they sit, as fractions of the texture).
  static Future<(ui.Image, Rect)?> _cropToPixels(ui.Image image) async {
    final data = await image.toByteData();
    if (data == null) return (image, const Rect.fromLTRB(0, 0, 1, 1));
    final width = image.width, height = image.height;
    var left = width, top = height, right = -1, bottom = -1;
    for (var y = 0; y < height; y++) {
      final row = y * width * 4;
      for (var x = 0; x < width; x++) {
        if (data.getUint8(row + x * 4 + 3) == 0) continue;
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        bottom = y;
      }
    }
    if (right < 0) {
      image.dispose();
      return null;
    }
    final source = Rect.fromLTRB(
      left.toDouble(),
      top.toDouble(),
      right + 1.0,
      bottom + 1.0,
    );
    final recorder = ui.PictureRecorder();
    Canvas(
      recorder,
    ).drawImageRect(image, source, Offset.zero & source.size, Paint());
    final cropped = await recorder.endRecording().toImage(
      source.width.toInt(),
      source.height.toInt(),
    );
    image.dispose();
    return (
      cropped,
      Rect.fromLTRB(
        source.left / width,
        source.top / height,
        source.right / width,
        source.bottom / height,
      ),
    );
  }

  bool _isDormant(Pencil pencil) =>
      pencil.ghostFrom != null &&
      (_puzzle.live.containsKey(pencil.ghostFrom) ||
          _leavingBoard.contains(pencil.ghostFrom));

  void _wakeGhosts(int id) {
    for (final ghost in _puzzle.level.pencils) {
      if (ghost.ghostFrom != id || !_puzzle.live.containsKey(ghost.id)) {
        continue;
      }
      _sounds.ghostActivate();
      _fx(ghost.id).jiggle(.13);
      _kickFx();
      _ghostWake[ghost.id]?.dispose();
      final wake = AnimationController(
        vsync: this,
        duration: const Duration(milliseconds: 350),
      );
      setState(() => _ghostWake[ghost.id] = wake);
      wake.forward().whenComplete(() {
        if (!mounted || _ghostWake[ghost.id] != wake) return;
        setState(() => _ghostWake.remove(ghost.id));
        wake.dispose();
      });
    }
  }

  Future<void> _loadArtwork(Level source) async {
    final level = source.number;
    final generation = ++_loadingClips;
    if (!source.usePrototype) {
      final art = await CampaignArt.load(level);
      if (!mounted || generation != _loadingClips) {
        art.dispose();
        return;
      }
      setState(() => _art = art);
      return;
    }
    final clips = await widget.escapeLibrary.loadLevel(source);
    if (!mounted || generation != _loadingClips) {
      for (final clip in clips.values) {
        clip.dispose();
      }
      return;
    }
    setState(() => _clips = clips);
    final (sprites, crops) = await _loadSprites(source);
    if (!mounted || generation != _loadingClips) {
      for (final image in sprites.values) {
        image.dispose();
      }
      return;
    }
    setState(() {
      _sprites = sprites;
      _spriteCrops = crops;
    });
  }

  void _clearClips() {
    for (final clip in _clips.values) {
      clip.dispose();
    }
    _clips = {};
    _art?.dispose();
    _art = null;
    final detail = _pencilDetail;
    _pencilDetail = null;
    _requestedPencilDensity = 0;
    _detailGeneration++;
    final sprites = _sprites;
    _sprites = {};
    // Painted this frame still; freed once it is gone.
    SchedulerBinding.instance.addPostFrameCallback((_) {
      detail?.dispose();
      for (final image in sprites.values) {
        image.dispose();
      }
    });
  }

  void _prepareWarp(int id, CampaignFlight flight) {
    final art = _pencilDetail ?? _art;
    final pencil = flight.pencil;
    final bends =
        pencil.cells.map((cell) => cell.x).toSet().length > 1 &&
        pencil.cells.map((cell) => cell.y).toSet().length > 1;
    if (art == null || !(bends || flight.routed)) return;
    final texture = art.texture('pencil-$id');
    if (texture == null) return;
    _warps[id] = CampaignPencilWarp(
      flight: flight,
      level: _puzzle.level,
      image: texture.image,
      world: texture.world,
      // Texture pixels per board unit as decoded (the atlas may be decoded
      // below its baked density).
      sourceScale: art.decodedDensity,
    );
  }

  void _clearWarps() {
    for (final warp in _warps.values) {
      warp.dispose();
    }
    _warps.clear();
  }

  void _noteActivity() {
    _hintIdle?.cancel();
    _hintNudge
      ..stop()
      ..value = 0;
    if (!_foreground || _paused || _complete || _puzzle.won) return;
    _hintIdle = Timer(const Duration(seconds: 5), _checkHintIdle);
  }

  void _checkHintIdle() {
    if (!mounted || !_foreground || _paused || _complete || _puzzle.won) return;
    if (_guidedMove != null ||
        _puzzle.stuck ||
        _adPlaying ||
        (_showIntro && _puzzle.level.number == 1)) {
      return;
    }
    if (_escaping.isEmpty) {
      if (!MediaQuery.disableAnimationsOf(context)) _hintNudge.repeat();
    } else {
      _hintIdle = Timer(const Duration(milliseconds: 100), _checkHintIdle);
    }
  }

  void _hoverHud(int button, bool hovered) {
    _hudHovered[button] = hovered;
    if (_hudPress[button].value >= 0) _pressHud(button, false);
  }

  void _pressHud(int button, bool pressed) {
    final value = pressed
        ? -1.0
        : _hudHovered[button]
        ? 1.0
        : 0.0;
    _hudPress[button].animateTo(value, curve: const Cubic(.3, 1.8, .5, 1));
  }

  void _syncMotion() {
    if (_paused ||
        !_foreground ||
        _complete ||
        _adPlaying ||
        _rewardUnavailable) {
      _watch.stop();
      if (!_boardLeaving) _boardMotion.stop();
      for (final animation in _escaping.values) {
        animation.stop();
      }
      return;
    }
    if (!_boardLeaving && _boardMotion.isCompleted && !_puzzle.won) {
      _watch.start();
    }
    if (!_boardLeaving && !_boardMotion.isCompleted) _boardMotion.forward();
    // A copy: forwarding a finished animation completes it at once, and its
    // status listener removes it from [_escaping].
    for (final animation in _escaping.values.toList()) {
      animation.forward();
    }
  }

  void _saveProgress() {
    _progress
      ..hints = _hints
      ..sound = _sound
      ..music = _music
      ..haptics = _haptics
      ..language = _strings.code;
    unawaited(_progress.save());
  }

  void _toggleHaptics() {
    setState(() => _haptics = !_haptics);
    _sounds
      ..haptics = _haptics
      ..uiSelect(_haptics);
    // A tick to show it is on.
    if (_haptics) _sounds.feel(Haptic.light);
    _saveProgress();
  }

  void _toggleSound() {
    setState(() => _sound = !_sound);
    _sounds.enabled = _sound;
    // Switching sound off still answers with a tick.
    _sound ? _sounds.uiSelect() : _sounds.feel(Haptic.selection);
    _saveProgress();
  }

  void _toggleMusic() {
    setState(() => _music = !_music);
    _gameMusic.setEnabled(_music);
    _sounds.uiSelect(_music);
    _saveProgress();
  }

  void _changeLanguage(String code) {
    setState(() => _strings = _strings.select(code));
    _saveProgress();
  }

  /// `loadLevel(…, 'restart')`: a board still on screen shrinks away over
  /// 0.2 s first; after a win it is already gone (Replay pops the HUD in).
  void _restart({bool click = true}) {
    if (_restarting) return;
    if (click) _sounds.click();
    final level = _puzzle.level;
    if (_complete || _boardLeaving) {
      _startLevel(level, hudIntro: _complete);
      return;
    }
    _failTimer?.cancel();
    setState(() {
      _restarting = true;
      _paused = false;
      _failed = false;
      _rewardUnavailable = false;
      _guidedMove = null;
      _showIntro = false;
      _tip = null;
    });
    _syncMotion();
    _boardOut.forward(from: 0).whenComplete(() {
      if (mounted && identical(level, _puzzle.level)) {
        _startLevel(level, hudIntro: false);
      }
    });
  }

  void _startLevel(Level level, {bool hudIntro = true}) {
    _failTimer?.cancel();
    _stopSlideFeedback();
    _idleEyes.reset();
    _tipTimer?.cancel();
    for (final wake in _ghostWake.values) {
      wake.dispose();
    }
    _ghostWake.clear();
    _pencilFx.clear();
    _blockFx.clear();
    _fxTicker.stop();
    _restartNudge
      ..stop()
      ..value = 0;
    _heartLoss.value = 0;
    _boardOut.value = 0;
    _spawnOrder = _orderForSpawn(level);
    _spawned = 0;
    if (hudIntro) _hudIntro.forward(from: 0);
    if (level.number != _puzzle.level.number) {
      _clearClips();
      _loadArtwork(level);
    }
    for (final animation in _escaping.values) {
      animation.dispose();
    }
    setState(() {
      _escaping.clear();
      _flights.clear();
      _clearWarps();
      _pendingPortals.clear();
      _reserved.clear();
      _pendingMove = null;
      _leavingBoard.clear();
      _boardLeaving = false;
      _firstEntrance = false;
      _boardMotion
        ..duration = _introDuration(level)
        ..forward(from: 0);
      _puzzle = Puzzle(level);
      _tapSession++;
      _frame = null;
      _showIntro = true;
      _guidedMove = null;
      _complete = false;
      _rewardUnavailable = false;
      _paused = false;
      _failed = false;
      _restarting = false;
      _stuckNudge = false;
      _combo = 0;
      _bumpedThisLevel = false;
      _shownHearts = 3;
      _lostHeart = null;
      _tip = null;
      _watch
        ..stop()
        ..reset();
    });
    _progress.level = level.number;
    _saveProgress();
    _noteActivity();
  }

  int get _unlockedLevel => widget.campaign.isEmpty
      ? _puzzle.level.number
      : _progress.unlockedLevel(widget.campaign.length);

  /// From the completion screen's level list.
  void _playLevel(int number) {
    if (number < 1 || number > _unlockedLevel) return;
    _startLevel(
      widget.campaign.isEmpty ? _puzzle.level : widget.campaign[number - 1],
    );
  }

  double get _clockSeconds => _rumbleClock.elapsedMicroseconds / 1e6;

  /// Friction feedback for a pencil that slides off: the board rumble and
  /// soft haptic ticks as it passes each cell, fading as it leaves.
  void _slideFeedback(MemberMove member, CampaignFlight timing) {
    final direction = Offset(
      member.direction.dx.toDouble(),
      member.direction.dy * math.cos(27 * math.pi / 180),
    );
    final dir = direction / direction.distance;
    if (!MediaQuery.disableAnimationsOf(context)) {
      _rumbles.add((
        start: _clockSeconds,
        dir: dir,
        slide: timing.hopTime.clamp(.2, .6),
      ));
      if (!_rumbleTicker.isActive) _rumbleTicker.start();
    }
    _sounds.hapticTick(.6);
    for (final (index, time) in timing.slideTicks.indexed) {
      late final Timer tick;
      tick = Timer(Duration(microseconds: (time * 1e6).round()), () {
        _slideTicks.remove(tick);
        if (mounted && !_paused && _foreground) {
          _sounds.hapticTick(math.max(.18, .48 - index * .06));
        }
      });
      _slideTicks.add(tick);
    }
  }

  void _tickRumble(Duration _) {
    final now = _clockSeconds;
    _rumbles.removeWhere((r) => now - r.start > math.max(r.slide, .5));
    var offset = Offset.zero;
    for (final r in _rumbles) {
      final t = now - r.start;
      final across = Offset(-r.dir.dy, r.dir.dx);
      // The push: a damped spring along the slide (peaks ~1.3 px at 40 ms).
      final push = 1.8 * math.exp(-t / .09) * math.sin(2 * math.pi * 6 * t);
      // The drag: a fine grain that fades out as the pencil leaves.
      final fade = math.pow((1 - t / r.slide).clamp(0.0, 1.0), 2).toDouble();
      final grain =
          r.dir * (.45 * fade * math.sin(2 * math.pi * 37 * t)) +
          across * (.3 * fade * math.sin(2 * math.pi * 29 * t + 1.3));
      offset += r.dir * push + grain;
    }
    if (offset.distance > 3) offset = offset / offset.distance * 3;
    _rumble.value = offset;
    if (_rumbles.isEmpty) {
      _rumbleTicker.stop();
      _rumble.value = Offset.zero;
    }
  }

  void _stopSlideFeedback() {
    for (final tick in _slideTicks) {
      tick.cancel();
    }
    _slideTicks.clear();
    _rumbles.clear();
    _rumbleTicker.stop();
    _rumble.value = Offset.zero;
  }

  void _pause(bool paused, {bool click = true}) {
    if (_paused == paused) return;
    if (click) _sounds.click();
    setState(() => _paused = paused);
    _noteActivity();
    _syncMotion();
  }

  Future<void> _showHint() async {
    _noteActivity();
    // One hint at a time: while one shows (or an ad plays), presses do nothing.
    if (_paused ||
        _boardLeaving ||
        _complete ||
        !_foreground ||
        _restarting ||
        _adPlaying ||
        _failed ||
        _puzzle.lost ||
        !_boardMotion.isCompleted ||
        _guidedMove != null ||
        _puzzle.won) {
      return;
    }
    if (_hints <= 0) {
      _sounds.click();
      await _refillHints();
      return;
    }
    if (_puzzle.stuck) {
      // No move can win any more: the honest hint is "restart", free of charge.
      _sounds.click();
      _nudgeRestart();
      return;
    }
    final move = _puzzle.hint();
    if (move == null) return;
    setState(() {
      _hints--;
      _guidedMove = move;
    });
    _sounds.hint();
    _saveProgress();
  }

  /// The balance is 0: a rewarded break, then exactly five hints.
  Future<void> _refillHints() async {
    void suspend(bool playing) {
      setState(() => _adPlaying = playing);
      _gameMusic.setForeground(_foreground && !playing);
      _sounds.setForeground(_foreground && !playing);
      _syncMotion();
    }

    final result = await _rewards.show(onStart: () => suspend(true));
    if (!mounted) return;
    if (_adPlaying) suspend(false);
    switch (result) {
      case RewardResult.rewarded:
        setState(() => _hints += 5);
        _badgeRefill.forward(from: 0);
        _sounds.hint();
        _saveProgress();
      case RewardResult.unavailable:
        setState(() => _rewardUnavailable = true);
        _syncMotion();
      case RewardResult.declined:
        break;
    }
  }

  Level? get _nextLevel {
    final current = _puzzle.level.number;
    if (widget.campaign.isNotEmpty) {
      return current < widget.campaign.length ? widget.campaign[current] : null;
    }
    return current == widget.level.number ? widget.nextLevel : null;
  }

  void _pick(BoardFrame frame, Offset position) {
    if (_puzzle.level.usePrototype) {
      for (final pencil in _puzzle.live.values.toList().reversed) {
        if (_hitRect(frame, pencil).contains(position)) {
          _tap(pencil);
          return;
        }
      }
      return;
    }
    final point = frame.boardPoint(_puzzle.level, position);
    final x = point.x.round();
    final y = point.y.round();
    final occupied = {
      for (final block in _puzzle.level.woodBlocks)
        for (final cell in block.cells) cell: null,
      for (final pencil in _puzzle.live.values)
        for (final cell in pencil.cells) cell: pencil,
    };
    final chosen = (x: x, y: y);
    Pencil? pencil = occupied[chosen];
    if (!occupied.containsKey(chosen)) {
      var best = .8 * .8;
      for (var dy = -1; dy <= 1; dy++) {
        for (var dx = -1; dx <= 1; dx++) {
          final cell = (x: x + dx, y: y + dy);
          if (!occupied.containsKey(cell)) continue;
          final rx = cell.x - point.x;
          final ry = cell.y - point.y;
          final distance = rx * rx + ry * ry;
          if (distance < best) {
            best = distance;
            pencil = occupied[cell];
          }
        }
      }
    }
    if (pencil == null) {
      // A direct tap on a wooden block only gives it a faint press
      // (`pokeRubber`); it can't be selected, moved or removed.
      if (occupied.containsKey(chosen) &&
          _boardMotion.isCompleted &&
          !_paused &&
          !_restarting &&
          !_complete) {
        for (final block in _puzzle.level.woodBlocks) {
          if (block.cells.contains(chosen)) {
            _blockReaction(block.id).bump(0, 0, soft: true);
            _kickFx();
          }
        }
        _sounds.click();
      }
      return;
    }
    _tap(pencil, _puzzle.tipFor(pencil.id, x: point.x, y: point.y));
    return;
  }

  void _tap(Pencil pencil, [Tip tip = Tip.head]) {
    if (_paused ||
        !_boardMotion.isCompleted ||
        _restarting ||
        _adPlaying ||
        _complete ||
        !_foreground ||
        !_puzzle.live.containsKey(pencil.id) ||
        _escaping.containsKey(pencil.id) ||
        _puzzle.lost ||
        (_puzzle.level.usePrototype ? _clips.isEmpty : _art == null)) {
      return;
    }
    if (_puzzle.live.containsKey(pencil.ghostFrom) ||
        _leavingBoard.contains(pencil.ghostFrom)) {
      // A ghost whose pencil is still here only wobbles.
      _fx(pencil.id).jiggle(.045);
      _kickFx();
      return;
    }
    final move = (id: pencil.id, tip: tip);
    final checked = _puzzle.check(move)!;
    final swept = <Cell>{
      for (final member in checked.members) ...[
        ..._puzzle.live[member.id]!.cells,
        ...member.route.take(member.freeSteps),
      ],
    };
    if (swept.any(_reserved.containsKey)) {
      _pendingMove = move;
      return;
    }
    final group = {
      for (final member in checked.members) member.id: _puzzle.live[member.id]!,
    };
    final prompt = _showIntro ? _teaching(_puzzle.level) : null;
    // A soft squish under the finger.
    for (final id in group.keys) {
      _fx(id).jiggle(.07);
    }
    _kickFx();
    final result = _puzzle.tap(move);
    if (prompt != null && result.outcome != TapOutcome.ignored) {
      _progress.tutorials.add(prompt.key);
      _saveProgress();
    }
    if (result.outcome != TapOutcome.escaped) {
      if (result.outcome == TapOutcome.blocked) {
        _combo = 0;
        _bump(result.check!, group);
        setState(() {
          _showIntro = false;
          _guidedMove = null;
        });
      }
      return;
    }

    if (_puzzle.won) _watch.stop();
    final combo = _combo++;
    if (!result.check!.members.any((member) => member.transit != null)) {
      _sounds.escape(combo, group[result.check!.members.first.id]!.color);
    }
    final closing = result.closed.isNotEmpty;
    for (final cell in swept) {
      _reserved[cell] = (_reserved[cell] ?? 0) + 1;
    }
    var pending = result.check!.members.length;
    void release(int id) {
      if (!_leavingBoard.remove(id)) return;
      _wakeGhosts(id);
      if (--pending == 0) {
        for (final cell in swept) {
          final n = _reserved[cell]! - 1;
          if (n == 0) {
            _reserved.remove(cell);
          } else {
            _reserved[cell] = n;
          }
        }
        final wait = _pendingMove;
        _pendingMove = null;
        if (wait != null) {
          final queued = _puzzle.live[wait.id];
          if (queued != null) _tap(queued, wait.tip);
        }
        _checkStuck();
      }
      _finishIfCleared();
    }

    setState(() {
      _showIntro = false;
      _guidedMove = null;
      _pendingPortals.addAll(result.closed);
      for (final member in result.check!.members) {
        final id = member.id;
        final clip = member.transits.isEmpty && member.bounces.isEmpty
            ? _clips[id]
            : null;
        final flight = clip == null
            ? CampaignFlight(
                group[id]!,
                member,
                _puzzle.level,
                viewportReach: _frame?.viewportReach ?? 14,
              )
            : null;
        final span = clip?.duration ?? flight!.duration;
        final leave = clip?.leaveTime ?? flight!.leaveTime;
        final animation = AnimationController(
          vsync: this,
          duration: Duration(milliseconds: (span * 1000).ceil()),
        );
        _escaping[id] = animation;
        _leavingBoard.add(id);
        if (flight != null) {
          _flights[id] = flight;
          _prepareWarp(id, flight);
        }
        final transit = member.transit;
        final timing =
            flight ?? CampaignFlight(group[id]!, member, _puzzle.level);
        if (member == result.check!.members.first) {
          _slideFeedback(member, timing);
        }
        final passages = timing.legs.where((l) => l.portal != null).toList();
        var passage = 0;
        var lastSound = -1.0;
        void cue(double time, void Function() play) {
          if (time - lastSound >= .06) {
            play();
            lastSound = time;
          }
        }

        var hopped = false;
        var intake = false;
        final turns = [...?flight?.bounceTimes];
        var turnIndex = 0;
        animation.addListener(() {
          final time = animation.value * span;
          while (turns.isNotEmpty && time >= turns.first.time) {
            final turn = turns.removeAt(0);
            final hit = member.bounces[turnIndex++];
            _rubberReaction(turn.rubber).bump(hit.outgoing.dx, hit.outgoing.dy);
            _kickFx();
            cue(time, _sounds.bounce);
          }
          if (transit == null && !hopped && time >= timing.hopTime) {
            hopped = true;
            _sounds.poof();
          }
          while (passage < passages.length) {
            final leg = passages[passage];
            final transit = leg.portal!;
            if (time < leg.end) break;
            if (!intake) {
              intake = true;
              cue(time, _sounds.portalIn);
            }
            if (time < leg.end + CampaignFlight.intake) break;
            cue(time, _sounds.portalOut);
            intake = false;
            passage++;
            if (passages
                .skip(passage)
                .any(
                  (l) =>
                      l.portal!.entrance == transit.entrance ||
                      l.portal!.exit == transit.entrance,
                )) {
              continue;
            }
            final frame = _frame;
            if (closing &&
                frame != null &&
                !_progress.tutorials.contains('holeTipSeen')) {
              _progress.tutorials.add('holeTipSeen');
              _saveProgress();
              _showTipAt(
                'tipHoleClosed',
                frame.cellCenter(_puzzle.level, transit.exit) -
                    Offset(0, 16 + frame.pixelsPerUnit * .14),
                2600,
              );
            }
            setState(
              () => _pendingPortals.removeWhere(
                (portal) =>
                    portal.entrance == transit.entrance ||
                    portal.exit == transit.entrance,
              ),
            );
          }
          if (time >= leave) release(id);
        });
        animation.addStatusListener((status) {
          if (status != AnimationStatus.completed) return;
          release(id);
          setState(() {
            _warps.remove(id)?.dispose();
            _flights.remove(id);
            _escaping.remove(id)?.dispose();
          });
        });
      }
    });
    _syncMotion();
  }

  void _bump(MoveCheck checked, Map<int, Pencil> group) {
    final blocked = checked.members.where((member) => !member.free).toList();
    final reach = blocked.map((member) => member.freeSteps).reduce(math.min);
    final target = blocked
        .map(
          (member) =>
              member.freeSteps +
              (member.blocker != null && member.blocker! >= 1000 ? .12 : .24),
        )
        .reduce(math.min);
    final lostNow = _puzzle.lost;
    var done = 0;
    setState(() {
      for (final (index, member) in checked.members.indexed) {
        final id = member.id;
        final bounce = CampaignFlight(
          group[id]!,
          member,
          _puzzle.level,
          bumpTarget: target,
        );
        _flights[id] = bounce;
        _prepareWarp(id, bounce);
        final animation = AnimationController(
          vsync: this,
          duration: Duration(milliseconds: (bounce.duration * 1000).ceil()),
        );
        _escaping[id] = animation;
        if (index == 0) {
          final contacts = member.transit == null
              ? const <({double time, int rubber})>[]
              : bounce.bounceTimes;
          var contact = 0;
          var previous = -1.0;
          var hit = false;
          animation.addListener(() {
            final elapsed = animation.value * bounce.duration;
            while (contact < contacts.length &&
                elapsed >= contacts[contact].time) {
              final turn = member.bounces[contact++];
              _rubberReaction(
                turn.rubber.id,
              ).bump(turn.outgoing.dx, turn.outgoing.dy);
              _kickFx();
              if (elapsed - previous > .06 &&
                  bounce.impactTime - elapsed > .06) {
                _sounds.bounce();
                previous = elapsed;
              }
            }
            if (hit || elapsed < bounce.impactTime) {
              return;
            }
            hit = true;
            _impact(
              checked,
              group,
              blocked.where((member) => member.freeSteps == reach),
              target,
              lostNow,
            );
          });
        }
        animation.addStatusListener((status) {
          if (status != AnimationStatus.completed) return;
          setState(() {
            _warps.remove(id)?.dispose();
            _flights.remove(id);
            _escaping.remove(id)?.dispose();
          });
          if (++done == checked.members.length) {
            if (lostNow) {
              _fail();
            } else {
              _checkStuck();
            }
          }
        });
      }
    });
    _syncMotion();
  }

  /// `BumpAnim.onImpact`: one failed move, one heart, however many moved.
  void _impact(
    MoveCheck checked,
    Map<int, Pencil> group,
    Iterable<MemberMove> contacts,
    double target,
    bool lostNow,
  ) {
    final level = _puzzle.level;
    _sounds
      ..bump(group[checked.members.first.id]!.color)
      ..heartLost();
    // The knock, then the heart going (out of hearts: the fail buzz instead).
    if (!lostNow) {
      Timer(const Duration(milliseconds: 160), () {
        if (mounted) _sounds.feel(Haptic.warning);
      });
    }
    setState(() {
      _shownHearts = _puzzle.hearts;
      _lostHeart = _puzzle.hearts;
    });
    _heartLoss.forward(from: 0);
    final frame = _frame;
    Offset? impactPoint;
    for (final member in contacts) {
      final blocker = member.blocker;
      final hit = member.blockerCell;
      if (blocker != null &&
          (blocker >= 1000 || !_escaping.containsKey(blocker))) {
        // `hitBlocker`: react at the contact, not with the whole body.
        _sounds.wobble();
        final dir =
            member.bounces
                .where((b) => b.step <= (member.collisionIndex ?? 0))
                .lastOrNull
                ?.outgoing ??
            member.direction;
        if (blocker >= 1000) {
          _blockReaction(blocker).bump(dir.dx, dir.dy);
        } else if (hit != null) {
          _fx(blocker).hit(hit.x - dir.dx * .33, hit.y - dir.dy * .33, dir);
        }
        _kickFx();
      }
      final pencil = group[member.id]!;
      final tip = member.tip == Tip.head
          ? pencil.cells.last
          : pencil.cells.first;
      if (frame == null) continue;
      impactPoint ??=
          frame.cellCenter(level, tip) +
          frame.project(
            member.direction.dx * target,
            member.direction.dy * target,
          );
      final cell = member.blockerCell;
      if ((member.transit?.blockedAtExit ?? false) && cell != null) {
        _showTipAt(
          'tipHoleBlocked',
          frame.cellCenter(level, cell) -
              Offset(0, 12 + frame.pixelsPerUnit * .25),
          1800,
        );
      }
    }
    if (!_bumpedThisLevel &&
        level.number <= 6 &&
        !lostNow &&
        impactPoint != null) {
      // Pinned right over the collision: the nose touching the blocker.
      _showTipAt('oops', impactPoint - const Offset(0, 22), 2200);
    }
    _bumpedThisLevel = true;
  }

  /// Out of hearts: the jingle now, the card 0.3 s later.
  void _fail() {
    _sounds.fail();
    if (_sound) _gameMusic.duck(depth: .2, hold: 1.8);
    setState(() => _guidedMove = null);
    _failTimer?.cancel();
    _failTimer = Timer(const Duration(milliseconds: 300), () {
      if (mounted && _puzzle.lost) setState(() => _failed = true);
    });
  }

  Future<void> _finishIfCleared() async {
    if (!_puzzle.won || _leavingBoard.isNotEmpty || _boardLeaving) return;
    final puzzle = _puzzle;
    _watch.stop();
    _sounds.boardAway();
    setState(() => _boardLeaving = true);
    _boardMotion.duration = const Duration(milliseconds: 300);
    try {
      await _boardMotion.forward(from: 0).orCancel;
    } on TickerCanceled {
      return;
    }
    if (mounted && identical(puzzle, _puzzle)) {
      _progress.level = _nextLevel?.number ?? puzzle.level.number;
      if (_sound) _gameMusic.duck(depth: .25, hold: 1.6);
      _sounds
        ..complete()
        ..popper();
      setState(() {
        _complete = true;
        final previous = _bestStars[puzzle.level.number];
        _newBest = previous != null && puzzle.stars > previous;
        _bestStars[puzzle.level.number] = math.max(previous ?? 0, puzzle.stars);
        final previousCheer = _lastCheer;
        final pick = 1 + _cheers.nextInt(previousCheer == null ? 12 : 11);
        _lastCheer = previousCheer != null && pick >= previousCheer
            ? pick + 1
            : pick;
      });
      _saveProgress();
    }
  }

  @override
  void dispose() {
    _idleEyes.dispose();
    for (final tick in _slideTicks) {
      tick.cancel();
    }
    _rumbleTicker.dispose();
    _rumble.dispose();
    _hintIdle?.cancel();
    _failTimer?.cancel();
    _tipTimer?.cancel();
    for (final wake in _ghostWake.values) {
      wake.dispose();
    }
    _heartLoss.dispose();
    _hudIntro.dispose();
    _restartNudge.dispose();
    _badgeRefill.dispose();
    _boardOut.dispose();
    _hintNudge.dispose();
    for (final controller in _hudPress) {
      controller.dispose();
    }
    _buttonPhase.dispose();
    _boardMotion.dispose();
    _fxTicker.dispose();
    _clearWarps();
    _clearClips();
    if (widget.music == null) _gameMusic.dispose();
    _lifecycle.dispose();
    for (final animation in _escaping.values) {
      animation.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final level = _puzzle.level;
    final text = _strings.text;
    final safe = MediaQuery.paddingOf(context);
    final spawnOrder = _spawnOrder;
    return LayoutBuilder(
      builder: (context, constraints) {
        final size = constraints.biggest;
        final pixelRatio = MediaQuery.devicePixelRatioOf(context);
        final frame = BoardFrame(
          level,
          size,
          safe,
          devicePixelRatio: pixelRatio,
        );
        _frame = frame;
        if (!level.usePrototype) _requestPencilDetail(level, frame, pixelRatio);
        final boardArt = _art;
        final compact = size.width <= 420;
        final teaching = _showIntro ? _teaching(level) : null;
        final guide = _guidedMove ?? teaching?.move;
        final controls = _HudLayout(size, safe);
        final canTapBoard =
            !_paused &&
            !_restarting &&
            !_boardLeaving &&
            !_complete &&
            !_failed &&
            !_adPlaying &&
            !_rewardUnavailable &&
            _foreground;
        return ButtonDotPhase(
          phase: _buttonPhase,
          child: Listener(
            onPointerDown: (event) {
              _activePointers.add(event.pointer);
              _multiTouch = _multiTouch || _activePointers.length > 1;
              _sounds.unlock();
              _noteActivity();
            },
            onPointerUp: _endPointer,
            onPointerCancel: _endPointer,
            child: ClipRect(
              child: Stack(
                fit: StackFit.expand,
                children: [
                  const ColoredBox(color: Color(0xffefbf92)),
                  RepaintBoundary(
                    child: Image.asset(
                      deskAsset(level, size),
                      fit: BoxFit.cover,
                      filterQuality: FilterQuality.medium,
                    ),
                  ),
                  BoardTapRegion(
                    key: ValueKey(_tapSession),
                    enabled: canTapBoard,
                    canTap: () => !_multiTouch,
                    onTap: (point) => _pick(frame, point - _rumble.value),
                    child: AnimatedBuilder(
                      animation: _boardOut,
                      builder: (context, child) {
                        // LevelTransitionAnim 'out': 1 − easeInQuad.
                        final u = _boardOut.value;
                        if (u == 0) return child!;
                        final center = frame.textureRect.center;
                        return Transform(
                          transform: Matrix4.identity()
                            ..translateByDouble(center.dx, center.dy, 0, 1)
                            ..scaleByDouble(
                              math.max(.001, 1 - u * u),
                              math.max(.001, 1 - u * u),
                              1,
                              1,
                            )
                            ..translateByDouble(-center.dx, -center.dy, 0, 1),
                          child: child,
                        );
                      },
                      child: ValueListenableBuilder<Offset>(
                        // The slide rumble moves the board and its pieces.
                        valueListenable: _rumble,
                        builder: (context, offset, child) =>
                            offset == Offset.zero
                            ? child!
                            : Transform.translate(offset: offset, child: child),
                        child: Stack(
                          fit: StackFit.expand,
                          children: [
                            Positioned.fromRect(
                              rect: frame.textureRect,
                              child: AnimatedBuilder(
                                animation: _boardMotion,
                                child: RepaintBoundary(
                                  child: level.usePrototype
                                      ? Image.asset(
                                          '$_textures/board.png',
                                          fit: BoxFit.fill,
                                        )
                                      : boardArt != null
                                      ? CampaignLayer(
                                          art: boardArt,
                                          detail: _pencilDetail,
                                          frame: frame,
                                          layers: [
                                            'board',
                                            for (final (index, portal)
                                                in level.portals.indexed)
                                              'portal-$index-${_puzzle.openPortals.contains(portal) || _pendingPortals.contains(portal) ? 'open' : 'closed'}',
                                          ],
                                        )
                                      : const SizedBox.expand(),
                                ),
                                builder: (context, child) {
                                  return Transform.scale(
                                    scale: _paperScale(),
                                    child: child,
                                  );
                                },
                              ),
                            ),
                            if (boardArt != null)
                              for (final rubber in level.mirrors)
                                Positioned.fromRect(
                                  rect: frame.textureRect,
                                  child: IgnorePointer(
                                    child: CustomPaint(
                                      painter: _ObstaclePainter(
                                        art:
                                            _pencilDetail?.hasLayer(
                                                  'bounce-${rubber.id}',
                                                ) ??
                                                false
                                            ? _pencilDetail!
                                            : boardArt,
                                        frame: frame,
                                        level: level,
                                        cells: [rubber.cell],
                                        layer: 'bounce-${rubber.id}',
                                        fx: _rubberReaction(rubber.id),
                                        motion: _boardMotion,
                                        paperScale: _paperScale,
                                        popIn: () => _boardLeaving
                                            ? 1
                                            : obstaclePopIn(
                                                _boardMotion.value *
                                                    _introDuration(
                                                      level,
                                                    ).inMilliseconds /
                                                    1000,
                                                .1,
                                              ),
                                      ),
                                    ),
                                  ),
                                ),
                            for (final entry in _escaping.entries)
                              Positioned.fromRect(
                                rect: frame.textureRect,
                                child: IgnorePointer(
                                  child: AnimatedBuilder(
                                    animation: Listenable.merge([
                                      entry.value,
                                      _boardMotion,
                                    ]),
                                    builder: (context, child) {
                                      final flight = _flights[entry.key];
                                      final clip = flight == null
                                          ? _clips[entry.key]
                                          : null;
                                      return Transform.scale(
                                        scale: _paperScale(),
                                        child: CustomPaint(
                                          painter: clip != null
                                              ? PencilTrailPainter(
                                                  frame,
                                                  clip,
                                                  entry.key,
                                                  clip.timeAt(
                                                    entry.value.value,
                                                  ),
                                                )
                                              : flight == null
                                              ? null
                                              : CampaignFlightTrail(
                                                  frame,
                                                  level,
                                                  flight,
                                                  flight.duration *
                                                      entry.value.value,
                                                  widget.escapeLibrary.graphite,
                                                ),
                                        ),
                                      );
                                    },
                                  ),
                                ),
                              ),
                            for (final pencil in level.pencils)
                              if (_puzzle.live.containsKey(pencil.id) ||
                                  _escaping.containsKey(pencil.id))
                                Positioned.fromRect(
                                  key: ValueKey('pencil-art-${pencil.id}'),
                                  rect: frame.textureRect,
                                  child: _PencilLayer(
                                    artwork: _FxArtwork(
                                      eyes: _idleEyes,
                                      pencil: pencil.id,
                                      lookup: (layer, size) =>
                                          _sprite(frame, layer, size),
                                      fx: _fx(pencil.id),
                                      ready: level.usePrototype
                                          ? _sprites.isNotEmpty ||
                                                _pencilDetail != null
                                          : _art != null ||
                                                _pencilDetail != null,
                                      waking: _ghostWake.containsKey(pencil.id),
                                      painter: () => PencilFxPainter(
                                        fx: _fx(pencil.id),
                                        lookup: (layer, size) =>
                                            _sprite(frame, layer, size),
                                        layer: _isDormant(pencil)
                                            ? 'ghost-${pencil.id}'
                                            : 'pencil-${pencil.id}',
                                        angryLayer: 'angry-${pencil.id}',
                                        frame: frame,
                                        level: level,
                                        pencil: pencil,
                                        origin: frame.textureRect.topLeft,
                                        wake: _ghostWake[pencil.id],
                                        ghostLayer: 'ghost-${pencil.id}',
                                      ),
                                      child: level.usePrototype
                                          ? Image.asset(
                                              '$_textures/${level.number == 1 ? '' : 'level-${level.number}-'}pencil-${pencil.id}.png',
                                              fit: BoxFit.fill,
                                            )
                                          : const SizedBox.expand(),
                                    ),
                                    flight: _flights[pencil.id],
                                    warp: _warps[pencil.id],
                                    animation: _escaping[pencil.id],
                                    clip: _flights[pencil.id] == null
                                        ? _clips[pencil.id]
                                        : null,
                                    entrance: _boardMotion,
                                    entranceDelay:
                                        .12 +
                                        spawnOrder.indexOf(pencil) *
                                            math.min(
                                              .06,
                                              .75 / spawnOrder.length,
                                            ),
                                    boardLeaving: _boardLeaving,
                                    boardEntranceDuration: _firstEntrance
                                        ? .60
                                        : .45,
                                    frame: frame,
                                    level: level,
                                    pencil: pencil,
                                  ),
                                ),
                            if (boardArt != null)
                              for (final pencil in level.pencils)
                                if ((pencil.partner ?? -1) > pencil.id &&
                                    (_puzzle.live.containsKey(pencil.id) ||
                                        _escaping.containsKey(pencil.id)))
                                  Positioned.fromRect(
                                    rect: frame.textureRect,
                                    child: IgnorePointer(
                                      child: AnimatedBuilder(
                                        animation:
                                            _escaping[pencil.id] ??
                                            _boardMotion,
                                        child: CampaignLayer(
                                          art: boardArt,
                                          detail: _pencilDetail,
                                          frame: frame,
                                          layers: ['tape-${pencil.id}'],
                                        ),
                                        builder: (context, child) {
                                          final flight = _flights[pencil.id];
                                          final controller =
                                              _escaping[pencil.id];
                                          if (flight == null ||
                                              controller == null) {
                                            return Transform.scale(
                                              scale: _paperScale(),
                                              child: child,
                                            );
                                          }
                                          final time =
                                              flight.duration *
                                              controller.value;
                                          if (time > flight.leaveTime + .18) {
                                            return const SizedBox.expand();
                                          }
                                          final partner =
                                              _flights[pencil.partner];
                                          final first = flight
                                              .transform(frame, level, time)
                                              .offset;
                                          final second =
                                              partner
                                                  ?.transform(
                                                    frame,
                                                    level,
                                                    time,
                                                  )
                                                  .offset ??
                                              first;
                                          return Transform.translate(
                                            offset: (first + second) / 2,
                                            child: child,
                                          );
                                        },
                                      ),
                                    ),
                                  ),
                            // Fixed blocks sit above pencil artwork so a
                            // pencil's baked shadow cannot cover the wood.
                            if (boardArt != null)
                              for (final (index, block)
                                  in level.woodBlocks.indexed)
                                Positioned.fromRect(
                                  rect: frame.textureRect,
                                  child: IgnorePointer(
                                    child: CustomPaint(
                                      painter: _ObstaclePainter(
                                        art:
                                            _pencilDetail?.hasLayer(
                                                  'block-${block.id}',
                                                ) ??
                                                false
                                            ? _pencilDetail!
                                            : boardArt,
                                        frame: frame,
                                        level: level,
                                        cells: block.cells.toList(),
                                        layer: 'block-${block.id}',
                                        fx: _blockReaction(block.id),
                                        motion: _boardMotion,
                                        paperScale: _paperScale,
                                        // PopInAnim(0.08 + i·0.05) on the intro clock.
                                        popIn: () => _boardLeaving
                                            ? 1
                                            : obstaclePopIn(
                                                _boardMotion.value *
                                                    _introDuration(
                                                      level,
                                                    ).inMilliseconds /
                                                    1000,
                                                .08 + index * .05,
                                              ),
                                      ),
                                    ),
                                  ),
                                ),
                            if (level.usePrototype)
                              for (final pencil in _puzzle.live.values)
                                Positioned.fromRect(
                                  rect: _hitRect(frame, pencil),
                                  child: Semantics(
                                    label:
                                        "${const ['Blue', 'Yellow', 'Pink', 'Green', 'Purple', 'Orange', 'Cyan', 'Red'][pencil.color % 8]} pencil",
                                    button: true,
                                    onTap: () => _tap(pencil),
                                    child: const Listener(
                                      behavior: HitTestBehavior.opaque,
                                      child: SizedBox.expand(),
                                    ),
                                  ),
                                ),
                          ],
                        ),
                      ),
                    ),
                  ),
                  IgnorePointer(
                    child: CustomPaint(
                      painter: _HudPainter(
                        controls,
                        _hints,
                        _complete,
                        _shownHearts,
                        interactions: _hudPress,
                        hintNudge: _hintNudge,
                        heartLoss: _heartLoss,
                        lostHeart: _lostHeart,
                        restartNudge: _stuckNudge
                            ? _restartNudge
                            : const AlwaysStoppedAnimation(0),
                        badgeRefill: _badgeRefill,
                        dots: MediaQuery.disableAnimationsOf(context)
                            ? const AlwaysStoppedAnimation(0)
                            : _buttonPhase,
                        intro: MediaQuery.disableAnimationsOf(context)
                            ? const AlwaysStoppedAnimation(1)
                            : _hudIntro,
                      ),
                    ),
                  ),
                  Positioned(
                    top: safe.top + (compact ? 19 : 17),
                    left: safe.left + 82,
                    right: safe.right + 82,
                    child: Center(
                      child: AnimatedBuilder(
                        animation: _hudIntro,
                        child: _LevelNote(
                          word: text('level'),
                          number: '${level.number}',
                          label: text('levelAria', {'n': level.number}),
                          coverColor: _notebookCoverColors[level.themeIndex],
                        ),
                        builder: (context, child) {
                          if (MediaQuery.disableAnimationsOf(context)) {
                            return child!;
                          }
                          final (scale, opacity) = hudPop(
                            _hudIntro.value * .7,
                            .1,
                          );
                          return Opacity(
                            opacity: opacity,
                            child: Transform.scale(scale: scale, child: child),
                          );
                        },
                      ),
                    ),
                  ),
                  for (final (button, (center, radius, label, action)) in [
                    (
                      controls.pause,
                      controls.topRadius,
                      text('settings'),
                      () {
                        if (!_boardLeaving) _pause(true);
                      },
                    ),
                    (
                      controls.restart,
                      controls.bottomRadius,
                      text('restart'),
                      () {
                        if (!_boardLeaving && _boardMotion.isCompleted) {
                          _restart();
                        }
                      },
                    ),
                    (
                      controls.hint,
                      controls.bottomRadius,
                      text('hint'),
                      _showHint,
                    ),
                  ].indexed)
                    Positioned.fromRect(
                      rect: Rect.fromCircle(center: center, radius: radius),
                      child: _HitTarget(
                        label: label,
                        onTap: action,
                        onHover: (hovered) => _hoverHud(button, hovered),
                        onPressed: (pressed) => _pressHud(button, pressed),
                      ),
                    ),
                  if (guide != null &&
                      !_paused &&
                      _foreground &&
                      !_restarting &&
                      !_failed &&
                      _puzzle.live.containsKey(guide.id))
                    IgnorePointer(
                      child: _GuideGesture(
                        key: ValueKey(guide),
                        tip: guide.tip,
                        frame: frame,
                        level: level,
                        pencil: _puzzle.live[guide.id]!,
                        partner: _puzzle.live[_puzzle.live[guide.id]!.partner],
                        partnerTip:
                            _puzzle.live.containsKey(
                              _puzzle.live[guide.id]!.partner,
                            )
                            ? _puzzle.tipFor(_puzzle.live[guide.id]!.partner!)
                            : null,
                      ),
                    ),
                  if (_tip != null)
                    Positioned.fill(
                      child: IgnorePointer(
                        child: AnchoredTip(
                          key: ValueKey(_tip!.id),
                          label: text(_tip!.key),
                          anchor: _tip!.anchor,
                        ),
                      ),
                    ),
                  Positioned.fill(
                    child: IgnorePointer(
                      // Rebuilt as the board lands, so the tip waits for it.
                      child: ListenableBuilder(
                        listenable: _boardMotion,
                        builder: (context, _) {
                          final target =
                              teaching == null ||
                                  !_boardMotion.isCompleted ||
                                  _boardLeaving ||
                                  _restarting ||
                                  _complete ||
                                  _failed
                              ? null
                              : _tipTarget(frame, teaching.key, teaching.move);
                          return TeachingTip(
                            label: teaching == null ? null : text(teaching.key),
                            anchor: target?.anchor,
                            obstacles: target?.obstacles ?? const [],
                            hand: teaching?.move != null,
                            belowFirst:
                                teaching?.key == 'tipTape' ||
                                teaching?.key == 'tipHole',
                            minTop: BoardFrame.topInset(size, safe),
                            // Wide screens have room between the two bottom
                            // buttons for the portal tip below the exit.
                            maxBottom:
                                teaching?.key == 'tipHole' &&
                                    size.width - safe.horizontal >= 760 &&
                                    size.width > size.height
                                ? size.height - safe.bottom - 18
                                : size.height -
                                      BoardFrame.bottomInset(size, safe),
                          );
                        },
                      ),
                    ),
                  ),
                  if (_complete)
                    Completion(
                      strings: _strings,
                      sounds: _sounds,
                      level: level.number,
                      cheer: _lastCheer!,
                      newBest: _newBest,
                      levelCount: widget.campaign.isEmpty
                          ? level.number
                          : widget.campaign.length,
                      bestStars: _bestStars,
                      unlocked: _unlockedLevel,
                      onPlayLevel: _playLevel,
                      onNext: _nextLevel == null
                          ? null
                          : () => _startLevel(_nextLevel!),
                      finalLevelCount:
                          widget.campaign.isNotEmpty && _nextLevel == null
                          ? widget.campaign.length
                          : null,
                      stars: _puzzle.stars,
                      elapsed: _watch.elapsed,
                      onReplay: () => _restart(click: false),
                    )
                  else if (_paused)
                    PauseOverlay(
                      strings: _strings,
                      sounds: _sounds,
                      sound: _sound,
                      music: _music,
                      haptics: _haptics,
                      onResume: () => _pause(false, click: false),
                      onSound: _toggleSound,
                      onMusic: _toggleMusic,
                      onHaptics: _toggleHaptics,
                      onLanguage: _changeLanguage,
                    )
                  else if (_failed)
                    FailCard(
                      strings: _strings,
                      sounds: _sounds,
                      onRetry: () => _restart(click: false),
                    ),
                  if (_rewardUnavailable)
                    NoAdsCard(
                      strings: _strings,
                      sounds: _sounds,
                      onClose: () {
                        if (!_rewardUnavailable) return;
                        setState(() => _rewardUnavailable = false);
                        _syncMotion();
                      },
                    ),
                  if (_adPlaying) AdOverlay(strings: _strings),
                ],
              ),
            ),
          ),
        );
      },
    );
  }

  ({String key, Move? move})? _teaching(Level level) {
    final key = tutorialLevels[level.number];
    if (key == 'tipBump') return (key: 'tipBump', move: null);
    if (key == null) return null;
    final moves = _puzzle.safeMoves.toList();
    final featured = moves.where((move) {
      final pencil = _puzzle.live[move.id]!;
      return switch (key) {
        'tipDouble' || 'tipWoodBlock' => pencil.doubleHeaded,
        'tipHole' =>
          _puzzle.check(move)!.members.any((member) => member.transit != null),
        'tipTape' => pencil.partner != null,
        'tipBounce' =>
          _puzzle.check(move)!.members.any((m) => m.bounces.isNotEmpty),
        'tipGhost' => level.pencils.any(
          (ghost) => ghost.ghostFrom == pencil.id,
        ),
        _ => true,
      };
    }).firstOrNull;
    // The tape tip is about the taped pair: while the pair can't move yet,
    // it points at them with no guide hand rather than at another pencil.
    if (key == 'tipTape') return (key: key, move: featured);
    return (key: key, move: featured ?? moves.firstOrNull);
  }

  /// The pencil a teaching tip is about: the one it teaches to move, or
  /// (with no move, `tipBump`) one that would run into another pencil.
  Pencil? _tipPencil(Move? move, [String? key]) {
    Pencil? pencil = move == null ? null : _puzzle.live[move.id];
    if (key == 'tipTape') {
      pencil ??= _puzzle.live.values
          .where((candidate) => candidate.partner != null)
          .firstOrNull;
    }
    pencil ??= _puzzle.live.values.where((candidate) {
      final check = _puzzle.check((id: candidate.id, tip: Tip.head));
      return check != null &&
          check.members.any(
            (member) => member.blocker != null && member.blocker! < 1000,
          );
    }).firstOrNull;
    return pencil ?? _puzzle.live.values.firstOrNull;
  }

  /// A piece's footprint on screen: its cells' centres, grown by [reach]
  /// board units (foreshortened up and down).
  Rect _footprint(BoardFrame frame, Iterable<Cell> cells, double reach) {
    final level = _puzzle.level;
    final points = cells.map((cell) => frame.cellCenter(level, cell)).toList();
    final across = frame.pixelsPerUnit * reach;
    final along = across * math.cos(27 * math.pi / 180);
    return Rect.fromLTRB(
      points.map((p) => p.dx).reduce(math.min) - across,
      points.map((p) => p.dy).reduce(math.min) - along,
      points.map((p) => p.dx).reduce(math.max) + across,
      points.map((p) => p.dy).reduce(math.max) + along,
    );
  }

  /// The sides of the featured piece or portal, and the other board elements
  /// the bubble should avoid.
  ({TipAnchor anchor, List<Rect> obstacles})? _tipTarget(
    BoardFrame frame,
    String key,
    Move? move,
  ) {
    final level = _puzzle.level;
    final pencil = _tipPencil(move, key);
    if (pencil == null) return null;
    // The tape tip points at the taped pair as one piece.
    final partner = key == 'tipTape' && pencil.partner != null
        ? _puzzle.live[pencil.partner]
        : null;
    final featured = {pencil.id, ?partner?.id};
    final cells = [...pencil.cells, ...?partner?.cells];
    final points = cells.map((cell) => frame.cellCenter(level, cell)).toList();
    // Either mouth can be entered. Point at the guided move's actual exit.
    final portalCell = key == 'tipHole'
        ? (move == null
                  ? null
                  : _puzzle
                        .check(move)
                        ?.members
                        .map((member) => member.transit)
                        .nonNulls
                        .firstOrNull
                        ?.exit) ??
              _puzzle.openPortals.firstOrNull?.exit
        : null;
    final portal = portalCell == null
        ? null
        : _footprint(frame, [portalCell], .35);
    final body = _footprint(frame, cells, .5);
    // The middle of the run of cells on each extreme row / column.
    double middle(Iterable<double> values) =>
        values.reduce((a, b) => a + b) / values.length;
    double across(bool Function(Offset) onEdge, double Function(Offset) axis) =>
        middle(points.where(onEdge).map(axis));
    final minY = points.map((p) => p.dy).reduce(math.min);
    final maxY = points.map((p) => p.dy).reduce(math.max);
    final minX = points.map((p) => p.dx).reduce(math.min);
    final maxX = points.map((p) => p.dx).reduce(math.max);
    const gap = 4.0;
    // Cells on one row (or column) sit within half a cell of each other even
    // on the board's resting tilt.
    final row = frame.pixelsPerUnit * .5;
    final anchor = portal != null
        ? (
            top: portal.topCenter - const Offset(0, gap),
            bottom: portal.bottomCenter + const Offset(0, gap),
            left: portal.centerLeft - const Offset(gap, 0),
            right: portal.centerRight + const Offset(gap, 0),
          )
        : (
            top: Offset(
              across((p) => p.dy - minY < row, (p) => p.dx),
              body.top - gap,
            ),
            bottom: Offset(
              across((p) => maxY - p.dy < row, (p) => p.dx),
              body.bottom + gap,
            ),
            left: Offset(
              body.left - gap,
              across((p) => p.dx - minX < row, (p) => p.dy),
            ),
            right: Offset(
              body.right + gap,
              across((p) => maxX - p.dx < row, (p) => p.dy),
            ),
          );
    final obstacles = <Rect>[
      ?portal,
      body,
      for (final other in _puzzle.live.values)
        if (!featured.contains(other.id)) _footprint(frame, other.cells, .45),
      for (final block in level.woodBlocks) _footprint(frame, block.cells, .45),
      for (final portal in level.portals)
        for (final cell in [portal.entrance, portal.exit])
          if (cell != portalCell) _footprint(frame, [cell], .4),
      // The guide hand, which hangs below and right of where it taps.
      if (move != null)
        () {
          final tap = points[points.length ~/ 2];
          return Rect.fromLTWH(tap.dx - 18, tap.dy - 6, 80, 68);
        }(),
    ];
    return (anchor: anchor, obstacles: obstacles);
  }

  double _paperScale() {
    final u = _boardLeaving
        ? _boardMotion.value
        : (_boardMotion.value *
                  _introDuration(_puzzle.level).inMilliseconds /
                  1000 /
                  (_firstEntrance ? .60 : .45))
              .clamp(0.0, 1.0);
    final t = (u - .25) / .75;
    final v = u - 1;
    final scale = _boardLeaving
        ? u < .25
              ? 1 + .06 * (1 - math.pow(1 - u / .25, 2))
              : 1.06 * (1 - 2.70158 * t * t * t + 1.70158 * t * t)
        : 1 + 2.1 * v * v * v + 1.1 * v * v;
    return math.max(.001, scale);
  }

  Rect _hitRect(BoardFrame frame, Pencil pencil) {
    final first = frame.cellCenter(_puzzle.level, pencil.cells.first);
    final last = frame.cellCenter(_puzzle.level, pencil.cells.last);
    final padding = frame.pixelsPerUnit * .39;
    return Rect.fromPoints(first, last).inflate(padding);
  }
}

class _HitTarget extends StatelessWidget {
  const _HitTarget({
    required this.label,
    required this.onTap,
    this.onHover,
    this.onPressed,
  });

  final String label;
  final VoidCallback onTap;
  final ValueChanged<bool>? onHover, onPressed;

  @override
  Widget build(BuildContext context) => Semantics(
    label: label,
    button: true,
    child: MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => onHover?.call(true),
      onExit: (_) => onHover?.call(false),
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: onTap,
        onTapDown: (_) => onPressed?.call(true),
        onTapUp: (_) => onPressed?.call(false),
        onTapCancel: () => onPressed?.call(false),
      ),
    ),
  );
}

Duration _introDuration(Level level) {
  final count = level.pencils.length;
  final gap = math.min(.06, .75 / count);
  return Duration(milliseconds: ((.56 + count * gap) * 1000).round());
}

List<Pencil> _orderForSpawn(Level level) => [...level.pencils]
  ..sort((a, b) {
    final byDistance = _spawnDistance(
      level,
      a,
    ).compareTo(_spawnDistance(level, b));
    return byDistance == 0 ? a.id.compareTo(b.id) : byDistance;
  });

double _spawnDistance(Level level, Pencil pencil) {
  final x =
      pencil.cells.fold(0, (sum, cell) => sum + cell.x) / pencil.cells.length;
  final y =
      pencil.cells.fold(0, (sum, cell) => sum + cell.y) / pencil.cells.length;
  final dx = x - (level.width - 1) / 2;
  final dy = y - (level.height - 1) / 2;
  return dx * dx + dy * dy;
}

/// A pencil's artwork, drawn through [PencilFxPainter] while it reacts.
class _FxArtwork extends StatelessWidget {
  const _FxArtwork({
    required this.fx,
    required this.ready,
    required this.painter,
    required this.waking,
    required this.child,
    required this.eyes,
    required this.pencil,
    required this.lookup,
  });

  final PencilFx fx;

  /// The sprites the painter draws from are loaded.
  final bool ready;
  final bool waking;
  final PencilFxPainter Function() painter;
  final Widget child;

  /// Idle blinks and glances, drawn over the resting pencil.
  final IdleEyes eyes;
  final int pencil;
  final FxSpriteLookup lookup;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: Listenable.merge([fx, eyes]),
    child: child,
    builder: (context, child) {
      if (!ready) return child!;
      final face = fx.active || waking ? null : eyes.frameOf(pencil);
      return CustomPaint(
        painter: painter(),
        foregroundPainter: face == null
            ? null
            : FaceOverlayPainter(lookup: lookup, layer: '$face-$pencil'),
        size: Size.infinite,
      );
    },
  );
}

/// A board obstacle on its own (today the wooden blocks, layer `block-<id>`;
/// the baked rubber, `rubber-<id>`, draws the same way): popping in with the
/// board (`PopInAnim`) and reacting when bumped or tapped through [fx].
class _ObstaclePainter extends CustomPainter {
  _ObstaclePainter({
    required this.art,
    required this.frame,
    required this.level,
    required this.cells,
    required this.layer,
    required this.fx,
    required this.motion,
    required this.paperScale,
    required this.popIn,
  }) : super(repaint: Listenable.merge([fx, motion]));

  final CampaignArt art;
  final BoardFrame frame;
  final Level level;
  final List<Cell> cells;
  final String layer;
  final ObstacleFx fx;
  final Animation<double> motion;
  final double Function() paperScale;
  final double Function() popIn;

  @override
  void paint(Canvas canvas, Size size) {
    final pop = popIn();
    if (pop <= .001) return;
    final paper = paperScale();
    final shape = fx.shape;
    final center =
        Offset.lerp(
          frame.cellCenter(level, cells.first),
          frame.cellCenter(level, cells.last),
          .5,
        )! -
        frame.textureRect.topLeft;
    final middle = size.center(Offset.zero);
    canvas
      ..save()
      // The paper's own intro / outro scale, as the board layer has it.
      ..translate(middle.dx, middle.dy)
      ..scale(paper)
      ..translate(-middle.dx, -middle.dy);
    final nudge = frame.project(shape.nx, shape.ny);
    canvas
      ..translate(center.dx + nudge.dx, center.dy + nudge.dy)
      ..scale(pop * shape.sx, pop * shape.sy)
      ..translate(-center.dx, -center.dy);
    art.draw(canvas, layer, middle, frame.pixelsPerUnit);
    canvas.restore();
  }

  @override
  bool shouldRepaint(_ObstaclePainter oldDelegate) => true;
}

class _PencilLayer extends StatelessWidget {
  const _PencilLayer({
    required this.artwork,
    required this.animation,
    required this.clip,
    required this.flight,
    required this.warp,
    required this.entrance,
    required this.entranceDelay,
    required this.boardLeaving,
    required this.boardEntranceDuration,
    required this.frame,
    required this.level,
    required this.pencil,
  });

  final Widget artwork;
  final AnimationController? animation;
  final EscapeClip? clip;
  final CampaignFlight? flight;
  final CampaignPencilWarp? warp;
  final AnimationController entrance;
  final double entranceDelay;
  final bool boardLeaving;
  final double boardEntranceDuration;
  final BoardFrame frame;
  final Level level;
  final Pencil pencil;

  @override
  Widget build(BuildContext context) {
    final center = Offset.lerp(
      frame.cellCenter(level, pencil.cells.first),
      frame.cellCenter(level, pencil.cells.last),
      .5,
    )!;
    final pivot = center - frame.textureRect.topLeft;
    return IgnorePointer(
      child: AnimatedBuilder(
        animation: animation ?? entrance,
        child: artwork,
        builder: (context, child) {
          if (animation == null && !boardLeaving && !entrance.isCompleted) {
            final time =
                entrance.value * _introDuration(level).inMilliseconds / 1000;
            if (time < entranceDelay) return const SizedBox.expand();
            final u = ((time - entranceDelay) / .50).clamp(0.0, 1.0);
            final grow = (time / boardEntranceDuration).clamp(0.0, 1.0) - 1;
            final boardScale = math.max(
              .001,
              1 + 2.1 * grow * grow * grow + 1.1 * grow * grow,
            );
            final scale = math.max(
              .001,
              1 - math.exp(-6 * u) * math.cos(u * 11),
            );
            final yaw = -math.pow(1 - math.min(1, u * 1.6), 3) * math.pi / 2;
            final lift = math.sin(math.min(1, u * 1.8) * math.pi) * .25;
            return Transform.scale(
              scale: boardScale,
              child: Transform.translate(
                offset: Offset(0, -lift * frame.pixelsPerUnit * .454),
                child: Transform.rotate(
                  alignment: Alignment.topLeft,
                  origin: pivot,
                  angle: yaw,
                  child: Transform.scale(
                    alignment: Alignment.topLeft,
                    origin: pivot,
                    scale: scale,
                    child: child,
                  ),
                ),
              ),
            );
          }
          final escape = clip;
          final player = animation;
          if (player == null) return child!;
          if (escape == null) {
            final movement = flight!;
            final texture = warp;
            if (texture != null) {
              return CustomPaint(
                painter: CampaignWarpPainter(
                  frame,
                  texture,
                  player.value * movement.duration,
                ),
              );
            }
            final progress = movement.transform(
              frame,
              level,
              player.value * movement.duration,
            );
            return Transform.translate(
              offset: progress.offset,
              child: Transform.scale(
                alignment: Alignment.topLeft,
                origin: progress.pivot,
                scale: math.max(.001, progress.scale),
                child: child,
              ),
            );
          }
          return CustomPaint(
            key: ValueKey('pencil-slide-${pencil.id}'),
            painter: EscapeSpritePainter(
              frame,
              escape,
              escape.timeAt(player.value),
            ),
          );
        },
      ),
    );
  }
}

class _GuideGesture extends StatefulWidget {
  const _GuideGesture({
    super.key,
    required this.frame,
    required this.level,
    required this.pencil,
    required this.tip,
    this.partner,
    this.partnerTip,
  });
  final BoardFrame frame;
  final Level level;
  final Pencil pencil;
  final Tip tip;

  /// A taped pencil's partner: its tip gets its own chevrons.
  final Pencil? partner;
  final Tip? partnerTip;

  @override
  State<_GuideGesture> createState() => _GuideGestureState();
}

class _GuideGestureState extends State<_GuideGesture>
    with SingleTickerProviderStateMixin {
  late final AnimationController _motion = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1800),
  )..repeat();

  @override
  void dispose() {
    _motion.dispose();
    super.dispose();
  }

  /// A point [fraction] of the way along the pencil's body, tail to head.
  Offset _along(Pencil pencil, double fraction) {
    final cells = pencil.cells;
    final position = fraction * (cells.length - 1);
    final index = position.floor().clamp(0, cells.length - 1);
    final next = math.min(index + 1, cells.length - 1);
    return Offset.lerp(
      widget.frame.cellCenter(widget.level, cells[index]),
      widget.frame.cellCenter(widget.level, cells[next]),
      position - index,
    )!;
  }

  /// The pencil's sharp point on [tip] and the screen angle it leaves along.
  (Offset, double) _exit(Pencil pencil, Tip tip) {
    final frame = widget.frame;
    final reverse = tip == Tip.tail;
    final head = frame.cellCenter(
      widget.level,
      reverse ? pencil.cells.first : pencil.cells.last,
    );
    final direction = reverse
        ? Direction.between(pencil.cells[1], pencil.cells.first)
        : pencil.direction;
    final axis = frame.project(
      direction.dx.toDouble(),
      direction.dy.toDouble(),
    );
    return (head + axis * .34, axis.direction);
  }

  @override
  Widget build(BuildContext context) {
    final pencil = widget.pencil;
    final partner = widget.partner;
    // Where the hand taps: a taped pair's tape, the clear half of a double
    // tip, or the middle of the body.
    final tap = partner != null
        ? Offset.lerp(_along(pencil, .5), _along(partner, .5), .5)!
        : pencil.doubleHeaded
        ? _along(pencil, widget.tip == Tip.head ? .74 : .26)
        : _along(pencil, .5);
    final exits = [
      _exit(pencil, widget.tip),
      if (partner != null) _exit(partner, widget.partnerTip ?? Tip.head),
    ];
    final reduced = MediaQuery.disableAnimationsOf(context);

    return AnimatedBuilder(
      animation: _motion,
      child: const SizedBox.square(
        dimension: 64,
        child: CustomPaint(painter: _HandPainter()),
      ),
      builder: (context, child) {
        final elapsed = reduced
            ? .5
            : (_motion.lastElapsedDuration?.inMicroseconds ?? 0) / 1e6;
        final t = reduced ? .5 : (elapsed % 1.8) / 1.8;
        // `hintTap`, cubic-bezier(.45, 0, .3, 1) on every segment.
        const curve = Cubic(.45, 0, .3, 1);
        final dx = keyframes(
          const [(0, 38), (.36, 0), (.44, 0), (.56, 0), (.84, 6), (1, 16)],
          t,
          curve,
        );
        final dy = keyframes(
          const [(0, 46), (.36, 0), (.44, 0), (.56, 0), (.84, 8), (1, 20)],
          t,
          curve,
        );
        final scale = keyframes(
          const [(0, 1), (.36, 1), (.44, .84), (.56, 1), (1, 1)],
          t,
          curve,
        );
        final opacity = reduced
            ? 1.0
            : keyframes(
                const [(0, 0), (.14, 1), (.56, 1), (.84, 1), (1, 0)],
                t,
                curve,
              );
        return Stack(
          children: [
            Positioned.fill(
              child: CustomPaint(
                painter: _GuideCue(
                  elapsed,
                  reduced,
                  tap + const Offset(6, 2),
                  exits,
                ),
              ),
            ),
            Positioned(
              left: tap.dx - 20 + dx,
              top: tap.dy - 4 + dy,
              child: Opacity(
                opacity: opacity.clamp(0.0, 1.0),
                child: Transform.scale(scale: scale, child: child),
              ),
            ),
          ],
        );
      },
    );
  }
}

class _GuideCue extends CustomPainter {
  const _GuideCue(this.elapsed, this.reduced, this.tap, this.exits);
  final double elapsed;
  final bool reduced;
  final Offset tap;
  final List<(Offset, double)> exits;

  @override
  void paint(Canvas canvas, Size size) {
    final t = (elapsed % 1.8) / 1.8;
    // `hintRipple` (ease-out): a 54 px ring, white with ink on both sides.
    final rippleScale = reduced
        ? .8
        : keyframes(
            const [(0, .35), (.42, .35), (.46, .45), (.8, 1.35), (1, 1.35)],
            t,
            Curves.easeOut,
          );
    final rippleOpacity = reduced
        ? .8
        : keyframes(
            const [(0, 0), (.42, 0), (.46, .95), (.8, 0), (1, 0)],
            t,
            Curves.easeOut,
          );
    if (rippleOpacity > 0) {
      final ink = _ink.withValues(alpha: rippleOpacity);
      final white = _white.withValues(alpha: rippleOpacity);
      // 54 px box: outside ink shadow, 3.5 px white border, inset ink shadow.
      for (final (radius, width, color) in [
        (28.25, 2.5, ink),
        (25.25, 3.5, white),
        (22.25, 2.5, ink),
      ]) {
        canvas.drawCircle(
          tap,
          radius * rippleScale,
          Paint()
            ..color = color
            ..style = PaintingStyle.stroke
            ..strokeWidth = width * rippleScale,
        );
      }
    }

    for (final (tip, angle) in exits) {
      canvas.save();
      canvas.translate(tip.dx, tip.dy);
      canvas.rotate(angle);
      for (var i = 0; i < 3; i++) {
        // `hintChevron` with 0, 0.12 and 0.24 s delays (ease-out).
        final local = elapsed - i * .12;
        if (local < 0 && !reduced) continue;
        final phase = reduced ? .7 : (local % 1.8) / 1.8;
        final opacity = reduced
            ? 1.0
            : keyframes(
                const [(0, 0), (.46, 0), (.58, 1), (.82, 1), (1, 0)],
                phase,
                Curves.easeOut,
              );
        if (opacity <= 0) continue;
        final shift = reduced
            ? 0.0
            : keyframes(
                const [(0, -6), (.46, -6), (.58, 0), (.82, 6), (1, 10)],
                phase,
                Curves.easeOut,
              );
        // A 26 px box at left 6 / 26 / 46 px, path M8 4.5 l7.5 7.5 L8 19.5.
        const k = 26 / 24;
        final left = 6.0 + i * 20 + shift;
        final path = Path()
          ..moveTo(left + 8 * k, -13 + 4.5 * k)
          ..lineTo(left + 15.5 * k, 0)
          ..lineTo(left + 8 * k, -13 + 19.5 * k);
        for (final (width, color) in [(4.2 * k + 3, _white), (4.2 * k, _ink)]) {
          canvas.drawPath(
            path,
            Paint()
              ..color = color.withValues(alpha: opacity)
              ..style = PaintingStyle.stroke
              ..strokeWidth = width
              ..strokeCap = StrokeCap.round
              ..strokeJoin = StrokeJoin.round,
          );
        }
      }
      canvas.restore();
    }
  }

  @override
  bool shouldRepaint(_GuideCue oldDelegate) =>
      elapsed != oldDelegate.elapsed ||
      tap != oldDelegate.tap ||
      exits != oldDelegate.exits;
}

class _HandPainter extends CustomPainter {
  const _HandPainter();
  @override
  void paint(Canvas canvas, Size size) {
    canvas.scale(size.width / 64, size.height / 64);
    final hand = Path()
      ..moveTo(26, 6)
      ..cubicTo(28.8, 6, 31, 8.2, 31, 11)
      ..lineTo(31, 26.5)
      ..lineTo(33.2, 25.9)
      ..cubicTo(35.8, 25.2, 38.4, 26.7, 39.1, 29.2)
      ..lineTo(39.3, 29.9)
      ..lineTo(40.8, 29.6)
      ..cubicTo(43.4, 29.1, 45.9, 30.7, 46.5, 33.3)
      ..lineTo(46.6, 33.9)
      ..lineTo(47.7, 33.8)
      ..cubicTo(50.5, 33.6, 52.9, 35.7, 53, 38.5)
      ..lineTo(53.2, 45.1)
      ..cubicTo(53.5, 53.7, 47.6, 61.2, 39.2, 62.7)
      ..lineTo(36.6, 63.2)
      ..cubicTo(30.6, 64.2, 24.6, 61.6, 21.3, 56.5)
      ..lineTo(11.2, 41.6)
      ..cubicTo(9.7, 39.3, 10.3, 36.2, 12.6, 34.7)
      ..cubicTo(14.7, 33.3, 17.5, 33.7, 19.1, 35.6)
      ..lineTo(21, 37.8)
      ..lineTo(21, 11)
      ..cubicTo(21, 8.2, 23.2, 6, 26, 6)
      ..close();
    canvas.drawPath(hand.shift(const Offset(0, 4)), Paint()..color = _shadow);
    canvas.drawPath(hand, Paint()..color = _white);
    canvas.drawPath(
      hand,
      Paint()
        ..color = _ink
        ..style = PaintingStyle.stroke
        ..strokeJoin = StrokeJoin.round
        ..strokeWidth = 3.5,
    );
  }

  @override
  bool shouldRepaint(_HandPainter oldDelegate) => false;
}

const _ink = Color(0xff6b4239);
const _white = Color(0xffffffff);
const _shadow = Color(0x476b4239);

// NOTEBOOK_COVER_COLORS in the web board renderer, in theme-index order.
const _notebookCoverColors = [
  Color(0xff3db6ab),
  Color(0xffec7f63),
  Color(0xff8f7bd8),
  Color(0xff4f90d8),
  Color(0xffe3a33c),
  Color(0xff3fbf8e),
  Color(0xff3a6fb8),
];

/// `#level-label`: a sticky note held by washi tape (style.css "Stationery
/// set"), with the paper grain, a sheen, a folded corner and printed ink.
class _LevelNote extends StatelessWidget {
  const _LevelNote({
    required this.word,
    required this.number,
    required this.label,
    required this.coverColor,
  });

  final String word;
  final String number;
  final String label;
  final Color coverColor;

  @override
  Widget build(BuildContext context) {
    final compact = MediaQuery.sizeOf(context).width <= 420;
    // 10 % larger than the source's badge.
    const k = 1.1;
    final fontSize = (compact ? 19.0 : 22.0) * k;
    final radius = (compact ? 10.0 : 11.0) * k;
    // CSS `line-height: 1`: a one-em line box with the glyphs centred in it.
    final style = TextStyle(
      color: _ink,
      fontFamily: 'Pally',
      fontSize: fontSize,
      fontWeight: FontWeight.w700,
      height: 1,
      leadingDistribution: TextLeadingDistribution.even,
      shadows: const [Shadow(color: Color(0x59ffffff), offset: Offset(0, 1))],
    );
    const strut = StrutStyle(
      height: 1,
      leadingDistribution: TextLeadingDistribution.even,
      forceStrutHeight: true,
    );
    return Semantics(
      label: label,
      excludeSemantics: true,
      child: Transform.rotate(
        angle: -1.5 * math.pi / 180,
        child: Stack(
          clipBehavior: Clip.none,
          children: [
            DecoratedBox(
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(radius),
                gradient: const LinearGradient(
                  begin: Alignment.topCenter,
                  end: Alignment.bottomCenter,
                  colors: [Color(0xfffbe692), Color(0xfff8de7e)],
                ),
                // `0 0 0 3px #fff, 0 5px 8px 1px rgba(107, 66, 57, 0.2)`
                boxShadow: const [
                  BoxShadow(
                    color: Color(0x336b4239),
                    blurRadius: 8,
                    spreadRadius: 1,
                    offset: Offset(0, 5),
                  ),
                  BoxShadow(color: _white, spreadRadius: 3),
                ],
              ),
              child: CustomPaint(
                painter: _NoteSheenPainter(radius),
                foregroundPainter: _NoteCornerPainter(radius),
                child: DecoratedBox(
                  // The fractal-noise paper grain, on top of the colour.
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(radius),
                    image: const DecorationImage(
                      image: AssetImage('$_textures/note-grain.png'),
                      repeat: ImageRepeat.repeat,
                      alignment: Alignment.topLeft,
                      fit: BoxFit.none,
                      scale: 3,
                    ),
                  ),
                  child: Padding(
                    // Pally's glyphs sit high in their line box, so the
                    // line moves down 2 px to look centred (same height).
                    padding: compact
                        ? const EdgeInsets.fromLTRB(
                            15 * k,
                            6 * k + 2,
                            15 * k,
                            7 * k - 2,
                          )
                        : const EdgeInsets.fromLTRB(
                            18 * k,
                            7 * k + 2,
                            18 * k,
                            8 * k - 2,
                          ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.baseline,
                      textBaseline: TextBaseline.alphabetic,
                      children: [
                        Text(
                          word,
                          maxLines: 1,
                          style: style,
                          strutStyle: strut,
                        ),
                        // `gap: 0.28em`
                        SizedBox(width: fontSize * .28),
                        Text(
                          number,
                          maxLines: 1,
                          style: style,
                          strutStyle: strut,
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
            // `::before`: cover-tinted washi tape over the top edge.
            Positioned(
              top: (compact ? -8 : -9) * k,
              left: 0,
              right: 0,
              child: FractionallySizedBox(
                widthFactor: .46,
                child: Transform.rotate(
                  angle: math.pi / 180,
                  child: CustomPaint(
                    size: Size.fromHeight((compact ? 14 : 16) * k),
                    painter: _TapePainter(
                      Color.lerp(const Color(0xfffffaf0), coverColor, .62)!,
                    ),
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// `linear-gradient(175deg, rgba(255,255,255,.4) 0%, transparent 45%)`.
class _NoteSheenPainter extends CustomPainter {
  const _NoteSheenPainter(this.radius);
  final double radius;

  @override
  void paint(Canvas canvas, Size size) {
    final angle = 175 * math.pi / 180;
    final direction = Offset(math.sin(angle), -math.cos(angle));
    final length =
        (size.width * math.sin(angle)).abs() +
        (size.height * math.cos(angle)).abs();
    final center = size.center(Offset.zero);
    final start = center - direction * (length / 2);
    final end = center + direction * (length / 2);
    canvas.drawRRect(
      RRect.fromRectAndRadius(Offset.zero & size, Radius.circular(radius)),
      Paint()
        ..shader = ui.Gradient.linear(
          start,
          end,
          const [Color(0x66ffffff), Color(0x00ffffff)],
          const [0, .45],
        ),
    );
  }

  @override
  bool shouldRepaint(_NoteSheenPainter oldDelegate) =>
      oldDelegate.radius != radius;
}

/// `::after`: the folded bottom-right corner (13 px, 135° half gradient).
class _NoteCornerPainter extends CustomPainter {
  const _NoteCornerPainter(this.radius);
  final double radius;

  @override
  void paint(Canvas canvas, Size size) {
    const fold = 13 * 1.1;
    final rect = Rect.fromLTWH(
      size.width - fold,
      size.height - fold,
      fold,
      fold,
    );
    canvas.drawRRect(
      RRect.fromRectAndCorners(rect, bottomRight: const Radius.circular(11)),
      Paint()
        ..shader = ui.Gradient.linear(
          rect.topLeft,
          rect.bottomRight,
          const [
            Color(0x00000000),
            Color(0x00000000),
            Color(0xffead27a),
            Color(0xffdfc366),
          ],
          const [0, .5, .5, 1],
        ),
    );
  }

  @override
  bool shouldRepaint(_NoteCornerPainter oldDelegate) => false;
}

/// Translucent white stripes over the notebook cover mixed with cream.
class _TapePainter extends CustomPainter {
  const _TapePainter(this.color);

  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final rrect = RRect.fromRectAndRadius(
      Offset.zero & size,
      const Radius.circular(2),
    );
    canvas.drawRRect(rrect, Paint()..color = color);
    // The gradient line runs towards the top-left and starts at the
    // bottom-right corner's projection; bands repeat every 12 px along it.
    const direction = Offset(-math.sqrt1_2, -math.sqrt1_2);
    final length = (size.width + size.height) * math.sqrt1_2;
    final start = size.center(Offset.zero) - direction * (length / 2);
    canvas.drawRRect(
      rrect,
      Paint()
        ..shader = ui.Gradient.linear(
          start,
          start + direction * 12,
          const [
            Color(0x59ffffff),
            Color(0x59ffffff),
            Color(0x00ffffff),
            Color(0x00ffffff),
          ],
          const [0, .5, .5, 1],
          TileMode.repeated,
        ),
    );
  }

  @override
  bool shouldRepaint(_TapePainter oldDelegate) => oldDelegate.color != color;
}

class _HudLayout {
  const _HudLayout(this.size, this.safe);

  final Size size;
  final EdgeInsets safe;
  bool get compact => size.width <= 420;
  double get topRadius => compact ? 25 : 30;
  double get bottomRadius => compact ? 31 : 35;
  double get lowerY => size.height - safe.bottom - 22 - bottomRadius;
  Offset get pause => Offset(
    size.width - safe.right - (compact ? 14 : 18) - topRadius,
    safe.top + (compact ? 45 : 49),
  );
  Offset get restart => Offset(safe.left + 24 + bottomRadius, lowerY);
  Offset get hint =>
      Offset(size.width - safe.right - 24 - bottomRadius, lowerY);
}

class _HudPainter extends CustomPainter {
  _HudPainter(
    this.layout,
    this.hints,
    this.hideHearts,
    this.hearts, {
    required this.dots,
    required this.intro,
    required this.interactions,
    required this.hintNudge,
    required this.heartLoss,
    required this.lostHeart,
    required this.restartNudge,
    required this.badgeRefill,
  }) : super(
         repaint: Listenable.merge([
           dots,
           intro,
           hintNudge,
           heartLoss,
           restartNudge,
           badgeRefill,
           ...interactions,
         ]),
       );

  final Animation<double> dots;

  /// The HUD intro clock: value × 0.7 s since the stickers started popping in.
  final Animation<double> intro;
  final Animation<double> hintNudge;
  final Animation<double> heartLoss;
  final Animation<double> restartNudge;
  final Animation<double> badgeRefill;
  final List<Animation<double>> interactions;
  final int? lostHeart;

  final _HudLayout layout;
  final int hints;
  final bool hideHearts;
  final int hearts;

  double get _introTime => intro.value * .7;

  @override
  void paint(Canvas canvas, Size size) {
    final safe = layout.safe;
    final compact = layout.compact;
    final topRadius = layout.topRadius;
    final bottomRadius = layout.bottomRadius;
    final pause = layout.pause;
    final restart = layout.restart;
    final hint = layout.hint;
    _button(
      canvas,
      pause,
      topRadius,
      const Color(0xffffd23f),
      const Color(0xffb98a12),
      .105,
      _pause,
      .05,
      interactions[0].value,
    );
    final (nudgeAngle, nudgeScale) = ctaNudge(restartNudge.value);
    canvas.save();
    canvas.translate(restart.dx, restart.dy);
    canvas.rotate(nudgeAngle * math.pi / 180);
    canvas.scale(nudgeScale);
    canvas.translate(-restart.dx, -restart.dy);
    _button(
      canvas,
      restart,
      bottomRadius,
      const Color(0xff5cc8ff),
      const Color(0xff2f86bf),
      -.087,
      _restart,
      .28,
      interactions[1].value,
    );
    canvas.restore();
    _button(
      canvas,
      hint,
      bottomRadius,
      const Color(0xff7ee0a4),
      const Color(0xff3a9f66),
      .105,
      _hint,
      .32,
      interactions[2].value,
    );

    // 10 % larger than the source's 25 / 28 / 34 px stickers, sitting a
    // touch lower to clear the larger level badge.
    final heartSize =
        (size.width <= 350
            ? 25.0
            : compact
            ? 28.0
            : 34.0) *
        1.1;
    for (var i = -1; !hideHearts && i <= 1; i++) {
      final index = i + 1;
      final center = Offset(
        size.width / 2 + i * (heartSize + 2),
        safe.top + (compact ? 64 : 68) + heartSize / 2,
      );
      final (pop, opacity) = hudPop(_introTime, .15 + .05 * index);
      if (opacity <= 0) continue;
      var angle = i * .087;
      var scale = pop;
      if (lostHeart == index && heartLoss.value > 0 && heartLoss.value < 1) {
        // The keyframes replace the sticker's own tilt while they run.
        final (degrees, grow) = heartLose(heartLoss.value);
        angle = degrees * math.pi / 180;
        scale *= grow;
      }
      _heart(canvas, center, heartSize, angle, scale, opacity, index < hearts);
    }

    final badge = hint + Offset(bottomRadius - 10, -bottomRadius + 5);
    canvas.save();
    final layered = _introTransform(canvas, hint, .32);
    canvas.translate(badge.dx, badge.dy);
    final phase = hintNudge.value;
    final nudge = ctaNudge(phase);
    if (badgeRefill.value < 1) {
      final (degrees, grow) = badgePop(badgeRefill.value);
      canvas.rotate(degrees * math.pi / 180);
      canvas.scale(grow);
    } else {
      canvas.rotate(.175 + nudge.$1 * math.pi / 180);
      canvas.scale(nudge.$2);
    }
    final pillWidth = hints >= 10 ? 34.0 : 30.0;
    for (final (inset, color) in [
      (-3.0, _white),
      (0.0, _ink),
      (3.0, const Color(0xffff6b5b)),
    ]) {
      canvas.drawRRect(
        RRect.fromRectAndRadius(
          Rect.fromCenter(
            center: Offset.zero,
            width: pillWidth - 2 * inset,
            height: 30 - 2 * inset,
          ),
          const Radius.circular(15),
        ),
        Paint()..color = color,
      );
    }
    if (hints <= 0) {
      // A printed play icon: tap to watch an ad for more hints.
      canvas.save();
      canvas.translate(1, 0);
      canvas.scale(14 / 24);
      canvas.translate(-12, -12);
      canvas.drawPath(
        Path()
          ..moveTo(7, 5.5)
          ..lineTo(7, 18.5)
          ..lineTo(18, 12)
          ..close(),
        Paint()..color = _white,
      );
      canvas.restore();
    } else {
      final label = TextPainter(
        text: TextSpan(
          text: '$hints',
          style: const TextStyle(
            color: _white,
            fontFamily: 'Pally',
            fontWeight: FontWeight.w700,
            fontSize: 16,
            height: 1,
          ),
        ),
        textDirection: TextDirection.ltr,
      )..layout();
      label.paint(canvas, Offset(-label.width / 2, -label.height / 2));
      label.dispose();
    }
    if (layered) canvas.restore();
    canvas.restore();
  }

  /// Applies `hudPop` around [center]; returns true when it opened a layer
  /// for the fade (the caller restores it).
  bool _introTransform(Canvas canvas, Offset center, double delay) {
    final (scale, opacity) = hudPop(_introTime, delay);
    canvas.translate(center.dx, center.dy);
    canvas.scale(math.max(.001, scale));
    canvas.translate(-center.dx, -center.dy);
    if (opacity >= 1) return false;
    canvas.saveLayer(
      null,
      Paint()..color = Color.fromRGBO(0, 0, 0, opacity.clamp(0.0, 1.0)),
    );
    return true;
  }

  void _button(
    Canvas canvas,
    Offset center,
    double radius,
    Color face,
    Color edge,
    double angle,
    void Function(Canvas) icon,
    double delay,
    double interaction,
  ) {
    canvas.save();
    final layered = _introTransform(canvas, center, delay);
    final pressed = math.max(0.0, -interaction);
    final hovered = math.max(0.0, interaction);
    canvas.translate(center.dx, center.dy + 4 * pressed);
    canvas.scale(1 + .05 * hovered - .04 * pressed);
    canvas.translate(-center.dx, -center.dy);
    canvas.drawCircle(
      center.translate(0, 7 - 5 * pressed),
      radius + 4,
      Paint()..color = _shadow,
    );
    canvas.drawCircle(center, radius + 4, Paint()..color = _white);
    canvas.drawCircle(center, radius, Paint()..color = edge);
    canvas.drawCircle(center, radius - 3, Paint()..color = face);
    canvas.save();
    canvas.translate(center.dx, center.dy);
    canvas.rotate(angle * (1 - 2 * hovered));
    paintButtonDots(canvas, Offset.zero, radius - 3.5, dots.value);

    canvas.save();
    canvas.translate(-radius * .38, -radius * .50);
    canvas.rotate(-25 * math.pi / 180);
    canvas.drawOval(
      Rect.fromCenter(
        center: Offset.zero,
        width: radius * .68,
        height: radius * .44,
      ),
      Paint()..color = const Color(0x8cffffff),
    );
    canvas.restore();

    final scale =
        radius *
        (icon == _restart
            ? 1.16
            : icon == _hint
            ? 1.12
            : 1) /
        24;
    canvas.scale(scale);
    canvas.translate(-12, -12);
    icon(canvas);
    canvas.restore();
    if (layered) canvas.restore();
    canvas.restore();
  }

  /// The settings gear (`.ico-gear`): the web's 24-unit path, filled and
  /// outlined in ink.
  void _pause(Canvas canvas) {
    // A touch smaller than the other icons (the button stays the same).
    canvas
      ..translate(12, 12)
      ..scale(.84)
      ..translate(-12, -12);
    const points = [
      19.57, 10.12, 22.31, 10.62, 22.31, 13.38, 19.57, 13.88, 18.68, 16.02, //
      20.27, 18.31, 18.31, 20.27, 16.02, 18.68, 13.88, 19.57, 13.38, 22.31,
      10.62, 22.31, 10.12, 19.57, 7.98, 18.68, 5.69, 20.27, 3.73, 18.31,
      5.32, 16.02, 4.43, 13.88, 1.69, 13.38, 1.69, 10.62, 4.43, 10.12,
      5.32, 7.98, 3.73, 5.69, 5.69, 3.73, 7.98, 5.32, 10.12, 4.43,
      10.62, 1.69, 13.38, 1.69, 13.88, 4.43, 16.02, 5.32, 18.31, 3.73,
      20.27, 5.69, 18.68, 7.98,
    ];
    final gear = Path()
      ..fillType = PathFillType.evenOdd
      ..moveTo(points[0], points[1]);
    for (var i = 2; i < points.length; i += 2) {
      gear.lineTo(points[i], points[i + 1]);
    }
    gear
      ..close()
      ..addOval(Rect.fromCircle(center: const Offset(12, 12), radius: 3.4));
    canvas
      ..drawPath(gear, Paint()..color = _ink)
      ..drawPath(gear, _stroke(1.6));
  }

  Paint _stroke(double width) => Paint()
    ..color = _ink
    ..style = PaintingStyle.stroke
    ..strokeWidth = width
    ..strokeCap = StrokeCap.round
    ..strokeJoin = StrokeJoin.round;

  void _restart(Canvas canvas) {
    canvas.drawArc(
      const Rect.fromLTWH(4.7, 5, 14.8, 14.8),
      .16,
      5.2,
      false,
      _stroke(3.2),
    );
    canvas.drawPath(
      Path()
        ..moveTo(13.1, 7.4)
        ..lineTo(17.7, 7.4)
        ..lineTo(17.7, 2.8),
      _stroke(3.2),
    );
  }

  void _hint(Canvas canvas) {
    final bulb = Path()
      ..moveTo(12, 4.2)
      ..cubicTo(6, 4.2, 4.2, 11.8, 8.4, 15)
      ..quadraticBezierTo(9.5, 15.9, 9.5, 17.6)
      ..lineTo(14.5, 17.6)
      ..quadraticBezierTo(14.5, 15.9, 15.6, 15)
      ..cubicTo(19.8, 11.8, 18, 4.2, 12, 4.2)
      ..close();
    canvas.drawPath(bulb, Paint()..color = const Color(0xffffd23f));
    canvas.drawPath(bulb, _stroke(2.4));
    canvas.drawLine(
      const Offset(9.8, 20.6),
      const Offset(14.2, 20.6),
      _stroke(2.4),
    );
    canvas.drawPath(
      Path()
        ..moveTo(12, 1)
        ..lineTo(12, 2.2)
        ..moveTo(4.4, 4.6)
        ..lineTo(5.3, 5.4)
        ..moveTo(19.6, 4.6)
        ..lineTo(18.7, 5.4),
      _stroke(2),
    );
  }

  void _heart(
    Canvas canvas,
    Offset center,
    double size,
    double angle,
    double scale,
    double opacity,
    bool filled,
  ) {
    canvas.save();
    canvas.translate(center.dx, center.dy);
    canvas.rotate(angle);
    canvas.scale(math.max(.001, scale));
    canvas.translate(-size / 2, -size / 2);
    if (opacity < 1) {
      canvas.saveLayer(null, Paint()..color = Color.fromRGBO(0, 0, 0, opacity));
    }
    HeartSticker(filled: filled, shadow: true).paint(canvas, Size.square(size));
    if (opacity < 1) canvas.restore();
    canvas.restore();
  }

  @override
  bool shouldRepaint(_HudPainter oldDelegate) =>
      layout.safe != oldDelegate.layout.safe ||
      lostHeart != oldDelegate.lostHeart ||
      restartNudge != oldDelegate.restartNudge ||
      hints != oldDelegate.hints ||
      hideHearts != oldDelegate.hideHearts ||
      hearts != oldDelegate.hearts ||
      dots != oldDelegate.dots ||
      intro != oldDelegate.intro;
}
