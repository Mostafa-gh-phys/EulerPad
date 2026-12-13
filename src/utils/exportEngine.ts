import {jsPDF} from 'jspdf';
import * as pdfjsLib from 'pdfjs-dist';
import type {
  CanvasObject,
  InkStroke,
  NotebookDocument,
  NotebookPage,
  PlotObject,
  ShapeObject,
} from '../types/notebook';
import {computeStrokeWidth} from '../engine/inkMath';
import {
  sampleCartesianFunction,
  sampleParametricFunction,
  samplePolarFunction,
} from '../engine/mathEval';
import {createDefaultPaperConfig, renderPaperBackground} from './paperTemplates';

// Configure PDF.js worker locally using Vite module asset URL (works offline!)
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url
).toString();

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Draws a single InkStroke cleanly onto any Canvas 2D context.
 */
export function drawStrokeToContext(
  ctx: CanvasRenderingContext2D,
  stroke: InkStroke
): void {
  const pts = stroke.points;
  if (pts.length === 0) return;

  ctx.save();
  ctx.globalAlpha = stroke.tool === 'highlighter' ? Math.min(0.45, stroke.opacity) : stroke.opacity;
  ctx.strokeStyle = stroke.color;
  ctx.fillStyle = stroke.color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (stroke.lineStyle === 'dashed') {
    ctx.setLineDash([stroke.baseWidth * 3.5, stroke.baseWidth * 2.5]);
  } else if (stroke.lineStyle === 'dotted') {
    ctx.setLineDash([stroke.baseWidth * 0.5, stroke.baseWidth * 2.5]);
  }

  if (pts.length === 1) {
    const r = computeStrokeWidth(stroke.baseWidth, stroke.tool, pts[0]) / 2;
    ctx.beginPath();
    ctx.arc(pts[0].x, pts[0].y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  // Variable-width quadratic smoothed segments
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const midX = (p0.x + p1.x) / 2;
    const midY = (p0.y + p1.y) / 2;
    const prevMidX = i === 0 ? p0.x : (pts[i - 1].x + p0.x) / 2;
    const prevMidY = i === 0 ? p0.y : (pts[i - 1].y + p0.y) / 2;

    const w = computeStrokeWidth(stroke.baseWidth, stroke.tool, p0);
    ctx.lineWidth = stroke.tool === 'pencil' ? w * 0.92 : w;
    ctx.beginPath();
    ctx.moveTo(prevMidX, prevMidY);
    ctx.quadraticCurveTo(p0.x, p0.y, midX, midY);
    ctx.stroke();
  }

  ctx.restore();
}

function drawShapeToContext(
  ctx: CanvasRenderingContext2D,
  shape: ShapeObject
): void {
  ctx.save();
  ctx.globalAlpha = shape.opacity;
  ctx.strokeStyle = shape.strokeColor;
  ctx.lineWidth = shape.strokeWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (shape.lineStyle === 'dashed') ctx.setLineDash([8, 6]);
  if (shape.lineStyle === 'dotted') ctx.setLineDash([2, 5]);

  const cx = shape.x + shape.width / 2;
  const cy = shape.y + shape.height / 2;
  ctx.translate(cx, cy);
  ctx.rotate((shape.rotation * Math.PI) / 180);
  ctx.translate(-cx, -cy);

  switch (shape.shapeKind) {
    case 'rectangle':
      ctx.strokeRect(shape.x, shape.y, shape.width, shape.height);
      break;
    case 'circle':
    case 'ellipse':
      ctx.beginPath();
      ctx.ellipse(cx, cy, shape.width / 2, shape.height / 2, 0, 0, Math.PI * 2);
      ctx.stroke();
      break;
    case 'line':
    case 'arrow': {
      const p0 = shape.points[0] ?? {x: 0, y: shape.height / 2};
      const p1 = shape.points[1] ?? {x: shape.width, y: shape.height / 2};
      const x0 = shape.x + p0.x;
      const y0 = shape.y + p0.y;
      const x1 = shape.x + p1.x;
      const y1 = shape.y + p1.y;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      if (shape.shapeKind === 'arrow') {
        const angle = Math.atan2(y1 - y0, x1 - x0);
        const head = Math.max(10, shape.strokeWidth * 4);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x1 - head * Math.cos(angle - Math.PI / 6), y1 - head * Math.sin(angle - Math.PI / 6));
        ctx.moveTo(x1, y1);
        ctx.lineTo(x1 - head * Math.cos(angle + Math.PI / 6), y1 - head * Math.sin(angle + Math.PI / 6));
        ctx.stroke();
      }
      break;
    }
    case 'triangle':
    case 'polygon': {
      if (shape.points.length >= 3) {
        ctx.beginPath();
        ctx.moveTo(shape.x + shape.points[0].x, shape.y + shape.points[0].y);
        for (let i = 1; i < shape.points.length; i++) {
          ctx.lineTo(shape.x + shape.points[i].x, shape.y + shape.points[i].y);
        }
        ctx.closePath();
        ctx.stroke();
      }
      break;
    }
    case 'axes': {
      ctx.beginPath();
      ctx.moveTo(shape.x, cy);
      ctx.lineTo(shape.x + shape.width, cy);
      ctx.moveTo(cx, shape.y);
      ctx.lineTo(cx, shape.y + shape.height);
      ctx.stroke();
      break;
    }
  }
  ctx.restore();
}

