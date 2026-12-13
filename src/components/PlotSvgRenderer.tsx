import React, {useMemo} from 'react';
import type {PlotObject} from '../types/notebook';
import {
  compileMathExpression,
  numericalDerivative,
  sampleCartesianFunction,
  sampleParametricFunction,
  samplePolarFunction,
} from '../engine/mathEval';
import {LatexRenderer} from './LatexRenderer';

interface PlotSvgRendererProps {
  plot: PlotObject;
  darkMode?: boolean;
  zoom?: number;
}

export const PlotSvgRenderer: React.FC<PlotSvgRendererProps> = ({
  plot,
  darkMode = false,
  zoom = 1,
}) => {
  const padLeft = 44;
  const padRight = 20;
  const padTop = 34;
  const padBottom = 34;
  const innerW = Math.max(80, plot.width - padLeft - padRight);
  const innerH = Math.max(80, plot.height - padTop - padBottom);

  const mapX = (vx: number) =>
    padLeft + ((vx - plot.xMin) / Math.max(1e-6, plot.xMax - plot.xMin)) * innerW;
  const mapY = (vy: number) =>
    padTop + innerH - ((vy - plot.yMin) / Math.max(1e-6, plot.yMax - plot.yMin)) * innerH;

  const {paths, tangentLine, ticksX, ticksY} = useMemo(() => {
    const computedPaths: Array<{id: string; d: string; color: string; width: number}> = [];

    for (const fn of plot.functions) {
      if (!fn.visible) continue;
      try {
        const samples =
          plot.system === 'polar'
            ? samplePolarFunction(fn.expression, plot.tMin, plot.tMax, 360)
            : plot.system === 'parametric'
              ? sampleParametricFunction(
                  fn.expression,
                  fn.expressionY || 't',
                  plot.tMin,
                  plot.tMax,
                  360
                )
              : sampleCartesianFunction(fn.expression, plot.xMin, plot.xMax, 320);

        const segs: string[] = [];
        let penDown = false;
        for (const pt of samples) {
          if (!pt) {
            penDown = false;
            continue;
          }
          const sx = mapX(pt.x);
          const sy = mapY(pt.y);
          if (sy < padTop - 60 || sy > padTop + innerH + 60) {
            penDown = false;
            continue;
          }
          segs.push(`${penDown ? 'L' : 'M'}${sx.toFixed(1)},${sy.toFixed(1)}`);
          penDown = true;
        }
        computedPaths.push({
          id: fn.id,
          d: segs.join(' '),
          color: fn.color,
          width: fn.strokeWidth,
        });
      } catch {
        // Ignore malformed expression during live edit
      }
    }

    // Optional tangent line on the first visible Cartesian function
    let tangent: {
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      px: number;
      py: number;
      slope: number;
      fx: number;
    } | null = null;
    if (
      plot.system === 'cartesian' &&
      plot.tangentAtX !== null &&
      Number.isFinite(plot.tangentAtX)
    ) {
      const firstFn = plot.functions.find((f) => f.visible);
      if (firstFn) {
        try {
          const compiled = compileMathExpression(firstFn.expression);
          const x0 = plot.tangentAtX;
          const y0 = compiled({x: x0});
          const slope = numericalDerivative(compiled, x0);
          if (Number.isFinite(y0) && Number.isFinite(slope)) {
            const xStart = plot.xMin;
            const xEnd = plot.xMax;
            const yStart = y0 + slope * (xStart - x0);
            const yEnd = y0 + slope * (xEnd - x0);
            tangent = {
              x1: mapX(xStart),
              y1: mapY(yStart),
              x2: mapX(xEnd),
              y2: mapY(yEnd),
              px: mapX(x0),
              py: mapY(y0),
              slope,
              fx: y0,
            };
          }
        } catch {
          tangent = null;
        }
      }
    }

    // Compute clean numeric ticks
    const tx: number[] = [];
    const ty: number[] = [];
    const stepX = (plot.xMax - plot.xMin) / 4;
    const stepY = (plot.yMax - plot.yMin) / 4;
    for (let i = 0; i <= 4; i++) {
      tx.push(Number((plot.xMin + i * stepX).toFixed(2)));
      ty.push(Number((plot.yMin + i * stepY).toFixed(2)));
    }

    return {paths: computedPaths, tangentLine: tangent, ticksX: tx, ticksY: ty};
  }, [plot, innerW, innerH]);

  const clipId = `plot-clip-${plot.id}`;
  const bg = darkMode ? '#0F172A' : '#FFFFFF';
  const border = darkMode ? '#334155' : '#CBD5E1';
  const gridStroke = darkMode ? '#1E293B' : '#E2E8F0';
  const axisStroke = darkMode ? '#94A3B8' : '#475569';
  const textFill = darkMode ? '#CBD5E1' : '#334155';

  return (
    <div
      className="relative w-full h-full rounded border overflow-hidden select-none"
      style={{backgroundColor: bg, borderColor: border}}
    >
      {/* Top title */}
      {plot.titleLatex && (
        <div
          className="absolute left-0 right-0 flex justify-center pointer-events-none"
          style={{top: 5 * zoom, paddingLeft: 12 * zoom, paddingRight: 12 * zoom}}
        >
          {plot.titleLatex.includes('\\') ? (
            <LatexRenderer
              latex={plot.titleLatex}
              displayMode={false}
              fontSize={12 * zoom}
              color={textFill}
            />
          ) : (
            <span
              className="font-semibold truncate"
              style={{color: textFill, fontSize: 12 * zoom}}
            >
              {plot.titleLatex}
            </span>
          )}
        </div>
      )}

      <svg
        viewBox={`0 0 ${plot.width} ${plot.height}`}
        preserveAspectRatio="xMidYMid meet"
        className="block w-full h-full"
      >
        <defs>
          <clipPath id={clipId}>
            <rect x={padLeft} y={padTop} width={innerW} height={innerH} />
          </clipPath>
        </defs>

        {/* Grid lines */}
        {plot.showGrid && (
          <g stroke={gridStroke} strokeWidth={1}>
            {ticksX.map((vx) => (
              <line
                key={`gx-${vx}`}
                x1={mapX(vx)}
                y1={padTop}
                x2={mapX(vx)}
                y2={padTop + innerH}
              />
            ))}
            {ticksY.map((vy) => (
              <line
                key={`gy-${vy}`}
                x1={padLeft}
                y1={mapY(vy)}
                x2={padLeft + innerW}
                y2={mapY(vy)}
              />
            ))}
          </g>
        )}

        {/* Frame border */}
        <rect
          x={padLeft}
          y={padTop}
          width={innerW}
          height={innerH}
          fill="none"
          stroke={border}
          strokeWidth={1}
        />

        {/* Axes */}
        {plot.showAxes && (
          <g stroke={axisStroke} strokeWidth={1.3}>
            {plot.yMin <= 0 && plot.yMax >= 0 && (
              <line
                x1={padLeft}
                y1={mapY(0)}
                x2={padLeft + innerW}
                y2={mapY(0)}
              />
            )}
            {plot.xMin <= 0 && plot.xMax >= 0 && (
              <line
                x1={mapX(0)}
                y1={padTop}
                x2={mapX(0)}
                y2={padTop + innerH}
              />
            )}
          </g>
        )}

        {/* Curves & tangent clipped to plot region */}
        <g clipPath={`url(#${clipId})`}>
          {paths.map((p) => (
            <path
              key={p.id}
              d={p.d}
              fill="none"
              stroke={p.color}
              strokeWidth={p.width}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}

          {tangentLine && (
            <g>
              <line
                x1={tangentLine.x1}
                y1={tangentLine.y1}
                x2={tangentLine.x2}
                y2={tangentLine.y2}
                stroke="#F59E0B"
                strokeWidth={1.6}
                strokeDasharray="5 4"
              />
              <circle
                cx={tangentLine.px}
                cy={tangentLine.py}
                r={4}
                fill="#F59E0B"
                stroke={bg}
                strokeWidth={1.5}
              />
            </g>
          )}

          {plot.markers.map((m) => (
            <g key={m.id}>
              <circle
                cx={mapX(m.x)}
                cy={mapY(m.y)}
                r={4}
                fill="#2563EB"
                stroke={bg}
                strokeWidth={1.5}
              />
              <text
                x={mapX(m.x) + 6}
                y={mapY(m.y) - 6}
                fontSize={10}
                fill={textFill}
                fontFamily="JetBrains Mono, monospace"
              >
                {m.label}
              </text>
            </g>
          ))}
        </g>

        {/* Tick labels */}
        <g fill={axisStroke} fontSize={10} fontFamily="JetBrains Mono, monospace">
          {ticksX.map((vx) => (
            <text
              key={`tx-${vx}`}
              x={mapX(vx)}
              y={padTop + innerH + 14}
              textAnchor="middle"
            >
              {vx}
            </text>
          ))}
          {ticksY.map((vy) => (
            <text
              key={`ty-${vy}`}
              x={padLeft - 6}
              y={mapY(vy) + 3}
              textAnchor="end"
            >
              {vy}
            </text>
          ))}
        </g>
      </svg>

      {/* Legend strip */}
      <div
        className="absolute flex items-center font-mono pointer-events-none"
        style={{
          bottom: 4 * zoom,
          right: 8 * zoom,
          gap: 10 * zoom,
          fontSize: 11 * zoom,
        }}
      >
        {plot.functions
          .filter((f) => f.visible)
          .map((f) => (
            <span key={f.id} className="flex items-center" style={{color: textFill, gap: 4 * zoom}}>
              <span
                className="inline-block"
                style={{
                  backgroundColor: f.color,
                  width: 10 * zoom,
                  height: Math.max(1.5, 2 * zoom),
                }}
              />
              <span>{f.label || f.expression}</span>
            </span>
          ))}
      </div>
    </div>
  );
};
