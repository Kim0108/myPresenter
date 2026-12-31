import 'dart:async';
import 'dart:isolate';

import 'package:fixnum/fixnum.dart';
import 'package:flutter/foundation.dart';
import 'package:protobuf/protobuf.dart' show InvalidProtocolBufferException;
import 'package:web_socket/web_socket.dart';

import '../platform/scene.dart';
import '../state/show.dart' show Core;
import '../state/slides.dart' show SlideRef;
import 'browser_session.dart';
import 'pb/api.pb.dart';
import 'preview_pacing.dart';

/// How the operator UI sees its link to the core (docs/ui/ia.md, "How errors and latency are shown").
enum Link {
  /// Not connected yet, or reconnecting after the first try failed less than a second ago.
  connecting,

  /// Connected and answering.
  ok,

  /// A live command has waited longer than [CoreClient.slowAfter] for its answer.
  slow,

  /// The socket is closed or a command got no answer within [CoreClient.lostAfter].
  lost,
}

/// A request the core did not answer: not sent (no connection), timed out, or refused.
class CoreError implements Exception {
  CoreError(this.code, this.message, {this.currentRevision, this.meaningChanges = const []});
  final ErrorCode code;
  final String message;
  final Int64? currentRevision;

  /// For ERROR_CODE_CONFIRM_MEANING_CHANGE: the words the edit changes in a verified song.
  final List<MeaningChange> meaningChanges;
  @override
  String toString() => 'CoreError($code, $message)';
}

/// Frames at or above this size are decoded on another isolate, so a Snapshot or a long presentation
/// never stalls a UI frame (owner decision from the API research). Telemetry is about 200 bytes.
const bigFrame = 32 * 1024;

/// A dead line answers no attempt to connect, and the system repeats such an attempt ever more rarely. A new one
/// gets through as soon as the line is back. Every fourth attempt keeps the full time, for a very slow network.
const _stuck = Duration(seconds: 4);
const _backoff = [Duration(milliseconds: 250), Duration(milliseconds: 500), Duration(seconds: 1)];

ServerMessage _decode(Uint8List bytes) => ServerMessage.fromBuffer(bytes);

// Top level, so the closure sent to the other isolate captures only the bytes.
Future<ServerMessage> _decodeAway(Uint8List bytes) => Isolate.run(() => _decode(bytes));

/// Where the in-app assistant's answers arrive: only the client that asked gets them.
abstract interface class HelpSource {
  Stream<HelpAnswer> get helpAnswers;
}

/// Progress is scoped to the pending request. Older booths and local practice
/// still deliver the final response without reporting individual phases.
/// Every report starts the waiting time again: a long presentation takes more than ten minutes.
extension DeckRequests on Core {
  Future<Response> requestDeck(Request request, ValueChanged<DeckProgress> onProgress,
      {Duration timeout = const Duration(seconds: 310)}) {
    final client = this;
    return client is CoreClient
        ? client._sendRequest(request, timeout, progress: onProgress)
        : client.request(request, timeout: timeout);
  }
}

/// One WebSocket to the core, protobuf framed (api/README.md): Hello, Welcome, then a Snapshot or the
/// events missed since the last session; then events, responses and latest-only telemetry. Reconnects
/// by itself and resumes the session when the core still has the missed events.
class CoreClient implements Core, HelpSource {
  CoreClient(
    this.uri, {
    this.onSnapshot,
    this.onEvent,
    this.onTelemetry,
    this.onAccessEnded,
    this.connector = WebSocket.connect,
    this.acceptsSession,
    this.slowAfter = const Duration(milliseconds: 150),
    this.lostAfter = const Duration(seconds: 1),
    this.quiet = const Duration(seconds: 1),
    this.beat,
    this.handshakeTimeout = const Duration(seconds: 12),
  });

  /// Where the core listens; follows it when Settings moves the API (close code [moved]).
  Uri uri;
  final void Function(Snapshot)? onSnapshot;
  final void Function(Event)? onEvent;
  final void Function(Telemetry)? onTelemetry;
  final void Function({required bool expired})? onAccessEnded;
  final Future<WebSocket> Function(Uri) connector;
  final bool Function(String session)? acceptsSession;
  final Duration slowAfter, lostAfter, handshakeTimeout;

