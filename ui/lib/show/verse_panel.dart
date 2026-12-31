import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import '../api/client.dart' show CoreError;
import '../api/pb/api.pb.dart';
import '../design/icons.dart';
import '../design/theme.dart';
import '../design/widgets.dart';
import '../l10n/strings.dart';
import '../settings/fields.dart' show ChoiceMenu;
import '../state/bible_refs.dart';
import '../state/show.dart';
import 'playlist_pane.dart' show ObjectAction, ObjectMenu, Watch;
import 'search.dart' show bibleSearch, bibleProblem;
import 'slide_tile.dart' show OnAirTag;

/// Bible verses beside the slides of a presentation. The slides stay in the centre while a verse is on air,
/// and the next press after the verse goes back to them. The verses that the file itself names stand ready.
class VersePanel extends StatefulWidget {
  const VersePanel({super.key, required this.show, required this.card, required this.presentation, required this.field,
    required this.onSearch, required this.onClose});
  final ShowController show;

  /// The card of the presentation in the rundown, and the presentation itself.
  final String card, presentation;
  final FocusNode field;
  final VoidCallback onSearch, onClose;

  @override
  State<VersePanel> createState() => _VersePanelState();
}

typedef _Verse = ({String label, String reference, String text, int? row, Scripture? passage});

class _VersePanelState extends State<VersePanel> {
  ShowController get c => widget.show;
  final _text = TextEditingController();
  Timer? _wait;
  int _asked = 0;
  bool _busy = false;

  /// The verse that the booth prepares at this moment.
  String? _taking;
  (String, String)? _query;
  String? _problem;
  List<_Verse> _hits = const [];

  /// The passages of the file in the chosen translation. Null while the Bible looks them up.
  List<_Verse>? _named;
  (Doc?, String)? _read;

  @override
  void initState() {
    super.initState();
    if (c.bibles.value.isEmpty) unawaited(c.loadBibles());
    _query = ('', c.bible.value);
    _text.addListener(_typed);
    c.bible.addListener(_typed);
  }

