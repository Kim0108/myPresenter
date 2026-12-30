import 'package:web/web.dart' as web;

/// The page may only ask its own address. access.mypresenter.app passes the question on.
Uri textsAddress(String path) => Uri.base.resolve(path);

String _key(String language) => 'myPresenter.texts.$language';

String? keptTexts(String language) {
  try {
    return web.window.localStorage.getItem(_key(language));
  } catch (_) {
    return null; // Storage can be disabled.
  }
}

void keepTexts(String language, String body) {
  try {
    web.window.localStorage.setItem(_key(language), body);
  } catch (_) {
    // Storage can be disabled or full. The texts of this release stay.
  }
}
