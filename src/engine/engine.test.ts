import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyPressureCurve,
  computeStrokeBBox,
  hitTestStroke,
  isPointInPolygon,
  splitStrokeByEraser,
  stabilizePoints,
  transformStroke,
} from './inkMath';
import {recognizeShapeFromStroke} from './shapeRecognition';
import {
  compileMathExpression,
  numericalDerivative,
  sampleCartesianFunction,
  sampleParametricFunction,
  samplePolarFunction,
} from './mathEval';
import {analyzeStrokeCluster, runLocalRecognition} from './recognitionEngine';
import {recognizeStrokesLocally, segmentStrokesIntoLines} from './localHwr';
import {formatUnitValue, pxToUnit, unitToPx} from '../utils/units';
import type {InkPoint, InkStroke} from '../types/notebook';

function makePoint(x: number, y: number, pressure = 0.5): InkPoint {
  return {x, y, pressure, tiltX: 0, tiltY: 0, twist: 0, t: 0};
}

function makeStroke(points: InkPoint[], id = 's1'): InkStroke {
  return {
    id,
    tool: 'fountain',
    color: '#0f172a',
    baseWidth: 2,
    opacity: 1,
    lineStyle: 'solid',
    points,
    bbox: computeStrokeBBox(points),
    createdAt: 1,
  };
}

test('pressure curves map boundaries and monotonicity', () => {
  assert.ok(applyPressureCurve(0.2, 'soft') > applyPressureCurve(0.2, 'linear'));
  assert.ok(applyPressureCurve(0.3, 'firm') < applyPressureCurve(0.3, 'linear'));
  assert.equal(applyPressureCurve(1, 's-curve'), 1);
});

test('stabilization preserves endpoints and smooths jitter', () => {
  const pts = [
    makePoint(0, 0),
    makePoint(10, 12),
    makePoint(20, 0),
    makePoint(30, 10),
    makePoint(40, 0),
  ];
  const smoothed = stabilizePoints(pts, 0.7);
  assert.equal(smoothed.length, pts.length);
  assert.equal(smoothed[0].x, 0);
  assert.equal(smoothed[smoothed.length - 1].x, 40);
  assert.ok(smoothed[1].y < 12);
});

test('hitTestStroke and splitStrokeByEraser split a horizontal stroke cleanly', () => {
  const pts = Array.from({length: 21}, (_, i) => makePoint(i * 10, 50));
  const stroke = makeStroke(pts);
  assert.equal(hitTestStroke(stroke, 100, 50, 8), true);
  assert.equal(hitTestStroke(stroke, 100, 120, 8), false);

  const pieces = splitStrokeByEraser(stroke, 100, 50, 15);
  assert.equal(pieces.length, 2);
  assert.ok(pieces[0].points.every((p) => p.x < 84));
  assert.ok(pieces[1].points.every((p) => p.x > 116));
});

test('lasso polygon containment and stroke translation', () => {
  const square = [
    {x: 0, y: 0},
    {x: 100, y: 0},
    {x: 100, y: 100},
    {x: 0, y: 100},
  ];
  assert.equal(isPointInPolygon(50, 50, square), true);
  assert.equal(isPointInPolygon(150, 50, square), false);

  const s = makeStroke([makePoint(10, 10), makePoint(30, 30)]);
  const moved = transformStroke(s, 25, -5);
  assert.equal(moved.points[0].x, 35);
  assert.equal(moved.points[0].y, 5);
});

test('shape recognition detects straight lines and circles', () => {
  const linePts = Array.from({length: 12}, (_, i) => makePoint(i * 15, 20 + i * 2));
  const lineResult = recognizeShapeFromStroke(makeStroke(linePts));
  assert.ok(lineResult);
  assert.equal(lineResult.shapeKind, 'line');

  const circlePts = Array.from({length: 48}, (_, i) => {
    const a = (i / 47) * Math.PI * 2;
    return makePoint(200 + 60 * Math.cos(a), 200 + 60 * Math.sin(a));
  });
  const circleResult = recognizeShapeFromStroke(makeStroke(circlePts));
  assert.ok(circleResult);
  assert.equal(circleResult.shapeKind, 'circle');
});

