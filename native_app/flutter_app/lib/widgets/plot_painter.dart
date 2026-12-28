import 'dart:math' as math;
import 'package:flutter/material.dart';
import '../ffi/native_bridge.dart';
import '../models/notebook_models.dart';

class PlotCardWidget extends StatelessWidget {
  final PlotCanvasObject plot;
  final bool selected;
  final VoidCallback? onTap;
  final VoidCallback? onEdit;

  const PlotCardWidget({
    super.key,
    required this.plot,
    this.selected = false,
    this.onTap,
    this.onEdit,
  });

  @override
  Widget build(BuildContext context) {
    final samples = NativeBridge.instance.samplePlot(
      plot.expression,
      mode: plot.plotMode,
      min: plot.plotMode == 'polar' ? 0.0 : plot.xMin,
      max: plot.plotMode == 'polar' ? math.pi * 2 : plot.xMax,
      samples: 240,
    );
    final lineColor = hexToColor(plot.color, fallback: const Color(0xFF4338CA));

    return GestureDetector(
      onTap: onTap,
      onDoubleTap: onEdit,
      child: Container(
        width: plot.width,
        height: plot.height,
        decoration: BoxDecoration(
          color: Colors.white.withValues(alpha: 0.96),
          borderRadius: BorderRadius.circular(10),
          border: Border.all(
            color: selected ? const Color(0xFF4338CA) : const Color(0xFFCBD5E1),
            width: selected ? 2.0 : 1.0,
          ),
          boxShadow: [
            BoxShadow(
              color: Colors.black.withValues(alpha: 0.06),
              blurRadius: 8,
              offset: const Offset(0, 2),
            ),
          ],
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
              decoration: const BoxDecoration(
                color: Color(0xFFF8FAFC),
                borderRadius: BorderRadius.vertical(top: Radius.circular(9)),
                border: Border(bottom: BorderSide(color: Color(0xFFE2E8F0))),
              ),
              child: Row(
                children: [
                  Expanded(
                    child: Text(
                      '${plot.title}  •  ${plot.expression}',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                        color: Color(0xFF1E293B),
                      ),
                    ),
                  ),
                  Text(
                    plot.plotMode.toUpperCase(),
                    style: const TextStyle(
                      fontSize: 10,
                      fontWeight: FontWeight.w700,
                      color: Color(0xFF64748B),
                    ),
                  ),
                ],
              ),
            ),
            Expanded(
              child: Padding(
                padding: const EdgeInsets.all(8),
                child: CustomPaint(
                  painter: _MathPlotPainter(
                    plot: plot,
                    samples: samples,
                    lineColor: lineColor,
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _MathPlotPainter extends CustomPainter {
  final PlotCanvasObject plot;
  final List<(double, double)> samples;
  final Color lineColor;

  _MathPlotPainter({
    required this.plot,
    required this.samples,
    required this.lineColor,
  });

  @override
  void paint(Canvas canvas, Size size) {
    final gridPaint = Paint()
      ..color = const Color(0xFFE2E8F0)
      ..strokeWidth = 0.8;
    final axisPaint = Paint()
      ..color = const Color(0xFF64748B)
      ..strokeWidth = 1.3;

    const divisions = 6;
    for (var i = 0; i <= divisions; i++) {
      final gx = size.width * (i / divisions);
      final gy = size.height * (i / divisions);
      canvas.drawLine(Offset(gx, 0), Offset(gx, size.height), gridPaint);
      canvas.drawLine(Offset(0, gy), Offset(size.width, gy), gridPaint);
    }

    double mapX(double wx) {
      return ((wx - plot.xMin) / (plot.xMax - plot.xMin)) * size.width;
    }

    double mapY(double wy) {
      return size.height - ((wy - plot.yMin) / (plot.yMax - plot.yMin)) * size.height;
    }

    if (plot.xMin <= 0 && plot.xMax >= 0) {
      final ax = mapX(0);
      canvas.drawLine(Offset(ax, 0), Offset(ax, size.height), axisPaint);
    }
    if (plot.yMin <= 0 && plot.yMax >= 0) {
      final ay = mapY(0);
      canvas.drawLine(Offset(0, ay), Offset(size.width, ay), axisPaint);
    }

    final path = Path();
    var penDown = false;
    for (final (wx, wy) in samples) {
      if (!wx.isFinite || !wy.isFinite) {
        penDown = false;
        continue;
      }
      final sx = mapX(wx);
      final sy = mapY(wy);
      if (sy < -size.height * 2 || sy > size.height * 3) {
        penDown = false;
        continue;
      }
      if (!penDown) {
        path.moveTo(sx, sy);
        penDown = true;
      } else {
        path.lineTo(sx, sy);
      }
    }

    canvas.clipRect(Offset.zero & size);
    canvas.drawPath(
      path,
      Paint()
        ..color = lineColor
        ..strokeWidth = 2.2
        ..style = PaintingStyle.stroke
        ..strokeCap = StrokeCap.round
        ..strokeJoin = StrokeJoin.round,
    );
  }

  @override
  bool shouldRepaint(covariant _MathPlotPainter oldDelegate) {
    return oldDelegate.plot != plot || oldDelegate.lineColor != lineColor;
  }
}
