import type {
  PaperConfig,
  PaperOrientation,
  PaperSizeId,
  PaperTemplateId,
} from '../types/notebook';

export interface PaperDimensionsSpec {
  id: PaperSizeId;
  label: string;
  mmLabel: string;
  width: number;
  height: number;
}

// Logical pixels at 96 DPI
export const PAPER_SIZES: Record<Exclude<PaperSizeId, 'Custom'>, PaperDimensionsSpec> = {
  A4: {id: 'A4', label: 'A4', mmLabel: '210 × 297 mm', width: 794, height: 1123},
  A5: {id: 'A5', label: 'A5', mmLabel: '148 × 210 mm', width: 559, height: 794},
  A3: {id: 'A3', label: 'A3', mmLabel: '297 × 420 mm', width: 1123, height: 1587},
  Letter: {id: 'Letter', label: 'US Letter', mmLabel: '8.5 × 11 in', width: 816, height: 1056},
  Legal: {id: 'Legal', label: 'US Legal', mmLabel: '8.5 × 14 in', width: 816, height: 1344},
  B5: {id: 'B5', label: 'JIS B5', mmLabel: '182 × 257 mm', width: 688, height: 971},
};

export const PAPER_TEMPLATES: Array<{
  id: PaperTemplateId;
  label: string;
  description: string;
}> = [
  {id: 'blank', label: 'Blank', description: 'Unlined archival surface'},
  {id: 'ruled', label: 'Ruled', description: 'Wide horizontal lines with margin'},
  {id: 'college-ruled', label: 'College Ruled', description: 'Narrow academic note lines'},
  {id: 'grid', label: 'Square Grid', description: 'Cartesian 5mm square mesh'},
  {id: 'dotted', label: 'Dot Grid', description: 'Minimal bullet & diagram dots'},
  {id: 'isometric', label: 'Isometric', description: '30°/60° 3D technical projection'},
  {id: 'engineering', label: 'Engineering Pad', description: 'Major/minor 10×10 lab grid'},
  {id: 'coordinate', label: 'Coordinate Plane', description: 'Centered axes & tick marks'},
  {id: 'music', label: 'Music Staff', description: 'Five-line musical staves'},
];

export function resolvePaperDimensions(
  sizeId: PaperSizeId,
  orientation: PaperOrientation,
  customW = 794,
  customH = 1123
): {width: number; height: number} {
  const base =
    sizeId === 'Custom'
      ? {width: Math.max(300, customW), height: Math.max(300, customH)}
      : PAPER_SIZES[sizeId];
  if (orientation === 'landscape') {
    return {
      width: Math.max(base.width, base.height),
      height: Math.min(base.width, base.height),
    };
  }
  return {
    width: Math.min(base.width, base.height),
    height: Math.max(base.width, base.height),
  };
}

export function createDefaultPaperConfig(
  templateId: PaperTemplateId = 'grid',
  sizeId: PaperSizeId = 'A4',
  orientation: PaperOrientation = 'portrait'
): PaperConfig {
  const {width, height} = resolvePaperDimensions(sizeId, orientation);
  return {
    sizeId,
    orientation,
    width,
    height,
    templateId,
    backgroundColor: '#FFFFFF',
    gridColor: '#CBD5E1',
    gridSpacing: templateId === 'college-ruled' ? 24 : templateId === 'ruled' ? 32 : 28,
    gridOpacity: 0.75,
    lineThickness: 1,
    showMargins: templateId === 'ruled' || templateId === 'college-ruled' || templateId === 'engineering',
    marginLeft: 72,
    marginTop: 64,
    marginColor: '#FCA5A5',
  };
}

/**
 * Renders a paper template onto a Canvas 2D context in document coordinates.
 * Adapts neutral white paper subtly when `adaptDarkMode` is enabled without altering stored data.
 */
