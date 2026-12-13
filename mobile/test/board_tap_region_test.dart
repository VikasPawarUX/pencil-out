import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pencilout/src/board_tap_region.dart';

void main() {
  testWidgets('only single stationary taps reach the fitted board', (
    tester,
  ) async {
    final taps = <Offset>[];
    await tester.pumpWidget(
      WidgetsApp(
        color: const Color(0xffffffff),
        builder: (_, _) => BoardTapRegion(
          enabled: true,
          canTap: () => true,
          onTap: taps.add,
          child: const SizedBox.expand(),
        ),
      ),
    );
    const position = Offset(380, 260);
    final first = await tester.startGesture(position);
    final second = await tester.startGesture(position + const Offset(40, 0));
    await second.moveBy(const Offset(40, 0));
    await first.up();
    await second.up();
    expect(taps, isEmpty);
    await tester.dragFrom(position, const Offset(60, 0));
    expect(taps, isEmpty);
    await tester.tapAt(position);
    expect(taps, [position]);
  });
}
