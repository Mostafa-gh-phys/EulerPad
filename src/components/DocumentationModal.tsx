import React from 'react';
import {BookOpen, X} from 'lucide-react';

interface DocumentationModalProps {
  onClose: () => void;
}

export const DocumentationModal: React.FC<DocumentationModalProps> = ({onClose}) => {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="docs-modal-title"
    >
      <div className="w-full max-w-3xl rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden flex flex-col max-h-[88vh]">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-blue-600" />
            <h2 id="docs-modal-title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
              EulerPad — Offline Architecture, Stylus Hardware &amp; Model Integration
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close documentation"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5 overflow-y-auto text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
          <section className="space-y-1.5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              1. Local-First &amp; Offline PWA Operation
            </h3>
            <p className="text-xs">
              All notebooks, pressure-sensitive ink strokes, LaTeX objects, vector plots, and PDF annotations are stored locally in browser IndexedDB (<code>EulerPadDB</code>). KaTeX fonts, PDF.js worker, and application bundles are precached by the Service Worker so EulerPad continues working completely offline after initial load or desktop PWA installation.
            </p>
          </section>

          <section className="space-y-1.5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              2. External Pen Tablets (XP-Pen, Wacom, Huion) on Windows &amp; Linux
            </h3>
            <ul className="list-disc pl-5 text-xs space-y-1">
              <li>
                <strong>Windows:</strong> Enable <em>Windows Ink</em> in your XP-Pen / Wacom / Huion driver settings so Chromium receives true <code>pointerType=&quot;pen&quot;</code>, <code>pressure</code>, <code>tiltX</code>, <code>tiltY</code>, and coalesced 240Hz+ samples.
              </li>
              <li>
                <strong>Linux (X11 / Wayland):</strong> Use OpenTabletDriver or the kernel <code>hid-uclogic</code> / <code>wacom</code> driver with libinput. Note that some Linux browsers fall back to <code>pointerType=&quot;mouse&quot;</code> unless Wayland tablet protocol or Chromium XInput2 stylus flags are active; EulerPad provides a 0.5 fallback pressure and configurable barrel-button overrides in Stylus Calibration.
              </li>
              <li>
                <strong>Known Browser Limitation:</strong> Hardware palm rejection depends on digitizer firmware reporting touch contact dimensions and pointer type; enable <em>Pen-Only Drawing Mode</em> in Calibration when resting your palm on external touch displays.
              </li>
            </ul>
          </section>

          <section className="space-y-1.5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              3. Integrating Local Handwriting &amp; Math Recognition Models
            </h3>
            <p className="text-xs">
              EulerPad never silently uploads private notes to external cloud AI endpoints. The local recognition studio extracts real stroke cluster diagnostics and routes inference through <code>LocalRecognitionProvider</code> in <code>src/engine/recognitionEngine.ts</code>. To attach a local model (such as Tesseract.js WASM or an ONNX Runtime Web LaTeX OCR worker), implement <code>recognize(strokes, domain, language)</code> and call <code>registerLocalRecognitionProvider(provider)</code> at startup.
            </p>
          </section>

          <section className="space-y-1.5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              4. Keyboard Shortcuts &amp; Desktop Tauri Packaging
            </h3>
            <p className="text-xs">
              <code>Ctrl/Cmd+Z</code> Undo · <code>Ctrl/Cmd+Y</code> Redo · <code>Ctrl+Wheel</code> Zoom · <code>Middle-Drag</code> Pan. The modular Vite build (<code>dist/</code>) can be wrapped directly in Tauri v2 for native Windows/Linux desktop filesystem access and low-latency native tablet APIs.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
};
