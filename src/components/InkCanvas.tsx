import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  Copy,
  Edit3,
  Layers,
  Sigma,
  Sparkles,
  Trash2,
  Type,
  Wand2,
  X,
} from 'lucide-react';
import type {
  ActiveTool,
  CanvasObject,
  EraserMode,
  GeometryToolState,
  InkPoint,
  InkStroke,
  LineStyle,
  NotebookMode,
  NotebookPage,
  PenToolType,
  ShapeKind,
  ShapeObject,
  StylusSettings,
} from '../types/notebook';
import {
  computeStrokeBBox,
  hitTestStroke,
  isPointInPolygon,
  isStrokeSelectedByLasso,
  splitStrokeByEraser,
  stabilizePoints,
  transformStroke,
} from '../engine/inkMath';
import {
  recognizeShapeFromStroke,
  type RecognizedShapeCandidate,
} from '../engine/shapeRecognition';
import {renderPaperBackground} from '../utils/paperTemplates';
import {drawStrokeToContext, serializeObjectClone} from '../utils/exportEngine';
import {LatexRenderer} from './LatexRenderer';
import {PlotSvgRenderer} from './PlotSvgRenderer';
import {GeometryOverlay} from './GeometryOverlay';

export interface LiveStylusTelemetry {
  pointerType: string;
  pressure: number;
  tiltX: number;
  tiltY: number;
  twist: number;
  buttons: number;
  coalescedCount: number;
}

interface InkCanvasProps {
  page: NotebookPage;
  mode: NotebookMode;
  darkMode: boolean;
  themePaperColors?: {paperBg: string; paperGrid: string; paperMargin: string};
  activeTool: ActiveTool;
  penType: PenToolType;
  inkColor: string;
  strokeWidth: number;
  opacity: number;
  lineStyle: LineStyle;
  eraserMode: EraserMode;
  eraserSize: number;
  shapeToolKind: ShapeKind;
  stylusSettings: StylusSettings;
  geometryState: GeometryToolState;
  zoom: number;
  pan: {x: number; y: number};
  onZoomChange: (nextZoom: number) => void;
  onPanChange: (nextPan: {x: number; y: number}) => void;
  onUpdatePage: (
    updater: (prev: NotebookPage) => NotebookPage,
    recordHistory?: boolean
  ) => void;
  onTelemetry?: (t: LiveStylusTelemetry) => void;
  onGeometryChange: (next: GeometryToolState) => void;
  onEditLatexObject: (objId: string) => void;
  onEditPlotObject: (objId: string) => void;
  onOpenRecognition: (
    domain: 'text' | 'math',
    strokeIds: string[],
    bbox: {x: number; y: number; width: number; height: number}
  ) => void;
  onInstantConvertText: (
    strokeIds: string[],
    bbox: {x: number; y: number; width: number; height: number}
  ) => void;
  onUndoRequest: () => void;
}

