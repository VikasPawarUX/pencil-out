import 'dart:convert';

import 'package:flutter/services.dart';

class PlayerProgress {
  PlayerProgress({
    this.level = 1,
    this.hints = 10,
    this.sound = true,
    this.music = true,
    this.haptics = true,
    this.language,
    Map<int, int>? stars,
    Set<String>? tutorials,
    this.savedCampaign = campaignVersion,
  }) : stars = stars ?? {},
       tutorials = tutorials ?? {};

  /// Numbered level files retain the v8 progress format and unlocks.
  static const campaignVersion = 8;

  /// The catalog the save was last written with (7 for saves before the
  /// field existed). [save] records [campaignVersion].
  final int savedCampaign;

  static const _channel = MethodChannel('com.vikaspawar.pencilout/music');
  int level, hints;
  bool sound, music, haptics;
  String? language;
  final Map<int, int> stars;
  final Set<String> tutorials;

  /// Every preceding level must be cleared before a later level can open.
  int unlockedLevel(int count) {
    var next = 1;
    while (next < count && (stars[next] ?? 0) > 0) {
      next++;
    }
    return next;
  }

  static Future<PlayerProgress> load() async {
    try {
      final serialized = await _channel.invokeMethod<String>('loadProgress');
      if (serialized == null) return PlayerProgress();
      return decode(serialized);
    } catch (_) {
      return PlayerProgress();
    }
  }

  /// Saved progress as [save] writes it, including saves from older builds.
  static PlayerProgress decode(String serialized) {
    try {
      final data = jsonDecode(serialized) as Map<String, dynamic>;
      final records = (data['stars'] as Map?) ?? {};
      return PlayerProgress(
        level: (data['level'] as int? ?? 1).clamp(1, 100),
        hints: (data['hints'] as int? ?? 10).clamp(0, 999999),
        sound: data['sound'] as bool? ?? true,
        music: data['music'] as bool? ?? true,
        haptics: data['haptics'] as bool? ?? true,
        language: data['language'] as String?,
        savedCampaign: data['campaign'] as int? ?? 7,
        stars: {
          for (final entry in records.entries)
            int.parse(entry.key as String): (entry.value as int).clamp(0, 3),
        },
        tutorials: {
          for (final seen
              in ((data['tutorials'] as List?) ?? []).cast<String>())
            // Saved before the wooden block rename.
            seen == 'tipRubber' ? 'tipWoodBlock' : seen,
        },
      );
    } catch (_) {
      return PlayerProgress();
    }
  }

  Future<void> save() async {
    try {
      await _channel.invokeMethod<void>(
        'saveProgress',
        jsonEncode({
          'level': level,
          'hints': hints,
          'sound': sound,
          'music': music,
          'haptics': haptics,
          'language': language,
          'stars': stars.map((key, value) => MapEntry('$key', value)),
          'tutorials': tutorials.toList(),
          'campaign': campaignVersion,
        }),
      );
    } catch (_) {
      // Platforms without mobile storage can still play the full campaign.
    }
  }
}
