import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart' show SynchronousFuture;
import 'package:flutter/widgets.dart';
import 'package:http/http.dart' as http;
import 'package:intl/intl.dart' show NumberFormat;
import 'package:intl/message_format.dart';

import '../platform/texts_native.dart' if (dart.library.js_interop) '../platform/texts_web.dart' as platform;
import 'strings.dart';
import 'texts.g.dart';

/// A better translation reaches a church without a new version. mypresenter.app has the texts that changed since this
/// release and whose English is still the same (tools/package/texts.py). The app asks for them once after it has
/// started, keeps them, and shows them from its next start. A text never changes under the hands of an operator.
///
/// main() turns this on. Tests and tools never ask the network.
bool fetchNewerTexts = false;

const LocalizationsDelegate<S> textsDelegate = _TextsDelegate();

class _TextsDelegate extends LocalizationsDelegate<S> {
  const _TextsDelegate();
  @override
  bool isSupported(Locale locale) => S.delegate.isSupported(locale);
  @override
  Future<S> load(Locale locale) => SynchronousFuture(_textsFor(locale));
  @override
  bool shouldReload(_TextsDelegate old) => false;
}

final _kept = <String, Map<int, String>>{};

S _textsFor(Locale locale) {
  final base = lookupS(locale), language = locale.toLanguageTag();
  if (language == 'en') return base; // English is the source: it changes only with a new version.
  final texts = _kept[language] ??= () {
    if (fetchNewerTexts) unawaited(_fetch(language));
    return readTexts(platform.keptTexts(language) ?? '') ?? const <int, String>{};
  }();
  return texts.isEmpty ? base : NewerTexts(base, texts);
}

Future<void> _fetch(String language) async {
  await Future<void>.delayed(const Duration(seconds: 5)); // The start of the app comes first.
  try {
    final answer = await http.get(platform.textsAddress('/texts/$textsId/$language.json')).timeout(const Duration(seconds: 20));
    final body = utf8.decode(answer.bodyBytes);
    if (answer.statusCode == 200 && readTexts(body) != null) platform.keepTexts(language, body);
  } catch (_) {
    // Without internet the texts that are here stay.
  }
}

/// The texts of a file by their number, or null when it is damaged or belongs to another version.
@visibleForTesting
Map<int, String>? readTexts(String body) {
  try {
    if (jsonDecode(body) case {'id': textsId, 'texts': final Map<String, dynamic> texts}) {
      return {for (final MapEntry(:key, :value) in texts.entries) int.parse(key): value as String};
    }
  } on FormatException {
    // Not JSON, or a number that is none.
  } on TypeError {
    // Something that is not a text.
  }
  return null;
}

abstract class TextsOver extends S {
  TextsOver(this.base, this.texts) : super(base.localeName);
  final S base;
  final Map<int, String> texts;

  String grouped(num n) => NumberFormat.decimalPattern(localeName).format(n);

  /// The newer text with its values, or null: then the text of this release shows.
  String? filled(int i, Map<String, Object> values) {
    var text = texts[i];
    if (text == null) return null;
    // In the texts of the app only braces have a meaning. MessageFormat also knows quotes and number signs.
    text = text.replaceAll("'", "''").replaceAll('#', "'#'");
    for (final name in values.keys) {
      if (name.endsWith('_')) text = text!.replaceAll('{${name.substring(0, name.length - 1)}}', '{$name}');
    }
    try {
      return MessageFormat(text!, locale: localeName).format(values);
    } catch (_) {
      return null;
    }
  }
}
