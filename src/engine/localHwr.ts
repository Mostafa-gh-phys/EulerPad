import type {InkPoint, InkStroke} from '../types/notebook';

export interface GlyphCluster {
  strokes: InkStroke[];
  bbox: {x: number; y: number; width: number; height: number};
}

export interface HwrRecognitionOutput {
  text: string;
  confidence: number;
  glyphCount: number;
  lineCount: number;
}

function unionBBox(strokes: InkStroke[]): {
  x: number;
  y: number;
  width: number;
  height: number;
} {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const s of strokes) {
    minX = Math.min(minX, s.bbox.x);
    minY = Math.min(minY, s.bbox.y);
    maxX = Math.max(maxX, s.bbox.x + s.bbox.width);
    maxY = Math.max(maxY, s.bbox.y + s.bbox.height);
  }
  if (!Number.isFinite(minX)) return {x: 0, y: 0, width: 1, height: 1};
  return {
    x: minX,
    y: minY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
  };
}

function strokeOrientation(s: InkStroke): 'h' | 'v' | 'd1' | 'd2' | 'curve' {
  const pts = s.points;
  if (pts.length < 2) return 'curve';
  const p0 = pts[0];
  const p1 = pts[pts.length - 1];
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const chord = Math.hypot(dx, dy);
  let pathLen = 0;
  for (let i = 1; i < pts.length; i++) {
    pathLen += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  }
  const straightness = pathLen > 0 ? chord / pathLen : 1;
  if (straightness < 0.82 || chord < 4) return 'curve';
  const angle = Math.abs((Math.atan2(dy, dx) * 180) / Math.PI);
  if (angle < 22 || angle > 158) return 'h';
  if (angle > 68 && angle < 112) return 'v';
  return dx * dy > 0 ? 'd1' : 'd2';
}

function strokeIsDot(s: InkStroke): boolean {
  return s.bbox.width <= 14 && s.bbox.height <= 14 && s.points.length <= 18;
}

function boxesCloseOrOverlapping(
  a: {x: number; y: number; width: number; height: number},
  b: {x: number; y: number; width: number; height: number},
  lineHeight: number
): boolean {
  const overlapX = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const minW = Math.max(1, Math.min(a.width, b.width));
  if (overlapX / minW > 0.28) return true;
  if (overlapX > -Math.max(3, lineHeight * 0.05)) {
    const gapY = Math.max(a.y, b.y) - Math.min(a.y + a.height, b.y + b.height);
    if (gapY < lineHeight * 0.25) return true;
  }
  return false;
}

/**
 * Segments raw strokes into horizontal lines and character clusters within each line.
 */
