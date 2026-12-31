import 'dart:async';
import 'dart:io';
import 'dart:math' as math;
import 'dart:typed_data';

import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/services.dart' show KeyDownEvent, LogicalKeyboardKey;
import 'package:flutter/widgets.dart';

import '../api/client.dart' show CoreError, DeckRequests;
import '../state/show.dart' show Core;
import '../design/dialog.dart' show openReview;
import '../api/pb/api.pb.dart' hide Align, Image;
import '../design/icons.dart';
import '../design/theme.dart';
import '../design/widgets.dart';
import '../l10n/strings.dart';
import '../platform/windows.dart';
import '../show/deck_remote.dart' show SpeakerRemote;
import '../show/media_preview.dart' show LibraryPosters, WithLibraryPoster, posterImage;
import '../show/playlist_pane.dart' show Watch;
import 'check.dart' show canvaReviewText, slideNumbers;
import 'plan.dart';

part 'canva_pages.dart';

bool unreadableDeck(String reason) => reason.startsWith('not a readable PDF') || reason.endsWith(' has no slides');

// Older booths mention a Windows DLL even when the booth runs on Linux.
String? pdfImportProblem(S s, String reason) {
  if (reason.startsWith('PDF import needs pdfium') || reason == 'PDFium is unavailable at the booth.') {
    return s.planPdfUnavailable;
  }
  if (reason.startsWith('not a readable PDF') || reason.contains('PdfiumLibraryInternalError')) {
    return reason.contains('PasswordError') ? s.planPdfPassword : s.planPdfUnreadable;
  }
  if (reason.endsWith(' has no slides')) return s.planDeckEmpty;
  return null;
}

String _driveProblem(S s, String error, String kind) => switch (error) {
  'Drive: link' => s.driveLinkError,
  'Drive: access' => s.driveAccess,
  'Drive: busy' => s.driveBusy,
  'Drive: changed' => s.driveChanged,
  'Drive: unavailable' => s.driveUnavailable,
  'Drive: setup' => s.driveSetup,
  _ => switch (kind) {
    'image' => s.driveImageLimit,
    'video' => s.driveVideoLimit,
    'media' => s.driveMediaLimit,
    _ => pdfImportProblem(s, error) ?? s.driveFileError,
  },
};

String _linkName(S s, LinkSource source) => switch (source) {
  LinkSource.canva => s.canvaLink,
  LinkSource.slides => s.slidesLink,
  LinkSource.drive => s.driveLink,
};

