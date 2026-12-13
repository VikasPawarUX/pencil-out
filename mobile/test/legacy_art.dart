import 'dart:io';
import 'package:flutter/services.dart';
import 'package:pencilout/src/campaign_art.dart';
import 'package:pencilout/src/level_catalog.dart';

// Keep the large regression fixtures out of the mobile asset bundle.
class _LegacyBundle extends CachingAssetBundle {
  @override
  Future<ByteData> load(String key) async => ByteData.sublistView(
    await File(
      key.replaceFirst(levelArtFolder, 'assets/original/campaign'),
    ).readAsBytes(),
  );
}

Future<CampaignArt> legacyArt(
  int number, {
  bool pencilDetail = false,
  int? decodeDensity,
}) => CampaignArt.load(
  number,
  bundle: _LegacyBundle(),
  pencilDetail: pencilDetail,
  decodeDensity: decodeDensity,
);
