import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter_math_fork_fork/flutter_math.dart';

import '../models/notebook_models.dart';
import 'plot_painter.dart';

class InkCanvasViewport extends StatefulWidget {
  final NotebookPage page;
  final ActiveTool activeTool;
  final PenToolType penTool;
  final Color penColor;
  final double penWidth;
  final LineStyle lineStyle;
  final ShapeKind activeShape;
  final StylusSettings stylus;
  final double zoom;
  final String? selectedObjectId;
  final Set<String> selectedStrokeIds;
  final VoidCallback? onClearSelection;
  final ValueChanged<InkStroke> onCommitStroke;
  final ValueChanged<List<String>> onEraseStrokes;
  final ValueChanged<Set<String>> onSelectStrokes;
  final ValueChanged<CanvasObject> onAddObject;
  final ValueChanged<CanvasObject> onUpdateObject;
  final ValueChanged<String?> onSelectObject;
  final void Function(double dx, double dy)? onMoveSelection;
  final ValueChanged<Offset>? onTapPlaceTool;

  const InkCanvasViewport({
    super.key,
    required this.page,
    required this.activeTool,
    required this.penTool,
    required this.penColor,
    required this.penWidth,
    required this.lineStyle,
    required this.activeShape,
    required this.stylus,
    required this.zoom,
    required this.selectedObjectId,
    required this.selectedStrokeIds,
    this.onClearSelection,
    required this.onCommitStroke,
    required this.onEraseStrokes,
    required this.onSelectStrokes,
    required this.onAddObject,
    required this.onUpdateObject,
    required this.onSelectObject,
    this.onMoveSelection,
    this.onTapPlaceTool,
  });

  @override
  State<InkCanvasViewport> createState() => _InkCanvasViewportState();
}

class _InkCanvasViewportState extends State<InkCanvasViewport> {
  final TransformationController _transformCtrl = TransformationController();
  List<InkPoint> _activePoints = [];
  List<Offset> _lassoPoints = [];
  Offset? _shapeStart;
  Offset? _shapeEnd;
  Offset _rulerOrigin = const Offset(110, 240);
  double _rulerAngle = 0.0;
  int? _activePointerId;

  @override
  void didUpdateWidget(covariant InkCanvasViewport oldWidget) {
    super.didUpdateWidget(oldWidget);
    if ((oldWidget.zoom - widget.zoom).abs() > 0.001) {
      final current = _transformCtrl.value.clone();
      final tx = current.storage[12];
      final ty = current.storage[13];
      _transformCtrl.value = Matrix4.identity()
        ..setEntry(0, 0, widget.zoom)
        ..setEntry(1, 1, widget.zoom)
        ..setEntry(0, 3, tx)
        ..setEntry(1, 3, ty);
    }
  }

  @override
  void dispose() {
    _transformCtrl.dispose();
    super.dispose();
  }

  bool _shouldAcceptInkPointer(PointerEvent event) {
    if (widget.stylus.deviceMode == DeviceInputMode.tablet) {
      if (widget.stylus.penOnlyMode) {
        return event.kind == PointerDeviceKind.stylus ||
            event.kind == PointerDeviceKind.invertedStylus;
      }
      if (widget.stylus.palmRejection && event.kind == PointerDeviceKind.touch) {
        // Large touch contacts are palms; finger navigation goes to InteractiveViewer.
        return event.radiusMajor < 18.0 && !widget.stylus.touchNavigation;
      }
    }
    return event.kind == PointerDeviceKind.stylus ||
        event.kind == PointerDeviceKind.invertedStylus ||
        event.kind == PointerDeviceKind.mouse ||
        (!widget.stylus.touchNavigation && event.kind == PointerDeviceKind.touch);
  }

  InkPoint _toInkPoint(PointerEvent e) {
    final p = e.pressureMax > e.pressureMin
        ? ((e.pressure - e.pressureMin) / (e.pressureMax - e.pressureMin)).clamp(0.05, 1.0)
        : 0.55;
    final pos = _snapToRulerIfNeeded(e.localPosition);
    return InkPoint(
      x: pos.dx,
      y: pos.dy,
      pressure: p,
      tiltX: e.tilt * 45.0,
      tiltY: 0.0,
      twist: e.orientation,
      t: DateTime.now().millisecondsSinceEpoch,
    );
  }

