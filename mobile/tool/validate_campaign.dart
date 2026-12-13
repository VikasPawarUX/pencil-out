import 'dart:convert';
import 'dart:io';

import 'package:pencilout/src/level_catalog.dart';
import 'package:pencilout/src/level_validation.dart';

Future<void> main(List<String> args) async {
  final emit = args.contains('--json');
  final inputs = args.where((arg) => arg != '--json');
  final path = inputs.isEmpty ? levelFolder : inputs.single;
  final boards = Directory(path).existsSync()
      ? await readLevelFiles(
          Directory(path).listSync().whereType<File>().map((f) => f.path),
          (file) => File(file).readAsString(),
        )
      : (jsonDecode(File(path).readAsStringSync()) as List)
            .cast<Map<String, dynamic>>();
  final levels = campaignLevels(boards);
  for (final level in levels) {
    for (final issue in levelErrors(level)) {
      stderr.writeln('Level ${level.number} — $issue');
      exitCode = 1;
    }
  }
  if (exitCode == 0) {
    stdout.writeln(
      emit ? jsonEncode(boards) : 'Validated ${levels.length} levels',
    );
  }
}
