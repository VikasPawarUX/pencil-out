import 'dart:convert';
import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import 'board_frame.dart';
import 'level.dart';

const _assets = 'assets/original/prototype';

class EscapeLibrary {
  EscapeLibrary._(this._metadata, this._graphite);

  final Map<String, dynamic> _metadata;
  final ui.ImageShader _graphite;

  /// The source `strokeTexture()`: the trail's soft, streaky alpha.
  ui.ImageShader get graphite => _graphite;
  final _prepared = <int, Map<int, EscapeClip>>{};

  Future<void> prepareLevel(Level level) async {
    if (!_prepared.containsKey(level.number)) {
      _prepared[level.number] = await _decodeLevel(level);
    }
  }

  static Future<EscapeLibrary> load() async {
    final metadata =
        jsonDecode(await rootBundle.loadString('$_assets/escape.json'))
            as Map<String, dynamic>;
    final (image, _) = await _loadImage('graphite');
    final shader = ui.ImageShader(
      image,
      TileMode.repeated,
      TileMode.clamp,
      Matrix4.identity().storage,
    );
    return EscapeLibrary._(metadata, shader);
  }

  static Future<(ui.Image, Offset)> _loadImage(
    String name, {
    String extension = 'png',
    double ratio = 1,
  }) async {
    final asset = await rootBundle.load('$_assets/$name.$extension');
    final buffer = await ui.ImmutableBuffer.fromUint8List(
      asset.buffer.asUint8List(asset.offsetInBytes, asset.lengthInBytes),
    );
    var originalWidth = 0;
    var originalHeight = 0;
    final codec = await ui.instantiateImageCodecWithSize(
      buffer,
      getTargetSize: (width, height) {
        originalWidth = width;
        originalHeight = height;
        return ui.TargetImageSize(
          width: (width * ratio).round(),
          height: (height * ratio).round(),
        );
      },
    );
    try {
      final image = (await codec.getNextFrame()).image;
      return (
        image,
        Offset(image.width / originalWidth, image.height / originalHeight),
      );
    } finally {
      codec.dispose();
    }
  }

  Future<Map<int, EscapeClip>> loadLevel(Level level) async =>
      _prepared.remove(level.number) ?? await _decodeLevel(level);

  Future<Map<int, EscapeClip>> _decodeLevel(Level level) async {
    final fps = (_metadata['fps'] as num).toDouble();
    final span = (_metadata['span'] as num).toDouble();
    final tile = (_metadata['tile'] as num).toDouble();
    final columns = _metadata['columns'] as int?;
    final extension = (_metadata['extension'] as String?) ?? 'png';
    final clips = _metadata['clips'] as Map<String, dynamic>;
    final view = WidgetsBinding.instance.platformDispatcher.implicitView;
    final density = tile / span;
    var ratio = 1.0;
    if (view != null) {
      final dpr = view.devicePixelRatio;
      final frame = BoardFrame(
        level,
        view.physicalSize / dpr,
        EdgeInsets.fromViewPadding(view.padding, dpr),
        devicePixelRatio: dpr,
      );
      // Decode straight to the screen's own pixels per cell (the frame keeps
      // that a multiple of 4, which the 864-pixel clip tiles divide evenly),
      // so frames draw 1:1 instead of being shrunk on the GPU.
      ratio = (frame.pixelsPerUnit * dpr / density).clamp(0.0, 1.0);
    }
    final prefix = 'escape-${level.number}-';
    final items = await Future.wait(
      clips.entries.where((entry) => entry.key.startsWith(prefix)).map((
        entry,
      ) async {
        final (image, sourceRatio) = await _loadImage(
          entry.key,
          extension: extension,
          ratio: ratio,
        );
        final data = entry.value as Map<String, dynamic>;
        return MapEntry(
          int.parse(entry.key.substring(prefix.length)),
          EscapeClip._(
            data,
            fps,
            span,
            tile,
            columns,
            image,
            sourceRatio,
            _graphite,
          ),
        );
      }),
    );
    return Map.fromEntries(items);
  }
}