export function segmentStrokesIntoLines(strokes: InkStroke[]): Array<{
  lineHeight: number;
  baselineY: number;
  clusters: GlyphCluster[];
}> {
  if (strokes.length === 0) return [];

  const heights = strokes
    .map((s) => s.bbox.height)
    .filter((h) => h > 6)
    .sort((a, b) => a - b);
  const medianH =
    heights.length > 0 ? heights[Math.floor(heights.length / 2)] : 28;

  const sortedByY = [...strokes].sort(
    (a, b) => a.bbox.y + a.bbox.height / 2 - (b.bbox.y + b.bbox.height / 2)
  );

  const rawLines: InkStroke[][] = [];
  for (const s of sortedByY) {
    const cy = s.bbox.y + s.bbox.height / 2;
    let placed = false;
    for (const line of rawLines) {
      const lb = unionBBox(line);
      const lineCy = lb.y + lb.height / 2;
      const threshold = Math.max(medianH * 0.8, lb.height * 0.65, 22);
      const overlapsY =
        Math.min(s.bbox.y + s.bbox.height, lb.y + lb.height) -
          Math.max(s.bbox.y, lb.y) >
        -Math.max(6, medianH * 0.2);
      if (Math.abs(cy - lineCy) <= threshold || overlapsY) {
        line.push(s);
        placed = true;
        break;
      }
    }
    if (!placed) rawLines.push([s]);
  }

  rawLines.sort((a, b) => unionBBox(a).y - unionBBox(b).y);

  return rawLines.map((lineStrokes) => {
    const lineBox = unionBBox(lineStrokes);
    const lineHeight = Math.max(18, lineBox.height);
    const byX = [...lineStrokes].sort((a, b) => a.bbox.x - b.bbox.x);

    const dotStrokes: InkStroke[] = [];
    const bodyStrokes: InkStroke[] = [];
    for (const s of byX) {
      if (strokeIsDot(s) && s.bbox.y + s.bbox.height < lineBox.y + lineBox.height * 0.65) {
        dotStrokes.push(s);
      } else {
        bodyStrokes.push(s);
      }
    }

    const clusters: GlyphCluster[] = [];
    for (const s of bodyStrokes) {
      const prev = clusters[clusters.length - 1];
      if (!prev) {
        clusters.push({strokes: [s], bbox: {...s.bbox}});
        continue;
      }
      const prevIsSimpleVertical =
        prev.strokes.length === 1 &&
        strokeOrientation(prev.strokes[0]) === 'v' &&
        strokeOrientation(s) === 'v';
      const shouldMerge =
        !prevIsSimpleVertical &&
        boxesCloseOrOverlapping(prev.bbox, s.bbox, lineHeight);

      if (shouldMerge) {
        prev.strokes.push(s);
        prev.bbox = unionBBox(prev.strokes);
      } else {
        clusters.push({strokes: [s], bbox: {...s.bbox}});
      }
    }

    // Attach diacritic dots (e.g. 'i', 'j') to their horizontally aligned stem cluster
    for (const dot of dotStrokes) {
      const dotCx = dot.bbox.x + dot.bbox.width / 2;
      let bestCluster: GlyphCluster | null = null;
      let bestDist = Infinity;
      for (const c of clusters) {
        if (
          dotCx >= c.bbox.x - 8 &&
          dotCx <= c.bbox.x + c.bbox.width + 8
        ) {
          const d = Math.abs(dotCx - (c.bbox.x + c.bbox.width / 2));
          if (d < bestDist) {
            bestDist = d;
            bestCluster = c;
          }
        }
      }
      if (bestCluster) {
        bestCluster.strokes.push(dot);
        bestCluster.bbox = unionBBox(bestCluster.strokes);
      } else {
        clusters.push({strokes: [dot], bbox: {...dot.bbox}});
      }
    }
    clusters.sort((a, b) => a.bbox.x - b.bbox.x);

    return {
      lineHeight,
      baselineY: lineBox.y + lineBox.height * 0.85,
      clusters,
    };
  });
}

function resamplePoints(pts: InkPoint[], n = 24): Array<{x: number; y: number}> {
  if (pts.length === 0) return [];
  if (pts.length === 1) return [{x: pts[0].x, y: pts[0].y}];
  let totalLen = 0;
  for (let i = 1; i < pts.length; i++) {
    totalLen += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  }
  if (totalLen < 1e-3) return [{x: pts[0].x, y: pts[0].y}];

  const step = totalLen / (n - 1);
  const out: Array<{x: number; y: number}> = [{x: pts[0].x, y: pts[0].y}];
  let acc = 0;
  let i = 1;
  let prev = {x: pts[0].x, y: pts[0].y};

  while (i < pts.length && out.length < n) {
    const curr = pts[i];
    const d = Math.hypot(curr.x - prev.x, curr.y - prev.y);
    if (acc + d >= step) {
      const t = (step - acc) / (d || 1);
      const nx = prev.x + t * (curr.x - prev.x);
      const ny = prev.y + t * (curr.y - prev.y);
      out.push({x: nx, y: ny});
      prev = {x: nx, y: ny};
      acc = 0;
    } else {
      acc += d;
      prev = {x: curr.x, y: curr.y};
      i++;
    }
  }
  while (out.length < n) {
    const last = pts[pts.length - 1];
    out.push({x: last.x, y: last.y});
  }
  return out;
}

/**
 * Pure geometric classifier for crisp single/multi-stroke glyphs & fallback in non-DOM tests.
 */