test('mathEval parses implicit multiplication, constants, derivatives, and samplers', () => {
  const fn = compileMathExpression('f(x) = 2x^2 + 3sin(0) + 1');
  assert.equal(fn({x: 3}), 19);

  const expFn = compileMathExpression('exp(-x^2)');
  assert.ok(Math.abs(expFn({x: 0}) - 1) < 1e-9);

  const sq = compileMathExpression('x^2');
  assert.ok(Math.abs(numericalDerivative(sq, 4) - 8) < 1e-4);

  const cart = sampleCartesianFunction('sin(x)', 0, Math.PI, 20);
  assert.equal(cart.length, 21);

  const polar = samplePolarFunction('1 + cos(theta)', 0, Math.PI * 2, 16);
  assert.equal(polar.length, 17);

  const param = sampleParametricFunction('cos(t)', 'sin(t)', 0, Math.PI * 2, 16);
  assert.equal(param.length, 17);
});

test('recognitionEngine computes stroke diagnostics and returns instant on-device HWR output', async () => {
  const s = makeStroke([makePoint(10, 20, 0.4), makePoint(50, 60, 0.8)]);
  const diag = analyzeStrokeCluster([s]);
  assert.equal(diag.strokeCount, 1);
  assert.equal(diag.totalPoints, 2);
  assert.equal(diag.boundingWidth, 40);
  assert.equal(diag.boundingHeight, 40);

  const res = await runLocalRecognition([s], 'math', 'en');
  assert.equal(res.status, 'local-provider-ready');
  assert.ok(res.output.length > 0);
});

test('localHwr segments lines, spaces, and recognizes geometric glyphs offline', () => {
  // 'H' (two verticals + crossbar) at x=20..50
  const hLeft = makeStroke([makePoint(20, 20), makePoint(20, 70)], 'h1');
  const hRight = makeStroke([makePoint(50, 20), makePoint(50, 70)], 'h2');
  const hBar = makeStroke([makePoint(20, 45), makePoint(50, 45)], 'h3');

  // 'i' (dot + stem) at x=68
  const iDot = makeStroke([makePoint(68, 22), makePoint(69, 23)], 'i1');
  const iStem = makeStroke([makePoint(68, 35), makePoint(68, 70)], 'i2');

  // Second word '+' after wide horizontal gap at x=140..180
  const pH = makeStroke([makePoint(140, 45), makePoint(180, 45)], 'p1');
  const pV = makeStroke([makePoint(160, 25), makePoint(160, 65)], 'p2');

  // '=' at x=200..240
  const eqTop = makeStroke([makePoint(200, 38), makePoint(240, 38)], 'e1');
  const eqBot = makeStroke([makePoint(200, 54), makePoint(240, 54)], 'e2');

  const lines = segmentStrokesIntoLines([hLeft, hRight, hBar, iDot, iStem, pH, pV, eqTop, eqBot]);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].clusters.length, 4);

  const rec = recognizeStrokesLocally([hLeft, hRight, hBar, iDot, iStem, pH, pV, eqTop, eqBot], 'text');
  assert.equal(rec.text, 'Hi +=');
  assert.ok(rec.confidence > 0.7);
});

test('measurement unit conversions convert accurately between px, mm, cm, and pt', () => {
  assert.equal(pxToUnit(96, 'px'), 96);
  assert.ok(Math.abs(pxToUnit(96, 'mm') - 25.4) < 1e-6);
  assert.ok(Math.abs(pxToUnit(96, 'cm') - 2.54) < 1e-6);
  assert.ok(Math.abs(pxToUnit(96, 'pt') - 72) < 1e-6);

  assert.ok(Math.abs(unitToPx(25.4, 'mm') - 96) < 1e-6);
  assert.ok(Math.abs(unitToPx(2.54, 'cm') - 96) < 1e-6);
  assert.ok(Math.abs(unitToPx(72, 'pt') - 96) < 1e-6);

  assert.equal(formatUnitValue(96, 'pt'), '72pt');
  assert.equal(formatUnitValue(96, 'cm'), '2.54cm');
});
