import 'dart:async';
import 'dart:collection';
import 'dart:typed_data';

import 'package:web_socket/web_socket.dart';

/// The largest frame with a copy, as in core/src/direct.rs.
const _maxCopy = 60 * 1024;

/// Copies that wait for an earlier frame of the relay. More are dropped: the relay brings them too.
const _maxHeld = 256;

/// Puts the frames of the relay and their copies back into one order, each once (core/src/direct.rs).
class InOrder {
  var _relayed = 0;
  var _next = 0;
  final _held = SplayTreeMap<int, Uint8List>();

  void relayed(Uint8List frame) {
    final number = _relayed++;
    if (number >= _next) _held[number] = frame;
  }

  void copied(int number, Uint8List frame) {
    if (number >= _next && _held.length < _maxHeld) _held.putIfAbsent(number, () => frame);
  }

  Uint8List? pop() {
    final frame = _held.remove(_next);
    if (frame != null) _next++;
    return frame;
  }
}

/// A short path to the booth that is open now.
abstract interface class ShortPath {
  /// Sends one message, or drops it when the path is full.
  void send(Uint8List message);
  void close();
}

/// Opens a short path. Null: this booth or this network has none, and asking again is no use.
typedef OpenShortPath = Future<ShortPath?> Function({
  required void Function(Uint8List message) onMessage,
  required void Function() onEnd,
});

/// The connection of a browser to the booth. The relay of the gateway carries every frame. A WebRTC channel
/// straight to the booth carries copies, and whichever arrives first counts. So a path that a router closes,
/// or never opens, leaves the relay as it was.
class NearbySocket implements WebSocket {
  NearbySocket(this._relay, this._open, {
    required this.worthwhile,
    this.settle = const Duration(seconds: 2),
    this.again = const Duration(seconds: 5),
  }) {
    _events.onListen = () {
      final frames = _relay.events.listen(_relayed, onError: _events.addError, onDone: _finish);
      _events
        ..onPause = frames.pause
        ..onResume = frames.resume
        ..onCancel = () {
          _stop();
          return frames.cancel();
        };
    };
  }

  final WebSocket _relay;
  final OpenShortPath _open;

  /// Whether the relay is far enough away. Null: not known yet.
  final bool? Function() worthwhile;

  /// What the page loads first goes over the relay alone.
  final Duration settle;

  /// The wait before a path that worked opens again. After a failed try it is twelve times as long.
  final Duration again;

  final _events = StreamController<WebSocketEvent>();
  final _order = InOrder();
  var _sent = 0;
  var _started = false;
  var _ended = false;
  var _worked = false;
  ShortPath? _path;
  Timer? _timer;

  void _relayed(WebSocketEvent event) {
    if (event is! BinaryDataReceived) {
      if (event is CloseReceived) _stop();
      _events.add(event);
      return;
    }
    _order.relayed(event.data);
    _deliver();
    // The booth has joined the relay.
    if (!_started) {
      _started = true;
      _timer = Timer(settle, _begin);
    }
  }

  void _copied(Uint8List message) {
    if (_ended || message.length < 4) return;
    _order.copied(ByteData.sublistView(message).getUint32(0), Uint8List.sublistView(message, 4));
    _deliver();
  }

  void _deliver() {
    while (!_ended) {
      final frame = _order.pop();
      if (frame == null) return;
      _events.add(BinaryDataReceived(frame));
    }
  }

  Future<void> _begin() async {
    if (_ended) return;
    switch (worthwhile()) {
      case null: _timer = Timer(settle, _begin);
      case false: return;
      case true:
        ShortPath? path;
        var over = false;
        try {
          path = await _open(onMessage: _copied, onEnd: () {
            over = true;
            _lost(path);
          });
        } catch (_) {
          // The relay goes on.
        }
        if (path != null && !over && !_ended) {
          _path = path;
          _worked = true;
          return;
        }
        path?.close();
        // A network that had a path a moment ago gets it back after a fault.
        if (_worked && !_ended) _timer = Timer(again * 12, _begin);
    }
  }

  void _lost(ShortPath? path) {
    if (path == null || !identical(path, _path)) return;
    _path = null;
    if (!_ended) _timer = Timer(again, _begin);
  }

  void _stop() {
    _ended = true;
    _timer?.cancel();
    final path = _path;
    _path = null;
    path?.close();
  }

  void _finish() {
    _stop();
    if (!_events.isClosed) unawaited(_events.close());
  }

  @override
  void sendBytes(Uint8List b) {
    _relay.sendBytes(b);
    final number = _sent++;
    if (_path case final path? when b.length <= _maxCopy) {
      final message = Uint8List(4 + b.length)..setAll(4, b);
      ByteData.sublistView(message).setUint32(0, number);
      try {
        path.send(message);
      } catch (_) {
        // The relay already has this press. Only the optional copy failed.
        _lost(path);
        path.close();
      }
    }
  }

  @override
  void sendText(String s) => _relay.sendText(s);

  @override
  Future<void> close([int? code, String? reason]) {
    _stop();
    return _relay.close(code, reason);
  }

  @override
  Stream<WebSocketEvent> get events => _events.stream;

  @override
  String get protocol => _relay.protocol;
}
