import test from 'node:test';
import assert from 'node:assert/strict';

import { CURVE_POINTS } from '../src/constants.js';
import {
  curveValToY,
  makeCurveFromAnchors,
  sampleCurve,
  yToCurveVal
} from '../src/curves.js';

test('makeCurveFromAnchors produces smooth endpoints and expected length', () => {
  const curve = makeCurveFromAnchors([
    [0, 0.2],
    [0.5, 0.8],
    [1, 0.4]
  ]);
  assert.equal(curve.length, CURVE_POINTS);
  assert.ok(Math.abs(curve[0] - 0.2) < 1e-5);
  assert.ok(Math.abs(curve[CURVE_POINTS - 1] - 0.4) < 1e-5);
  const mid = sampleCurve(curve, 0.5);
  assert.ok(Math.abs(mid - 0.8) < 0.02);
});

test('sampleCurve clamps out-of-range positions', () => {
  const curve = makeCurveFromAnchors([[0, 0.1], [1, 0.9]]);
  assert.ok(Math.abs(sampleCurve(curve, -0.5) - 0.1) < 1e-5);
  assert.ok(Math.abs(sampleCurve(curve, 1.5) - 0.9) < 1e-5);
});

test('curveValToY and yToCurveVal round-trip for all curve types', () => {
  const H = 220;
  for (const [key, val] of [
    ['melody', 0.65],
    ['tension', 0.35],
    ['morph', 1.04],
    ['variation', 0.5]
  ]) {
    const y = curveValToY(key, val, H);
    const back = yToCurveVal(key, y, H);
    assert.ok(Math.abs(back - val) < 1e-6, `Expected ${back} ≈ ${val} for ${key}`);
  }
});
