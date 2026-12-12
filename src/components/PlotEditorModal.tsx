import React, {useState} from 'react';
import {LineChart, Plus, Trash2, X} from 'lucide-react';
import type {
  PlotCoordinateSystem,
  PlotFunctionDef,
  PlotObject,
} from '../types/notebook';
import {compileMathExpression} from '../engine/mathEval';
import {PlotSvgRenderer} from './PlotSvgRenderer';

interface PlotEditorModalProps {
  initialObject?: PlotObject | null;
  darkMode: boolean;
  onClose: () => void;
  onSave: (data: Omit<PlotObject, 'id' | 'x' | 'y' | 'width' | 'height' | 'rotation'>) => void;
}

const PALETTE = ['#2563EB', '#0891B2', '#D97706', '#DC2626', '#7C3AED', '#059669'];

export const PlotEditorModal: React.FC<PlotEditorModalProps> = ({
  initialObject,
  darkMode,
  onClose,
  onSave,
}) => {
  const [system, setSystem] = useState<PlotCoordinateSystem>(
    initialObject?.system ?? 'cartesian'
  );
  const [titleLatex, setTitleLatex] = useState(
    initialObject?.titleLatex ?? 'Function Plot'
  );
  const [xMin, setXMin] = useState(initialObject?.xMin ?? -6);
  const [xMax, setXMax] = useState(initialObject?.xMax ?? 6);
  const [yMin, setYMin] = useState(initialObject?.yMin ?? -3);
  const [yMax, setYMax] = useState(initialObject?.yMax ?? 3);
  const [tMin, setTMin] = useState(initialObject?.tMin ?? 0);
  const [tMax, setTMax] = useState(initialObject?.tMax ?? 6.28318);
  const [showGrid, setShowGrid] = useState(initialObject?.showGrid ?? true);
  const [showAxes, setShowAxes] = useState(initialObject?.showAxes ?? true);
  const [tangentInput, setTangentInput] = useState(
    initialObject?.tangentAtX !== null && initialObject?.tangentAtX !== undefined
      ? String(initialObject.tangentAtX)
      : ''
  );
  const [functions, setFunctions] = useState<PlotFunctionDef[]>(
    initialObject?.functions ?? [
      {
        id: 'fn_1',
        label: 'sin(x)',
        expression: 'sin(x)',
        color: '#2563EB',
        strokeWidth: 2.2,
        visible: true,
      },
      {
        id: 'fn_2',
        label: 'exp(-x^2)',
        expression: 'exp(-x^2)',
        color: '#0891B2',
        strokeWidth: 2.2,
        visible: true,
      },
    ]
  );

  const validateExpr = (expr: string): string | null => {
    try {
      compileMathExpression(expr);
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : 'Invalid expression';
    }
  };

  const addFunction = () => {
    const idx = functions.length;
    setFunctions([
      ...functions,
      {
        id: `fn_${Date.now()}`,
        label: system === 'polar' ? '1 + cos(theta)' : 'x^2 / 4',
        expression: system === 'polar' ? '1 + cos(theta)' : 'x^2 / 4',
        expressionY: system === 'parametric' ? 'sin(t)' : undefined,
        color: PALETTE[idx % PALETTE.length],
        strokeWidth: 2.2,
        visible: true,
      },
    ]);
  };

  const parsedTangent =
    tangentInput.trim() !== '' && Number.isFinite(Number(tangentInput))
      ? Number(tangentInput)
      : null;

  const previewPlot: PlotObject = {
    id: 'preview',
    type: 'plot',
    x: 0,
    y: 0,
    width: 520,
    height: 260,
    rotation: 0,
    system,
    xMin: Number.isFinite(xMin) ? xMin : -5,
    xMax: xMax > xMin ? xMax : xMin + 1,
    yMin: Number.isFinite(yMin) ? yMin : -3,
    yMax: yMax > yMin ? yMax : yMin + 1,
    tMin: Number.isFinite(tMin) ? tMin : 0,
    tMax: tMax > tMin ? tMax : tMin + 6.28,
    titleLatex,
    xLabelLatex: 'x',
    yLabelLatex: 'y',
    showGrid,
    showAxes,
    tangentAtX: parsedTangent,
    functions,
    markers: initialObject?.markers ?? [],
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      type: 'plot',
      system: previewPlot.system,
      xMin: previewPlot.xMin,
      xMax: previewPlot.xMax,
      yMin: previewPlot.yMin,
      yMax: previewPlot.yMax,
      tMin: previewPlot.tMin,
      tMax: previewPlot.tMax,
      titleLatex: previewPlot.titleLatex,
      xLabelLatex: previewPlot.xLabelLatex,
      yLabelLatex: previewPlot.yLabelLatex,
      showGrid: previewPlot.showGrid,
      showAxes: previewPlot.showAxes,
      tangentAtX: previewPlot.tangentAtX,
      functions: previewPlot.functions,
      markers: previewPlot.markers,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="plot-modal-title"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-3xl rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden flex flex-col max-h-[92vh]"
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <LineChart className="w-4 h-4 text-blue-600" />
            <h2 id="plot-modal-title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {initialObject ? 'Edit Scientific Plot' : 'Insert Scientific Plot'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close plot editor"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-5 overflow-y-auto">
          {/* Left Controls */}
          <div className="lg:col-span-6 space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="plot-system-select" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Coordinate System
                </label>
                <select
                  id="plot-system-select"
                  value={system}
                  onChange={(e) => setSystem(e.target.value as PlotCoordinateSystem)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="cartesian">Cartesian y = f(x)</option>
                  <option value="polar">Polar r = r(θ)</option>
                  <option value="parametric">Parametric (x(t), y(t))</option>
                </select>
              </div>
              <div>
                <label htmlFor="plot-title-input" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Plot Title
                </label>
                <input
                  id="plot-title-input"
                  type="text"
                  value={titleLatex}
                  onChange={(e) => setTitleLatex(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            {/* Functions List */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Functions
                </span>
                <button
                  type="button"
                  onClick={addFunction}
                  className="flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Curve
                </button>
              </div>
              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {functions.map((fn, idx) => {
                  const err = validateExpr(fn.expression);
                  return (
                    <div
                      key={fn.id}
                      className="rounded-lg border border-slate-200 dark:border-slate-700 p-2.5 space-y-1.5 bg-slate-50 dark:bg-slate-950"
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          aria-label={`Color for curve ${idx + 1}`}
                          value={fn.color}
                          onChange={(e) =>
                            setFunctions(
                              functions.map((f) =>
                                f.id === fn.id ? {...f, color: e.target.value} : f
                              )
                            )
                          }
                          className="w-6 h-6 rounded border border-slate-300 dark:border-slate-700 cursor-pointer shrink-0"
                        />
                        <input
                          type="text"
                          aria-label={`Expression for curve ${idx + 1}`}
                          value={fn.expression}
                          onChange={(e) =>
                            setFunctions(
                              functions.map((f) =>
                                f.id === fn.id
                                  ? {...f, expression: e.target.value, label: e.target.value}
                                  : f
                              )
                            )
                          }
                          placeholder={
                            system === 'polar'
                              ? 'e.g. 1 + cos(theta)'
                              : system === 'parametric'
                                ? 'x(t), e.g. cos(t)'
                                : 'e.g. sin(x) or exp(-x^2)'
                          }
                          className="flex-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs font-mono text-slate-900 dark:text-slate-100"
                        />
                        <button
                          type="button"
                          aria-label={`Remove curve ${idx + 1}`}
                          onClick={() =>
                            setFunctions(functions.filter((f) => f.id !== fn.id))
                          }
                          disabled={functions.length <= 1}
                          className="p-1 text-slate-400 hover:text-rose-600 disabled:opacity-40"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {system === 'parametric' && (
                        <input
                          type="text"
                          value={fn.expressionY || 'sin(t)'}
                          onChange={(e) =>
                            setFunctions(
                              functions.map((f) =>
                                f.id === fn.id ? {...f, expressionY: e.target.value} : f
                              )
                            )
                          }
                          placeholder="y(t), e.g. sin(t)"
                          className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs font-mono text-slate-900 dark:text-slate-100"
                        />
                      )}
                      {err && <p className="text-[11px] text-rose-600 font-mono">{err}</p>}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Domain Bounds */}
            <div className="grid grid-cols-4 gap-2">
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">x min</label>
                <input
                  type="number"
                  step="0.5"
                  value={xMin}
                  onChange={(e) => setXMin(Number(e.target.value))}
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-xs font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">x max</label>
                <input
                  type="number"
                  step="0.5"
                  value={xMax}
                  onChange={(e) => setXMax(Number(e.target.value))}
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-xs font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">y min</label>
                <input
                  type="number"
                  step="0.5"
                  value={yMin}
                  onChange={(e) => setYMin(Number(e.target.value))}
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-xs font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">y max</label>
                <input
                  type="number"
                  step="0.5"
                  value={yMax}
                  onChange={(e) => setYMax(Number(e.target.value))}
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-xs font-mono tabular-nums"
                />
              </div>
            </div>

            {system !== 'cartesian' && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">t / θ min</label>
                  <input
                    type="number"
                    step="0.5"
                    value={tMin}
                    onChange={(e) => setTMin(Number(e.target.value))}
                    className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-xs font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">t / θ max</label>
                  <input
                    type="number"
                    step="0.5"
                    value={tMax}
                    onChange={(e) => setTMax(Number(e.target.value))}
                    className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-xs font-mono tabular-nums"
                  />
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-4 pt-1">
              <label className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showGrid}
                  onChange={(e) => setShowGrid(e.target.checked)}
                  className="rounded accent-blue-600"
                />
                Grid
              </label>
              <label className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showAxes}
                  onChange={(e) => setShowAxes(e.target.checked)}
                  className="rounded accent-blue-600"
                />
                Axes
              </label>
              {system === 'cartesian' && (
                <label className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300">
                  <span>Tangent at x =</span>
                  <input
                    type="text"
                    value={tangentInput}
                    onChange={(e) => setTangentInput(e.target.value)}
                    placeholder="none"
                    className="w-16 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-1.5 py-0.5 text-xs font-mono"
                  />
                </label>
              )}
            </div>
          </div>

          {/* Right Live SVG Plot Preview */}
          <div className="lg:col-span-6 flex flex-col justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
                Local Vector SVG Plot Preview
              </p>
              <div className="w-full h-64">
                <PlotSvgRenderer plot={previewPlot} darkMode={darkMode} />
              </div>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-3">
              Supports implicit multiplication (2x), trig/hyperbolic functions, exp, ln, sqrt, pi, e, and numerical tangent slopes locally.
            </p>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 whitespace-nowrap"
          >
            {initialObject ? 'Update Plot' : 'Insert Plot'}
          </button>
        </div>
      </form>
    </div>
  );
};