  Offset _snapToRulerIfNeeded(Offset pt) {
    if (widget.activeTool != ActiveTool.ruler) return pt;
    final dir = Offset(math.cos(_rulerAngle), math.sin(_rulerAngle));
    final rel = pt - _rulerOrigin;
    final proj = rel.dx * dir.dx + rel.dy * dir.dy;
    final snapped = _rulerOrigin + dir * proj;
    if ((pt - snapped).distance < 24.0) {
      return snapped;
    }
    return pt;
  }

  void _onPointerDown(PointerDownEvent e) {
    if (!_shouldAcceptInkPointer(e)) return;

    // Inverted stylus or barrel secondary button switches momentarily to eraser.
    final isBarrelErase = e.kind == PointerDeviceKind.invertedStylus ||
        (e.buttons & kSecondaryStylusButton) != 0;

    if (widget.activeTool == ActiveTool.text ||
        widget.activeTool == ActiveTool.latex ||
        widget.activeTool == ActiveTool.plot) {
      widget.onTapPlaceTool?.call(e.localPosition);
      return;
    }

    _activePointerId = e.pointer;
    if (isBarrelErase || widget.activeTool == ActiveTool.eraser) {
      _eraseAt(e.localPosition);
      return;
    }

    if (widget.activeTool == ActiveTool.lasso) {
      setState(() {
        _lassoPoints = [e.localPosition];
      });
      return;
    }

    if (widget.activeTool == ActiveTool.shape) {
      setState(() {
        _shapeStart = e.localPosition;
        _shapeEnd = e.localPosition;
      });
      return;
    }

    if (widget.activeTool == ActiveTool.pen || widget.activeTool == ActiveTool.ruler) {
      setState(() {
        _activePoints = [_toInkPoint(e)];
      });
    }
  }

  void _onPointerMove(PointerMoveEvent e) {
    if (_activePointerId != e.pointer) return;
    final isBarrelErase = e.kind == PointerDeviceKind.invertedStylus ||
        (e.buttons & kSecondaryStylusButton) != 0;

    if (isBarrelErase || widget.activeTool == ActiveTool.eraser) {
      _eraseAt(e.localPosition);
      return;
    }

    if (widget.activeTool == ActiveTool.lasso) {
      setState(() {
        _lassoPoints = [..._lassoPoints, e.localPosition];
      });
      return;
    }

    if (widget.activeTool == ActiveTool.shape && _shapeStart != null) {
      setState(() {
        _shapeEnd = e.localPosition;
      });
      return;
    }

    if (widget.activeTool == ActiveTool.pen || widget.activeTool == ActiveTool.ruler) {
      final raw = _toInkPoint(e);
      if (_activePoints.isNotEmpty) {
        final prev = _activePoints.last;
        final alpha = 1.0 - widget.stylus.stabilization.clamp(0.0, 0.85);
        final smoothed = InkPoint(
          x: prev.x + alpha * (raw.x - prev.x),
          y: prev.y + alpha * (raw.y - prev.y),
          pressure: prev.pressure + alpha * (raw.pressure - prev.pressure),
          tiltX: raw.tiltX,
          tiltY: raw.tiltY,
          twist: raw.twist,
          t: raw.t,
        );
        setState(() {
          _activePoints = [..._activePoints, smoothed];
        });
      }
    }
  }

