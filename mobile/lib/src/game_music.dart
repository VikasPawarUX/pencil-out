import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';

/// Starts when the saved preference is applied and keeps the score's position while muted.
class GameMusic {
  static const _channel = MethodChannel('com.vikaspawar.pencilout/music');

  bool _started = false;
  bool _requested = false;
  bool _starting = false;
  bool _disposed = false;
  bool _foreground = true;
  double _volume = 1;
  Timer? _fade;
  Timer? _duckFade;
  double _duck = 1;
  final _duckClock = Stopwatch();
  final _clock = Stopwatch();

  bool get _supported =>
      !kIsWeb &&
      (defaultTargetPlatform == TargetPlatform.android ||
          defaultTargetPlatform == TargetPlatform.iOS);

  Future<void> _send(String name, [Object? value]) async {
    if (!_supported) return;
    try {
      await _channel.invokeMethod<void>(name, value);
    } on MissingPluginException {
      // Widget tests and desktop hosts have no mobile audio channel.
    } on PlatformException catch (error) {
      debugPrint('Pencil Out music: ${error.message}');
    }
  }

  Future<void> _start() async {
    if (_started || _starting || !_supported || _disposed) return;
    _starting = true;
    try {
      Object? source;
      if (defaultTargetPlatform == TargetPlatform.iOS) {
        final asset = await rootBundle.load('assets/original/music.pcm');
        source = asset.buffer.asUint8List(
          asset.offsetInBytes,
          asset.lengthInBytes,
        );
      }
      if (_disposed || !_foreground || !_requested) return;
      await _channel.invokeMethod<void>('volume', _volume * _duck);
      if (_disposed || !_foreground || !_requested) return;
      await _channel.invokeMethod<void>('play', source);
      if (_disposed) {
        await _send('release');
        return;
      }
      _started = true;
      if (!_foreground) await _send('pause');
    } on MissingPluginException {
      // Widget tests do not install the mobile audio channel.
    } catch (error) {
      debugPrint('Pencil Out music failed to start: $error');
    } finally {
      _starting = false;
    }
  }

  void setForeground(bool foreground) {
    _foreground = foreground;
    if (_fade?.isActive ?? false) {
      if (foreground) {
        _clock.start();
      } else {
        _clock.stop();
      }
    }
    if (_duckFade?.isActive ?? false) {
      if (foreground) {
        _duckClock.start();
      } else {
        _duckClock.stop();
      }
    }
    if (_started) {
      unawaited(_send(foreground ? 'play' : 'pause'));
    } else if (_requested && foreground) {
      unawaited(_start());
    }
  }

  void setEnabled(bool enabled) {
    _requested = enabled;
    _fade?.cancel();
    final target = enabled ? 1.0 : 0.0;
    if (!_started) {
      _volume = target;
      if (enabled && _foreground) unawaited(_start());
      return;
    }
    if (_volume == target) return;
    final initial = _volume;
    _clock
      ..reset()
      ..start();
    // Same 200 ms gain time constant as the source's setTargetAtTime.
    _fade = Timer.periodic(const Duration(milliseconds: 25), (timer) {
      if (!_foreground) return;
      final elapsed = _clock.elapsedMicroseconds / 1e6;
      _volume = target + (initial - target) * math.exp(-elapsed / .2);
      if (elapsed >= 1.2) {
        _volume = target;
        timer.cancel();
      }
      unawaited(_send('volume', _volume * _duck));
    });
  }

  void duck({required double depth, required double hold}) {
    if (!_started || !_supported) return;
    _duckFade?.cancel();
    final initial = _duck;
    _duckClock
      ..reset()
      ..start();
    _duckFade = Timer.periodic(const Duration(milliseconds: 16), (timer) {
      if (!_foreground) return;
      final elapsed = _duckClock.elapsedMicroseconds / 1e6;
      if (elapsed < .08) {
        _duck = initial + (depth - initial) * elapsed / .08;
      } else if (elapsed < hold) {
        _duck = depth;
      } else {
        _duck = depth + (1 - depth) * ((elapsed - hold) / 1.2).clamp(0.0, 1.0);
      }
      unawaited(_send('volume', _volume * _duck));
      if (elapsed >= hold + 1.2) timer.cancel();
    });
  }

  void dispose() {
    _disposed = true;
    _fade?.cancel();
    _duckFade?.cancel();
    if (_started) unawaited(_send('release'));
  }
}
