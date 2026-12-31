// The side panels can hide for a while (docs/ui/ia.md). The monitors of Live, what is on air in Edit, Next and the
// clears stay, and what needs a hidden panel brings it back.
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mypresenter_ui/api/pb/api.pb.dart' show LiveGraphic;
import 'package:mypresenter_ui/design/logo.dart' show TitleLogo;
import 'package:mypresenter_ui/design/widgets.dart' show MpButton;
import 'package:mypresenter_ui/edit/song_order.dart' show SongOrderList;
import 'package:mypresenter_ui/edit/storyboard.dart' show EditInspector, EditRail, Storyboard;
import 'package:mypresenter_ui/show/air_pane.dart' show Clears, EditLiveCue, MultiView;
import 'package:mypresenter_ui/show/graphic.dart' show GraphicAction;
import 'package:mypresenter_ui/show/playlist_pane.dart' show RundownRail;
import 'package:mypresenter_ui/show/show_screen.dart';
import 'package:mypresenter_ui/show/slides_pane.dart' show LiveNextCue, SlidesPane;
import 'package:mypresenter_ui/state/show.dart' show ShowController;
import 'package:mypresenter_ui/show/strip.dart' show ServiceStrip;

import 'support.dart';

Finder _button(String label) => find.byWidgetPredicate((w) => w is MpButton && w.semanticLabel == label);

Future<void> _press(WidgetTester tester, String label) async {
  await tester.tap(_button(label));
  await tester.pumpAndSettle();
}

Future<void> _keys(WidgetTester tester, {bool shift = false}) async {
  await tester.sendKeyDownEvent(LogicalKeyboardKey.controlLeft);
  if (shift) await tester.sendKeyDownEvent(LogicalKeyboardKey.shiftLeft);
  await tester.sendKeyEvent(LogicalKeyboardKey.keyB);
  if (shift) await tester.sendKeyUpEvent(LogicalKeyboardKey.shiftLeft);
  await tester.sendKeyUpEvent(LogicalKeyboardKey.controlLeft);
  await tester.pumpAndSettle();
}

Future<(ShowController, FakeCore)> _open(WidgetTester tester, Size size, {int minor = 61}) async {
  await tester.runAsync(loadFonts);
  window(tester, size);
  final (show, core) = await loadedRundown(tester, fake: FakeCore()..protocolMinor = minor);
  show.onTelemetry(rundownTelemetry(slide: 0));
  await tester.pumpWidget(app(show));
  await tester.pumpAndSettle();
  core.sent.clear();
  return (show, core);
}

Future<void> _edit(WidgetTester tester) async {
  await tester.sendKeyEvent(LogicalKeyboardKey.f12);
  await tester.pumpAndSettle();
}

Future<void> _done(WidgetTester tester) async {
  await tester.pumpWidget(const SizedBox());
  await tester.pump(const Duration(seconds: 10));
}

