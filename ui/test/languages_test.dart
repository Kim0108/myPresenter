// What a new language of the operator app needs before and after its first texts.
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mypresenter_ui/help/guide.dart';
import 'package:mypresenter_ui/l10n/languages.dart';
import 'package:mypresenter_ui/l10n/strings.dart';
import 'package:mypresenter_ui/state/show.dart';

void main() {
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
}
