import React, {useRef} from 'react';
import {RotateCw, Compass as CompassIcon, Ruler as RulerIcon} from 'lucide-react';
import type {GeometryToolState, MeasurementUnit} from '../types/notebook';
import {formatUnitValue} from '../utils/units';

interface GeometryOverlayProps {
  state: GeometryToolState;
  zoom: number;
  offsetX?: number;
  offsetY?: number;
  unit?: MeasurementUnit;
  onChange: (next: GeometryToolState) => void;
  onDrawCircleFromCompass: (cx: number, cy: number, radius: number) => void;
  onDrawLineFromRuler: (x1: number, y1: number, x2: number, y2: number) => void;
}

export const GeometryOverlay: React.FC<GeometryOverlayProps> = ({
  state,
  zoom,
  offsetX = 0,
  offsetY = 0,
  unit = 'cm',
  onChange,
  onDrawCircleFromCompass,
  onDrawLineFromRuler,
}) => {
  const dragRef = useRef<{
    tool: 'ruler' | 'protractor' | 'compass';
    mode: 'move' | 'rotate' | 'resize';
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origVal: number;
  } | null>(null);

  const handlePointerDown = (
    e: React.PointerEvent,
    tool: 'ruler' | 'protractor' | 'compass',
    mode: 'move' | 'rotate' | 'resize'
  ) => {
    e.stopPropagation();
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic/lost pointer capture
    }
    dragRef.current = {
      tool,
      mode,
      startX: e.clientX,
      startY: e.clientY,
      origX:
        tool === 'ruler'
          ? state.rulerX
          : tool === 'protractor'
            ? state.protractorX
            : state.compassX,
      origY:
        tool === 'ruler'
          ? state.rulerY
          : tool === 'protractor'
            ? state.protractorY
            : state.compassY,
      origVal:
        tool === 'ruler'
          ? state.rulerAngleDeg
          : tool === 'compass'
            ? state.compassRadius
            : state.protractorRadius,
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    e.stopPropagation();
    const d = dragRef.current;
    const dx = (e.clientX - d.startX) / zoom;
    const dy = (e.clientY - d.startY) / zoom;

    if (d.mode === 'move') {
      if (d.tool === 'ruler') {
        onChange({...state, rulerX: d.origX + dx, rulerY: d.origY + dy});
      } else if (d.tool === 'protractor') {
        onChange({...state, protractorX: d.origX + dx, protractorY: d.origY + dy});
      } else {
        onChange({...state, compassX: d.origX + dx, compassY: d.origY + dy});
      }
    } else if (d.mode === 'rotate' && d.tool === 'ruler') {
      const nextAngle = Math.round((d.origVal + dx * 0.4) % 360);
      onChange({...state, rulerAngleDeg: nextAngle});
    } else if (d.mode === 'resize' && d.tool === 'compass') {
      onChange({
        ...state,
        compassRadius: Math.max(24, Math.min(320, Math.round(d.origVal + dx))),
      });
    }
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const rulerTicks = Array.from({length: 37}, (_, i) => i * 10);

  return (
    <div className="pointer-events-none absolute inset-0 overflow-visible z-20">
      {/* Ruler Instrument */}
      {state.rulerVisible && (
        <div
          className="pointer-events-auto absolute select-none"
          style={{
            left: state.rulerX * zoom + offsetX,
            top: state.rulerY * zoom + offsetY,
            width: state.rulerLength * zoom,
            height: 54 * zoom,
            transform: `rotate(${state.rulerAngleDeg}deg)`,
            transformOrigin: '0 0',
          }}
          onPointerDown={(e) => handlePointerDown(e, 'ruler', 'move')}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
        >
          <div className="w-full h-full rounded border border-slate-400/80 dark:border-slate-500 bg-amber-50/85 dark:bg-slate-800/90 backdrop-blur-xs shadow-sm flex flex-col justify-between cursor-move">
            <div className="relative h-4 w-full overflow-hidden">
              {rulerTicks.map((x) => (
                <div
                  key={x}
                  className="absolute top-0 bg-slate-700 dark:bg-slate-300"
                  style={{
                    left: x * zoom,
                    width: 1,
                    height: x % 50 === 0 ? 12 : 7,
                  }}
                />
              ))}
            </div>
            <div className="flex items-center justify-between px-2 pb-1 text-[11px] font-mono tabular-nums text-slate-700 dark:text-slate-200">
              <span className="flex items-center gap-1">
                <RulerIcon className="w-3 h-3" />
                {state.rulerAngleDeg}° · {formatUnitValue(state.rulerLength, unit)}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => {
                    const rad = (state.rulerAngleDeg * Math.PI) / 180;
                    onDrawLineFromRuler(
                      state.rulerX,
                      state.rulerY,
                      state.rulerX + Math.cos(rad) * state.rulerLength,
                      state.rulerY + Math.sin(rad) * state.rulerLength
                    );
                  }}
                  className="px-1.5 py-0.5 rounded bg-blue-600 text-white text-[10px] hover:bg-blue-700 whitespace-nowrap"
                >
                  Trace Edge
                </button>
                <button
                  type="button"
                  aria-label="Rotate ruler"
                  onPointerDown={(e) => handlePointerDown(e, 'ruler', 'rotate')}
                  className="p-0.5 rounded hover:bg-slate-200 dark:hover:bg-slate-700 cursor-ew-resize"
                  title="Drag horizontally to rotate"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Protractor Instrument */}
      {state.protractorVisible && (
        <div
          className="pointer-events-auto absolute select-none cursor-move"
          style={{
            left: (state.protractorX - state.protractorRadius) * zoom + offsetX,
            top: (state.protractorY - state.protractorRadius) * zoom + offsetY,
            width: state.protractorRadius * 2 * zoom,
            height: (state.protractorRadius + 24) * zoom,
          }}
          onPointerDown={(e) => handlePointerDown(e, 'protractor', 'move')}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
        >
          <svg
            width={state.protractorRadius * 2 * zoom}
            height={(state.protractorRadius + 24) * zoom}
            viewBox={`0 0 ${state.protractorRadius * 2} ${state.protractorRadius + 24}`}
            className="overflow-visible"
          >
            <path
              d={`M 0 ${state.protractorRadius} A ${state.protractorRadius} ${state.protractorRadius} 0 0 1 ${state.protractorRadius * 2} ${state.protractorRadius} Z`}
              fill="rgba(224, 242, 254, 0.55)"
              stroke="#0284C7"
              strokeWidth={1.5}
            />
            {Array.from({length: 19}, (_, i) => i * 10).map((deg) => {
              const rad = (deg * Math.PI) / 180;
              const rOuter = state.protractorRadius;
              const rInner = deg % 30 === 0 ? rOuter - 14 : rOuter - 8;
              const cx = state.protractorRadius;
              const cy = state.protractorRadius;
              return (
                <g key={deg}>
                  <line
                    x1={cx - Math.cos(rad) * rInner}
                    y1={cy - Math.sin(rad) * rInner}
                    x2={cx - Math.cos(rad) * rOuter}
                    y2={cy - Math.sin(rad) * rOuter}
                    stroke="#0369A1"
                    strokeWidth={deg % 30 === 0 ? 1.5 : 0.8}
                  />
                  {deg % 30 === 0 && (
                    <text
                      x={cx - Math.cos(rad) * (rOuter - 24)}
                      y={cy - Math.sin(rad) * (rOuter - 24)}
                      fontSize={9}
                      textAnchor="middle"
                      fill="#0F172A"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {deg}°
                    </text>
                  )}
                </g>
              );
            })}
            <circle cx={state.protractorRadius} cy={state.protractorRadius} r={3} fill="#0284C7" />
          </svg>
        </div>
      )}

      {/* Compass Instrument */}
      {state.compassVisible && (
        <div
          className="pointer-events-auto absolute select-none"
          style={{
            left: (state.compassX - state.compassRadius) * zoom + offsetX,
            top: (state.compassY - state.compassRadius) * zoom + offsetY,
            width: state.compassRadius * 2 * zoom,
            height: state.compassRadius * 2 * zoom,
          }}
        >
          <div
            onPointerDown={(e) => handlePointerDown(e, 'compass', 'move')}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            className="w-full h-full rounded-full border-2 border-dashed border-cyan-600/80 dark:border-cyan-400/80 cursor-move relative flex items-center justify-center"
          >
            <div className="flex items-center gap-1.5 px-2 py-1 rounded bg-white/95 dark:bg-slate-900/95 border border-slate-300 dark:border-slate-700 text-[11px] font-mono tabular-nums shadow-xs">
              <CompassIcon className="w-3.5 h-3.5 text-cyan-600" />
              <span>r = {formatUnitValue(state.compassRadius, unit)}</span>
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() =>
                  onDrawCircleFromCompass(
                    state.compassX,
                    state.compassY,
                    state.compassRadius
                  )
                }
                className="ml-1 px-1.5 py-0.5 rounded bg-cyan-600 text-white text-[10px] hover:bg-cyan-700 whitespace-nowrap"
              >
                Draw Circle
              </button>
            </div>

            {/* Radius drag handle */}
            <button
              type="button"
              aria-label="Adjust compass radius"
              onPointerDown={(e) => handlePointerDown(e, 'compass', 'resize')}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              className="absolute right-0 top-1/2 -translate-y-1/2 translate-x-1/2 w-5 h-5 rounded-full bg-cyan-600 text-white border-2 border-white shadow cursor-ew-resize"
              title="Drag horizontally to resize radius"
            />
          </div>
        </div>
      )}
    </div>
  );
};