/// Return a verified shelf path. Dismissal must never insert a late result into a different card.
Future<String?> pickRemoteMedia(BuildContext context, Core core, String kind, {bool background = false, LinkSource from = LinkSource.drive}) {
  final result = Completer<String?>();
  final controller = TextEditingController();
  final focus = FocusNode(debugLabel: 'Public link');
  final s = S.of(context);
  String? path, failure;
  DeckProgress? progress;
  CanvaMediaPreview? preview;
  List<Uint8List> thumbnails = const [];
  var index = 0, motion = false;
  DateTime? start, updated;
  // A link of another program changes the logo and the help at once.
  LinkSource source() => LinkSource.of(controller.text, from, core.protocolMinor);
  openReview(context, from.plays ? s.canvaMedia(from.label) : s.importFrom(from.label), width: null, onClose: () {
    result.complete(path);
    WidgetsBinding.instance.addPostFrameCallback((_) { controller.dispose(); focus.dispose(); });
  }, (close) => StatefulBuilder(builder: (context, update) {
    final t = MpTheme.of(context);
    final choice = preview;
    final origin = source(), canva = origin.plays, slides = origin == LinkSource.slides;
    final title = canva ? s.canvaMedia(origin.label) : s.importFrom(origin.label);
    final help = slides ? s.slidesHelp : s.mediaCanvaHelp;
    final page = choice?.pages[index];
    void select(int i) => update(() {
      index = i;
      final selected = preview!.pages[i];
      motion = (kind == 'video' || motion) && selected.motion;
      failure = null;
    });
    Future<void> submit() async {
      final link = controller.text.trim();
      if (progress != null || link.isEmpty) return;
      update(() {
        failure = null;
        updated = start = DateTime.now();
        progress = DeckProgress(phase: canva ? DeckProgress_Phase.CANVA_LINK : DeckProgress_Phase.DRIVE_CHECK);
      });
      try {
        final media = !canva ? ImportMedia(driveUrl: link, driveKind: kind, background: background)
            : choice == null ? ImportMedia(canvaUrl: link)
            : ImportMedia(canvaPackage: choice.id, canvaPage: index + 1, canvaVideo: motion);
        final response = await core.requestDeck(Request(importMedia: media), (p) {
          if (!result.isCompleted && context.mounted) update(() { progress = p; updated = DateTime.now(); });
        });
        if (result.isCompleted || !context.mounted) return;
        if (canva && choice == null) {
          final ready = response.canvaMedia;
          if (ready.pages.isEmpty) {
            update(() { failure = s.canvaMediaFailure; progress = null; });
          } else {
            thumbnails = [for (final p in ready.pages) Uint8List.fromList(p.thumbnail)];
            preview = ready;
            progress = null;
            select(kind == 'video' ? ready.pages.indexWhere((p) => p.motion).clamp(0, ready.pages.length - 1) : 0);
          }
          return;
        }
        if (response.done.id.isEmpty) {
          update(() { failure = canva ? s.canvaMediaFailure : s.driveUnavailable; progress = null; });
          return;
        }
        path = response.done.id;
        close();
      } on CoreError catch (e) {
        if (result.isCompleted || !context.mounted) return;
        update(() {
          failure = canva ? switch (e.message) {
            'Canva: link' => slides ? s.slidesLinkError : s.canvaLinkError,
            'Canva: private' => s.slidesPrivate,
            'Canva: setup' => s.canvaMediaSetup(origin.label),
            'Drive: busy' => s.driveBusy,
            _ => s.canvaMediaFailure,
          } : e.code == ErrorCode.ERROR_CODE_CORE_UNAVAILABLE ? s.driveUnavailable : _driveProblem(s, e.message, kind);
          progress = null;
        });
        if (choice == null) focus.requestFocus();
      }
    }
    final waiting = progress;
    final reviewing = choice != null && page != null;
    final videoOnly = kind == 'video';
    final busy = waiting != null;
    final canImport = !busy && (!videoOnly || motion);
    final changeLink = MpButton(tooltip: s.mediaChangeLinkTip, label: s.mediaChangeLink, icon: MpIcons.link,
      large: true, kind: ButtonKind.quiet, onPressed: busy ? null : () {
        update(() { preview = null; thumbnails = const []; failure = null; });
        controller.selection = TextSelection(baseOffset: 0, extentOffset: controller.text.length);
        focus.requestFocus();
      });
    final cancel = MpButton(tooltip: s.cancelTip, label: s.editCancel, large: true, kind: ButtonKind.quiet, onPressed: close);
    Widget progressBody(DeckProgress p) => Column(
      mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        if (canva && choice == null)
          CanvaImportProgress(progress: p, started: start, updated: updated)
        else DeckImportProgress(p),
        const SizedBox(height: MpSpace.s1),
        Text(canva && choice == null ? help : s.driveMediaBackground, style: t.caption),
        const SizedBox(height: MpSpace.s3),
        Align(alignment: Alignment.centerRight, child: MpButton(
          tooltip: canva && choice == null ? s.canvaCheckCloseTip : s.driveBackgroundTip,
          label: canva && choice == null ? s.close : s.canvaBackground, large: true,
          wrapLabel: true, autofocus: true, onPressed: close)),
      ]);
    final content = !reviewing ? Column(
      crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
        Row(children: [
          DeckFormatMark(origin.label, size: 28),
          const SizedBox(width: MpSpace.s2),
          Expanded(child: Text(title, style: t.title)),
        ]),
        const SizedBox(height: MpSpace.s4),
        if (waiting != null) progressBody(waiting) else ...[
          Text(_linkName(s, origin), style: t.bodyStrong),
          const SizedBox(height: MpSpace.s1),
          MpTextField(controller: controller, focusNode: focus, name: _linkName(s, origin),
            hint: origin.example, keyboardType: TextInputType.url,
            disableAutofill: true, large: true, onEscape: close, onChanged: (_) => update(() { failure = null; }),
            onSubmitted: (_) => submit()),
          const SizedBox(height: MpSpace.s2),
          if (failure case final message?) MpBanner(text: message)
          else Text(canva ? help : switch (kind) {
            'video' => s.driveVideo,
            'image' => s.driveImage,
            _ => s.driveMedia,
          }, style: t.body),
          const SizedBox(height: MpSpace.s4),
          Wrap(spacing: MpSpace.s1, runSpacing: MpSpace.s1, alignment: WrapAlignment.end, children: [
            cancel,
            MpButton(tooltip: canva ? s.canvaPagesCheckTip : s.driveImportGoTip, label: canva ? s.canvaPagesCheck : s.planImportGo, large: true,
              icon: canva ? MpIcons.eye : MpIcons.arrowDown, kind: ButtonKind.primary,
              onPressed: controller.text.trim().isEmpty ? null : submit),
          ]),
        ],
      ]) : LayoutBuilder(builder: (context, box) {
        final wide = box.maxWidth >= 700 && t.textScale <= 1.55;
        final inline = box.maxWidth >= 400 * t.textScale;
        final formatWidth = 254 + (t.textScale - 1) * 130;
        final mediaWidth = box.maxWidth - formatWidth - MpSpace.s4;
        final previewHeight = math.min(306.0, mediaWidth * 9 / 16) +
            (choice.pages.length > 1 ? _CanvaPages.stripHeight + MpSpace.s2 : 0);
        final stage = _CanvaPages(
          pages: choice.pages, thumbnails: thumbnails, index: index, select: busy ? null : select,
          limit: wide ? 306 : 235,
        );
        final poster = _CanvaFormat(
          label: s.canvaPoster, detail: s.canvaFinalImage, icon: MpIcons.image,
          selected: !motion, choose: page.motion ? () => update(() { motion = false; failure = null; }) : null);
        final video = _CanvaFormat(
          label: s.canvaVideo, icon: MpIcons.film, selected: motion,
          detail: _videoMetadata(s, page),
          choose: videoOnly ? null : () => update(() { motion = true; failure = null; }));
        final options = Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          if (waiting != null) progressBody(waiting) else ...[
            if (videoOnly && !page.motion)
              Text(s.canvaNoClip, style: t.body)
            else ...[
              Text(s.mediaFormat, style: t.bodyStrong),
              const SizedBox(height: MpSpace.s2),
              if (!wide && inline && !videoOnly && page.motion)
                IntrinsicHeight(child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  Expanded(child: poster), const SizedBox(width: MpSpace.s1), Expanded(child: video),
                ]))
              else ...[
                if (!videoOnly) poster,
                if (!videoOnly && page.motion) const SizedBox(height: MpSpace.s1),
                if (page.motion) video,
              ],
            ],
            if (failure case final message?) ...[
              const SizedBox(height: MpSpace.s2),
              MpBanner(text: message),
            ],
          ],
        ]);
        final actions = Wrap(alignment: WrapAlignment.end, spacing: MpSpace.s1, runSpacing: MpSpace.s1, children: [
          cancel,
          MpButton(tooltip: motion || videoOnly ? s.canvaImportVideoTip : s.canvaImportPosterTip, label: motion || videoOnly ? s.mediaImportVideo : s.mediaImportPoster,
            icon: MpIcons.arrowDown, large: true, autofocus: true, kind: ButtonKind.primary,
            wrapLabel: true, onPressed: canImport ? submit : null),
        ]);
        final heading = Row(children: [
          DeckFormatMark(origin.label, size: 34),
          const SizedBox(width: MpSpace.s2),
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            MpTooltip(message: choice.name, onlyWhenClipped: true, child: Text(
              choice.name.isEmpty ? title : choice.name, style: t.title, maxLines: 2, overflow: TextOverflow.ellipsis)),
            Semantics(liveRegion: true, child: Text(s.mediaPageCount(index + 1, choice.pages.length), style: t.body)),
          ])),
          if (inline) ...[const SizedBox(width: MpSpace.s3), changeLink],
        ]);
        return CallbackShortcuts(bindings: {
          if (!busy) ...{
            const SingleActivator(LogicalKeyboardKey.arrowLeft): () { if (index > 0) select(index-1); },
            const SingleActivator(LogicalKeyboardKey.arrowRight): () { if (index+1 < choice.pages.length) select(index+1); },
          },
        }, child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          heading,
          if (!inline) ...[
            const SizedBox(height: MpSpace.s1),
            Align(alignment: Alignment.centerLeft, child: changeLink),
          ],
          SizedBox(height: wide ? MpSpace.s4 : MpSpace.s3),
          if (wide) Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Expanded(child: stage),
            const SizedBox(width: MpSpace.s4),
            SizedBox(width: formatWidth, child: ConstrainedBox(
              constraints: BoxConstraints(minHeight: previewHeight),
              child: Column(mainAxisAlignment: MainAxisAlignment.spaceBetween,
                crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  options,
                  if (!busy) Padding(padding: const EdgeInsets.only(top: MpSpace.s3), child: actions),
                ]),
            )),
          ]) else ...[
            stage,
            const SizedBox(height: MpSpace.s3),
            options,
            if (!busy) ...[const SizedBox(height: MpSpace.s3), actions],
          ],
        ]));
      });
    return MpResize(alignment: Alignment.center, duration: MpMotion.durDialog,
      child: SingleChildScrollView(child: SizedBox(width: reviewing ? 808 : 448, child: content)));
  }));
  WidgetsBinding.instance.addPostFrameCallback((_) { if (!result.isCompleted) focus.requestFocus(); });
  return result.future;
}