/// One sample of `PencilTrailAnim`: when it was added (seconds after the
/// tap), its board-centred world position and the stroke length so far.
typedef TrailPoint = ({double time, double x, double z, double distance});

class EscapeClip {
  EscapeClip._(
    Map<String, dynamic> data,
    this.fps,
    this.span,
    this.tile,
    int? columns,
    this.image,
    this.sourceRatio,
    this._graphite,
  ) : frames = (data['frames'] as List)
          .cast<List>()
          .map((row) => Offset(_number(row[0]), _number(row[1])))
          .toList(growable: false),
      regions = _regions(data, tile, columns),
      _trail = (data['trail'] as List)
          .cast<List>()
          .map(
            (row) => (
              time: _number(row[0]),
              x: _number(row[1]),
              z: _number(row[2]),
              distance: _number(row[3]),
            ),
          )
          .toList(growable: false),
      leaveTime = _number(data['left']),
      fadeTime = _number(data['fade']),
      colorIndex = data['color'] as int;

  static double _number(Object? n) => (n as num).toDouble();
  final ui.Image image;
  final Offset sourceRatio;
  final ui.ImageShader _graphite;
  final double fps, span, tile;
  final List<({Rect source, Rect relative})> regions;

  static List<({Rect source, Rect relative})> _regions(
    Map<String, dynamic> data,
    double tile,
    int? columns,
  ) {
    final packed = data['rects'] as List?;
    if (packed != null) {
      return packed
          .map((row) {
            final [x, y, w, h, dx, dy] = (row as List).map(_number).toList();
            if (w == 0) return (source: Rect.zero, relative: Rect.zero);
            return (
              source: Rect.fromLTWH(x, y, w, h).inflate(1),
              relative: Rect.fromLTWH(dx, dy, w, h).inflate(1),
            );
          })
          .toList(growable: false);
    }
    final stride = columns!;
    return List.generate((data['frames'] as List).length, (index) {
      return (
        source: Rect.fromLTWH(
          (index % stride) * tile,
          (index ~/ stride) * tile,
          tile,
          tile,
        ),
        relative: Rect.fromLTWH(-tile / 2, -tile / 2, tile, tile),
      );
    }, growable: false);
  }

  final List<Offset> frames;
  final List<TrailPoint> _trail;
  int get trailSampleCount => _trail.length;
  final double leaveTime, fadeTime;
  final int colorIndex;

  double get visibleTime => frames.length / fps;
  double get duration => math.max(visibleTime, fadeTime + .55);
  double timeAt(double progress) => progress * duration;

  void dispose() => image.dispose();
}

class EscapeSpritePainter extends CustomPainter {
  const EscapeSpritePainter(this.frame, this.clip, this.time);

  final BoardFrame frame;
  final EscapeClip clip;
  final double time;

  @override
  void paint(Canvas canvas, Size size) {
    final index = (time * clip.fps).floor();
    if (index >= clip.frames.length) return;
    final center =
        size.center(Offset.zero) + clip.frames[index] * frame.pixelsPerUnit;
    final region = clip.regions[index];
    if (region.source.isEmpty) return;
    final scale = clip.span * frame.pixelsPerUnit / clip.tile;
    final area = region.relative;
    canvas.drawImageRect(
      clip.image,
      Rect.fromLTRB(
        region.source.left * clip.sourceRatio.dx,
        region.source.top * clip.sourceRatio.dy,
        region.source.right * clip.sourceRatio.dx,
        region.source.bottom * clip.sourceRatio.dy,
      ),
      (center + area.topLeft * scale) &
          Size(area.width * scale, area.height * scale),
      Paint()..filterQuality = FilterQuality.medium,
    );
  }

  @override
  bool shouldRepaint(EscapeSpritePainter previous) =>
      previous.clip != clip ||
      previous.frame != frame ||
      (previous.time * clip.fps).floor() != (time * clip.fps).floor();
}

class PencilTrailPainter extends CustomPainter {
  const PencilTrailPainter(this.frame, this.clip, this.id, this.time);

  final BoardFrame frame;
  final EscapeClip clip;
  final int id;
  final double time;