  /// How long the line may bring nothing at all while an answer is due. Over the internet a packet can come
  /// seconds late, and it still comes sooner than a new connection.
  final Duration quiet;

  /// A browser asks the booth this often whether it is there, and knows within [quiet] that it is not.
  final Duration? beat;
  Timer? _beats;
  final _unanswered = <Int64, Stopwatch>{};
  Int64 _lastBeat = Int64.ZERO;
  DateTime? _asked;
  Int64? _proveFrom;
  bool get _offline => _proveFrom != null;

  /// The active operator language can change without reopening the socket.
  String? saveFailedText;

  @override
  final ValueNotifier<Link> link = ValueNotifier(Link.connecting);

  /// Round trip of the last answered request.
  @override
  final ValueNotifier<Duration?> roundTrip = ValueNotifier(null);

  /// The distance to the booth over the relay: the shortest round trip of the first two seconds, or the first
  /// one after them. Later answers may come over a short path (direct.dart), and that path can end.
  Duration? fastest;
  final _joined = Stopwatch();
  final _heard = Stopwatch();

  final _help = StreamController<HelpAnswer>.broadcast();
  final _webPreviews = StreamController<WebPreviewFrame>.broadcast();
  @override
  Stream<HelpAnswer> get helpAnswers => _help.stream;
  Stream<WebPreviewFrame> get webPreviewFrames => _webPreviews.stream;
  final previewPacing = PreviewPacing();
  final _arrival = Stopwatch();

  WebSocket? _ws;
  String _session = '';
  int _protocolMinor = 0;
  Int64 _seq = Int64.ZERO;
  var _nextId = 1;
  final _pending = <Int64, _Pending>{};
  Future<void> _inbox = Future.value();
  Timer? _retry;
  Timer? _handshake;
  bool _synced = false;
  bool _positionReady = false;
  var _failures = 0;
  var _closed = false;
  var _welcomed = false;

  Int64 get seq => _seq;
  @override
  String get session => _session;
  DateTime? lastContact;
  bool readOnly = false;
  bool webControlTaken = false;
  bool webPreviews = false;
  // A monitoring connection learns which stills it may show from ListMedia.
  // Share that reply between all visible cards and forget it on reconnect.
  Future<Set<String>>? _readingShelf;
  Set<String> _previewPaths = const {};
  final _deckPaths = <String>{};

  @override
  int get protocolMinor => _protocolMinor;

  Future<void> start() => _open();

  Future<void> _open() async {
    if (_closed || _ws != null || _handshake != null) return;
    _retry?.cancel();
    // A socket can stall before the upgrade, the Welcome or the first picture.
    // A late result from an expired attempt must never replace its successor.
    final attempt = _handshake = Timer(handshakeTimeout, _dropped);
    final opening = beat == null || _failures % 4 == 0 ? null : Timer(_stuck, () {
      if (attempt == _handshake && _ws == null) _dropped();
    });
    try {
      if (kIsWeb && _failures % 10 == 3) {
        final session = await resumeBrowser();
        if (attempt != _handshake) return;
        if (session != null && !session.authenticated) {
          endBrowserAccess(expired: true);
          return;
        }
        if (session?.transferred == true) webControlTaken = true;
      }
      final ws = await connector(uri);
      if (attempt != _handshake) {
        await _closeSocket(ws);
        return;
      }
      _ws = ws;
      _welcomed = false;
      fastest = null;
      _joined..reset()..start();
      _heard..reset()..start();
      var moving = false;
      ws.events.listen((event) {
        if (!identical(ws, _ws)) return;
        switch (event) {
          case BinaryDataReceived(:final data):
            _heard.reset();
            _frame(ws, data);
          case CloseReceived(:final code, :final reason):
            if (code == moved && !kIsWeb) {
              // A move comes after the answers, including large ones still decoding.
              moving = true;
              _inbox = _inbox.then((_) {
                if (identical(ws, _ws)) _ended(code, reason);
              });
            } else {
              _ended(code, reason);
            }
          case TextDataReceived(): break;
        }
      }, onDone: () {
        if (!moving && identical(ws, _ws)) _dropped();
      }, onError: (Object _) {
        if (identical(ws, _ws)) _dropped();
      }, cancelOnError: true);
      ws.sendBytes(
        ClientMessage(
          hello: Hello(
            protocolMajor: 1,
            protocolMinor: 81,
            client: 'operator-ui',
            // Web file permissions belong to this socket. Even a monitor
            // needs a fresh snapshot to reopen the visible presentations.
            resumeSession: webPreviews ? '' : _session,
            resumeAfterSeq: webPreviews ? Int64.ZERO : _seq,
            telemetry: true,
          ),
        ).writeToBuffer(),
      );
    } catch (_) {
      if (attempt == _handshake) _dropped();
    } finally {
      opening?.cancel();
    }
  }

