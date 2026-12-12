import 'dart:async';
import 'dart:ui' as ui;

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import 'src/campaign_art.dart';
import 'src/game_strings.dart';
import 'src/level.dart';
import 'src/pencil_motion.dart';
import 'src/play_effects.dart';
import 'src/player_progress.dart';
import 'src/prototype.dart';

/// The native launch screen's table (iOS LaunchScreen, Android
/// launch_background), decoded before the first frame so Flutter takes over
/// with the very same picture.
const launchDeskAsset = 'assets/original/prototype/desk-portrait.png';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  ui.Image? desk;
  try {
    final data = await rootBundle.load(launchDeskAsset);
    final codec = await ui.instantiateImageCodec(data.buffer.asUint8List());
    desk = (await codec.getNextFrame()).image;
    codec.dispose();
  } catch (_) {
    // The desk tone alone still matches the launch screen's colour.
  }
  runApp(PencilOutBoot(launchDesk: desk));
}

typedef _Boot = ({
  Level level,
  CampaignArt? art,
  PlayerProgress progress,
  List<Level> campaign,
  GameStrings strings,
  EscapeLibrary library,
});

Future<_Boot> _load() async {
  final levels = Level.decodeCatalog(
    await rootBundle.loadString('assets/original/curatedLevels.json'),
  );
  final strings = GameStrings.decode(
    await rootBundle.loadString('assets/original/localization.json'),
    WidgetsBinding.instance.platformDispatcher.locales,
  );
  final progress = await PlayerProgress.load();
  final initial = levels[progress.level - 1];
  final library = await EscapeLibrary.load();
  if (initial.number <= 2) await library.prepareLevel(initial.number);
  return (
    level: initial,
    art: initial.number > 2 ? await CampaignArt.load(initial.number) : null,
    progress: progress,
    campaign: levels,
    strings: strings,
    library: library,
  );
}

/// Start-up: the native launch screen's table carries straight on into
/// Flutter's first frame; the title and loader pop in over it and stay at
/// least [minTitle]. Once everything is loaded, the level's own desk
/// cross-fades in under the title, the title and loader dissolve, and after
/// a beat of bare desk the board and HUD come in.
class PencilOutBoot extends StatefulWidget {
  const PencilOutBoot({super.key, this.launchDesk});

  final ui.Image? launchDesk;

  static const minTitle = Duration(seconds: 2);

  @override
  State<PencilOutBoot> createState() => _PencilOutBootState();
}

class _PencilOutBootState extends State<PencilOutBoot> {
  _Boot? _boot;
  bool _deskReady = false;
  bool _leaving = false;
  bool _started = false;

  @override
  void initState() {
    super.initState();
    unawaited(_start());
  }

  Future<void> _start() async {
    final shown = Stopwatch()..start();
    final boot = await _load();
    if (!mounted) return;
    final view = View.of(context);
    final size = view.physicalSize / view.devicePixelRatio;
    await precacheImage(AssetImage(deskAsset(boot.level, size)), context);
    if (!mounted) return;
    final wait = PencilOutBoot.minTitle - shown.elapsed;
    if (wait > Duration.zero) await Future<void>.delayed(wait);
    if (!mounted) return;
    // The level's desk fades in under the title.
    setState(() {
      _boot = boot;
      _deskReady = true;
    });
    await Future<void>.delayed(const Duration(milliseconds: 450));
    if (!mounted) return;
    // The title and loader dissolve, then a beat of bare desk.
    setState(() => _leaving = true);
    await Future<void>.delayed(
      Splash.leaveDuration + const Duration(milliseconds: 160),
    );
    if (mounted) setState(() => _started = true);
  }

  @override
  void dispose() {
    widget.launchDesk?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final boot = _boot;
    if (_started && boot != null) {
      return PencilOut(
        level: boot.level,
        initialArt: boot.art,
        progress: boot.progress,
        campaign: boot.campaign,
        strings: boot.strings,
        escapeLibrary: boot.library,
      );
    }
    final desk = widget.launchDesk;
    return WidgetsApp(
      color: const Color(0xffeccbac),
      debugShowCheckedModeBanner: false,
      builder: (context, _) => Stack(
        fit: StackFit.expand,
        children: [
          const ColoredBox(color: Color(0xffeccbac)),
          // Exactly as the launch screen draws it: aspect-fill on iOS,
          // stretched to the window on Android.
          if (desk != null)
            RawImage(
              image: desk,
              fit: defaultTargetPlatform == TargetPlatform.android
                  ? BoxFit.fill
                  : BoxFit.cover,
              filterQuality: FilterQuality.medium,
            ),
          if (boot != null)
            AnimatedOpacity(
              opacity: _deskReady ? 1 : 0,
              duration: const Duration(milliseconds: 400),
              curve: Curves.easeInOut,
              child: Image.asset(
                deskAsset(boot.level, MediaQuery.sizeOf(context)),
                fit: BoxFit.cover,
                filterQuality: FilterQuality.medium,
              ),
            ),
          Splash(leaving: _leaving),
        ],
      ),
    );
  }
}

class PencilOut extends StatelessWidget {
  const PencilOut({
    super.key,
    required this.level,
    this.nextLevel,
    this.progress,
    this.initialArt,
    this.campaign = const [],
    required this.strings,
    required this.escapeLibrary,
  });

  final Level level;
  final Level? nextLevel;
  final PlayerProgress? progress;
  final CampaignArt? initialArt;
  final List<Level> campaign;
  final GameStrings strings;
  final EscapeLibrary escapeLibrary;

  @override
  Widget build(BuildContext context) => WidgetsApp(
    color: const Color(0xffefbf92),
    debugShowCheckedModeBanner: false,
    builder: (context, child) => Prototype(
      level: level,
      nextLevel: nextLevel,
      progress: progress,
      initialArt: initialArt,
      campaign: campaign,
      strings: strings,
      escapeLibrary: escapeLibrary,
    ),
  );
}
