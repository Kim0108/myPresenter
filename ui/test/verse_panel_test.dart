// The verses beside a presentation: its slides stay in the centre while a verse is on air, and the slide to which
// the next press goes back is marked.
import 'dart:async';

import 'package:fixnum/fixnum.dart';
import 'package:flutter/gestures.dart' show PointerDeviceKind, kSecondaryMouseButton;
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart' hide Action, Element;
import 'package:flutter_test/flutter_test.dart' hide group;
import 'package:mypresenter_ui/api/client.dart' show CoreError;
import 'package:mypresenter_ui/api/pb/api.pb.dart' hide Align;
import 'package:mypresenter_ui/design/widgets.dart' show MpTextField, Pressable;
import 'package:mypresenter_ui/show/slide_tile.dart';
import 'package:mypresenter_ui/show/verse_panel.dart';
import 'package:mypresenter_ui/state/show.dart';

import 'support.dart';

/// A sermon of three pages with a reading after it in the same segment.
Snapshot _sermon() {
  final snap = sundayRundownSnapshot();
  for (final segment in snap.rundowns.first.segments) {
    for (final it in segment.items) {
      it.durationSeconds = 120;
    }
  }
  snap.rundowns.first.segments[3].items.addAll([
    Item(id: 'talk', level: ItemLevel.ITEM_LEVEL_RUNDOWN, durationSeconds: 2400,
      presentation: PresentationItem(name: 'Khotbah Minggu', presentationId: 'deck')),
    Item(id: 'verse', level: ItemLevel.ITEM_LEVEL_RUNDOWN,
      presentation: PresentationItem(name: 'Bacaan Alkitab', presentationId: 'r')),
  ]);
  return snap;
}

const _done = ['i1', 'i2', 'i3', 'i4', 'i5'];

/// Page [slide] of the sermon is on air, [at] seconds after it began.
Telemetry _onPage(int slide, {double at = 600}) => rundownTelemetry(id: 'deck', item: 'talk', slide: slide, done: _done)
  ..time = at..boothSecond = 36000 + at.round()
  ..segment = SegmentState(segmentId: 'g4', rundownId: 'r1', itemId: 'talk', itemStarted: 0)
  ..cuePreview = CuePreview(itemId: 'talk', presentationId: 'deck', slide: slide + 1, position: Int64(slide + 1),
      revision: Int64.ONE, presentationRevision: Int64.ONE);

/// The reading is on air, and the booth goes back to page [back] after it.
Telemetry _onVerse(int back, {double at = 660}) => rundownTelemetry(id: 'r', item: 'verse', slide: 0, done: _done)
  ..time = at..boothSecond = 36000 + at.round()
  ..segment = SegmentState(segmentId: 'g4', rundownId: 'r1', itemId: 'verse', itemStarted: at)
  ..cuePreview = CuePreview(itemId: 'verse', presentationId: 'r', slide: 1, position: Int64(9), revision: Int64.ONE,
      presentationRevision: Int64.ONE, returnItemId: 'talk', returnSlide: back);

Future<(ShowController, FakeCore, List<Request>)> _open(WidgetTester t) async {
  window(t, const Size(1920, 1032));
  final asked = <Request>[];
  final core = FakeCore()..protocolMinor = 84;
  core.answer = (r) {
    asked.add(r);
    if (r.hasListBibles()) return Response(bibles: BibleList(bibles: [BibleInfo(abbreviation: 'TB', name: 'Terjemahan Baru', books: 66)]));
    if (!r.hasLookupScripture()) return null;
    final short = r.lookupScripture.reference.startsWith('yoh');
    return Response(scripture: Scripture(label: short ? 'Yohanes 3:16' : 'Lukas 2:8-14', bible: 'TB', verses: [
      Verse(book: short ? 'Yohanes' : 'Lukas', chapter: short ? 3 : 2, verse: short ? 16 : 8,
        text: short ? 'Contoh ayat yang dicari.' : 'Contoh ayat dari file.')]));
  };
  final show = ShowController(core)..onSnapshot(_sermon())..onTelemetry(_onPage(1));
  await t.pumpWidget(app(show));
  await t.pumpAndSettle();
  core.sent.clear();
  return (show, core, asked);
}