  void _connected() {
    _handshake?.cancel();
    _handshake = null;
    _failures = 0;
    _setLink(Link.ok);
    if (beat case final every? when protocolMinor >= 96) {
      _askBooth();
      _beats?.cancel();
      _beats = Timer.periodic(every, (_) => _askBooth());
    }
  }

  /// One beat (api/README.md). The oldest one without an answer tells how long the booth has been silent. A page
  /// in the background sends fewer beats, so the time between two of them says nothing.
  void _askBooth() {
    final ws = _ws;
    if (ws == null) return;
    final silent = _unanswered.values.firstOrNull?.elapsed ?? Duration.zero;
    // After so long the system repeats what is lost ever more rarely, and a new connection is sooner there.
    if (silent > quiet * 2 + _way) return _dropped();
    // A computer that slept still shows the slide of then. The answer to this beat proves the line.
    final now = DateTime.now(), slept = now.difference(_asked ?? now) > quiet + const Duration(seconds: 1);
    _asked = now;
    if (slept || silent > quiet && !_offline) {
      _goOffline();
      if (slept) _proveSoon(ws);
    } else if (silent > const Duration(milliseconds: 1500) + _way && link.value == Link.ok) {
      _setLink(Link.slow);
    }
    final id = Int64(_nextId++);
    _unanswered[id] = Stopwatch()..start();
    try {
      ws.sendBytes(ClientMessage(request: Request(id: id)).writeToBuffer());
    } on WebSocketConnectionClosed {
      // The stream delivers the close reason, which can include a new address.
      _unanswered.remove(id);
    }
  }

  /// The controls stop at once, and the connection stays: news on it brings them back sooner than a new one.
  /// The booth refuses a Live command that is still on its way (core/src/remote.rs), so nothing moves later.
  void _goOffline() {
    _proveFrom = Int64(_nextId);
    _setLink(Link.lost);
    _pending.removeWhere((_, p) {
      if (!p.live) return false;
      p.cancelTimers();
      p.done.completeError(CoreError(ErrorCode.ERROR_CODE_CORE_UNAVAILABLE, 'offline'));
      return true;
    });
  }

  /// The browser says that its network went away, or that it came back or somebody looks at the page again. That
  /// is sooner than a missed beat.
  void network({required bool online}) {
    if (!online) {
      if (_beats?.isActive ?? false) _goOffline();
      return;
    }
    final ws = _ws;
    if (ws == null) {
      if (_handshake == null) unawaited(_open());
      return;
    }
    if (!(_beats?.isActive ?? false)) return;
    _askBooth();
    if (_offline) _proveSoon(ws);
  }

  /// Another network has another address, and a line that slept may be gone: the old one stays silent there.
  void _proveSoon(WebSocket ws) {
    final first = _proveFrom;
    Timer(const Duration(seconds: 1) + _way * 2, () {
      if (_proveFrom == first && identical(ws, _ws)) _dropped();
    });
  }

  void _boothAnswered(Int64 id) {
    _unanswered.removeWhere((sent, _) => sent <= id);
    // A reply already on its way before the interruption cannot reopen Live.
    if (_proveFrom case final first? when id < first) return;
    _lastBeat = id;
    if ((_unanswered.values.firstOrNull?.elapsed ?? Duration.zero) > quiet) return;
    if (_offline || link.value == Link.slow && !_pending.values.any((p) => p.slow)) {
      _proveFrom = null;
      _setLink(Link.ok);
    }
  }

