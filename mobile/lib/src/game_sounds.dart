import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';

/// The source AudioManager's effects, baked from its Web Audio voices by
/// `tool/bake_sfx.mjs` and played natively. Method names follow the source.
class GameSounds {
  GameSounds({this.enabled = true, this.haptics = true});

  static const _channel = MethodChannel('com.vikaspawar.pencilout/music');

  static final names = [
    'tap', 'poof', 'ghost', 'portal-in', 'portal-out', 'wobble', //
    'heart-lost', 'click', 'panel-open', 'panel-close', 'select-on',
    'select-off', 'hint', 'board-away', 'complete', 'popper', 'fail',
    for (var step = 0; step <= 6; step++) 'spawn-$step',
    for (var combo = 0; combo <= 6; combo++)
      for (var step = 0; step <= 4; step++) 'escape-$combo-$step',
    for (var color = 0; color < 8; color++) 'bump-$color',
  ];

  /// Sound toggle (the source's sfx bus gain).
  bool enabled;

  /// The player's haptics setting, separate from sound.
  bool haptics;
  bool _loaded = false;
  bool _unlocked = false;
  bool _foreground = true;

  bool get _supported =>
      !kIsWeb &&
      (defaultTargetPlatform == TargetPlatform.android ||
          defaultTargetPlatform == TargetPlatform.iOS);

  /// Android loads SoundPool samples asynchronously. Queue them before
  /// the first button press while keeping launch effects silent.
  void prepare() {
    if (_loaded || !_supported) return;
    _loaded = true;
    unawaited(_send('sfxLoad', names));
  }

  void unlock() {
    prepare();
    _unlocked = true;
  }

  void setForeground(bool foreground) {
    if (_foreground == foreground) return;
    _foreground = foreground;
    if (_loaded) unawaited(_send(foreground ? 'sfxResume' : 'sfxPause'));
  }

  Future<void> _send(String method, [Object? value]) async {
    try {
      await _channel.invokeMethod<void>(method, value);
    } on MissingPluginException {
      // Widget tests and desktop hosts have no native audio channel.
    } on PlatformException catch (error) {
      debugPrint('Pencil Out sound: ${error.message}');
    }
  }

  void _play(String name, {double delay = 0}) {
    if (!enabled || !_loaded || !_unlocked || !_foreground) return;
    if (delay > 0) {
      Timer(Duration(milliseconds: (delay * 1000).round()), () => _play(name));
      return;
    }
    unawaited(_send('sfx', name));
  }

  /// One haptic of the game's vocabulary (see [Haptic]), if the player has
  /// haptics on. Impacts closer than 35 ms merge so bursts never buzz;
  /// notifications (success, warning, error) always land.
  void feel(Haptic kind) {
    if (!haptics || !_supported) return;
    final now = DateTime.now();
    if (!kind.notification) {
      final last = _lastFeel;
      if (last != null && now.difference(last).inMilliseconds < 35) return;
    }
    _lastFeel = now;
    unawaited(_send('haptic', kind.name));
  }

  DateTime? _lastFeel;

  /// One soft friction tick while a pencil slides, at [intensity] (0–1).
  /// Ticks closer than 40 ms (two pencils sliding together) are merged.
  void hapticTick(double intensity) {
    if (!haptics || !_supported) return;
    final now = DateTime.now();
    final last = _lastTick;
    if (last != null && now.difference(last).inMilliseconds < 40) return;
    _lastTick = now;
    unawaited(
      _send('haptic', 'tick:${intensity.clamp(.05, 1.0).toStringAsFixed(2)}'),
    );
  }

  DateTime? _lastTick;

  static const _voiceStep = [0, 2, 1, 3, 4, 2, 3, 1];

  void tap() => _play('tap');
  void spawn(int i, int n) =>
      _play('spawn-${(i / math.max(1, n - 1) * 6).floor().clamp(0, 6)}');
  void escape(int combo, int color) =>
      _play('escape-${combo.clamp(0, 6)}-${_voiceStep[color % 8]}');
  void poof() => _play('poof');
  void ghostActivate() {
    _play('ghost');
    feel(Haptic.light);
  }

  void portalIn() {
    _play('portal-in');
    feel(Haptic.soft);
  }

  void portalOut() {
    _play('portal-out');
    feel(Haptic.light);
  }

  /// A blocked move's contact: a sharp knock.
  void bump(int color) {
    _play('bump-${color % 8}');
    feel(Haptic.rigid);
  }

  void wobble() => _play('wobble');

  /// A pencil turning on a bouncy rubber.
  void bounce() {
    _play('wobble');
    feel(Haptic.soft);
  }

  void heartLost() => _play('heart-lost');

  // Buttons and selections: the lightest tick, with every UI sound.
  void click() {
    _play('click');
    feel(Haptic.selection);
  }

  void uiPanel(bool open) {
    _play(open ? 'panel-open' : 'panel-close');
    feel(Haptic.selection);
  }

  void uiSelect([bool on = true]) {
    _play(on ? 'select-on' : 'select-off');
    feel(Haptic.selection);
  }

  void hint() {
    _play('hint');
    feel(Haptic.light);
  }

  void boardAway() => _play('board-away');

  /// The level is won.
  void complete() {
    _play('complete');
    feel(Haptic.success);
  }

  void popper() => _play('popper');

  /// Out of hearts, or no moves left.
  void fail() {
    _play('fail');
    feel(Haptic.error);
  }
}

/// The game's haptic vocabulary, mapped natively to iOS feedback generators
/// and Android haptic constants:
/// - [selection]: button taps, toggles, list picks (the lightest tick).
/// - [soft], [light]: pencil taps, portals, ghosts waking, hints, stars.
/// - [rigid]: a pencil knocking into a blocker (an incorrect move).
/// - [medium]: a locked level refusing.
/// - [success]: level complete. [warning]: a heart lost.
/// - [error]: out of hearts, or stuck with no moves.
enum Haptic {
  selection,
  soft,
  light,
  medium,
  rigid,
  success(notification: true),
  warning(notification: true),
  error(notification: true);

  const Haptic({this.notification = false});
  final bool notification;
}
