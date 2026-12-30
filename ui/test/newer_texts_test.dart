// Newer translations come from mypresenter.app under a number for each text. The numbers, the values in a text and
// the plurals have to give the same words as the texts that Flutter builds into the app.
import 'dart:convert';
import 'dart:io';

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mypresenter_ui/l10n/newer_texts.dart';
import 'package:mypresenter_ui/l10n/strings.dart';
import 'package:mypresenter_ui/l10n/texts.g.dart';

import '../tool/gen_texts.dart' as gen;
import 'texts.g.dart';

void main() {
  Map<String, dynamic> arb(String name) => jsonDecode(File('lib/l10n/app_$name.arb').readAsStringSync()) as Map<String, dynamic>;
  final names = arb('en').keys.where((k) => !k.startsWith('@')).toList();

  test('The generated files match app_en.arb: dart run tool/gen_texts.dart', () {
    gen.generate(File(gen.source).readAsStringSync()).forEach((path, text) =>
      expect(File(path).readAsStringSync().replaceAll('\r\n', '\n') == text, isTrue, reason: path));
  });

  for (final (file, locale) in [('en', const Locale('en')), ('id', const Locale('id')), ('zh_TW', const Locale('zh', 'TW'))]) {
    test('Every text of app_$file.arb reads the same from a file as from the app', () {
      final texts = arb(file), app = lookupS(locale);
      final from = {for (final (i, name) in names.indexed) if (texts[name] case final String text) i: text};
      // The texts below come from another language, so a text that does not come from the file shows.
      final fetched = NewerTexts(_Named(app), from);
      for (final (n, t) in [(0, 'other'), (1, "it's"), (2, 'zh_Hant'), (1234567, 'video'), (21, 'a {b} #1')]) {
        final expected = everyText(app, n, t), shown = everyText(fetched, n, t);
        for (final i in from.keys) {
          expect(shown[i], expected[i], reason: '${names[i]} with $n and $t');
        }
        expect(fetched.filled(-1, const {}), isNull);
      }
      expect(from.length, greaterThan(500));
    });
  }

  test('A damaged file, a file of another version and a damaged text leave the texts of the app', () {
    expect(readTexts(''), isNull);
    expect(readTexts('<html>'), isNull);
    expect(readTexts('{"id":"000000000000","texts":{"0":"x"}}'), isNull);
    expect(readTexts('{"id":"$textsId","texts":{"0":1}}'), isNull);
    expect(readTexts('{"id":"$textsId","texts":{"a":"x"}}'), isNull);
    expect(readTexts('{"id":"$textsId","texts":{"0":"x"}}'), {0: 'x'});
    final id = lookupS(const Locale('id'));
    final slides = names.indexOf('songImportFrom');
    expect(NewerTexts(id, {slides: '{n, plural, other{{n} lagu'}).songImportFrom('A', 2), id.songImportFrom('A', 2));
    expect(NewerTexts(id, {slides: '{n, plural, other{{n} lagu dari {name}}}'}).songImportFrom('A', 2), '2 lagu dari A');
  });
}

/// The language of [app] with the texts of English.
class _Named extends NewerTexts {
  _Named(S app) : super(lookupS(const Locale('en')), const {}) { _name = app.localeName; }
  late final String _name;
  @override
  String get localeName => _name;
}
