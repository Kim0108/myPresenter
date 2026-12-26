import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';
import 'dart:ui' show PlatformDispatcher;

import 'package:flutter/foundation.dart' show SynchronousFuture;
import 'package:flutter/services.dart' show rootBundle;
import 'package:flutter/widgets.dart';

import '../api/pb/api.pb.dart' show BibleInfo;
import '../design/icons.dart';
import '../design/theme.dart';
import '../design/widgets.dart';
import '../l10n/strings.dart';
import '../state/show.dart' show Note, StatusNote;
import 'setup.dart';

/// A Bible that eBible.org gives away and that our reader opened: `tools/bibles/catalog.mjs` makes the list.
class FreeBible {
  FreeBible(Map<String, Object?> j)
      : id = j['id']! as String, short = j['short']! as String, name = j['name']! as String, english = j['en'] as String?, books = j['books']! as int, kb = j['kb']! as int,
        licence = j['licence']! as String, newTestament = j['nt'] == true, greekPsalms = j['greek'] == true;
  final String id, short, name, licence;
  /// What a name in another script means.
  final String? english;
  final int books, kb;
  final bool newTestament, greekPsalms;

  /// eBible.org ends the id of an edition with its year when a language has several. The 2006 of the King James
  /// is the year of its file, which would look like a new translation.
  String? get year => id == 'eng-kjv2006' ? null : RegExp(r'(?:1[5-9]|20)\d\d$').stringMatch(id);
}

class FreeLanguage {
  FreeLanguage(Map<String, Object?> j)
      : code = j['code']! as String, name = j['name']! as String, english = j['en']! as String, indonesian = j['id'] as String?,
        bibles = [for (final b in j['bibles']! as List) FreeBible((b as Map).cast())];
  FreeLanguage._(FreeLanguage of, this.bibles) : code = of.code, name = of.name, english = of.english, indonesian = of.indonesian;
  /// The code that the app uses for the language, its own name, and what others call it.
  final String code, name, english;
  final String? indonesian;
  final List<FreeBible> bibles;
  String called(String ui) => ui == 'id' ? indonesian ?? english : english;
}

/// Letters without accents, so "espanol" finds "Español".
String _plain(String s) {
  const from = 'àáâãäåāăąçćčďđèéêëēėęěğìíîïīłñńňòóôõöøōőřśşšșţťțùúûüūůűýÿžźż’ʼ', to = "aaaaaaaaacccddeeeeeeeegiiiiilnnnoooooooorssssstttuuuuuuuyyzzz''";
  return s.toLowerCase().split('').map((c) { final i = from.indexOf(c); return i < 0 ? c : to[i]; }).join();
}

class FreeBibles {
  FreeBibles(String text) : languages = [for (final l in (jsonDecode(text) as Map)['languages'] as List) FreeLanguage((l as Map).cast())];
  final List<FreeLanguage> languages;
  static FreeBibles? _now;
  static Future<FreeBibles> load() => _now == null
      // loadString would start an isolate for a file of this size, which takes longer than reading it.
      ? rootBundle.load('assets/bibles/catalog.json').then((file) => _now ??= FreeBibles(utf8.decode(Uint8List.sublistView(file)))) : SynchronousFuture(_now!);

  /// The languages that fit [words], with the Bibles that fit. Without words: the languages of this computer first.
  List<FreeLanguage> find(String words, {required String ui, List<String> near = const []}) {
    final asked = _plain(words).split(RegExp(r'\s+')).where((w) => w.isNotEmpty).toList();
    int rank(FreeLanguage l) {
      if (asked.isEmpty) { final i = near.indexOf(l.code); return i < 0 ? near.length : i; }
      return [l.called(ui), l.name, l.english].any((n) => _plain(n).startsWith(asked.join(' '))) ? 0 : 1;
    }
    bool all(String text) { final plain = _plain(text); return asked.every(plain.contains); }
    final found = [for (final l in languages)
      if (all('${l.name} ${l.english} ${l.indonesian ?? ''}')) l
      else if ([for (final b in l.bibles) if (all('${b.name} ${b.english ?? ''} ${b.short} ${l.name} ${l.english} ${l.indonesian ?? ''}')) b] case final some when some.isNotEmpty) FreeLanguage._(l, some)];
    final at = {for (final l in found) l: (rank(l), _plain(l.called(ui)))};
    return found..sort((a, b) => at[a]!.$1 != at[b]!.$1 ? at[a]!.$1.compareTo(at[b]!.$1) : at[a]!.$2.compareTo(at[b]!.$2));
  }
}