  void _frame(WebSocket source, Uint8List bytes) {
    // Frames are handled strictly in arrival order; only the decoding of big ones leaves this isolate.
    _inbox = _inbox.then((_) async {
      if (!identical(source, _ws)) return;
      try {
        final m = !kIsWeb && bytes.length >= bigFrame ? await _decodeAway(bytes) : _decode(bytes);
        if (identical(source, _ws)) {
          if (kIsWeb) lastContact = DateTime.now();
          _handle(m);
        }
      } catch (error, stack) {
        if (!identical(source, _ws)) return;
        // A failed event must not advance the resume cursor or poison the
        // ordered inbox. Ask for a fresh snapshot without logging any content.
        _session = '';
        _seq = Int64.ZERO;
        _dropped();
        if (error is! InvalidProtocolBufferException) {
          FlutterError.reportError(FlutterErrorDetails(
            exception: StateError('Cannot apply booth update (${error.runtimeType}).'),
            stack: stack,
            library: 'myPresenter',
          ));
        }
      }
    });
  }

  void _handle(ServerMessage m) {
    if (!_welcomed && !m.hasWelcome() && acceptsSession != null) {
      _dropped();
      return;
    }
    switch (m.whichMsg()) {
      case ServerMessage_Msg.welcome:
        final w = m.welcome;
        if (acceptsSession?.call(w.session) == false) {
          _dropped();
          return;
        }
        readOnly = w.readOnly;
        if (!readOnly) webControlTaken = false;
        webPreviews = w.webPreviews;
        if (kIsWeb && webPreviews) {
          SceneEngine.instance.begin();
          if (w.protocolMinor >= 95) SceneEngine.instance.start();
          previewPacing.reset();
          _arrival..reset()..start();
        }
        _readingShelf = null;
        _previewPaths = const {};
        _deckPaths.clear();
        if (w.session != _session) _seq = Int64.ZERO; // a restarted core: a Snapshot follows
        _session = w.session;
        _protocolMinor = w.protocolMinor;
        _welcomed = true;
        _synced = w.resumed;
        // A Hello confirms the session, not the page that is on air.
        // Document reads may start now. Live waits for the actual position.
        if (onTelemetry == null) {
          _positionReady = true;
          _connected();
        }
      case ServerMessage_Msg.snapshot:
        onSnapshot?.call(m.snapshot);
        _seq = m.snapshot.seq;
        _synced = true;
      case ServerMessage_Msg.event:
        onEvent?.call(m.event);
        _seq = m.event.seq;
      case ServerMessage_Msg.telemetry:
        if (!_welcomed || !_synced) return;
        if (kIsWeb && webPreviews) previewPacing.frame(_arrival.elapsedMilliseconds, m.telemetry.time);
        final first = !_positionReady;
        _positionReady = true;
        onTelemetry?.call(m.telemetry);
        if (first && _welcomed) _connected();
      case ServerMessage_Msg.response:
        if (_unanswered.containsKey(m.response.id)) return _boothAnswered(m.response.id);
        final p = _pending.remove(m.response.id);
        if (p == null) return;
        p.cancelTimers();
        final trip = roundTrip.value = p.clock.elapsed;
        final best = fastest;
        if (best == null || trip < best && _joined.elapsed < const Duration(seconds: 2)) fastest = trip;
        if (p.live && kIsWeb && webPreviews) {
          previewPacing.liveResponse(_arrival.elapsedMilliseconds, p.clock.elapsed);
        }
        if (m.response.hasError()) {
          final e = m.response.error;
          final message = e.code == ErrorCode.ERROR_CODE_SAVE_FAILED ? saveFailedText ?? e.message : e.message;
          p.done.completeError(CoreError(e.code, message, currentRevision: e.currentRevision, meaningChanges: e.meaningChanges));
        } else {
          if (readOnly && webPreviews && m.response.hasPresentation()) {
            final doc = m.response.presentation.presentation;
            if (doc.hasDeck() || doc.library.toLowerCase() == 'ppt') {
              for (final group in doc.groups) {
                for (final slide in group.slides) {
                  final image = SlideRef(0, slide, group).pageImage;
                  if (image != null && _deckPaths.length < 16384) _deckPaths.add(image);
                }
              }
            }
          }
          p.done.complete(m.response);
        }
        if (p.live && link.value == Link.slow && !_pending.values.any((p) => p.slow)) _setLink(Link.ok);
      case ServerMessage_Msg.deckProgress:
        final p = m.deckProgress;
        _pending[p.requestId]
          ?..restart()
          ..progress?.call(p);
      case ServerMessage_Msg.help:
        _help.add(m.help);
      case ServerMessage_Msg.webPreviewFrame:
        if (kIsWeb && webPreviews) _webPreviews.add(m.webPreviewFrame);
      case ServerMessage_Msg.webScene:
        SceneEngine.instance.receive(m.webScene);
      case ServerMessage_Msg.authChallenge:
        // Clients on the core's own computer are never asked (api/README.md); remote use is not built.
        _dropped();
      case ServerMessage_Msg.notSet:
        break;
    }
  }

