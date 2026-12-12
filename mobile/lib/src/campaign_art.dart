import 'dart:convert';
import 'dart:ui' as ui;

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import 'board_frame.dart';

const campaignAssetRoot = 'assets/original/campaign';

class CampaignArt {
  CampaignArt._(this.image, this.sourceScale, this.layers);

  final ui.Image image;
  final double sourceScale;
  final Map<String, List<num>> layers;

  static Future<CampaignArt> load(int level) async {
    final base = '$campaignAssetRoot/board-$level';
    final json =
        jsonDecode(await rootBundle.loadString('$base.json'))
            as Map<String, dynamic>;
    final bytes = await rootBundle.load('$base.png');
    final codec = await ui.instantiateImageCodec(
      bytes.buffer.asUint8List(bytes.offsetInBytes, bytes.lengthInBytes),
    );
    try {
      final entries = json['entries'] as Map<String, dynamic>;
      return CampaignArt._(
        (await codec.getNextFrame()).image,
        (json['size'] as num) / (json['span'] as num),
        entries.map((key, value) => MapEntry(key, (value as List).cast<num>())),
      );
    } finally {
      codec.dispose();
    }
  }

  void dispose() => image.dispose();

  bool hasLayer(String layer) => layers.containsKey(layer);

  ({Rect source, Rect world})? bounds(String layer) {
    final record = layers[layer];
    if (record == null) return null;
    final [x, y, w, h, dx, dy] = record.map((n) => n.toDouble()).toList();
    return (
      source: Rect.fromLTWH(x, y, w, h),
      world: Rect.fromLTWH(
        dx / sourceScale,
        dy / sourceScale,
        w / sourceScale,
        h / sourceScale,
      ),
    );
  }

  ({ui.Image image, Rect world})? texture(String layer) {
    final area = bounds(layer);
    if (area == null) return null;
    final source = area.source;
    final recorder = ui.PictureRecorder();
    final canvas = Canvas(recorder);
    canvas.drawImageRect(image, source, Offset.zero & source.size, Paint());
    final picture = recorder.endRecording();
    try {
      return (
        image: picture.toImageSync(source.width.round(), source.height.round()),
        world: area.world,
      );
    } finally {
      picture.dispose();
    }
  }

  void draw(
    Canvas canvas,
    String layer,
    Offset center,
    double pixelsPerUnit, [
    double opacity = 1,
  ]) {
    final area = bounds(layer);
    if (area == null) return;
    final dst = Rect.fromLTRB(
      center.dx + area.world.left * pixelsPerUnit,
      center.dy + area.world.top * pixelsPerUnit,
      center.dx + area.world.right * pixelsPerUnit,
      center.dy + area.world.bottom * pixelsPerUnit,
    );
    canvas.drawImageRect(
      image,
      area.source,
      dst,
      Paint()
        ..filterQuality = FilterQuality.low
        ..color = Color.fromRGBO(0, 0, 0, opacity),
    );
  }
}

class CampaignLayer extends StatelessWidget {
  const CampaignLayer({
    super.key,
    required this.art,
    required this.frame,
    required this.layers,
    this.wake,
    this.ghostLayer,
  });

  final CampaignArt art;
  final BoardFrame frame;
  final List<String> layers;

  /// A ghost waking up: its faded art gives way to the pencil over 0.35 s.
  final Animation<double>? wake;
  final String? ghostLayer;

  @override
  Widget build(BuildContext context) => CustomPaint(
    painter: _CampaignPainter(art, frame, layers, wake, ghostLayer),
  );
}

class _CampaignPainter extends CustomPainter {
  _CampaignPainter(this.art, this.frame, this.layers, this.wake, this.ghost)
    : super(repaint: wake);
  final CampaignArt art;
  final BoardFrame frame;
  final List<String> layers;
  final Animation<double>? wake;
  final String? ghost;

  @override
  void paint(Canvas canvas, Size size) {
    final center = size.center(Offset.zero);
    final fade = wake?.value;
    if (fade != null && ghost != null && art.hasLayer(ghost!)) {
      final shown = 1 - (1 - fade) * (1 - fade);
      art.draw(canvas, ghost!, center, frame.pixelsPerUnit, 1 - shown);
      for (final layer in layers) {
        art.draw(canvas, layer, center, frame.pixelsPerUnit, shown);
      }
      return;
    }
    for (final layer in layers) {
      art.draw(canvas, layer, center, frame.pixelsPerUnit);
    }
  }

  @override
  bool shouldRepaint(_CampaignPainter oldDelegate) => true;
}