/// Gets a Bible while the operator goes on. [seen] says whether a list with the result is still open.
Future<void> downloadBible(S s, SetupController setup, String id, BibleInfo info, {required bool Function() seen}) async {
  final here = await setup.getBible(id, info);
  if (seen()) return;
  if (here) { setup.show.say(StatusNote(Note.editor, arg: s.bibleReady(info.name))); return; }
  if (setup.bibleDownloads.value[id]?.error case final e?) {
    setup.show.say(StatusNote(Note.refused, arg: '${info.name}: ${bibleFailure(s, e)}'));
  }
}

String bibleFailure(S s, String error) => error == 'BIBLE_NOT_DOWNLOADED' ? s.bibleNotDownloaded : s.bibleNotSaved;

/// The free Bibles: a row for each language, which opens to its Bibles. Before a search only the languages of this
/// computer stand there, and the others wait behind one row.
class FreeBibleList extends StatefulWidget {
  const FreeBibleList({super.key, required this.setup, required this.height});
  final SetupController setup;
  final double height;
  @override
  State<FreeBibleList> createState() => _FreeBibleListState();
}

class _FreeBibleListState extends State<FreeBibleList> {
  final _words = TextEditingController(), _focus = FocusNode(), _scroll = ScrollController();
  FreeBibles? _all;
  List<FreeLanguage> _found = const [];
  final _open = <FreeLanguage>{};
  /// How many of the found languages show above the row "Other languages". That row is there before a search only.
  int _near = 0;
  bool _others = false;