Future<void> _close(WidgetTester t) async {
  await t.pumpWidget(const SizedBox());
  await t.pump(const Duration(seconds: 10));
}

void main() {
  setUpAll(loadFonts);
  docs['deck'] = Presentation(id: 'deck', name: 'Khotbah Minggu', library: 'PPT', groups: [
    group('d', '', [slide('d1', 'Contoh judul'), slide('d2', 'Baca Lukas 2:8-14'), slide('d3', 'Contoh penutup')]),
  ]);

  testWidgets('A verse beside a sermon leaves the slides in the centre and marks the page it goes back to', (t) async {
    final (show, core, _) = await _open(t);
    expect(find.byType(VersePanel), findsOneWidget, reason: 'the panel opens with a presentation in the sermon');
    expect(find.descendant(of: find.byType(VersePanel), matching: find.text('Lukas 2:8-14')), findsOneWidget,
        reason: 'the file names this passage');
    final places = [for (var i = 0; i < 3; i++) t.getRect(gridSlides(i))];

    show.onTelemetry(_onVerse(1));
    await t.pumpAndSettle();
    expect([for (var i = 0; i < 3; i++) t.getRect(gridSlides(i))], places, reason: 'nothing moves under the pointer');
    expect([for (var i = 0; i < 3; i++) t.widget<SlideTile>(gridSlides(i)).returns], [false, true, false]);
    expect(find.descendant(of: gridSlides(1), matching: find.text('Return here')), findsOneWidget);
    expect(core.sent, isEmpty);

    show.onTelemetry(_onPage(1));
    await t.pumpAndSettle();
    expect(find.text('Return here'), findsNothing);
    expect(core.sent, isEmpty);
    await _close(t);
  });

  testWidgets('A reference in the panel only prepares the verse, and the keys go back to Live', (t) async {
    final (show, core, asked) = await _open(t);
    final field = find.descendant(of: find.byType(VersePanel), matching: find.byType(MpTextField));
    await t.tap(field);
    await t.enterText(field, 'yoh 3 16');
    await t.pump(const Duration(milliseconds: 150));
    await t.pumpAndSettle();
    expect(asked.where((r) => r.hasLookupScripture()).last.lookupScripture.reference, 'yoh 3 16');
    for (final size in [const Size(1366, 768), const Size(1920, 1032)]) {
      t.view.physicalSize = size;
      await t.pumpAndSettle();
      expect(t.widget<MpTextField>(field).focusNode.hasFocus, isTrue);
      expect(t.widget<MpTextField>(field).controller.text, 'yoh 3 16');
    }
    expect(find.descendant(of: find.byType(VersePanel), matching: find.text('Yohanes 3:16')), findsOneWidget);
    await t.sendKeyEvent(LogicalKeyboardKey.enter);
    await t.pumpAndSettle();
    expect(core.sent, isEmpty, reason: 'Enter prepares, it never changes the screens');
    expect(asked.where((r) => r.hasMakeScripture()), hasLength(1));
    expect(show.viewed.value == null || show.viewed.value == show.rowOf('talk'), isTrue, reason: 'the sermon stays in the centre');
    await _close(t);
  });

  testWidgets('Typing a different reference retires the old verse and a pending Enter', (t) async {
    final (_, core, asked) = await _open(t);
    final field = find.descendant(of: find.byType(VersePanel), matching: find.byType(MpTextField));
    await t.enterText(field, 'yoh 3 16');
    await t.pump(const Duration(milliseconds: 150));
    await t.pumpAndSettle();
    final first = find.descendant(of: find.byType(VersePanel), matching: find.text('Yohanes 3:16'));
    expect(first, findsOneWidget);
    final pending = Completer<Response>();
    core.later = (r) => r.hasLookupScripture() ? pending.future : null;
    await t.sendKeyEvent(LogicalKeyboardKey.enter);
    await t.enterText(field, 'Luke 2:8');
    await t.pump();
    expect(first, findsNothing);
    pending.complete(Response(scripture: Scripture(label: 'Yohanes 3:16', bible: 'TB')));
    await t.pumpAndSettle();
    expect(asked.where((r) => r.hasMakeScripture()), isEmpty);
    expect(core.sent, isEmpty);
    await _close(t);
  });

  testWidgets('A late rundown update must not take an unrelated cue instead of the requested verse', (t) async {
    final (show, core, asked) = await _open(t);
    final previous = show.itemTarget(show.rowOf('verse')!)!;
    show.cue.value = previous;
    final answer = core.answer;
    core.answer = (r) {
      if (r.hasMakeScripture()) {
        return Response(presentation: PresentationDoc(presentation: reading()..id = 'late'));
      }
      if (r.hasEditRundown()) {
        asked.add(r);
        return Response(done: Done(id: 'r1', revision: r.editRundown.baseRevision + Int64.ONE));
      }
      return answer?.call(r);
    };
    final panel = find.byType(VersePanel);
    await t.enterText(find.descendant(of: panel, matching: find.byType(MpTextField)), 'yoh 3 16');
    await t.pump(const Duration(milliseconds: 150));
    await t.pumpAndSettle();
    await t.tap(find.descendant(of: panel, matching: find.text('Yohanes 3:16')));
    await t.pump();
    expect(asked.where((r) => r.hasEditRundown()), hasLength(1));
    await t.pump(const Duration(seconds: 6));
    await t.pumpAndSettle();
    expect(core.sent, isEmpty);
    expect(show.cue.value, previous);
    await _close(t);
  });

  for (final moved in [false, true]) {
    testWidgets('An inserted reading only takes from the same sermon page (moved $moved)', (t) async {
      final (show, core, _) = await _open(t);
      final answer = core.answer;
      core.answer = (r) {
        if (r.hasMakeScripture()) {
          return Response(presentation: PresentationDoc(presentation: reading()..id = 'found'));
        }
        if (r.hasEditRundown()) {
          final next = r.editRundown.replace.deepCopy()..revision = r.editRundown.baseRevision + Int64.ONE;
          next.segments.expand((s) => s.items).singleWhere((i) => i.presentation.presentationId == 'found').id = 'new-reading';
          if (moved) show.onTelemetry(_onPage(2));
          show.onEvent(Event(rundownChanged: RundownChanged(id: next.id, revision: next.revision, rundown: next)));
          return Response(done: Done(id: next.id, revision: next.revision));
        }
        return answer?.call(r);
      };
      final panel = find.byType(VersePanel);
      await t.enterText(find.descendant(of: panel, matching: find.byType(MpTextField)), 'yoh 3 16');
      await t.pump(const Duration(milliseconds: 150));
      await t.pumpAndSettle();
      await t.tap(find.descendant(of: panel, matching: find.text('Yohanes 3:16')));
      await t.pumpAndSettle();
      expect(show.rowOf('new-reading'), isNotNull);
      expect(core.sent.map((cmd) => cmd.goItemId), moved ? isEmpty : ['new-reading']);
      await _close(t);
    });
  }

  for (final mode in ['matching', 'edited words', 'edited citation on Enter', 'prepare a word match']) {
    testWidgets('A sermon lookup checks the saved reading before reuse ($mode)', (t) async {
      final previous = docs['r']!;
      addTearDown(() => docs['r'] = previous);
      const reference = 'Yohanes 3:16';
      docs['r'] = Presentation(id: 'r', name: '$reference (TB)', library: 'Ayat', bibleReference: '$reference TB',
        groups: [group('g', reference, [Slide(id: 'v', enabled: true, elements: [
          Element(text: TextBox(name: 'Scripture verse', text: mode == 'edited words' ? 'Teks lain.' : 'Contoh ayat yang dicari.')),
          Element(text: TextBox(name: 'Scripture reference', text: mode.endsWith('Enter') ? 'Yohanes 3:17' : reference)),
        ])])]);
      final (show, core, asked) = await _open(t);
      final answer = core.answer;
      core.answer = (r) {
        if (r.hasSearchScripture()) {
          return Response(scriptureHits: ScriptureHits(hits: [
            ScriptureHit(label: reference, reference: reference, text: 'Contoh ayat yang dicari.'),
          ]));
        }
        if (r.hasMakeScripture()) {
          asked.add(r);
          throw CoreError(ErrorCode.ERROR_CODE_CORE_UNAVAILABLE, 'offline');
        }
        return answer?.call(r);
      };
      final panel = find.byType(VersePanel);
      final prepare = mode == 'prepare a word match';
      await t.enterText(find.descendant(of: panel, matching: find.byType(MpTextField)), prepare ? 'dicari' : 'yoh 3 16');
      await t.pump(const Duration(milliseconds: 150));
      await t.pumpAndSettle();
      final result = find.descendant(of: panel, matching: find.text(reference));
      if (prepare) {
        await t.tap(result, kind: PointerDeviceKind.mouse, buttons: kSecondaryMouseButton);
        await t.pumpAndSettle();
        await t.tap(find.text('Prepare this verse'));
      } else if (mode.endsWith('Enter')) {
        await t.sendKeyEvent(LogicalKeyboardKey.enter);
      } else {
        await t.tap(result);
      }
      await t.pumpAndSettle();
      expect(core.sent.map((cmd) => cmd.goItemId), mode == 'matching' ? ['verse'] : isEmpty);
      if (prepare) expect(show.cue.value?.item, show.rowOf('verse'));
      expect(asked.where((r) => r.hasMakeScripture()), hasLength(mode.startsWith('edited') ? 1 : 0));
      await _close(t);
    });
  }

  testWidgets('A reading that stands in the segment is used again, on air with one click', (t) async {
    final (show, core, asked) = await _open(t);
    final row = find.descendant(of: find.byType(VersePanel), matching: find.byWidgetPredicate((w) =>
        w is Pressable && (w.semanticLabel ?? '').startsWith('Bacaan Alkitab')));
    expect(row, findsOneWidget);
    await t.tap(row);
    await t.pumpAndSettle();
    expect(asked.where((r) => r.hasMakeScripture()), isEmpty, reason: 'no second card for the same reading');
    expect(core.sent, hasLength(1));
    expect(show.rowOf('verse'), isNotNull);
    await _close(t);
  });

  testWidgets('The time of the sermon runs on during a verse', (t) async {
    final (show, _, _) = await _open(t);
    final before = ServiceTiming.from(show)!;
    expect((before.timed.id, before.timed.length, before.timed.elapsed), ('talk', 2400, 600));
    show.onTelemetry(_onVerse(1));
    await t.pump();
    final during = ServiceTiming.from(show)!;
    expect((during.timed.id, during.timed.length, during.timed.elapsed), ('talk', 2400, 660));
    expect(during.finish, before.finish, reason: 'a verse of the sermon adds no time to the service');
    await _close(t);
  });

  testWidgets('A segment without cards before the current one leaves Live whole', (t) async {
    final (show, _, _) = await _open(t);
    final plan = show.lib.value.rundown('r1')!.deepCopy();
    plan.segments[1].items.clear();
    show.onEvent(Event(rundownChanged: RundownChanged(id: plan.id, revision: plan.revision, rundown: plan)));
    show.onTelemetry(_onPage(1, at: 640));
    await t.pumpAndSettle();
    expect(ServiceTiming.from(show), isNotNull);
    expect(t.takeException(), isNull);
    expect(find.byType(VersePanel), findsOneWidget);
    expect(gridSlides(2), findsOneWidget);
    await _close(t);
  });
}
