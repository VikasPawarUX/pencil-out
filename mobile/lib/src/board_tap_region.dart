import 'package:flutter/gestures.dart';
import 'package:flutter/widgets.dart';

/// Sends a tap only after an uninterrupted single-pointer sequence.
class BoardTapRegion extends StatefulWidget {
  const BoardTapRegion({
    super.key,
    required this.enabled,
    required this.canTap,
    required this.onTap,
    required this.child,
  });

  final bool enabled;
  final bool Function() canTap;
  final ValueChanged<Offset> onTap;
  final Widget child;

  @override
  State<BoardTapRegion> createState() => _BoardTapRegionState();
}

class _BoardTapRegionState extends State<BoardTapRegion> {
  final _pointers = <int>{};
  Offset _down = Offset.zero;
  bool _candidate = false;

  @override
  void didUpdateWidget(BoardTapRegion oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (!widget.enabled) _candidate = false;
  }

  @override
  Widget build(BuildContext context) => Listener(
    behavior: HitTestBehavior.opaque,
    onPointerDown: (event) {
      if (!widget.enabled || event.buttons & kPrimaryButton == 0) return;
      _candidate = _pointers.isEmpty;
      _pointers.add(event.pointer);
      _down = event.localPosition;
    },
    onPointerMove: (event) {
      if (_pointers.contains(event.pointer) &&
          (event.localPosition - _down).distance > kTouchSlop) {
        _candidate = false;
      }
    },
    onPointerUp: (event) {
      if (!_pointers.remove(event.pointer) || _pointers.isNotEmpty) return;
      if (_candidate &&
          widget.enabled &&
          widget.canTap() &&
          (event.localPosition - _down).distance <= kTouchSlop) {
        widget.onTap(event.localPosition);
      }
      _candidate = false;
    },
    onPointerCancel: (event) {
      if (_pointers.remove(event.pointer)) _candidate = false;
    },
    child: widget.child,
  );
}
