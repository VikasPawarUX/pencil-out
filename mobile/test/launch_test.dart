import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pencilout/main.dart';
import 'package:pencilout/src/play_effects.dart';

void main() {
  for (final enabled in [true, false]) {
    testWidgets('launch respects music=$enabled before any gestures', (
      tester,
    ) async {
      rootBundle.clear();
      const channel = MethodChannel('com.vikaspawar.pencilout/music');
      final messenger = tester.binding.defaultBinaryMessenger;
      final calls = <String>[];
      messenger.setMockMethodCallHandler(channel, (call) async {
        calls.add(call.method);
        if (call.method == 'loadProgress') {
          return '{"music":$enabled,"level":3,"stars":{"1":3,"2":3}}';
        }
        return null;
      });
      addTearDown(() => messenger.setMockMethodCallHandler(channel, null));
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(390, 844);
      addTearDown(tester.view.reset);
      await tester.pumpWidget(const PencilOutBoot());
      await tester.pump();
      expect(find.byType(Splash), findsOneWidget);
      expect(calls.where((c) => c == 'play'), hasLength(enabled ? 1 : 0));
      for (
        var i = 0;
        i < 300 && find.byType(PencilOut).evaluate().isEmpty;
        i++
      ) {
        await tester.runAsync(
          () => Future<void>.delayed(const Duration(milliseconds: 10)),
        );
        await tester.pump(const Duration(milliseconds: 100));
      }
      expect(tester.widget<PencilOut>(find.byType(PencilOut)).level.number, 3);
      expect(calls.where((c) => c == 'play'), hasLength(enabled ? 1 : 0));
      await tester.pumpWidget(const SizedBox());
      expect(calls.contains('release'), enabled);
    });
  }
  testWidgets('loader fits compact landscape and reduced motion', (
    tester,
  ) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(568, 320);
    addTearDown(tester.view.reset);
    for (final reduced in [false, true]) {
      await tester.pumpWidget(
        MediaQuery(
          data: MediaQueryData(
            size: const Size(568, 320),
            disableAnimations: reduced,
          ),
          child: const Directionality(
            textDirection: TextDirection.ltr,
            child: Splash(leaving: false),
          ),
        ),
      );
      await tester.pump(const Duration(milliseconds: 900));
      expect(find.bySemanticsLabel('Loading'), findsOneWidget);
      expect(tester.takeException(), isNull);
    }
  });
}
