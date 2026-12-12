import React, {useState} from 'react';
import {Check, Copy, Sigma, X} from 'lucide-react';
import type {LatexObject, LatexRenderStyle} from '../types/notebook';
import {LatexRenderer} from './LatexRenderer';

interface LatexEditorModalProps {
  initialObject?: LatexObject | null;
  darkMode: boolean;
  onClose: () => void;
  onSave: (data: Omit<LatexObject, 'id' | 'x' | 'y' | 'width' | 'height' | 'rotation'>) => void;
}

const SNIPPETS: Array<{label: string; tex: string}> = [
  {label: 'Fraction', tex: '\\frac{a}{b}'},
  {label: 'Integral', tex: '\\int_{a}^{b} f(x)\\,dx'},
  {label: 'Sum', tex: '\\sum_{n=1}^{\\infty} a_n'},
  {label: 'Limit', tex: '\\lim_{x \\to 0} \\frac{\\sin x}{x}'},
  {label: 'Derivative', tex: '\\frac{d^2 y}{dx^2}'},
  {label: 'Partial', tex: '\\frac{\\partial \\psi}{\\partial t}'},
  {label: 'Matrix', tex: '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}'},
  {label: 'Aligned', tex: '\\begin{aligned} E &= mc^2 \\\\ p &= \\gamma mv \\end{aligned}'},
  {label: 'Sqrt', tex: '\\sqrt{x^2 + y^2}'},
  {label: 'Greek', tex: '\\alpha, \\beta, \\theta, \\lambda, \\psi, \\nabla, \\hbar'},
];

export const LatexEditorModal: React.FC<LatexEditorModalProps> = ({
  initialObject,
  darkMode,
  onClose,
  onSave,
}) => {
  const [latex, setLatex] = useState(
    initialObject?.latex ?? '\\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi}'
  );
  const [displayMode, setDisplayMode] = useState(initialObject?.displayMode ?? true);
  const [renderStyle, setRenderStyle] = useState<LatexRenderStyle>(
    initialObject?.renderStyle ?? 'typeset'
  );
  const [fontSize, setFontSize] = useState(initialObject?.fontSize ?? 20);
  const [color, setColor] = useState(
    initialObject?.color ?? (darkMode ? '#F1F5F9' : '#0F172A')
  );
  const [copied, setCopied] = useState(false);

  const insertSnippet = (tex: string) => {
    setLatex((prev) => (prev ? `${prev} ${tex}` : tex));
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(latex);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard fallback unavailable
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!latex.trim()) return;
    onSave({
      type: 'latex',
      latex: latex.trim(),
      displayMode,
      renderStyle,
      fontSize,
      color,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="latex-modal-title"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-2xl rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden flex flex-col max-h-[90vh]"
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Sigma className="w-4 h-4 text-blue-600" />
            <h2 id="latex-modal-title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {initialObject ? 'Edit LaTeX Equation' : 'Insert LaTeX Equation'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close LaTeX editor"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {/* Quick math snippets */}
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
              Quick Symbols &amp; Environments
            </p>
            <div className="flex flex-wrap gap-1.5">
              {SNIPPETS.map((s) => (
                <button
                  key={s.label}
                  type="button"
                  onClick={() => insertSnippet(s.tex)}
                  className="px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-blue-500 whitespace-nowrap"
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          {/* LaTeX source */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="latex-source-input" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                LaTeX Source
              </label>
              <button
                type="button"
                onClick={handleCopy}
                className="flex items-center gap-1 text-xs text-slate-600 dark:text-slate-300 hover:text-blue-600"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy LaTeX'}
              </button>
            </div>
            <textarea
              id="latex-source-input"
              rows={4}
              value={latex}
              onChange={(e) => setLatex(e.target.value)}
              placeholder="Enter LaTeX expression..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </div>

          {/* Appearance & Style controls */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="latex-style-select" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Rendering Style
              </label>
              <select
                id="latex-style-select"
                value={renderStyle}
                onChange={(e) => setRenderStyle(e.target.value as LatexRenderStyle)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="typeset">Typeset (Computer Modern)</option>
                <option value="handwritten">Handwriting Style</option>
                <option value="serif">Classical Serif (Times)</option>
                <option value="sans">Clean Sans-Serif</option>
              </select>
            </div>

            <div>
              <label htmlFor="latex-size-input" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Font Size ({fontSize}px)
              </label>
              <input
                id="latex-size-input"
                type="range"
                min={12}
                max={36}
                value={fontSize}
                onChange={(e) => setFontSize(Number(e.target.value))}
                className="w-full accent-blue-600"
              />
            </div>

            <div className="flex items-end gap-3">
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer pb-1.5">
                <input
                  type="checkbox"
                  checked={displayMode}
                  onChange={(e) => setDisplayMode(e.target.checked)}
                  className="rounded accent-blue-600"
                />
                Display Mode
              </label>
              <label className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 pb-1">
                <span>Ink</span>
                <input
                  type="color"
                  value={color}
                  onChange={(e) => setColor(e.target.value)}
                  className="w-6 h-6 rounded border border-slate-300 dark:border-slate-700 cursor-pointer"
                />
              </label>
            </div>
          </div>

          {/* Live KaTeX Preview */}
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
              Offline KaTeX Preview
            </p>
            <div className="min-h-24 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 flex items-center justify-center overflow-x-auto">
              <LatexRenderer
                latex={latex}
                displayMode={displayMode}
                renderStyle={renderStyle}
                fontSize={fontSize}
                color={color}
              />
            </div>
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
            disabled={!latex.trim()}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
          >
            {initialObject ? 'Update Equation' : 'Insert Equation'}
          </button>
        </div>
      </form>
    </div>
  );
};
