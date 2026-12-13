import React, {useState} from 'react';
import {FileText, Save, X} from 'lucide-react';
import type {
  MeasurementUnit,
  PaperConfig,
  PaperOrientation,
  PaperSizeId,
  PaperTemplateId,
  SavedPaperTemplate,
} from '../types/notebook';
import {
  PAPER_SIZES,
  PAPER_TEMPLATES,
  resolvePaperDimensions,
} from '../utils/paperTemplates';
import {
  MEASUREMENT_UNITS,
  formatUnitValue,
  pxToUnit,
  unitToPx,
} from '../utils/units';

interface PaperSettingsModalProps {
  config: PaperConfig;
  unit: MeasurementUnit;
  onUnitChange?: (unit: MeasurementUnit) => void;
  savedTemplates: SavedPaperTemplate[];
  onSaveTemplate: (name: string, config: PaperConfig) => void;
  onApply: (next: PaperConfig, applyToAllPages: boolean) => void;
  onClose: () => void;
}

export const PaperSettingsModal: React.FC<PaperSettingsModalProps> = ({
  config,
  unit,
  onUnitChange,
  savedTemplates,
  onSaveTemplate,
  onApply,
  onClose,
}) => {
  const [draft, setDraft] = useState<PaperConfig>({...config});
  const [applyToAll, setApplyToAll] = useState(false);
  const [templateName, setTemplateName] = useState('');

  const handleSizeOrOrientationChange = (
    sizeId: PaperSizeId,
    orientation: PaperOrientation
  ) => {
    const dims = resolvePaperDimensions(
      sizeId,
      orientation,
      draft.width,
      draft.height
    );
    setDraft({
      ...draft,
      sizeId,
      orientation,
      width: dims.width,
      height: dims.height,
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onApply(draft, applyToAll);
  };

  const minDimUnit = Number(pxToUnit(320, unit).toFixed(unit === 'px' ? 0 : 1));
  const maxDimUnit = Number(pxToUnit(2400, unit).toFixed(unit === 'px' ? 0 : 1));
  const displayW = Number(pxToUnit(draft.width, unit).toFixed(unit === 'px' ? 0 : 1));
  const displayH = Number(pxToUnit(draft.height, unit).toFixed(unit === 'px' ? 0 : 1));
  const dimStep = unit === 'px' ? 1 : unit === 'cm' ? 0.1 : 1;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="paper-modal-title"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-xl rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden flex flex-col max-h-[90vh]"
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <FileText className="w-4 h-4 text-blue-600" />
            <h2 id="paper-modal-title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Page Dimensions &amp; Paper Template
            </h2>
          </div>
          <div className="flex items-center gap-2">
            {onUnitChange && (
              <div className="flex items-center rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-800/60">
                {MEASUREMENT_UNITS.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => onUnitChange(u.id)}
                    className={`px-2 py-0.5 rounded text-[11px] font-mono transition-colors ${
                      unit === u.id
                        ? 'bg-blue-600 text-white font-semibold'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                    title={u.fullName}
                  >
                    {u.label}
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close paper settings"
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {/* Size & Orientation */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="paper-size-select" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Paper Size ({formatUnitValue(draft.width, unit)} × {formatUnitValue(draft.height, unit)})
              </label>
              <select
                id="paper-size-select"
                value={draft.sizeId}
                onChange={(e) =>
                  handleSizeOrOrientationChange(
                    e.target.value as PaperSizeId,
                    draft.orientation
                  )
                }
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs"
              >
                {Object.values(PAPER_SIZES).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label} ({s.mmLabel})
                  </option>
                ))}
                <option value="Custom">Custom Dimensions</option>
              </select>
            </div>

            <div>
              <label htmlFor="paper-orient-select" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Orientation
              </label>
              <select
                id="paper-orient-select"
                value={draft.orientation}
                onChange={(e) =>
                  handleSizeOrOrientationChange(
                    draft.sizeId,
                    e.target.value as PaperOrientation
                  )
                }
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs"
              >
                <option value="portrait">Portrait</option>
                <option value="landscape">Landscape</option>
              </select>
            </div>
          </div>

          {draft.sizeId === 'Custom' && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-500 mb-1">Width ({unit})</label>
                <input
                  type="number"
                  min={minDimUnit}
                  max={maxDimUnit}
                  step={dimStep}
                  value={displayW}
                  onChange={(e) => {
                    const nextPx = Math.round(unitToPx(Number(e.target.value) || 0, unit));
                    setDraft({...draft, width: Math.max(320, Math.min(2400, nextPx))});
                  }}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Height ({unit})</label>
                <input
                  type="number"
                  min={minDimUnit}
                  max={maxDimUnit}
                  step={dimStep}
                  value={displayH}
                  onChange={(e) => {
                    const nextPx = Math.round(unitToPx(Number(e.target.value) || 0, unit));
                    setDraft({...draft, height: Math.max(320, Math.min(2400, nextPx))});
                  }}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-mono"
                />
              </div>
            </div>
          )}

          {/* Template Pattern */}
          <div>
            <label htmlFor="paper-tpl-select" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Paper Pattern
            </label>
            <select
              id="paper-tpl-select"
              value={draft.templateId}
              onChange={(e) =>
                setDraft({...draft, templateId: e.target.value as PaperTemplateId})
              }
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs"
            >
              {PAPER_TEMPLATES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label} — {t.description}
                </option>
              ))}
            </select>
          </div>

          {/* Saved Custom Templates */}
          {savedTemplates.length > 0 && (
            <div>
              <p className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Saved Custom Templates
              </p>
              <div className="flex flex-wrap gap-1.5">
                {savedTemplates.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => setDraft({...tpl.config})}
                    className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 text-xs hover:border-blue-500"
                  >
                    {tpl.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Colors & Grid Geometry */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <label className="block text-xs">
              <span className="text-slate-600 dark:text-slate-400 block mb-1">Paper</span>
              <input
                type="color"
                value={draft.backgroundColor}
                onChange={(e) => setDraft({...draft, backgroundColor: e.target.value})}
                className="w-full h-8 rounded border border-slate-300 dark:border-slate-700 cursor-pointer"
              />
            </label>
            <label className="block text-xs">
              <span className="text-slate-600 dark:text-slate-400 block mb-1">Grid / Lines</span>
              <input
                type="color"
                value={draft.gridColor}
                onChange={(e) => setDraft({...draft, gridColor: e.target.value})}
                className="w-full h-8 rounded border border-slate-300 dark:border-slate-700 cursor-pointer"
              />
            </label>
            <div>
              <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                Spacing ({formatUnitValue(draft.gridSpacing, unit)})
              </label>
              <input
                type="range"
                min={12}
                max={64}
                value={draft.gridSpacing}
                onChange={(e) => setDraft({...draft, gridSpacing: Number(e.target.value)})}
                className="w-full accent-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                Opacity ({Math.round(draft.gridOpacity * 100)}%)
              </label>
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={draft.gridOpacity}
                onChange={(e) => setDraft({...draft, gridOpacity: Number(e.target.value)})}
                className="w-full accent-blue-600"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.showMargins}
                onChange={(e) => setDraft({...draft, showMargins: e.target.checked})}
                className="rounded accent-blue-600"
              />
              Show Page Margin Guide
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={applyToAll}
                onChange={(e) => setApplyToAll(e.target.checked)}
                className="rounded accent-blue-600"
              />
              Apply to all pages in notebook
            </label>
          </div>

          {/* Save Custom Template */}
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2">
            <input
              type="text"
              value={templateName}
              onChange={(e) => setTemplateName(e.target.value)}
              placeholder="Save current setup as reusable template..."
              className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs"
            />
            <button
              type="button"
              disabled={!templateName.trim()}
              onClick={() => {
                onSaveTemplate(templateName.trim(), draft);
                setTemplateName('');
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5" />
              Save Template
            </button>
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
            Apply Paper Settings
          </button>
        </div>
      </form>
    </div>
  );
};
