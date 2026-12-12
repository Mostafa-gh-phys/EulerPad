import type {
  BoundingBox,
  InkPoint,
  InkStroke,
  PenToolType,
  PressureCurvePreset,
} from '../types/notebook';

/**
 * Maps raw pointer pressure [0, 1] through a configurable response curve.
 * Helps match light-touch styluses (e.g., XP-Pen, Apple Pencil) vs firm nibs.
 */
export function applyPressureCurve(
  rawPressure: number,
  preset: PressureCurvePreset
): number {
  const p = Math.max(0.02, Math.min(1, Number.isFinite(rawPressure) ? rawPressure : 0.5));
  switch (preset) {
    case 'soft':
      // Logarithmic-like boost at low pressure for light hands
      return Math.pow(p, 0.65);
    case 'firm':
      // Exponential curve requiring deliberate force for thick lines
      return Math.pow(p, 1.55);
    case 's-curve':
      // Smooth Hermite S-curve for controlled calligraphy / math derivations
      return p * p * (3 - 2 * p);
    case 'linear':
    default:
      return p;
  }
}

/**
 * Computes effective stroke width at a given point considering pen type,
 * mapped pressure, and pen tilt angle.
 */
export function computeStrokeWidth(
  baseWidth: number,
  tool: PenToolType,
  point: InkPoint,
  preset: PressureCurvePreset = 'linear'
): number {
  const mappedP = applyPressureCurve(point.pressure, preset);
  const tiltMag = Math.min(60, Math.hypot(point.tiltX || 0, point.tiltY || 0));
  const tiltFactor = 1 + (tiltMag / 60) * 0.45;

  switch (tool) {
    case 'ballpoint':
      // Subtle pressure sensitivity, crisp uniform nib
      return Math.max(0.6, baseWidth * (0.78 + 0.35 * mappedP));
    case 'fountain':
      // Expressive pressure modulation + calligraphic tilt response
      return Math.max(0.7, baseWidth * (0.35 + 1.15 * mappedP) * (1 + (tiltMag / 90) * 0.25));
    case 'pencil':
      // Soft graphite responds to both pressure and shading tilt
      return Math.max(0.8, baseWidth * (0.55 + 0.75 * mappedP) * tiltFactor);
    case 'marker':
      // Broad chisel-like nib sensitive to tilt
      return Math.max(1.5, baseWidth * (0.85 + 0.35 * mappedP) * tiltFactor);
    case 'highlighter':
      // Wide, consistent ribbon
      return Math.max(6, baseWidth * (0.92 + 0.16 * mappedP));
    default:
      return baseWidth;
  }
}

/**
 * Applies exponential moving-average stabilization to incoming ink points
 * to reduce jitter from high-DPI digitizers while keeping corners crisp.
 */
export function stabilizePoints(
  points: InkPoint[],
  stabilization: number
): InkPoint[] {
  if (points.length <= 2 || stabilization <= 0.01) {
    return points;
  }
  const alpha = 1 - Math.max(0, Math.min(0.88, stabilization));
  const out: InkPoint[] = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const prev = out[i - 1];
    const curr = points[i];
    out.push({
      ...curr,
      x: prev.x + alpha * (curr.x - prev.x),
      y: prev.y + alpha * (curr.y - prev.y),
      pressure: prev.pressure + alpha * (curr.pressure - prev.pressure),
    });
  }
  // Anchor final point accurately so stroke ends exactly under the nib
  out.push(points[points.length - 1]);
  return out;
}

/**
 * Computes tight axis-aligned bounding box for an array of ink points.
 */
export function computeStrokeBBox(
  points: InkPoint[],
  padding = 4
): BoundingBox {
  if (points.length === 0) {
    return {x: 0, y: 0, width: 0, height: 0};
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const pt of points) {
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }
  return {
    x: minX - padding,
    y: minY - padding,
    width: Math.max(1, maxX - minX + padding * 2),
    height: Math.max(1, maxY - minY + padding * 2),
  };
}

/**
 * Shortest distance from point P to segment AB.
 */