  static const _palette = <Color>[
    Color(0xff3a8ff2),
    Color(0xfffbc935),
    Color(0xfff68bab),
    Color(0xff7fd24b),
    Color(0xff9a5fe0),
    Color(0xfff5923c),
    Color(0xff47d3ef),
    Color(0xffee4a4c),
  ];

  @override
  void paint(Canvas canvas, Size size) => paintTrail(
    canvas,
    size,
    frame,
    clip._trail,
    time,
    clip.fadeTime,
    clip.colorIndex,
    id,
    clip._graphite,
  );

  /// `PencilTrailAnim.rebuild` + its fade: the stroke up to [time], tapered
  /// at both ends with a hand-drawn wobble, fading and erasing from its start
  /// over 0.55 s from [fadeTime].
  static void paintTrail(
    Canvas canvas,
    Size size,
    BoardFrame frame,
    List<TrailPoint> trail,
    double time,
    double fadeTime,
    int colorIndex,
    int id,
    ui.ImageShader graphite,
  ) {
    if (trail.length < 2) return;
    final fade = ((time - fadeTime) / .55).clamp(0.0, 1.0);
    if (fade >= 1) return;
    final last = trail.lastIndexWhere((point) => point.time <= time);
    if (last < 1) return;
    final start = math.min(last - 1, (fade * last).floor());
    final seed = (id * 2.39) % 6.28;
    final points = <Offset>[];
    final coordinates = <Offset>[];
    final colors = <Color>[];
    final original = _palette[colorIndex];
    final linear = Color.from(
      alpha: 1,
      red: _toLinear(original.r),
      green: _toLinear(original.g),
      blue: _toLinear(original.b),
    );
    final hsl = HSLColor.fromColor(linear);
    final result = hsl
        .withSaturation(math.min(1, hsl.saturation * 1.05))
        .withLightness(hsl.lightness * .82)
        .toColor();
    final pigment = Color.from(
      alpha: .9 * (1 - fade * fade),
      red: _toSrgb(result.r),
      green: _toSrgb(result.g),
      blue: _toSrgb(result.b),
    );
    final center =
        size.center(Offset.zero) - Offset(0, frame.pixelsPerUnit * .002);
    for (var i = start; i <= last; i++) {
      final p = trail[i];
      final next = trail[math.min(last, i + 1)];
      final previous = trail[math.max(0, i - 1)];
      var dx = next.x - previous.x;
      var dz = next.z - previous.z;
      final length = math.sqrt(dx * dx + dz * dz);
      if (length > 0) {
        dx /= length;
        dz /= length;
      }
      final d = p.distance;
      final width =
          .085 *
          math.min(1, .35 + (d - trail[start].distance) / .25) *
          math.min(1, .5 + (trail[last].distance - d) / .2);
      final wobble =
          math.sin(d * 9 + seed) * .012 + math.sin(d * 23 + seed * 2) * .006;
      for (final v in [0.0, 1.0]) {
        final acrossWidth = wobble + (v - .5) * width;
        points.add(
          center +
              frame.project(p.x - dz * acrossWidth, p.z + dx * acrossWidth),
        );
        coordinates.add(Offset(d * 2.2 * 128, v * 31));
        colors.add(pigment);
      }
    }
    final vertices = ui.Vertices(
      ui.VertexMode.triangleStrip,
      points,
      textureCoordinates: coordinates,
      colors: colors,
    );
    canvas.drawVertices(
      vertices,
      BlendMode.modulate,
      Paint()
        ..shader = graphite
        ..filterQuality = FilterQuality.medium,
    );
    vertices.dispose();
  }

  static double _toLinear(double value) => value <= .04045
      ? value / 12.92
      : math.pow((value + .055) / 1.055, 2.4).toDouble();

  static double _toSrgb(double value) => value <= .0031308
      ? value * 12.92
      : 1.055 * math.pow(value, 1 / 2.4) - .055;

  @override
  bool shouldRepaint(PencilTrailPainter previous) =>
      previous.time != time || previous.frame != frame || previous.clip != clip;
}