class DeckFormatMark extends StatelessWidget {
  const DeckFormatMark(this.format, {super.key, this.size = 22});
  final double size;
  final String format;

  @override
  Widget build(BuildContext context) {
    final asset = switch (format) {'PDF' => 'pdf', 'PowerPoint' => 'pptx', 'Canva' => 'canva',
      'Google Slides' => 'slides', 'Google Drive' => 'drive', _ => ''};
    if (asset.isEmpty) { return MpIcon(MpIcons.image, color: MpTheme.of(context).c.text2); }
    return Image.asset('assets/formats/$asset.png', width: size, height: size, excludeFromSemantics: true);
  }
}

/// The count comes from verified files at the booth. The local clock only
/// describes the wait. It cannot advance the bar or confirm a save.
class CanvaImportProgress extends StatefulWidget {
  const CanvaImportProgress({super.key, this.progress, this.started, this.updated, this.reports = true});
  final DeckProgress? progress;
  final DateTime? started, updated;
  final bool reports;

  @override
  State<CanvaImportProgress> createState() => _CanvaImportProgressState();
}

class _CanvaImportProgressState extends State<CanvaImportProgress> {
  late final Timer _clock;
  late final int _offset;
  late int _last;

  int _age(DateTime? time) => time == null ? 0 : DateTime.now().difference(time).inSeconds.clamp(0, 86400);

