export type ThemeMode =
  | 'light'
  | 'dark'
  | 'system'
  | 'day-paper'
  | 'day-sepia'
  | 'day-sage'
  | 'night-midnight'
  | 'night-nord'
  | 'night-obsidian';

export type MeasurementUnit = 'px' | 'mm' | 'cm' | 'pt';

export type DeviceInputMode = 'pc' | 'tablet';

export type PenToolType = 'fountain' | 'ballpoint' | 'pencil' | 'marker' | 'highlighter';

export type ActiveTool =
  | 'pen'
  | 'highlighter'
  | 'eraser'
  | 'lasso'
  | 'shape'
  | 'pan'
  | 'text'
  | 'latex'
  | 'plot';

export type EraserMode = 'stroke' | 'pixel' | 'object';

export type LineStyle = 'solid' | 'dashed' | 'dotted';

export type PressureCurvePreset = 'linear' | 'soft' | 'firm' | 's-curve';

export type PaperSizeId = 'A4' | 'A5' | 'A3' | 'Letter' | 'Legal' | 'B5' | 'Custom';

export type PaperOrientation = 'portrait' | 'landscape';

export type PaperTemplateId =
  | 'blank'
  | 'ruled'
  | 'college-ruled'
  | 'grid'
  | 'dotted'
  | 'isometric'
  | 'engineering'
  | 'coordinate'
  | 'music'
  | 'custom';

export interface PaperConfig {
  sizeId: PaperSizeId;
  orientation: PaperOrientation;
  width: number; // Logical px at 96dpi (e.g., A4 = 794 x 1123)
  height: number;
  templateId: PaperTemplateId;
  backgroundColor: string;
  gridColor: string;
  gridSpacing: number;
  gridOpacity: number;
  lineThickness: number;
  showMargins: boolean;
  marginLeft: number;
  marginTop: number;
  marginColor: string;
  customTemplateName?: string;
}

export interface InkPoint {
  x: number;
  y: number;
  pressure: number; // 0.0 - 1.0
  tiltX: number; // -90 to 90 degrees
  tiltY: number; // -90 to 90 degrees
  twist: number; // 0 - 359 degrees
  t: number; // timestamp ms
}

export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface InkStroke {
  id: string;
  tool: PenToolType;
  color: string;
  baseWidth: number;
  opacity: number;
  lineStyle: LineStyle;
  points: InkPoint[];
  bbox: BoundingBox;
  groupId?: string;
  createdAt: number;
}

export type LatexRenderStyle = 'typeset' | 'handwritten' | 'serif' | 'sans';

export interface LatexObject {
  id: string;
  type: 'latex';
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  latex: string;
  displayMode: boolean;
  renderStyle: LatexRenderStyle;
  fontSize: number;
  color: string;
  sourceStrokeIds?: string[];
  groupId?: string;
}

export interface TextObject {
  id: string;
  type: 'text';
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  text: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: '400' | '500' | '600' | '700';
  align: 'left' | 'center' | 'right';
  lineHeight: number;
  color: string;
  sourceStrokeIds?: string[];
  groupId?: string;
}

export type ShapeKind =
  | 'line'
  | 'arrow'
  | 'rectangle'
  | 'circle'
  | 'ellipse'
  | 'triangle'
  | 'polygon'
  | 'axes';

export interface ShapeObject {
  id: string;
  type: 'shape';
  shapeKind: ShapeKind;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  points: Array<{x: number; y: number}>; // Normalized or local coordinates relative to x,y
  strokeColor: string;
  fillColor: string;
  strokeWidth: number;
  lineStyle: LineStyle;
  opacity: number;
  groupId?: string;
}

export type PlotCoordinateSystem = 'cartesian' | 'polar' | 'parametric';

export interface PlotFunctionDef {
  id: string;
  label: string;
  expression: string; // For cartesian: f(x), polar: r(theta), parametric: x(t)
  expressionY?: string; // For parametric: y(t)
  color: string;
  strokeWidth: number;
  visible: boolean;
}

export interface PlotPointMarker {
  id: string;
  x: number;
  y: number;
  label: string;
}

export interface PlotObject {
  id: string;
  type: 'plot';
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  system: PlotCoordinateSystem;
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  tMin: number;
  tMax: number;
  titleLatex: string;
  xLabelLatex: string;
  yLabelLatex: string;
  showGrid: boolean;
  showAxes: boolean;
  tangentAtX: number | null;
  functions: PlotFunctionDef[];
  markers: PlotPointMarker[];
  groupId?: string;
}

export interface ImageObject {
  id: string;
  type: 'image';
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  dataUrl: string;
  alt: string;
  groupId?: string;
}

export type CanvasObject =
  | LatexObject
  | TextObject
  | ShapeObject
  | PlotObject
  | ImageObject;

export interface NotebookPage {
  id: string;
  index: number;
  paperConfig: PaperConfig;
  strokes: InkStroke[];
  objects: CanvasObject[];
  pdfBackgroundDataUrl?: string;
  bookmarkLabel?: string;
}

export type NotebookMode = 'paged' | 'infinite';

export interface NotebookDocument {
  id: string;
  folderId: string | null;
  title: string;
  tags: string[];
  favorite: boolean;
  mode: NotebookMode;
  paperConfig: PaperConfig;
  pages: NotebookPage[];
  createdAt: number;
  updatedAt: number;
}

export interface FolderItem {
  id: string;
  name: string;
  parentId: string | null;
  createdAt: number;
}

export type StylusButtonAction =
  | 'eraser'
  | 'lasso'
  | 'pan'
  | 'undo'
  | 'none';

export interface StylusSettings {
  penOnlyMode: boolean;
  palmRejection: boolean;
  touchNavigation: boolean;
  pressureCurve: PressureCurvePreset;
  stabilization: number; // 0.0 - 0.9
  holdToShape: boolean;
  barrelButtonAction: StylusButtonAction;
  eraserButtonBehavior: EraserMode;
  toolbarPosition: 'top' | 'left' | 'bottom';
  accentColor: string;
  unit: MeasurementUnit;
  deviceMode: DeviceInputMode;
}

export interface SavedPaperTemplate {
  id: string;
  name: string;
  config: PaperConfig;
  createdAt: number;
}

export interface GeometryToolState {
  rulerVisible: boolean;
  rulerX: number;
  rulerY: number;
  rulerAngleDeg: number;
  rulerLength: number;
  protractorVisible: boolean;
  protractorX: number;
  protractorY: number;
  protractorRadius: number;
  compassVisible: boolean;
  compassX: number;
  compassY: number;
  compassRadius: number;
  snapToGrid: boolean;
  snapToTools: boolean;
}
