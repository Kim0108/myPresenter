import 'dart:convert';
import 'dart:io';

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mypresenter_ui/edit/edit_controller.dart' show LyricsField, plainPaste;
import 'package:mypresenter_ui/edit/lyrics.dart';

void main() {
  test('codes of another program are not lyrics', () {
    for (final e in jsonDecode(File('../contracts/myplan/lyric-codes.json').readAsStringSync()) as List) {
      expect(plainLyrics(e['pasted'] as String), e['words'], reason: e['pasted'] as String);
    }
  });

  test('a paste into the lyrics loses the codes and keeps the caret behind it', () {
    const pasted = 'Two<p style="page-break-after: always;"/>Three';
    final v = plainPaste.formatEditUpdate(
      const TextEditingValue(text: '[Verse 1]\nOne\n\nLast', selection: TextSelection.collapsed(offset: 14)),
      const TextEditingValue(text: '[Verse 1]\nOne\n$pasted\nLast', selection: TextSelection.collapsed(offset: 14 + pasted.length)),
    );
    expect(v.text, '[Verse 1]\nOne\nTwo\n\nThree\nLast');
    expect(v.selection.baseOffset, '[Verse 1]\nOne\nTwo\n\nThree'.length);
    expect(parseLyrics(v.text).single.slides.map((s) => s.text), ['One\nTwo', 'Three\nLast']);
  });

  test('a saved song keeps its words until someone changes them', () {
    const saved = '[Verse 1]\nOne<p style="page-break-after: always;"/>Two';
    expect((LyricsField()..text = saved).text, saved);
  });
}
