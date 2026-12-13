import 'dart:convert';
import 'dart:ui' as ui;

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import 'board_frame.dart';
import 'level_catalog.dart';

class CampaignArt {
  CampaignArt._(
    this.image,
    this.sourceScale,
    this.layers,
    this._sourceRatio,
    this.bundle,
  );

  final AssetBundle bundle;

  final ui.Image image;
  final double sourceScale;
  final Map<String, List<num>> layers;
  final Offset _sourceRatio;

  double get decodedDensity => sourceScale * _sourceRatio.dx;

  static Future<CampaignArt> load(
    int level, {
    AssetBundle? bundle,
    bool pencilDetail = false,
    int? decodeDensity,
  }) async {
    final prefix = pencilDetail ? 'pencils' : 'board';
    final assets = bundle ?? rootBundle;
    final base = '$levelArtFolder/$prefix-$level';
    final json =
        jsonDecode(await assets.loadString('$base.json'))
            as Map<String, dynamic>;
    final density = (json['size'] as num) / (json['span'] as num);
    final extension = pencilDetail ? 'webp' : 'png';
    final bytes = await assets.load('$base.$extension');
    final buffer = await ui.ImmutableBuffer.fromUint8List(
      bytes.buffer.asUint8List(bytes.offsetInBytes, bytes.lengthInBytes),
    );
    var originalWidth = 0;
    var originalHeight = 0;
    final codec = await ui.instantiateImageCodecWithSize(
      buffer,
      getTargetSize: (width, height) {
        originalWidth = width;
        originalHeight = height;
        final ratio = decodeDensity == null
            ? 1.0
            : (decodeDensity / density).clamp(0.01, 1.0);
        return ui.TargetImageSize(
          width: (width * ratio).round(),
          height: (height * ratio).round(),
        );
      },
    );
    try {
      final entries = json['entries'] as Map<String, dynamic>;
      final image = (await codec.getNextFrame()).image;
      return CampaignArt._(
        image,
        density,
        entries.map((key, value) => MapEntry(key, (value as List).cast<num>())),
        Offset(image.width / originalWidth, image.height / originalHeight),
        assets,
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
      source: Rect.fromLTWH(
        x * _sourceRatio.dx,
        y * _sourceRatio.dy,
        w * _sourceRatio.dx,
        h * _sourceRatio.dy,
      ),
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
    final width = source.width.ceil();
    final height = source.height.ceil();
    canvas.drawImageRect(
      image,
      source,
      Rect.fromLTWH(0, 0, width.toDouble(), height.toDouble()),
      Paint()..filterQuality = FilterQuality.medium,
    );
    final picture = recorder.endRecording();
    try {
      return (image: picture.toImageSync(width, height), world: area.world);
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
        ..filterQuality = FilterQuality.medium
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
    this.detail,
    this.wake,
    this.ghostLayer,
  });

  final CampaignArt art;
  final BoardFrame frame;
  final List<String> layers;

  /// The level's detail atlas (pencil-density art): layers it holds are drawn
  /// from it instead of [art].
  final CampaignArt? detail;

  /// A ghost waking up: its faded art gives way to the pencil over 0.35 s.
  final Animation<double>? wake;
  final String? ghostLayer;

  @override
  Widget build(BuildContext context) => CustomPaint(
    painter: _CampaignPainter(art, detail, frame, layers, wake, ghostLayer),
  );
}

class _CampaignPainter extends CustomPainter {
  _CampaignPainter(
    this.art,
    this.detail,
    this.frame,
    this.layers,
    this.wake,
    this.ghost,
  ) : super(repaint: wake);
  final CampaignArt art;
  final CampaignArt? detail;
  final BoardFrame frame;
  final List<String> layers;
  final Animation<double>? wake;
  final String? ghost;

  void _draw(Canvas canvas, String layer, Offset center, [double opacity = 1]) {
    final source = detail?.hasLayer(layer) ?? false ? detail! : art;
    source.draw(canvas, layer, center, frame.pixelsPerUnit, opacity);
  }

  @override
  void paint(Canvas canvas, Size size) {
    final center = size.center(Offset.zero);
    final fade = wake?.value;
    if (fade != null &&
        ghost != null &&
        (art.hasLayer(ghost!) || (detail?.hasLayer(ghost!) ?? false))) {
      final shown = 1 - (1 - fade) * (1 - fade);
      _draw(canvas, ghost!, center, 1 - shown);
      for (final layer in layers) {
        _draw(canvas, layer, center, shown);
      }
      return;
    }
    for (final layer in layers) {
      _draw(canvas, layer, center);
    }
  }

  @override
  bool shouldRepaint(_CampaignPainter oldDelegate) => true;
}
