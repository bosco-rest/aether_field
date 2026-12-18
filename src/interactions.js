import {
  CURVE_ORDER,
  CURVE_POINTS,
  FIELD_PAD,
  MAX_LOG,
  MIN_LOG,
  TIMELINE_LEFT_GUTTER,
  TIMELINE_TOP_RAIL,
  TOTAL_SIXTEENTHS,
  clamp,
  freqToNoteInfo
} from './constants.js';
import { curveValToY, sampleCurve, yToCurveVal } from './curves.js';
import { recomputeFieldCurve, voiceNormalizedDissonance } from './psychoacoustics.js';

function getCanvasPos(canvas, e) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: e.clientX - rect.left,
    y: e.clientY - rect.top,
    W: rect.width,
    H: rect.height
  };
}

export function bindInteractions({ dom, state, audioEngine, ui, actions }) {
  function hitTestTimelineCurve(px, py, W, H) {
    if (px < TIMELINE_LEFT_GUTTER) return null;
    if (py <= TIMELINE_TOP_RAIL + 3) return 'scrub';
    const normX = clamp((px - TIMELINE_LEFT_GUTTER) / (W - TIMELINE_LEFT_GUTTER), 0, 1);
    let bestKey = null;
    let bestDist = 20;
    for (const key of CURVE_ORDER) {
      const val = sampleCurve(state.curves[key], normX);
      const cy = curveValToY(key, val, H);
      const d = Math.abs(py - cy);
      if (d < bestDist) {
        bestDist = d;
        bestKey = key;
      }
    }
    return bestKey;
  }

  function applyTimelineDraw(px, py, W, H) {
    const plotW = W - TIMELINE_LEFT_GUTTER;
    const normX = clamp((px - TIMELINE_LEFT_GUTTER) / plotW, 0, 1);

    if (state.draggingCurve === 'scrub') {
      state.playhead = normX;
      state.lastSixteenthIdx = -1;
      actions.onScrubPlayhead(normX);
      return;
    }

    const key = state.draggingCurve;
    if (!key) return;
    const val = yToCurveVal(key, py, H);
    const idx = Math.round(normX * (CURVE_POINTS - 1));
    const arr = state.curves[key];

    if (state.lastTimelinePtIdx >= 0 && state.lastTimelinePtIdx !== idx) {
      const i0 = state.lastTimelinePtIdx;
      const v0 = arr[i0];
      const steps = Math.abs(idx - i0);
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const ii = Math.round(i0 + (idx - i0) * t);
        arr[ii] = v0 + (val - v0) * t;
      }
    } else {
      arr[idx] = val;
    }

    // Subtle local smoothing to keep painted curves musical
    if (idx > 0) arr[idx - 1] = arr[idx - 1] * 0.65 + arr[idx] * 0.35;
    if (idx < CURVE_POINTS - 1) arr[idx + 1] = arr[idx + 1] * 0.65 + arr[idx] * 0.35;

    state.lastTimelinePtIdx = idx;

    if (key === 'melody') {
      for (let s = 0; s < TOTAL_SIXTEENTHS; s++) {
        if (state.songMelodyPlan[s]) delete state.songMelodyPlan[s].playedNorm;
        if (state.songCounterPlan[s]) delete state.songCounterPlan[s].playedNorm;
      }
    }
    actions.syncParamsFromPlayhead();
  }

  dom.timelineCanvas.addEventListener('pointerdown', (e) => {
    dom.timelineCanvas.setPointerCapture(e.pointerId);
    const { x, y, W, H } = getCanvasPos(dom.timelineCanvas, e);
    state.hoverTimelineX = x;
    state.hoverTimelineY = y;
    const hit = hitTestTimelineCurve(x, y, W, H);
    if (hit) {
      state.draggingCurve = hit;
      state.lastTimelinePtIdx = -1;
      applyTimelineDraw(x, y, W, H);
    } else if (x >= TIMELINE_LEFT_GUTTER) {
      const normX = (x - TIMELINE_LEFT_GUTTER) / (W - TIMELINE_LEFT_GUTTER);
      let closest = 'melody';
      let bestD = Infinity;
      for (const k of CURVE_ORDER) {
        const d = Math.abs(y - curveValToY(k, sampleCurve(state.curves[k], normX), H));
        if (d < bestD) {
          bestD = d;
          closest = k;
        }
      }
      state.draggingCurve = closest;
      state.lastTimelinePtIdx = -1;
      applyTimelineDraw(x, y, W, H);
    }
  });

  dom.timelineCanvas.addEventListener('pointermove', (e) => {
    const { x, y, W, H } = getCanvasPos(dom.timelineCanvas, e);
    state.hoverTimelineX = x;
    state.hoverTimelineY = y;
    if (state.draggingCurve) {
      applyTimelineDraw(x, y, W, H);
    } else {
      const hit = hitTestTimelineCurve(x, y, W, H);
      state.hoveredCurve = hit && hit !== 'scrub' ? hit : null;
      dom.timelineCanvas.style.cursor =
        hit === 'scrub' ? 'ew-resize' : hit ? 'ns-resize' : 'crosshair';
    }
  });

  const endTimelineDrag = () => {
    state.draggingCurve = null;
    state.lastTimelinePtIdx = -1;
  };
  dom.timelineCanvas.addEventListener('pointerup', endTimelineDrag);
  dom.timelineCanvas.addEventListener('pointercancel', endTimelineDrag);
  dom.timelineCanvas.addEventListener('pointerleave', () => {
    state.hoveredCurve = null;
    state.hoverTimelineX = -1;
    endTimelineDrag();
  });

  // Harmonic Field Pointer Interactions
  function hitTestFieldVoice(px, py, W, H) {
    const { top: topPad, bottom: botPad, left: leftPad, right: rightPad } = FIELD_PAD;
    const plotW = W - leftPad - rightPad;
    const plotH = H - topPad - botPad;
    const logToX = (xLog) => leftPad + ((xLog - MIN_LOG) / (MAX_LOG - MIN_LOG)) * plotW;
    const valToY = (v) => topPad + (1 - clamp(v, 0, 1)) * plotH;

    if (state.lead.enabled) {
      const lx = logToX(state.lead.x);
      const ly = valToY(voiceNormalizedDissonance(state.lead.x, -1, state));
      if (Math.hypot(px - lx, py - ly) < 26) return -2;
    }
    if (state.counter.enabled) {
      const cx = logToX(state.counter.x);
      const cy = valToY(voiceNormalizedDissonance(state.counter.x, -1, state));
      if (Math.hypot(px - cx, py - cy) < 26) return -3;
    }
    let best = -1;
    let bestD = 26;
    for (let i = 0; i < state.voices.length; i++) {
      const vx = logToX(state.voices[i].x);
      const vy = valToY(voiceNormalizedDissonance(state.voices[i].x, i, state));
      const d = Math.hypot(px - vx, py - vy);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  let lastFieldClickTime = 0;
  let lastFieldClickHit = -99;

  dom.fieldCanvas.addEventListener('pointerdown', async (e) => {
    dom.fieldCanvas.setPointerCapture(e.pointerId);
    const { x, y, W, H } = getCanvasPos(dom.fieldCanvas, e);
    const hit = hitTestFieldVoice(x, y, W, H);
    const nowMs = performance.now();

    if (!state.audioRunning) await audioEngine.start();

    // Double-click chord/bass orb to pin/unpin as drone
    if (hit >= 0 && hit === lastFieldClickHit && nowMs - lastFieldClickTime < 340) {
      state.voices[hit].pinned = !state.voices[hit].pinned;
      ui.showToast(
        state.voices[hit].pinned
          ? `Pinned voice ${hit === 0 ? 'B' : hit + 1} as drone`
          : `Unpinned voice ${hit === 0 ? 'B' : hit + 1}`
      );
      lastFieldClickTime = 0;
      return;
    }
    lastFieldClickTime = nowMs;
    lastFieldClickHit = hit;

    if (hit === -2) {
      state.draggingVoiceIdx = -2;
      actions.triggerLeadNote(state.lead.x, 3, 0.95, false);
    } else if (hit === -3) {
      state.draggingVoiceIdx = -3;
      actions.triggerCounterNote(state.counter.x, 3, 0.92, false);
    } else if (hit >= 0) {
      state.draggingVoiceIdx = hit;
      state.voices[hit].pulseEnv = 1.0;
      audioEngine.triggerChordVoice(hit, Math.pow(2, state.voices[hit].x), 'harp', 0.9);
    } else {
      const { left: leftPad, right: rightPad } = FIELD_PAD;
      const normX = clamp((x - leftPad) / (W - leftPad - rightPad), 0, 1);
      const xLog = MIN_LOG + normX * (MAX_LOG - MIN_LOG);
      state.ripples.push({ x, y, age: 0 });
      actions.triggerLeadNote(xLog, 3, 0.9, true);
    }
  });

  dom.fieldCanvas.addEventListener('pointermove', (e) => {
    const { x, y, W, H } = getCanvasPos(dom.fieldCanvas, e);
    const { left: leftPad, right: rightPad } = FIELD_PAD;
    const normX = clamp((x - leftPad) / (W - leftPad - rightPad), 0, 1);
    const xLog = MIN_LOG + normX * (MAX_LOG - MIN_LOG);
    const hz = Math.pow(2, xLog);
    const ni = freqToNoteInfo(hz);
    const ratioToBass = hz / Math.pow(2, state.currentRootLog);
    dom.hoverReadout.textContent = `${ni.compact} • ${Math.round(hz)} Hz • ${ratioToBass.toFixed(2)}× Bass`;

    if (state.draggingVoiceIdx === -2) {
      state.lead.x = xLog;
      state.lead.targetX = xLog;
      state.lead.sounding = true;
      state.lead.noteTimeLeft = 0.4;
      if (state.audioRunning) audioEngine.syncSpectrumAndFreqs();
      ui.updateLiveScoreUI();
    } else if (state.draggingVoiceIdx === -3) {
      state.counter.x = xLog;
      state.counter.targetX = xLog;
      state.counter.sounding = true;
      state.counter.noteTimeLeft = 0.4;
      if (state.audioRunning) audioEngine.syncSpectrumAndFreqs();
      ui.updateLiveScoreUI();
    } else if (state.draggingVoiceIdx >= 0) {
      const v = state.voices[state.draggingVoiceIdx];
      v.x = xLog;
      v.targetX = xLog;
      if (state.draggingVoiceIdx === 0) state.currentRootLog = xLog;
      recomputeFieldCurve(state);
      if (state.audioRunning) audioEngine.syncSpectrumAndFreqs();
      ui.updateLiveScoreUI();
    } else {
      const hit = hitTestFieldVoice(x, y, W, H);
      dom.fieldCanvas.style.cursor = hit !== -1 ? 'grab' : 'crosshair';
    }
  });

  const endFieldDrag = () => {
    state.draggingVoiceIdx = -1;
  };
  dom.fieldCanvas.addEventListener('pointerup', endFieldDrag);
  dom.fieldCanvas.addEventListener('pointercancel', endFieldDrag);

  // Spacebar to toggle playback
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space' && e.target.tagName !== 'INPUT' && e.target.tagName !== 'SELECT') {
      e.preventDefault();
      actions.togglePlay();
    }
  });
}
