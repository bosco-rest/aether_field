import {
  CURVE_META,
  CURVE_POINTS,
  TIMELINE_BOT_PAD,
  TIMELINE_TOP_RAIL,
  clamp
} from './constants.js';

export function makeCurveFromAnchors(anchors) {
  const out = new Float32Array(CURVE_POINTS);
  for (let i = 0; i < CURVE_POINTS; i++) {
    const t = i / (CURVE_POINTS - 1);
    let a = anchors[0];
    let b = anchors[anchors.length - 1];
    for (let k = 0; k < anchors.length - 1; k++) {
      if (t >= anchors[k][0] && t <= anchors[k + 1][0]) {
        a = anchors[k];
        b = anchors[k + 1];
        break;
      }
    }
    const span = Math.max(0.0001, b[0] - a[0]);
    const u = clamp((t - a[0]) / span, 0, 1);
    const smooth = u * u * (3 - 2 * u);
    out[i] = a[1] + (b[1] - a[1]) * smooth;
  }
  return out;
}

export function sampleCurve(arr, normPos) {
  const p = clamp(normPos, 0, 1) * (CURVE_POINTS - 1);
  const i0 = Math.floor(p);
  const i1 = Math.min(CURVE_POINTS - 1, i0 + 1);
  const f = p - i0;
  return arr[i0] * (1 - f) + arr[i1] * f;
}

export function curveValToY(key, val, canvasHeight) {
  const m = CURVE_META[key];
  const norm = clamp((val - m.min) / (m.max - m.min), 0, 1);
  const plotH = canvasHeight - TIMELINE_TOP_RAIL - TIMELINE_BOT_PAD;
  return TIMELINE_TOP_RAIL + (1 - norm) * plotH;
}

export function yToCurveVal(key, y, canvasHeight) {
  const m = CURVE_META[key];
  const plotH = canvasHeight - TIMELINE_TOP_RAIL - TIMELINE_BOT_PAD;
  const norm = clamp(1 - (y - TIMELINE_TOP_RAIL) / plotH, 0, 1);
  return m.min + norm * (m.max - m.min);
}
