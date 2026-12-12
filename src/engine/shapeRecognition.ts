import type {InkPoint, InkStroke, ShapeKind, ShapeObject} from '../types/notebook';

export interface RecognizedShapeCandidate {
  shapeKind: ShapeKind;
  confidence: number; // 0.0 - 1.0
  label: string;
  shapeObject: Omit<ShapeObject, 'id'>;
}

/**
 * Ramer-Douglas-Peucker polyline simplification for corner detection.
 */
export function simplifyRDP(
  points: Array<{x: number; y: number}>,
  epsilon: number
): Array<{x: number; y: number}> {
  if (points.length <= 2) return points;
  let maxDist = 0;
  let index = 0;
  const start = points[0];
  const end = points[points.length - 1];
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lenSq = dx * dx + dy * dy;

  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i];
    let dist: number;
    if (lenSq === 0) {
      dist = Math.hypot(p.x - start.x, p.y - start.y);
    } else {
      const t = Math.max(0, Math.min(1, ((p.x - start.x) * dx + (p.y - start.y) * dy) / lenSq));
      dist = Math.hypot(p.x - (start.x + t * dx), p.y - (start.y + t * dy));
    }
    if (dist > maxDist) {
      maxDist = dist;
      index = i;
    }
  }

  if (maxDist > epsilon) {
    const left = simplifyRDP(points.slice(0, index + 1), epsilon);
    const right = simplifyRDP(points.slice(index), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [start, end];
}

function polylineLength(points: Array<{x: number; y: number}>): number {
  let len = 0;
  for (let i = 1; i < points.length; i++) {
    len += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  return len;
}

/**
 * Analyzes a freehand InkStroke and returns the best geometric shape candidate
 * (line, arrow, circle, ellipse, triangle, rectangle, polygon) if confidence >= 0.65.
 */
export function recognizeShapeFromStroke(
  stroke: InkStroke
): RecognizedShapeCandidate | null {
  const pts: InkPoint[] = stroke.points;
  if (pts.length < 4) return null;

  const totalLen = polylineLength(pts);
  if (totalLen < 24) return null;

  const first = pts[0];
  const last = pts[pts.length - 1];
  const directDist = Math.hypot(last.x - first.x, last.y - first.y);

  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const width = Math.max(1, maxX - minX);
  const height = Math.max(1, maxY - minY);
  const diag = Math.hypot(width, height);

  // 1. Check Straight Line (open stroke with high straightness ratio)
  const straightness = directDist / totalLen;
  if (straightness >= 0.92 && directDist >= 24) {
    return {
      shapeKind: 'line',
      confidence: Math.min(0.99, straightness),
      label: 'Straight Line',
      shapeObject: {
        type: 'shape',
        shapeKind: 'line',
        x: minX,
        y: minY,
        width,
        height,
        rotation: 0,
        points: [
          {x: first.x - minX, y: first.y - minY},
          {x: last.x - minX, y: last.y - minY},
        ],
        strokeColor: stroke.color,
        fillColor: 'transparent',
        strokeWidth: stroke.baseWidth,
        lineStyle: stroke.lineStyle,
        opacity: stroke.opacity,
      },
    };
  }

  // 2. Check Arrow (mostly straight shaft followed by a sharp return hook near the end)
  const splitIdx = Math.floor(pts.length * 0.72);
  if (splitIdx >= 3) {
    const shaft = pts.slice(0, splitIdx);
    const shaftLen = polylineLength(shaft);
    const shaftDirect = Math.hypot(
      shaft[shaft.length - 1].x - shaft[0].x,
      shaft[shaft.length - 1].y - shaft[0].y
    );
    const tailHookDist = Math.hypot(
      last.x - shaft[shaft.length - 1].x,
      last.y - shaft[shaft.length - 1].y
    );
    if (
      shaftLen > 30 &&
      shaftDirect / shaftLen > 0.9 &&
      tailHookDist > 8 &&
      tailHookDist < shaftDirect * 0.45 &&
      directDist < shaftDirect * 0.95
    ) {
      const tip = pts[splitIdx];
      const arrowMinX = Math.min(first.x, tip.x);
      const arrowMinY = Math.min(first.y, tip.y);
      const arrowW = Math.max(1, Math.abs(tip.x - first.x));
      const arrowH = Math.max(1, Math.abs(tip.y - first.y));
      return {
        shapeKind: 'arrow',
        confidence: 0.85,
        label: 'Vector Arrow',
        shapeObject: {
          type: 'shape',
          shapeKind: 'arrow',
          x: arrowMinX,
          y: arrowMinY,
          width: arrowW,
          height: arrowH,
          rotation: 0,
          points: [
            {x: first.x - arrowMinX, y: first.y - arrowMinY},
            {x: tip.x - arrowMinX, y: tip.y - arrowMinY},
          ],
          strokeColor: stroke.color,
          fillColor: 'transparent',
          strokeWidth: stroke.baseWidth,
          lineStyle: stroke.lineStyle,
          opacity: stroke.opacity,
        },
      };
    }
  }

  // 3. Closed shapes check (start & end close relative to bounding diagonal)
  const isClosed = directDist <= Math.max(32, diag * 0.32);
  if (isClosed && diag >= 28) {
    // Simplify with RDP to count vertices
    const simplified = simplifyRDP(pts, Math.max(6, diag * 0.065));
    // Remove closing duplicate vertex if near first
    const vertices =
      simplified.length > 2 &&
      Math.hypot(
        simplified[simplified.length - 1].x - simplified[0].x,
        simplified[simplified.length - 1].y - simplified[0].y
      ) < Math.max(24, diag * 0.25)
        ? simplified.slice(0, -1)
        : simplified;

    // Check Circle / Ellipse fit by normalized radial distance to center
    const cx = minX + width / 2;
    const cy = minY + height / 2;
    const rx = width / 2;
    const ry = height / 2;
    let errSum = 0;
    for (const p of pts) {
      const nx = (p.x - cx) / Math.max(1, rx);
      const ny = (p.y - cy) / Math.max(1, ry);
      const rNorm = Math.hypot(nx, ny);
      errSum += Math.abs(rNorm - 1);
    }
    const meanRadialErr = errSum / pts.length;
    const aspect = Math.min(width, height) / Math.max(width, height);

    if (vertices.length === 3) {
      return {
        shapeKind: 'triangle',
        confidence: 0.88,
        label: 'Triangle',
        shapeObject: {
          type: 'shape',
          shapeKind: 'triangle',
          x: minX,
          y: minY,
          width,
          height,
          rotation: 0,
          points: vertices.map((v) => ({x: v.x - minX, y: v.y - minY})),
          strokeColor: stroke.color,
          fillColor: 'transparent',
          strokeWidth: stroke.baseWidth,
          lineStyle: stroke.lineStyle,
          opacity: stroke.opacity,
        },
      };
    }

    if (vertices.length === 4 && meanRadialErr > 0.14) {
      return {
        shapeKind: 'rectangle',
        confidence: 0.89,
        label: aspect > 0.85 ? 'Square' : 'Rectangle',
        shapeObject: {
          type: 'shape',
          shapeKind: 'rectangle',
          x: minX,
          y: minY,
          width,
          height,
          rotation: 0,
          points: [
            {x: 0, y: 0},
            {x: width, y: 0},
            {x: width, y: height},
            {x: 0, y: height},
          ],
          strokeColor: stroke.color,
          fillColor: 'transparent',
          strokeWidth: stroke.baseWidth,
          lineStyle: stroke.lineStyle,
          opacity: stroke.opacity,
        },
      };
    }

    if (meanRadialErr <= 0.22) {
      const isCircle = aspect >= 0.78;
      const size = (width + height) / 2;
      const finalW = isCircle ? size : width;
      const finalH = isCircle ? size : height;
      const finalX = cx - finalW / 2;
      const finalY = cy - finalH / 2;
      return {
        shapeKind: isCircle ? 'circle' : 'ellipse',
        confidence: Math.max(0.7, 1 - meanRadialErr * 1.5),
        label: isCircle ? 'Circle' : 'Ellipse',
        shapeObject: {
          type: 'shape',
          shapeKind: isCircle ? 'circle' : 'ellipse',
          x: finalX,
          y: finalY,
          width: finalW,
          height: finalH,
          rotation: 0,
          points: [],
          strokeColor: stroke.color,
          fillColor: 'transparent',
          strokeWidth: stroke.baseWidth,
          lineStyle: stroke.lineStyle,
          opacity: stroke.opacity,
        },
      };
    }

    if (vertices.length >= 5 && vertices.length <= 8) {
      return {
        shapeKind: 'polygon',
        confidence: 0.75,
        label: `${vertices.length}-gon`,
        shapeObject: {
          type: 'shape',
          shapeKind: 'polygon',
          x: minX,
          y: minY,
          width,
          height,
          rotation: 0,
          points: vertices.map((v) => ({x: v.x - minX, y: v.y - minY})),
          strokeColor: stroke.color,
          fillColor: 'transparent',
          strokeWidth: stroke.baseWidth,
          lineStyle: stroke.lineStyle,
          opacity: stroke.opacity,
        },
      };
    }
  }

  return null;
}
