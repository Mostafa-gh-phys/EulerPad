import React, {useState} from 'react';
import {
  Check,
  Code2,
  Download,
  FileArchive,
  FileText,
  Image as ImageIcon,
  Printer,
  X,
} from 'lucide-react';
import type {
  MeasurementUnit,
  NotebookDocument,
  NotebookPage,
} from '../types/notebook';
import {
  exportNotebookAsPDF,
  exportNotebookNativeJson,
  exportPageAsPNG,
  exportPageAsSVG,
} from '../utils/exportEngine';
import {formatUnitValue} from '../utils/units';

interface ExportModalProps {
  notebook: NotebookDocument;
  activePage: NotebookPage;
  unit: MeasurementUnit;
  onClose: () => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  notebook,
  activePage,
  unit,
  onClose,
}) => {
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [doneAction, setDoneAction] = useState<string | null>(null);

  const runExport = async (id: string, fn: () => Promise<void> | void) => {
    setBusyAction(id);
    setDoneAction(null);
    try {
      await fn();
      setDoneAction(id);
    } finally {
      setBusyAction(null);
    }
  };

  const wLabel = formatUnitValue(activePage.paperConfig.width, unit);
  const hLabel = formatUnitValue(activePage.paperConfig.height, unit);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Download className="w-4 h-4 text-blue-600" />
            <div>
              <h2
                id="export-modal-title"
                className="text-base font-semibold text-slate-900 dark:text-slate-100"
              >
                Export &amp; Print Notebook
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {notebook.title} · {notebook.pages.length}{' '}
                {notebook.pages.length === 1 ? 'page' : 'pages'} · Page{' '}
                {activePage.index + 1} ({wLabel} × {hLabel})
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export dialog"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-3 overflow-y-auto">
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => runExport('pdf', () => exportNotebookAsPDF(notebook))}
            className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 hover:border-blue-500 text-left transition-colors"
          >
            <div className="p-2 rounded-lg bg-blue-600 text-white shrink-0">
              <FileText className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Multi-Page PDF
                </span>
                {doneAction === 'pdf' && <Check className="w-3.5 h-3.5 text-emerald-600" />}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {busyAction === 'pdf'
                  ? 'Rendering pages...'
                  : 'All pages with crisp ink, plots & searchable text layer'}
              </p>
            </div>
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() =>
              runExport('png', () => exportPageAsPNG(notebook, activePage))
            }
            className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 hover:border-blue-500 text-left transition-colors"
          >
            <div className="p-2 rounded-lg bg-cyan-600 text-white shrink-0">
              <ImageIcon className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Current Page PNG (2×)
                </span>
                {doneAction === 'png' && <Check className="w-3.5 h-3.5 text-emerald-600" />}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {busyAction === 'png'
                  ? 'Exporting PNG...'
                  : `High-DPI raster snapshot of Page ${activePage.index + 1}`}
              </p>
            </div>
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() =>
              runExport('svg', () => exportPageAsSVG(notebook, activePage))
            }
            className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 hover:border-blue-500 text-left transition-colors"
          >
            <div className="p-2 rounded-lg bg-indigo-600 text-white shrink-0">
              <Code2 className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Vector SVG
                </span>
                {doneAction === 'svg' && <Check className="w-3.5 h-3.5 text-emerald-600" />}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Scalable vector paths for Inkscape, LaTeX &amp; publication
              </p>
            </div>
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() =>
              runExport('json', () => exportNotebookNativeJson(notebook))
            }
            className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 hover:border-blue-500 text-left transition-colors"
          >
            <div className="p-2 rounded-lg bg-amber-600 text-white shrink-0">
              <FileArchive className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Backup (.eulerpad.json)
                </span>
                {doneAction === 'json' && <Check className="w-3.5 h-3.5 text-emerald-600" />}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Lossless editable backup with strokes, math &amp; plots
              </p>
            </div>
          </button>
        </div>

        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80">
          <button
            type="button"
            onClick={() => {
              onClose();
              setTimeout(() => window.print(), 80);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Printer className="w-3.5 h-3.5" />
            Print Notebook
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:opacity-90"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
