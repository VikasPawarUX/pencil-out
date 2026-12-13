import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pencilout/src/board_frame.dart';
import 'package:pencilout/src/level.dart';

void main() {
  final levels = Level.decodeCatalog(
    File('assets/original/curatedLevels.json').readAsStringSync(),
  );

  test('all 100 source atlases contain every original puzzle piece', () {
    for (final level in levels) {
      final base = 'assets/original/campaign/board-${level.number}';
      final data =
          jsonDecode(File('$base.json').readAsStringSync())
              as Map<String, dynamic>;
      final entries = data['entries'] as Map<String, dynamic>;
      expect(data['level'], level.number);
      expect(entries, contains('board'));
      for (final pencil in level.pencils) {
        expect(
          entries,
          contains('pencil-${pencil.id}'),
          reason: 'Level ${level.number}',
        );
        if (pencil.ghostFrom != null)
          expect(entries, contains('ghost-${pencil.id}'));
        if ((pencil.partner ?? -1) > pencil.id)
          expect(entries, contains('tape-${pencil.id}'));
      }
      for (final block in level.woodBlocks) {
        expect(entries, contains('block-${block.id}'));
      }
      expect(
        entries.keys.where((name) => name.startsWith('eraser-')),
        isEmpty,
        reason: 'Level ${level.number} still has rubber art',
      );
      for (var i = 0; i < level.portals.length; i++) {
        expect(entries, contains('portal-$i-open'));
        expect(entries, contains('portal-$i-closed'));
      }

      final file = File('$base.png').openSync();
      final header = ByteData.sublistView(file.readSync(24));
      file.closeSync();
      for (final record in entries.values.cast<List>()) {
        expect(record[0] + record[2], lessThanOrEqualTo(header.getUint32(16)));
        expect(record[1] + record[3], lessThanOrEqualTo(header.getUint32(20)));
      }
    }
  });

  test('every level includes its high-density pencil artwork', () {
    for (final level in levels) {
      final base = 'assets/original/campaign/pencils-${level.number}';
      final data =
          jsonDecode(File('$base.json').readAsStringSync())
              as Map<String, dynamic>;
      final entries = data['entries'] as Map<String, dynamic>;
      expect(data['level'], level.number);
      expect(File('$base.webp').lengthSync(), greaterThan(0));
      for (final pencil in level.pencils) {
        expect(entries, contains('pencil-${pencil.id}'));
      }
    }
  });

  test('all boards fit portrait, landscape, and tablet safe areas', () {
    const configurations = [
      (Size(320, 568), EdgeInsets.only(top: 20)),
      (Size(390, 844), EdgeInsets.only(top: 59, bottom: 34)),
      (Size(844, 390), EdgeInsets.fromLTRB(59, 0, 59, 21)),
      (Size(834, 1194), EdgeInsets.fromLTRB(0, 24, 0, 20)),
      (Size(1200, 700), EdgeInsets.zero),
    ];
    for (final level in levels) {
      final data =
          jsonDecode(
                File(
                  'assets/original/campaign/board-${level.number}.json',
                ).readAsStringSync(),
              )
              as Map<String, dynamic>;
      final board = (data['entries'] as Map)['board'] as List;
      final pixels = (data['size'] as num) / (data['span'] as num);
      for (final (size, safe) in configurations) {
        final frame = BoardFrame(level, size, safe);
        final scale = frame.pixelsPerUnit / pixels;
        final origin =
            frame.boardCenter + Offset(board[4] * scale, board[5] * scale);
        final area = origin & Size(board[2] * scale, board[3] * scale);
        final reason = 'Level ${level.number}, $size';
        expect(area.left, greaterThanOrEqualTo(safe.left), reason: reason);
        expect(area.top, greaterThanOrEqualTo(safe.top), reason: reason);
        expect(
          area.right,
          lessThanOrEqualTo(size.width - safe.right),
          reason: reason,
        );
        expect(
          area.bottom,
          lessThanOrEqualTo(size.height - safe.bottom),
          reason: reason,
        );
      }
    }
  });
}
