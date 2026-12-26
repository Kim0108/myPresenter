// #23: an engine that stops after a second never downloads its own repair, so the window does.
@TestOn('vm')
library;

import 'dart:async';
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mypresenter_ui/api/client.dart';
import 'package:mypresenter_ui/design/widgets.dart';
import 'package:mypresenter_ui/platform/rescue.dart';
import 'package:mypresenter_ui/platform/rescue_native.dart';
import 'package:mypresenter_ui/state/engine_watch.dart';
import 'package:mypresenter_ui/state/show.dart';

import 'support.dart';

class FakeRescue implements EngineRescue {
  Completer<String?> answer = Completer();
  void Function(int)? progress;
  int fetches = 0, logs = 0;
  final installed = <String>[];
  bool takes = true;

  @override
  Future<String?> fetch(void Function(int percent) progress) {
    fetches++;
    this.progress = progress;
    return answer.future;
  }

  @override
  Future<bool> install(String version) async {
    installed.add(version);
    return takes;
  }

  @override
  Future<void> showLog() async => logs++;
}

void main() {
  late DateTime now;
  Future<void> pass(WidgetTester tester, Duration d) async {
    now = now.add(d);
    await tester.pump(d);
  }

  testWidgets('Two crashes and a start with plain graphics are left to the supervisor', (tester) async {
    now = DateTime(2026);
    final link = ValueNotifier(Link.connecting), rescue = FakeRescue();
    final watch = EngineWatch(link, rescue, installer: rescue.install)..clock = () => now;
    link.value = Link.lost;
    await pass(tester, const Duration(seconds: 8));
    for (var crash = 0; crash < 2; crash++) {
      link.value = Link.ok;
      await pass(tester, const Duration(seconds: 2));
      link.value = Link.lost;
      await pass(tester, const Duration(seconds: 6));
    }
    link.value = Link.ok;
    link.value = Link.slow;
    link.value = Link.ok;
    await pass(tester, const Duration(minutes: 5));
    expect((rescue.fetches, watch.state.value), (0, Rescue.none));

    // One crash each hour is no reason either.
    for (var hour = 0; hour < 4; hour++) {
      link.value = Link.lost;
      await pass(tester, const Duration(seconds: 5));
      link.value = Link.ok;
      await pass(tester, const Duration(hours: 1));
    }
    expect(rescue.fetches, 0);
    watch.dispose();
  });

  testWidgets('The third crash in two minutes, or half a minute of silence, fetches a newer version once', (tester) async {
    now = DateTime(2026);
    final link = ValueNotifier(Link.ok), rescue = FakeRescue();
    final watch = EngineWatch(link, rescue, installer: rescue.install)..clock = () => now;
    for (var crash = 0; crash < 3; crash++) {
      expect(rescue.fetches, 0);
      link.value = Link.lost;
      await pass(tester, const Duration(seconds: 6));
      if (crash < 2) link.value = Link.ok;
      await pass(tester, const Duration(seconds: 12)); // longer than "steady": the crashes still count
    }
    expect((rescue.fetches, watch.state.value), (1, Rescue.looking));
    rescue.progress!(40);
    expect(watch.percent.value, 40);
    // The engine shows up for a moment and stops again. The download goes on.
    link.value = Link.ok;
    await pass(tester, const Duration(seconds: 11));
    expect(watch.state.value, Rescue.none);
    link.value = Link.lost;
    await pass(tester, const Duration(seconds: 1));
    expect((rescue.fetches, watch.state.value), (1, Rescue.looking));
    rescue.answer.complete('9.9.9');
    await pass(tester, Duration.zero);
    expect((watch.state.value, watch.version, watch.percent.value), (Rescue.ready, '9.9.9', null));
    watch.dispose();

    final silent = FakeRescue();
    final other = EngineWatch(ValueNotifier(Link.connecting), silent, installer: silent.install);
    await tester.pump(EngineWatch.patience - const Duration(seconds: 1));
    expect(silent.fetches, 0);
    await tester.pump(const Duration(seconds: 1));
    expect(silent.fetches, 1);
    silent.answer.completeError(const ProcessException('mypresenter', [], 'no network'));
    await tester.pump();
    expect(other.state.value, Rescue.failed);
    other.dispose();
  });

  Finder button(String label) => find.byWidgetPredicate((w) => w is MpButton && w.label == label);
  Future<void> settle(WidgetTester tester) async {
    for (var i = 0; i < 6; i++) { await tester.pump(const Duration(milliseconds: 100)); }
  }

  testWidgets('The window says what happens, asks once, and goes away when the engine is back', (tester) async {
    window(tester, const Size(1920, 1032));
    final core = FakeCore(), rescue = FakeRescue();
    final show = ShowController(core)..onSnapshot(snapshot());
    show.engine = EngineWatch(core.link, rescue, installer: rescue.install);
    await tester.pumpWidget(app(show));
    await settle(tester);
    core.link.value = Link.lost;
    await settle(tester);
    expect(find.text('Core not answering'), findsOneWidget);
    await tester.pump(EngineWatch.patience);
    await settle(tester);
    expect(find.text('Core not answering. Looking for an update…'), findsOneWidget);
    rescue.progress!(40);
    await settle(tester);
    expect(find.text('Core not answering. Downloading an update: 40%'), findsOneWidget);
    rescue.answer.complete('9.9.9');
    await settle(tester);
    expect(find.text('The core does not answer'), findsOneWidget);
    await tester.tap(button('Show the log file'));
    await settle(tester);
    expect((rescue.logs, rescue.installed.length), (1, 0));
    expect(find.text('The core does not answer'), findsNothing, reason: 'answered');

    // Back for good: a new failure asks again, because this one was not declined.
    core.link.value = Link.ok;
    await tester.pump(EngineWatch.steady);
    await settle(tester);
    rescue.answer = Completer()..complete('9.9.10');
    core.link.value = Link.lost;
    await tester.pump(EngineWatch.patience);
    await settle(tester);
    expect(button('Install 9.9.10'), findsOneWidget);
    core.link.value = Link.ok;
    await tester.pump(EngineWatch.steady);
    await settle(tester);
    expect(button('Install 9.9.10'), findsNothing, reason: 'the engine is back');
    core.link.value = Link.lost;
    await tester.pump(EngineWatch.patience);
    await settle(tester);

    // The updater refuses: the way by hand comes next.
    rescue.takes = false;
    await tester.tap(button('Install 9.9.10'));
    await settle(tester);
    expect(rescue.installed, ['9.9.10']);
    expect(button('Open the download page'), findsOneWidget);
    await tester.sendKeyEvent(LogicalKeyboardKey.escape);
    await settle(tester);
    expect(button('Open the download page'), findsNothing);
    show.engine!.dispose();
    await tester.pumpWidget(const SizedBox());
    await tester.pump(const Duration(seconds: 10));
  });

  test('The helper process: progress, a version, nothing newer and a refusal', () async {
    final dir = Directory.systemTemp.createTempSync('mp-rescue');
    addTearDown(() => dir.deleteSync(recursive: true));
    RescueProcess engine(String script) {
      final file = File('${dir.path}/engine')..writeAsStringSync('#!/bin/sh\n$script\n');
      Process.runSync('chmod', ['+x', file.path]);
      return RescueProcess(file.path, '${dir.path}/core.log');
    }
    final seen = <int>[];
    expect(await engine(r'[ "$1" = --fetch-update ] || exit 9; echo "update 9.9.9 downloaded"; echo "percent 7"; echo "percent 100"; echo "ready 9.9.9"')
        .fetch(seen.add), '9.9.9');
    expect(seen, [7, 100]);
    expect(await engine('echo none').fetch(seen.add), isNull);
    await expectLater(engine('echo no network >&2; exit 2').fetch(seen.add),
        throwsA(isA<ProcessException>().having((e) => e.message, 'message', 'no network')));
    await expectLater(engine('exit 0').fetch(seen.add), throwsA(isA<ProcessException>()), reason: 'an old engine without this mode');
    expect(await engine(r'[ "$1 $2" = "--apply-update 9.9.9" ]').install('9.9.9'), isTrue);
    expect(await engine('exit 2').install('9.9.9'), isFalse);
  }, skip: Platform.isWindows);
}