function drawPlotToContext(ctx: CanvasRenderingContext2D, plot: PlotObject): void {
  ctx.save();
  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1;
  ctx.fillRect(plot.x, plot.y, plot.width, plot.height);
  ctx.strokeRect(plot.x, plot.y, plot.width, plot.height);

  const pad = 32;
  const pw = plot.width - pad * 2;
  const ph = plot.height - pad * 2;
  const mapX = (vx: number) =>
    plot.x + pad + ((vx - plot.xMin) / (plot.xMax - plot.xMin)) * pw;
  const mapY = (vy: number) =>
    plot.y + pad + ph - ((vy - plot.yMin) / (plot.yMax - plot.yMin)) * ph;

  ctx.beginPath();
  ctx.rect(plot.x + pad, plot.y + pad, pw, ph);
  ctx.clip();

  if (plot.showAxes) {
    ctx.strokeStyle = '#64748B';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    if (plot.yMin <= 0 && plot.yMax >= 0) {
      const y0 = mapY(0);
      ctx.moveTo(plot.x + pad, y0);
      ctx.lineTo(plot.x + pad + pw, y0);
    }
    if (plot.xMin <= 0 && plot.xMax >= 0) {
      const x0 = mapX(0);
      ctx.moveTo(x0, plot.y + pad);
      ctx.lineTo(x0, plot.y + pad + ph);
    }
    ctx.stroke();
  }

  for (const fn of plot.functions) {
    if (!fn.visible) continue;
    try {
      const pts =
        plot.system === 'polar'
          ? samplePolarFunction(fn.expression, plot.tMin, plot.tMax, 280)
          : plot.system === 'parametric'
            ? sampleParametricFunction(
                fn.expression,
                fn.expressionY || 't',
                plot.tMin,
                plot.tMax,
                280
              )
            : sampleCartesianFunction(fn.expression, plot.xMin, plot.xMax, 280);
      ctx.strokeStyle = fn.color;
      ctx.lineWidth = fn.strokeWidth;
      ctx.beginPath();
      let started = false;
      for (const p of pts) {
        if (!p) {
          started = false;
          continue;
        }
        const sx = mapX(p.x);
        const sy = mapY(p.y);
        if (!started) {
          ctx.moveTo(sx, sy);
          started = true;
        } else {
          ctx.lineTo(sx, sy);
        }
      }
      ctx.stroke();
    } catch {
      // Skip invalid expression during export
    }
  }
  ctx.restore();
}