  @override
  void initState() {
    super.initState();
    _offset = _age(widget.started);
    _last = -_age(widget.updated ?? widget.started);
    _clock = Timer.periodic(const Duration(seconds: 1), (_) => setState(() {}));
  }

  @override
  void didUpdateWidget(CanvaImportProgress old) {
    super.didUpdateWidget(old);
    if (!identical(widget.progress, old.progress) || widget.updated != old.updated) _last = _clock.tick;
  }

  @override
  void dispose() {
    _clock.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final s = S.of(context);
    final t = MpTheme.of(context);
    final p = widget.progress;
    final phase = p?.phase;
    final total = p?.total ?? 0;
    final done = (p?.completed ?? 0).clamp(0, total);
    final label = switch (phase) {
      // Every slide is there, and the videos and sounds still come.
      DeckProgress_Phase.CANVA_SLIDES when total > 0 && done == total => s.canvaSavingMedia,
      DeckProgress_Phase.CANVA_LINK => s.canvaValidating,
      DeckProgress_Phase.CANVA_OPENING => s.canvaOpening,
      DeckProgress_Phase.CANVA_SLIDES => s.canvaSavingSlides,
      DeckProgress_Phase.CANVA_MEDIA => s.canvaSavingMedia,
      DeckProgress_Phase.CANVA_FINISHING => s.canvaFinishing,
      DeckProgress_Phase.SAVING => s.canvaSaving,
      _ => widget.reports ? s.canvaQueued : s.pptxRendering,
    };
    final steps = p?.canvaSteps ?? 0;
    final elapsed = _offset + _clock.tick;
    String two(int n) => n.toString().padLeft(2, '0');
    final time = '${two(elapsed ~/ 60)}:${two(elapsed % 60)}';
    final quiet = _clock.tick - _last;
    final slow = widget.reports && quiet >= 12;
    final digits = t.caption.copyWith(color: t.c.text2, fontFeatures: const [FontFeature.tabularFigures()]);
    return MpResize(child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Semantics(container: true, liveRegion: true, excludeSemantics: true, label: label,
        value: total > 0 ? s.pptxRendered(done, total) : null,
        child: Row(children: [
          Expanded(child: Text(label, style: t.bodyStrong)),
          if (total > 0 && done < total) ...[
            const SizedBox(width: MpSpace.s1),
            Text('${done * 100 ~/ total}%', style: t.subtitle.copyWith(color: t.c.accent,
              fontFeatures: const [FontFeature.tabularFigures()])),
          ],
        ]),
      ),
      if (total > 0) ...[
        const SizedBox(height: MpSpace.s1),
        DeckProgressBar(done / total),
      ],
      const SizedBox(height: MpSpace.s1),
      Wrap(spacing: MpSpace.s2, runSpacing: MpSpace.s0, alignment: WrapAlignment.spaceBetween, children: [
        if (total > 0) Text(s.pptxRendered(done, total), style: digits),
        if (steps > done) Text(s.canvaStepsSaved(steps), style: digits),
        Text(s.canvaElapsed(time), style: digits),
      ]),
      if (slow) ...[
        const SizedBox(height: MpSpace.s1),
        Semantics(liveRegion: quiet == 12, child: Text(s.canvaLastUpdate(quiet), style: t.caption.copyWith(color: t.c.text1))),
      ],
    ]));
  }
}

class DeckProgressBar extends StatelessWidget {
  const DeckProgressBar(this.fraction, {super.key});
  final double fraction;

  @override
  Widget build(BuildContext context) {
    final t = MpTheme.of(context);
    return ClipRRect(borderRadius: BorderRadius.circular(MpRadius.control),
      child: ColoredBox(color: t.c.stroke, child: SizedBox(height: 5,
        child: AnimatedFractionallySizedBox(alignment: Alignment.centerLeft,
          duration: t.dur(MpMotion.durMenu), curve: MpMotion.easeOut,
          widthFactor: fraction.clamp(0.0, 1.0), child: ColoredBox(color: t.c.accent)))));
  }
}


/// Slide rendering and file transfers have a measured fraction. Font requests and the
/// final save use the standard activity indicator, including reduced motion.
class DeckImportProgress extends StatelessWidget {
  const DeckImportProgress(this.progress, {super.key});
  final DeckProgress progress;

