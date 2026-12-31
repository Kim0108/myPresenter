// The short path beside the gateway's relay: every frame once and in order, whichever way it comes, and the
// relay alone when there is no path or it ends.
import 'dart:async';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:mypresenter_ui/api/direct.dart';
import 'package:web_socket/web_socket.dart';

Uint8List bytes(String text) => Uint8List.fromList(text.codeUnits);
Uint8List copy(int number, String text) {
  final frame = Uint8List(4 + text.length)..setAll(4, text.codeUnits);
  ByteData.sublistView(frame).setUint32(0, number);
  return frame;
}

class Relay implements WebSocket {
  final incoming = StreamController<WebSocketEvent>();
  final sent = <String>[];
  var closed = false;
  void bring(String text) => incoming.add(BinaryDataReceived(bytes(text)));
  @override
  Stream<WebSocketEvent> get events => incoming.stream;
  @override
  void sendBytes(Uint8List b) => sent.add(b.length > 9 ? '${b.length}' : String.fromCharCodes(b));
  @override
  void sendText(String s) => sent.add(s);
  @override
  Future<void> close([int? code, String? reason]) async => closed = true;
  @override
  String get protocol => '';
}

class Path implements ShortPath {
  final sent = <(int, String)>[];
  var closed = false;
  var failed = false;
  @override
  void send(Uint8List m) {
    if (failed) throw StateError('Channel closed while sending');
    sent.add((ByteData.sublistView(m).getUint32(0), String.fromCharCodes(m.skip(4))));
  }
  @override
  void close() => closed = true;
}

void main() {
  late Relay relay;
  late List<Path> paths;
  late void Function(Uint8List) arrive;
  late void Function() end;
  late List<String> seen;
  late NearbySocket socket;
  var closes = <int?>[];
  var none = false;

  Future<void> open(WidgetTester tester, {bool? Function()? far}) async {
    relay = Relay();
    paths = [];
    seen = [];
    closes = [];
    socket = NearbySocket(relay, ({required onMessage, required onEnd}) async {
      if (none) return null;
      arrive = onMessage;
      end = onEnd;
      paths.add(Path());
      return paths.last;
    }, worthwhile: far ?? () => true);
    socket.events.listen((e) => switch (e) {
      BinaryDataReceived(:final data) => seen.add(String.fromCharCodes(data)),
      CloseReceived(:final code) => closes.add(code),
      TextDataReceived() => null,
    });
    relay.bring('a');
    await tester.pump();
    expect(paths, isEmpty, reason: 'the page loads first');
    await tester.pump(const Duration(seconds: 2));
    await tester.pump();
  }

  testWidgets('each frame counts once and in order, whichever way brings it first', (tester) async {
    await open(tester);
    arrive(copy(1, 'b'));
    arrive(copy(3, 'd'));
    await tester.pump();
    expect(seen.join(), 'ab', reason: 'frame 2 went over the relay alone');
    relay..bring('b')..bring('c')..bring('d')..bring('e');
    await tester.pump();
    expect(seen.join(), 'abcde');
    await socket.close();
  });

  testWidgets('a press goes both ways with the number the relay gives it', (tester) async {
    await open(tester);
    socket.sendBytes(bytes('one'));
    socket.sendBytes(Uint8List(61 * 1024));
    socket.sendBytes(bytes('two'));
    expect(relay.sent, ['one', '${61 * 1024}', 'two']);
    expect(paths.single.sent, [(0, 'one'), (2, 'two')]);
    await socket.close();
    expect((relay.closed, paths.single.closed), (true, true));
  });

  testWidgets('a lost direct copy cannot fail an accepted press', (tester) async {
    await open(tester);
    paths.single.failed = true;
    socket.sendBytes(bytes('one'));
    expect(paths.single.closed, isTrue);
    socket.sendBytes(bytes('two'));
    await tester.pump(const Duration(seconds: 5));
    await tester.pump();
    socket.sendBytes(bytes('three'));
    expect(paths, hasLength(2));
    expect(paths.last.sent, [(2, 'three')]);
    expect(relay.sent, ['one', 'two', 'three']);
    await socket.close();
  });

  testWidgets('a path that ends leaves the relay, and opens again later', (tester) async {
    await open(tester);
    socket.sendBytes(bytes('one'));
    end();
    socket.sendBytes(bytes('two'));
    relay.bring('b');
    await tester.pump();
    expect((relay.sent.join(' '), seen.join()), ('one two', 'ab'));
    expect(paths.single.sent, [(0, 'one')]);
    await tester.pump(const Duration(seconds: 5));
    await tester.pump();
    socket.sendBytes(bytes('three'));
    expect(paths.last.sent, [(2, 'three')]);
    none = true;
    end();
    await tester.pump(const Duration(seconds: 6));
    expect(paths, hasLength(2), reason: 'the network is still away');
    none = false;
    await tester.pump(const Duration(minutes: 1));
    expect(paths, hasLength(3));
    await socket.close();
  });

  testWidgets('a closed relay ends the path at once, also when the booth still sends on it', (tester) async {
    await open(tester);
    relay.incoming.add(CloseReceived(4003, 'taken'));
    await tester.pump();
    arrive(copy(1, 'b'));
    await tester.pump(const Duration(seconds: 10));
    expect((closes.single, seen.join(), paths.single.closed), (4003, 'a', true));
    unawaited(relay.incoming.close());
    await tester.pump();
  });

  testWidgets('near the gateway, or without a path, the relay stays alone', (tester) async {
    await open(tester, far: () => false);
    await tester.pump(const Duration(minutes: 1));
    expect(paths, isEmpty);
    await socket.close();
    none = true;
    await open(tester);
    socket.sendBytes(bytes('one'));
    await tester.pump(const Duration(minutes: 5));
    expect(relay.sent, ['one']);
    expect(paths, isEmpty);
    await socket.close();
    none = false;
    bool? far;
    await open(tester, far: () => far);
    expect(paths, isEmpty, reason: 'the distance is not known yet');
    far = true;
    await tester.pump(const Duration(seconds: 2));
    expect(paths, hasLength(1));
    await socket.close();
  });
}
