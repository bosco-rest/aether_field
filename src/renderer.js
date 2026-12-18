import {
  BARS,
  CURVE_META,
  CURVE_ORDER,
  CURVE_POINTS,
  FIELD_NOTE_TICKS,
  FIELD_PAD,
  FIELD_SAMPLES,
  MAX_LOG,
  MIN_LOG,
  STAFF_NOTES,
  TIMELINE_BOT_PAD,
  TIMELINE_LEFT_GUTTER,
  TIMELINE_TOP_RAIL,
  TOTAL_SIXTEENTHS,
  TUNING_WORLDS,
  clamp,
  freqToNoteInfo,
  leadLogToNorm,
  midiToLog,
  normToLeadLog
} from './constants.js';
import { curveValToY, sampleCurve } from './curves.js';
import {
  memoryPenaltyAt,
  normalizedPairDissonance,
  voiceNormalizedDissonance
} from './psychoacoustics.js';

function drawRoundedRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

export function createRenderer(dom, state) {
  const tCtx = dom.timelineCanvas.getContext('2d');
  const fCtx = dom.fieldCanvas.getContext('2d');
  const sCtx = dom.spectrumCanvas.getContext('2d');

  function resizeCanvases() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    [dom.timelineCanvas, dom.fieldCanvas, dom.spectrumCanvas].forEach((c) => {
      const rect = c.parentElement.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        c.width = Math.round(rect.width * dpr);
        c.height = Math.round(rect.height * dpr);
      }
    });
    drawMiniSpectrum();
  }

  function drawMiniSpectrum() {
    const c = dom.spectrumCanvas;
    if (!c.width || !c.height) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = c.width / dpr;
    const H = c.height / dpr;
    sCtx.save();
    sCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    sCtx.clearRect(0, 0, W, H);

    const maxR = Math.max(4, state.activeRatios[state.activeRatios.length - 1] * 1.08);
    const accent = TUNING_WORLDS[state.worldIdx].accent;

    for (let i = 0; i < state.activeRatios.length; i++) {
      const r = state.activeRatios[i];
      const a = state.activeAmps[i];
      const x = 10 + (r / maxR) * (W - 20);
      const barH = Math.max(4, a * (H - 18));
      sCtx.fillStyle = accent;
      sCtx.globalAlpha = 0.85;
      sCtx.fillRect(x - 2, H - 12 - barH, 4, barH);

      sCtx.fillStyle = '#94a3b8';
      sCtx.font = '500 8px "JetBrains Mono", monospace';
      sCtx.textAlign = 'center';
      if (i < 5) sCtx.fillText(r.toFixed(1), x, H - 2);
    }
    sCtx.restore();
  }

  function drawTimelineCanvas() {
    const c = dom.timelineCanvas;
    if (!c.width || !c.height) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = c.width / dpr;
    const H = c.height / dpr;
    const leftX = TIMELINE_LEFT_GUTTER;
    const plotW = W - leftX;
    const plotH = H - TIMELINE_TOP_RAIL - TIMELINE_BOT_PAD;

    tCtx.save();
    tCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    tCtx.clearRect(0, 0, W, H);

    // 1. Left Classical Pitch Staff Gutter
    tCtx.fillStyle = '#090f1d';
    tCtx.fillRect(0, 0, leftX, H);
    tCtx.strokeStyle = 'rgba(51, 65, 85, 0.7)';
    tCtx.lineWidth = 1;
    tCtx.beginPath();
    tCtx.moveTo(leftX, 0);
    tCtx.lineTo(leftX, H);
    tCtx.stroke();

    tCtx.fillStyle = '#64748b';
    tCtx.font = '600 9px "JetBrains Mono", monospace';
    tCtx.textAlign = 'center';
    tCtx.fillText('NOTE', leftX * 0.5, 15);

    for (const sn of STAFF_NOTES) {
      const logF = midiToLog(sn.midi);
      const norm = leadLogToNorm(logF);
      const y = TIMELINE_TOP_RAIL + (1 - norm) * plotH;

      tCtx.save();
      tCtx.strokeStyle = sn.isC ? 'rgba(56, 189, 248, 0.16)' : 'rgba(51, 65, 85, 0.22)';
      tCtx.lineWidth = sn.isC ? 1 : 0.75;
      if (!sn.isC) tCtx.setLineDash([2, 4]);
      tCtx.beginPath();
      tCtx.moveTo(leftX, y);
      tCtx.lineTo(W, y);
      tCtx.stroke();
      tCtx.restore();

      tCtx.fillStyle = sn.isC ? '#7dd3fc' : '#64748b';
      tCtx.font = sn.isC
        ? '700 9.5px "JetBrains Mono", monospace'
        : '500 9px "JetBrains Mono", monospace';
      tCtx.textAlign = 'right';
      tCtx.textBaseline = 'middle';
      tCtx.fillText(sn.label, leftX - 7, y);
    }
    tCtx.textBaseline = 'alphabetic';

    // 2. Top Playhead Scrub Rail + 8 Bar Columns
    tCtx.fillStyle = '#0b1222';
    tCtx.fillRect(leftX, 0, plotW, TIMELINE_TOP_RAIL);
    const barW = plotW / BARS;
    const curBar = Math.min(BARS - 1, Math.floor(state.playhead * BARS));

    for (let b = 0; b < BARS; b++) {
      const bx = leftX + b * barW;
      if (b === curBar) {
        tCtx.fillStyle = 'rgba(56, 189, 248, 0.065)';
        tCtx.fillRect(bx, TIMELINE_TOP_RAIL, barW, H - TIMELINE_TOP_RAIL);
      }
      if (b === state.loopBarIdx) {
        tCtx.fillStyle = 'rgba(56, 189, 248, 0.14)';
        tCtx.fillRect(bx, 0, barW, TIMELINE_TOP_RAIL);
      }
      tCtx.strokeStyle = b % 2 === 0 ? 'rgba(71, 85, 105, 0.45)' : 'rgba(51, 65, 85, 0.25)';
      tCtx.lineWidth = 1;
      tCtx.beginPath();
      tCtx.moveTo(bx, 0);
      tCtx.lineTo(bx, H);
      tCtx.stroke();

      tCtx.fillStyle = b === curBar ? '#38bdf8' : '#64748b';
      tCtx.font = '600 10px "JetBrains Mono", monospace';
      tCtx.textAlign = 'left';
      tCtx.fillText(`B${b + 1}`, bx + 6, 15);
    }

    tCtx.strokeStyle = 'rgba(51, 65, 85, 0.6)';
    tCtx.beginPath();
    tCtx.moveTo(leftX, TIMELINE_TOP_RAIL);
    tCtx.lineTo(W, TIMELINE_TOP_RAIL);
    tCtx.stroke();

    // 3. Lead (M) & Counter (C) Note Blocks aligned to the Left Pitch Staff (16th-note grid)
    const slotW = plotW / TOTAL_SIXTEENTHS;
    if (state.lead.enabled) {
      for (let s = 0; s < TOTAL_SIXTEENTHS; s++) {
        const n = state.songMelodyPlan[s];
        if (!n) continue;
        const nx = leftX + s * slotW;
        const visualDur = n.staccato ? Math.max(0.75, n.dur * 0.55) : n.dur;
        const nw = Math.max(4, visualDur * slotW - 2);
        const normVal =
          n.playedNorm !== undefined
            ? n.playedNorm
            : sampleCurve(state.curves.melody, (s + 0.5) / TOTAL_SIXTEENTHS);
        const ny = TIMELINE_TOP_RAIL + (1 - normVal) * plotH;
        const isNow = s === state.lastSixteenthIdx && state.lead.sounding;

        tCtx.fillStyle = isNow ? 'rgba(125, 211, 252, 0.95)' : 'rgba(56, 189, 248, 0.36)';
        drawRoundedRect(tCtx, nx + 0.5, ny - 5, nw, 10, 3);
        tCtx.fill();

        if (state.showNotes && (isNow || n.dur >= 4)) {
          const hz = n.playedHz || Math.pow(2, normToLeadLog(normVal));
          const ni = freqToNoteInfo(hz);
          tCtx.fillStyle = isNow ? '#e0f2fe' : 'rgba(186, 230, 253, 0.72)';
          tCtx.font = isNow
            ? '700 9px "JetBrains Mono", monospace'
            : '500 8px "JetBrains Mono", monospace';
          tCtx.textAlign = 'left';
          tCtx.fillText(isNow ? ni.compact : ni.name, nx + 2, ny - 7);
        }
      }
    }

    if (state.counter.enabled) {
      for (let s = 0; s < TOTAL_SIXTEENTHS; s++) {
        const cn = state.songCounterPlan[s];
        if (!cn) continue;
        const nx = leftX + s * slotW;
        const visualDur = cn.staccato ? Math.max(0.75, cn.dur * 0.55) : cn.dur;
        const nw = Math.max(4, visualDur * slotW - 2);
        const fallbackNorm = Math.max(
          0.06,
          sampleCurve(state.curves.melody, (s + 0.5) / TOTAL_SIXTEENTHS) - 0.17
        );
        const normVal = cn.playedNorm !== undefined ? Math.max(0.04, cn.playedNorm) : fallbackNorm;
        const ny = TIMELINE_TOP_RAIL + (1 - normVal) * plotH;
        const isNow = s === state.lastSixteenthIdx && state.counter.sounding;

        tCtx.fillStyle = isNow ? 'rgba(240, 171, 252, 0.94)' : 'rgba(232, 121, 249, 0.38)';
        drawRoundedRect(tCtx, nx + 0.5, ny - 3.5, nw, 7.5, 2.5);
        tCtx.fill();

        if (state.showNotes && isNow) {
          const hz = cn.playedHz || Math.pow(2, normToLeadLog(normVal));
          const ni = freqToNoteInfo(hz);
          tCtx.fillStyle = '#fae8ff';
          tCtx.font = '700 8.5px "JetBrains Mono", monospace';
          tCtx.textAlign = 'left';
          tCtx.fillText(ni.compact, nx + 2, ny + 12);
        }
      }
    }

    // 4. Draw all 4 directly-grabbable Automation Curves
    for (const key of CURVE_ORDER) {
      const meta = CURVE_META[key];
      const arr = state.curves[key];
      const isActive = state.draggingCurve === key || state.hoveredCurve === key;

      tCtx.save();
      tCtx.strokeStyle = meta.color;
      tCtx.lineWidth = isActive ? 3.2 : key === 'melody' ? 2.2 : 1.9;
      tCtx.globalAlpha = isActive ? 1.0 : 0.82;
      if (meta.dashed) tCtx.setLineDash([5, 4]);
      if (isActive) {
        tCtx.shadowColor = meta.color;
        tCtx.shadowBlur = 10;
      }
      tCtx.beginPath();
      for (let i = 0; i < CURVE_POINTS; i++) {
        const x = leftX + (i / (CURVE_POINTS - 1)) * plotW;
        const y = curveValToY(key, arr[i], H);
        if (i === 0) tCtx.moveTo(x, y);
        else tCtx.lineTo(x, y);
      }
      tCtx.stroke();
      tCtx.restore();
    }

    // 5. Playhead Line + Live Dots on all 4 curves
    const phX = leftX + state.playhead * plotW;
    tCtx.save();
    tCtx.strokeStyle = 'rgba(248, 250, 252, 0.85)';
    tCtx.lineWidth = 1.6;
    tCtx.beginPath();
    tCtx.moveTo(phX, TIMELINE_TOP_RAIL);
    tCtx.lineTo(phX, H);
    tCtx.stroke();

    tCtx.fillStyle = '#38bdf8';
    tCtx.beginPath();
    tCtx.moveTo(phX, 4);
    tCtx.lineTo(phX + 5.5, 12);
    tCtx.lineTo(phX, 20);
    tCtx.lineTo(phX - 5.5, 12);
    tCtx.closePath();
    tCtx.fill();

    for (const key of CURVE_ORDER) {
      const val = sampleCurve(state.curves[key], state.playhead);
      const py = curveValToY(key, val, H);
      tCtx.fillStyle = CURVE_META[key].color;
      tCtx.strokeStyle = '#060a13';
      tCtx.lineWidth = 1.5;
      tCtx.beginPath();
      tCtx.arc(phX, py, 4.2, 0, Math.PI * 2);
      tCtx.fill();
      tCtx.stroke();
    }
    tCtx.restore();

    // 6. Direct Hover / Drag Grab Handle Tooltip
    const focusKey =
      state.draggingCurve && state.draggingCurve !== 'scrub'
        ? state.draggingCurve
        : state.hoveredCurve;
    if (focusKey && state.hoverTimelineX >= leftX) {
      const normX = clamp((state.hoverTimelineX - leftX) / plotW, 0, 1);
      const val = sampleCurve(state.curves[focusKey], normX);
      const hy = curveValToY(focusKey, val, H);
      const meta = CURVE_META[focusKey];

      tCtx.save();
      tCtx.fillStyle = meta.color;
      tCtx.strokeStyle = '#ffffff';
      tCtx.lineWidth = 2;
      tCtx.beginPath();
      tCtx.arc(state.hoverTimelineX, hy, 6.5, 0, Math.PI * 2);
      tCtx.fill();
      tCtx.stroke();

      let txt = `${meta.label}: ${val.toFixed(2)}`;
      if (focusKey === 'melody') {
        const hz = Math.pow(2, normToLeadLog(val));
        const ni = freqToNoteInfo(hz);
        txt = `Melody: ${ni.compact} (${Math.round(hz)}Hz)`;
      }
      tCtx.font = '600 10px "JetBrains Mono", monospace';
      const tw = tCtx.measureText(txt).width + 14;
      const bx = Math.min(W - tw - 6, Math.max(leftX + 6, state.hoverTimelineX - tw * 0.5));
      const by = hy > TIMELINE_TOP_RAIL + 32 ? hy - 28 : hy + 14;
      tCtx.fillStyle = 'rgba(6, 10, 19, 0.92)';
      tCtx.strokeStyle = meta.color;
      tCtx.lineWidth = 1;
      drawRoundedRect(tCtx, bx, by, tw, 20, 6);
      tCtx.fill();
      tCtx.stroke();
      tCtx.fillStyle = '#f8fafc';
      tCtx.textAlign = 'left';
      tCtx.fillText(txt, bx + 7, by + 13);
      tCtx.restore();
    }

    tCtx.restore();
  }

  function drawFieldCanvas() {
    const c = dom.fieldCanvas;
    if (!c.width || !c.height) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = c.width / dpr;
    const H = c.height / dpr;
    const { top: topPad, bottom: botPad, left: leftPad, right: rightPad } = FIELD_PAD;
    const plotW = W - leftPad - rightPad;
    const plotH = H - topPad - botPad;

    const logToX = (xLog) => leftPad + ((xLog - MIN_LOG) / (MAX_LOG - MIN_LOG)) * plotW;
    const valToY = (normVal) => topPad + (1 - clamp(normVal, 0, 1)) * plotH;

    fCtx.save();
    fCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    fCtx.clearRect(0, 0, W, H);

    // 1. Subtle 12-TET Piano Grid & Classical Note Axis
    if (state.show12TET) {
      for (let midi = 42; midi <= 85; midi++) {
        const logF = midiToLog(midi);
        if (logF < MIN_LOG || logF > MAX_LOG) continue;
        const x = logToX(logF);
        const pc = midi % 12;
        const isC = pc === 0;
        const isBlack = [1, 3, 6, 8, 10].includes(pc);

        fCtx.strokeStyle = isC
          ? 'rgba(56, 189, 248, 0.22)'
          : isBlack
            ? 'rgba(30, 41, 59, 0.28)'
            : 'rgba(51, 65, 85, 0.22)';
        fCtx.lineWidth = isC ? 1.1 : 0.7;
        fCtx.beginPath();
        fCtx.moveTo(x, topPad);
        fCtx.lineTo(x, H - botPad);
        fCtx.stroke();
      }
    }

    for (const tk of FIELD_NOTE_TICKS) {
      const logF = midiToLog(tk.midi);
      if (logF < MIN_LOG || logF > MAX_LOG) continue;
      const x = logToX(logF);
      fCtx.fillStyle = tk.isC ? '#7dd3fc' : '#64748b';
      fCtx.font = tk.isC
        ? '700 9.5px "JetBrains Mono", monospace'
        : '500 8.5px "JetBrains Mono", monospace';
      fCtx.textAlign = 'center';
      fCtx.fillText(tk.label, x, H - botPad + 13);
    }

    // 2. Target Tension Horizontal Band
    const targetY = valToY(state.targetTension);
    fCtx.save();
    fCtx.strokeStyle = 'rgba(251, 113, 133, 0.35)';
    fCtx.setLineDash([5, 5]);
    fCtx.lineWidth = 1.2;
    fCtx.beginPath();
    fCtx.moveTo(leftPad, targetY);
    fCtx.lineTo(W - rightPad, targetY);
    fCtx.stroke();
    fCtx.restore();

    // 3. Spectral Memory Hills (amber repulsion glow)
    if (state.memoryHills.length && state.variationStrength > 0.02) {
      fCtx.save();
      fCtx.fillStyle = 'rgba(251, 191, 36, 0.12)';
      fCtx.beginPath();
      fCtx.moveTo(leftPad, H - botPad);
      for (let i = 0; i < FIELD_SAMPLES; i++) {
        const x = logToX(state.fieldX[i]);
        const pen = Math.min(0.45, memoryPenaltyAt(state.fieldX[i], state) * 0.38);
        fCtx.lineTo(x, valToY(pen));
      }
      fCtx.lineTo(W - rightPad, H - botPad);
      fCtx.closePath();
      fCtx.fill();
      fCtx.restore();
    }

    // 4. Plomp-Levelt Sensory Dissonance Landscape Curve
    const grad = fCtx.createLinearGradient(0, topPad, 0, H - botPad);
    grad.addColorStop(0, 'rgba(251, 113, 133, 0.30)');
    grad.addColorStop(0.55, 'rgba(139, 92, 246, 0.16)');
    grad.addColorStop(1, 'rgba(52, 211, 153, 0.04)');

    fCtx.beginPath();
    fCtx.moveTo(leftPad, H - botPad);
    for (let i = 0; i < FIELD_SAMPLES; i++) {
      fCtx.lineTo(logToX(state.fieldX[i]), valToY(state.fieldNorm[i]));
    }
    fCtx.lineTo(W - rightPad, H - botPad);
    fCtx.closePath();
    fCtx.fillStyle = grad;
    fCtx.fill();

    const strokeGrad = fCtx.createLinearGradient(0, topPad, 0, H - botPad);
    strokeGrad.addColorStop(0, '#fb7185');
    strokeGrad.addColorStop(0.55, '#a78bfa');
    strokeGrad.addColorStop(1, '#34d399');

    fCtx.beginPath();
    for (let i = 0; i < FIELD_SAMPLES; i++) {
      const x = logToX(state.fieldX[i]);
      const y = valToY(state.fieldNorm[i]);
      if (i === 0) fCtx.moveTo(x, y);
      else fCtx.lineTo(x, y);
    }
    fCtx.strokeStyle = strokeGrad;
    fCtx.lineWidth = 2.1;
    fCtx.stroke();

    // 5. Vertical Harmonic Arcs between Bass & Chord Voices
    for (let i = 0; i < state.voices.length; i++) {
      for (let j = i + 1; j < state.voices.length; j++) {
        const vi = state.voices[i];
        const vj = state.voices[j];
        const x1 = logToX(vi.x);
        const y1 = valToY(voiceNormalizedDissonance(vi.x, i, state));
        const x2 = logToX(vj.x);
        const y2 = valToY(voiceNormalizedDissonance(vj.x, j, state));
        const pd = normalizedPairDissonance(Math.pow(2, vi.x), Math.pow(2, vj.x), state);
        const midX = (x1 + x2) * 0.5;
        const midY = Math.min(y1, y2) - Math.max(16, Math.abs(x2 - x1) * 0.14);

        fCtx.save();
        fCtx.strokeStyle =
          pd < 0.34
            ? `rgba(52, 211, 153, ${0.42 - pd * 0.6})`
            : `rgba(251, 113, 133, ${Math.min(0.55, pd * 0.55)})`;
        fCtx.lineWidth = i === 0 ? 1.5 : 1.0;
        fCtx.beginPath();
        fCtx.moveTo(x1, y1);
        fCtx.quadraticCurveTo(midX, midY, x2, y2);
        fCtx.stroke();
        fCtx.restore();
      }
    }

    // 6. Lead (M) Horizontal Leap Arcs
    if (state.lead.enabled) {
      for (const lp of state.lead.leapHistory) {
        const alpha = Math.max(0, 1 - lp.age / 3.2);
        const x1 = logToX(lp.fromX);
        const x2 = logToX(lp.toX);
        const y1 = valToY(voiceNormalizedDissonance(lp.fromX, -1, state));
        const y2 = valToY(voiceNormalizedDissonance(lp.toX, -1, state));
        const midX = (x1 + x2) * 0.5;
        const midY = Math.min(y1, y2) - Math.max(24, Math.abs(x2 - x1) * 0.20);

        fCtx.save();
        fCtx.setLineDash([4, 4]);
        fCtx.strokeStyle = `rgba(56, 189, 248, ${0.65 * alpha})`;
        fCtx.lineWidth = 1.6;
        fCtx.beginPath();
        fCtx.moveTo(x1, y1);
        fCtx.quadraticCurveTo(midX, midY, x2, y2);
        fCtx.stroke();
        if (alpha > 0.35) {
          fCtx.fillStyle = `rgba(186, 230, 253, ${alpha})`;
          fCtx.font = '600 9px "JetBrains Mono", monospace';
          fCtx.textAlign = 'center';
          fCtx.fillText(
            `${lp.up ? '↗' : '↘'} ${lp.ratio.toFixed(2)}×`,
            midX,
            Math.max(topPad + 10, midY + 4)
          );
        }
        fCtx.restore();
      }
    }

    // 7. Counter-Melody (C) Leap Arcs + Luminous M ↔ C Counterpoint Bridge
    if (state.counter.enabled) {
      for (const lp of state.counter.leapHistory) {
        const alpha = Math.max(0, 1 - lp.age / 3.2);
        const x1 = logToX(lp.fromX);
        const x2 = logToX(lp.toX);
        const y1 = valToY(voiceNormalizedDissonance(lp.fromX, -1, state));
        const y2 = valToY(voiceNormalizedDissonance(lp.toX, -1, state));
        const midX = (x1 + x2) * 0.5;
        const midY = Math.min(y1, y2) - Math.max(20, Math.abs(x2 - x1) * 0.18);

        fCtx.save();
        fCtx.setLineDash([3, 4]);
        fCtx.strokeStyle = `rgba(232, 121, 249, ${0.58 * alpha})`;
        fCtx.lineWidth = 1.5;
        fCtx.beginPath();
        fCtx.moveTo(x1, y1);
        fCtx.quadraticCurveTo(midX, midY, x2, y2);
        fCtx.stroke();
        fCtx.restore();
      }

      if (state.lead.enabled && (state.lead.sounding || state.counter.sounding)) {
        const lx = logToX(state.lead.x);
        const ly = valToY(voiceNormalizedDissonance(state.lead.x, -1, state));
        const cx = logToX(state.counter.x);
        const cy = valToY(voiceNormalizedDissonance(state.counter.x, -1, state));
        const midX = (lx + cx) * 0.5;
        const midY = Math.min(ly, cy) - Math.max(34, Math.abs(lx - cx) * 0.22);
        const bothNow = state.lead.sounding && state.counter.sounding;

        fCtx.save();
        const bGrad = fCtx.createLinearGradient(cx, cy, lx, ly);
        bGrad.addColorStop(0, bothNow ? 'rgba(232, 121, 249, 0.82)' : 'rgba(232, 121, 249, 0.34)');
        bGrad.addColorStop(1, bothNow ? 'rgba(56, 189, 248, 0.82)' : 'rgba(56, 189, 248, 0.34)');
        fCtx.strokeStyle = bGrad;
        fCtx.lineWidth = bothNow ? 2.2 : 1.3;
        fCtx.beginPath();
        fCtx.moveTo(cx, cy);
        fCtx.quadraticCurveTo(midX, midY, lx, ly);
        fCtx.stroke();

        if (bothNow) {
          const ratio = Math.pow(2, Math.abs(state.lead.x - state.counter.x));
          fCtx.fillStyle = 'rgba(245, 208, 254, 0.95)';
          fCtx.font = '600 9px "JetBrains Mono", monospace';
          fCtx.textAlign = 'center';
          fCtx.fillText(`M↔C ${ratio.toFixed(2)}×`, midX, Math.max(topPad + 12, midY - 2));
        }
        fCtx.restore();
      }
    }

    // 8. Bass (B) & Chord Voice Orbs (2..N)
    for (let i = 0; i < state.voices.length; i++) {
      const v = state.voices[i];
      const vx = logToX(v.x);
      const vy = valToY(voiceNormalizedDissonance(v.x, i, state));
      const r = (state.draggingVoiceIdx === i ? 14 : i === 0 ? 11.5 : 9.5) + v.pulseEnv * 3.5;
      const hz = Math.pow(2, v.x);
      const ni = freqToNoteInfo(hz);

      fCtx.save();
      fCtx.strokeStyle = v.color;
      fCtx.globalAlpha = 0.22;
      fCtx.setLineDash([2, 3]);
      fCtx.beginPath();
      fCtx.moveTo(vx, vy + r);
      fCtx.lineTo(vx, H - botPad);
      fCtx.stroke();
      fCtx.restore();

      fCtx.save();
      fCtx.beginPath();
      fCtx.arc(vx, vy, r + 7, 0, Math.PI * 2);
      fCtx.fillStyle = v.color;
      fCtx.globalAlpha = 0.16 + v.pulseEnv * 0.22;
      fCtx.fill();

      fCtx.globalAlpha = 1;
      fCtx.shadowColor = v.color;
      fCtx.shadowBlur = 14;
      fCtx.fillStyle = v.color;
      fCtx.strokeStyle = v.pinned ? '#fbbf24' : '#ffffff';
      fCtx.lineWidth = v.pinned ? 2.4 : 1.5;
      fCtx.beginPath();
      fCtx.arc(vx, vy, r, 0, Math.PI * 2);
      fCtx.fill();
      fCtx.stroke();

      fCtx.shadowBlur = 0;
      fCtx.fillStyle = '#060a13';
      fCtx.font = '800 9.5px "Inter", sans-serif';
      fCtx.textAlign = 'center';
      fCtx.textBaseline = 'middle';
      fCtx.fillText(i === 0 ? 'B' : `${i + 1}`, vx, vy + 0.5);

      fCtx.textBaseline = 'alphabetic';
      const lbl = state.showNotes ? ni.compact : `${Math.round(hz)}Hz`;
      fCtx.font = '600 9.5px "JetBrains Mono", monospace';
      const tw = fCtx.measureText(lbl).width + 8;
      const lx = Math.max(leftPad + 2, Math.min(W - rightPad - tw - 2, vx - tw * 0.5));
      const ly = vy + r + 15;
      fCtx.fillStyle = 'rgba(6, 10, 19, 0.82)';
      drawRoundedRect(fCtx, lx, ly - 10, tw, 13, 4);
      fCtx.fill();
      fCtx.fillStyle = state.showNotes ? (ni.isClose12TET ? '#a7f3d0' : '#fde68a') : '#e2e8f0';
      fCtx.textAlign = 'center';
      fCtx.fillText(lbl, lx + tw * 0.5, ly);
      fCtx.restore();
    }

    // 9. Lead Melody Diamond (◆ M)
    if (state.lead.enabled) {
      const lead = state.lead;
      const lx = logToX(lead.x);
      const ly = valToY(voiceNormalizedDissonance(lead.x, -1, state));
      const r = (state.draggingVoiceIdx === -2 ? 15 : 10.5) + lead.pulseEnv * 4.5;
      const isRest = !lead.sounding && state.draggingVoiceIdx !== -2;
      const hz = Math.pow(2, lead.x);
      const ni = freqToNoteInfo(hz);

      fCtx.save();
      fCtx.beginPath();
      fCtx.arc(lx, ly, r + 9, 0, Math.PI * 2);
      fCtx.fillStyle = '#38bdf8';
      fCtx.globalAlpha = isRest ? 0.08 : 0.22 + lead.pulseEnv * 0.25;
      fCtx.fill();

      fCtx.globalAlpha = isRest ? 0.52 : 1.0;
      fCtx.shadowColor = '#38bdf8';
      fCtx.shadowBlur = isRest ? 5 : 18;
      fCtx.fillStyle = isRest ? '#0284c7' : '#7dd3fc';
      fCtx.strokeStyle = '#ffffff';
      fCtx.lineWidth = 1.6;
      fCtx.beginPath();
      fCtx.moveTo(lx, ly - r);
      fCtx.lineTo(lx + r, ly);
      fCtx.lineTo(lx, ly + r);
      fCtx.lineTo(lx - r, ly);
      fCtx.closePath();
      fCtx.fill();
      fCtx.stroke();

      fCtx.shadowBlur = 0;
      fCtx.fillStyle = '#060a13';
      fCtx.font = '800 9.5px "Inter", sans-serif';
      fCtx.textAlign = 'center';
      fCtx.textBaseline = 'middle';
      fCtx.fillText('M', lx, ly + 0.5);

      fCtx.textBaseline = 'alphabetic';
      const lbl = isRest ? 'rest' : state.showNotes ? ni.compact : `${Math.round(hz)}Hz`;
      fCtx.font = '700 10px "JetBrains Mono", monospace';
      const tw = fCtx.measureText(lbl).width + 10;
      const bx = Math.max(leftPad + 2, Math.min(W - rightPad - tw - 2, lx - tw * 0.5));
      const by = Math.max(topPad + 12, ly - r - 8);
      fCtx.fillStyle = 'rgba(6, 10, 19, 0.86)';
      drawRoundedRect(fCtx, bx, by - 11, tw, 14, 4);
      fCtx.fill();
      fCtx.fillStyle = isRest ? 'rgba(125, 211, 252, 0.55)' : '#e0f2fe';
      fCtx.fillText(lbl, bx + tw * 0.5, by);
      fCtx.restore();
    }

    // 10. Counter-Melody Hexagon (⬡ C)
    if (state.counter.enabled) {
      const counter = state.counter;
      const cx = logToX(counter.x);
      const cy = valToY(voiceNormalizedDissonance(counter.x, -1, state));
      const r = (state.draggingVoiceIdx === -3 ? 14 : 9.5) + counter.pulseEnv * 4.5;
      const isRest = !counter.sounding && state.draggingVoiceIdx !== -3;
      const hz = Math.pow(2, counter.x);
      const ni = freqToNoteInfo(hz);

      fCtx.save();
      fCtx.beginPath();
      fCtx.arc(cx, cy, r + 8, 0, Math.PI * 2);
      fCtx.fillStyle = '#e879f9';
      fCtx.globalAlpha = isRest ? 0.07 : 0.20 + counter.pulseEnv * 0.25;
      fCtx.fill();

      fCtx.globalAlpha = isRest ? 0.52 : 1.0;
      fCtx.shadowColor = '#e879f9';
      fCtx.shadowBlur = isRest ? 5 : 18;
      fCtx.fillStyle = isRest ? '#c026d3' : '#f0abfc';
      fCtx.strokeStyle = '#ffffff';
      fCtx.lineWidth = 1.5;
      fCtx.beginPath();
      for (let k = 0; k < 6; k++) {
        const ang = (Math.PI / 3) * k - Math.PI / 6;
        const vx = cx + Math.cos(ang) * r;
        const vy = cy + Math.sin(ang) * r;
        if (k === 0) fCtx.moveTo(vx, vy);
        else fCtx.lineTo(vx, vy);
      }
      fCtx.closePath();
      fCtx.fill();
      fCtx.stroke();

      fCtx.shadowBlur = 0;
      fCtx.fillStyle = '#060a13';
      fCtx.font = '800 9.5px "Inter", sans-serif';
      fCtx.textAlign = 'center';
      fCtx.textBaseline = 'middle';
      fCtx.fillText('C', cx, cy + 0.5);

      fCtx.textBaseline = 'alphabetic';
      const lbl = isRest ? 'rest' : state.showNotes ? ni.compact : `${Math.round(hz)}Hz`;
      fCtx.font = '700 9.5px "JetBrains Mono", monospace';
      const tw = fCtx.measureText(lbl).width + 10;
      const bx = Math.max(leftPad + 2, Math.min(W - rightPad - tw - 2, cx - tw * 0.5));
      const by = Math.max(topPad + 12, cy - r - 8);
      fCtx.fillStyle = 'rgba(6, 10, 19, 0.86)';
      drawRoundedRect(fCtx, bx, by - 11, tw, 14, 4);
      fCtx.fill();
      fCtx.fillStyle = isRest ? 'rgba(240, 171, 252, 0.52)' : '#fae8ff';
      fCtx.fillText(lbl, bx + tw * 0.5, by);
      fCtx.restore();
    }

    // 11. Click Ripples
    for (const rp of state.ripples) {
      fCtx.save();
      fCtx.strokeStyle = `rgba(56, 189, 248, ${Math.max(0, 1 - rp.age * 1.8)})`;
      fCtx.lineWidth = 1.5;
      fCtx.beginPath();
      fCtx.arc(rp.x, rp.y, 8 + rp.age * 42, 0, Math.PI * 2);
      fCtx.stroke();
      fCtx.restore();
    }

    fCtx.restore();
  }

  return {
    resizeCanvases,
    drawMiniSpectrum,
    drawTimelineCanvas,
    drawFieldCanvas
  };
}