export function pointToSegmentDistance(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) {
    return Math.hypot(px - ax, py - ay);
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/**
 * Checks whether a point (cx, cy) with radius r hits an InkStroke.
 */
export function hitTestStroke(
  stroke: InkStroke,
  cx: number,
  cy: number,
  radius: number
): boolean {
  const {bbox, points, baseWidth} = stroke;
  const pad = radius + baseWidth;
  if (
    cx < bbox.x - pad ||
    cx > bbox.x + bbox.width + pad ||
    cy < bbox.y - pad ||
    cy > bbox.y + bbox.height + pad
  ) {
    return false;
  }
  if (points.length === 1) {
    return Math.hypot(cx - points[0].x, cy - points[0].y) <= pad;
  }
  for (let i = 0; i < points.length - 1; i++) {
    if (
      pointToSegmentDistance(
        cx,
        cy,
        points[i].x,
        points[i].y,
        points[i + 1].x,
        points[i + 1].y
      ) <= pad
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Splits a stroke around a pixel-eraser circle (cx, cy, radius),
 * returning 0, 1, or multiple surviving sub-strokes.
 */
export function splitStrokeByEraser(
  stroke: InkStroke,
  cx: number,
  cy: number,
  radius: number
): InkStroke[] {
  if (!hitTestStroke(stroke, cx, cy, radius)) {
    return [stroke];
  }
  const effectiveR = radius + stroke.baseWidth * 0.35;
  const segments: InkPoint[][] = [];
  let current: InkPoint[] = [];

  for (let i = 0; i < stroke.points.length; i++) {
    const pt = stroke.points[i];
    const inside = Math.hypot(pt.x - cx, pt.y - cy) <= effectiveR;
    if (!inside) {
      current.push(pt);
    } else if (current.length > 0) {
      if (current.length >= 2) {
        segments.push(current);
      }
      current = [];
    }
  }
  if (current.length >= 2) {
    segments.push(current);
  }

  return segments.map((pts, idx) => ({
    ...stroke,
    id: idx === 0 ? stroke.id : `${stroke.id}_seg_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
    points: pts,
    bbox: computeStrokeBBox(pts, Math.max(4, stroke.baseWidth)),
  }));
}

/**
 * Standard ray-casting point-in-polygon check for lasso selection.
 */
export function isPointInPolygon(
  px: number,
  py: number,
  polygon: Array<{x: number; y: number}>
): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;
    const intersect =
      yi > py !== yj > py &&
      px < ((xj - xi) * (py - yi)) / (yj - yi || 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Checks if a stroke has at least one point (or bbox center) inside the lasso polygon.
 */
export function isStrokeSelectedByLasso(
  stroke: InkStroke,
  polygon: Array<{x: number; y: number}>
): boolean {
  if (polygon.length < 3) return false;
  const step = Math.max(1, Math.floor(stroke.points.length / 24));
  for (let i = 0; i < stroke.points.length; i += step) {
    if (isPointInPolygon(stroke.points[i].x, stroke.points[i].y, polygon)) {
      return true;
    }
  }
  const cx = stroke.bbox.x + stroke.bbox.width / 2;
  const cy = stroke.bbox.y + stroke.bbox.height / 2;
  return isPointInPolygon(cx, cy, polygon);
}

/**
 * Transforms stroke points by translation, scaling around pivot, and rotation.
 */
export function transformStroke(
  stroke: InkStroke,
  dx: number,
  dy: number,
  scaleX = 1,
  scaleY = 1,
  rotationRad = 0,
  pivotX = stroke.bbox.x + stroke.bbox.width / 2,
  pivotY = stroke.bbox.y + stroke.bbox.height / 2
): InkStroke {
  const cos = Math.cos(rotationRad);
  const sin = Math.sin(rotationRad);
  const newPoints = stroke.points.map((pt) => {
    const lx = (pt.x - pivotX) * scaleX;
    const ly = (pt.y - pivotY) * scaleY;
    const rx = lx * cos - ly * sin + pivotX + dx;
    const ry = lx * sin + ly * cos + pivotY + dy;
    return {
      ...pt,
      x: rx,
      y: ry,
    };
  });
  return {
    ...stroke,
    points: newPoints,
    bbox: computeStrokeBBox(newPoints, Math.max(4, stroke.baseWidth)),
  };
}
