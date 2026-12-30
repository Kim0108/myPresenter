import 'package:web_socket/web_socket.dart';

/// A window on the booth's own computer or network has no relay to shorten.
Future<WebSocket> connectCore(Uri uri, {required Duration? Function() fastest}) => WebSocket.connect(uri);

/// The booth's own app talks to its own computer.
void watchNetwork(void Function({required bool online}) change) {}
