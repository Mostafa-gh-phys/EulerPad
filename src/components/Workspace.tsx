import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  ChevronLeft,
  ChevronRight,
  Compass,
  Download,
  Eraser,
  FilePlus,
  FileText,
  Grid,
  Hand,
  Highlighter,
  Image as ImageIcon,
  Laptop,
  Lasso,
  LineChart,
  Pen,
  PenTool,
  Redo2,
  Ruler,
  Shapes,
  Sigma,
  Sliders,
  Tablet,
  Trash2,
  Type,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  ActiveTool,
  EraserMode,
  GeometryToolState,
  ImageObject,
  LatexObject,
  LatexRenderStyle,
  LineStyle,
  NotebookDocument,
  NotebookPage,
  PaperConfig,
  PenToolType,
  PlotObject,
  SavedPaperTemplate,
  ShapeKind,
  StylusSettings,
  TextObject,
  ThemeMode,
} from '../types/notebook';
import {runLocalRecognition} from '../engine/recognitionEngine';
import {getThemeDefinition} from '../utils/themes';
import {formatUnitValue} from '../utils/units';
import {InkCanvas, type LiveStylusTelemetry} from './InkCanvas';
import {LatexEditorModal} from './LatexEditorModal';
import {PlotEditorModal} from './PlotEditorModal';
import {RecognitionModal} from './RecognitionModal';
import {PaperSettingsModal} from './PaperSettingsModal';
import {ThemePicker} from './ThemePicker';
import {ExportModal} from './ExportModal';

interface WorkspaceProps {
  notebook: NotebookDocument;
  darkMode: boolean;
  systemDark: boolean;
  theme: ThemeMode;
  stylusSettings: StylusSettings;
  savedTemplates: SavedPaperTemplate[];
  onThemeChange: (t: ThemeMode) => void;
  onStylusChange: (next: StylusSettings) => void;
  onBack: () => void;
  onSaveNotebook: (nb: NotebookDocument) => void;
  onSaveRecovery: (nb: NotebookDocument) => void;
  onSaveCustomTemplate: (name: string, config: PaperConfig) => void;
  onOpenCalibration: () => void;
}

const INK_SWATCHES = ['#0F172A', '#2563EB', '#0891B2', '#DC2626', '#059669', '#D97706', '#7C3AED'];

function clonePagesForHistory(pages: NotebookPage[]): NotebookPage[] {
  return pages.map((p) => ({
    ...p,
    paperConfig: {...p.paperConfig},
    strokes: JSON.parse(JSON.stringify(p.strokes)),
    objects: JSON.parse(JSON.stringify(p.objects)),
    // Keep pdfBackgroundDataUrl immutable string reference without cloning megabytes
  }));
}