export function classifyClusterGeometric(
  cluster: GlyphCluster,
  lineHeight: number
): {char: string; score: number} | null {
  const {strokes, bbox} = cluster;
  const aspect = bbox.width / Math.max(1, bbox.height);
  const orientations = strokes.map(strokeOrientation);

  if (strokes.length === 1) {
    const s = strokes[0];
    const pts = s.points;
    if (strokeIsDot(s) && bbox.height < lineHeight * 0.25) {
      return {char: '.', score: 0.78};
    }
    const ori = orientations[0];
    if (ori === 'h' && aspect > 1.7) {
      return {char: '-', score: 0.88};
    }
    if (ori === 'v' && aspect < 0.42) {
      return {char: 'l', score: 0.72};
    }
    if (ori === 'd2' && bbox.height > lineHeight * 0.45) {
      return {char: '/', score: 0.78};
    }

    // Closed loop check (O / 0)
    if (pts.length >= 6) {
      const p0 = pts[0];
      const pEnd = pts[pts.length - 1];
      const closeDist = Math.hypot(pEnd.x - p0.x, pEnd.y - p0.y);
      const diag = Math.hypot(bbox.width, bbox.height);
      const sampled = resamplePoints(pts, 16);
      // Check how circular/convex vs figure-8
      let minX = Infinity,
        maxX = -Infinity,
        minY = Infinity,
        maxY = -Infinity;
      for (const p of sampled) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
      if (closeDist < diag * 0.28 && aspect >= 0.45 && aspect <= 1.35) {
        return {char: aspect < 0.75 ? '0' : 'O', score: 0.78};
      }

      // Single-stroke L (down then right)
      const mid = pts[Math.floor(pts.length * 0.5)];
      if (
        p0.y < bbox.y + bbox.height * 0.3 &&
        p0.x < bbox.x + bbox.width * 0.4 &&
        mid.y > bbox.y + bbox.height * 0.65 &&
        mid.x < bbox.x + bbox.width * 0.45 &&
        pEnd.x > bbox.x + bbox.width * 0.65 &&
        pEnd.y > bbox.y + bbox.height * 0.65
      ) {
        return {char: 'L', score: 0.8};
      }

      // Single-stroke C (open right)
      if (
        p0.x > bbox.x + bbox.width * 0.55 &&
        p0.y < bbox.y + bbox.height * 0.4 &&
        pEnd.x > bbox.x + bbox.width * 0.55 &&
        pEnd.y > bbox.y + bbox.height * 0.6 &&
        mid.x < bbox.x + bbox.width * 0.35
      ) {
        return {char: 'C', score: 0.76};
      }
    }
  }

  if (strokes.length === 2) {
    const [a, b] = strokes;
    const oa = orientations[0];
    const ob = orientations[1];

    // '=' two horizontal bars stacked vertically
    if (oa === 'h' && ob === 'h' && aspect > 0.7) {
      return {char: '=', score: 0.92};
    }

    // '+' one horizontal, one vertical intersecting
    if ((oa === 'h' && ob === 'v') || (oa === 'v' && ob === 'h')) {
      const hStroke = oa === 'h' ? a : b;
      const vStroke = oa === 'v' ? a : b;
      const hCy = hStroke.bbox.y + hStroke.bbox.height / 2;
      const vTop = vStroke.bbox.y;
      const vBot = vStroke.bbox.y + vStroke.bbox.height;
      if (hCy > vTop + vStroke.bbox.height * 0.25 && hCy < vBot - vStroke.bbox.height * 0.25) {
        // Distinguish '+' vs 't' (t usually taller or curved bottom)
        return {char: aspect > 0.78 ? '+' : 't', score: 0.82};
      }
      if (hCy <= vTop + vStroke.bbox.height * 0.25) {
        return {char: 'T', score: 0.85};
      }
      if (hCy >= vBot - vStroke.bbox.height * 0.25) {
        return {char: 'L', score: 0.84};
      }
    }

    // 'i' dot + vertical stem
    if ((strokeIsDot(a) && ob === 'v') || (strokeIsDot(b) && oa === 'v')) {
      return {char: 'i', score: 0.88};
    }

    // 'x' two crossed diagonals
    if ((oa === 'd1' && ob === 'd2') || (oa === 'd2' && ob === 'd1')) {
      return {char: 'x', score: 0.84};
    }
  }

  if (strokes.length === 3) {
    const vCount = orientations.filter((o) => o === 'v').length;
    const hCount = orientations.filter((o) => o === 'h').length;
    if (vCount === 2 && hCount === 1) {
      const hStroke = strokes[orientations.indexOf('h')];
      const hRelY = (hStroke.bbox.y + hStroke.bbox.height / 2 - bbox.y) / Math.max(1, bbox.height);
      if (hRelY < 0.28) return {char: 'π', score: 0.82};
      return {char: 'H', score: 0.88};
    }
    if (vCount === 1 && hCount === 2) {
      return {char: 'F', score: 0.8};
    }
  }

  if (strokes.length === 4) {
    const vCount = orientations.filter((o) => o === 'v').length;
    const hCount = orientations.filter((o) => o === 'h').length;
    if (vCount === 1 && hCount === 3) {
      return {char: 'E', score: 0.86};
    }
  }

  return null;
}

