import 'dart:convert';
import 'dart:io';

import 'profile.dart';
import 'rescue.dart';

EngineRescue? installed() {
  final here = File(Platform.resolvedExecutable).parent, data = boothFolder;
  final engine = File(Platform.isMacOS ? '${here.parent.path}/Helpers/mypresenter-core'
      : '${here.path}/mypresenter${Platform.isWindows ? '.exe' : ''}');
  return data != null && engine.existsSync() ? RescueProcess(engine.path, '$data/logs/core.log') : null;
}

/// The engine's own program without its renderer, outputs, sound and library: `core::update::fetch`.
class RescueProcess implements EngineRescue {
  RescueProcess(this.engine, this.log);
  final String engine, log;

  @override
  Future<String?> fetch(void Function(int percent) progress) async {
    final process = await Process.start(engine, ['--fetch-update']);
    final errors = process.stderr.transform(const Utf8Decoder(allowMalformed: true)).join();
    String? ready;
    var answered = false;
    await for (final line in process.stdout.transform(const Utf8Decoder(allowMalformed: true)).transform(const LineSplitter())) {
      switch (line.trim().split(' ')) {
        case ['percent', final n]: if (int.tryParse(n) case final percent?) progress(percent.clamp(0, 100));
        case ['ready', final version]: (ready, answered) = (version, true);
        case ['none']: answered = true;
      }
    }
    final why = (await errors).trim();
    if (await process.exitCode != 0 || !answered) throw ProcessException(engine, const ['--fetch-update'], why);
    return ready;
  }

  @override
  Future<bool> install(String version) async => (await Process.run(engine, ['--apply-update', version])).exitCode == 0;

  @override
  Future<void> showLog() async {
    if (Platform.isMacOS) {
      await Process.run('/usr/bin/open', ['-R', log]);
    } else if (Platform.isWindows) {
      // Explorer wants its own quoting of this one argument, and ends with 1 when all went well.
      await Process.start('explorer.exe', ['/select,', log.replaceAll('/', r'\')], mode: ProcessStartMode.detached);
    }
  }
}
