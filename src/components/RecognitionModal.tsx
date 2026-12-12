import React, {useEffect, useState} from 'react';
import {AlertCircle, CheckCircle2, Info, Sigma, Type, X} from 'lucide-react';
import type {InkStroke, LatexRenderStyle} from '../types/notebook';
import {
  runLocalRecognition,
  type LocalRecognitionResult,
  type RecognitionDomain,
} from '../engine/recognitionEngine';
import {LatexRenderer} from './LatexRenderer';

interface RecognitionModalProps {
  domain: RecognitionDomain;
  strokes: InkStroke[];
  darkMode: boolean;
  onClose: () => void;
  onApplyText: (opts: {
    text: string;
    fontFamily: string;
    fontSize: number;
    fontWeight: '400' | '500' | '600' | '700';
    align: 'left' | 'center' | 'right';
    color: string;
    replaceStrokes: boolean;
  }) => void;
  onApplyMath: (opts: {
    latex: string;
    renderStyle: LatexRenderStyle;
    fontSize: number;
    color: string;
    replaceStrokes: boolean;
  }) => void;
}

const TEXT_FONTS = [
  {label: 'IBM Plex Sans', value: 'IBM Plex Sans'},
  {label: 'Plus Jakarta Sans', value: 'Plus Jakarta Sans'},
  {label: 'Arial', value: 'Arial'},
  {label: 'Times New Roman', value: 'Times New Roman'},
  {label: 'Computer Modern (KaTeX)', value: 'KaTeX_Main'},
  {label: 'Latin Modern / Serif', value: 'Georgia, serif'},
  {label: 'JetBrains Mono', value: 'JetBrains Mono'},
  {label: 'Handwriting (Caveat)', value: 'Caveat'},
];

