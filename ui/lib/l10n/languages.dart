import 'package:flutter/widgets.dart' show Locale;

import 'strings.dart';

/// The code that settings.json and the browser keep, and the name in the language itself.
/// A new character in a name also goes into assets/fonts/language-names.otf, which the Web app draws it with.
const _languages = [('en', 'English'), ('id', 'Bahasa Indonesia'), ('zh-TW', '繁體中文（台灣）')];

Locale operatorLocale(String code) {
  final [language, ...region] = code.split('-');
  return Locale(language, region.firstOrNull);
}

/// The language for somebody who has not chosen one: the first of the browser's languages that this app speaks.
String firstLanguage(Iterable<String> wanted) {
  for (final tag in wanted) {
    final parts = tag.toLowerCase().split('-');
    if (parts.first == 'en' || parts.first == 'id') return parts.first;
    // Only readers of traditional characters: the app has no simplified ones yet.
    if (parts.first == 'zh' && parts.skip(1).any(const {'tw', 'hk', 'mo', 'hant'}.contains)) return 'zh-TW';
  }
  return 'en';
}

/// The choice of language. One joins it when its texts begin, with its own word for "Language": before that it shows English.
final operatorLanguages = [
  for (final l in _languages)
    if (l.$1 == 'en' || lookupS(operatorLocale(l.$1)).setLanguage != lookupS(const Locale('en')).setLanguage) l,
];
