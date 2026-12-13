import 'dart:convert';

import 'level.dart';

const levelFolder = 'assets/original/levels/';
const levelArtFolder = 'assets/original/level_art';

/// Progress and level selection use one-based sequential level numbers.
Future<List<Map<String, dynamic>>> readLevelFiles(
  Iterable<String> paths,
  Future<String> Function(String) read,
) async {
  final files = <int, String>{};
  for (final path in paths) {
    final name = path.split('/').last;
    if (!name.endsWith('.json')) continue;
    final match = RegExp(r'^Level_(\d+)\.json$').firstMatch(name);
    if (match == null) {
      throw FormatException('Expected Level_NN.json, got $name');
    }
    final id = int.parse(match[1]!);
    if (id < 1 || files.containsKey(id)) {
      throw FormatException('Invalid or duplicate level in $name');
    }
    files[id] = path;
  }
  if (files.isEmpty) throw const FormatException('No levels found');
  return Future.wait(
    List.generate(files.length, (index) async {
      final id = index + 1;
      final path = files[id];
      if (path == null) throw FormatException('Missing level $id');
      final data = jsonDecode(await read(path)) as Map<String, dynamic>;
      if (data['level'] != id) {
        throw FormatException('Expected level $id in $path');
      }
      return data;
    }),
  );
}

List<Level> campaignLevels(List<Map<String, dynamic>> boards) => boards
    .map((board) => Level.fromJson(board, authored: true))
    .toList(growable: false);

const tutorialLevels = {
  1: 'tipSlide',
  2: 'tipBump',
  3: 'tipDouble',
  6: 'tipWoodBlock',
  9: 'tipHole',
  12: 'tipTape',
  15: 'tipGhost',
  20: 'tipBounce',
};