async function renderPageToCanvas(
  page: NotebookPage,
  scale = 2
): Promise<HTMLCanvasElement> {
  const {width, height} = page.paperConfig;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);

  renderPaperBackground(ctx, page.paperConfig, width, height, 0, 0, false);

  if (page.pdfBackgroundDataUrl) {
    await new Promise<void>((resolve) => {
      const img = new Image();
      img.onload = () => {
        ctx.drawImage(img, 0, 0, width, height);
        resolve();
      };
      img.onerror = () => resolve();
      img.src = page.pdfBackgroundDataUrl!;
    });
  }

  for (const stroke of page.strokes) {
    drawStrokeToContext(ctx, stroke);
  }

  for (const obj of page.objects) {
    if (obj.type === 'shape') {
      drawShapeToContext(ctx, obj);
    } else if (obj.type === 'plot') {
      drawPlotToContext(ctx, obj);
    } else if (obj.type === 'text') {
      ctx.save();
      ctx.fillStyle = obj.color;
      ctx.font = `${obj.fontWeight} ${obj.fontSize}px ${obj.fontFamily}, sans-serif`;
      const lines = obj.text.split('\n');
      lines.forEach((line, idx) => {
        ctx.fillText(line, obj.x + 8, obj.y + obj.fontSize * (idx + 1) * 1.25);
      });
      ctx.restore();
    } else if (obj.type === 'latex') {
      ctx.save();
      ctx.fillStyle = obj.color;
      ctx.font = `italic 500 ${Math.round(obj.fontSize * 0.85)}px "JetBrains Mono", serif`;
      ctx.fillText(obj.latex, obj.x + 8, obj.y + obj.fontSize + 10);
      ctx.restore();
    } else if (obj.type === 'image') {
      await new Promise<void>((resolve) => {
        const img = new Image();
        img.onload = () => {
          ctx.drawImage(img, obj.x, obj.y, obj.width, obj.height);
          resolve();
        };
        img.onerror = () => resolve();
        img.src = obj.dataUrl;
      });
    }
  }

  return canvas;
}