void main() {
  const both = TargetPlatformVariant({TargetPlatform.macOS, TargetPlatform.windows});

  testWidgets('the highlight of the rundown button does not touch the wordmark', (tester) async {
    for (final size in const [Size(1512, 949), Size(1920, 1032), Size(1024, 560)]) {
      await _open(tester, size);
      final button = tester.getRect(_button('Hide the rundown')), logo = tester.getRect(find.byType(TitleLogo));
      expect(logo.left - button.right, greaterThanOrEqualTo(8), reason: '$size');
      await _edit(tester);
      expect(tester.getRect(find.byType(TitleLogo)).left, logo.left, reason: 'the wordmark keeps its place in Edit, $size');
      await _done(tester);
    }
  }, variant: both);

  for (final size in const [Size(1366, 768), Size(1512, 949), Size(1920, 1032), Size(1024, 560)]) {
    testWidgets('Live hides the rundown and keeps the monitors, Next and the clears at ${size.width}', (tester) async {
      final (_, core) = await _open(tester, size);
      final fixed = [MultiView, ServiceStrip, Clears];
      final before = [for (final type in fixed) tester.getRect(find.byType(type))];
      final slides = tester.getRect(find.byType(SlidesPane));
      expect(find.byType(RundownRail), findsOneWidget);
      expect(_button('Hide the card details'), findsNothing, reason: 'the monitors have no button');

      await _press(tester, 'Hide the rundown');
      expect(find.byType(RundownRail), findsNothing);
      expect([for (final type in fixed) tester.getRect(find.byType(type))], before);
      expect(tester.getRect(find.byType(SlidesPane)).left, 0);
      expect(tester.getRect(find.byType(SlidesPane)).right, slides.right);

      await _keys(tester);
      expect(find.byType(RundownRail), findsOneWidget);
      expect(tester.getRect(find.byType(SlidesPane)), slides);
      await _keys(tester, shift: true);
      expect(find.byType(MultiView), findsOneWidget, reason: 'no key hides the monitors');
      expect(core.sent, isEmpty);

      // Space still goes to the show after a click on the button.
      await _press(tester, 'Hide the rundown');
      await tester.sendKeyEvent(LogicalKeyboardKey.space);
      await tester.pumpAndSettle();
      expect(core.sent, hasLength(1));
      expect(find.byType(RundownRail), findsNothing);
      await _done(tester);
    }, variant: both);

    testWidgets('Edit hides both panels and keeps what is on air at ${size.width}', (tester) async {
      final (_, core) = await _open(tester, size);
      await _edit(tester);
      final fixed = [EditLiveCue, LiveNextCue, Clears];
      final before = [for (final type in fixed) tester.getRect(find.byType(type))];

      await _press(tester, 'Hide the card details');
      expect(find.byType(EditInspector), findsNothing);
      expect(find.byType(EditRail), findsOneWidget);
      expect([for (final type in fixed) tester.getRect(find.byType(type))], before, reason: 'what is on air keeps its place');

      await _press(tester, 'Hide the left panel');
      expect(find.byType(EditRail), findsNothing);
      expect([for (final type in fixed) tester.getRect(find.byType(type))], before);
      expect(tester.getSize(find.byType(Storyboard)).width, size.width);

      await _keys(tester);
      await _keys(tester, shift: true);
      expect(find.byType(EditRail), findsOneWidget);
      expect(find.byType(EditInspector), findsOneWidget);
      expect(core.sent, isEmpty);
      await _done(tester);
    }, variant: both);
  }

  testWidgets('Each page has its own panels, and the app starts with all of them', (tester) async {
    final (show, _) = await _open(tester, const Size(1366, 768));
    await _edit(tester);
    await _keys(tester);
    await _keys(tester, shift: true);
    await _edit(tester);
    expect(find.byType(RundownRail), findsOneWidget, reason: 'work in Edit does not take the rundown away');
    await _keys(tester);
    await _edit(tester);
    expect(find.byType(EditRail), findsNothing);
    expect(find.byType(EditInspector), findsNothing);
    await tester.pumpWidget(const SizedBox());
    await tester.pumpWidget(app(show));
    await tester.pumpAndSettle();
    expect(find.byType(ShowScreen), findsOneWidget);
    expect(find.byType(RundownRail), findsOneWidget);
    await _edit(tester);
    expect(find.byType(EditRail), findsOneWidget);
    expect(find.byType(EditInspector), findsOneWidget);
    await _done(tester);
  });

  testWidgets('What opens in the card details brings them back', (tester) async {
    await _open(tester, const Size(1366, 768));
    await _edit(tester);
    final text = find.descendant(of: find.byType(Storyboard), matching: find.text('Lagu Kedua')).first;
    await tester.tap(text);
    await tester.pumpAndSettle();
    await _press(tester, 'Hide the card details');
    await tester.tap(find.descendant(of: find.byType(Storyboard), matching: find.text('Bacaan Alkitab')).first);
    await tester.pumpAndSettle();
    expect(find.byType(EditInspector), findsNothing, reason: 'a click on a card changes nothing');
    await tester.tap(find.byWidgetPredicate((w) => w is MpButton && w.semanticLabel != null && w.semanticLabel!.startsWith('Add')).first);
    await tester.pumpAndSettle();
    expect(find.byType(EditInspector), findsOneWidget);
    await _done(tester);
  });

  testWidgets('The end of a card selection leaves the hidden card details hidden', (tester) async {
    await _open(tester, const Size(1366, 768));
    await _edit(tester);
    await _press(tester, 'Hide the card details');
    await tester.sendKeyDownEvent(LogicalKeyboardKey.controlLeft);
    await tester.tap(find.descendant(of: find.byType(Storyboard), matching: find.text('Lagu Kedua')).first);
    await tester.sendKeyUpEvent(LogicalKeyboardKey.controlLeft);
    await tester.pumpAndSettle();
    expect(find.byType(EditInspector), findsOneWidget, reason: 'the actions for several cards are there');
    await _press(tester, 'Hide the card details');
    await tester.sendKeyEvent(LogicalKeyboardKey.escape);
    await tester.pumpAndSettle();
    expect(find.byType(EditInspector), findsNothing);
    await _done(tester);
  });

  testWidgets('A small window shows Song order in the place of the hidden rundown', (tester) async {
    await _open(tester, const Size(1024, 700));
    await _press(tester, 'Hide the rundown');
    final order = find.byWidgetPredicate((w) => w is MpButton && (w.tooltip ?? '').startsWith('Song order'));
    await tester.tap(order.first);
    await tester.pumpAndSettle();
    expect(find.byType(SongOrderList), findsOneWidget);
    expect(find.byType(RundownRail), findsNothing);
    await tester.sendKeyEvent(LogicalKeyboardKey.escape);
    await tester.pumpAndSettle();
    expect(find.byType(SongOrderList), findsNothing);
    expect(find.byType(RundownRail), findsNothing);
    await _done(tester);
  });

  testWidgets('A graphic on air keeps its control without the rundown', (tester) async {
    final (show, _) = await _open(tester, const Size(1366, 768));
    show.onTelemetry(rundownTelemetry(slide: 0)..graphic = LiveGraphic(screenId: 'bc', headline: 'Pdt. Andreas'));
    await tester.pumpAndSettle();
    final hide = find.descendant(of: find.byType(GraphicAction), matching: find.byType(MpButton));
    final count = hide.evaluate().length;
    expect(count, greaterThan(0));
    await _press(tester, 'Hide the rundown');
    expect(hide, findsNWidgets(count));
    expect(tester.takeException(), isNull);
    await _done(tester);
  });
}
