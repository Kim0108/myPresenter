import 'dart:async' show unawaited;
import 'dart:ui' show AppExitType;

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart' show ServicesBinding;
import 'package:flutter/widgets.dart';

import 'api/client.dart';
import 'app.dart';
import 'backgrounds/catalog.dart' show BackgroundCatalog;
import 'design/theme.dart' show ensureEditorFont;
import 'design/widgets.dart' show fieldNames;
import 'l10n/newer_texts.dart' show fetchNewerTexts;
import 'platform/desktop.dart';
import 'platform/direct_native.dart' if (dart.library.js_interop) 'platform/direct_web.dart';
import 'platform/window_frame.dart' show windowsUpdate;
import 'platform/windows.dart' show bindBrowserFieldNames;
import 'platform/recovery.dart';
import 'platform/rescue.dart';
import 'show/web_access.dart';
import 'state/engine_watch.dart';
import 'state/show.dart';

/// Options: --core ws://127.0.0.1:4710/api (the core on this computer by default), --lang en|id,
/// --supervised (started by mypresenter-start: closing the window quits the engine too).
void main(List<String> args) {
  fetchNewerTexts = true;
  if (kIsWeb) {
    WidgetsFlutterBinding.ensureInitialized();
    bindBrowserFieldNames(() {
      final focus = FocusManager.instance.primaryFocus;
      return focus == null ? null : fieldNames[focus];
    });
    _browser();
    return;
  }
  String? arg(String name) {
    final i = args.indexOf(name);
    return i >= 0 && i + 1 < args.length ? args[i + 1] : null;
  }

  WidgetsFlutterBinding.ensureInitialized();
  final core = arg('--core');
  final desktop = core == null ? DesktopCore.installed() : null;
  _operator(Uri.parse(core ?? 'ws://127.0.0.1:4710/api'), desktop: desktop,
    locale: Locale(arg('--lang') ?? 'en'), supervised: desktop != null || args.contains('--supervised'));
}

Widget _localizedBrowser(Widget Function(Locale) build) => ValueListenableBuilder<Locale>(
  valueListenable: browserLocale,
  builder: (_, locale, _) {
    if (locale.languageCode == 'zh') ensureEditorFont('', mandarin: true);
    return build(locale);
  },
);

void _browser({bool expired = false}) {
  runApp(_localizedBrowser((locale) => WebAccess(locale: locale, expired: expired, onConnected: (transferred) {
    final uri = Uri.base.resolve('/access/core').replace(scheme: Uri.base.scheme == 'https' ? 'wss' : 'ws');
    _operator(uri, locale: locale, transferred: transferred);
  })));
}

void _operator(Uri uri, {required Locale locale, bool supervised = false, bool transferred = false, DesktopCore? desktop}) {
  late final ShowController show;
  late final CoreClient client;
  client = CoreClient(
    uri,
    connector: desktop?.connect ?? (uri) => connectCore(uri, fastest: () => client.fastest),
    acceptsSession: desktop?.accepts,
    quiet: const Duration(milliseconds: kIsWeb ? 3500 : 1000),
    beat: kIsWeb ? const Duration(seconds: 1) : null,
    onSnapshot: (s) => show.onSnapshot(s),
    onEvent: (e) => show.onEvent(e),
    onTelemetry: (t) => show.onTelemetry(t),
    onAccessEnded: kIsWeb ? ({bool expired = false}) {
      EditRecovery.forgetBrowser();
      _browser(expired: expired);
    } : null,
  )..webControlTaken = transferred;
  watchNetwork(client.network);
  WidgetsFlutterBinding.ensureInitialized();
  show = ShowController(client, recovery: kIsWeb || supervised ? EditRecovery.open() : null,
    // The Windows supervisor closes this window when persistence finishes.
    onUpdateAccepted: desktop?.updating ?? (supervised && defaultTargetPlatform == TargetPlatform.windows ? windowsUpdate : null));
  if (supervised ? EngineRescue.installed() : null case final rescue?) {
    show.engine = EngineWatch(client.link, rescue, installer: (version) async {
      await show.recovery?.finish(); // unfinished work comes back in the new version
      show.installingUpdate.value = version;
      try {
        // The updater waits for its own process only. An old engine must not answer the new window.
        await desktop?.rest(true);
        if (!await rescue.install(version)) {
          await desktop?.rest(false);
          return false;
        }
        await show.onUpdateAccepted?.call();
        // The supervisor on Windows stops what is left of the engine when this window closes.
        await ServicesBinding.instance.exitApplication(AppExitType.required);
        return true;
      } finally {
        show.installingUpdate.value = null;
      }
    });
  }
  client.start();
  Widget app(Locale language) => MpApp(show: show, locale: language, supervised: supervised,
    beforeExitDialog: desktop?.reveal,
    stopCore: desktop == null ? null : () => desktop.stop(client.session));
  runApp(kIsWeb ? _localizedBrowser(app) : app(locale));
  WidgetsBinding.instance.addPostFrameCallback((_) => unawaited(BackgroundCatalog.load()));
}
