import 'dart:async';
import 'dart:js_interop';
import 'dart:math' as math;
import 'dart:typed_data' show Uint8ClampedList;

import 'package:flutter/foundation.dart';
import 'package:web/web.dart' as web;

import '../api/pb/api.pb.dart' show WebScene;

/// The booth's own drawing engine, compiled for the browser (`web/`). It runs in a worker beside the page
/// and draws each preview on a canvas, at the speed of the display. A browser without WebGPU, a booth with
/// another scene format, or an engine that stops: the booth's pictures come instead.
class SceneEngine {
  static final instance = SceneEngine();

  /// The scene format to ask the booth for. 0 until the engine is ready, and after it stopped.
  final format = ValueNotifier<int>(0);

  /// The canvases that show a complete picture now.
  Stream<String> get shown => _shown.stream;
  final _shown = StreamController<String>.broadcast();

  final _copies = <String, void Function(Uint8ClampedList pixels, int width, int height)>{};

  web.Worker? _worker;
  int _tries = 0, _next = 0;

  void start() {
    if (_worker != null || _tries >= 3) return;
    _tries++;
    // Checks run without a graphics card.
    final software = web.window.localStorage.getItem('scene') == 'software';
    try {
      final worker = _worker = web.Worker('scene/worker.js${software ? '?software' : ''}'.toJS, web.WorkerOptions(type: 'module'));
      worker.onmessage = ((web.MessageEvent event) {
        final said = event.data as _Said;
        if (said.ready case final f?) format.value = f;
        if (said.shown case final id?) _shown.add(id);
        if (said.copyOf case final id?) _copies[id]?.call(said.copy!.toDart, said.width!, said.height!);
        if (said.ends ?? false) _tries = 3;
        if (said.failed != null) _stopped(worker);
      }).toJS;
      // The build has no engine, or the browser cannot run it.
      worker.onerror = ((web.Event _) => _stopped(worker)).toJS;
    } catch (_) {
      _worker = null;
    }
  }

  void _stopped(web.Worker worker) {
    if (_worker != worker) return;
    worker.terminate();
    _worker = null;
    final ran = format.value != 0;
    format.value = 0;
    // The graphics card can come back, as after a computer slept.
    if (ran) Timer(const Duration(seconds: 5), start);
  }

  void _send(_Order order, [JSObject? transfer]) =>
      transfer == null ? _worker?.postMessage(order) : _worker?.postMessage(order, [transfer].toJS);

  /// A new connection: the parts of the old one never become whole.
  void begin() => _send(_Order(what: 'begin'));

  void receive(WebScene part) {
    if (_worker == null) return;
    final data = part.data;
    final bytes = (data is Uint8List ? data : Uint8List.fromList(data)).toJS;
    // The message can be a view on the whole frame of the connection. Only its own bytes travel.
    final own = bytes.toDart.length == bytes.toDart.buffer.lengthInBytes ? bytes : _slice(bytes);
    _send(_Order(what: 'scene', data: own, stream: part.stream, more: part.more));
  }

  static JSUint8Array _slice(JSUint8Array bytes) => (bytes as _Bytes).slice();

  void keep(List<String> previews) => _send(_Order(what: 'keep', previews: [for (final p in previews) p.toJS].toJS));

  /// The page is out of sight while a monitor in a window of its own is not.
  void behind(bool on) {
    if (on != _behind) _send(_Order(what: 'behind', on: _behind = on));
  }

  bool _behind = false;
}

/// One canvas that the engine draws a preview on. It follows its size on the page.
class SceneCanvas {
  SceneCanvas(this.canvas, String preview, {this.onCopy}) : _preview = preview, id = 'c${SceneEngine.instance._next++}' {
    canvas.style.visibility = 'hidden';
    if (onCopy case final copy?) _engine._copies[id] = (pixels, width, height) { if (visible) copy(pixels, width, height); };
    _heard = _engine.shown.where((name) => name == id).listen((_) {
      visible = true;
      onShown?.call();
    });
    _sizes = web.ResizeObserver(((JSArray<web.ResizeObserverEntry> _, web.ResizeObserver _) => _size()).toJS)..observe(canvas);
  }

  final web.HTMLCanvasElement canvas;
  final String id;
  void Function()? onShown;

  /// Gets a small copy of the canvas about twice a second while it changes.
  final void Function(Uint8ClampedList pixels, int width, int height)? onCopy;
  String _preview;
  bool _placed = false;
  late final StreamSubscription<String> _heard;
  late final web.ResizeObserver _sizes;
  SceneEngine get _engine => SceneEngine.instance;

  bool get visible => canvas.style.visibility == 'visible';
  set visible(bool on) => canvas.style.visibility = on ? 'visible' : 'hidden';

  set preview(String name) {
    if (name == _preview) return;
    _preview = name;
    if (_placed) _engine._send(_Order(what: 'follow', id: id, preview: name));
  }

  void _size() {
    final box = canvas.getBoundingClientRect();
    if (box.width < 16 || box.height < 16) return;
    final view = canvas.ownerDocument?.defaultView ?? web.window;
    // As sharp as the display shows it, up to the width of the screen itself.
    final scale = math.min(view.devicePixelRatio, 1920 / box.width);
    final width = (box.width * scale).round(), height = (box.height * scale).round();
    if (_placed) return _engine._send(_Order(what: 'resize', id: id, width: width, height: height));
    _placed = true;
    canvas
      ..width = width
      ..height = height;
    final surface = canvas.transferControlToOffscreen();
    _engine._send(_Order(what: 'place', id: id, preview: _preview, canvas: surface, copy: onCopy != null), surface);
  }

  void dispose() {
    _sizes.disconnect();
    _heard.cancel();
    _engine._copies.remove(id);
    if (_placed) _engine._send(_Order(what: 'remove', id: id));
  }
}

extension type _Bytes(JSUint8Array _) implements JSUint8Array {
  external JSUint8Array slice();
}

extension type _Said._(JSObject _) implements JSObject {
  external int? get ready;
  external String? get shown;
  external String? get failed;
  external bool? get ends;
  external String? get copyOf;
  external JSUint8ClampedArray? get copy;
  external int? get width;
  external int? get height;
}

extension type _Order._(JSObject _) implements JSObject {
  external factory _Order({@JS('do') String what, JSObject data, int stream, bool more, JSArray<JSString> previews, String id, String preview,
      web.OffscreenCanvas canvas, int width, int height, bool on, bool copy});
}