export async function exportPageAsPNG(
  notebook: NotebookDocument,
  page: NotebookPage
): Promise<void> {
  const canvas = await renderPageToCanvas(page, 2);
  canvas.toBlob((blob) => {
    if (blob) {
      downloadBlob(blob, `${notebook.title.replace(/[^a-z0-9_-]+/gi, '_')}_p${page.index + 1}.png`);
    }
  }, 'image/png');
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function exportPageAsSVG(
  notebook: NotebookDocument,
  page: NotebookPage
): void {
  const {width, height, backgroundColor} = page.paperConfig;
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<rect width="${width}" height="${height}" fill="${escapeXml(backgroundColor)}" />`,
  ];

  for (const stroke of page.strokes) {
    if (stroke.points.length === 0) continue;
    const d = stroke.points
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
      .join(' ');
    parts.push(
      `<path d="${d}" fill="none" stroke="${escapeXml(stroke.color)}" stroke-width="${stroke.baseWidth}" stroke-opacity="${stroke.tool === 'highlighter' ? 0.35 : stroke.opacity}" stroke-linecap="round" stroke-linejoin="round" />`
    );
  }

  for (const obj of page.objects) {
    if (obj.type === 'shape') {
      if (obj.shapeKind === 'rectangle') {
        parts.push(
          `<rect x="${obj.x}" y="${obj.y}" width="${obj.width}" height="${obj.height}" fill="none" stroke="${escapeXml(obj.strokeColor)}" stroke-width="${obj.strokeWidth}" />`
        );
      } else if (obj.shapeKind === 'circle' || obj.shapeKind === 'ellipse') {
        parts.push(
          `<ellipse cx="${obj.x + obj.width / 2}" cy="${obj.y + obj.height / 2}" rx="${obj.width / 2}" ry="${obj.height / 2}" fill="none" stroke="${escapeXml(obj.strokeColor)}" stroke-width="${obj.strokeWidth}" />`
        );
      } else if (obj.points.length >= 2) {
        const pts = obj.points.map((p) => `${obj.x + p.x},${obj.y + p.y}`).join(' ');
        parts.push(
          `<polyline points="${pts}" fill="none" stroke="${escapeXml(obj.strokeColor)}" stroke-width="${obj.strokeWidth}" stroke-linecap="round" />`
        );
      }
    } else if (obj.type === 'text') {
      parts.push(
        `<text x="${obj.x + 6}" y="${obj.y + obj.fontSize + 6}" fill="${escapeXml(obj.color)}" font-size="${obj.fontSize}" font-family="${escapeXml(obj.fontFamily)}">${escapeXml(obj.text)}</text>`
      );
    } else if (obj.type === 'latex') {
      parts.push(
        `<text x="${obj.x + 6}" y="${obj.y + obj.fontSize + 6}" fill="${escapeXml(obj.color)}" font-size="${obj.fontSize}" font-family="monospace">${escapeXml(obj.latex)}</text>`
      );
    }
  }

  parts.push('</svg>');
  const blob = new Blob([parts.join('\n')], {type: 'image/svg+xml;charset=utf-8'});
  downloadBlob(blob, `${notebook.title.replace(/[^a-z0-9_-]+/gi, '_')}_p${page.index + 1}.svg`);
}

export async function exportNotebookAsPDF(
  notebook: NotebookDocument
): Promise<void> {
  const first = notebook.pages[0];
  if (!first) return;
  const doc = new jsPDF({
    orientation:
      first.paperConfig.width > first.paperConfig.height ? 'landscape' : 'portrait',
    unit: 'pt',
    format: [first.paperConfig.width * 0.75, first.paperConfig.height * 0.75],
  });

  for (let i = 0; i < notebook.pages.length; i++) {
    const p = notebook.pages[i];
    const wPt = p.paperConfig.width * 0.75;
    const hPt = p.paperConfig.height * 0.75;
    if (i > 0) {
      doc.addPage([wPt, hPt], wPt > hPt ? 'landscape' : 'portrait');
    }
    const canvas = await renderPageToCanvas(p, 2);
    const dataUrl = canvas.toDataURL('image/png');
    doc.addImage(dataUrl, 'PNG', 0, 0, wPt, hPt);

    // Embed searchable invisible/vector text layer for typed text & LaTeX
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    for (const obj of p.objects) {
      if (obj.type === 'text') {
        doc.text(obj.text, obj.x * 0.75, (obj.y + obj.fontSize) * 0.75, {
          renderingMode: 'invisible',
        });
      } else if (obj.type === 'latex') {
        doc.text(obj.latex, obj.x * 0.75, (obj.y + obj.fontSize) * 0.75, {
          renderingMode: 'invisible',
        });
      }
    }
  }

  doc.save(`${notebook.title.replace(/[^a-z0-9_-]+/gi, '_')}.pdf`);
}

export async function importPdfAsPages(file: File): Promise<NotebookPage[]> {
  const buffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({data: buffer}).promise;
  const pages: NotebookPage[] = [];

  try {
    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      const pdfPage = await pdf.getPage(pageNum);
      try {
        const viewport = pdfPage.getViewport({scale: 1.5});
        const canvas = document.createElement('canvas');
        canvas.width = Math.min(2800, Math.round(viewport.width));
        canvas.height = Math.min(3600, Math.round(viewport.height));
        const ctx = canvas.getContext('2d');
        if (ctx) {
          await pdfPage.render({canvasContext: ctx, viewport, canvas}).promise;
          const dataUrl = canvas.toDataURL('image/png');
          const paper = createDefaultPaperConfig(
            'blank',
            'Custom',
            viewport.width > viewport.height ? 'landscape' : 'portrait'
          );
          paper.width = Math.round(viewport.width / 1.5);
          paper.height = Math.round(viewport.height / 1.5);

          pages.push({
            id: `page_pdf_${Date.now()}_${pageNum}`,
            index: pageNum - 1,
            paperConfig: paper,
            strokes: [],
            objects: [],
            pdfBackgroundDataUrl: dataUrl,
            bookmarkLabel: `PDF Page ${pageNum}`,
          });
        }
        canvas.width = 0;
        canvas.height = 0;
      } finally {
        pdfPage.cleanup();
      }
    }
  } finally {
    await pdf.cleanup();
    const destroyable = pdf as unknown as {destroy?: () => Promise<void>};
    if (typeof destroyable.destroy === 'function') {
      await destroyable.destroy();
    }
  }

  return pages;
}

export function exportNotebookNativeJson(notebook: NotebookDocument): void {
  const payload = {
    format: 'eulerpad-notebook-v1',
    exportedAt: new Date().toISOString(),
    notebook,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json',
  });
  downloadBlob(blob, `${notebook.title.replace(/[^a-z0-9_-]+/gi, '_')}.eulerpad.json`);
}

export function exportLibraryBackupJson(notebooks: NotebookDocument[]): void {
  const payload = {
    format: 'eulerpad-library-v1',
    exportedAt: new Date().toISOString(),
    notebooks,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json',
  });
  downloadBlob(blob, `EulerPad_Library_Backup_${new Date().toISOString().slice(0, 10)}.eulerpad.json`);
}

export function serializeObjectClone(obj: CanvasObject, dx = 24, dy = 24): CanvasObject {
  return {
    ...JSON.parse(JSON.stringify(obj)),
    id: `obj_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    x: obj.x + dx,
    y: obj.y + dy,
  };
}
