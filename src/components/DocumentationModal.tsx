import React from 'react';
import {BookOpen, X} from 'lucide-react';

export const HardwareAndOcrGuideContent: React.FC = () => {
  return (
    <div className="space-y-5 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
      <section className="space-y-1.5">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          1. Local-First &amp; Offline Operation
        </h3>
        <p className="text-xs">
          All notebooks, pressure-sensitive ink strokes, LaTeX objects, vector plots, and PDF annotations are stored locally in browser IndexedDB (<code>EulerPadDB</code>). KaTeX fonts, PDF.js worker, and application bundles are precached by the Service Worker so EulerPad continues working completely offline after initial load or desktop installation.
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
            <strong>Tablet vs Laptop Mode:</strong> Switch between the separate Laptop (PC) and Tablet buttons in the top bar or Setting &amp; Guide tab to toggle left-hand docking, Pen-Only Drawing, and Palm Rejection automatically.
          </li>
        </ul>
      </section>

      <section className="space-y-1.5">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          3. Instant On-Device Handwriting &amp; Math Recognition
        </h3>
        <p className="text-xs">
          EulerPad includes an instant built-in offline handwriting recognizer (<code>src/engine/localHwr.ts</code>) combining geometric stroke analysis with multi-font normalized glyph matching. Select handwritten notes with the <strong>Lasso</strong> tool and tap <strong>Instant Text</strong> to convert them directly into editable typed text on the page, or open <strong>To Text</strong> / <strong>To Math</strong> for font, alignment, and LaTeX refinement. You can also attach a custom ONNX or Tesseract WASM worker via <code>registerLocalRecognitionProvider(provider)</code> in <code>src/engine/recognitionEngine.ts</code>.
        </p>
      </section>

      <section className="space-y-1.5">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          4. Keyboard Shortcuts &amp; Desktop AppImage Packaging
        </h3>
        <p className="text-xs">
          <code>Ctrl/Cmd+Z</code> Undo · <code>Ctrl/Cmd+Y</code> Redo · <code>Ctrl+Wheel</code> Zoom · <code>Middle-Drag</code> Pan. Vector plots, LaTeX equations, and typed text scale natively at any zoom factor without bitmap blur, and the modular build packages cleanly as a Linux AppImage or desktop Tauri v2 app.
        </p>
      </section>
    </div>
  );
};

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
              EulerPad — Hardware, Units &amp; Recognition Guide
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

        <div className="p-6 overflow-y-auto">
          <HardwareAndOcrGuideContent />
        </div>
      </div>
    </div>
  );
};