  @override
  void didUpdateWidget(VersePanel oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.show != c) {
      oldWidget.show.bible.removeListener(_typed);
      c.bible.addListener(_typed);
      _query = null;
      _typed();
    }
  }

  @override
  void dispose() {
    _wait?.cancel();
    c.bible.removeListener(_typed);
    _text.dispose();
    super.dispose();
  }

  void _typed() {
    final query = (_text.text.trim(), c.bible.value);
    if (query == _query) return;
    _wait?.cancel();
    // Retire the old take buttons immediately, including while the next lookup waits.
    _asked++;
    setState(() {
      _query = query;
      _hits = const [];
      _problem = null;
    });
    if (query.$1.isNotEmpty) _wait = Timer(const Duration(milliseconds: 100), _find);
  }

  String _words(Scripture p) => [for (final v in p.verses) v.text].join(' ');

  Future<void> _find({bool prepare = false}) async {
    _wait?.cancel();
    _wait = null;
    final q = _text.text.trim(), n = ++_asked, s = S.of(context);
    final (passage, verses, problem) = q.isEmpty ? (null, const <ScriptureHit>[], null) : await bibleSearch(c, q, s);
    if (!mounted || n != _asked) return;
    setState(() {
      _problem = problem;
      _hits = [
        if (passage != null) (label: passage.label, reference: q, text: _words(passage), row: null, passage: passage),
        for (final v in verses) (label: v.label, reference: v.reference, text: v.text, row: null, passage: null),
      ];
    });
    if (prepare && _hits.isNotEmpty) await _take(_hits.first, live: false);
  }

  /// Reads the file again only when the file or the translation changes.
  void _readFile() {
    final doc = c.doc(widget.presentation);
    final now = (doc, c.bible.value);
    if (now == _read) return;
    _read = now;
    _named = null;
    if (doc == null) return;
    final names = bibleReferences([
      for (final g in doc.presentation.groups) for (final slide in g.slides)
        [...slide.sourceText.paragraphs, for (final e in slide.elements) if (e.hasText()) e.text.text, slide.notes].join('\n'),
    ]).take(24);
    unawaited(() async {
      final found = await Future.wait(names.map((name) async {
        try {
          final p = await c.lookupScripture(name);
          return p.verses.isEmpty ? null : (label: p.label, reference: name, text: _words(p), row: null, passage: p);
        } on CoreError {
          return null; // not in this Bible, or not a passage
        }
      }));
      if (!mounted || _read != now) return;
      final seen = <String>{};
      setState(() => _named = [for (final v in found) if (v != null && seen.add(v.label)) v]);
    }());
  }

  List<int> get _readings {
    final deck = c.rowOf(widget.card);
    return deck == null ? const [] : c.readingsNear(deck);
  }

  int? _saved(_Verse v, List<int> readings) {
    final bible = c.bible.value;
    for (final row in readings) {
      final item = c.playlist!.items[row].presentation;
      if (c.lib.value.presentations[item.presentationId]?.name != '${v.label} ($bible)') continue;
      final doc = c.doc(item.presentationId);
      if (doc == null) continue;
      final matches = v.passage == null
          ? doc.matchesVerse(item, bible, v.label, v.text)
          : doc.matchesPassage(item, v.passage!);
      if (matches) return row;
    }
    return null;
  }

  Future<void> _take(_Verse v, {required bool live}) async {
    if (!mounted || _busy || !c.liveControlsAvailable) return;
    final request = _asked;
    setState(() { _busy = true; _taking = v.label; _problem = null; });
    final s = S.of(context);
    try {
      await c.takeVerse(v.reference, v.label, row: v.row ?? _saved(v, _readings), live: live);
      if (!mounted || request != _asked) return;
      _text.clear();
      widget.field.unfocus();
    } on CoreError catch (e) {
      if (mounted && request == _asked) setState(() => _problem = bibleProblem(c, e, v.label, s));
    } on StateError {
      if (mounted && request == _asked) setState(() => _problem = s.planChanged);
    } on TimeoutException {
      // The booth has it. The rundown follows a moment later.
    } finally {
      if (mounted) setState(() { _busy = false; _taking = null; });
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = MpTheme.of(context), s = S.of(context);
    return Watch([c.lib, c.docsVersion, c.playlistId, c.air, c.cue, c.pending, c.done, c.bible, c.bibles, c.core.link], (context) {
      _readFile();
      final readings = _readings;
      _Verse ofRow(int row) {
        final item = c.playlist!.items[row].presentation;
        final name = c.lib.value.presentations[item.presentationId]?.name ?? item.name;
        final words = c.gridOrder(row, item.presentationId).map((r) => r.text.replaceAll('\u2060', '')).where((v) => v.isNotEmpty).join(' ');
        return (label: name, reference: name, text: words, row: row, passage: null);
      }
      final rows = [for (final r in readings) ofRow(r)];
      _Verse known(_Verse v) => (label: v.label, reference: v.reference, text: v.text, passage: v.passage,
          row: _saved(v, readings));
      final named = [for (final v in _named ?? const <_Verse>[]) known(v)];
      final rest = [for (final r in rows) if (!named.any((v) => v.row == r.row)) r];
      final next = c.nextShown?.item;

      Widget row(_Verse v, {bool first = false}) {
        final live = v.row != null && v.row == c.liveItem, ahead = !live && v.row != null && v.row == next;
        final shown = !live && !ahead && v.row != null && c.done.value.contains(v.row);
        final pages = live ? c.gridOrder(v.row, c.air.value.presentationId).length : 0;
        final plan = c.playlist, request = _asked, card = widget.card;
        final id = v.row == null ? null : c.presentationOf(v.row);
        final doc = id == null ? null : c.cachedDoc(id);
        void take(bool live) {
          // An open menu can outlast the displayed search, card or reading.
          if (!mounted || request != _asked || widget.card != card) return;
          if (plan != c.playlist || id != null && doc != c.cachedDoc(id)) {
            setState(() => _problem = s.planChanged);
            return;
          }
          unawaited(_take(v, live: live));
        }
        final prepare = ObjectAction(s.versePrepare, MpIcons.forward, () => take(false), tip: s.versePrepareTip);
        return ObjectMenu(actions: [if (c.liveControlsAvailable && !live) prepare], child: MpTooltip(
          message: live ? '' : s.verseRowTip,
          child: Pressable(
            onPressed: !c.liveControlsAvailable || _busy ? null : () => take(true),
            semanticLabel: [v.label, if (live) s.live, if (ahead) s.next, v.text].join(', '),
            builder: (_, st) => FocusRing(show: st.focused, child: Container(
              height: t.height(76),
              padding: const EdgeInsets.symmetric(horizontal: MpSpace.s2, vertical: MpSpace.s1),
              decoration: BoxDecoration(
                color: st.pressed ? t.c.bgControlPress : st.hovered || first ? t.c.bgControlHover : t.c.bgControl,
                border: live ? Border.all(color: t.c.live, width: 2) : ahead ? Border.all(color: t.c.next, width: 2) : null,
                borderRadius: BorderRadius.circular(MpRadius.button)),
              child: ExcludeSemantics(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  Expanded(child: Text(v.label, style: t.bodyStrong, maxLines: 1, overflow: TextOverflow.ellipsis)),
                  if (live && pages > 1) Padding(padding: const EdgeInsets.only(right: MpSpace.s1),
                    child: Text('${(c.gridLiveSlide ?? 0) + 1}/$pages', style: t.caption)),
                  if (live) const OnAirTag() else if (ahead) Tag(s.next, kind: TagKind.next)
                  else if (shown) MpIcon(MpIcons.check, size: 14, color: t.c.text3),
                  if (_taking == v.label) MpActivity(color: t.c.text1) else if (first) const KeyCap('Enter'),
                ]),
                Expanded(child: Text(v.text, style: t.caption.copyWith(color: t.c.text2), maxLines: 2, overflow: TextOverflow.ellipsis)),
              ])),
            )),
          ),
        ));
      }
      Widget heading(String text) => Padding(padding: const EdgeInsets.fromLTRB(0, MpSpace.s2, 0, MpSpace.s1),
        child: Text(text, style: t.label.copyWith(color: t.c.text2)));
      Widget list(Iterable<Widget> items) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, spacing: MpSpace.s1, children: [...items]);

      final searching = _text.text.trim().isNotEmpty;
      return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Padding(padding: const EdgeInsets.fromLTRB(MpSpace.s3, MpSpace.s1, MpSpace.s1, MpSpace.s1), child: Row(children: [
          Expanded(child: Text(s.versesTitle, style: t.subtitle)),
          // The menu fills its place, so it needs one: the row gives it no width.
          if (c.bibles.value.isNotEmpty) SizedBox(width: t.height(104), child: ChoiceMenu<String>(label: s.translation, selected: c.bible.value,
            searchHint: c.bibles.value.length > 8 ? s.layoutPickTranslation : null,
            values: [for (final b in c.bibles.value) (b.abbreviation, b.abbreviation)],
            onSelect: (v) => c.bible.value = v)),
          const SizedBox(width: MpSpace.s1),
          MpButton(icon: MpIcons.x, tooltip: s.closeTip, kind: ButtonKind.quiet, large: true, onPressed: widget.onClose),
        ])),
        Padding(padding: const EdgeInsets.symmetric(horizontal: MpSpace.s3), child: CallbackShortcuts(
          bindings: {
            const SingleActivator(LogicalKeyboardKey.enter): () => _find(prepare: true),
            const SingleActivator(LogicalKeyboardKey.numpadEnter): () => _find(prepare: true),
          },
          child: MpTextField(controller: _text, focusNode: widget.field, name: s.verseFind, hint: s.verseFindHint,
            onChanged: (_) => widget.onSearch(),
            onEscape: () => _text.text.isEmpty ? widget.field.unfocus() : _text.clear()),
        )),
        if (_problem case final problem? when searching || !searching && _hits.isEmpty) Padding(
          padding: const EdgeInsets.fromLTRB(MpSpace.s3, MpSpace.s1, MpSpace.s3, 0),
          child: Semantics(liveRegion: true, child: Text(problem, style: t.caption.copyWith(color: t.c.warn)))),
        Expanded(child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(MpSpace.s3, MpSpace.s1, MpSpace.s3, MpSpace.s3),
          child: searching ? list([for (final (i, v) in _hits.indexed) row(known(v), first: i == 0)])
            : Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                if (named.isNotEmpty) ...[heading(s.versesInFile), list(named.map(row))],
                if (rest.isNotEmpty) ...[heading(s.versesInRundown), list(rest.map(row))],
                if (named.isEmpty && rest.isEmpty && _named != null) Padding(padding: const EdgeInsets.only(top: MpSpace.s2),
                  child: Text(s.versesEmpty, style: t.body.copyWith(color: t.c.text2))),
              ]),
        )),
      ]);
    });
  }
}
