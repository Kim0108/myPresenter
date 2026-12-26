import 'dart:async';

import 'package:flutter/foundation.dart';

import '../api/client.dart' show Link;
import '../platform/rescue.dart';

enum Rescue {
  /// The engine answers, or has only just stopped.
  none,

  /// Looking for a newer version, or downloading it.
  looking,

  /// A newer version is on this computer.
  ready,

  /// This is the newest version.
  newest,

  /// The search or the download did not work.
  failed,

  /// The updater has the new version.
  installing,
}

/// Watches the engine on this computer. The supervisor starts it again by itself, at the third try with
/// plain graphics. When that does not help either, a newer version is the way out, and this window
/// fetches it (#23).
class EngineWatch {
  EngineWatch(this.link, this.rescue, {required this.installer}) : _up = _connected(link.value) {
    link.addListener(_changed);
    if (!_up) _timer = Timer(patience, look);
  }

  final ValueListenable<Link> link;
  final EngineRescue rescue;

  /// Installs a version and closes this window. False: the updater refused it.
  final Future<bool> Function(String version) installer;

  static const _losses = 3, _within = Duration(minutes: 2);

  /// Without a connection. Longer than two failed starts and the plain one take together.
  static const patience = Duration(seconds: 30);

  /// A crash can follow seconds after a start. Connected for this long counts as running again.
  static const steady = Duration(seconds: 10);

  final state = ValueNotifier(Rescue.none);
  final percent = ValueNotifier<int?>(null);
  String version = '';

  final _lost = <DateTime>[];
  Timer? _timer;
  bool _up, _fetching = false, _disposed = false;

  static bool _connected(Link link) => link == Link.ok || link == Link.slow;

  void _changed() {
    final up = _connected(link.value);
    if (up == _up) return;
    _up = up;
    _timer?.cancel();
    if (up) {
      _timer = Timer(steady, _recovered);
      return;
    }
    final now = clock();
    _lost
      ..removeWhere((at) => now.difference(at) > _within)
      ..add(now);
    if (state.value != Rescue.none) return;
    if (_lost.length >= _losses) {
      unawaited(look());
    } else {
      _timer = Timer(patience, look);
    }
  }

  /// Replaceable in tests, where time does not pass by itself.
  @visibleForTesting
  DateTime Function() clock = DateTime.now;

  void _recovered() {
    if (state.value != Rescue.installing) state.value = Rescue.none;
  }

  Future<void> look() async {
    if (_disposed || state.value == Rescue.installing) return;
    state.value = Rescue.looking;
    if (_fetching) return; // the engine was back for a moment, and the download went on
    _fetching = true;
    var result = Rescue.failed;
    try {
      version = await rescue.fetch((p) { if (!_disposed) percent.value = p; }) ?? '';
      result = version.isEmpty ? Rescue.newest : Rescue.ready;
    } on Exception catch (e) {
      debugPrint('update without the engine: $e');
    }
    _fetching = false;
    if (_disposed) return;
    percent.value = null;
    // An engine that runs again offers the download itself.
    if (state.value == Rescue.looking) state.value = result;
  }

  Future<void> install() async {
    if (state.value != Rescue.ready) return;
    state.value = Rescue.installing;
    var taken = false;
    try {
      taken = await installer(version);
    } on Exception catch (e) {
      debugPrint('installing $version: $e');
    }
    if (!_disposed && !taken) state.value = Rescue.failed;
  }

  void dispose() {
    _disposed = true;
    _timer?.cancel();
    link.removeListener(_changed);
    state.dispose();
    percent.dispose();
  }
}
