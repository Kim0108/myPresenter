// What a new language of the operator app needs before and after its first texts.
import 'dart:io';

import 'package:flutter/services.dart' show FontLoader;
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mypresenter_ui/design/icons.dart';
import 'package:mypresenter_ui/design/theme.dart';
import 'package:mypresenter_ui/design/widgets.dart';
import 'package:mypresenter_ui/editors/fields.dart' show SlidePager;
import 'package:mypresenter_ui/help/guide.dart';
import 'package:mypresenter_ui/l10n/languages.dart';
import 'package:mypresenter_ui/l10n/strings.dart';
import 'package:mypresenter_ui/state/show.dart';

void main() {
  // The test font draws every letter as a square. The width of a text needs the real one.
  setUpAll(() => (FontLoader(MpFont.text.first)
    ..addFont(Future.value(File('assets/fonts/Inter-latin.ttf').readAsBytesSync().buffer.asByteData()))).load());

  test('the saved code and the locale of the app are the same language', () {
    for (final locale in S.supportedLocales) {
      expect(operatorLocale(locale.toLanguageTag()), locale);
    }
  });

  test('a language is in the choice only when its texts have begun', () {
    final english = lookupS(const Locale('en')).setLanguage;
    expect(operatorLanguages.map((l) => l.$1), containsAllInOrder(['en', 'id']));
    for (final (code, _) in operatorLanguages.skip(1)) {
      expect(lookupS(operatorLocale(code)).setLanguage, isNot(english), reason: code);
    }
  });

  test('a language without a guide of its own opens the English one', () {
    expect(keysPage('zh').lang, 'en');
    expect(searchGuide('zh', 'song'), searchGuide('en', 'song'));
    expect(keysPage('id').lang, 'id');
  });

  test('dates follow the order of the language', () {
    addTearDown(() => setDateLanguage('en'));
    final day = DateTime(2026, 12, 28);
    for (final (language, date) in [('en', '28 Dec 2026'), ('id', '28 Des 2026'), ('zh', '2026年12月28日')]) {
      setDateLanguage(language);
      expect(operatorDate(day), date);
    }
  });

  for (final (tip, name) in [
    ('Add song. Opens a list. Nothing is added.', 'Add song'),
    ('加入歌曲。開啟清單。什麼都不會加入。', '加入歌曲'),
  ]) {
    testWidgets('a button is called by the first sentence of its tooltip: $name', (tester) async {
      final semantics = tester.ensureSemantics();
      await tester.pumpWidget(WidgetsApp(color: const Color(0xff232323), builder: (_, _) => MpTheme(
        reducedMotion: true, textScale: 1, highContrast: false,
        child: Center(child: MpButton(icon: MpIcons.arrowRight, tooltip: tip, keys: 'F9', onPressed: () {})))));
      expect(find.bySemanticsLabel(name), findsOneWidget);
      final tooltip = tester.widget<MpTooltip>(find.byType(MpTooltip));
      expect(tooltip.message, startsWith('$name (F9)'));
      semantics.dispose();
    });
  }

  for (final (locale, position) in [(const Locale('en'), 'Slide 3 of 24'), (const Locale('zh', 'TW'), '3 / 24')]) {
    testWidgets('the number of slides is never cut off: $locale', (tester) async {
      await tester.pumpWidget(WidgetsApp(color: const Color(0xff232323), locale: locale,
        supportedLocales: S.supportedLocales, localizationsDelegates: S.localizationsDelegates,
        builder: (_, _) => MpTheme(reducedMotion: true, textScale: 1, highContrast: false, child: Overlay(initialEntries: [
          OverlayEntry(builder: (_) => Center(child: SlidePager(order: null, count: 24, index: 2, select: (_) {}))),
        ]))));
      await tester.pumpAndSettle();
      expect(find.text(position), findsOneWidget);
    });
  }
}
