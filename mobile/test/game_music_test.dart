import 'dart:async';
import 'dart:typed_data';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pencilout/src/game_music.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test(
    'iOS receives the packaged score once and resumes without reloading',
    () async {
      debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
      addTearDown(() => debugDefaultTargetPlatformOverride = null);
      const channel = MethodChannel('com.vikaspawar.pencilout/music');
      final messenger =
          TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
      final plays = <Object?>[];
      final calls = <String>[];
      final started = Completer<void>();
      messenger.setMockMethodCallHandler(channel, (call) async {
        calls.add(call.method);
        if (call.method == 'play') {
          plays.add(call.arguments);
          if (!started.isCompleted) started.complete();
        }
        return null;
      });
      addTearDown(() => messenger.setMockMethodCallHandler(channel, null));

      final music = GameMusic();
      music.unlock();
      await started.future;
      await Future<void>.delayed(Duration.zero);
      music.unlock();
      music.setForeground(false);
      music.setForeground(true);
      await Future<void>.delayed(Duration.zero);
      expect(plays, hasLength(2));
      expect(
        plays.first,
        isA<Uint8List>().having((data) => data.length, 'PCM bytes', 7091280),
      );
      expect(plays.last, isNull);
      expect(calls, containsAllInOrder(['volume', 'play', 'pause', 'play']));
      music.dispose();
    },
  );
}
