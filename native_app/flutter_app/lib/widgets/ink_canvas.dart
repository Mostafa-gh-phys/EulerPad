import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter_math_fork_fork/flutter_math.dart';

import '../models/notebook_models.dart';
import '../theme/app_themes.dart';
import 'plot_painter.dart';

enum CanvasFitRequest { none, centerPage, fitWidth, fitPage, actual100 }

/// Evaluates an Inkscape-style uniform cubic B-spline through [nodes].
/// Open splines clamp at endpoints so the curve meets the start and end nodes;
/// closed splines wrap periodically for C2 smoothness around the loop.
Path buildUniformCubicBSplinePath(List<Offset> nodes, {bool closed = false}) {
  final path = Path();
  if (nodes.isEmpty) return path;
  if (nodes.length == 1) {
    path.moveTo(nodes.first.dx, nodes.first.dy);
    return path;
  }
  if (nodes.length == 2) {
    path.moveTo(nodes.first.dx, nodes.first.dy);
    path.lineTo(nodes.last.dx, nodes.last.dy);
    if (closed) path.close();
    return path;
  }

  final ctrl = <Offset>[];
  if (closed) {
    ctrl.add(nodes.last);
    ctrl.addAll(nodes);
    ctrl.add(nodes[0]);
    ctrl.add(nodes[1]);
  } else {
    ctrl.add(nodes.first);
    ctrl.add(nodes.first);
    ctrl.addAll(nodes);
    ctrl.add(nodes.last);
    ctrl.add(nodes.last);
  }

  const subSteps = 18;
  var moved = false;
  for (var i = 0; i <= ctrl.length - 4; i++) {
    final p0 = ctrl[i];
    final p1 = ctrl[i + 1];
    final p2 = ctrl[i + 2];
    final p3 = ctrl[i + 3];
    for (var s = 0; s <= subSteps; s++) {
      if (i > 0 && s == 0) continue;
      final t = s / subSteps;
      final t2 = t * t;
      final t3 = t2 * t;
      final omt = 1.0 - t;
      final b0 = (omt * omt * omt) / 6.0;
      final b1 = (3.0 * t3 - 6.0 * t2 + 4.0) / 6.0;
      final b2 = (-3.0 * t3 + 3.0 * t2 + 3.0 * t + 1.0) / 6.0;
      final b3 = t3 / 6.0;
      final x = b0 * p0.dx + b1 * p1.dx + b2 * p2.dx + b3 * p3.dx;
      final y = b0 * p0.dy + b1 * p1.dy + b2 * p2.dy + b3 * p3.dy;
      if (!moved) {
        path.moveTo(x, y);
        moved = true;
      } else {
        path.lineTo(x, y);
      }
    }
  }
  if (closed) {
    path.close();
  }
  return path;
}

/// Strokes [path] using [style] (`solid`, `dashed`, `dotted`, `dashDot`).
void drawStyledPath(Canvas canvas, Path path, Paint paint, LineStyle style) {
  if (style == LineStyle.solid) {
    canvas.drawPath(path, paint);
    return;
  }
  final w = paint.strokeWidth.clamp(1.0, 20.0);
  final pattern = switch (style) {
    LineStyle.dashed => <double>[math.max(9.0, w * 3.4), math.max(5.5, w * 2.2)],
    LineStyle.dotted => <double>[math.max(1.2, w * 0.35), math.max(4.5, w * 2.1)],
    LineStyle.dashDot => <double>[
        math.max(10.0, w * 3.6),
        math.max(4.5, w * 1.9),
        math.max(1.4, w * 0.4),
        math.max(4.5, w * 1.9),
      ],
    LineStyle.solid => <double>[],
  };
  for (final ui.PathMetric metric in path.computeMetrics()) {
    var dist = 0.0;
    var patIdx = 0;
    while (dist < metric.length) {
      final segLen = pattern[patIdx % pattern.length];
      final draw = patIdx.isEven;
      final next = math.min(dist + segLen, metric.length);
      if (draw && next > dist) {
        canvas.drawPath(metric.extractPath(dist, next), paint);
      }
      dist = next;
      patIdx++;
    }
  }
}

void drawArrowHead(
  Canvas canvas,
  Offset from,
  Offset to,
  Paint strokePaint,
) {
  final angle = math.atan2(to.dy - from.dy, to.dx - from.dx);
  final headLen = math.max(11.0, strokePaint.strokeWidth * 3.6);
  const spread = 0.46;
  final p1 = Offset(
    to.dx - headLen * math.cos(angle - spread),
    to.dy - headLen * math.sin(angle - spread),
  );
  final p2 = Offset(
    to.dx - headLen * math.cos(angle + spread),
    to.dy - headLen * math.sin(angle + spread),
  );
  final headPaint = Paint()
    ..color = strokePaint.color
    ..strokeWidth = strokePaint.strokeWidth
    ..strokeCap = StrokeCap.round
    ..strokeJoin = StrokeJoin.round
    ..style = PaintingStyle.stroke;
  final headPath = Path()
    ..moveTo(p1.dx, p1.dy)
    ..lineTo(to.dx, to.dy)
    ..lineTo(p2.dx, p2.dy);
  canvas.drawPath(headPath, headPaint);
}

