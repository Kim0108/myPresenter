import 'dart:io';

import 'profile.dart';

Uri textsAddress(String path) => Uri.https('mypresenter.app', path);

File? _file(String language) => switch (boothFolder) { null => null, final folder => File('$folder/texts-$language.json') };

String? keptTexts(String language) {
  try {
    return _file(language)?.readAsStringSync();
  } on FileSystemException {
    return null;
  }
}

void keepTexts(String language, String body) {
  final file = _file(language);
  if (file == null) return;
  final next = File('${file.path}.$pid.tmp');
  try {
    next.writeAsStringSync(body, flush: true);
    next.renameSync(file.path);
  } on FileSystemException {
    // The next start asks again.
  }
}