  @override
  Widget build(BuildContext context) {
    final t = MpTheme.of(context);
    final s = S.of(context);
    final p = progress;
    final drawing = p.phase == DeckProgress_Phase.RENDERING && p.total > 0;
    final receiving = p.phase == DeckProgress_Phase.DRIVE_RECEIVE && p.total > 0;
    final percent = receiving ? '${(p.completed * 100 / p.total).clamp(0, 100).round()}%' : null;
    final label = switch (p.phase) {
      DeckProgress_Phase.DRIVE_CHECK => s.driveCheck,
      DeckProgress_Phase.DRIVE_RECEIVE => s.driveReceive,
      DeckProgress_Phase.CHECKING => s.pptxChecking,
      DeckProgress_Phase.DOWNLOADING => s.pptxDownloading(p.family),
      DeckProgress_Phase.RENDERING => s.pptxRendering,
      DeckProgress_Phase.SAVING => s.pptxSaving,
      _ => s.planImporting,
    };
    return Semantics(
      container: true, liveRegion: !drawing && !receiving, excludeSemantics: true, label: label,
      value: drawing ? s.pptxRendered(p.completed, p.total) : percent,
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: MpSpace.s1),
        child: MpResize(
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [
            SizedBox(width: 18, child: drawing ? MpIcon(MpIcons.image, color: t.c.accent) : MpActivity(color: t.c.accent)),
            const SizedBox(width: MpSpace.s1),
            Expanded(child: TweenAnimationBuilder<double>(
              key: ValueKey(label), tween: Tween(begin: .65, end: 1),
              duration: t.dur(MpMotion.durMenu), curve: MpMotion.easeOut,
              child: Text(label, style: t.bodyStrong),
              builder: (_, opacity, child) => Opacity(opacity: opacity, child: child),
            )),
            if (drawing || receiving) ...[
              const SizedBox(width: MpSpace.s1),
              Text(percent ?? '${p.completed} / ${p.total}', style: t.caption.copyWith(
                  color: t.c.text2, fontFeatures: const [FontFeature.tabularFigures()])),
            ],
          ]),
          if (drawing || receiving) ...[
            const SizedBox(height: MpSpace.s1),
            DeckProgressBar(p.completed / p.total),
          ],
        ])),
      ),
    );
  }
}

/// Import deck… in Plan (docs/import/pptx.md): a speaker's PDF or PPTX into a library. The core reads
/// it, checks its fonts and makes the slide pictures; this panel says what drew them and which fonts
/// are missing on which slides. It opens from the library list, keeping the rundown in view.
class ImportPanel extends StatefulWidget {
  const ImportPanel({super.key, required this.plan, this.onImported, this.add, this.maxHeight, this.posters, this.standalone = false});
  final PlanController plan;
  final LibraryPosters? posters;
  final bool standalone;

  /// The most it may take of its column; the rest scrolls (default 40 % of the window).
  final double? maxHeight;

  /// After a successful import: the presentation's name and its library, to show it in the results.
  final void Function(String name, String library)? onImported;

  /// Puts the imported presentation where the operator came from. Without it, the result only closes.
  final ({ImportPlace place, Future<void> Function(String id) run})? add;

  @override
  State<ImportPanel> createState() => _ImportPanelState();
}

class _ImportPanelState extends State<ImportPanel> {
  final _path = TextEditingController();
  final _pathFocus = FocusNode(debugLabel: 'deck file');
  String? _library;
  bool _adding = false;

  PlanController get plan => widget.plan;

