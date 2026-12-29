import 'package:flutter/foundation.dart';

import '../api/pb/api.pb.dart' show WebScene;

/// The drawing engine for a browser. The desktop apps show the core's own textures.
class SceneEngine {
  static final instance = SceneEngine();
  final format = ValueNotifier<int>(0);
  void start() {}
  void begin() {}
  void receive(WebScene part) {}
  void keep(List<String> previews) {}
  void behind(bool on) {}
}