  /// Sends a request and completes with the core's response, or a [CoreError]: not sent when there is
  /// no connection, CORE_UNAVAILABLE after [timeout], or the core's own error.
  @override
  Future<Response> request(Request r, {Duration timeout = const Duration(seconds: 5)}) {
    if (readOnly && webPreviews && r.hasMediaPoster() && !r.mediaPoster.motion &&
        !_previewPaths.contains(r.mediaPoster.path) && !_deckPaths.contains(r.mediaPoster.path)) {
      return _monitorPoster(r, timeout);
    }
    return _sendRequest(r, timeout);
  }

  Future<Response> _monitorPoster(Request r, Duration timeout) async {
    final connection = _ws;
    final shelf = _readingShelf ??= _sendRequest(Request(listMedia: ListMedia()), timeout).then(
      (reply) => {for (final asset in reply.mediaShelf.assets) if (!asset.missing) asset.path},
    );
    try {
      final paths = await shelf;
      if (connection != _ws || !_welcomed) {
        throw CoreError(ErrorCode.ERROR_CODE_CORE_UNAVAILABLE, 'The booth connection changed.');
      }
      _previewPaths = paths;
      if (!paths.contains(r.mediaPoster.path)) {
        throw CoreError(ErrorCode.ERROR_CODE_NOT_FOUND, 'This media file is unavailable.');
      }
    } finally {
      if (identical(_readingShelf, shelf)) _readingShelf = null;
    }
    return _sendRequest(r, timeout);
  }

  Future<Response> _sendRequest(Request r, Duration timeout, {ValueChanged<DeckProgress>? progress}) {
    final ws = _ws;
    if (ws == null || !_welcomed || _offline || r.hasLive() && !_positionReady || r.hasEditPresentation() && !_synced) {
      return Future.error(CoreError(ErrorCode.ERROR_CODE_CORE_UNAVAILABLE, 'not connected'));
    }
    if (r.hasLive() && readOnly) {
      return Future.error(CoreError(ErrorCode.ERROR_CODE_UNAUTHORIZED, 'This browser does not control the booth.'));
    }
    final id = Int64(_nextId++);
    r.id = id;
    if (r.hasLive() && _lastBeat > Int64.ZERO) r.beat = _lastBeat;
    final p = _Pending(Completer<Response>(), Stopwatch()..start(), live: r.hasLive(), progress: progress);
    void late() {
      // The booth is there and works on the answer: the line brings other news, or the beats watch it.
      if (_pending.containsKey(id) && p.clock.elapsed < handshakeTimeout && ((_beats?.isActive ?? false) || _heard.elapsed < quiet + _way)) {
        p.timer = Timer(lostAfter, late);
        return;
      }
      if (_pending.remove(id) != null) {
        p.cancelTimers();
        p.done.completeError(CoreError(ErrorCode.ERROR_CODE_CORE_UNAVAILABLE, 'no answer in $timeout'));
        // A timeout does not tell us whether the booth applied the command.
        // Resume from the last confirmed event. Never resend a Live command.
        final background = r.hasCheckRundownFiles() || r.checkPlaylist.background ||
            r.hasImportMedia() || r.hasListMedia() || r.hasMediaPoster() ||
            r.hasImportDeck() && (r.importDeck.canvaUrl.isNotEmpty || r.importDeck.driveUrl.isNotEmpty || r.importDeck.refreshCanva);
        if (!background) _dropped();
      }
    }

    p.begin(timeout, late);
    _pending[id] = p;
    // No polling while idle, scanning a document, or importing media.
    final slow = slowAfter + _way;
    if (p.live && slow < timeout) {
      p.warning = Timer(slow, () {
        p.slow = true;
        if (link.value == Link.ok) _setLink(Link.slow);
      });
    }
    try {
      ws.sendBytes(ClientMessage(request: r).writeToBuffer());
    } on WebSocketConnectionClosed {
      // Fail only this unsent command. The queued close still tells us where to reconnect.
      _pending.remove(id);
      p.cancelTimers();
      p.done.completeError(CoreError(ErrorCode.ERROR_CODE_CORE_UNAVAILABLE, 'connection closed'));
    }
    return p.done.future;
  }