// ============================================================================
// Browser Canvas 24x24 Normalized Glyph Template Matcher
// ============================================================================

const GRID = 24;

interface GlyphTemplate {
  char: string;
  vec: Float32Array;
  aspect: number;
  norm: number;
}

let cachedTemplates: GlyphTemplate[] | null = null;

function blurAndNormalize24(imgData: Uint8ClampedArray): {
  vec: Float32Array;
  norm: number;
} {
  const raw = new Float32Array(GRID * GRID);
  for (let i = 0; i < GRID * GRID; i++) {
    raw[i] = imgData[i * 4 + 3] / 255;
  }
  const blurred = new Float32Array(GRID * GRID);
  let sumSq = 0;
  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < GRID; x++) {
      let acc = 0;
      let wt = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && nx < GRID && ny >= 0 && ny < GRID) {
            const w = dx === 0 && dy === 0 ? 4 : dx === 0 || dy === 0 ? 2 : 1;
            acc += raw[ny * GRID + nx] * w;
            wt += w;
          }
        }
      }
      const val = acc / wt;
      blurred[y * GRID + x] = val;
      sumSq += val * val;
    }
  }
  return {vec: blurred, norm: Math.sqrt(sumSq) || 1};
}

function measureContentBox(
  ctx: CanvasRenderingContext2D,
  size: number
): {minX: number; minY: number; maxX: number; maxY: number} | null {
  const data = ctx.getImageData(0, 0, size, size).data;
  let minX = size,
    minY = size,
    maxX = -1,
    maxY = -1;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (data[(y * size + x) * 4 + 3] > 24) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX) return null;
  return {minX, minY, maxX: maxX + 1, maxY: maxY + 1};
}

function buildTemplates(): GlyphTemplate[] {
  if (cachedTemplates) return cachedTemplates;
  if (typeof document === 'undefined') return [];

  const chars =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+-=()/?.,:';
  const fonts = [
    '600 40px "Caveat", cursive',
    '500 36px "IBM Plex Sans", sans-serif',
    '400 36px "KaTeX_Main", Georgia, serif',
  ];

  const scratch = document.createElement('canvas');
  scratch.width = 72;
  scratch.height = 72;
  const sctx = scratch.getContext('2d', {willReadFrequently: true});

  const normCanvas = document.createElement('canvas');
  normCanvas.width = GRID;
  normCanvas.height = GRID;
  const nctx = normCanvas.getContext('2d', {willReadFrequently: true});

  if (!sctx || !nctx) return [];

  const out: GlyphTemplate[] = [];
  for (const font of fonts) {
    for (const ch of chars) {
      sctx.clearRect(0, 0, 72, 72);
      sctx.fillStyle = '#000000';
      sctx.font = font;
      sctx.textBaseline = 'middle';
      sctx.textAlign = 'center';
      sctx.fillText(ch, 36, 36);

      const box = measureContentBox(sctx, 72);
      if (!box) continue;
      const bw = Math.max(1, box.maxX - box.minX);
      const bh = Math.max(1, box.maxY - box.minY);
      const aspect = bw / bh;

      const pad = 2;
      const avail = GRID - pad * 2;
      const scale = Math.min(avail / bw, avail / bh);
      const dw = bw * scale;
      const dh = bh * scale;
      const dx = (GRID - dw) / 2;
      const dy = (GRID - dh) / 2;

      nctx.clearRect(0, 0, GRID, GRID);
      nctx.drawImage(scratch, box.minX, box.minY, bw, bh, dx, dy, dw, dh);
      const imgData = nctx.getImageData(0, 0, GRID, GRID).data;
      const {vec, norm} = blurAndNormalize24(imgData);
      out.push({char: ch, vec, aspect, norm});
    }
  }

  cachedTemplates = out;
  return out;
}

