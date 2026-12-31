import 'dart:async' show unawaited;
import 'dart:typed_data' show Uint8ClampedList;
import 'dart:ui' as ui show Image;

import 'package:flutter/foundation.dart' show Uint8List, ValueListenable;
import 'package:flutter/rendering.dart' show PlatformViewHitTestBehavior;
import 'package:flutter/widgets.dart';
import 'package:web/web.dart' as web;

import 'preview_canvas.dart';
import 'scene.dart' show WebFeed;
import 'scene_web.dart' show SceneCanvas;

/// One canvas per stream, outside Flutter's image cache.
class BrowserPicture extends StatefulWidget {
  const BrowserPicture({super.key, required this.jpeg, this.label}) : _monitor = false;
  BrowserPicture.monitor({required this.jpeg, this.label}) : _monitor = true, super(key: ObjectKey(jpeg));
  final ValueListenable<Uint8List> jpeg;
  final String? label;
  final bool _monitor;

  @override
  State<BrowserPicture> createState() => _BrowserPictureState();
}

class _BrowserPictureState extends State<BrowserPicture> {
  PreviewCanvas? _surface;
  SceneCanvas? _scene;
  ui.Image? _frame;
  bool _decoding = false;
  Uint8List? _painted;

  @override
  void initState() {
    super.initState();
    widget.jpeg.addListener(_show);
    if (widget._monitor) {
      _surface = PreviewCanvas.readable();
      _show();
    }
  }

  @override
  void didUpdateWidget(BrowserPicture oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.jpeg != widget.jpeg) {
      oldWidget.jpeg.removeListener(_show);
      widget.jpeg.addListener(_show);
      _show();
    }
  }

  void _created(Object element) {
    if (!mounted) return;
    final canvas = element as web.HTMLCanvasElement;
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style
      ..width = '100%'
      ..height = '100%'
      ..objectFit = 'contain'
      ..display = 'block'
      ..pointerEvents = 'none';
    _surface = PreviewCanvas(canvas);
    _show();
  }

  // A monitor has at most one decode in progress. A late decoder skips obsolete frames.
  Future<void> _show() async {
    final surface = _surface;
    if (surface == null || _decoding || widget.jpeg.value.isEmpty || (_scene?.drawing ?? false)) return;
    _decoding = true;
    final bytes = widget.jpeg.value;
    bool current() => mounted && _surface == surface && !(_scene?.drawing ?? false);
    try {
      if (await surface.draw(bytes, current) && current() && widget._monitor) {
        final snapshot = await surface.snapshot();
        if (!current()) return snapshot.dispose();
        _painted = bytes;
        _under(snapshot);
        // The booth sends pictures again, such as for a video.
        _scene?.visible = false;
      }
    } finally {
      _decoding = false;
      if (mounted && (_surface != surface || !identical(widget.jpeg.value, bytes))) _show();
    }
  }

  void _under(ui.Image next) {
    if (!mounted) return next.dispose();
    _frame?.dispose();
    setState(() => _frame = next);
  }

  Future<void> _copied(Uint8ClampedList pixels, int width, int height) async {
    final scene = _scene;
    final copy = await imageOf(pixels, width, height);
    if (scene == _scene && (scene?.drawing ?? false)) { _under(copy); } else { copy.dispose(); }
  }

  void _drawn(Object element, String preview) {
    if (!mounted) return;
    final canvas = element as web.HTMLCanvasElement;
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style
      ..width = '100%'
      ..height = '100%'
      ..display = 'block'
      ..pointerEvents = 'none';
    _scene?.dispose();
    _scene = SceneCanvas(canvas, preview, onCopy: _copied)..onPictures = () {
      if (mounted && !identical(_painted, widget.jpeg.value)) unawaited(_show());
    };
  }

  @override
  void dispose() {
    widget.jpeg.removeListener(_show);
    _scene?.dispose();
    _frame?.dispose();
    // Flutter may still be displaying the previous frame while the raster
    // worker draws the one without this platform view. Clearing an attached
    // canvas here would flash an empty monitor during dismissal.
    final canvas = _surface?.canvas;
    if (canvas != null && !canvas.isConnected) canvas.width = 0;
    _surface = null;
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Semantics(
    label: widget.label, image: true,
    // HTML views detach before the raster worker replaces Live on F12.
    // Paint the monitors and their labels in the same Flutter frame.
    child: widget._monitor
        ? Stack(fit: StackFit.expand, children: [
            RepaintBoundary(child: SizedBox.expand(child: RawImage(image: _frame, fit: BoxFit.contain))),
            if (widget.jpeg case final WebFeed feed) ValueListenableBuilder(valueListenable: feed.scene, builder: (context, preview, _) {
              if (preview == null) {
                _scene?.dispose();
                _scene = null;
                return const SizedBox.shrink();
              }
              _scene?.preview = preview;
              return HtmlElementView.fromTagName(tagName: 'canvas', onElementCreated: (element) => _drawn(element, feed.scene.value ?? preview),
                  hitTestBehavior: PlatformViewHitTestBehavior.transparent);
            }),
          ])
        : HtmlElementView.fromTagName(tagName: 'canvas', onElementCreated: _created,
            hitTestBehavior: PlatformViewHitTestBehavior.transparent),
  );
}
