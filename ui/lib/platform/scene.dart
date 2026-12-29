import 'package:flutter/foundation.dart';

export 'scene_none.dart' if (dart.library.js_interop) 'scene_web.dart';

/// A preview in the Web app. The booth sends pictures, or what the browser needs to draw the screen itself.
class WebFeed extends ValueNotifier<Uint8List> {
  WebFeed(super.value);

  /// The booth's name for this preview while the browser can draw it. Null: only pictures.
  final scene = ValueNotifier<String?>(null);

  @override
  void dispose() {
    scene.dispose();
    super.dispose();
  }
}