export function renderPaperBackground(
  ctx: CanvasRenderingContext2D,
  config: PaperConfig,
  width: number,
  height: number,
  offsetX = 0,
  offsetY = 0,
  adaptDarkMode = false,
  themePaperColors?: {paperBg: string; paperGrid: string; paperMargin: string}
): void {
  const isDefaultWhite =
    config.backgroundColor.toUpperCase() === '#FFFFFF' ||
    config.backgroundColor.toUpperCase() === '#F8FAFC';
  const bg =
    isDefaultWhite && themePaperColors
      ? themePaperColors.paperBg
      : adaptDarkMode && isDefaultWhite
        ? '#111827'
        : config.backgroundColor;
  const gridCol =
    isDefaultWhite && themePaperColors
      ? themePaperColors.paperGrid
      : adaptDarkMode && isDefaultWhite
        ? '#334155'
        : config.gridColor;
  const marginCol =
    isDefaultWhite && themePaperColors
      ? themePaperColors.paperMargin
      : adaptDarkMode && isDefaultWhite
        ? '#7F1D1D'
        : config.marginColor;

  ctx.save();
  ctx.fillStyle = bg;
  ctx.fillRect(offsetX, offsetY, width, height);

  if (config.templateId === 'blank') {
    ctx.restore();
    return;
  }

  const spacing = Math.max(10, config.gridSpacing);
  ctx.globalAlpha = Math.max(0.08, Math.min(1, config.gridOpacity));
  ctx.strokeStyle = gridCol;
  ctx.fillStyle = gridCol;
  ctx.lineWidth = config.lineThickness;

  const startX = offsetX;
  const endX = offsetX + width;
  const startY = offsetY;
  const endY = offsetY + height;

  switch (config.templateId) {
    case 'ruled':
    case 'college-ruled': {
      const firstLineY =
        Math.ceil((startY + config.marginTop) / spacing) * spacing;
      ctx.beginPath();
      for (let y = firstLineY; y < endY; y += spacing) {
        ctx.moveTo(startX, y);
        ctx.lineTo(endX, y);
      }
      ctx.stroke();
      break;
    }

    case 'grid': {
      const firstX = Math.floor(startX / spacing) * spacing;
      const firstY = Math.floor(startY / spacing) * spacing;
      ctx.beginPath();
      for (let x = firstX; x <= endX; x += spacing) {
        ctx.moveTo(x, startY);
        ctx.lineTo(x, endY);
      }
      for (let y = firstY; y <= endY; y += spacing) {
        ctx.moveTo(startX, y);
        ctx.lineTo(endX, y);
      }
      ctx.stroke();
      break;
    }

    case 'engineering': {
      const minor = Math.max(8, spacing / 2);
      const major = minor * 5;
      // Minor lines
      ctx.globalAlpha = Math.max(0.05, config.gridOpacity * 0.45);
      ctx.lineWidth = config.lineThickness * 0.7;
      ctx.beginPath();
      for (let x = Math.floor(startX / minor) * minor; x <= endX; x += minor) {
        ctx.moveTo(x, startY);
        ctx.lineTo(x, endY);
      }
      for (let y = Math.floor(startY / minor) * minor; y <= endY; y += minor) {
        ctx.moveTo(startX, y);
        ctx.lineTo(endX, y);
      }
      ctx.stroke();

      // Major lines
      ctx.globalAlpha = Math.max(0.15, config.gridOpacity * 0.9);
      ctx.lineWidth = config.lineThickness * 1.15;
      ctx.beginPath();
      for (let x = Math.floor(startX / major) * major; x <= endX; x += major) {
        ctx.moveTo(x, startY);
        ctx.lineTo(x, endY);
      }
      for (let y = Math.floor(startY / major) * major; y <= endY; y += major) {
        ctx.moveTo(startX, y);
        ctx.lineTo(endX, y);
      }
      ctx.stroke();
      break;
    }

    case 'dotted': {
      const firstX = Math.floor(startX / spacing) * spacing;
      const firstY = Math.floor(startY / spacing) * spacing;
      const r = Math.max(1, config.lineThickness * 1.15);
      for (let x = firstX; x <= endX; x += spacing) {
        for (let y = firstY; y <= endY; y += spacing) {
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      break;
    }

    case 'isometric': {
      const stepY = spacing;
      const dx = stepY * Math.sqrt(3);
      ctx.beginPath();
      // Vertical lines
      for (let x = Math.floor(startX / (dx / 2)) * (dx / 2); x <= endX; x += dx / 2) {
        ctx.moveTo(x, startY);
        ctx.lineTo(x, endY);
      }
      // +30 deg and -30 deg diagonals
      const slope = 1 / Math.sqrt(3);
      const span = width + height;
      for (let y = startY - span; y <= endY + span; y += stepY) {
        ctx.moveTo(startX, y);
        ctx.lineTo(endX, y + width * slope);
        ctx.moveTo(startX, y);
        ctx.lineTo(endX, y - width * slope);
      }
      ctx.stroke();
      break;
    }

    case 'coordinate': {
      const firstX = Math.floor(startX / spacing) * spacing;
      const firstY = Math.floor(startY / spacing) * spacing;
      ctx.globalAlpha = Math.max(0.08, config.gridOpacity * 0.55);
      ctx.beginPath();
      for (let x = firstX; x <= endX; x += spacing) {
        ctx.moveTo(x, startY);
        ctx.lineTo(x, endY);
      }
      for (let y = firstY; y <= endY; y += spacing) {
        ctx.moveTo(startX, y);
        ctx.lineTo(endX, y);
      }
      ctx.stroke();

      // Primary Cartesian Axes at center
      const cx = Math.round((startX + width / 2) / spacing) * spacing;
      const cy = Math.round((startY + height / 2) / spacing) * spacing;
      ctx.globalAlpha = Math.min(1, config.gridOpacity + 0.25);
      ctx.strokeStyle = adaptDarkMode && isDefaultWhite ? '#94A3B8' : '#475569';
      ctx.lineWidth = config.lineThickness * 1.6;
      ctx.beginPath();
      ctx.moveTo(startX, cy);
      ctx.lineTo(endX, cy);
      ctx.moveTo(cx, startY);
      ctx.lineTo(cx, endY);
      ctx.stroke();
      break;
    }

    case 'music': {
      const staffLineGap = 8;
      const staffGroupGap = spacing * 2.6;
      ctx.beginPath();
      for (
        let y = startY + config.marginTop;
        y < endY - staffLineGap * 5;
        y += staffGroupGap
      ) {
        for (let line = 0; line < 5; line++) {
          const ly = y + line * staffLineGap;
          ctx.moveTo(startX + 40, ly);
          ctx.lineTo(endX - 40, ly);
        }
      }
      ctx.stroke();
      break;
    }
  }

  // Optional left/top margin guides
  if (config.showMargins && config.templateId !== 'coordinate') {
    ctx.globalAlpha = 0.7;
    ctx.strokeStyle = marginCol;
    ctx.lineWidth = Math.max(1, config.lineThickness * 1.1);
    ctx.beginPath();
    ctx.moveTo(offsetX + config.marginLeft, startY);
    ctx.lineTo(offsetX + config.marginLeft, endY);
    ctx.stroke();
  }

  ctx.restore();
}