  @override
  void initState() {
    super.initState();
    plan.importPanels++;
    final run = plan.importing.value;
    _path.text = run == null ? '' : run.retryLink.isNotEmpty ? run.retryLink : run.path;
    _path.addListener(() => setState(() {}));
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      final run = plan.importing.value;
      if (run?.result case final result?) {
        widget.onImported?.call(result.deck.file, run!.library);
      } else if (run?.running != true) {
        _pathFocus.requestFocus();
      }
    });
  }

  @override
  void dispose() {
    plan.importPanels--;
    _path.dispose();
    _pathFocus.dispose();
    super.dispose();
  }

  /// Current cores use Decks (PPT). Older cores also accept other library names.
  List<String> _libraries() {
    if (plan.core.protocolMinor >= 14) return const ['PPT'];
    final counts = <String, int>{};
    for (final p in plan.show.lib.value.presentations.values) {
      counts[p.library] = (counts[p.library] ?? 0) + 1;
    }
    final l = counts.keys.toList()..sort((a, b) => counts[b]!.compareTo(counts[a]!));
    if (l.remove('PPT')) l.insert(0, 'PPT');
    return l.isEmpty ? ['PPT'] : l;
  }

  Future<void> _import(String path, String library) async {
    var run = plan.importing.value;
    final r = await plan.importDeck(path, library, source: run?.source, place: widget.add?.place);
    run = plan.importing.value;
    if (r == null || !mounted || !identical(run?.result, r)) return;
    if (run?.source != null) _path.clear();
    final name = plan.show.lib.value.presentations[r.presentationId]?.name ??
        (run?.source != null ? r.deck.file : path).split(RegExp(r'[\\/]')).last.replaceFirst(RegExp(r'\.[^.]*$'), '');
    widget.onImported?.call(name, library);
  }

  Future<void> _choose(S s) async {
    final picked = await pickDeckFile(s.planImportTitle);
    if (mounted && picked != null) _path.text = picked;
  }

  @override
  Widget build(BuildContext context) {
    final t = MpTheme.of(context);
    final s = S.of(context);
    return Watch([plan.importing, plan.backgroundCanva, plan.show.lib], (context) {
      final run = plan.importing.value;
      if (run == null) return const SizedBox.shrink();
      final libraries = _libraries();
      final library = _library ?? (run.library.isNotEmpty ? run.library : libraries.first);
      final path = _path.text.trim();
      final modern = plan.core.protocolMinor >= 14;
      final opened = run.source;
      // A link of another program changes the logo and the help at once.
      final source = opened == null || run.running || run.result != null ? opened : LinkSource.of(path, opened, plan.core.protocolMinor);
      final link = source != null, canva = source?.plays == true, drive = source == LinkSource.drive, slides = source == LinkSource.slides;
      final spacious = modern && widget.standalone;
      final sources = !link && plan.core.protocolMinor >= 52 && !run.running;
      final pathLabel = source == null ? s.planImportFile : _linkName(s, source);
      final pptx = !link && (run.progress != null || (run.result?.pptxPages ?? 0) > 0);
      final preparingCanva = run.canva && run.running;
      final background = plan.backgroundCanva.value;
      final waiting = canva && background?.running == true ? background?.source : null;
      final error = source == run.source ? run.error : null;
      KeyEventResult dismiss(FocusNode _, KeyEvent event) {
        if (event is! KeyDownEvent || event.logicalKey != LogicalKeyboardKey.escape) {
          return KeyEventResult.ignored;
        }
        plan.closeImport();
        return KeyEventResult.handled;
      }

      return Container(
        margin: modern ? EdgeInsets.zero : const EdgeInsets.fromLTRB(MpSpace.s3, 0, MpSpace.s3, MpSpace.s2),
        padding: spacious
            ? const EdgeInsets.fromLTRB(MpSpace.s4, MpSpace.s3, MpSpace.s3, MpSpace.s4)
            : link ? const EdgeInsets.fromLTRB(MpSpace.s3, MpSpace.s2, MpSpace.s2, MpSpace.s3)
            : const EdgeInsets.fromLTRB(MpSpace.s2, MpSpace.s1, MpSpace.s1, MpSpace.s2),
        // like the check's results: a share of its column, the rest scrolls
        constraints: BoxConstraints(maxHeight: widget.maxHeight ?? MediaQuery.sizeOf(context).height * 0.4),
        decoration: BoxDecoration(
          color: t.c.bgRaised,
          border: Border.all(color: t.c.stroke),
          borderRadius: BorderRadius.circular(MpRadius.overlay),
        ),
        child: MpResize(child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                if (pptx) ...[
                  const DeckFormatMark('PowerPoint'),
                  const SizedBox(width: MpSpace.s1),
                ] else if (link) ...[
                  DeckFormatMark(source.label),
                  const SizedBox(width: MpSpace.s1),
                ],
                Expanded(child: Text(pptx ? s.pptxImport : source == null ? s.planImportTitle
                    : canva && run.result != null ? s.canvaSaved : s.importFrom(source.label),
                    style: modern ? t.subtitle : t.bodyStrong, maxLines: 2, overflow: TextOverflow.ellipsis)),
                if (!preparingCanva) Semantics(
                  container: true,
                  child: MpButton(
                    icon: MpIcons.x,
                    kind: ButtonKind.ghost,
                    tooltip: run.result == null ? s.closeTip : s.importKeepTip,
                    onPressed: plan.closeImport,
                  ),
                ),
              ],
            ),
            Flexible(
              child: SingleChildScrollView(
                padding: const EdgeInsets.only(right: MpSpace.s1),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    if (spacious && !run.running && run.result == null) ...[
                      Text(s.planImportDestination, style: t.body.copyWith(color: t.c.text2)),
                      const SizedBox(height: MpSpace.s4),
                    ] else
                      const SizedBox(height: MpSpace.s1),
                    if (preparingCanva) ...[
                      CanvaImportProgress(progress: run.progress, started: run.started, updated: run.updated,
                        reports: plan.core.protocolMinor >= 56),
                      const SizedBox(height: MpSpace.s2),
                      Focus(onKeyEvent: dismiss, child: MpButton(
                        tooltip: s.canvaBackgroundTip(source!.label),
                        autofocus: true, label: s.canvaBackground, wrapLabel: true, expand: true, large: true,
                        icon: MpIcons.chevron, onPressed: plan.closeImport,
                      )),
                      const SizedBox(height: MpSpace.s1),
                      Text(s.canvaReopen(source.label), style: t.caption.copyWith(color: t.c.text2)),
                    ] else if (run.progress case final progress?) ...[
                      if (!run.drive) Text(run.path.split(RegExp(r'[\\/]')).last, maxLines: 2, overflow: TextOverflow.ellipsis,
                        style: t.caption.copyWith(color: t.c.text2)),
                      Focus(
                        autofocus: true,
                        onKeyEvent: dismiss,
                        child: DeckImportProgress(progress),
                      ),
                    ] else if (run.running)
                      Semantics(liveRegion: true, child: Text(s.planImporting, style: t.caption))
                    else if (error != null)
                      MpBanner(text: run.drive ? _driveProblem(s, error, 'deck') : run.canva ? switch (error) {
                        'Canva: link' => run.source == LinkSource.slides ? s.slidesLinkError : s.canvaLinkError,
                        'Canva: private' => s.slidesPrivate,
                        'Canva: browser' => s.canvaBrowserError,
                        'Canva: unavailable' => s.canvaUnavailable,
                        'Canva: storage' => s.canvaStorageError,
                        'Canva: limit' => s.canvaLimitError,
                        _ => s.canvaViewerError,
                      } : pdfImportProblem(s, error) ?? s.planImportFailed(error))
                    else if (run.result != null)
                      ..._result(context, run.result!),
                    if (!preparingCanva && (run.running || run.result != null || error != null)) const SizedBox(height: MpSpace.s2),
                    if (widget.add?.place case final place? when run.result != null && plan.document?.id == place.planId &&
                        plan.document!.segments.any((g) => g.id == place.segmentId &&
                            g.items.any((i) => i.presentation.presentationId == run.result!.presentationId)))
                      Padding(padding: const EdgeInsets.only(bottom: MpSpace.s1), child: Text(s.importAlready(place.name), style: t.body)),
                    if (modern && run.result != null)
                      Focus(
                        onKeyEvent: dismiss,
                        child: widget.add == null
                            ? MpButton(tooltip: s.importDoneTip, label: s.segmentDone, large: spacious, icon: MpIcons.check, kind: ButtonKind.primary,
                                autofocus: pptx || link, expand: true, onPressed: plan.closeImport)
                            : MpButton(tooltip: s.libraryAddToTip(widget.add!.place.name), label: s.editAddToSegment(widget.add!.place.name), wrapLabel: true, large: true, icon: MpIcons.plus, kind: ButtonKind.primary,
                                autofocus: pptx || link, expand: true, busy: _adding, onPressed: _adding ? null : () async {
                                  final id = run.result!.presentationId;
                                  setState(() => _adding = true);
                                  await widget.add!.run(id);
                                  if (mounted) setState(() => _adding = false);
                                }),
                      )
                    else if (!preparingCanva && !(run.drive && run.running) && run.progress == null) ...[
                      if (modern && !run.running) ...[
                        Text(pathLabel, style: t.label),
                        const SizedBox(height: MpSpace.s0),
                      ],
                      Row(
                        children: [
                          Expanded(
                            child: MpTextField(
                              controller: _path,
                              focusNode: _pathFocus,
                              name: pathLabel,
                              hint: source?.example ?? s.planImportFileHint,
                              large: spacious,
                              readOnly: run.running,
                              disableAutofill: link,
                              keyboardType: link ? TextInputType.url : TextInputType.text,
                              onEscape: plan.closeImport,
                              onSubmitted: (value) {
                                if (waiting == null && value.trim().isNotEmpty && plan.importing.value?.running != true) {
                                  _import(value.trim(), library);
                                }
                              },
                            ),
                          ),
                          if (!link && !kIsWeb && (Platform.isWindows || Platform.isMacOS)) ...[
                            const SizedBox(width: MpSpace.s1),
                            MpButton(tooltip: s.importChooseTip, label: s.planImportChoose, large: spacious, onPressed: run.running ? null : () => _choose(s)),
                          ],
                        ],
                      ),
                      if (waiting != null) ...[
                        const SizedBox(height: MpSpace.s1),
                        Semantics(liveRegion: true, child: Text(s.canvaImportWait(waiting.label), style: t.caption)),
                      ] else if (link && error == null) ...[
                        const SizedBox(height: MpSpace.s1),
                        Text(drive ? s.driveHint : slides ? s.slidesHelp : s.mediaCanvaHelp, style: t.caption),
                      ],
                      SizedBox(height: spacious ? MpSpace.s4 : link ? MpSpace.s3 : MpSpace.s1),
                      Wrap(
                        alignment: spacious && sources ? WrapAlignment.spaceBetween : modern ? WrapAlignment.end : WrapAlignment.start,
                        spacing: MpSpace.s1,
                        runSpacing: MpSpace.s1,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          if (sources)
                            Wrap(spacing: MpSpace.s1, runSpacing: MpSpace.s1, children: [
                              for (final from in LinkSource.values)
                                if (plan.core.protocolMinor >= from.since)
                                  MpButton(label: from.label, leading: DeckFormatMark(from.label),
                                    tooltip: s.importLinkTip(from.label), kind: ButtonKind.quiet, onPressed: () {
                                      plan.openLink(from);
                                      _path.text = plan.importing.value?.retryLink ?? '';
                                      _pathFocus.requestFocus();
                                    }),
                            ]),
                          if (!modern) ...[
                            Text(s.planImportLibrary, style: t.label),
                            for (final l in libraries)
                              MpButton(
                                tooltip: s.importLibraryTip(l),
                                label: l,
                                selected: l == library,
                                onPressed: run.running ? null : () => setState(() => _library = l),
                              ),
                          ],
                          MpButton(
                            tooltip: canva ? s.importPrepareTip : s.importGoTip,
                            label: canva ? s.canvaPrepare : s.planImportGo,
                            large: spacious, wrapLabel: link,
                            icon: link ? MpIcons.arrowDown : null,
                            kind: modern ? ButtonKind.primary : ButtonKind.standard,
                            strong: true,
                            busy: run.running,
                            onPressed: path.isEmpty || run.running || waiting != null ? null : () => _import(path, library),
                          ),
                        ],
                      ),
                    ],
                  ],
                ),
              ),
            ),
          ],
        )),
      );
    });
  }

  List<Widget> _result(BuildContext context, DeckImported r) {
    final t = MpTheme.of(context);
    final s = S.of(context);
    final file = r.deck.file;
    final count = r.slides;
    if (r.deck.pictures == DeckPictures.DECK_PICTURES_CANVA) {
      return [
        if (widget.posters case final cache?) FutureBuilder(
          future: plan.show.loadDoc(r.presentationId),
          builder: (context, data) {
            final paths = data.data?.order.map((slide) => slide.pageImage).nonNulls.take(3).toList();
            if (paths == null || paths.isEmpty) return const SizedBox.shrink();
            return Padding(padding: const EdgeInsets.only(bottom: MpSpace.s2), child: Row(children: [
              for (final (i, path) in paths.indexed) ...[
                if (i > 0) const SizedBox(width: MpSpace.s0),
                Expanded(child: AspectRatio(aspectRatio: 16 / 9,
                  child: ClipRRect(borderRadius: BorderRadius.circular(MpRadius.control),
                    child: WithLibraryPoster(cache: cache, media: MediaAsset(path: path),
                      builder: (context, poster) {
                        final fallback = ColoredBox(color: t.c.bgBase, child: Center(child: Text('${i + 1}', style: t.caption)));
                        return poster == null ? fallback : posterImage(poster, fit: BoxFit.contain, fallback: fallback);
                      })))),
              ],
            ]));
          },
        ),
        Text(file, style: t.bodyStrong, maxLines: 2, overflow: TextOverflow.ellipsis),
        const SizedBox(height: MpSpace.s1),
        Semantics(liveRegion: true, child: Text(count == r.canvaPages
          ? s.canvaSummary(r.canvaPages, r.canvaClips) : s.canvaResult(r.canvaPages, count, r.canvaClips), style: t.body)),
        const SizedBox(height: MpSpace.s1),
        if (r.deck.reviewPages.isNotEmpty)
          Text(canvaReviewText(s, r.deck.reviewPages), style: t.body)
        else
          Text(r.canvaClips == 0 ? s.canvaStatic : s.canvaReady, style: t.body),
        if (plan.core.protocolMinor >= 53) ...[
          const SizedBox(height: MpSpace.s1),
          Text(s.canvaAuto, style: t.caption),
          const SizedBox(height: MpSpace.s1),
          SpeakerRemote(show: plan.show, id: r.presentationId),
        ],
      ];
    }
    final line = r.pptxPages > 0
        ? s.pptxSteps(r.pptxPages, count - r.pptxPages, r.pptxTransitions)
        : switch (r.deck.pictures) {
      DeckPictures.DECK_PICTURES_PDF => s.planImportedPdf(count, file),
      DeckPictures.DECK_PICTURES_POWERPOINT => s.planImportedPowerPoint(count, file),
      _ => s.planImportedRenderer(count, file),
    };
    final exact = r.deck.pictures == DeckPictures.DECK_PICTURES_PDF;
    Widget row(MpIcons icon, Color color, String text) => Padding(
      padding: const EdgeInsets.only(top: MpSpace.s0),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.only(top: 2),
            child: MpIcon(icon, color: color),
          ),
          const SizedBox(width: MpSpace.s1),
          Expanded(child: Text(text, style: t.body)),
        ],
      ),
    );
    return [
      if (r.pptxPages > 0) Text(file, style: t.bodyStrong, maxLines: 2, overflow: TextOverflow.ellipsis),
      Semantics(liveRegion: true, child: row(exact || r.pptxPages > 0 ? MpIcons.check : MpIcons.warn,
          exact || r.pptxPages > 0 ? t.c.text2 : t.c.warn, line)),
      if (r.pptxPages > 0 && r.deck.reviewPages.isNotEmpty)
        row(MpIcons.warn, t.c.warn, s.pptxReviewEffects(slideNumbers(r.deck.reviewPages))),
      for (final f in r.deck.missingFonts)
        row(MpIcons.warn, t.c.warn, s.planImportFont(f.family, slideNumbers(f.slides))),
      if (r.embeddedFonts.isNotEmpty) row(MpIcons.check, t.c.text2, s.planImportEmbedded(r.embeddedFonts.join(', '))),
      if (plan.core.protocolMinor >= 53)
        Padding(padding: const EdgeInsets.only(top: MpSpace.s2), child: SpeakerRemote(show: plan.show, id: r.presentationId)),
    ];
  }
}