  void _onPointerUp(PointerUpEvent e) {
    if (_activePointerId != e.pointer) return;
    _activePointerId = null;

    if (widget.activeTool == ActiveTool.lasso) {
      _commitLasso();
      return;
    }

    if (widget.activeTool == ActiveTool.shape && _shapeStart != null && _shapeEnd != null) {
      final left = math.min(_shapeStart!.dx, _shapeEnd!.dx);
      final top = math.min(_shapeStart!.dy, _shapeEnd!.dy);
      final w = (_shapeStart!.dx - _shapeEnd!.dx).abs();
      final h = (_shapeStart!.dy - _shapeEnd!.dy).abs();
      setState(() {
        _shapeStart = null;
        _shapeEnd = null;
      });
      if (w > 10 || h > 10) {
        widget.onAddObject(
          ShapeCanvasObject(
            id: 'shape_${DateTime.now().microsecondsSinceEpoch}',
            x: left,
            y: top,
            width: math.max(24, w),
            height: math.max(24, h),
            shapeKind: widget.activeShape,
            strokeColor: colorToHex(widget.penColor),
            strokeWidth: widget.penWidth,
          ),
        );
      }
      return;
    }

    if ((widget.activeTool == ActiveTool.pen || widget.activeTool == ActiveTool.ruler) &&
        _activePoints.isNotEmpty) {
      final pts = List<InkPoint>.of(_activePoints);
      setState(() {
        _activePoints = [];
      });
      final stroke = InkStroke(
        id: 'st_${DateTime.now().microsecondsSinceEpoch}',
        tool: widget.penTool,
        color: colorToHex(widget.penColor),
        baseWidth: widget.penWidth,
        opacity: widget.penTool == PenToolType.highlighter ? 0.35 : 1.0,
        lineStyle: widget.lineStyle,
        points: pts,
        bbox: BoundingBox.fromPoints(pts, padding: widget.penWidth + 2),
        createdAt: DateTime.now().millisecondsSinceEpoch,
      );
      widget.onCommitStroke(stroke);
    }
  }

  void _eraseAt(Offset pos) {
    final ids = <String>[];
    for (final s in widget.page.strokes) {
      final b = s.bbox;
      if (pos.dx < b.x - 16 ||
          pos.dx > b.x + b.width + 16 ||
          pos.dy < b.y - 16 ||
          pos.dy > b.y + b.height + 16) {
        continue;
      }
      for (final p in s.points) {
        if ((Offset(p.x, p.y) - pos).distance <= 14.0 + s.baseWidth) {
          ids.add(s.id);
          break;
        }
      }
    }
    if (ids.isNotEmpty) {
      widget.onEraseStrokes(ids);
    }
  }

  void _commitLasso() {
    final poly = List<Offset>.of(_lassoPoints);
    setState(() {
      _lassoPoints = [];
    });
    if (poly.length < 3) {
      widget.onSelectStrokes({});
      return;
    }
    final selected = <String>{};
    for (final s in widget.page.strokes) {
      final cx = s.bbox.x + s.bbox.width * 0.5;
      final cy = s.bbox.y + s.bbox.height * 0.5;
      if (_pointInPolygon(Offset(cx, cy), poly)) {
        selected.add(s.id);
      }
    }
    widget.onSelectStrokes(selected);
  }

  bool _pointInPolygon(Offset pt, List<Offset> poly) {
    var inside = false;
    var j = poly.length - 1;
    for (var i = 0; i < poly.length; i++) {
      final xi = poly[i].dx;
      final yi = poly[i].dy;
      final xj = poly[j].dx;
      final yj = poly[j].dy;
      final intersect = ((yi > pt.dy) != (yj > pt.dy)) &&
          (pt.dx < (xj - xi) * (pt.dy - yi) / ((yj - yi) + 1e-9) + xi);
      if (intersect) inside = !inside;
      j = i;
    }
    return inside;
  }

