import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';
import 'dart:ui' show PlatformDispatcher;

import 'package:flutter/foundation.dart' show SynchronousFuture;
import 'package:flutter/services.dart' show rootBundle;
import 'package:flutter/widgets.dart';

import '../api/client.dart' show CoreError;
import '../api/pb/api.pb.dart' show BibleInfo;
import '../design/icons.dart';
import '../design/theme.dart';
import '../design/widgets.dart';
import '../l10n/strings.dart';
import 'setup.dart';

/// A Bible that eBible.org gives away and that our reader opened: `tools/bibles/catalog.mjs` makes the list.
class FreeBible {
  FreeBible(Map<String, Object?> j)
      : id = j['id']! as String, short = j['short']! as String, name = j['name']! as String, books = j['books']! as int, kb = j['kb']! as int,
        licence = j['licence']! as String, newTestament = j['nt'] == true, greekPsalms = j['greek'] == true;
  final String id, short, name, licence;
  final int books, kb;
  final bool newTestament, greekPsalms;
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
      else if ([for (final b in l.bibles) if (all('${b.name} ${b.short} ${l.name} ${l.english} ${l.indonesian ?? ''}')) b] case final some when some.isNotEmpty) FreeLanguage._(l, some)];
    final at = {for (final l in found) l: (rank(l), _plain(l.called(ui)))};
    return found..sort((a, b) => at[a]!.$1 != at[b]!.$1 ? at[a]!.$1.compareTo(at[b]!.$1) : at[a]!.$2.compareTo(at[b]!.$2));
  }
}

/// The free Bibles, with a search and a button to download each one.
class FreeBibleList extends StatefulWidget {
  const FreeBibleList({super.key, required this.setup, required this.height, required this.onError});
  final SetupController setup;
  final double height;
  final ValueChanged<String?> onError;
  @override
  State<FreeBibleList> createState() => _FreeBibleListState();
}

class _FreeBibleListState extends State<FreeBibleList> {
  final _words = TextEditingController(), _focus = FocusNode(), _scroll = ScrollController();
  FreeBibles? _all;
  List<(FreeLanguage, FreeBible?)> _rows = const [];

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
    final found = _all?.find(_words.text, ui: ui, near: {ui, PlatformDispatcher.instance.locale.languageCode, 'en'}.toList()) ?? const [];
    _rows = [for (final l in found) ...[(l, null), for (final b in l.bibles) (l, b)]];
    if (_scroll.hasClients) _scroll.jumpTo(0);
  }

  Future<void> _get(S s, FreeLanguage l, FreeBible b) async {
    widget.onError(null);
    try {
      await widget.setup.getBible(b.id, BibleInfo(name: b.name, abbreviation: b.short, language: l.code));
    } on CoreError catch (e) {
      if (mounted) widget.onError(e.message == 'BIBLE_NOT_DOWNLOADED' ? s.bibleNotDownloaded(b.name) : s.bibleNotSaved);
    }
  }

  String _size(BuildContext context, FreeBible b) {
    final mb = (b.kb / 1024).clamp(.1, 1000).toStringAsFixed(1);
    return '${Localizations.localeOf(context).languageCode == 'id' ? mb.replaceAll('.', ',') : mb} MB';
  }

  @override
  Widget build(BuildContext context) {
    final t = MpTheme.of(context), s = S.of(context);
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
      MpTextField(controller: _words, focusNode: _focus, name: s.bibleFind, hint: s.bibleFind, selectAllOnFocus: true,
        onChanged: (_) => setState(_find)),
      const SizedBox(height: MpSpace.s1),
      SizedBox(height: widget.height, child: _all != null && _rows.isEmpty
        ? Align(alignment: Alignment.topLeft, child: Padding(padding: const EdgeInsets.only(top: MpSpace.s2),
            child: Semantics(liveRegion: true, child: Text(s.bibleFindNone(_words.text.trim()), style: t.body.copyWith(color: t.c.text2)))))
        : ListenableBuilder(listenable: Listenable.merge([widget.setup.show.bibles, widget.setup.gettingBibles]), builder: (context, _) =>
            RawScrollbar(controller: _scroll, thumbVisibility: true, thumbColor: t.c.text3, radius: const Radius.circular(3), thickness: 4,
              child: ListView.builder(controller: _scroll, itemCount: _rows.length,
              itemBuilder: (context, i) => switch (_rows[i]) { (final l, null) => _heading(t, l, i == 0), (final l, final FreeBible b) => _row(t, s, l, b) })))),
    ]);
  }

  Widget _heading(MpTheme t, FreeLanguage l, bool first) {
    final called = l.called(Localizations.localeOf(context).languageCode);
    final same = _plain(l.name).contains(_plain(called)) || l.name.isEmpty;
    return Padding(padding: EdgeInsets.only(top: first ? MpSpace.s0 : MpSpace.s3, bottom: MpSpace.s0), child: Semantics(header: true,
      child: Text.rich(TextSpan(text: called, children: [if (!same) TextSpan(text: '  ${l.name}', style: t.caption)]),
        style: t.bodyStrong, maxLines: 1, overflow: TextOverflow.ellipsis)));
  }

  Widget _row(MpTheme t, S s, FreeLanguage l, FreeBible b) {
    final here = widget.setup.show.bibles.value.any((x) => x.abbreviation.toLowerCase() == b.short.toLowerCase());
    final size = _size(context, b);
    return Padding(padding: const EdgeInsets.symmetric(vertical: MpSpace.s0), child: Row(children: [
      Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        MpTooltip(message: b.name, onlyWhenClipped: true, child: Text(b.name, style: t.body, maxLines: 1, overflow: TextOverflow.ellipsis)),
        Text([b.short, if (b.newTestament && b.books == 27) s.bibleNewTestament else s.bibleBooks(b.books), size,
          switch (b.licence) { 'pd' => s.biblePublicDomain, 'other' => s.bibleOwnLicence, final l => 'CC ${l.toUpperCase()}' },
          if (b.greekPsalms) s.biblePsalmNumbers].join(' · '), style: t.caption, maxLines: 2, overflow: TextOverflow.ellipsis),
      ])),
      const SizedBox(width: MpSpace.s2),
      if (here) Padding(padding: const EdgeInsets.symmetric(horizontal: MpSpace.s1), child: Row(mainAxisSize: MainAxisSize.min, children: [
        MpIcon(MpIcons.check, color: t.c.text2), const SizedBox(width: MpSpace.s0), Text(s.bibleHere, style: t.body.copyWith(color: t.c.text2))]))
      else MpButton(tooltip: s.bibleGetTip(b.name, size), label: s.bibleGet, icon: MpIcons.download, kind: ButtonKind.quiet,
        busy: widget.setup.gettingBibles.value.contains(b.id), onPressed: () => _get(s, l, b)),
      const SizedBox(width: MpSpace.s2),
    ]));
  }
}