void paintShapeGeometry({
  required Canvas canvas,
  required ShapeKind kind,
  required Size size,
  required Offset pStart,
  required Offset pEnd,
  required Paint strokePaint,
  required LineStyle lineStyle,
  Color? fillColor,
}) {
  Path? mainPath;
  switch (kind) {
    case ShapeKind.rectangle:
      mainPath = Path()..addRect(Offset.zero & size);
    case ShapeKind.circle:
      final d = math.min(size.width, size.height);
      final left = (size.width - d) * 0.5;
      final top = (size.height - d) * 0.5;
      mainPath = Path()..addOval(Rect.fromLTWH(left, top, d, d));
    case ShapeKind.ellipse:
      mainPath = Path()..addOval(Offset.zero & size);
    case ShapeKind.triangle:
      mainPath = Path()
        ..moveTo(size.width * 0.5, 2)
        ..lineTo(size.width - 2, size.height - 2)
        ..lineTo(2, size.height - 2)
        ..close();
    case ShapeKind.line:
      mainPath = Path()
        ..moveTo(pStart.dx, pStart.dy)
        ..lineTo(pEnd.dx, pEnd.dy);
    case ShapeKind.arrow:
      mainPath = Path()
        ..moveTo(pStart.dx, pStart.dy)
        ..lineTo(pEnd.dx, pEnd.dy);
    case ShapeKind.axes:
      final cx = size.width * 0.5;
      final cy = size.height * 0.5;
      final axesPath = Path()
        ..moveTo(4, cy)
        ..lineTo(size.width - 4, cy)
        ..moveTo(cx, size.height - 4)
        ..lineTo(cx, 4);
      drawStyledPath(canvas, axesPath, strokePaint, lineStyle);
      drawArrowHead(canvas, Offset(4, cy), Offset(size.width - 4, cy), strokePaint);
      drawArrowHead(canvas, Offset(cx, size.height - 4), Offset(cx, 4), strokePaint);
      return;
  }

  if (fillColor != null &&
      kind != ShapeKind.line &&
      kind != ShapeKind.arrow) {
    canvas.drawPath(
      mainPath,
      Paint()
        ..color = fillColor
        ..style = PaintingStyle.fill,
    );
  }
  drawStyledPath(canvas, mainPath, strokePaint, lineStyle);
  if (kind == ShapeKind.arrow) {
    drawArrowHead(canvas, pStart, pEnd, strokePaint);
  }
}

class InkCanvasViewport extends StatefulWidget {
  final NotebookPage page;
  final int pageIndex;
  final int totalPages;
  final bool readOnly;
  final ActiveTool activeTool;
  final PenToolType penTool;
  final Color penColor;
  final double penWidth;
  final LineStyle lineStyle;
  final ShapeKind activeShape;
  final StylusSettings stylus;
  final double zoom;
  final int fitTriggerId;
  final CanvasFitRequest fitRequest;
  final String? selectedObjectId;
  final Set<String> selectedStrokeIds;
  final List<Offset> activePathNodes;
  final VoidCallback? onClearSelection;
  final ValueChanged<double>? onZoomChanged;
  final ValueChanged<InkStroke> onCommitStroke;
  final ValueChanged<List<String>> onEraseStrokes;
  final ValueChanged<Set<String>> onSelectStrokes;
  final ValueChanged<CanvasObject> onAddObject;
  final ValueChanged<CanvasObject> onUpdateObject;
  final ValueChanged<String?> onSelectObject;
  final ValueChanged<CanvasObject>? onEditObject;
  final ValueChanged<Offset>? onTapPlaceTool;
  final ValueChanged<Offset>? onAddPathNode;
  final VoidCallback? onFinishPathOpen;
  final VoidCallback? onFinishPathClosed;
  final void Function(Offset canvasPos, Offset globalPos)? onContextMenuRequest;

