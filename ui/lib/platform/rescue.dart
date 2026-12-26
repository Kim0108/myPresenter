import 'rescue_native.dart' if (dart.library.js_interop) 'rescue_web.dart' as platform;

/// What this window can do itself when the engine on its own computer keeps stopping (#23). The engine
/// normally looks for updates, and one that ends after a second never finishes a download.
abstract interface class EngineRescue {
  /// Null in a browser and beside a development engine.
  static EngineRescue? installed() => platform.installed();

  /// Looks for a newer version and downloads it. Null: this is the newest. Throws when it could not look.
  Future<String?> fetch(void Function(int percent) progress);

  /// Hands [version] to the updater. False: it was refused, and this version stays.
  Future<bool> install(String version);

  /// Shows core.log in the file manager.
  Future<void> showLog();
}