  @override
  Widget build(BuildContext context) {
    final paper = widget.page.paperConfig;
    final panEnabled = widget.activeTool == ActiveTool.pan ||
        (widget.stylus.deviceMode == DeviceInputMode.tablet && widget.stylus.touchNavigation);

    return InteractiveViewer(
      transformationController: _transformCtrl,
      minScale: 0.35,
      maxScale: 4.5,
      panEnabled: panEnabled,
      scaleEnabled: true,
      boundaryMargin: const EdgeInsets.all(240),
      child: Center(
        child: Padding(
          padding: const EdgeInsets.all(32),
          child: Listener(
            behavior: HitTestBehavior.opaque,
            onPointerDown: _onPointerDown,
            onPointerMove: _onPointerMove,
            onPointerUp: _onPointerUp,
            child: Container(
              width: paper.width,
              height: paper.height,
              decoration: BoxDecoration(
                color: hexToColor(paper.backgroundColor, fallback: Colors.white),
                borderRadius: BorderRadius.circular(4),
                boxShadow: [
                  BoxShadow(
                    color: Colors.black.withValues(alpha: 0.14),
                    blurRadius: 22,
                    offset: const Offset(0, 8),
                  ),
                ],
              ),
              child: ClipRRect(
                borderRadius: BorderRadius.circular(4),
                child: Stack(
                  clipBehavior: Clip.none,
                  children: [
                    // 1. Paper template background (crisp vector lines at any zoom)
                    Positioned.fill(
                      child: CustomPaint(
                        painter: _PaperBackgroundPainter(paper: paper),
                      ),
                    ),

                    // 2. Vector Ink Strokes + Active Stroke + Lasso + Shape preview
                    Positioned.fill(
                      child: CustomPaint(
                        painter: _VectorInkPainter(
                          strokes: widget.page.strokes,
                          activePoints: _activePoints,
                          activePenTool: widget.penTool,
                          activeColor: widget.penColor,
                          activeWidth: widget.penWidth,
                          activeLineStyle: widget.lineStyle,
                          pressureCurve: widget.stylus.pressureCurve,
                          selectedStrokeIds: widget.selectedStrokeIds,
                          lassoPoints: _lassoPoints,
                          shapeStart: _shapeStart,
                          shapeEnd: _shapeEnd,
                          activeShape: widget.activeShape,
                        ),
                      ),
                    ),

                    // 3. Vector Canvas Objects (Text, LaTeX, Function Plots, Geometric Shapes)
                    ...widget.page.objects.map((obj) {
                      final isSelected = obj.id == widget.selectedObjectId;
                      return Positioned(
                        left: obj.x,
                        top: obj.y,
                        child: GestureDetector(
                          onTap: () => widget.onSelectObject(obj.id),
                          onPanUpdate: (d) {
                            widget.onUpdateObject(_moveObject(obj, d.delta.dx, d.delta.dy));
                          },
                          child: _buildCanvasObjectWidget(obj, isSelected),
                        ),
                      );
                    }),

                    // 4. Calibrated Engineering Ruler Overlay
                    if (widget.activeTool == ActiveTool.ruler)
                      Positioned(
                        left: _rulerOrigin.dx,
                        top: _rulerOrigin.dy,
                        child: GestureDetector(
                          onPanUpdate: (d) {
                            setState(() {
                              _rulerOrigin += d.delta;
                            });
                          },
                          child: Transform.rotate(
                            angle: _rulerAngle,
                            alignment: Alignment.topLeft,
                            child: Container(
                              width: 420,
                              height: 46,
                              decoration: BoxDecoration(
                                color: const Color(0xFFF8FAFC).withValues(alpha: 0.9),
                                border: Border.all(color: const Color(0xFF475569)),
                                borderRadius: BorderRadius.circular(4),
                              ),
                              child: Row(
                                children: [
                                  Expanded(
                                    child: CustomPaint(
                                      painter: _RulerTicksPainter(unit: widget.stylus.unit),
                                    ),
                                  ),
                                  IconButton(
                                    tooltip: 'Rotate ruler 15°',
                                    icon: const Icon(Icons.rotate_right, size: 16),
                                    onPressed: () {
                                      setState(() {
                                        _rulerAngle += math.pi / 12;
                                      });
                                    },
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ),
                      ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }

  CanvasObject _moveObject(CanvasObject obj, double dx, double dy) {
    return switch (obj) {
      TextCanvasObject t => TextCanvasObject(
          id: t.id,
          x: t.x + dx,
          y: t.y + dy,
          width: t.width,
          height: t.height,
          text: t.text,
          fontSize: t.fontSize,
          color: t.color,
        ),
      LatexCanvasObject l => LatexCanvasObject(
          id: l.id,
          x: l.x + dx,
          y: l.y + dy,
          width: l.width,
          height: l.height,
          latex: l.latex,
          fontSize: l.fontSize,
          color: l.color,
        ),
      PlotCanvasObject p => PlotCanvasObject(
          id: p.id,
          x: p.x + dx,
          y: p.y + dy,
          width: p.width,
          height: p.height,
          title: p.title,
          expression: p.expression,
          plotMode: p.plotMode,
          xMin: p.xMin,
          xMax: p.xMax,
          yMin: p.yMin,
          yMax: p.yMax,
          color: p.color,
        ),
      ShapeCanvasObject s => ShapeCanvasObject(
          id: s.id,
          x: s.x + dx,
          y: s.y + dy,
          width: s.width,
          height: s.height,
          shapeKind: s.shapeKind,
          strokeColor: s.strokeColor,
          strokeWidth: s.strokeWidth,
        ),
    };
  }

  Widget _buildCanvasObjectWidget(CanvasObject obj, bool selected) {
    switch (obj) {
      case TextCanvasObject t:
        return Container(
          width: math.max(120, t.width),
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
          decoration: BoxDecoration(
            border: Border.all(
              color: selected ? const Color(0xFF4338CA) : Colors.transparent,
              width: 1.5,
            ),
            borderRadius: BorderRadius.circular(6),
          ),
          child: Text(
            t.text,
            style: TextStyle(
              fontSize: t.fontSize,
              color: hexToColor(t.color),
              height: 1.35,
            ),
          ),
        );
      case LatexCanvasObject l:
        return Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
          decoration: BoxDecoration(
            color: selected ? const Color(0xFFEEF2FF).withValues(alpha: 0.7) : Colors.transparent,
            border: Border.all(
              color: selected ? const Color(0xFF4338CA) : Colors.transparent,
              width: 1.5,
            ),
            borderRadius: BorderRadius.circular(8),
          ),
          child: Math.tex(
            l.latex,
            textStyle: TextStyle(
              fontSize: l.fontSize,
              color: hexToColor(l.color),
            ),
          ),
        );
      case PlotCanvasObject p:
        return PlotCardWidget(plot: p, selected: selected);
      case ShapeCanvasObject s:
        return CustomPaint(
          size: Size(s.width, s.height),
          painter: _ShapeObjectPainter(shape: s, selected: selected),
        );
    }
  }
}

class _PaperBackgroundPainter extends CustomPainter {
  final PaperConfig paper;
  _PaperBackgroundPainter({required this.paper});

  @override
  void paint(Canvas canvas, Size size) {
    final linePaint = Paint()
      ..color = hexToColor(paper.gridColor).withValues(alpha: paper.gridOpacity.clamp(0.1, 1.0))
      ..strokeWidth = 0.8;

    final step = paper.gridSpacing.clamp(12.0, 96.0);
    if (paper.templateId == 'ruled' || paper.templateId == 'grid' || paper.templateId == 'cornell') {
      for (var y = step; y < size.height; y += step) {
        canvas.drawLine(Offset(0, y), Offset(size.width, y), linePaint);
      }
    }
    if (paper.templateId == 'grid') {
      for (var x = step; x < size.width; x += step) {
        canvas.drawLine(Offset(x, 0), Offset(x, size.height), linePaint);
      }
    }
    if (paper.templateId == 'dotted') {
      final dotPaint = Paint()
        ..color = hexToColor(paper.gridColor).withValues(alpha: paper.gridOpacity.clamp(0.15, 1.0));
      for (var y = step; y < size.height; y += step) {
        for (var x = step; x < size.width; x += step) {
          canvas.drawCircle(Offset(x, y), 1.1, dotPaint);
        }
      }
    }
    if (paper.showMargins || paper.templateId == 'cornell') {
      final marginX = paper.templateId == 'cornell' ? 140.0 : 68.0;
      canvas.drawLine(
        Offset(marginX, 0),
        Offset(marginX, size.height),
        Paint()
          ..color = const Color(0xFFF43F5E).withValues(alpha: 0.42)
          ..strokeWidth = 1.2,
      );
    }
  }

  @override
  bool shouldRepaint(covariant _PaperBackgroundPainter oldDelegate) =>
      oldDelegate.paper != paper;
}

class _VectorInkPainter extends CustomPainter {
  final List<InkStroke> strokes;
  final List<InkPoint> activePoints;
  final PenToolType activePenTool;
  final Color activeColor;
  final double activeWidth;
  final LineStyle activeLineStyle;
  final PressureCurvePreset pressureCurve;
  final Set<String> selectedStrokeIds;
  final List<Offset> lassoPoints;
  final Offset? shapeStart;
  final Offset? shapeEnd;
  final ShapeKind activeShape;

  _VectorInkPainter({
    required this.strokes,
    required this.activePoints,
    required this.activePenTool,
    required this.activeColor,
    required this.activeWidth,
    required this.activeLineStyle,
    required this.pressureCurve,
    required this.selectedStrokeIds,
    required this.lassoPoints,
    required this.shapeStart,
    required this.shapeEnd,
    required this.activeShape,
  });

  double _mapPressure(double p) {
    final c = p.clamp(0.05, 1.0);
    return switch (pressureCurve) {
      PressureCurvePreset.linear => c,
      PressureCurvePreset.soft => math.pow(c, 0.65).toDouble(),
      PressureCurvePreset.firm => math.pow(c, 1.55).toDouble(),
      PressureCurvePreset.sCurve => c * c * (3.0 - 2.0 * c),
    };
  }

  void _paintStroke(
    Canvas canvas,
    List<InkPoint> points,
    PenToolType tool,
    Color color,
    double baseW,
    double opacity,
    LineStyle style,
    bool isSelected,
  ) {
    if (points.isEmpty) return;
    final paint = Paint()
      ..color = color.withValues(alpha: opacity)
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round
      ..style = PaintingStyle.stroke;

    if (style != LineStyle.solid) {
      final path = Path()..moveTo(points.first.x, points.first.y);
      for (var i = 1; i < points.length; i++) {
        path.lineTo(points[i].x, points[i].y);
      }
      paint.strokeWidth = baseW;
      _drawDashedPath(canvas, path, paint, style == LineStyle.dotted ? 2.0 : 8.0, 6.0);
    } else if (points.length == 1) {
      canvas.drawCircle(
        Offset(points.first.x, points.first.y),
        baseW * 0.5,
        paint..style = PaintingStyle.fill,
      );
    } else {
      for (var i = 0; i < points.length - 1; i++) {
        final a = points[i];
        final b = points[i + 1];
        final mp = _mapPressure((a.pressure + b.pressure) * 0.5);
        final mult = switch (tool) {
          PenToolType.ballpoint => 0.78 + 0.35 * mp,
          PenToolType.fountain => 0.35 + 1.15 * mp,
          PenToolType.pencil => 0.55 + 0.75 * mp,
          PenToolType.marker => 0.90 + 0.35 * mp,
          PenToolType.highlighter => 2.8,
        };
        paint.strokeWidth = math.max(0.6, baseW * mult);
        canvas.drawLine(Offset(a.x, a.y), Offset(b.x, b.y), paint);
      }
    }

    if (isSelected) {
      final bbox = BoundingBox.fromPoints(points, padding: 6);
      canvas.drawRect(
        Rect.fromLTWH(bbox.x, bbox.y, bbox.width, bbox.height),
        Paint()
          ..color = const Color(0xFF4338CA)
          ..style = PaintingStyle.stroke
          ..strokeWidth = 1.2,
      );
    }
  }

  void _drawDashedPath(
    Canvas canvas,
    Path path,
    Paint paint,
    double dashLen,
    double gapLen,
  ) {
    for (final ui.PathMetric metric in path.computeMetrics()) {
      var dist = 0.0;
      while (dist < metric.length) {
        final next = math.min(dist + dashLen, metric.length);
        canvas.drawPath(metric.extractPath(dist, next), paint);
        dist += dashLen + gapLen;
      }
    }
  }

  @override
  void paint(Canvas canvas, Size size) {
    for (final s in strokes) {
      _paintStroke(
        canvas,
        s.points,
        s.tool,
        hexToColor(s.color),
        s.baseWidth,
        s.opacity,
        s.lineStyle,
        selectedStrokeIds.contains(s.id),
      );
    }

    if (activePoints.isNotEmpty) {
      _paintStroke(
        canvas,
        activePoints,
        activePenTool,
        activeColor,
        activeWidth,
        activePenTool == PenToolType.highlighter ? 0.35 : 1.0,
        activeLineStyle,
        false,
      );
    }

    if (lassoPoints.length > 1) {
      final path = Path()..moveTo(lassoPoints.first.dx, lassoPoints.first.dy);
      for (var i = 1; i < lassoPoints.length; i++) {
        path.lineTo(lassoPoints[i].dx, lassoPoints[i].dy);
      }
      canvas.drawPath(
        path,
        Paint()
          ..color = const Color(0xFF4338CA)
          ..style = PaintingStyle.stroke
          ..strokeWidth = 1.5,
      );
    }

    if (shapeStart != null && shapeEnd != null) {
      final rect = Rect.fromPoints(shapeStart!, shapeEnd!);
      canvas.drawRect(
        rect,
        Paint()
          ..color = activeColor.withValues(alpha: 0.7)
          ..style = PaintingStyle.stroke
          ..strokeWidth = activeWidth,
      );
    }
  }

  @override
  bool shouldRepaint(covariant _VectorInkPainter oldDelegate) => true;
}

class _ShapeObjectPainter extends CustomPainter {
  final ShapeCanvasObject shape;
  final bool selected;

  _ShapeObjectPainter({required this.shape, required this.selected});

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = hexToColor(shape.strokeColor)
      ..strokeWidth = shape.strokeWidth
      ..style = PaintingStyle.stroke
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;

    switch (shape.shapeKind) {
      case ShapeKind.rectangle:
        canvas.drawRect(Offset.zero & size, paint);
      case ShapeKind.circle:
        final d = math.min(size.width, size.height);
        canvas.drawOval(Rect.fromLTWH(0, 0, d, d), paint);
      case ShapeKind.ellipse:
        canvas.drawOval(Offset.zero & size, paint);
      case ShapeKind.triangle:
        final p = Path()
          ..moveTo(size.width * 0.5, 0)
          ..lineTo(size.width, size.height)
          ..lineTo(0, size.height)
          ..close();
        canvas.drawPath(p, paint);
      case ShapeKind.line:
        canvas.drawLine(Offset(0, size.height), Offset(size.width, 0), paint);
      case ShapeKind.arrow:
        final end = Offset(size.width, size.height * 0.5);
        canvas.drawLine(Offset(0, size.height * 0.5), end, paint);
        canvas.drawLine(end, Offset(end.dx - 10, end.dy - 7), paint);
        canvas.drawLine(end, Offset(end.dx - 10, end.dy + 7), paint);
      case ShapeKind.axes:
        final cx = size.width * 0.5;
        final cy = size.height * 0.5;
        canvas.drawLine(Offset(0, cy), Offset(size.width, cy), paint);
        canvas.drawLine(Offset(cx, 0), Offset(cx, size.height), paint);
    }

    if (selected) {
      canvas.drawRect(
        Offset.zero & size,
        Paint()
          ..color = const Color(0xFF4338CA)
          ..strokeWidth = 1.2
          ..style = PaintingStyle.stroke,
      );
    }
  }

  @override
  bool shouldRepaint(covariant _ShapeObjectPainter oldDelegate) =>
      oldDelegate.shape != shape || oldDelegate.selected != selected;
}

class _RulerTicksPainter extends CustomPainter {
  final MeasurementUnit unit;
  _RulerTicksPainter({required this.unit});

  @override
  void paint(Canvas canvas, Size size) {
    final p = Paint()
      ..color = const Color(0xFF334155)
      ..strokeWidth = 1.0;
    final stepPx = switch (unit) {
      MeasurementUnit.px => 20.0,
      MeasurementUnit.mm => 96.0 / 25.4 * 5.0, // every 5mm
      MeasurementUnit.cm => 96.0 / 2.54 * 0.5,
      MeasurementUnit.pt => 96.0 / 72.0 * 18.0,
    };
    var x = 8.0;
    var idx = 0;
    while (x < size.width - 8) {
      final tall = idx % 2 == 0;
      canvas.drawLine(Offset(x, 0), Offset(x, tall ? 16 : 9), p);
      x += stepPx;
      idx++;
    }
  }

  @override
  bool shouldRepaint(covariant _RulerTicksPainter oldDelegate) => oldDelegate.unit != unit;
}