function rasterizeClusterTo24(cluster: GlyphCluster): {
  vec: Float32Array;
  norm: number;
  aspect: number;
} | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = GRID;
  canvas.height = GRID;
  const ctx = canvas.getContext('2d', {willReadFrequently: true});
  if (!ctx) return null;

  const {bbox, strokes} = cluster;
  const pad = 2.5;
  const avail = GRID - pad * 2;
  const scale = Math.min(avail / Math.max(1, bbox.width), avail / Math.max(1, bbox.height));
  const dw = bbox.width * scale;
  const dh = bbox.height * scale;
  const ox = (GRID - dw) / 2 - bbox.x * scale;
  const oy = (GRID - dh) / 2 - bbox.y * scale;

  ctx.clearRect(0, 0, GRID, GRID);
  ctx.strokeStyle = '#000000';
  ctx.fillStyle = '#000000';
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const s of strokes) {
    if (s.points.length === 0) continue;
    if (s.points.length === 1) {
      ctx.beginPath();
      ctx.arc(s.points[0].x * scale + ox, s.points[0].y * scale + oy, 1.3, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    ctx.beginPath();
    ctx.moveTo(s.points[0].x * scale + ox, s.points[0].y * scale + oy);
    for (let i = 1; i < s.points.length; i++) {
      ctx.lineTo(s.points[i].x * scale + ox, s.points[i].y * scale + oy);
    }
    ctx.stroke();
  }

  const imgData = ctx.getImageData(0, 0, GRID, GRID).data;
  const {vec, norm} = blurAndNormalize24(imgData);
  return {
    vec,
    norm,
    aspect: bbox.width / Math.max(1, bbox.height),
  };
}

function classifyCluster(
  cluster: GlyphCluster,
  lineHeight: number,
  domain: 'text' | 'math'
): {char: string; confidence: number} {
  const geom = classifyClusterGeometric(cluster, lineHeight);
  if (geom && geom.score >= 0.87) {
    return {char: geom.char, confidence: geom.score};
  }

  const templates = buildTemplates();
  const sample = rasterizeClusterTo24(cluster);

  if (!sample || templates.length === 0) {
    if (geom) return {char: geom.char, confidence: geom.score};
    const aspect = cluster.bbox.width / Math.max(1, cluster.bbox.height);
    if (aspect > 1.8) return {char: '-', confidence: 0.45};
    if (aspect < 0.35) return {char: 'l', confidence: 0.45};
    return {char: '?', confidence: 0.25};
  }

  let bestChar = geom?.char ?? '?';
  let bestScore = geom ? geom.score * 0.72 : -1;

  for (const tpl of templates) {
    // Aspect ratio compatibility penalty
    const aspectDiff = Math.abs(Math.log((sample.aspect + 0.15) / (tpl.aspect + 0.15)));
    if (aspectDiff > 1.05) continue;

    let dot = 0;
    for (let i = 0; i < GRID * GRID; i++) {
      dot += sample.vec[i] * tpl.vec[i];
    }
    let sim = dot / (sample.norm * tpl.norm);
    sim -= aspectDiff * 0.18;

    if (domain === 'math' && '+-=()0123456789xyzabcnk'.includes(tpl.char)) {
      sim += 0.03;
    }
    if (geom && geom.char.toLowerCase() === tpl.char.toLowerCase()) {
      sim += 0.08;
    }

    if (sim > bestScore) {
      bestScore = sim;
      bestChar = tpl.char;
    }
  }

  return {
    char: bestChar,
    confidence: Math.max(0.2, Math.min(0.96, Number(bestScore.toFixed(2)))),
  };
}

function postProcessWord(word: string, domain: 'text' | 'math'): string {
  if (domain === 'math') {
    return word
      .replace(/\bpi\b/gi, '\\pi')
      .replace(/\btheta\b/gi, '\\theta')
      .replace(/\balpha\b/gi, '\\alpha')
      .replace(/\bbeta\b/gi, '\\beta')
      .replace(/\bsqrt\b/gi, '\\sqrt')
      .replace(/<=/g, '\\le')
      .replace(/>=/g, '\\ge')
      .replace(/!=/g, '\\neq');
  }
  // Contextual disambiguation between digit '1' and letter 'l'/'I' inside text words
  if (/[a-zA-Z]/.test(word)) {
    return word
      .replace(/([a-zA-Z])0([a-zA-Z])/g, '$1o$2')
      .replace(/([a-z])1([a-z])/g, '$1l$2');
  }
  return word;
}

/**
 * Instant, 100% offline on-device handwriting-to-text & math recognition.
 */
export function recognizeStrokesLocally(
  strokes: InkStroke[],
  domain: 'text' | 'math'
): HwrRecognitionOutput {
  if (strokes.length === 0) {
    return {text: '', confidence: 0, glyphCount: 0, lineCount: 0};
  }

  const lines = segmentStrokesIntoLines(strokes);
  const outputLines: string[] = [];
  let confSum = 0;
  let glyphCount = 0;

  for (const line of lines) {
    const clusters = line.clusters;
    if (clusters.length === 0) continue;

    // Compute horizontal gaps to identify word boundaries
    const gaps: number[] = [];
    for (let i = 1; i < clusters.length; i++) {
      const gap =
        clusters[i].bbox.x -
        (clusters[i - 1].bbox.x + clusters[i - 1].bbox.width);
      if (gap > 0) gaps.push(gap);
    }
    const sortedGaps = [...gaps].sort((a, b) => a - b);
    const medGap =
      sortedGaps.length > 0
        ? sortedGaps[Math.floor(sortedGaps.length / 2)]
        : line.lineHeight * 0.18;
    const spaceThreshold = Math.max(line.lineHeight * 0.38, medGap * 2.1, 14);

    let lineTokens: string[] = [];
    let currentWord = '';

    for (let i = 0; i < clusters.length; i++) {
      const cluster = clusters[i];
      if (i > 0) {
        const prev = clusters[i - 1];
        const gap = cluster.bbox.x - (prev.bbox.x + prev.bbox.width);
        if (gap > spaceThreshold && currentWord) {
          lineTokens.push(postProcessWord(currentWord, domain));
          currentWord = '';
        }
      }

      const pred = classifyCluster(cluster, line.lineHeight, domain);
      confSum += pred.confidence;
      glyphCount++;

      // Detect math superscripts (smaller glyph sitting high above previous glyph)
      if (domain === 'math' && i > 0 && currentWord.length > 0) {
        const prev = clusters[i - 1];
        const isSmallHigh =
          cluster.bbox.y + cluster.bbox.height <
            prev.bbox.y + prev.bbox.height * 0.55 &&
          cluster.bbox.height < prev.bbox.height * 0.72;
        if (isSmallHigh && /^[0-9a-zA-Z+-]$/.test(pred.char)) {
          currentWord += `^${pred.char}`;
          continue;
        }
      }

      currentWord += pred.char;
    }

    if (currentWord) {
      lineTokens.push(postProcessWord(currentWord, domain));
    }
    outputLines.push(lineTokens.join(' '));
  }

  return {
    text: outputLines.join('\n').trim(),
    confidence:
      glyphCount > 0 ? Number((confSum / glyphCount).toFixed(2)) : 0,
    glyphCount,
    lineCount: lines.length,
  };
}