  const InkCanvasViewport({
    super.key,
    required this.page,
    this.pageIndex = 0,
    this.totalPages = 1,
    this.readOnly = false,
    required this.activeTool,
    required this.penTool,
    required this.penColor,
    required this.penWidth,
    required this.lineStyle,
    required this.activeShape,
    required this.stylus,
    required this.zoom,
    this.fitTriggerId = 0,
    this.fitRequest = CanvasFitRequest.none,
    required this.selectedObjectId,
    required this.selectedStrokeIds,
    this.activePathNodes = const [],
    this.onClearSelection,
    this.onZoomChanged,
    required this.onCommitStroke,
    required this.onEraseStrokes,
    required this.onSelectStrokes,
    required this.onAddObject,
    required this.onUpdateObject,
    required this.onSelectObject,
    this.onEditObject,
    this.onTapPlaceTool,
    this.onAddPathNode,
    this.onFinishPathOpen,
    this.onFinishPathClosed,
    this.onContextMenuRequest,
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
  Offset? _pathHoverPos;
  DateTime? _lastPathTapTime;
  Offset? _lastPathTapPos;
  Offset _rulerOrigin = const Offset(110, 240);
  double _rulerAngle = 0.0;
  int? _activePointerId;
  bool _barrelLassoActive = false;
  bool _hasCenteredInitial = false;
  Size _lastViewportSize = Size.zero;
  String? _lastCenteredPageId;
  double _internalZoom = 1.0;

  static const double _outerPad = 32.0;

  @override
  void didUpdateWidget(covariant InkCanvasViewport oldWidget) {
    super.didUpdateWidget(oldWidget);

    if (oldWidget.page.id != widget.page.id ||
        oldWidget.page.paperConfig.width != widget.page.paperConfig.width ||
        oldWidget.page.paperConfig.height != widget.page.paperConfig.height) {
      _hasCenteredInitial = false;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted && _lastViewportSize != Size.zero) {
          _applyFit(
            widget.readOnly ? CanvasFitRequest.fitPage : CanvasFitRequest.centerPage,
            _lastViewportSize,
          );
        }
      });
    } else if (oldWidget.fitTriggerId != widget.fitTriggerId &&
        widget.fitRequest != CanvasFitRequest.none &&
        _lastViewportSize != Size.zero) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _applyFit(widget.fitRequest, _lastViewportSize);
      });
    } else if ((widget.zoom - _internalZoom).abs() > 0.005) {
      _zoomAroundViewportCenter(widget.zoom);
    }

    if (oldWidget.activeTool == ActiveTool.bspline &&
        widget.activeTool != ActiveTool.bspline &&
        _pathHoverPos != null) {
      setState(() => _pathHoverPos = null);
    }
  }

  @override
  void dispose() {
    _transformCtrl.dispose();
    super.dispose();
  }

  void _applyFit(CanvasFitRequest mode, Size viewport) {
    if (viewport.width <= 0 || viewport.height <= 0) return;
    final paper = widget.page.paperConfig;
    double targetScale;
    switch (mode) {
      case CanvasFitRequest.fitWidth:
        targetScale = ((viewport.width - 56) / paper.width).clamp(0.25, 4.0);
      case CanvasFitRequest.fitPage:
        targetScale = math
            .min((viewport.width - 56) / paper.width, (viewport.height - 56) / paper.height)
            .clamp(0.25, 4.0);
      case CanvasFitRequest.actual100:
        targetScale = 1.0;
      case CanvasFitRequest.centerPage:
      case CanvasFitRequest.none:
        if (paper.pageMode == 'beamer') {
          targetScale = math
              .min((viewport.width - 64) / paper.width, (viewport.height - 64) / paper.height)
              .clamp(0.30, 1.4);
        } else if (paper.pageMode == 'canvas') {
          targetScale = math.min(0.85, ((viewport.width - 64) / paper.width).clamp(0.30, 1.0));
        } else {
          targetScale = viewport.width < paper.width + 64
              ? ((viewport.width - 48) / paper.width).clamp(0.38, 1.0)
              : 1.0;
        }
    }

    final scaledPaperW = paper.width * targetScale;
    final scaledPaperH = paper.height * targetScale;
    final tx = (viewport.width - scaledPaperW) * 0.5 - _outerPad * targetScale;
    final ty = scaledPaperH < viewport.height - 32
        ? (viewport.height - scaledPaperH) * 0.5 - _outerPad * targetScale
        : 20.0 - _outerPad * targetScale;

    _internalZoom = targetScale;
    _transformCtrl.value = Matrix4.identity()
      ..setEntry(0, 0, targetScale)
      ..setEntry(1, 1, targetScale)
      ..setEntry(0, 3, tx)
      ..setEntry(1, 3, ty);
    _hasCenteredInitial = true;
    _lastCenteredPageId = widget.page.id;
    widget.onZoomChanged?.call(targetScale);
  }

  void _zoomAroundViewportCenter(double nextScale) {
    final clamped = nextScale.clamp(0.25, 5.0);
    final center = _lastViewportSize == Size.zero
        ? const Offset(400, 300)
        : Offset(_lastViewportSize.width * 0.5, _lastViewportSize.height * 0.5);
    _zoomAroundFocalPoint(clamped, center);
  }

  void _zoomAroundFocalPoint(double nextScale, Offset viewportFocal) {
    final clamped = nextScale.clamp(0.25, 5.0);
    final m = _transformCtrl.value;
    final curScale = m.getMaxScaleOnAxis();
    if (curScale <= 0) return;

    final curTx = m.storage[12];
    final curTy = m.storage[13];
    final sceneX = (viewportFocal.dx - curTx) / curScale;
    final sceneY = (viewportFocal.dy - curTy) / curScale;

    final nextTx = viewportFocal.dx - sceneX * clamped;
    final nextTy = viewportFocal.dy - sceneY * clamped;

    _internalZoom = clamped;
    _transformCtrl.value = Matrix4.identity()
      ..setEntry(0, 0, clamped)
      ..setEntry(1, 1, clamped)
      ..setEntry(0, 3, nextTx)
      ..setEntry(1, 3, nextTy);
    widget.onZoomChanged?.call(clamped);
  }

  void _handleViewportPointerSignal(PointerSignalEvent event) {
    if (event is PointerScrollEvent && !widget.readOnly) {
      final dy = event.scrollDelta.dy;
      if (dy.abs() < 0.01) return;
      final factor = math.exp(-dy * 0.0018);
      final curScale = _transformCtrl.value.getMaxScaleOnAxis();
      _zoomAroundFocalPoint(curScale * factor, event.localPosition);
    }
  }

  bool _shouldAcceptInkPointer(PointerEvent event) {
    if (widget.readOnly) return false;
    if (widget.stylus.deviceMode == DeviceInputMode.tablet) {
      if (widget.stylus.penOnlyMode) {
        return event.kind == PointerDeviceKind.stylus ||
            event.kind == PointerDeviceKind.invertedStylus;
      }
      if (widget.stylus.palmRejection && event.kind == PointerDeviceKind.touch) {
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
    if (widget.readOnly) return;

    final isMouseRightClick =
        e.kind == PointerDeviceKind.mouse && (e.buttons & kSecondaryMouseButton) != 0;
    final isStylusBarrel =
        e.kind == PointerDeviceKind.stylus && (e.buttons & kSecondaryStylusButton) != 0;
    final isInvertedEraser = e.kind == PointerDeviceKind.invertedStylus;

    if (isMouseRightClick) {
      if (widget.activeTool == ActiveTool.bspline && widget.activePathNodes.length >= 2) {
        widget.onFinishPathOpen?.call();
        return;
      }
      widget.onContextMenuRequest?.call(e.localPosition, e.position);
      return;
    }

    if (isStylusBarrel) {
      if (widget.stylus.barrelAction == 'menu') {
        widget.onContextMenuRequest?.call(e.localPosition, e.position);
        return;
      }
      if (widget.stylus.barrelAction == 'lasso') {
        _activePointerId = e.pointer;
        _barrelLassoActive = true;
        setState(() {
          _lassoPoints = [e.localPosition];
        });
        return;
      }
    }

    if (!_shouldAcceptInkPointer(e)) return;

    if (widget.activeTool == ActiveTool.text ||
        widget.activeTool == ActiveTool.latex ||
        widget.activeTool == ActiveTool.plot ||
        widget.activeTool == ActiveTool.beamerBlock) {
      widget.onTapPlaceTool?.call(e.localPosition);
      return;
    }

    if (widget.activeTool == ActiveTool.bspline) {
      final now = DateTime.now();
      final pos = e.localPosition;
      // Snap to first node to close loop when 3+ nodes already placed
      if (widget.activePathNodes.length >= 3 &&
          (pos - widget.activePathNodes.first).distance <= 16.0) {
        _lastPathTapTime = null;
        widget.onFinishPathClosed?.call();
        return;
      }
      // Double-click finishes open B-spline path cleanly
      if (_lastPathTapTime != null &&
          _lastPathTapPos != null &&
          now.difference(_lastPathTapTime!).inMilliseconds < 320 &&
          (pos - _lastPathTapPos!).distance < 12.0 &&
          widget.activePathNodes.length >= 2) {
        _lastPathTapTime = null;
        widget.onFinishPathOpen?.call();
        return;
      }
      _lastPathTapTime = now;
      _lastPathTapPos = pos;
      widget.onAddPathNode?.call(pos);
      return;
    }

    _activePointerId = e.pointer;
    if (isInvertedEraser ||
        (isStylusBarrel && widget.stylus.barrelAction == 'eraser') ||
        widget.activeTool == ActiveTool.eraser) {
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
    if (widget.readOnly || _activePointerId != e.pointer) return;
    final isStylusBarrel =
        e.kind == PointerDeviceKind.stylus && (e.buttons & kSecondaryStylusButton) != 0;
    final isBarrelErase = e.kind == PointerDeviceKind.invertedStylus ||
        (isStylusBarrel && widget.stylus.barrelAction == 'eraser');

    if (isBarrelErase || widget.activeTool == ActiveTool.eraser) {
      _eraseAt(e.localPosition);
      return;
    }

    if (_barrelLassoActive || widget.activeTool == ActiveTool.lasso) {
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
    if (widget.readOnly || _activePointerId != e.pointer) return;
    _activePointerId = null;

    if (_barrelLassoActive || widget.activeTool == ActiveTool.lasso) {
      _barrelLassoActive = false;
      _commitLasso();
      return;
    }

    if (widget.activeTool == ActiveTool.shape && _shapeStart != null && _shapeEnd != null) {
      final p0 = _shapeStart!;
      final p1 = _shapeEnd!;
      setState(() {
        _shapeStart = null;
        _shapeEnd = null;
      });
      final dist = (p1 - p0).distance;
      if (dist > 8.0) {
        final isDirectional =
            widget.activeShape == ShapeKind.line || widget.activeShape == ShapeKind.arrow;
        final pad = isDirectional ? 12.0 : 0.0;
        final minX = math.min(p0.dx, p1.dx) - pad;
        final minY = math.min(p0.dy, p1.dy) - pad;
        final maxX = math.max(p0.dx, p1.dx) + pad;
        final maxY = math.max(p0.dy, p1.dy) + pad;
        final boxW = math.max(24.0, maxX - minX);
        final boxH = math.max(24.0, maxY - minY);
        final normSx = isDirectional ? ((p0.dx - minX) / boxW).clamp(0.0, 1.0) : 0.0;
        final normSy = isDirectional ? ((p0.dy - minY) / boxH).clamp(0.0, 1.0) : 0.0;
        final normEx = isDirectional ? ((p1.dx - minX) / boxW).clamp(0.0, 1.0) : 1.0;
        final normEy = isDirectional ? ((p1.dy - minY) / boxH).clamp(0.0, 1.0) : 1.0;
        final newId = 'shape_${DateTime.now().microsecondsSinceEpoch}';
        widget.onAddObject(
          ShapeCanvasObject(
            id: newId,
            x: minX,
            y: minY,
            width: boxW,
            height: boxH,
            shapeKind: widget.activeShape,
            strokeColor: colorToHex(widget.penColor),
            strokeWidth: widget.penWidth,
            lineStyle: widget.lineStyle,
            startX: normSx,
            startY: normSy,
            endX: normEx,
            endY: normEy,
          ),
        );
        widget.onSelectObject(newId);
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
      var matched = _pointInPolygon(Offset(cx, cy), poly);
      if (!matched) {
        for (final p in s.points) {
          if (_pointInPolygon(Offset(p.x, p.y), poly)) {
            matched = true;
            break;
          }
        }
      }
      if (matched) {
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
        (!widget.readOnly &&
            widget.stylus.deviceMode == DeviceInputMode.tablet &&
            widget.stylus.touchNavigation);
    final isCanvasMode = paper.pageMode == 'canvas';
    final isBeamerMode = paper.pageMode == 'beamer';
    final beamerTheme = resolveBeamerTheme(paper.beamerTheme);
    final bgColor = (isBeamerMode && paper.backgroundColor.toUpperCase() == '#FFFFFF')
        ? beamerTheme.slideBg
        : hexToColor(paper.backgroundColor, fallback: Colors.white);

    return LayoutBuilder(
      builder: (context, constraints) {
        final viewport = Size(constraints.maxWidth, constraints.maxHeight);
        final viewportChanged = (_lastViewportSize.width - viewport.width).abs() > 2 ||
            (_lastViewportSize.height - viewport.height).abs() > 2;
        _lastViewportSize = viewport;

        if ((!_hasCenteredInitial || _lastCenteredPageId != widget.page.id || viewportChanged) &&
            viewport.width > 0 &&
            viewport.height > 0 &&
            !_hasCenteredInitial) {
          WidgetsBinding.instance.addPostFrameCallback((_) {
            if (mounted) {
              _applyFit(
                widget.readOnly ? CanvasFitRequest.fitPage : CanvasFitRequest.centerPage,
                viewport,
              );
            }
          });
        }

        return Listener(
          onPointerSignal: _handleViewportPointerSignal,
          child: InteractiveViewer(
            transformationController: _transformCtrl,
            constrained: false,
            minScale: 0.25,
            maxScale: 5.0,
            panEnabled: panEnabled,
            scaleEnabled: !widget.readOnly,
            boundaryMargin: EdgeInsets.all(isCanvasMode ? 2400 : 1200),
            onInteractionUpdate: (_) {
              final curScale = _transformCtrl.value.getMaxScaleOnAxis();
              if ((curScale - _internalZoom).abs() > 0.01) {
                _internalZoom = curScale;
                widget.onZoomChanged?.call(curScale);
              }
            },
            child: Padding(
              padding: const EdgeInsets.all(_outerPad),
              child: MouseRegion(
                onHover: widget.activeTool == ActiveTool.bspline
                    ? (ev) => setState(() => _pathHoverPos = ev.localPosition)
                    : null,
                onExit: widget.activeTool == ActiveTool.bspline
                    ? (_) => setState(() => _pathHoverPos = null)
                    : null,
                child: Listener(
                  behavior: HitTestBehavior.opaque,
                  onPointerDown: _onPointerDown,
                  onPointerMove: _onPointerMove,
                  onPointerUp: _onPointerUp,
                  child: Container(
                    width: paper.width,
                    height: paper.height,
                    decoration: BoxDecoration(
                      color: bgColor,
                      borderRadius: BorderRadius.circular(isCanvasMode ? 8 : (isBeamerMode ? 6 : 4)),
                      border: isCanvasMode
                          ? Border.all(
                              color: hexToColor(paper.gridColor).withValues(alpha: 0.65),
                              width: 1.5,
                            )
                          : isBeamerMode
                              ? Border.all(
                                  color: beamerTheme.primary.withValues(alpha: 0.28),
                                  width: 1.5,
                                )
                              : null,
                      boxShadow: [
                        BoxShadow(
                          color: Colors.black.withValues(alpha: isCanvasMode ? 0.08 : 0.18),
                          blurRadius: isCanvasMode ? 14 : 28,
                          offset: const Offset(0, 8),
                        ),
                      ],
                    ),
                    child: ClipRRect(
                      borderRadius: BorderRadius.circular(isCanvasMode ? 8 : (isBeamerMode ? 6 : 4)),
                      child: Stack(
                        clipBehavior: Clip.none,
                        children: [
                          // 1. Paper / Canvas template background
                          Positioned.fill(
                            child: CustomPaint(
                              painter: _PaperBackgroundPainter(paper: paper),
                            ),
                          ),

                          // 2. Beamer Slide Chrome (Header Banner & Footer Strip)
                          if (isBeamerMode && paper.showBeamerChrome)
                            Positioned.fill(
                              child: IgnorePointer(
                                child: CustomPaint(
                                  painter: _BeamerChromePainter(
                                    paper: paper,
                                    theme: beamerTheme,
                                    pageIndex: widget.pageIndex,
                                    totalPages: widget.totalPages,
                                  ),
                                ),
                              ),
                            ),

                          // 3. Vector Ink Strokes + Active Stroke + Lasso + Live Shape / B-Spline preview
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
                                activePathNodes: widget.activePathNodes,
                                pathHoverPos: _pathHoverPos,
                              ),
                            ),
                          ),

                          // 4. Vector Canvas Objects (Text, LaTeX, Plots, Shapes, B-Spline Paths, Beamer Blocks)
                          ...widget.page.objects.map((obj) {
                            final isSelected = !widget.readOnly && obj.id == widget.selectedObjectId;
                            return Positioned(
                              left: obj.x,
                              top: obj.y,
                              child: widget.readOnly
                                  ? _buildCanvasObjectWidget(obj, false)
                                  : GestureDetector(
                                      behavior: HitTestBehavior.translucent,
                                      onTap: () => widget.onSelectObject(obj.id),
                                      onDoubleTap: () => widget.onEditObject?.call(obj),
                                      onPanUpdate: (d) {
                                        widget.onUpdateObject(
                                          _moveObject(obj, d.delta.dx, d.delta.dy),
                                        );
                                      },
                                      child: _buildCanvasObjectWidget(obj, isSelected),
                                    ),
                            );
                          }),

                          // 5. Draggable B-Spline Control Nodes when a PathCanvasObject is selected
                          if (!widget.readOnly)
                            ..._buildSelectedPathHandles(),

                          // 6. Calibrated Engineering Ruler Overlay
                          if (!widget.readOnly && widget.activeTool == ActiveTool.ruler)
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
          ),
        );
      },
    );
  }

  List<Widget> _buildSelectedPathHandles() {
    if (widget.selectedObjectId == null) return const [];
    PathCanvasObject? selectedPath;
    for (final o in widget.page.objects) {
      if (o.id == widget.selectedObjectId && o is PathCanvasObject) {
        selectedPath = o;
        break;
      }
    }
    if (selectedPath == null) return const [];
    final pathObj = selectedPath;
    return [
      for (var i = 0; i < pathObj.points.length; i++)
        Positioned(
          left: pathObj.x + pathObj.points[i].x - 7,
          top: pathObj.y + pathObj.points[i].y - 7,
          child: GestureDetector(
            onPanUpdate: (d) {
              final absNodes = <Offset>[];
              for (var k = 0; k < pathObj.points.length; k++) {
                final base = Offset(
                  pathObj.x + pathObj.points[k].x,
                  pathObj.y + pathObj.points[k].y,
                );
                absNodes.add(k == i ? base + d.delta : base);
              }
              final rebuilt = PathCanvasObject.fromAbsoluteNodes(
                id: pathObj.id,
                absNodes: absNodes,
                closed: pathObj.closed,
                arrowEnd: pathObj.arrowEnd,
                lineStyle: pathObj.lineStyle,
                strokeColor: pathObj.strokeColor,
                strokeWidth: pathObj.strokeWidth,
                fillColor: pathObj.fillColor,
              );
              widget.onUpdateObject(rebuilt);
            },
            child: Tooltip(
              message: 'Drag B-Spline Node ${i + 1}',
              child: Container(
                width: 14,
                height: 14,
                decoration: BoxDecoration(
                  color: i == 0 ? const Color(0xFF4338CA) : Colors.white,
                  shape: i == 0 ? BoxShape.circle : BoxShape.rectangle,
                  borderRadius: i == 0 ? null : BorderRadius.circular(3),
                  border: Border.all(color: const Color(0xFF4338CA), width: 2),
                ),
              ),
            ),
          ),
        ),
    ];
  }

  CanvasObject _moveObject(CanvasObject obj, double dx, double dy) {
    return switch (obj) {
      TextCanvasObject t => t.copyWith(x: t.x + dx, y: t.y + dy),
      LatexCanvasObject l => l.copyWith(x: l.x + dx, y: l.y + dy),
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
      ShapeCanvasObject s => s.copyWith(x: s.x + dx, y: s.y + dy),
      PathCanvasObject path => path.copyWith(x: path.x + dx, y: path.y + dy),
      BeamerBlockCanvasObject b => b.copyWith(x: b.x + dx, y: b.y + dy),
    };
  }

  Widget _buildCanvasObjectWidget(CanvasObject obj, bool selected) {
    switch (obj) {
      case TextCanvasObject t:
        return Container(
          constraints: BoxConstraints(minWidth: math.max(120, t.width)),
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
          decoration: BoxDecoration(
            color: selected ? const Color(0xFFEEF2FF).withValues(alpha: 0.55) : Colors.transparent,
            border: Border.all(
              color: selected ? const Color(0xFF4338CA) : Colors.transparent,
              width: 1.5,
            ),
            borderRadius: BorderRadius.circular(6),
          ),
          child: Text(
            t.text,
            style: resolveCanvasTextStyle(
              fontFamily: t.fontFamily,
              fontSize: t.fontSize,
              color: hexToColor(t.color),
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
            textStyle: resolveCanvasTextStyle(
              fontFamily: l.fontFamily,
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
      case PathCanvasObject p:
        return CustomPaint(
          size: Size(p.width, p.height),
          painter: _BSplinePathPainter(pathObj: p, selected: selected),
        );
      case BeamerBlockCanvasObject b:
        return _BeamerBlockCard(block: b, selected: selected);
    }
  }
}

class _BeamerBlockCard extends StatelessWidget {
  final BeamerBlockCanvasObject block;
  final bool selected;

  const _BeamerBlockCard({required this.block, required this.selected});

  @override
  Widget build(BuildContext context) {
    final accent = hexToColor(block.accentColor, fallback: block.blockKind.defaultColor);
    final icon = switch (block.blockKind) {
      BeamerBlockKind.theorem => Icons.auto_awesome_mosaic,
      BeamerBlockKind.alert => Icons.warning_amber_rounded,
      BeamerBlockKind.example => Icons.lightbulb_outline,
      BeamerBlockKind.note => Icons.push_pin_outlined,
    };

    return Container(
      width: math.max(220, block.width),
      constraints: BoxConstraints(minHeight: math.max(72, block.height)),
      decoration: BoxDecoration(
        color: accent.withValues(alpha: 0.08),
        borderRadius: BorderRadius.circular(8),
        border: Border.all(
          color: selected ? const Color(0xFF4338CA) : accent.withValues(alpha: 0.72),
          width: selected ? 2.2 : 1.4,
        ),
        boxShadow: [
          BoxShadow(
            color: accent.withValues(alpha: 0.12),
            blurRadius: 10,
            offset: const Offset(0, 3),
          ),
        ],
      ),
      clipBehavior: Clip.antiAlias,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
            color: accent,
            child: Row(
              children: [
                Icon(icon, size: 16, color: Colors.white),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    block.title.isEmpty ? block.blockKind.label : block.title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      color: Colors.white,
                      fontWeight: FontWeight.w700,
                      fontSize: 14,
                    ),
                  ),
                ),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.all(12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (block.body.trim().isNotEmpty)
                  Text(
                    block.body,
                    style: resolveCanvasTextStyle(
                      fontFamily: block.fontFamily,
                      fontSize: block.fontSize,
                      color: const Color(0xFF0F172A),
                    ),
                  ),
                if (block.latex.trim().isNotEmpty) ...[
                  if (block.body.trim().isNotEmpty) const SizedBox(height: 8),
                  Center(
                    child: Math.tex(
                      block.latex,
                      textStyle: TextStyle(
                        fontSize: block.fontSize + 2,
                        color: const Color(0xFF0F172A),
                      ),
                    ),
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _BeamerChromePainter extends CustomPainter {
  final PaperConfig paper;
  final BeamerThemePreset theme;
  final int pageIndex;
  final int totalPages;

  _BeamerChromePainter({
    required this.paper,
    required this.theme,
    required this.pageIndex,
    required this.totalPages,
  });

  @override
  void paint(Canvas canvas, Size size) {
    final headerH = size.width >= 1000 ? 78.0 : 66.0;
    final footerH = 28.0;

    // Header gradient banner
    final headerRect = Rect.fromLTWH(0, 0, size.width, headerH);
    final headerPaint = Paint()
      ..shader = ui.Gradient.linear(
        Offset.zero,
        Offset(size.width, 0),
        [theme.primary, theme.secondary],
      );
    canvas.drawRect(headerRect, headerPaint);

    // Accent strip under header
    canvas.drawRect(
      Rect.fromLTWH(0, headerH - 3.5, size.width, 3.5),
      Paint()..color = theme.accent,
    );

    final titleText = paper.beamerTitle.trim().isNotEmpty
        ? paper.beamerTitle.trim()
        : 'Frame ${pageIndex + 1}: Scientific Presentation';
    final titlePainter = TextPainter(
      text: TextSpan(
        text: titleText,
        style: TextStyle(
          color: Colors.white,
          fontSize: size.width >= 1000 ? 23 : 19,
          fontWeight: FontWeight.w700,
          fontFamily: 'CMU Serif',
        ),
      ),
      textDirection: TextDirection.ltr,
      maxLines: 1,
      ellipsis: '…',
    )..layout(maxWidth: size.width - 56);
    titlePainter.paint(canvas, Offset(28, paper.beamerSubtitle.trim().isNotEmpty ? 13 : 22));

    if (paper.beamerSubtitle.trim().isNotEmpty) {
      final subPainter = TextPainter(
        text: TextSpan(
          text: paper.beamerSubtitle.trim(),
          style: TextStyle(
            color: Colors.white.withValues(alpha: 0.86),
            fontSize: 13.5,
            fontWeight: FontWeight.w400,
          ),
        ),
        textDirection: TextDirection.ltr,
        maxLines: 1,
        ellipsis: '…',
      )..layout(maxWidth: size.width - 56);
      subPainter.paint(canvas, const Offset(28, 44));
    }

    // Madrid / Beamer 3-column infoline footer
    final yFoot = size.height - footerH;
    final thirdW = size.width / 3.0;
    canvas.drawRect(
      Rect.fromLTWH(0, yFoot, thirdW, footerH),
      Paint()..color = theme.primary,
    );
    canvas.drawRect(
      Rect.fromLTWH(thirdW, yFoot, thirdW, footerH),
      Paint()..color = theme.secondary,
    );
    canvas.drawRect(
      Rect.fromLTWH(thirdW * 2, yFoot, thirdW, footerH),
      Paint()..color = theme.accent,
    );

    void drawFootLabel(String text, double x, double maxW, TextAlign align) {
      if (text.isEmpty) return;
      final tp = TextPainter(
        text: TextSpan(
          text: text,
          style: const TextStyle(color: Colors.white, fontSize: 11.5, fontWeight: FontWeight.w500),
        ),
        textDirection: TextDirection.ltr,
        textAlign: align,
        maxLines: 1,
        ellipsis: '…',
      )..layout(minWidth: maxW, maxWidth: maxW);
      tp.paint(canvas, Offset(x, yFoot + 7));
    }

    drawFootLabel(
      paper.beamerAuthor.trim().isNotEmpty ? paper.beamerAuthor.trim() : 'EulerPad Presenter',
      14,
      thirdW - 28,
      TextAlign.left,
    );
    drawFootLabel(
      paper.beamerRunningTitle.trim().isNotEmpty ? paper.beamerRunningTitle.trim() : 'EulerPad Beamer Deck',
      thirdW + 10,
      thirdW - 20,
      TextAlign.center,
    );
    drawFootLabel(
      'Slide ${pageIndex + 1} / $totalPages',
      thirdW * 2 + 10,
      thirdW - 24,
      TextAlign.right,
    );
  }

  @override
  bool shouldRepaint(covariant _BeamerChromePainter oldDelegate) =>
      oldDelegate.paper != paper ||
      oldDelegate.theme.id != theme.id ||
      oldDelegate.pageIndex != pageIndex ||
      oldDelegate.totalPages != totalPages;
}

class _PaperBackgroundPainter extends CustomPainter {
  final PaperConfig paper;
  _PaperBackgroundPainter({required this.paper});

  @override
  void paint(Canvas canvas, Size size) {
    final baseColor = hexToColor(paper.gridColor);
    final linePaint = Paint()
      ..color = baseColor.withValues(alpha: paper.gridOpacity.clamp(0.1, 1.0))
      ..strokeWidth = 0.85;
    final majorPaint = Paint()
      ..color = baseColor.withValues(alpha: (paper.gridOpacity * 1.35).clamp(0.18, 1.0))
      ..strokeWidth = 1.35;

    final step = paper.gridSpacing.clamp(12.0, 96.0);
    if (paper.templateId == 'ruled' ||
        paper.templateId == 'grid' ||
        paper.templateId == 'cornell' ||
        paper.templateId == 'engineering') {
      var idx = 0;
      for (var y = step; y < size.height; y += step) {
        final isMajor = paper.templateId == 'engineering' && idx % 5 == 0;
        canvas.drawLine(Offset(0, y), Offset(size.width, y), isMajor ? majorPaint : linePaint);
        idx++;
      }
    }
    if (paper.templateId == 'grid' || paper.templateId == 'engineering') {
      var idx = 0;
      for (var x = step; x < size.width; x += step) {
        final isMajor = paper.templateId == 'engineering' && idx % 5 == 0;
        canvas.drawLine(Offset(x, 0), Offset(x, size.height), isMajor ? majorPaint : linePaint);
        idx++;
      }
    }
    if (paper.templateId == 'dotted') {
      final dotPaint = Paint()
        ..color = baseColor.withValues(alpha: paper.gridOpacity.clamp(0.15, 1.0));
      for (var y = step; y < size.height; y += step) {
        for (var x = step; x < size.width; x += step) {
          canvas.drawCircle(Offset(x, y), 1.15, dotPaint);
        }
      }
    }
    if ((paper.showMargins || paper.templateId == 'cornell') &&
        paper.pageMode == 'paper') {
      final marginX =
          paper.templateId == 'cornell' ? math.max(140.0, paper.marginLeft) : paper.marginLeft;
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
  final List<Offset> activePathNodes;
  final Offset? pathHoverPos;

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
    required this.activePathNodes,
    required this.pathHoverPos,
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
      drawStyledPath(canvas, path, paint, style);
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
          ..strokeWidth = 1.4,
      );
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
          ..color = const Color(0xFF4338CA).withValues(alpha: 0.10)
          ..style = PaintingStyle.fill,
      );
      canvas.drawPath(
        path,
        Paint()
          ..color = const Color(0xFF4338CA)
          ..style = PaintingStyle.stroke
          ..strokeWidth = 1.6,
      );
    }

    // Live Shape Drag Preview matching the exact ShapeKind & LineStyle
    if (shapeStart != null && shapeEnd != null) {
      final p0 = shapeStart!;
      final p1 = shapeEnd!;
      final isDir = activeShape == ShapeKind.line || activeShape == ShapeKind.arrow;
      final pad = isDir ? 12.0 : 0.0;
      final left = math.min(p0.dx, p1.dx) - pad;
      final top = math.min(p0.dy, p1.dy) - pad;
      final w = math.max(24.0, (math.max(p0.dx, p1.dx) - math.min(p0.dx, p1.dx)) + pad * 2);
      final h = math.max(24.0, (math.max(p0.dy, p1.dy) - math.min(p0.dy, p1.dy)) + pad * 2);

      canvas.save();
      canvas.translate(left, top);
      paintShapeGeometry(
        canvas: canvas,
        kind: activeShape,
        size: Size(w, h),
        pStart: Offset(p0.dx - left, p0.dy - top),
        pEnd: Offset(p1.dx - left, p1.dy - top),
        strokePaint: Paint()
          ..color = activeColor.withValues(alpha: 0.85)
          ..strokeWidth = activeWidth
          ..style = PaintingStyle.stroke
          ..strokeCap = StrokeCap.round
          ..strokeJoin = StrokeJoin.round,
        lineStyle: activeLineStyle,
      );
      canvas.restore();
    }

    // Live Inkscape B-Spline Preview
    if (activePathNodes.isNotEmpty) {
      final previewNodes = [
        ...activePathNodes,
        if (pathHoverPos != null) pathHoverPos!,
      ];
      // Control polygon in muted dashed guide
      if (previewNodes.length >= 2) {
        final ctrlPoly = Path()..moveTo(previewNodes.first.dx, previewNodes.first.dy);
        for (var i = 1; i < previewNodes.length; i++) {
          ctrlPoly.lineTo(previewNodes[i].dx, previewNodes[i].dy);
        }
        drawStyledPath(
          canvas,
          ctrlPoly,
          Paint()
            ..color = const Color(0xFF6366F1).withValues(alpha: 0.45)
            ..strokeWidth = 1.1
            ..style = PaintingStyle.stroke,
          LineStyle.dashed,
        );
      }
      // Uniform Cubic B-Spline preview curve
      final splinePath = buildUniformCubicBSplinePath(previewNodes);
      drawStyledPath(
        canvas,
        splinePath,
        Paint()
          ..color = activeColor
          ..strokeWidth = activeWidth
          ..style = PaintingStyle.stroke
          ..strokeCap = StrokeCap.round
          ..strokeJoin = StrokeJoin.round,
        activeLineStyle,
      );
      // Control point handles
      for (var i = 0; i < activePathNodes.length; i++) {
        final pt = activePathNodes[i];
        final isStartSnap = i == 0 &&
            activePathNodes.length >= 3 &&
            pathHoverPos != null &&
            (pathHoverPos! - pt).distance <= 16.0;
        canvas.drawCircle(
          pt,
          isStartSnap ? 7.5 : 4.5,
          Paint()
            ..color = isStartSnap ? const Color(0xFF10B981) : Colors.white
            ..style = PaintingStyle.fill,
        );
        canvas.drawCircle(
          pt,
          isStartSnap ? 7.5 : 4.5,
          Paint()
            ..color = isStartSnap ? const Color(0xFF047857) : const Color(0xFF4338CA)
            ..strokeWidth = 1.8
            ..style = PaintingStyle.stroke,
        );
      }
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

    paintShapeGeometry(
      canvas: canvas,
      kind: shape.shapeKind,
      size: size,
      pStart: Offset(shape.startX * size.width, shape.startY * size.height),
      pEnd: Offset(shape.endX * size.width, shape.endY * size.height),
      strokePaint: paint,
      lineStyle: shape.lineStyle,
      fillColor: shape.fillColor != null ? hexToColor(shape.fillColor!).withValues(alpha: 0.22) : null,
    );

    if (selected) {
      drawStyledPath(
        canvas,
        Path()..addRect(Offset.zero & size),
        Paint()
          ..color = const Color(0xFF4338CA)
          ..strokeWidth = 1.2
          ..style = PaintingStyle.stroke,
        LineStyle.dashed,
      );
    }
  }

  @override
  bool shouldRepaint(covariant _ShapeObjectPainter oldDelegate) =>
      oldDelegate.shape != shape || oldDelegate.selected != selected;
}

class _BSplinePathPainter extends CustomPainter {
  final PathCanvasObject pathObj;
  final bool selected;

  _BSplinePathPainter({required this.pathObj, required this.selected});

  @override
  void paint(Canvas canvas, Size size) {
    final nodes = pathObj.points.map((p) => Offset(p.x, p.y)).toList();
    if (nodes.isEmpty) return;

    final spline = buildUniformCubicBSplinePath(nodes, closed: pathObj.closed);
    if (pathObj.fillColor != null && pathObj.closed) {
      canvas.drawPath(
        spline,
        Paint()
          ..color = hexToColor(pathObj.fillColor!).withValues(alpha: 0.25)
          ..style = PaintingStyle.fill,
      );
    }

    final strokePaint = Paint()
      ..color = hexToColor(pathObj.strokeColor)
      ..strokeWidth = pathObj.strokeWidth
      ..style = PaintingStyle.stroke
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;

    drawStyledPath(canvas, spline, strokePaint, pathObj.lineStyle);

    if (pathObj.arrowEnd && !pathObj.closed && nodes.length >= 2) {
      drawArrowHead(canvas, nodes[nodes.length - 2], nodes.last, strokePaint);
    }

    if (selected) {
      drawStyledPath(
        canvas,
        Path()..addRect(Offset.zero & size),
        Paint()
          ..color = const Color(0xFF4338CA).withValues(alpha: 0.7)
          ..strokeWidth = 1.1
          ..style = PaintingStyle.stroke,
        LineStyle.dashed,
      );
      if (nodes.length >= 2) {
        final ctrlPoly = Path()..moveTo(nodes.first.dx, nodes.first.dy);
        for (var i = 1; i < nodes.length; i++) {
          ctrlPoly.lineTo(nodes[i].dx, nodes[i].dy);
        }
        drawStyledPath(
          canvas,
          ctrlPoly,
          Paint()
            ..color = const Color(0xFF6366F1).withValues(alpha: 0.4)
            ..strokeWidth = 1.0
            ..style = PaintingStyle.stroke,
          LineStyle.dotted,
        );
      }
    }
  }

  @override
  bool shouldRepaint(covariant _BSplinePathPainter oldDelegate) =>
      oldDelegate.pathObj != pathObj || oldDelegate.selected != selected;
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
      MeasurementUnit.mm => 96.0 / 25.4 * 5.0,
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
