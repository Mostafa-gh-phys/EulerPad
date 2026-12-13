import React, {useState} from 'react';
import {Laptop, PenTool, Tablet, X} from 'lucide-react';
import type {
  EraserMode,
  MeasurementUnit,
  PressureCurvePreset,
  StylusButtonAction,
  StylusSettings,
} from '../types/notebook';
import {applyPressureCurve} from '../engine/inkMath';
import {MEASUREMENT_UNITS} from '../utils/units';
import type {LiveStylusTelemetry} from './InkCanvas';

interface StylusCalibrationContentProps {
  settings: StylusSettings;
  onChange: (next: StylusSettings) => void;
}

export const StylusCalibrationContent: React.FC<StylusCalibrationContentProps> = ({
  settings,
  onChange,
}) => {
  const [live, setLive] = useState<LiveStylusTelemetry>({
    pointerType: 'none',
    pressure: 0,
    tiltX: 0,
    tiltY: 0,
    twist: 0,
    buttons: 0,
    coalescedCount: 0,
  });

  const handleTestPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    setLive({
      pointerType: e.pointerType,
      pressure: Number(e.pressure.toFixed(3)),
      tiltX: Math.round(e.tiltX),
      tiltY: Math.round(e.tiltY),
      twist: Math.round(e.twist),
      buttons: e.buttons,
      coalescedCount: e.nativeEvent.getCoalescedEvents?.().length ?? 1,
    });
  };

  // Build SVG path for pressure curve visualization
  const curvePath = Array.from({length: 25}, (_, i) => {
    const x = i / 24;
    const y = applyPressureCurve(x, settings.pressureCurve);
    return `${i === 0 ? 'M' : 'L'}${(x * 120).toFixed(1)},${(80 - y * 80).toFixed(1)}`;
  }).join(' ');

  const mappedPressure = applyPressureCurve(live.pressure || 0, settings.pressureCurve);

  const applyDeviceMode = (deviceMode: 'pc' | 'tablet') => {
    if (deviceMode === 'tablet') {
      onChange({
        ...settings,
        deviceMode: 'tablet',
        toolbarPosition: 'left',
        penOnlyMode: true,
        palmRejection: true,
        touchNavigation: true,
      });
    } else {
      onChange({
        ...settings,
        deviceMode: 'pc',
        toolbarPosition: 'top',
        penOnlyMode: false,
      });
    }
  };

  return (
    <div className="space-y-5">
      {/* Device Profile & Measurement Units */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
            Device Input Mode
          </span>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => applyDeviceMode('pc')}
              className={`flex items-center justify-center gap-2 px-3 py-2 rounded-lg border text-xs font-medium transition-colors ${
                settings.deviceMode === 'pc'
                  ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                  : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Laptop className="w-4 h-4 shrink-0" />
              <span>Laptop (PC)</span>
            </button>
            <button
              type="button"
              onClick={() => applyDeviceMode('tablet')}
              className={`flex items-center justify-center gap-2 px-3 py-2 rounded-lg border text-xs font-medium transition-colors ${
                settings.deviceMode === 'tablet'
                  ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                  : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Tablet className="w-4 h-4 shrink-0" />
              <span>Tablet</span>
            </button>
          </div>
        </div>

        <div>
          <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
            Measurement Units
          </span>
          <div className="grid grid-cols-4 gap-1.5">
            {MEASUREMENT_UNITS.map((u) => (
              <button
                key={u.id}
                type="button"
                title={u.fullName}
                onClick={() => onChange({...settings, unit: u.id as MeasurementUnit})}
                className={`px-2.5 py-2 rounded-lg border text-xs font-mono font-medium transition-colors ${
                  settings.unit === u.id
                    ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                    : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {u.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Live Pointer Events Test Pad */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
        <div
          onPointerDown={handleTestPointer}
          onPointerMove={handleTestPointer}
          className="sm:col-span-6 h-36 rounded-lg border-2 border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center p-3 text-center ink-surface cursor-crosshair select-none"
        >
          <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
            Stylus Diagnostic Test Pad
          </span>
          <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            Move or press stylus nib here to verify live Pointer Events input
          </span>
        </div>

        <div className="sm:col-span-6 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 font-mono tabular-nums text-xs space-y-1.5">
          <div className="flex justify-between">
            <span className="text-slate-500">Pointer Type</span>
            <span className="font-semibold text-slate-900 dark:text-slate-100">{live.pointerType}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Raw / Mapped Pressure</span>
            <span className="text-blue-600 dark:text-blue-400">
              {live.pressure.toFixed(3)} → {mappedPressure.toFixed(3)}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Tilt (X, Y)</span>
            <span>
              {live.tiltX}°, {live.tiltY}°
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Twist / Buttons</span>
            <span>
              {live.twist}° / mask {live.buttons}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Coalesced Events</span>
            <span>{live.coalescedCount}</span>
          </div>
        </div>
      </div>

      {/* Pressure Curve & Stabilization */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
        <div className="sm:col-span-7 space-y-3">
          <div>
            <label htmlFor="cal-pressure-curve" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Pressure Response Curve
            </label>
            <select
              id="cal-pressure-curve"
              value={settings.pressureCurve}
              onChange={(e) =>
                onChange({
                  ...settings,
                  pressureCurve: e.target.value as PressureCurvePreset,
                })
              }
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
            >
              <option value="linear">Linear (Default 1:1)</option>
              <option value="soft">Soft Touch (Boosts light strokes)</option>
              <option value="firm">Firm Nib (Requires deliberate pressure)</option>
              <option value="s-curve">Calligraphic S-Curve</option>
            </select>
          </div>

          <div>
            <label htmlFor="cal-stabilization" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Stroke Stabilization ({Math.round(settings.stabilization * 100)}%)
            </label>
            <input
              id="cal-stabilization"
              type="range"
              min={0}
              max={0.85}
              step={0.05}
              value={settings.stabilization}
              onChange={(e) =>
                onChange({...settings, stabilization: Number(e.target.value)})
              }
              className="w-full accent-blue-600"
            />
          </div>
        </div>

        <div className="sm:col-span-5 flex flex-col items-center rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3">
          <span className="text-[11px] font-mono text-slate-500 mb-1.5">
            Output vs Input Pressure
          </span>
          <svg width="130" height="90" viewBox="-5 -5 130 90">
            <rect x="0" y="0" width="120" height="80" fill="none" stroke="#94A3B8" strokeWidth="1" />
            <line x1="0" y1="80" x2="120" y2="0" stroke="#CBD5E1" strokeDasharray="3 3" strokeWidth="1" />
            <path d={curvePath} fill="none" stroke="#2563EB" strokeWidth="2.2" />
          </svg>
        </div>
      </div>

      {/* Input & Button Mappings */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label htmlFor="cal-barrel-btn" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
            Stylus Barrel Button
          </label>
          <select
            id="cal-barrel-btn"
            value={settings.barrelButtonAction}
            onChange={(e) =>
              onChange({
                ...settings,
                barrelButtonAction: e.target.value as StylusButtonAction,
              })
            }
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs"
          >
            <option value="eraser">Hold to Erase</option>
            <option value="lasso">Hold for Lasso</option>
            <option value="pan">Hold to Pan Canvas</option>
            <option value="undo">Click to Undo</option>
            <option value="none">Disabled</option>
          </select>
        </div>

        <div>
          <label htmlFor="cal-eraser-end" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
            Eraser Tail Behavior
          </label>
          <select
            id="cal-eraser-end"
            value={settings.eraserButtonBehavior}
            onChange={(e) =>
              onChange({
                ...settings,
                eraserButtonBehavior: e.target.value as EraserMode,
              })
            }
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs"
          >
            <option value="stroke">Stroke Eraser</option>
            <option value="pixel">Precision Pixel Split</option>
            <option value="object">Object Eraser</option>
          </select>
        </div>

        <div>
          <label htmlFor="cal-toolbar-pos" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
            Toolbar Placement
          </label>
          <select
            id="cal-toolbar-pos"
            value={settings.toolbarPosition}
            onChange={(e) =>
              onChange({
                ...settings,
                toolbarPosition: e.target.value as 'top' | 'left' | 'bottom',
              })
            }
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs"
          >
            <option value="top">Top Bar</option>
            <option value="left">Left Dock (Tablet)</option>
            <option value="bottom">Bottom Dock</option>
          </select>
        </div>
      </div>

      {/* Toggles */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
        <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={settings.palmRejection}
            onChange={(e) => onChange({...settings, palmRejection: e.target.checked})}
            className="rounded accent-blue-600"
          />
          Active Palm Rejection (ignore broad touch &amp; post-pen touch)
        </label>
        <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={settings.penOnlyMode}
            onChange={(e) => onChange({...settings, penOnlyMode: e.target.checked})}
            className="rounded accent-blue-600"
          />
          Pen-Only Drawing Mode (touch pans instead of inking)
        </label>
        <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={settings.touchNavigation}
            onChange={(e) => onChange({...settings, touchNavigation: e.target.checked})}
            className="rounded accent-blue-600"
          />
          Touch Finger Panning in Pen-Only Mode
        </label>
        <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={settings.holdToShape}
            onChange={(e) => onChange({...settings, holdToShape: e.target.checked})}
            className="rounded accent-blue-600"
          />
          Hold-at-End Automatic Shape Suggestion
        </label>
      </div>
    </div>
  );
};

interface CalibrationModalProps {
  settings: StylusSettings;
  onChange: (next: StylusSettings) => void;
  onClose: () => void;
}

export const CalibrationModal: React.FC<CalibrationModalProps> = ({
  settings,
  onChange,
  onClose,
}) => {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cal-modal-title"
    >
      <div className="w-full max-w-2xl rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <PenTool className="w-4 h-4 text-blue-600" />
            <h2 id="cal-modal-title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Stylus &amp; Pen Tablet Calibration (XP-Pen / Wacom / Huion)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close calibration"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto">
          <StylusCalibrationContent settings={settings} onChange={onChange} />
        </div>

        <div className="flex items-center justify-end px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