  @override
  void initState() {
    super.initState();
    unawaited(FreeBibles.load().then((all) => WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) setState(() { _all = all; _find(); });
    })));
    WidgetsBinding.instance.addPostFrameCallback((_) { if (mounted) _focus.requestFocus(); });
  }

  @override
  void dispose() {
    _words.dispose();
    _focus.dispose();
    _scroll.dispose();
    super.dispose();
  }

  void _find() {
    final ui = Localizations.localeOf(context).languageCode;
    final near = {ui, PlatformDispatcher.instance.locale.languageCode, 'en'};
    _found = _all?.find(_words.text, ui: ui, near: near.toList()) ?? const [];
    _near = _words.text.trim().isEmpty ? _found.where((l) => near.contains(l.code)).length : _found.length;
    // The likely answer is open. A search that leaves a handful shows all of them.
    final few = _found.length <= 6 && _found.fold(0, (n, l) => n + l.bibles.length) <= 6;
    _open..clear()..addAll(few ? _found : _found.take(1));
    if (_scroll.hasClients) _scroll.jumpTo(0);
  }

  @override
  Widget build(BuildContext context) {
    final t = MpTheme.of(context), s = S.of(context);
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
      MpTextField(controller: _words, focusNode: _focus, name: s.bibleFind, hint: s.bibleFind, selectAllOnFocus: true,
        onChanged: (_) => setState(_find)),
      const SizedBox(height: MpSpace.s1),
      SizedBox(height: widget.height, child: _all != null && _found.isEmpty
        ? Align(alignment: Alignment.topLeft, child: Padding(padding: const EdgeInsets.only(top: MpSpace.s2),
            child: Semantics(liveRegion: true, child: Text(s.bibleFindNone(_words.text.trim()), style: t.body.copyWith(color: t.c.text2)))))
        : ListenableBuilder(listenable: Listenable.merge([widget.setup.show.bibles, widget.setup.bibleDownloads]), builder: (context, _) =>
            RawScrollbar(controller: _scroll, thumbVisibility: true, thumbColor: t.c.text3, radius: const Radius.circular(3), thickness: 4,
              child: ListView.builder(controller: _scroll, padding: const EdgeInsets.only(right: MpSpace.s2),
                itemCount: _near == _found.length ? _near : _others ? _found.length + 1 : _near + 1,
                itemBuilder: (context, i) => i == _near
                  ? MpDisclosureRow(label: s.bibleOtherLanguages, summary: '${_found.length - _near}', open: _others,
                      onPressed: () => setState(() => _others = !_others))
                  : _language(t, s, _found[i < _near ? i : i - 1]))))),
    ]);
  }

  Widget _language(MpTheme t, S s, FreeLanguage l) {
    final called = l.called(Localizations.localeOf(context).languageCode), open = _open.contains(l);
    return Column(key: ValueKey(l.code + l.english), crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      MpDisclosureRow(label: called, summary: _plain(l.name).contains(_plain(called)) ? null : l.name, open: open,
        onPressed: () => setState(() => open ? _open.remove(l) : _open.add(l))),
      MpReveal(visible: open, child: Padding(padding: const EdgeInsets.only(left: MpSpace.s3, bottom: MpSpace.s1),
        child: Column(children: [for (final b in l.bibles) _row(t, s, l, b)]))),
    ]);
  }

  Widget _row(MpTheme t, S s, FreeLanguage l, FreeBible b) {
    final here = widget.setup.show.bibles.value.any((x) => x.abbreviation.toLowerCase() == b.short.toLowerCase());
    final now = widget.setup.bibleDownloads.value[b.id], failed = now?.error;
    final mb = (b.kb / 1024).clamp(.1, 1000).toStringAsFixed(1);
    final size = '${Localizations.localeOf(context).languageCode == 'id' ? mb.replaceAll('.', ',') : mb} MB';
    // In view: only what makes somebody choose another Bible. The rest shows when the pointer rests on the name.
    final note = failed != null ? bibleFailure(s, failed) : [
      ?b.english,
      if (b.newTestament && b.books == 27) s.bibleNewTestament else if (b.books < 66) s.bibleBooks(b.books) else s.bibleWhole,
      if (b.year case final year? when !b.name.contains(year)) year,
      if (now?.busy == true) size,
      if (b.greekPsalms) s.biblePsalmNumbers].join(' · ');
    final about = [b.name, [b.short, s.bibleBooks(b.books), size,
      switch (b.licence) { 'pd' => s.biblePublicDomain, 'other' => s.bibleOwnLicence, final l => 'CC ${l.toUpperCase()}' }].join(' · ')].join('\n');
    return Container(constraints: BoxConstraints(minHeight: t.height(40)), padding: const EdgeInsets.symmetric(vertical: MpSpace.s0), child: Row(children: [
      Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
        MpTooltip(message: about, excludeFromSemantics: true, child: Text(b.name, style: t.body, maxLines: 1, overflow: TextOverflow.ellipsis)),
        if (note.isNotEmpty) Semantics(liveRegion: failed != null, child: Text(note,
          style: failed == null ? t.caption : t.caption.copyWith(color: t.c.err), maxLines: 2, overflow: TextOverflow.ellipsis)),
      ])),
      const SizedBox(width: MpSpace.s2),
      if (here) Padding(padding: const EdgeInsets.symmetric(horizontal: MpSpace.s1), child: Row(mainAxisSize: MainAxisSize.min, children: [
        MpIcon(MpIcons.check, color: t.c.text2), const SizedBox(width: MpSpace.s0), Text(s.bibleHere, style: t.body.copyWith(color: t.c.text2))]))
      else MpButton(tooltip: s.bibleGetTip(b.name, size), label: now?.busy == true ? s.bibleGetting : failed == null ? s.bibleGet : s.editReflowRetry,
        icon: failed == null ? MpIcons.download : MpIcons.reset, kind: ButtonKind.quiet, busy: now?.busy == true,
        onPressed: () => downloadBible(s, widget.setup, b.id, BibleInfo(name: b.name, abbreviation: b.short, language: l.code), seen: () => mounted)),
    ]));
  }
}