export const RecognitionModal: React.FC<RecognitionModalProps> = ({
  domain,
  strokes,
  darkMode,
  onClose,
  onApplyText,
  onApplyMath,
}) => {
  const [language, setLanguage] = useState('en-US');
  const [result, setResult] = useState<LocalRecognitionResult | null>(null);
  const [draft, setDraft] = useState('');
  const [replaceStrokes, setReplaceStrokes] = useState(false);
  const [fontFamily, setFontFamily] = useState('IBM Plex Sans');
  const [fontSize, setFontSize] = useState(18);
  const [fontWeight, setFontWeight] = useState<'400' | '500' | '600' | '700'>('400');
  const [align, setAlign] = useState<'left' | 'center' | 'right'>('left');
  const [renderStyle, setRenderStyle] = useState<LatexRenderStyle>('typeset');
  const [color, setColor] = useState(darkMode ? '#F1F5F9' : '#0F172A');
  const [showIntegrationGuide, setShowIntegrationGuide] = useState(false);

  useEffect(() => {
    let active = true;
    runLocalRecognition(strokes, domain, language).then((res) => {
      if (!active) return;
      setResult(res);
      if (res.output) setDraft(res.output);
    });
    return () => {
      active = false;
    };
  }, [domain, language, strokes]);

  const handleApply = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    if (domain === 'text') {
      onApplyText({
        text: draft,
        fontFamily,
        fontSize,
        fontWeight,
        align,
        color,
        replaceStrokes,
      });
    } else {
      onApplyMath({
        latex: draft,
        renderStyle,
        fontSize,
        color,
        replaceStrokes,
      });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rec-modal-title"
    >
      <form
        onSubmit={handleApply}
        className="w-full max-w-2xl rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden flex flex-col max-h-[90vh]"
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            {domain === 'math' ? (
              <Sigma className="w-4 h-4 text-blue-600" />
            ) : (
              <Type className="w-4 h-4 text-blue-600" />
            )}
            <h2 id="rec-modal-title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {domain === 'math'
                ? 'Convert Handwriting to Mathematics (Local)'
                : 'Convert Handwriting to Text (Local)'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close conversion panel"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {/* Honest Local Engine Status Banner */}
          {result && (
            <div
              className={`rounded-lg border p-3.5 text-xs ${
                result.status === 'local-provider-ready'
                  ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200'
                  : 'border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200'
              }`}
            >
              <div className="flex items-start gap-2">
                {result.status === 'local-provider-ready' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                )}
                <div className="space-y-1 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{result.providerName}</span>
                    <button
                      type="button"
                      onClick={() => setShowIntegrationGuide((v) => !v)}
                      className="inline-flex items-center gap-1 underline hover:no-underline font-medium"
                    >
                      <Info className="w-3.5 h-3.5" />
                      {showIntegrationGuide ? 'Hide Model Guide' : 'Local Model Integration Guide'}
                    </button>
                  </div>
                  <p>{result.message}</p>
                  <div className="pt-1 font-mono tabular-nums text-[11px] opacity-85">
                    Selected strokes: {result.diagnostics.strokeCount} · Points:{' '}
                    {result.diagnostics.totalPoints} · Region:{' '}
                    {result.diagnostics.boundingWidth}×{result.diagnostics.boundingHeight}px ·
                    Avg pressure: {result.diagnostics.avgPressure}
                  </div>
                </div>
              </div>

              {showIntegrationGuide && (
                <div className="mt-3 pt-3 border-t border-amber-200 dark:border-amber-800/60 font-mono text-[11px] space-y-1.5 leading-relaxed">
                  <p className="font-sans font-semibold">
                    Registering an On-Device Recognition Provider (Zero Cloud Upload):
                  </p>
                  <p>
                    1. Bundle an offline ONNX WebWorker model (e.g., Tesseract.js WASM for prose or Pix2Tex/UniMERNet ONNX for LaTeX).
                  </p>
                  <p>
                    2. Call <code>registerLocalRecognitionProvider(provider)</code> in <code>src/engine/recognitionEngine.ts</code> implementing <code>recognize(strokes, domain, language)</code>.
                  </p>
                  <p>
                    3. Private handwritten ink never leaves your browser or IndexedDB storage.
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Language & Correction Editor */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="rec-lang-select" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Recognition Language
              </label>
              <select
                id="rec-lang-select"
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="en-US">English (en-US)</option>
                <option value="de-DE">German (de-DE)</option>
                <option value="fr-FR">French (fr-FR)</option>
                <option value="fa-IR">Persian (fa-IR)</option>
              </select>
            </div>

            {domain === 'text' ? (
              <div>
                <label htmlFor="rec-font-select" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Target Font Family
                </label>
                <select
                  id="rec-font-select"
                  value={fontFamily}
                  onChange={(e) => setFontFamily(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                >
                  {TEXT_FONTS.map((f) => (
                    <option key={f.value} value={f.value}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div>
                <label htmlFor="rec-math-style" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Formula Appearance
                </label>
                <select
                  id="rec-math-style"
                  value={renderStyle}
                  onChange={(e) => setRenderStyle(e.target.value as LatexRenderStyle)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="typeset">Typeset Mathematics</option>
                  <option value="handwritten">Handwriting-Style Math</option>
                  <option value="serif">Classical Serif</option>
                </select>
              </div>
            )}

            <div>
              <label htmlFor="rec-size-range" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Size ({fontSize}px)
              </label>
              <input
                id="rec-size-range"
                type="range"
                min={12}
                max={34}
                value={fontSize}
                onChange={(e) => setFontSize(Number(e.target.value))}
                className="w-full accent-blue-600"
              />
            </div>
          </div>

          {/* Editable Transcription / LaTeX Input */}
          <div>
            <label htmlFor="rec-draft-input" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              {domain === 'math'
                ? 'LaTeX Output / Manual Correction'
                : 'Recognized Text / Manual Transcription'}
            </label>
            <textarea
              id="rec-draft-input"
              rows={3}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={
                domain === 'math'
                  ? 'e.g. \\nabla \\times \\mathbf{E} = -\\frac{\\partial \\mathbf{B}}{\\partial t}'
                  : 'Enter or refine converted text...'
              }
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </div>

          {domain === 'text' && (
            <div className="flex flex-wrap items-center gap-4 text-xs">
              <label className="flex items-center gap-1.5">
                <span className="text-slate-500">Weight</span>
                <select
                  value={fontWeight}
                  onChange={(e) =>
                    setFontWeight(e.target.value as '400' | '500' | '600' | '700')
                  }
                  className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1"
                >
                  <option value="400">Regular</option>
                  <option value="500">Medium</option>
                  <option value="600">SemiBold</option>
                  <option value="700">Bold</option>
                </select>
              </label>
              <label className="flex items-center gap-1.5">
                <span className="text-slate-500">Align</span>
                <select
                  value={align}
                  onChange={(e) =>
                    setAlign(e.target.value as 'left' | 'center' | 'right')
                  }
                  className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1"
                >
                  <option value="left">Left</option>
                  <option value="center">Center</option>
                  <option value="right">Right</option>
                </select>
              </label>
              <label className="flex items-center gap-1.5">
                <span className="text-slate-500">Color</span>
                <input
                  type="color"
                  value={color}
                  onChange={(e) => setColor(e.target.value)}
                  className="w-6 h-6 rounded border border-slate-300 dark:border-slate-700"
                />
              </label>
            </div>
          )}

          {/* Live Preview */}
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
              Conversion Preview
            </p>
            <div className="min-h-20 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 flex items-center justify-center">
              {draft.trim() ? (
                domain === 'math' ? (
                  <LatexRenderer
                    latex={draft}
                    displayMode={true}
                    renderStyle={renderStyle}
                    fontSize={fontSize}
                    color={color}
                  />
                ) : (
                  <div
                    className="w-full whitespace-pre-wrap"
                    style={{
                      fontFamily,
                      fontSize,
                      fontWeight,
                      textAlign: align,
                      color,
                    }}
                  >
                    {draft}
                  </div>
                )
              ) : (
                <span className="text-xs text-slate-400">
                  Preview appears here once text or LaTeX is entered.
                </span>
              )}
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={replaceStrokes}
              onChange={(e) => setReplaceStrokes(e.target.checked)}
              className="rounded accent-blue-600"
            />
            Replace original handwritten strokes (uncheck to preserve both ink &amp; converted object)
          </label>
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
            disabled={!draft.trim()}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
          >
            {domain === 'math' ? 'Insert Formula' : 'Insert Text'}
          </button>
        </div>
      </form>
    </div>
  );
};