export const Workspace: React.FC<WorkspaceProps> = ({
  notebook,
  darkMode,
  systemDark,
  theme,
  stylusSettings,
  savedTemplates,
  onThemeChange,
  onStylusChange,
  onBack,
  onSaveNotebook,
  onSaveRecovery,
  onSaveCustomTemplate,
  onOpenCalibration,
}) => {
  const [doc, setDoc] = useState<NotebookDocument>(notebook);
  const docRef = useRef<NotebookDocument>(doc);
  docRef.current = doc;

  const [activePageIdx, setActivePageIdx] = useState(0);
  const [sidebarOpen, setSidebarOpen] = useState(
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );
  const [activeTool, setActiveTool] = useState<ActiveTool>('pen');
  const [penType, setPenType] = useState<PenToolType>('fountain');
  const [inkColor, setInkColor] = useState(darkMode ? '#38BDF8' : '#0F172A');
  const [strokeWidth, setStrokeWidth] = useState(2.6);
  const [opacity, setOpacity] = useState(1);
  const [lineStyle, setLineStyle] = useState<LineStyle>('solid');
  const [eraserMode, setEraserMode] = useState<EraserMode>('stroke');
  const [eraserSize, setEraserSize] = useState(16);
  const [shapeToolKind, setShapeToolKind] = useState<ShapeKind>('rectangle');
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({x: 0, y: 0});
  const [telemetry, setTelemetry] = useState<LiveStylusTelemetry | null>(null);
  const [showExportModal, setShowExportModal] = useState(false);

  const [geometryState, setGeometryState] = useState<GeometryToolState>({
    rulerVisible: false,
    rulerX: 120,
    rulerY: 160,
    rulerAngleDeg: 0,
    rulerLength: 360,
    protractorVisible: false,
    protractorX: 280,
    protractorY: 280,
    protractorRadius: 110,
    compassVisible: false,
    compassX: 320,
    compassY: 260,
    compassRadius: 90,
    snapToGrid: false,
    snapToTools: true,
  });

  // Modals
  const [latexModalState, setLatexModalState] = useState<{
    open: boolean;
    editingId: string | null;
  }>({open: false, editingId: null});
  const [plotModalState, setPlotModalState] = useState<{
    open: boolean;
    editingId: string | null;
  }>({open: false, editingId: null});
  const [recognitionState, setRecognitionState] = useState<{
    open: boolean;
    domain: 'text' | 'math';
    strokeIds: string[];
    bbox: {x: number; y: number; width: number; height: number};
  } | null>(null);
  const [showPaperModal, setShowPaperModal] = useState(false);

  // Undo / Redo history stack per workspace session
  const [historyPast, setHistoryPast] = useState<NotebookPage[][]>([]);
  const [historyFuture, setHistoryFuture] = useState<NotebookPage[][]>([]);

  const imageInputRef = useRef<HTMLInputElement>(null);
  const activePage = doc.pages[activePageIdx] ?? doc.pages[0];

  // Debounced autosave & crash recovery snapshot (750ms reduces DB contention)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      onSaveNotebook(doc);
      onSaveRecovery(doc);
    }, 750);
    return () => window.clearTimeout(timer);
  }, [doc, onSaveNotebook, onSaveRecovery]);

  const handleUpdatePage = useCallback(
    (updater: (prev: NotebookPage) => NotebookPage, recordHistory = true) => {
      const currentDoc = docRef.current;
      if (recordHistory) {
        const snapshot = clonePagesForHistory(currentDoc.pages);
        setHistoryPast((past) => [...past.slice(-24), snapshot]);
        setHistoryFuture([]);
      }
      const nextPages = currentDoc.pages.map((p, idx) =>
        idx === activePageIdx ? updater(p) : p
      );
      const nextDoc: NotebookDocument = {
        ...currentDoc,
        pages: nextPages,
        updatedAt: Date.now(),
      };
      docRef.current = nextDoc;
      setDoc(nextDoc);
    },
    [activePageIdx]
  );

  const handleUndo = useCallback(() => {
    setHistoryPast((past) => {
      if (past.length === 0) return past;
      const previous = past[past.length - 1];
      const currentSnap = clonePagesForHistory(docRef.current.pages);
      setHistoryFuture((fut) => [currentSnap, ...fut.slice(0, 24)]);
      const nextDoc = {
        ...docRef.current,
        pages: previous,
        updatedAt: Date.now(),
      };
      docRef.current = nextDoc;
      setDoc(nextDoc);
      return past.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setHistoryFuture((fut) => {
      if (fut.length === 0) return fut;
      const next = fut[0];
      const currentSnap = clonePagesForHistory(docRef.current.pages);
      setHistoryPast((past) => [...past.slice(-24), currentSnap]);
      const nextDoc = {
        ...docRef.current,
        pages: next,
        updatedAt: Date.now(),
      };
      docRef.current = nextDoc;
      setDoc(nextDoc);
      return fut.slice(1);
    });
  }, []);

  const handleDeviceModeSwitch = (deviceMode: 'pc' | 'tablet') => {
    if (deviceMode === 'tablet') {
      onStylusChange({
        ...stylusSettings,
        deviceMode: 'tablet',
        toolbarPosition: 'left',
        penOnlyMode: true,
        palmRejection: true,
        touchNavigation: true,
      });
    } else {
      onStylusChange({
        ...stylusSettings,
        deviceMode: 'pc',
        toolbarPosition: 'top',
        penOnlyMode: false,
      });
    }
  };

  const handleInstantConvertText = useCallback(
    async (
      strokeIds: string[],
      bbox: {x: number; y: number; width: number; height: number}
    ) => {
      const pageNow = docRef.current.pages[activePageIdx] ?? docRef.current.pages[0];
      const selectedStrokes = pageNow.strokes.filter((s) =>
        strokeIds.includes(s.id)
      );
      if (selectedStrokes.length === 0) return;

      const res = await runLocalRecognition(selectedStrokes, 'text', 'en-US');
      const recognized = res.output.trim();
      if (!recognized) {
        setRecognitionState({open: true, domain: 'text', strokeIds, bbox});
        return;
      }

      const linesCount = Math.max(1, recognized.split('\n').length);
      const estimatedFontSize = Math.max(
        14,
        Math.min(28, Math.round((bbox.height / linesCount) * 0.65))
      );

      const textObj: TextObject = {
        id: `obj_text_${Date.now()}`,
        type: 'text',
        x: bbox.x,
        y: bbox.y,
        width: Math.max(200, bbox.width + 28),
        height: Math.max(44, bbox.height + 16),
        rotation: 0,
        text: recognized,
        fontFamily: 'IBM Plex Sans',
        fontSize: estimatedFontSize,
        fontWeight: '400',
        align: 'left',
        lineHeight: 1.4,
        color: darkMode ? '#F1F5F9' : '#0F172A',
        sourceStrokeIds: strokeIds,
      };

      handleUpdatePage(
        (prev) => ({
          ...prev,
          strokes: prev.strokes.filter((s) => !strokeIds.includes(s.id)),
          objects: [...prev.objects, textObj],
        }),
        true
      );
    },
    [activePageIdx, darkMode, handleUpdatePage]
  );

  const themeDef = getThemeDefinition(theme, systemDark);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleRedo, handleUndo]);

  const handleAddPage = () => {
    const newPage: NotebookPage = {
      id: `page_${Date.now()}`,
      index: doc.pages.length,
      paperConfig: {...doc.paperConfig},
      strokes: [],
      objects: [],
    };
    setDoc((prev) => ({
      ...prev,
      pages: [...prev.pages, newPage],
      updatedAt: Date.now(),
    }));
    setActivePageIdx(doc.pages.length);
  };

  const handleMovePage = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= doc.pages.length) return;
    const copy = [...doc.pages];
    const [item] = copy.splice(idx, 1);
    copy.splice(target, 0, item);
    const reindexed = copy.map((p, i) => ({...p, index: i}));
    setDoc((prev) => ({...prev, pages: reindexed, updatedAt: Date.now()}));
    setActivePageIdx(target);
  };

  const handleDeletePage = (idx: number) => {
    if (doc.pages.length <= 1) return;
    const nextPages = doc.pages
      .filter((_, i) => i !== idx)
      .map((p, i) => ({...p, index: i}));
    setDoc((prev) => ({...prev, pages: nextPages, updatedAt: Date.now()}));
    setActivePageIdx(Math.max(0, Math.min(activePageIdx, nextPages.length - 1)));
  };

  const handleInsertImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result);
      const imgObj: ImageObject = {
        id: `obj_img_${Date.now()}`,
        type: 'image',
        x: 90,
        y: 110,
        width: 320,
        height: 220,
        rotation: 0,
        dataUrl,
        alt: file.name,
      };
      handleUpdatePage(
        (prev) => ({...prev, objects: [...prev.objects, imgObj]}),
        true
      );
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const editingLatexObj =
    latexModalState.editingId
      ? (activePage.objects.find(
          (o) => o.id === latexModalState.editingId && o.type === 'latex'
        ) as LatexObject | undefined) ?? null
      : null;

  const editingPlotObj =
    plotModalState.editingId
      ? (activePage.objects.find(
          (o) => o.id === plotModalState.editingId && o.type === 'plot'
        ) as PlotObject | undefined) ?? null
      : null;

  const toolbarButtons = (
    <div
      className={`flex items-center gap-1 p-1.5 bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 ${
        stylusSettings.toolbarPosition === 'left'
          ? 'flex-col border-r overflow-y-auto'
          : 'flex-wrap border-b justify-center'
      }`}
    >
      <button
        type="button"
        onClick={() => setActiveTool('pen')}
        aria-label="Pen tool"
        title="Stylus Pen"
        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
          activeTool === 'pen'
            ? 'bg-blue-600 text-white'
            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
        }`}
      >
        <Pen className="w-3.5 h-3.5" />
        <span className={stylusSettings.toolbarPosition === 'left' ? 'hidden xl:inline' : ''}>Pen</span>
      </button>

      <button
        type="button"
        onClick={() => setActiveTool('highlighter')}
        aria-label="Highlighter tool"
        title="Highlighter"
        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
          activeTool === 'highlighter'
            ? 'bg-amber-500 text-white'
            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
        }`}
      >
        <Highlighter className="w-3.5 h-3.5" />
        <span className={stylusSettings.toolbarPosition === 'left' ? 'hidden xl:inline' : ''}>Highlight</span>
      </button>

      <button
        type="button"
        onClick={() => setActiveTool('eraser')}
        aria-label="Eraser tool"
        title="Eraser"
        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
          activeTool === 'eraser'
            ? 'bg-rose-600 text-white'
            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
        }`}
      >
        <Eraser className="w-3.5 h-3.5" />
        <span className={stylusSettings.toolbarPosition === 'left' ? 'hidden xl:inline' : ''}>Eraser</span>
      </button>

      <button
        type="button"
        onClick={() => setActiveTool('lasso')}
        aria-label="Lasso select tool"
        title="Lasso Selection & Convert"
        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
          activeTool === 'lasso'
            ? 'bg-blue-600 text-white'
            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
        }`}
      >
        <Lasso className="w-3.5 h-3.5" />
        <span className={stylusSettings.toolbarPosition === 'left' ? 'hidden xl:inline' : ''}>Lasso</span>
      </button>

      <button
        type="button"
        onClick={() => setActiveTool('shape')}
        aria-label="Geometric shape tool"
        title="Draw Geometric Shape"
        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
          activeTool === 'shape'
            ? 'bg-blue-600 text-white'
            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
        }`}
      >
        <Shapes className="w-3.5 h-3.5" />
        <span className={stylusSettings.toolbarPosition === 'left' ? 'hidden xl:inline' : ''}>Shape</span>
      </button>

      <button
        type="button"
        onClick={() => setActiveTool('text')}
        aria-label="Text box tool"
        title="Click canvas to insert text box"
        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
          activeTool === 'text'
            ? 'bg-blue-600 text-white'
            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
        }`}
      >
        <Type className="w-3.5 h-3.5" />
        <span className={stylusSettings.toolbarPosition === 'left' ? 'hidden xl:inline' : ''}>Text</span>
      </button>

      <button
        type="button"
        onClick={() => setActiveTool('pan')}
        aria-label="Pan canvas tool"
        title="Pan Canvas"
        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
          activeTool === 'pan'
            ? 'bg-blue-600 text-white'
            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
        }`}
      >
        <Hand className="w-3.5 h-3.5" />
        <span className={stylusSettings.toolbarPosition === 'left' ? 'hidden xl:inline' : ''}>Pan</span>
      </button>

      <div className="w-px h-5 bg-slate-200 dark:bg-slate-700 mx-1 hidden sm:block" />

      {/* Scientific Insertions */}
      <button
        type="button"
        onClick={() => setLatexModalState({open: true, editingId: null})}
        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 dark:hover:bg-blue-900/50 whitespace-nowrap"
      >
        <Sigma className="w-3.5 h-3.5" />
        <span>Insert Equation</span>
      </button>

      <button
        type="button"
        onClick={() => setPlotModalState({open: true, editingId: null})}
        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-cyan-700 dark:text-cyan-300 bg-cyan-50 dark:bg-cyan-950/50 hover:bg-cyan-100 dark:hover:bg-cyan-900/50 whitespace-nowrap"
      >
        <LineChart className="w-3.5 h-3.5" />
        <span>Insert Plot</span>
      </button>

      <button
        type="button"
        onClick={() => imageInputRef.current?.click()}
        aria-label="Insert image"
        title="Insert Image"
        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
      >
        <ImageIcon className="w-3.5 h-3.5" />
        <span className={stylusSettings.toolbarPosition === 'left' ? 'hidden xl:inline' : ''}>Image</span>
      </button>

      <div className="w-px h-5 bg-slate-200 dark:bg-slate-700 mx-1 hidden sm:block" />

      {/* Geometry Instruments */}
      <button
        type="button"
        onClick={() =>
          setGeometryState((g) => ({...g, rulerVisible: !g.rulerVisible}))
        }
        aria-label="Toggle ruler"
        title="Ruler"
        className={`p-1.5 rounded-lg text-xs ${
          geometryState.rulerVisible
            ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
        }`}
      >
        <Ruler className="w-4 h-4" />
      </button>
      <button
        type="button"
        onClick={() =>
          setGeometryState((g) => ({
            ...g,
            protractorVisible: !g.protractorVisible,
          }))
        }
        aria-label="Toggle protractor"
        title="Protractor"
        className={`p-1.5 rounded-lg text-xs ${
          geometryState.protractorVisible
            ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
        }`}
      >
        <Sliders className="w-4 h-4" />
      </button>
      <button
        type="button"
        onClick={() =>
          setGeometryState((g) => ({...g, compassVisible: !g.compassVisible}))
        }
        aria-label="Toggle compass"
        title="Compass"
        className={`p-1.5 rounded-lg text-xs ${
          geometryState.compassVisible
            ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
        }`}
      >
        <Compass className="w-4 h-4" />
      </button>
      <button
        type="button"
        onClick={() =>
          setGeometryState((g) => ({...g, snapToGrid: !g.snapToGrid}))
        }
        aria-label="Toggle grid snapping"
        title="Grid Snapping"
        className={`p-1.5 rounded-lg text-xs ${
          geometryState.snapToGrid
            ? 'bg-blue-600 text-white'
            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
        }`}
      >
        <Grid className="w-4 h-4" />
      </button>

      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleInsertImage}
      />
    </div>
  );

  return (
    <div className="h-screen w-screen flex flex-col bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-hidden">
      {/* Top Workspace Bar */}
      <header className="no-print h-12 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 flex items-center justify-between gap-2 sm:gap-3 overflow-x-auto shrink-0 z-30">
        <div className="flex items-center gap-2 min-w-0 shrink-0 sm:shrink">
          <button
            type="button"
            onClick={() => {
              onSaveNotebook(doc);
              onBack();
            }}
            aria-label="Back to dashboard"
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Notebooks</span>
          </button>

          <input
            type="text"
            aria-label="Notebook title"
            value={doc.title}
            onChange={(e) =>
              setDoc((prev) => ({
                ...prev,
                title: e.target.value,
                updatedAt: Date.now(),
              }))
            }
            className="font-display text-sm font-semibold bg-transparent border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-blue-500 rounded px-2 py-1 truncate w-28 sm:w-auto sm:max-w-xs outline-none"
          />

          <span className="hidden lg:inline text-xs text-slate-400 whitespace-nowrap">
            {doc.mode === 'infinite' ? 'Infinite Canvas' : `${activePage.paperConfig.sizeId} · Page ${activePageIdx + 1}/${doc.pages.length}`}
          </span>
        </div>

        {/* Center Undo/Redo + Zoom */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleUndo}
            disabled={historyPast.length === 0}
            aria-label="Undo"
            title="Undo (Ctrl+Z)"
            className="p-1.5 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={historyFuture.length === 0}
            aria-label="Redo"
            title="Redo (Ctrl+Y)"
            className="p-1.5 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35"
          >
            <Redo2 className="w-4 h-4" />
          </button>

          <div className="w-px h-4 bg-slate-200 dark:bg-slate-700 mx-1" />

          <button
            type="button"
            aria-label="Zoom out"
            onClick={() => setZoom((z) => Math.max(0.25, Number((z - 0.15).toFixed(2))))}
            className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setPan({x: 0, y: 0});
            }}
            className="px-1.5 py-1 rounded text-xs font-mono tabular-nums hover:bg-slate-100 dark:hover:bg-slate-800"
            title="Reset zoom and pan"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            aria-label="Zoom in"
            onClick={() => setZoom((z) => Math.min(3.5, Number((z + 0.15).toFixed(2))))}
            className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Right Workspace Actions */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() =>
              setDoc((prev) => ({
                ...prev,
                mode: prev.mode === 'paged' ? 'infinite' : 'paged',
                updatedAt: Date.now(),
              }))
            }
            className="hidden sm:inline-flex px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            {doc.mode === 'paged' ? 'Switch to Infinite' : 'Switch to Paged'}
          </button>

          {/* Separate Laptop (PC) and Tablet Mode Buttons */}
          <div
            className="flex items-center rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-800/50"
            role="group"
            aria-label="Device mode switch"
          >
            <button
              type="button"
              onClick={() => handleDeviceModeSwitch('pc')}
              aria-label="Laptop (PC) mode"
              title="Laptop (PC) Mode"
              className={`p-1.5 rounded-md transition-colors ${
                stylusSettings.deviceMode === 'pc'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700'
              }`}
            >
              <Laptop className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => handleDeviceModeSwitch('tablet')}
              aria-label="Tablet mode"
              title="Tablet Mode (Left Dock + Pen-Only)"
              className={`p-1.5 rounded-md transition-colors ${
                stylusSettings.deviceMode === 'tablet'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700'
              }`}
            >
              <Tablet className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowPaperModal(true)}
            aria-label="Paper settings"
            title="Paper & Page Dimensions"
            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <FileText className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onOpenCalibration}
            aria-label="Stylus calibration"
            title="Stylus Calibration"
            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <PenTool className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setShowExportModal(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:opacity-90 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export
          </button>

          <ThemePicker
            theme={theme}
            systemDark={systemDark}
            onChange={onThemeChange}
            compact
          />
        </div>
      </header>

      {/* Top Toolbar (if placed on top) */}
      {stylusSettings.toolbarPosition === 'top' && (
        <div className="no-print">{toolbarButtons}</div>
      )}

      {/* Contextual Ink & Tool Options Strip */}
      <div className="no-print h-10 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 px-3 flex items-center justify-between gap-3 overflow-x-auto shrink-0">
        <div className="flex items-center gap-2.5 text-xs whitespace-nowrap">
          {(activeTool === 'pen' || activeTool === 'highlighter') && (
            <>
              {activeTool === 'pen' && (
                <select
                  aria-label="Pen nib type"
                  value={penType}
                  onChange={(e) => setPenType(e.target.value as PenToolType)}
                  className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-xs"
                >
                  <option value="fountain">Fountain Pen</option>
                  <option value="ballpoint">Ballpoint</option>
                  <option value="pencil">Graphite Pencil</option>
                  <option value="marker">Chisel Marker</option>
                </select>
              )}

              <div className="flex items-center gap-1">
                {INK_SWATCHES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Ink color ${c}`}
                    onClick={() => setInkColor(c)}
                    style={{backgroundColor: c}}
                    className={`w-5 h-5 rounded-full border ${
                      inkColor.toLowerCase() === c.toLowerCase()
                        ? 'ring-2 ring-blue-500 ring-offset-1 border-white'
                        : 'border-slate-300 dark:border-slate-700'
                    }`}
                  />
                ))}
                <input
                  type="color"
                  aria-label="Custom ink color"
                  value={inkColor}
                  onChange={(e) => setInkColor(e.target.value)}
                  className="w-6 h-6 rounded border border-slate-300 dark:border-slate-700 cursor-pointer"
                />
              </div>

              <label className="flex items-center gap-1.5">
                <span className="text-slate-500">Width</span>
                <input
                  type="range"
                  min={1}
                  max={14}
                  step={0.5}
                  value={strokeWidth}
                  onChange={(e) => setStrokeWidth(Number(e.target.value))}
                  className="w-20 accent-blue-600"
                />
                <span className="font-mono tabular-nums min-w-10">
                  {formatUnitValue(strokeWidth, stylusSettings.unit)}
                </span>
              </label>

              <label className="flex items-center gap-1.5">
                <span className="text-slate-500">Opacity</span>
                <input
                  type="range"
                  min={0.15}
                  max={1}
                  step={0.05}
                  value={opacity}
                  onChange={(e) => setOpacity(Number(e.target.value))}
                  className="w-16 accent-blue-600"
                />
              </label>

              <select
                aria-label="Line style"
                value={lineStyle}
                onChange={(e) => setLineStyle(e.target.value as LineStyle)}
                className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-xs"
              >
                <option value="solid">Solid</option>
                <option value="dashed">Dashed</option>
                <option value="dotted">Dotted</option>
              </select>
            </>
          )}

          {activeTool === 'eraser' && (
            <>
              <select
                aria-label="Eraser mode"
                value={eraserMode}
                onChange={(e) => setEraserMode(e.target.value as EraserMode)}
                className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-xs"
              >
                <option value="stroke">Stroke Eraser</option>
                <option value="pixel">Pixel-Split Eraser</option>
                <option value="object">Object Eraser</option>
              </select>
              <label className="flex items-center gap-1.5">
                <span className="text-slate-500">Radius</span>
                <input
                  type="range"
                  min={6}
                  max={48}
                  value={eraserSize}
                  onChange={(e) => setEraserSize(Number(e.target.value))}
                  className="w-24 accent-rose-600"
                />
                <span className="font-mono tabular-nums">
                  {formatUnitValue(eraserSize, stylusSettings.unit)}
                </span>
              </label>
            </>
          )}

          {activeTool === 'shape' && (
            <>
              <select
                aria-label="Shape kind"
                value={shapeToolKind}
                onChange={(e) => setShapeToolKind(e.target.value as ShapeKind)}
                className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-xs"
              >
                <option value="rectangle">Rectangle</option>
                <option value="circle">Circle</option>
                <option value="ellipse">Ellipse</option>
                <option value="triangle">Triangle</option>
                <option value="line">Straight Line</option>
                <option value="arrow">Vector Arrow</option>
                <option value="axes">Coordinate Axes</option>
              </select>
              <input
                type="color"
                aria-label="Shape stroke color"
                value={inkColor}
                onChange={(e) => setInkColor(e.target.value)}
                className="w-6 h-6 rounded border border-slate-300 dark:border-slate-700 cursor-pointer"
              />
            </>
          )}

          {activeTool === 'lasso' && (
            <span className="text-slate-500">
              Draw loop around strokes to select, move, or convert to Text / Math · Click objects to drag
            </span>
          )}

          {activeTool === 'text' && (
            <span className="text-slate-500">
              Click anywhere on the page to create an editable text box · Double-click existing text to edit
            </span>
          )}
        </div>

        {/* Live Stylus Pressure Readout */}
        {telemetry && (
          <div className="hidden md:flex items-center gap-2 text-[11px] font-mono tabular-nums text-slate-500 shrink-0">
            <span>{telemetry.pointerType}</span>
            <span>·</span>
            <span>P: {telemetry.pressure.toFixed(2)}</span>
            <span>·</span>
            <span>
              Tilt: {Math.round(telemetry.tiltX)}°,{Math.round(telemetry.tiltY)}°
            </span>
          </div>
        )}
      </div>

      {/* Main Workspace Split */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* Left Toolbar (if placed on left) */}
        {stylusSettings.toolbarPosition === 'left' && (
          <div className="no-print flex">{toolbarButtons}</div>
        )}

        {/* Collapsible Page Thumbnails Sidebar */}
        {doc.mode === 'paged' && (
          <aside
            className={`no-print border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col transition-all shrink-0 ${
              sidebarOpen ? 'w-52' : 'w-9'
            }`}
          >
            <div className="p-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              {sidebarOpen && (
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 px-1">
                  Pages ({doc.pages.length})
                </span>
              )}
              <button
                type="button"
                aria-label={sidebarOpen ? 'Collapse pages panel' : 'Expand pages panel'}
                onClick={() => setSidebarOpen((v) => !v)}
                className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
              >
                {sidebarOpen ? (
                  <ChevronLeft className="w-4 h-4" />
                ) : (
                  <ChevronRight className="w-4 h-4" />
                )}
              </button>
            </div>

            {sidebarOpen && (
              <>
                <div className="flex-1 overflow-y-auto p-2 space-y-2">
                  {doc.pages.map((p, idx) => (
                    <div
                      key={p.id}
                      className={`rounded-lg border p-2 transition-colors ${
                        idx === activePageIdx
                          ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40'
                          : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setActivePageIdx(idx)}
                        className="w-full text-left space-y-1"
                      >
                        <div className="flex items-center justify-between text-xs font-medium">
                          <span className="tabular-nums">Page {idx + 1}</span>
                          <span className="text-[10px] font-mono text-slate-400">
                            {p.strokes.length}s · {p.objects.length}o
                          </span>
                        </div>
                        {p.bookmarkLabel && (
                          <p className="text-[11px] text-slate-500 truncate">
                            {p.bookmarkLabel}
                          </p>
                        )}
                      </button>
                      <div className="flex items-center justify-end gap-1 mt-1.5 pt-1 border-t border-slate-100 dark:border-slate-800/80">
                        <button
                          type="button"
                          aria-label={`Move page ${idx + 1} up`}
                          disabled={idx === 0}
                          onClick={() => handleMovePage(idx, -1)}
                          className="p-0.5 text-slate-400 hover:text-slate-700 disabled:opacity-30"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Move page ${idx + 1} down`}
                          disabled={idx === doc.pages.length - 1}
                          onClick={() => handleMovePage(idx, 1)}
                          className="p-0.5 text-slate-400 hover:text-slate-700 disabled:opacity-30"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete page ${idx + 1}`}
                          disabled={doc.pages.length <= 1}
                          onClick={() => handleDeletePage(idx)}
                          className="p-0.5 text-slate-400 hover:text-rose-600 disabled:opacity-30"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="p-2 border-t border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={handleAddPage}
                    className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-xs font-medium hover:border-blue-500 hover:text-blue-600"
                  >
                    <FilePlus className="w-3.5 h-3.5" />
                    Add Page
                  </button>
                </div>
              </>
            )}
          </aside>
        )}

        {/* Central Canvas */}
        <InkCanvas
          page={activePage}
          mode={doc.mode}
          darkMode={darkMode}
          themePaperColors={{
            paperBg: themeDef.paperBg,
            paperGrid: themeDef.paperGrid,
            paperMargin: themeDef.paperMargin,
          }}
          activeTool={activeTool}
          penType={penType}
          inkColor={inkColor}
          strokeWidth={strokeWidth}
          opacity={opacity}
          lineStyle={lineStyle}
          eraserMode={eraserMode}
          eraserSize={eraserSize}
          shapeToolKind={shapeToolKind}
          stylusSettings={stylusSettings}
          geometryState={geometryState}
          zoom={zoom}
          pan={pan}
          onZoomChange={setZoom}
          onPanChange={setPan}
          onUpdatePage={handleUpdatePage}
          onTelemetry={setTelemetry}
          onGeometryChange={setGeometryState}
          onEditLatexObject={(objId) =>
            setLatexModalState({open: true, editingId: objId})
          }
          onEditPlotObject={(objId) =>
            setPlotModalState({open: true, editingId: objId})
          }
          onOpenRecognition={(domain, strokeIds, bbox) =>
            setRecognitionState({open: true, domain, strokeIds, bbox})
          }
          onInstantConvertText={handleInstantConvertText}
          onUndoRequest={handleUndo}
        />
      </div>

      {/* Bottom Toolbar (if placed on bottom) */}
      {stylusSettings.toolbarPosition === 'bottom' && (
        <div className="no-print border-t border-slate-200 dark:border-slate-800">
          {toolbarButtons}
        </div>
      )}

      {/* LaTeX Editor Modal */}
      {latexModalState.open && (
        <LatexEditorModal
          initialObject={editingLatexObj}
          darkMode={darkMode}
          onClose={() => setLatexModalState({open: false, editingId: null})}
          onSave={(data) => {
            if (latexModalState.editingId) {
              handleUpdatePage(
                (prev) => ({
                  ...prev,
                  objects: prev.objects.map((o) =>
                    o.id === latexModalState.editingId ? {...o, ...data} : o
                  ),
                }),
                true
              );
            } else {
              const obj: LatexObject = {
                id: `obj_latex_${Date.now()}`,
                x: 110,
                y: 140,
                width: 440,
                height: 80,
                rotation: 0,
                ...data,
              };
              handleUpdatePage(
                (prev) => ({...prev, objects: [...prev.objects, obj]}),
                true
              );
            }
            setLatexModalState({open: false, editingId: null});
          }}
        />
      )}

      {/* Scientific Plot Modal */}
      {plotModalState.open && (
        <PlotEditorModal
          initialObject={editingPlotObj}
          darkMode={darkMode}
          onClose={() => setPlotModalState({open: false, editingId: null})}
          onSave={(data) => {
            if (plotModalState.editingId) {
              handleUpdatePage(
                (prev) => ({
                  ...prev,
                  objects: prev.objects.map((o) =>
                    o.id === plotModalState.editingId ? {...o, ...data} : o
                  ),
                }),
                true
              );
            } else {
              const obj: PlotObject = {
                id: `obj_plot_${Date.now()}`,
                x: 100,
                y: 180,
                width: 540,
                height: 310,
                rotation: 0,
                ...data,
              };
              handleUpdatePage(
                (prev) => ({...prev, objects: [...prev.objects, obj]}),
                true
              );
            }
            setPlotModalState({open: false, editingId: null});
          }}
        />
      )}

      {/* Local Recognition Conversion Modal */}
      {recognitionState?.open && (
        <RecognitionModal
          domain={recognitionState.domain}
          strokes={activePage.strokes.filter((s) =>
            recognitionState.strokeIds.includes(s.id)
          )}
          darkMode={darkMode}
          onClose={() => setRecognitionState(null)}
          onApplyText={(opts) => {
            const textObj: TextObject = {
              id: `obj_text_${Date.now()}`,
              type: 'text',
              x: recognitionState.bbox.x,
              y: recognitionState.bbox.y,
              width: Math.max(220, recognitionState.bbox.width + 24),
              height: Math.max(48, recognitionState.bbox.height + 16),
              rotation: 0,
              text: opts.text,
              fontFamily: opts.fontFamily,
              fontSize: opts.fontSize,
              fontWeight: opts.fontWeight,
              align: opts.align,
              lineHeight: 1.4,
              color: opts.color,
              sourceStrokeIds: recognitionState.strokeIds,
            };
            handleUpdatePage(
              (prev) => ({
                ...prev,
                strokes: opts.replaceStrokes
                  ? prev.strokes.filter(
                      (s) => !recognitionState.strokeIds.includes(s.id)
                    )
                  : prev.strokes,
                objects: [...prev.objects, textObj],
              }),
              true
            );
            setRecognitionState(null);
          }}
          onApplyMath={(opts: {
            latex: string;
            renderStyle: LatexRenderStyle;
            fontSize: number;
            color: string;
            replaceStrokes: boolean;
          }) => {
            const latexObj: LatexObject = {
              id: `obj_latex_${Date.now()}`,
              type: 'latex',
              x: recognitionState.bbox.x,
              y: recognitionState.bbox.y,
              width: Math.max(300, recognitionState.bbox.width + 60),
              height: Math.max(70, recognitionState.bbox.height + 24),
              rotation: 0,
              latex: opts.latex,
              displayMode: true,
              renderStyle: opts.renderStyle,
              fontSize: opts.fontSize,
              color: opts.color,
              sourceStrokeIds: recognitionState.strokeIds,
            };
            handleUpdatePage(
              (prev) => ({
                ...prev,
                strokes: opts.replaceStrokes
                  ? prev.strokes.filter(
                      (s) => !recognitionState.strokeIds.includes(s.id)
                    )
                  : prev.strokes,
                objects: [...prev.objects, latexObj],
              }),
              true
            );
            setRecognitionState(null);
          }}
        />
      )}

      {/* Paper Settings Modal */}
      {showPaperModal && (
        <PaperSettingsModal
          config={activePage.paperConfig}
          unit={stylusSettings.unit}
          onUnitChange={(u) => onStylusChange({...stylusSettings, unit: u})}
          savedTemplates={savedTemplates}
          onSaveTemplate={onSaveCustomTemplate}
          onApply={(nextConfig, applyToAll) => {
            setDoc((prev) => ({
              ...prev,
              paperConfig: applyToAll ? nextConfig : prev.paperConfig,
              pages: prev.pages.map((p, idx) =>
                applyToAll || idx === activePageIdx
                  ? {...p, paperConfig: nextConfig}
                  : p
              ),
              updatedAt: Date.now(),
            }));
            setShowPaperModal(false);
          }}
          onClose={() => setShowPaperModal(false)}
        />
      )}

      {/* Export & Print Modal */}
      {showExportModal && (
        <ExportModal
          notebook={doc}
          activePage={activePage}
          unit={stylusSettings.unit}
          onClose={() => setShowExportModal(false)}
        />
      )}
    </div>
  );
};
