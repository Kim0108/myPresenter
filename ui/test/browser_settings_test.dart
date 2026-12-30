// Settings in a browser: the language is the visitor's own, the public demo shows the pages without changing
// anything, and a real booth keeps its settings to its own computer.
import 'package:flutter/widgets.dart' hide Element;
import 'package:flutter_localizations/flutter_localizations.dart' show GlobalWidgetsLocalizations;
import 'package:flutter_test/flutter_test.dart';
import 'package:mypresenter_ui/api/client.dart' show CoreError;
import 'package:mypresenter_ui/api/pb/api.pb.dart' hide Align;
import 'package:mypresenter_ui/design/theme.dart' show MpColor, MpTheme;
import 'package:mypresenter_ui/design/widgets.dart' show MpSwitch;
import 'package:mypresenter_ui/l10n/languages.dart' show firstLanguage;
import 'package:mypresenter_ui/l10n/strings.dart' show S;
import 'package:mypresenter_ui/settings/settings_sheet.dart' show SettingsSheet;
import 'package:mypresenter_ui/settings/setup.dart' show SetupController;
import 'package:mypresenter_ui/show/web_access.dart' show browserLocale;

import 'settings_test.dart' show SetupCore, done, settle, setupLoaded;
import 'support.dart';

/// As core/src/remote/web_policy.rs: a booth refuses its settings to a browser.
class BrowserCore extends SetupCore {
  BrowserCore({required this.demo}) { protocolMinor = 93; }
  final bool demo;

  @override
  Future<Response> request(Request r, {Duration timeout = const Duration(seconds: 5)}) {
    if (demo ? r.hasSetSettings() || r.hasSetBoothAccess() : r.hasGetSetup() || r.hasGetBoothAccess()) {
      requests.add(r);
      return Future.error(CoreError(ErrorCode.ERROR_CODE_REJECTED, 'This action requires the booth operator'));
    }
    return super.request(r, timeout: timeout);
  }
}

Future<BrowserCore> _open(WidgetTester tester, {required bool demo}) async {
  window(tester, const Size(1920, 1032));
  final core = BrowserCore(demo: demo);
  final (show, _) = await setupLoaded(tester, core: core);
  final setup = SetupController(show, browser: true);
  addTearDown(setup.dispose);
  addTearDown(() => browserLocale.value = const Locale('en'));
  final section = ValueNotifier('general');
  await tester.pumpWidget(ValueListenableBuilder(valueListenable: browserLocale, builder: (_, locale, _) => WidgetsApp(
    color: MpColor.bgBase, locale: locale, supportedLocales: S.supportedLocales,
    localizationsDelegates: const [S.delegate, GlobalWidgetsLocalizations.delegate],
    builder: (context, _) => MpTheme(textScale: 1, reducedMotion: false, highContrast: false, child: Overlay(initialEntries: [OverlayEntry(builder: (context) => ValueListenableBuilder(
      valueListenable: section, builder: (_, page, _) => SettingsSheet(
        setup: setup, section: page, onSelect: (v) => section.value = v, onClose: () {}, onScreens: () {}, onKeys: () {},
        onGuide: (_) {}, onFirstRun: null)))])),
  )));
  await settle(tester);
  await settle(tester);
  return core;
}

void main() {
  setUpAll(loadFonts);

  test('A first visit takes the first language of the browser that the app speaks', () {
    expect(firstLanguage(['id-ID', 'en-US']), 'id');
    expect(firstLanguage(['fr-FR', 'id']), 'id');
    expect(firstLanguage(['en-GB', 'id']), 'en');
    expect(firstLanguage(['zh-TW']), 'zh-TW');
    expect(firstLanguage(['zh-Hant-HK']), 'zh-TW');
    expect(firstLanguage(['zh-CN', 'ko']), 'en');
    expect(firstLanguage(const []), 'en');
  });

  testWidgets('The demo shows the settings, changes only the language of the visitor and says so', (tester) async {
    final core = await _open(tester, demo: true);
    const note = 'The demo only shows these settings. In the app on your own computer you can change all of them.';
    expect(find.text(note), findsOneWidget);
    await tester.tap(find.text('Cue, then Space'), warnIfMissed: false);
    await tester.tap(find.text('Audio'));
    await settle(tester);
    expect(find.text(note), findsOneWidget);
    expect(find.text('Gain (dB)'), findsOneWidget);
    await tester.tap(find.byType(MpSwitch).first, warnIfMissed: false);
    await settle(tester);
    expect(core.asked((r) => r.hasSetSettings() ? r : null), isEmpty);

    await tester.tap(find.text('General'));
    await settle(tester);
    await tester.tap(find.text('Bahasa Indonesia'));
    await settle(tester);
    expect(browserLocale.value, const Locale('id'));
    expect(find.text('Saat klik slide di Live'), findsOneWidget);
    expect(core.asked((r) => r.hasSetSettings() ? r : null), isEmpty, reason: 'other visitors and the booth keep their language');
    await done(tester);
  });

  testWidgets('With a real booth only the language is there, and where to find the rest', (tester) async {
    await _open(tester, demo: false);
    expect(find.text('Language'), findsOneWidget);
    expect(find.text('The other settings are on the booth computer. To change them, open Settings in the app there.'), findsOneWidget);
    expect(find.text('Audio'), findsNothing);
    expect(find.text('Slide click in Live'), findsNothing);
    await tester.tap(find.text('Bahasa Indonesia'));
    await settle(tester);
    expect(find.text('Bahasa'), findsOneWidget);
    await done(tester);
  });
}