export const InkCanvas: React.FC<InkCanvasProps> = ({
  page,
  mode,
  darkMode,
  themePaperColors,
  activeTool,
  penType,
  inkColor,
  strokeWidth,
  opacity,
  lineStyle,
  eraserMode,
  eraserSize,
  shapeToolKind,
  stylusSettings,
  geometryState,
  zoom,
  pan,
  onZoomChange,
  onPanChange,
  onUpdatePage,
  onTelemetry,
  onGeometryChange,
  onEditLatexObject,
  onEditPlotObject,
  onOpenRecognition,
  onInstantConvertText,
  onUndoRequest,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const committedCanvasRef = useRef<HTMLCanvasElement>(null);
  const liveCanvasRef = useRef<HTMLCanvasElement>(null);
  const pdfImageCacheRef = useRef<{url: string; img: HTMLImageElement} | null>(null);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const [viewportSize, setViewportSize] = useState({width: 1000, height: 700});
  const [selectedStrokeIds, setSelectedStrokeIds] = useState<string[]>([]);
  const [selectedObjectIds, setSelectedObjectIds] = useState<string[]>([]);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [shapeSuggestion, setShapeSuggestion] = useState<{
    strokeId: string;
    candidate: RecognizedShapeCandidate;
  } | null>(null);

  // Active pointer interaction refs (never trigger 60Hz React re-renders during strokes)
  const activeStrokeRef = useRef<{
    points: InkPoint[];
    tool: PenToolType;
    color: string;
    baseWidth: number;
    opacity: number;
    lineStyle: LineStyle;
    lastMoveTime: number;
    lastAnchorX: number;
    lastAnchorY: number;
    heldAtEnd: boolean;
  } | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  const lassoPointsRef = useRef<Array<{x: number; y: number}>>([]);
  const panDragRef = useRef<{
    startX: number;
    startY: number;
    origPanX: number;
    origPanY: number;
  } | null>(null);
  const shapeDragRef = useRef<{
    startX: number;
    startY: number;
    currX: number;
    currY: number;
  } | null>(null);
  const selectionDragRef = useRef<{
    mode: 'move' | 'resize';
    startX: number;
    startY: number;
    origObjects: CanvasObject[];
    origStrokes: InkStroke[];
    origBounds: {x: number; y: number; width: number; height: number};
  } | null>(null);

  const lastPenTimestampRef = useRef<number>(0);
  const isDrawingRef = useRef(false);
  const isErasingRef = useRef(false);
  const isLassoingRef = useRef(false);

  // Measure container for infinite mode or responsive paged canvas
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(320, Math.round(entry.contentRect.width));
        const h = Math.max(320, Math.round(entry.contentRect.height));
        setViewportSize({width: w, height: h});
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Clear selection when changing pages
  useEffect(() => {
    setSelectedStrokeIds([]);
    setSelectedObjectIds([]);
    setShapeSuggestion(null);
    setEditingTextId(null);
  }, [page.id]);

  // Compute paper/canvas CSS size
  const canvasCssWidth =
    mode === 'infinite' ? viewportSize.width : page.paperConfig.width;
  const canvasCssHeight =
    mode === 'infinite' ? viewportSize.height : page.paperConfig.height;

  // Compute safe high-DPI backing scale for crisp rendering even when zoomed up to 3.5x
  const getPagedBackingScale = useCallback(() => {
    const dpr = window.devicePixelRatio || 1;
    const maxDim = Math.max(1, page.paperConfig.width, page.paperConfig.height);
    const maxAllowedScale = 4096 / maxDim;
    return Math.min(dpr * Math.max(1, zoom), maxAllowedScale);
  }, [page.paperConfig.height, page.paperConfig.width, zoom]);

  // Render committed layer (paper + PDF underlay + strokes)
  const redrawCommittedLayer = useCallback(() => {
    const canvas = committedCanvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const scaleFactor = mode === 'infinite' ? dpr : getPagedBackingScale();
    const targetW = Math.round(canvasCssWidth * scaleFactor);
    const targetH = Math.round(canvasCssHeight * scaleFactor);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.setTransform(scaleFactor, 0, 0, scaleFactor, 0, 0);
    ctx.clearRect(0, 0, canvasCssWidth, canvasCssHeight);

    if (mode === 'infinite') {
      ctx.save();
      ctx.translate(pan.x, pan.y);
      ctx.scale(zoom, zoom);
      const worldX = -pan.x / zoom;
      const worldY = -pan.y / zoom;
      const worldW = canvasCssWidth / zoom;
      const worldH = canvasCssHeight / zoom;
      renderPaperBackground(
        ctx,
        page.paperConfig,
        worldW,
        worldH,
        worldX,
        worldY,
        darkMode,
        themePaperColors
      );
      for (const s of page.strokes) {
        drawStrokeToContext(ctx, s);
      }
      ctx.restore();
    } else {
      renderPaperBackground(
        ctx,
        page.paperConfig,
        page.paperConfig.width,
        page.paperConfig.height,
        0,
        0,
        darkMode,
        themePaperColors
      );
      if (page.pdfBackgroundDataUrl) {
        const cached = pdfImageCacheRef.current;
        if (cached && cached.url === page.pdfBackgroundDataUrl && cached.img.complete) {
          ctx.drawImage(
            cached.img,
            0,
            0,
            page.paperConfig.width,
            page.paperConfig.height
          );
        } else {
          const targetUrl = page.pdfBackgroundDataUrl;
          const img = new Image();
          img.onload = () => {
            if (!mountedRef.current) return;
            pdfImageCacheRef.current = {url: targetUrl, img};
            redrawCommittedLayer();
          };
          img.src = targetUrl;
        }
      }
      for (const s of page.strokes) {
        drawStrokeToContext(ctx, s);
      }
    }

    ctx.restore();
  }, [
    canvasCssHeight,
    canvasCssWidth,
    darkMode,
    getPagedBackingScale,
    mode,
    page.paperConfig,
    page.pdfBackgroundDataUrl,
    page.strokes,
    pan.x,
    pan.y,
    themePaperColors,
    zoom,
  ]);

  useEffect(() => {
    redrawCommittedLayer();
  }, [redrawCommittedLayer]);

  // Render live overlay (in-progress stroke, lasso polygon, shape preview)
  const redrawLiveLayer = useCallback(() => {
    const canvas = liveCanvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const scaleFactor = mode === 'infinite' ? dpr : getPagedBackingScale();
    const targetW = Math.round(canvasCssWidth * scaleFactor);
    const targetH = Math.round(canvasCssHeight * scaleFactor);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.setTransform(scaleFactor, 0, 0, scaleFactor, 0, 0);
    ctx.clearRect(0, 0, canvasCssWidth, canvasCssHeight);

    if (mode === 'infinite') {
      ctx.translate(pan.x, pan.y);
      ctx.scale(zoom, zoom);
    }

    // Active ink stroke
    if (activeStrokeRef.current && activeStrokeRef.current.points.length > 0) {
      const st = activeStrokeRef.current;
      const smoothed = stabilizePoints(st.points, stylusSettings.stabilization);
      drawStrokeToContext(ctx, {
        id: 'live',
        tool: st.tool,
        color: st.color,
        baseWidth: st.baseWidth,
        opacity: st.opacity,
        lineStyle: st.lineStyle,
        points: smoothed,
        bbox: {x: 0, y: 0, width: 0, height: 0},
        createdAt: 0,
      });
    }

    // Active lasso polygon
    if (isLassoingRef.current && lassoPointsRef.current.length > 1) {
      const pts = lassoPointsRef.current;
      ctx.save();
      ctx.strokeStyle = '#2563EB';
      ctx.fillStyle = 'rgba(37, 99, 235, 0.08)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i].x, pts[i].y);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Active geometric shape drag preview
    if (shapeDragRef.current) {
      const {startX, startY, currX, currY} = shapeDragRef.current;
      const minX = Math.min(startX, currX);
      const minY = Math.min(startY, currY);
      const w = Math.abs(currX - startX);
      const h = Math.abs(currY - startY);
      ctx.save();
      ctx.strokeStyle = inkColor;
      ctx.lineWidth = strokeWidth;
      ctx.setLineDash(lineStyle === 'dashed' ? [8, 6] : lineStyle === 'dotted' ? [2, 5] : []);
      if (shapeToolKind === 'rectangle') {
        ctx.strokeRect(minX, minY, w, h);
      } else if (shapeToolKind === 'circle' || shapeToolKind === 'ellipse') {
        const rx = shapeToolKind === 'circle' ? Math.max(w, h) / 2 : w / 2;
        const ry = shapeToolKind === 'circle' ? Math.max(w, h) / 2 : h / 2;
        ctx.beginPath();
        ctx.ellipse(minX + w / 2, minY + h / 2, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (shapeToolKind === 'triangle') {
        ctx.beginPath();
        ctx.moveTo(minX + w / 2, minY);
        ctx.lineTo(minX + w, minY + h);
        ctx.lineTo(minX, minY + h);
        ctx.closePath();
        ctx.stroke();
      } else if (shapeToolKind === 'axes') {
        ctx.beginPath();
        ctx.moveTo(minX, minY + h / 2);
        ctx.lineTo(minX + w, minY + h / 2);
        ctx.moveTo(minX + w / 2, minY);
        ctx.lineTo(minX + w / 2, minY + h);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        ctx.lineTo(currX, currY);
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.restore();
  }, [
    canvasCssHeight,
    canvasCssWidth,
    getPagedBackingScale,
    inkColor,
    lineStyle,
    mode,
    pan.x,
    pan.y,
    shapeToolKind,
    strokeWidth,
    stylusSettings.stabilization,
    zoom,
  ]);

  // Coordinate mapper: converts pointer clientX/clientY to logical page/world coordinates
  const clientToDocCoords = useCallback(
    (clientX: number, clientY: number): {x: number; y: number} => {
      const canvas = liveCanvasRef.current;
      if (!canvas) return {x: 0, y: 0};
      const rect = canvas.getBoundingClientRect();
      if (mode === 'infinite') {
        return {
          x: (clientX - rect.left - pan.x) / zoom,
          y: (clientY - rect.top - pan.y) / zoom,
        };
      }
      // Paged mode: canvas itself is scaled via CSS transform or sized at zoom
      return {
        x: ((clientX - rect.left) / rect.width) * page.paperConfig.width,
        y: ((clientY - rect.top) / rect.height) * page.paperConfig.height,
      };
    },
    [mode, page.paperConfig.height, page.paperConfig.width, pan.x, pan.y, zoom]
  );

  const snapCoord = useCallback(
    (v: number) => {
      if (!geometryState.snapToGrid) return v;
      const g = Math.max(8, page.paperConfig.gridSpacing);
      return Math.round(v / g) * g;
    },
    [geometryState.snapToGrid, page.paperConfig.gridSpacing]
  );

  const performEraseAt = useCallback(
    (x: number, y: number, overrideMode?: EraserMode) => {
      const effectiveMode = overrideMode ?? eraserMode;
      if (effectiveMode === 'object') {
        const hitObj = page.objects.find(
          (o) => x >= o.x && x <= o.x + o.width && y >= o.y && y <= o.y + o.height
        );
        if (hitObj) {
          onUpdatePage(
            (prev) => ({
              ...prev,
              objects: prev.objects.filter((o) => o.id !== hitObj.id),
            }),
            true
          );
          return;
        }
      }

      if (effectiveMode === 'pixel') {
        let changed = false;
        const nextStrokes: InkStroke[] = [];
        for (const s of page.strokes) {
          if (hitTestStroke(s, x, y, eraserSize)) {
            changed = true;
            const split = splitStrokeByEraser(s, x, y, eraserSize);
            nextStrokes.push(...split);
          } else {
            nextStrokes.push(s);
          }
        }
        if (changed) {
          onUpdatePage((prev) => ({...prev, strokes: nextStrokes}), false);
        }
      } else {
        // Stroke-based erase
        const hitIds = new Set(
          page.strokes
            .filter((s) => hitTestStroke(s, x, y, eraserSize))
            .map((s) => s.id)
        );
        if (hitIds.size > 0) {
          onUpdatePage(
            (prev) => ({
              ...prev,
              strokes: prev.strokes.filter((s) => !hitIds.has(s.id)),
            }),
            false
          );
        }
      }
    },
    [eraserMode, eraserSize, onUpdatePage, page.objects, page.strokes]
  );

  // Determine effective tool considering stylus barrel/eraser button overrides
  const resolveEffectiveTool = (e: React.PointerEvent): ActiveTool => {
    if (e.pointerType === 'pen') {
      // Eraser tip on stylus (pointer buttons bit 32)
      if ((e.buttons & 32) !== 0) {
        return 'eraser';
      }
      // Barrel button (pointer buttons bit 2)
      if ((e.buttons & 2) !== 0 && stylusSettings.barrelButtonAction !== 'none') {
        if (stylusSettings.barrelButtonAction === 'eraser') return 'eraser';
        if (stylusSettings.barrelButtonAction === 'lasso') return 'lasso';
        if (stylusSettings.barrelButtonAction === 'pan') return 'pan';
      }
    }
    return activeTool;
  };

  const safeSetPointerCapture = (el: HTMLCanvasElement, pointerId: number) => {
    try {
      el.setPointerCapture(pointerId);
    } catch {
      // Ignore lost/synthetic pointerId
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button === 1) {
      // Middle mouse always pans
      panDragRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        origPanX: pan.x,
        origPanY: pan.y,
      };
      safeSetPointerCapture(e.currentTarget, e.pointerId);
      return;
    }

    // Palm rejection & pen-only touch rules
    if (e.pointerType === 'pen') {
      lastPenTimestampRef.current = Date.now();
    } else if (e.pointerType === 'touch') {
      const isRecentPen = Date.now() - lastPenTimestampRef.current < 650;
      const isBroadPalm = e.width > 28 || e.height > 28;
      if (stylusSettings.palmRejection && (isRecentPen || isBroadPalm)) {
        return;
      }
      if (stylusSettings.penOnlyMode) {
        if (stylusSettings.touchNavigation) {
          panDragRef.current = {
            startX: e.clientX,
            startY: e.clientY,
            origPanX: pan.x,
            origPanY: pan.y,
          };
          safeSetPointerCapture(e.currentTarget, e.pointerId);
        }
        return;
      }
    }

    if (e.pointerType === 'pen' && (e.buttons & 2) !== 0 && stylusSettings.barrelButtonAction === 'undo') {
      onUndoRequest();
      return;
    }

    safeSetPointerCapture(e.currentTarget, e.pointerId);
    setShapeSuggestion(null);

    const docPt = clientToDocCoords(e.clientX, e.clientY);
    const tool = resolveEffectiveTool(e);

    if (onTelemetry) {
      onTelemetry({
        pointerType: e.pointerType,
        pressure: e.pressure,
        tiltX: e.tiltX,
        tiltY: e.tiltY,
        twist: e.twist,
        buttons: e.buttons,
        coalescedCount: e.nativeEvent.getCoalescedEvents?.().length ?? 1,
      });
    }

    if (tool === 'pan') {
      panDragRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        origPanX: pan.x,
        origPanY: pan.y,
      };
      return;
    }

    if (tool === 'eraser') {
      isErasingRef.current = true;
      performEraseAt(
        docPt.x,
        docPt.y,
        (e.buttons & 32) !== 0 ? stylusSettings.eraserButtonBehavior : undefined
      );
      return;
    }

    if (tool === 'lasso') {
      // Check if clicking inside existing selection bounding box to move
      if (selectionBounds && isPointInsideBox(docPt.x, docPt.y, selectionBounds)) {
        const selObjs = page.objects.filter((o) => selectedObjectIds.includes(o.id));
        const selStrs = page.strokes.filter((s) => selectedStrokeIds.includes(s.id));
        selectionDragRef.current = {
          mode: 'move',
          startX: docPt.x,
          startY: docPt.y,
          origObjects: JSON.parse(JSON.stringify(selObjs)),
          origStrokes: JSON.parse(JSON.stringify(selStrs)),
          origBounds: selectionBounds,
        };
        return;
      }
      isLassoingRef.current = true;
      lassoPointsRef.current = [docPt];
      setSelectedStrokeIds([]);
      setSelectedObjectIds([]);
      redrawLiveLayer();
      return;
    }

    if (tool === 'shape') {
      const sx = snapCoord(docPt.x);
      const sy = snapCoord(docPt.y);
      shapeDragRef.current = {startX: sx, startY: sy, currX: sx, currY: sy};
      redrawLiveLayer();
      return;
    }

    if (tool === 'text') {
      const newTextId = `obj_${Date.now()}`;
      const newObj: CanvasObject = {
        id: newTextId,
        type: 'text',
        x: snapCoord(docPt.x),
        y: snapCoord(docPt.y),
        width: 240,
        height: 44,
        rotation: 0,
        text: 'New note',
        fontFamily: 'IBM Plex Sans',
        fontSize: 16,
        fontWeight: '400',
        align: 'left',
        lineHeight: 1.4,
        color: darkMode ? '#F1F5F9' : '#0F172A',
      };
      onUpdatePage((prev) => ({...prev, objects: [...prev.objects, newObj]}), true);
      setSelectedObjectIds([newTextId]);
      setEditingTextId(newTextId);
      return;
    }

    if (tool === 'pen' || tool === 'highlighter') {
      isDrawingRef.current = true;
      const chosenPen: PenToolType = tool === 'highlighter' ? 'highlighter' : penType;
      const chosenOpacity = tool === 'highlighter' ? Math.min(0.45, opacity) : opacity;
      const chosenWidth = tool === 'highlighter' ? Math.max(12, strokeWidth * 3) : strokeWidth;

      const initPoint: InkPoint = {
        x: docPt.x,
        y: docPt.y,
        pressure: e.pointerType === 'mouse' ? 0.5 : e.pressure || 0.5,
        tiltX: e.tiltX || 0,
        tiltY: e.tiltY || 0,
        twist: e.twist || 0,
        t: Date.now(),
      };
      activeStrokeRef.current = {
        points: [initPoint],
        tool: chosenPen,
        color: inkColor,
        baseWidth: chosenWidth,
        opacity: chosenOpacity,
        lineStyle,
        lastMoveTime: Date.now(),
        lastAnchorX: docPt.x,
        lastAnchorY: docPt.y,
        heldAtEnd: false,
      };
      if (holdTimerRef.current) window.clearTimeout(holdTimerRef.current);
      if (stylusSettings.holdToShape) {
        holdTimerRef.current = window.setTimeout(() => {
          if (activeStrokeRef.current && isDrawingRef.current) {
            activeStrokeRef.current.heldAtEnd = true;
          }
        }, 420);
      }
      redrawLiveLayer();
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (panDragRef.current) {
      const dx = e.clientX - panDragRef.current.startX;
      const dy = e.clientY - panDragRef.current.startY;
      onPanChange({
        x: panDragRef.current.origPanX + dx,
        y: panDragRef.current.origPanY + dy,
      });
      return;
    }

    const docPt = clientToDocCoords(e.clientX, e.clientY);

    if (selectionDragRef.current) {
      const drag = selectionDragRef.current;
      const dx = docPt.x - drag.startX;
      const dy = docPt.y - drag.startY;
      onUpdatePage(
        (prev) => ({
          ...prev,
          objects: prev.objects.map((o) => {
            const orig = drag.origObjects.find((x) => x.id === o.id);
            return orig ? {...orig, x: orig.x + dx, y: orig.y + dy} : o;
          }),
          strokes: prev.strokes.map((s) => {
            const orig = drag.origStrokes.find((x) => x.id === s.id);
            return orig ? transformStroke(orig, dx, dy) : s;
          }),
        }),
        false
      );
      return;
    }

    if (isErasingRef.current) {
      performEraseAt(docPt.x, docPt.y);
      return;
    }

    if (isLassoingRef.current) {
      lassoPointsRef.current.push(docPt);
      redrawLiveLayer();
      return;
    }

    if (shapeDragRef.current) {
      shapeDragRef.current.currX = snapCoord(docPt.x);
      shapeDragRef.current.currY = snapCoord(docPt.y);
      redrawLiveLayer();
      return;
    }

    if (isDrawingRef.current && activeStrokeRef.current) {
      const coalesced = e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent];
      const st = activeStrokeRef.current;
      for (const ce of coalesced) {
        const pt = clientToDocCoords(ce.clientX, ce.clientY);
        const last = st.points[st.points.length - 1];
        if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 1.2) {
          st.points.push({
            x: pt.x,
            y: pt.y,
            pressure:
              ce.pointerType === 'mouse'
                ? 0.5
                : ce.pressure || 0.5,
            tiltX: ce.tiltX || 0,
            tiltY: ce.tiltY || 0,
            twist: ce.twist || 0,
            t: Date.now(),
          });
        }
      }

      if (
        Math.hypot(docPt.x - st.lastAnchorX, docPt.y - st.lastAnchorY) > 6
      ) {
        st.lastAnchorX = docPt.x;
        st.lastAnchorY = docPt.y;
        st.lastMoveTime = Date.now();
        st.heldAtEnd = false;
        if (holdTimerRef.current) window.clearTimeout(holdTimerRef.current);
        if (stylusSettings.holdToShape) {
          holdTimerRef.current = window.setTimeout(() => {
            if (activeStrokeRef.current && isDrawingRef.current) {
              activeStrokeRef.current.heldAtEnd = true;
            }
          }, 420);
        }
      }

      if (onTelemetry) {
        onTelemetry({
          pointerType: e.pointerType,
          pressure: e.pressure,
          tiltX: e.tiltX,
          tiltY: e.tiltY,
          twist: e.twist,
          buttons: e.buttons,
          coalescedCount: coalesced.length,
        });
      }

      redrawLiveLayer();
    }
  };

  const finishInteraction = () => {
    if (holdTimerRef.current) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }

    if (panDragRef.current) {
      panDragRef.current = null;
    }

    if (selectionDragRef.current) {
      selectionDragRef.current = null;
      onUpdatePage((prev) => ({...prev}), true);
    }

    if (isErasingRef.current) {
      isErasingRef.current = false;
      onUpdatePage((prev) => ({...prev}), true);
    }

    if (isLassoingRef.current) {
      isLassoingRef.current = false;
      const poly = lassoPointsRef.current;
      lassoPointsRef.current = [];
      if (poly.length >= 3) {
        const hitStrokes = page.strokes
          .filter((s) => isStrokeSelectedByLasso(s, poly))
          .map((s) => s.id);
        const hitObjects = page.objects
          .filter((o) =>
            isPointInPolygon(o.x + o.width / 2, o.y + o.height / 2, poly)
          )
          .map((o) => o.id);
        setSelectedStrokeIds(hitStrokes);
        setSelectedObjectIds(hitObjects);
      }
      redrawLiveLayer();
    }

    if (shapeDragRef.current) {
      const {startX, startY, currX, currY} = shapeDragRef.current;
      shapeDragRef.current = null;
      const minX = Math.min(startX, currX);
      const minY = Math.min(startY, currY);
      const w = Math.abs(currX - startX);
      const h = Math.abs(currY - startY);
      if (w >= 8 || h >= 8) {
        const finalW = shapeToolKind === 'circle' ? Math.max(w, h) : Math.max(8, w);
        const finalH = shapeToolKind === 'circle' ? Math.max(w, h) : Math.max(8, h);
        const newShape: ShapeObject = {
          id: `obj_shape_${Date.now()}`,
          type: 'shape',
          shapeKind: shapeToolKind,
          x: minX,
          y: minY,
          width: finalW,
          height: finalH,
          rotation: 0,
          points:
            shapeToolKind === 'line' || shapeToolKind === 'arrow'
              ? [
                  {x: startX - minX, y: startY - minY},
                  {x: currX - minX, y: currY - minY},
                ]
              : shapeToolKind === 'triangle'
                ? [
                    {x: finalW / 2, y: 0},
                    {x: finalW, y: finalH},
                    {x: 0, y: finalH},
                  ]
                : [],
          strokeColor: inkColor,
          fillColor: 'transparent',
          strokeWidth,
          lineStyle,
          opacity,
        };
        onUpdatePage(
          (prev) => ({...prev, objects: [...prev.objects, newShape]}),
          true
        );
      }
      redrawLiveLayer();
    }

    if (isDrawingRef.current && activeStrokeRef.current) {
      isDrawingRef.current = false;
      const st = activeStrokeRef.current;
      activeStrokeRef.current = null;
      const stabilized = stabilizePoints(st.points, stylusSettings.stabilization);
      if (stabilized.length > 0) {
        const strokeId = `stroke_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const newStroke: InkStroke = {
          id: strokeId,
          tool: st.tool,
          color: st.color,
          baseWidth: st.baseWidth,
          opacity: st.opacity,
          lineStyle: st.lineStyle,
          points: stabilized,
          bbox: computeStrokeBBox(stabilized, Math.max(4, st.baseWidth)),
          createdAt: Date.now(),
        };
        onUpdatePage(
          (prev) => ({...prev, strokes: [...prev.strokes, newStroke]}),
          true
        );

        // Non-destructive hold-at-end shape recognition suggestion
        if (stylusSettings.holdToShape && st.heldAtEnd && st.tool !== 'highlighter') {
          const candidate = recognizeShapeFromStroke(newStroke);
          if (candidate && candidate.confidence >= 0.7) {
            setShapeSuggestion({strokeId, candidate});
          }
        }
      }
      redrawLiveLayer();
    }
  };

  // Wheel zooming (Ctrl+wheel or infinite mode wheel)
  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.08 : 0.92;
      const nextZ = Math.max(0.25, Math.min(3.5, Number((zoom * factor).toFixed(2))));
      onZoomChange(nextZ);
    } else if (mode === 'infinite') {
      onPanChange({x: pan.x - e.deltaX, y: pan.y - e.deltaY});
    }
  };

  // Compute combined selection bounding box
  const selectionBounds = useMemo(() => {
    if (selectedStrokeIds.length === 0 && selectedObjectIds.length === 0) {
      return null;
    }
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    for (const s of page.strokes) {
      if (selectedStrokeIds.includes(s.id)) {
        minX = Math.min(minX, s.bbox.x);
        minY = Math.min(minY, s.bbox.y);
        maxX = Math.max(maxX, s.bbox.x + s.bbox.width);
        maxY = Math.max(maxY, s.bbox.y + s.bbox.height);
      }
    }
    for (const o of page.objects) {
      if (selectedObjectIds.includes(o.id)) {
        minX = Math.min(minX, o.x);
        minY = Math.min(minY, o.y);
        maxX = Math.max(maxX, o.x + o.width);
        maxY = Math.max(maxY, o.y + o.height);
      }
    }
    if (!Number.isFinite(minX)) return null;
    return {
      x: minX - 6,
      y: minY - 6,
      width: Math.max(24, maxX - minX + 12),
      height: Math.max(24, maxY - minY + 12),
    };
  }, [page.objects, page.strokes, selectedObjectIds, selectedStrokeIds]);

  const handleAcceptShapeSuggestion = () => {
    if (!shapeSuggestion) return;
    const {strokeId, candidate} = shapeSuggestion;
    const newShape: ShapeObject = {
      ...candidate.shapeObject,
      id: `obj_shape_${Date.now()}`,
    };
    onUpdatePage(
      (prev) => ({
        ...prev,
        strokes: prev.strokes.filter((s) => s.id !== strokeId),
        objects: [...prev.objects, newShape],
      }),
      true
    );
    setShapeSuggestion(null);
  };

  const handleDuplicateSelection = () => {
    onUpdatePage((prev) => {
      const clonedStrokes = prev.strokes
        .filter((s) => selectedStrokeIds.includes(s.id))
        .map((s) => ({
          ...transformStroke(s, 24, 24),
          id: `stroke_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        }));
      const clonedObjs = prev.objects
        .filter((o) => selectedObjectIds.includes(o.id))
        .map((o) => serializeObjectClone(o, 24, 24));
      return {
        ...prev,
        strokes: [...prev.strokes, ...clonedStrokes],
        objects: [...prev.objects, ...clonedObjs],
      };
    }, true);
  };

  const handleGroupSelection = () => {
    const groupId = `grp_${Date.now()}`;
    onUpdatePage(
      (prev) => ({
        ...prev,
        strokes: prev.strokes.map((s) =>
          selectedStrokeIds.includes(s.id) ? {...s, groupId} : s
        ),
        objects: prev.objects.map((o) =>
          selectedObjectIds.includes(o.id) ? {...o, groupId} : o
        ),
      }),
      true
    );
  };

  const handleDeleteSelection = () => {
    onUpdatePage(
      (prev) => ({
        ...prev,
        strokes: prev.strokes.filter((s) => !selectedStrokeIds.includes(s.id)),
        objects: prev.objects.filter((o) => !selectedObjectIds.includes(o.id)),
      }),
      true
    );
    setSelectedStrokeIds([]);
    setSelectedObjectIds([]);
  };

  const renderShapeSvg = (shape: ShapeObject) => {
    const dash =
      shape.lineStyle === 'dashed'
        ? '8 6'
        : shape.lineStyle === 'dotted'
          ? '2 5'
          : undefined;
    return (
      <svg
        width={shape.width * zoom}
        height={shape.height * zoom}
        viewBox={`0 0 ${Math.max(1, shape.width)} ${Math.max(1, shape.height)}`}
        className="overflow-visible"
      >
        {shape.shapeKind === 'rectangle' && (
          <rect
            x={0}
            y={0}
            width={shape.width}
            height={shape.height}
            fill={shape.fillColor}
            stroke={shape.strokeColor}
            strokeWidth={shape.strokeWidth}
            strokeDasharray={dash}
          />
        )}
        {(shape.shapeKind === 'circle' || shape.shapeKind === 'ellipse') && (
          <ellipse
            cx={shape.width / 2}
            cy={shape.height / 2}
            rx={shape.width / 2}
            ry={shape.height / 2}
            fill={shape.fillColor}
            stroke={shape.strokeColor}
            strokeWidth={shape.strokeWidth}
            strokeDasharray={dash}
          />
        )}
        {(shape.shapeKind === 'line' || shape.shapeKind === 'arrow') && (
          <g>
            {(() => {
              const p0 = shape.points[0] ?? {x: 0, y: shape.height / 2};
              const p1 = shape.points[1] ?? {x: shape.width, y: shape.height / 2};
              const angle = Math.atan2(p1.y - p0.y, p1.x - p0.x);
              const head = Math.max(10, shape.strokeWidth * 4);
              return (
                <>
                  <line
                    x1={p0.x}
                    y1={p0.y}
                    x2={p1.x}
                    y2={p1.y}
                    stroke={shape.strokeColor}
                    strokeWidth={shape.strokeWidth}
                    strokeDasharray={dash}
                    strokeLinecap="round"
                  />
                  {shape.shapeKind === 'arrow' && (
                    <path
                      d={`M ${p1.x - head * Math.cos(angle - Math.PI / 6)} ${p1.y - head * Math.sin(angle - Math.PI / 6)} L ${p1.x} ${p1.y} L ${p1.x - head * Math.cos(angle + Math.PI / 6)} ${p1.y - head * Math.sin(angle + Math.PI / 6)}`}
                      fill="none"
                      stroke={shape.strokeColor}
                      strokeWidth={shape.strokeWidth}
                      strokeLinecap="round"
                    />
                  )}
                </>
              );
            })()}
          </g>
        )}
        {(shape.shapeKind === 'triangle' || shape.shapeKind === 'polygon') &&
          shape.points.length >= 3 && (
            <polygon
              points={shape.points.map((p) => `${p.x},${p.y}`).join(' ')}
              fill={shape.fillColor}
              stroke={shape.strokeColor}
              strokeWidth={shape.strokeWidth}
              strokeDasharray={dash}
            />
          )}
        {shape.shapeKind === 'axes' && (
          <g stroke={shape.strokeColor} strokeWidth={shape.strokeWidth}>
            <line x1={0} y1={shape.height / 2} x2={shape.width} y2={shape.height / 2} />
            <line x1={shape.width / 2} y1={0} x2={shape.width / 2} y2={shape.height} />
          </g>
        )}
      </svg>
    );
  };

  // Start dragging or resizing a selected object directly
  const handleObjectPointerDown = (
    e: React.PointerEvent,
    obj: CanvasObject
  ) => {
    if (activeTool !== 'lasso' && activeTool !== 'text' && activeTool !== 'pan') {
      return;
    }
    e.stopPropagation();
    const docPt = clientToDocCoords(e.clientX, e.clientY);

    // Select group if object belongs to a group
    const groupIds = obj.groupId
      ? page.objects.filter((o) => o.groupId === obj.groupId).map((o) => o.id)
      : [obj.id];
    const groupStrokes = obj.groupId
      ? page.strokes.filter((s) => s.groupId === obj.groupId).map((s) => s.id)
      : [];

    setSelectedObjectIds(groupIds);
    setSelectedStrokeIds(groupStrokes);

    const selObjs = page.objects.filter((o) => groupIds.includes(o.id));
    const selStrs = page.strokes.filter((s) => groupStrokes.includes(s.id));

    selectionDragRef.current = {
      mode: 'move',
      startX: docPt.x,
      startY: docPt.y,
      origObjects: JSON.parse(JSON.stringify(selObjs)),
      origStrokes: JSON.parse(JSON.stringify(selStrs)),
      origBounds: {x: obj.x, y: obj.y, width: obj.width, height: obj.height},
    };
  };

  const cursorClass =
    activeTool === 'pan'
      ? 'cursor-grab active:cursor-grabbing'
      : activeTool === 'eraser'
        ? 'cursor-cell'
        : activeTool === 'text'
          ? 'cursor-text'
          : activeTool === 'lasso'
            ? 'cursor-default'
            : 'cursor-crosshair';

  const scaledW =
    mode === 'infinite' ? canvasCssWidth : Math.round(page.paperConfig.width * zoom);
  const scaledH =
    mode === 'infinite' ? canvasCssHeight : Math.round(page.paperConfig.height * zoom);
  const objOffsetX = mode === 'infinite' ? pan.x : 0;
  const objOffsetY = mode === 'infinite' ? pan.y : 0;

  return (
    <div
      ref={containerRef}
      onWheel={handleWheel}
      className="relative flex-1 w-full h-full overflow-auto bg-slate-200/70 dark:bg-slate-950 flex items-start justify-center p-4 sm:p-8"
      data-testid="ink-canvas-viewport"
    >
      {/* Floating non-destructive Shape Recognition suggestion */}
      {shapeSuggestion && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 flex items-center gap-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 py-2 shadow-lg">
          <Sparkles className="w-4 h-4 text-blue-600 shrink-0" />
          <span className="text-xs font-medium text-slate-800 dark:text-slate-100 whitespace-nowrap">
            Convert to {shapeSuggestion.candidate.label}?
          </span>
          <button
            type="button"
            onClick={handleAcceptShapeSuggestion}
            className="px-2.5 py-1 rounded bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 whitespace-nowrap"
          >
            Convert
          </button>
          <button
            type="button"
            onClick={() => setShapeSuggestion(null)}
            aria-label="Keep handwritten stroke"
            className="p-1 rounded text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Paper sheet / Infinite stage */}
      <div
        className={`relative shrink-0 ${
          mode === 'paged'
            ? 'shadow-md border border-slate-300 dark:border-slate-800'
            : 'w-full h-full'
        }`}
        style={{
          width: mode === 'infinite' ? '100%' : scaledW,
          height: mode === 'infinite' ? '100%' : scaledH,
        }}
      >
        {/* Inner stage sized directly in zoomed CSS pixels (NO transform: scale blur!) */}
        <div
          className="relative"
          style={{
            width: scaledW,
            height: scaledH,
          }}
        >
          {/* Layer 1 & 2: Paper + Committed Strokes */}
          <canvas
            ref={committedCanvasRef}
            className="absolute inset-0 w-full h-full pointer-events-none"
          />

          {/* Layer 3: Active Live Ink & Pointer Surface */}
          <canvas
            ref={liveCanvasRef}
            data-testid="ink-surface-canvas"
            className={`absolute inset-0 w-full h-full ink-surface ${cursorClass}`}
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={finishInteraction}
            onPointerCancel={finishInteraction}
          />

          {/* Layer 4: Vector / Math / Plot / Text Objects rendered at true zoomed scale */}
          <div className="absolute inset-0 pointer-events-none overflow-visible">
            {page.objects.map((obj) => {
              const isSelected = selectedObjectIds.includes(obj.id);
              return (
                <div
                  key={obj.id}
                  onPointerDown={(e) => handleObjectPointerDown(e, obj)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    if (obj.type === 'latex') onEditLatexObject(obj.id);
                    if (obj.type === 'plot') onEditPlotObject(obj.id);
                    if (obj.type === 'text') setEditingTextId(obj.id);
                  }}
                  style={{
                    left: obj.x * zoom + objOffsetX,
                    top: obj.y * zoom + objOffsetY,
                    width: obj.width * zoom,
                    height: obj.height * zoom,
                    transform: obj.rotation ? `rotate(${obj.rotation}deg)` : undefined,
                  }}
                  className={`absolute pointer-events-auto ${
                    activeTool === 'lasso' || activeTool === 'pan'
                      ? 'cursor-move'
                      : 'pointer-events-none'
                  } ${
                    isSelected
                      ? 'ring-2 ring-blue-500 ring-offset-2 rounded'
                      : ''
                  }`}
                >
                  {obj.type === 'shape' && renderShapeSvg(obj)}

                  {obj.type === 'latex' && (
                    <div
                      className="w-full h-full flex items-center overflow-visible"
                      style={{paddingLeft: 8 * zoom, paddingRight: 8 * zoom}}
                    >
                      <LatexRenderer
                        latex={obj.latex}
                        displayMode={obj.displayMode}
                        renderStyle={obj.renderStyle}
                        fontSize={obj.fontSize * zoom}
                        color={
                          darkMode && obj.color === '#0F172A'
                            ? '#F1F5F9'
                            : obj.color
                        }
                      />
                    </div>
                  )}

                  {obj.type === 'plot' && (
                    <PlotSvgRenderer plot={obj} darkMode={darkMode} zoom={zoom} />
                  )}

                  {obj.type === 'text' && (
                    editingTextId === obj.id ? (
                      <textarea
                        autoFocus
                        value={obj.text}
                        onPointerDown={(e) => e.stopPropagation()}
                        onChange={(e) =>
                          onUpdatePage(
                            (prev) => ({
                              ...prev,
                              objects: prev.objects.map((x) =>
                                x.id === obj.id
                                  ? {...obj, text: e.target.value}
                                  : x
                              ),
                            }),
                            false
                          )
                        }
                        onBlur={() => {
                          setEditingTextId(null);
                          onUpdatePage((prev) => ({...prev}), true);
                        }}
                        style={{
                          fontFamily: obj.fontFamily,
                          fontSize: obj.fontSize * zoom,
                          fontWeight: obj.fontWeight,
                          textAlign: obj.align,
                          lineHeight: obj.lineHeight,
                          padding: 6 * zoom,
                          color:
                            darkMode && obj.color === '#0F172A'
                              ? '#F1F5F9'
                              : obj.color,
                        }}
                        className="w-full h-full bg-white/90 dark:bg-slate-900/90 border border-blue-500 rounded resize outline-none"
                      />
                    ) : (
                      <div
                        style={{
                          fontFamily: obj.fontFamily,
                          fontSize: obj.fontSize * zoom,
                          fontWeight: obj.fontWeight,
                          textAlign: obj.align,
                          lineHeight: obj.lineHeight,
                          padding: 4 * zoom,
                          color:
                            darkMode && obj.color === '#0F172A'
                              ? '#F1F5F9'
                              : obj.color,
                        }}
                        className="w-full h-full whitespace-pre-wrap break-words"
                      >
                        {obj.text}
                      </div>
                    )
                  )}

                  {obj.type === 'image' && (
                    <img
                      src={obj.dataUrl}
                      alt={obj.alt}
                      className="w-full h-full object-contain rounded"
                      draggable={false}
                    />
                  )}
                </div>
              );
            })}

            {/* Selection Box & Contextual Floating Action Strip */}
            {selectionBounds && (
              <div
                style={{
                  left: selectionBounds.x * zoom + objOffsetX,
                  top: selectionBounds.y * zoom + objOffsetY,
                  width: selectionBounds.width * zoom,
                  height: selectionBounds.height * zoom,
                }}
                className="absolute border-2 border-dashed border-blue-600 bg-blue-500/5 pointer-events-none rounded"
              >
                <div className="pointer-events-auto absolute -top-10 left-0 flex items-center gap-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-1.5 py-1 shadow-md">
                  {selectedObjectIds.length === 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        const obj = page.objects.find(
                          (o) => o.id === selectedObjectIds[0]
                        );
                        if (obj?.type === 'latex') onEditLatexObject(obj.id);
                        if (obj?.type === 'plot') onEditPlotObject(obj.id);
                        if (obj?.type === 'text') setEditingTextId(obj.id);
                      }}
                      className="flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded whitespace-nowrap"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Edit
                    </button>
                  )}

                  {selectedStrokeIds.length > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          onInstantConvertText(selectedStrokeIds, selectionBounds);
                          setSelectedStrokeIds([]);
                        }}
                        title="Instantly convert handwritten note to typed text"
                        className="flex items-center gap-1 px-2 py-1 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded whitespace-nowrap"
                      >
                        <Wand2 className="w-3.5 h-3.5" />
                        Instant Text
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onOpenRecognition('text', selectedStrokeIds, selectionBounds)
                        }
                        className="flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded whitespace-nowrap"
                      >
                        <Type className="w-3.5 h-3.5" />
                        To Text
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onOpenRecognition('math', selectedStrokeIds, selectionBounds)
                        }
                        className="flex items-center gap-1 px-2 py-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 rounded whitespace-nowrap"
                      >
                        <Sigma className="w-3.5 h-3.5" />
                        To Math
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={handleDuplicateSelection}
                    aria-label="Duplicate selection"
                    title="Duplicate"
                    className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleGroupSelection}
                    aria-label="Group selection"
                    title="Group selected items"
                    className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded"
                  >
                    <Layers className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleDeleteSelection}
                    aria-label="Delete selection"
                    title="Delete"
                    className="p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* Geometry Instruments (Ruler, Protractor, Compass) */}
            <GeometryOverlay
              state={geometryState}
              zoom={zoom}
              offsetX={objOffsetX}
              offsetY={objOffsetY}
              unit={stylusSettings.unit}
              onChange={onGeometryChange}
              onDrawCircleFromCompass={(cx, cy, r) => {
                const circleObj: ShapeObject = {
                  id: `obj_compass_${Date.now()}`,
                  type: 'shape',
                  shapeKind: 'circle',
                  x: cx - r,
                  y: cy - r,
                  width: r * 2,
                  height: r * 2,
                  rotation: 0,
                  points: [],
                  strokeColor: inkColor,
                  fillColor: 'transparent',
                  strokeWidth,
                  lineStyle,
                  opacity: 1,
                };
                onUpdatePage(
                  (prev) => ({...prev, objects: [...prev.objects, circleObj]}),
                  true
                );
              }}
              onDrawLineFromRuler={(x1, y1, x2, y2) => {
                const minX = Math.min(x1, x2);
                const minY = Math.min(y1, y2);
                const lineObj: ShapeObject = {
                  id: `obj_ruler_${Date.now()}`,
                  type: 'shape',
                  shapeKind: 'line',
                  x: minX,
                  y: minY,
                  width: Math.max(2, Math.abs(x2 - x1)),
                  height: Math.max(2, Math.abs(y2 - y1)),
                  rotation: 0,
                  points: [
                    {x: x1 - minX, y: y1 - minY},
                    {x: x2 - minX, y: y2 - minY},
                  ],
                  strokeColor: inkColor,
                  fillColor: 'transparent',
                  strokeWidth,
                  lineStyle,
                  opacity: 1,
                };
                onUpdatePage(
                  (prev) => ({...prev, objects: [...prev.objects, lineObj]}),
                  true
                );
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};

function isPointInsideBox(
  x: number,
  y: number,
  box: {x: number; y: number; width: number; height: number}
): boolean {
  return (
    x >= box.x &&
    x <= box.x + box.width &&
    y >= box.y &&
    y <= box.y + box.height
  );
}