  /// A live command; the answer comes within [lostAfter] or the link counts as lost. A booth on another
  /// continent gets the time of the way on top: a line that is only long is not lost.
  @override
  Future<Response> live(LiveCommand c) => request(Request(live: c), timeout: lostAfter + _way * 2);

  Duration get _way => fastest ?? Duration.zero;

  void _setLink(Link l) {
    if (link.value != l) link.value = l;
  }

  /// The core closes with this code when its API moved; the reason is the new host:port.
  static const moved = 4001;

  void endBrowserAccess({bool expired = false}) {
    if (_closed || !kIsWeb) return;
    unawaited(close());
    onAccessEnded?.call(expired: expired);
  }

  void _ended(int? code, String reason) {
    if (kIsWeb && code == 1008) {
      endBrowserAccess(expired: true);
      return;
    }
    if (kIsWeb && code == 4003) webControlTaken = true;
    final to = code == moved && !kIsWeb ? reason : null;
    if (to == null || !to.contains(':') || _closed) return _dropped();
    uri = movedTo(uri, to);
    // the core answered what was asked before it closed; anything later is not sent
    _dropped(retry: false);
    _failures = 0;
    _setLink(Link.connecting);
    _retry = Timer(Duration.zero, _open);
  }

  void _dropped({bool retry = true, bool closeSocket = true}) {
    final socket = _ws;
    _ws = null;
    _handshake?.cancel();
    _handshake = null;
    _beats?.cancel();
    _unanswered.clear();
    _lastBeat = Int64.ZERO;
    _asked = null;
    _proveFrom = null;
    _inbox = Future.value();
    _positionReady = false;
    // A welcome alone cannot be resumed. Replaying events from zero would
    // leave us without the library if the first snapshot was interrupted.
    if (_welcomed && !_synced) {
      _session = '';
      _seq = Int64.ZERO;
    }
    _synced = false;
    // Keep the last contact time for the offline status in the title bar.
    if (socket != null && closeSocket) unawaited(_closeSocket(socket));
    _welcomed = false;
    for (final p in _pending.values) {
      p.cancelTimers();
      p.done.completeError(CoreError(ErrorCode.ERROR_CODE_CORE_UNAVAILABLE, 'connection closed'));
    }
    _pending.clear();
    _retry?.cancel();
    if (_closed || !retry) return;
    _failures++;
    // The first quick retries cover a core restart; after that every second, as the copy promises.
    if (_failures > 1 || link.value != Link.connecting) _setLink(Link.lost);
    _retry = Timer(_backoff[(_failures - 1).clamp(0, _backoff.length - 1)], _open);
  }

  Future<void> close() async {
    _closed = true;
    _retry?.cancel();
    final socket = _ws;
    _dropped(retry: false, closeSocket: false);
    if (socket != null) await _closeSocket(socket);
  }

  Future<void> _closeSocket(WebSocket socket) async {
    try {
      await socket.close();
    } on WebSocketConnectionClosed {
      // The peer already closed this socket.
    }
  }
}

/// The address to use after the core moved to `to` (host:port): a wildcard host (0.0.0.0, [::]) keeps
/// the host this client used, as the core is still on the same computer.
Uri movedTo(Uri uri, String to) {
  final i = to.lastIndexOf(':');
  final host = to.substring(0, i).replaceAll('[', '').replaceAll(']', '');
  final port = int.tryParse(to.substring(i + 1)) ?? uri.port;
  final wildcard = host == '0.0.0.0' || host == '::';
  return uri.replace(host: wildcard ? uri.host : host, port: port);
}

class _Pending {
  _Pending(this.done, this.clock, {required this.live, this.progress});
  final ValueChanged<DeckProgress>? progress;
  final Completer<Response> done;
  final Stopwatch clock;
  final bool live;
  late Timer timer;
  late void Function() restart;
  Timer? warning;
  bool slow = false;

  void begin(Duration timeout, void Function() onTimeout) {
    timer = Timer(timeout, onTimeout);
    restart = () {
      timer.cancel();
      timer = Timer(timeout, onTimeout);
    };
  }

  void cancelTimers() {
    timer.cancel();
    warning?.cancel();
  }
}
