import 'package:flutter/widgets.dart';
import 'package:qr/qr.dart';

import 'theme.dart';

/// A link as a QR code: black on white in both themes, because phone cameras read that best.
class MpQr extends StatefulWidget {
  const MpQr({super.key, required this.link, required this.label, this.size = 185});
  final String link, label;
  final double size;

  @override
  State<MpQr> createState() => _MpQrState();
}

class _MpQrState extends State<MpQr> {
  late QrImage _image = _encode();

  QrImage _encode() => QrImage(QrCode(payload: QrPayload.fromString(widget.link), errorCorrectLevel: QrErrorCorrectLevel.medium));

  @override
  void didUpdateWidget(MpQr oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.link != oldWidget.link) _image = _encode();
  }

  @override
  Widget build(BuildContext context) => Semantics(image: true, label: widget.label, child: ClipRRect(
    borderRadius: BorderRadius.circular(MpRadius.card),
    child: CustomPaint(size: Size.square(widget.size), painter: _CodePainter(_image))));
}

class _CodePainter extends CustomPainter {
  const _CodePainter(this.image);
  final QrImage image;

  @override
  void paint(Canvas canvas, Size size) {
    final n = image.moduleCount;
    final unit = size.shortestSide / (n + 8);
    final paint = Paint()..isAntiAlias = false..color = const Color(0xffffffff);
    canvas.drawRect(Offset.zero & size, paint);
    paint.color = const Color(0xff000000);
    for (var y = 0; y < n; y++) {
      for (var x = 0; x < n; x++) {
        if (image.isDark(y, x)) {
          canvas.drawRect(Rect.fromLTWH((x + 4) * unit, (y + 4) * unit, unit, unit), paint);
        }
      }
    }
  }

  @override
  bool shouldRepaint(_CodePainter oldDelegate) => oldDelegate.image != image;
}
