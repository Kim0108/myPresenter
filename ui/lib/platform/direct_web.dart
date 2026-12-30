import 'dart:async';
import 'dart:convert';
import 'dart:js_interop';
import 'dart:math';
import 'dart:typed_data';

import 'package:http/http.dart' as http;
import 'package:web/web.dart' as web;
import 'package:web_socket/web_socket.dart';

import '../api/direct.dart';

/// Below this round trip nobody feels the relay, and Chrome need not ask about the local network.
const _far = Duration(milliseconds: 60);

/// Chrome keeps what does not leave. The relay brings these frames anyway.
const _full = 512 * 1024;

/// Names this page to the gateway, so that its next connection takes the place of the one it lost. The turn keeps
/// a late attempt from doing that to a newer one.
final _page = List.generate(4, (_) => Random.secure().nextInt(1 << 32).toRadixString(16).padLeft(8, '0')).join();
var _turn = 0;

web.WebSocket? _attempt;

/// As [WebSocket.connect], and it ends the attempt before it. A browser opens one connection to an address at a
/// time, so an attempt that hangs in a dead line would hold up the next one.
Future<WebSocket> _connect(Uri uri) {
  if (_attempt case final old? when old.readyState == web.WebSocket.CONNECTING) old.close();
  final socket = _attempt = web.WebSocket(uri.toString())..binaryType = 'arraybuffer';
  final relay = _Relay(socket), opened = Completer<WebSocket>();
  socket
    ..onopen = ((web.Event _) => opened.complete(relay)).toJS
    ..onmessage = ((web.MessageEvent event) => relay._received(event.data)).toJS
    ..onclose = ((web.CloseEvent event) {
      if (!opened.isCompleted) opened.completeError(WebSocketException('The gateway did not answer.'));
      relay._closed(event.code, event.reason);
    }).toJS;
  return opened.future;
}

class _Relay implements WebSocket {
  _Relay(this._socket);
  final web.WebSocket _socket;
  final _events = StreamController<WebSocketEvent>();

  void _received(JSAny? data) {
    if (_events.isClosed) return;
    _events.add(data.isA<JSString>() ? TextDataReceived((data as JSString).toDart)
        : BinaryDataReceived((data as JSArrayBuffer).toDart.asUint8List()));
  }

  void _closed(int code, String reason) {
    if (_events.isClosed) return;
    _events.add(CloseReceived(code, reason));
    unawaited(_events.close());
  }

  @override
  void sendBytes(Uint8List bytes) {
    if (_events.isClosed) throw WebSocketConnectionClosed();
    _socket.send(bytes.toJS);
  }

  @override
  void sendText(String text) {
    if (_events.isClosed) throw WebSocketConnectionClosed();
    _socket.send(text.toJS);
  }

  @override
  Future<void> close([int? code, String? reason]) async {
    if (_events.isClosed) throw WebSocketConnectionClosed();
    unawaited(_events.close());
    code == null ? _socket.close() : _socket.close(code, reason ?? '');
  }

  @override
  Stream<WebSocketEvent> get events => _events.stream;

  @override
  String get protocol => _socket.protocol;
}

/// `fastest`: the shortest round trip of this connection to the booth and back.
Future<WebSocket> connectCore(Uri uri, {required Duration? Function() fastest}) async => NearbySocket(
  await _connect(uri.replace(queryParameters: {...uri.queryParameters, 'page': _page, 'turn': '${++_turn}'})), _open,
  worthwhile: () => switch (fastest()) { final trip? => trip >= _far, null => null },
);

/// Tells [change] at once when this computer loses its network or gets it back, and when its page is in view again.
void watchNetwork(void Function({required bool online}) change) {
  web.window
    ..addEventListener('offline', ((web.Event _) => change(online: false)).toJS)
    ..addEventListener('online', ((web.Event _) => change(online: true)).toJS);
  web.document.addEventListener('visibilitychange', ((web.Event _) {
    if (web.document.visibilityState == 'visible' && web.window.navigator.onLine) change(online: true);
  }).toJS);
}

/// Asks the gateway to introduce this browser to its booth (gateway/direct.py). An older booth and the demo
/// have no such address.
Future<ShortPath?> _open({required void Function(Uint8List) onMessage, required void Function() onEnd}) async {
  final address = Uri.base.resolve('/access/direct');
  final servers = await http.get(address).timeout(const Duration(seconds: 5));
  if (servers.statusCode != 200) return null;
  final ice = (jsonDecode(servers.body) as Map)['ice'] as List;
  final connection = web.RTCPeerConnection(web.RTCConfiguration(iceServers: [
    for (final server in ice) web.RTCIceServer(urls: [for (final url in server['urls'] as List) (url as String).toJS].toJS),
  ].toJS));
  final path = _Channel(connection, connection.createDataChannel('frames')..binaryType = 'arraybuffer', onMessage, onEnd);
  try {
    await connection.setLocalDescription().toDart;
    await path.gathered();
    final offer = connection.localDescription?.sdp;
    final answer = await http.post(address, headers: {'Content-Type': 'application/json'}, body: jsonEncode({'sdp': offer}))
        .timeout(const Duration(seconds: 7));
    if (answer.statusCode != 200) throw StateError('The booth gave no answer (${answer.statusCode}).');
    await connection.setRemoteDescription(
      web.RTCSessionDescriptionInit(type: 'answer', sdp: (jsonDecode(answer.body) as Map)['sdp'] as String)).toDart;
    // Two routers that refuse each other never connect. Chrome may also wait for its user's answer about
    // the local network.
    await path.opened.timeout(const Duration(seconds: 30));
    return path;
  } catch (_) {
    path.close();
    return null;
  }
}

class _Channel implements ShortPath {
  _Channel(this._connection, this._channel, void Function(Uint8List) onMessage, void Function() onEnd) {
    void end() {
      if (_over) return;
      close();
      onEnd();
    }

    _channel
      ..onopen = ((web.Event _) {
        if (!_opened.isCompleted) _opened.complete();
      }).toJS
      ..onmessage = ((web.MessageEvent event) {
        if (!_over) onMessage((event.data as JSArrayBuffer).toDart.asUint8List());
      }).toJS
      ..onclose = ((web.Event _) => end()).toJS;
    _connection.onconnectionstatechange = ((web.Event _) {
      if (const {'disconnected', 'failed', 'closed'}.contains(_connection.connectionState)) end();
    }).toJS;
  }

  final web.RTCPeerConnection _connection;
  final web.RTCDataChannel _channel;
  final _opened = Completer<void>();
  var _over = false;

  Future<void> get opened => _opened.future;

  /// The offer goes out in one piece, so it waits for this browser's own addresses, at most 2 s.
  Future<void> gathered() async {
    if (_connection.iceGatheringState == 'complete') return;
    final done = Completer<void>();
    _connection.onicegatheringstatechange = ((web.Event _) {
      if (_connection.iceGatheringState == 'complete' && !done.isCompleted) done.complete();
    }).toJS;
    await done.future.timeout(const Duration(seconds: 2), onTimeout: () {});
  }

  @override
  void send(Uint8List message) {
    if (_over || _channel.readyState != 'open' || _channel.bufferedAmount > _full) return;
    _channel.send(message.toJS);
  }

  @override
  void close() {
    if (_over) return;
    _over = true;
    _connection.close();
  }
}
