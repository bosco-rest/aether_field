import {
  COUNTER_MAX_LOG,
  COUNTER_MIN_LOG,
  LEAD_MAX_LOG,
  LEAD_MIN_LOG,
  MAX_LOG,
  MIN_LOG,
  TOTAL_EIGHTHS,
  VOICE_COLORS,
  clamp,
  normToLeadLog
} from './constants.js';
import { sampleCurve } from './curves.js';
import {
  crossVoiceDissonance,
  depositMemory,
  memoryPenaltyAt,
  normalizedPairDissonance,
  recomputeFieldCurve,
  spectralCoherence
} from './psychoacoustics.js';
import { state as defaultState } from './state.js';

const RHYTHM_TEMPLATES_A = [
  [{ s: 0, d: 3, a: 0.96, st: 0 }, { s: 3, d: 2, a: 0.74, st: 1 }, { s: 5, d: 2, a: 0.82, st: 1 }, { s: 8, d: 3, a: 0.90, st: -1 }, { s: 11, d: 2, a: 0.72, st: -1 }],
  [{ s: 0, d: 2, a: 0.94, st: 0 }, { s: 2, d: 2, a: 0.78, st: 1 }, { s: 4, d: 3, a: 0.88, st: 1 }, { s: 8, d: 2, a: 0.84, st: -1 }, { s: 10, d: 3, a: 0.82, st: 1 }],
  [{ s: 0, d: 4, a: 0.95, st: 0 }, { s: 4, d: 2, a: 0.76, st: 1 }, { s: 6, d: 2, a: 0.80, st: -1 }, { s: 8, d: 3, a: 0.90, st: 1 }, { s: 12, d: 2, a: 0.70, st: -1 }],
  [{ s: 0, d: 2, a: 0.94, st: 0 }, { s: 3, d: 2, a: 0.80, st: 1 }, { s: 5, d: 3, a: 0.86, st: -1 }, { s: 9, d: 2, a: 0.78, st: 1 }, { s: 11, d: 3, a: 0.85, st: -1 }]
];

const RHYTHM_TEMPLATES_B = [
  [{ s: 0, d: 2, a: 0.96, st: 1 }, { s: 2, d: 1, a: 0.72, st: 1 }, { s: 3, d: 3, a: 0.90, st: 1 }, { s: 6, d: 2, a: 0.80, st: -1 }, { s: 8, d: 3, a: 0.92, st: -1 }, { s: 11, d: 2, a: 0.76, st: -1 }],
  [{ s: 0, d: 3, a: 0.96, st: 1 }, { s: 3, d: 2, a: 0.82, st: 1 }, { s: 6, d: 2, a: 0.78, st: -1 }, { s: 8, d: 2, a: 0.88, st: 1 }, { s: 10, d: 3, a: 0.84, st: -1 }],
  [{ s: 0, d: 2, a: 0.94, st: 1 }, { s: 2, d: 2, a: 0.84, st: 1 }, { s: 4, d: 2, a: 0.88, st: -1 }, { s: 6, d: 2, a: 0.76, st: 1 }, { s: 8, d: 4, a: 0.92, st: -1 }]
];

export function initVoices(count, state = defaultState) {
  state.voiceCount = count;
  const rootLog = state.homeBaseLog + state.driftOffsetOct;
  state.currentRootLog = rootLog;
  const octLog = Math.log2(Math.max(1.38, state.pseudoOctaveRatio));
  const g = state.grammar;

  const defaultOffsets = [
    0,
    Math.log2(g.dominant),
    octLog,
    octLog + Math.log2(g.mediant),
    octLog + Math.log2(g.color)
  ];

  const prevPins = state.voices.map((v) => v.pinned);
  state.voices = [];
  for (let i = 0; i < count; i++) {
    const x = clamp(rootLog + (defaultOffsets[i] || octLog), MIN_LOG + 0.06, MAX_LOG - 0.15);
    state.voices.push({
      id: i,
      x,
      targetX: x,
      pinned: prevPins[i] || false,
      pulseEnv: 0,
      color: VOICE_COLORS[i % VOICE_COLORS.length]
    });
  }
  recomputeFieldCurve(state);
}

/**
 * Smoothly re-voices Bass (0) + Chord Voices (1..N-1) when entering a new bar root.
 * Returns an array of triggered voice descriptors so the caller can trigger audio.
 */
export function solveChordTransition(barIdx, state = defaultState, rng = Math.random) {
  const bar = state.bars[barIdx];
  const funcRatio = state.grammar[bar.root] || 1.0;
  const octLog = Math.log2(Math.max(1.38, state.pseudoOctaveRatio));
  const triggered = [];

  // Handle tonal gravity / subtle drift across loop cycles
  if (state.driftMode === 'anchored') {
    state.driftOffsetOct *= 0.85;
  } else if (state.driftMode === 'free') {
    state.driftOffsetOct += (rng() - 0.5) * 0.015 * state.variationStrength;
    state.driftOffsetOct = clamp(state.driftOffsetOct, -0.35, 0.35);
  } else if (state.driftMode === 'escher_up') {
    state.driftOffsetOct += 0.022;
    if (state.driftOffsetOct > octLog) state.driftOffsetOct -= octLog;
  } else if (state.driftMode === 'escher_down') {
    state.driftOffsetOct -= 0.022;
    if (state.driftOffsetOct < -octLog) state.driftOffsetOct += octLog;
  }

  let bassLog = state.homeBaseLog + state.driftOffsetOct + Math.log2(funcRatio);
  // Keep bass in a warm, rich lower register (98 Hz – 215 Hz)
  while (bassLog > Math.log2(215)) bassLog -= octLog;
  while (bassLog < Math.log2(98)) bassLog += octLog;
  state.currentRootLog = bassLog;

  if (state.voices.length > 0 && !state.voices[0].pinned && state.draggingVoiceIdx !== 0) {
    state.voices[0].targetX = bassLog;
    state.voices[0].pulseEnv = 1.0;
    triggered.push({ voiceIdx: 0, freqHz: Math.pow(2, bassLog), feel: bar.feel, velocity: 0.96 });
  }

  // Build acoustic valley candidates above Bass for upper chord voices
  const candidates = [];
  for (let oct = 0; oct <= 2; oct++) {
    for (const sr of state.emergentScaleRatios) {
      const cx = bassLog + Math.log2(sr) + oct * octLog;
      if (cx >= bassLog + 0.24 && cx <= Math.log2(640)) {
        candidates.push(cx);
      }
    }
  }
  if (!candidates.length) candidates.push(bassLog + octLog * 0.5, bassLog + octLog);

  const chosen = state.voices.length ? [state.voices[0].targetX] : [bassLog];
  const desiredT = state.targetTension;

  for (let vIdx = 1; vIdx < state.voices.length; vIdx++) {
    const v = state.voices[vIdx];
    if (v.pinned || state.draggingVoiceIdx === vIdx) {
      chosen.push(v.x);
      continue;
    }
    // Ideal register band per chord voice (spread cleanly without muddiness)
    const idealBand = bassLog + octLog * (0.52 + (vIdx - 1) * 0.34);
    let bestX = v.x;
    let bestE = Infinity;

    for (const cx of candidates) {
      const fCand = Math.pow(2, cx);
      let pairD = 0;
      let pairCoh = 0;
      let crowding = 0;
      for (let j = 0; j < chosen.length; j++) {
        const fOther = Math.pow(2, chosen[j]);
        const w = j === 0 ? 1.5 : 1.0;
        pairD += normalizedPairDissonance(fCand, fOther, state) * w;
        pairCoh += spectralCoherence(fCand, fOther, state) * w;
        const sep = Math.abs(cx - chosen[j]);
        if (sep < 0.13) crowding += 3.8 * Math.pow((0.13 - sep) / 0.13, 2) + 0.8;
      }
      const avgD = pairD / (chosen.length + 0.5);
      const avgCoh = pairCoh / (chosen.length + 0.5);

      const eTens = 2.6 * Math.pow(avgD - desiredT * 0.85, 2) - 0.55 * avgCoh;
      const eVl = 0.85 * Math.pow(cx - v.x, 2);
      const eReg = 0.72 * Math.pow(cx - idealBand, 2);
      const eMem = 0.35 * memoryPenaltyAt(cx, state);
      const jitter = state.variationStrength > 0.01 ? (rng() - 0.5) * 0.10 * state.variationStrength : 0;

      const energy = eTens + eVl + eReg + eMem + crowding + jitter;
      if (energy < bestE) {
        bestE = energy;
        bestX = cx;
      }
    }

    v.targetX = bestX;
    v.pulseEnv = 0.9;
    chosen.push(bestX);
    depositMemory(bestX, 0.25, state);
    triggered.push({ voiceIdx: vIdx, freqHz: Math.pow(2, bestX), feel: bar.feel, velocity: 0.78 });
  }

  recomputeFieldCurve(state);
  return triggered;
}

/**
 * Generates a fresh 2-bar rhythmic + contour motif pair (A and contrasting B)
 * with deliberate rests so the melody breathes like real music.
 */
export function generateMotifSeeds(state = defaultState, rng = Math.random) {
  state.motifSeedA = RHYTHM_TEMPLATES_A[Math.floor(rng() * RHYTHM_TEMPLATES_A.length)].map((o) => ({ ...o }));
  state.motifSeedB = RHYTHM_TEMPLATES_B[Math.floor(rng() * RHYTHM_TEMPLATES_B.length)].map((o) => ({ ...o }));
  buildSongMelodyPlan(state);
}

/**
 * Expands the 2-bar motif seeds into a full 8-bar A - A' - B - A'' song form.
 */
export function buildSongMelodyPlan(state = defaultState) {
  const plan = new Array(TOTAL_EIGHTHS).fill(null);

  // Phrase 0: A (Statement, Bars 1-2)
  for (const n of state.motifSeedA) {
    plan[n.s] = {
      slot: n.s,
      dur: n.d,
      accent: n.a,
      step: n.st,
      phrase: 0,
      isCadence: false,
      isQuestion: false
    };
  }

  // Phrase 1: A' (Question, Bars 3-4) — repeats A with rising ending
  state.motifSeedA.forEach((n, idx) => {
    const isLast = idx === state.motifSeedA.length - 1;
    plan[16 + n.s] = {
      slot: n.s,
      dur: isLast ? Math.min(4, n.d + 1) : n.d,
      accent: n.a,
      step: isLast ? 1 : n.st,
      phrase: 1,
      isCadence: false,
      isQuestion: isLast
    };
  });

  // Phrase 2: B (Contrast / Climax, Bars 5-6)
  for (const n of state.motifSeedB) {
    plan[32 + n.s] = {
      slot: n.s,
      dur: n.d,
      accent: n.a,
      step: n.st,
      phrase: 2,
      isCadence: false,
      isQuestion: false
    };
  }

  // Phrase 3: A'' (Return & Home Resolution, Bars 7-8)
  state.motifSeedA.forEach((n, idx) => {
    const isLast = idx === state.motifSeedA.length - 1;
    if (isLast) {
      const cadenceSlot = Math.min(10, n.s);
      plan[48 + cadenceSlot] = {
        slot: cadenceSlot,
        dur: 5,
        accent: 0.96,
        step: -1,
        phrase: 3,
        isCadence: true,
        isQuestion: false
      };
    } else {
      plan[48 + n.s] = {
        slot: n.s,
        dur: n.d,
        accent: n.a,
        step: n.st,
        phrase: 3,
        isCadence: false,
        isQuestion: false
      };
    }
  });

  state.songMelodyPlan = plan;
  buildSongCounterPlan(state);
}

/**
 * Builds the corresponding 8-bar Counter-Melody (C) rhythmic plan from Lead (M):
 *  - 'echo'     : Call & Response (answers in Lead's rests & long holds, unites at cadence)
 *  - 'contrary' : Syncopated counterpoint moving in opposite direction to Lead
 *  - 'duet'     : Partner harmony phrasing alongside Lead
 */
export function buildSongCounterPlan(state = defaultState) {
  const cPlan = new Array(TOTAL_EIGHTHS).fill(null);
  const mPlan = state.songMelodyPlan;
  const style = state.counter.style;

  if (style === 'duet') {
    for (let s = 0; s < TOTAL_EIGHTHS; s++) {
      const mn = mPlan[s];
      if (!mn || s === 0) continue;
      cPlan[s] = {
        slot: mn.slot,
        dur: mn.dur,
        accent: mn.accent * 0.85,
        step: mn.step,
        phrase: mn.phrase,
        isCadence: mn.isCadence,
        isQuestion: mn.isQuestion,
        role: 'duet'
      };
    }
    state.songCounterPlan = cPlan;
    return;
  }

  if (style === 'contrary') {
    for (let phrase = 0; phrase < 4; phrase++) {
      const base = phrase * 16;
      const phraseNotes = [];
      for (let k = 0; k < 16; k++) {
        if (mPlan[base + k]) phraseNotes.push({ k, spec: mPlan[base + k] });
      }
      for (let i = 0; i < phraseNotes.length; i++) {
        const { k, spec } = phraseNotes[i];
        if (spec.isCadence) {
          cPlan[base + k] = {
            slot: k,
            dur: spec.dur,
            accent: 0.90,
            step: 1,
            phrase,
            isCadence: true,
            isQuestion: false,
            role: 'contrary'
          };
          continue;
        }
        const nextK = i + 1 < phraseNotes.length ? phraseNotes[i + 1].k : 16;
        const offset = nextK - k >= 3 ? 2 : 1;
        const targetK = k + offset;
        if (targetK < 15 && !mPlan[base + targetK] && !cPlan[base + targetK]) {
          const dur = clamp(nextK - targetK + 1, 2, 4);
          cPlan[base + targetK] = {
            slot: targetK,
            dur,
            accent: Math.max(0.62, spec.accent * 0.84),
            step: -(spec.step || 1),
            phrase,
            isCadence: false,
            isQuestion: spec.isQuestion,
            role: 'contrary'
          };
        }
      }
    }
    state.songCounterPlan = cPlan;
    return;
  }

  // Default 'echo' — Musical Call & Response
  const leadBusy = new Uint8Array(TOTAL_EIGHTHS);
  for (let s = 0; s < TOTAL_EIGHTHS; s++) {
    const mn = mPlan[s];
    if (!mn) continue;
    const cover = Math.min(mn.dur, 2);
    for (let d = 0; d < cover && s + d < TOTAL_EIGHTHS; d++) leadBusy[s + d] = 1;
  }

  for (let phrase = 0; phrase < 4; phrase++) {
    const base = phrase * 16;
    let k = 2; // Let Lead state its opening call first
    while (k < 15) {
      if (leadBusy[base + k]) {
        k++;
        continue;
      }
      const startK = k;
      while (k < 16 && !leadBusy[base + k]) k++;
      const gapLen = k - startK;

      if (gapLen >= 3) {
        const d1 = Math.min(2, gapLen - 1);
        const d2 = Math.min(3, Math.max(2, gapLen - d1));
        const mirrorSign = phrase === 2 ? 1 : -1;
        cPlan[base + startK] = {
          slot: startK,
          dur: d1,
          accent: 0.84,
          step: mirrorSign,
          phrase,
          isCadence: false,
          isQuestion: false,
          role: 'echo'
        };
        const s2 = startK + d1;
        if (s2 < 15) {
          cPlan[base + s2] = {
            slot: s2,
            dur: d2,
            accent: 0.72,
            step: -mirrorSign,
            phrase,
            isCadence: false,
            isQuestion: phrase === 1 && s2 >= 12,
            role: 'echo'
          };
        }
      } else if (gapLen === 2 && (phrase === 2 || startK >= 8)) {
        cPlan[base + startK] = {
          slot: startK,
          dur: 2,
          accent: 0.76,
          step: -1,
          phrase,
          isCadence: false,
          isQuestion: false,
          role: 'echo'
        };
      }
    }
    // Final cadence duet in Phrase A''
    if (phrase === 3) {
      for (let s = 48; s < 64; s++) {
        if (mPlan[s] && mPlan[s].isCadence) {
          cPlan[s] = {
            slot: s - 48,
            dur: mPlan[s].dur,
            accent: 0.90,
            step: 1,
            phrase: 3,
            isCadence: true,
            isQuestion: false,
            role: 'cadence'
          };
        }
      }
    }
  }
  state.songCounterPlan = cPlan;
}

/**
 * Solves microtonal pitch for Lead Melody (M) combining:
 *  - Melody contour curve pull
 *  - Vertical consonance + coherence with active Bass & Chords
 *  - Horizontal sequential affinity & Narmour gap-fill after leaps
 *  - Home gravity on final cadence
 */
export function solveMelodyNote(noteSpec, normPos, state = defaultState, rng = Math.random) {
  const lead = state.lead;
  const rootLog = state.currentRootLog;
  const rootHz = Math.pow(2, rootLog);
  const octLog = Math.log2(Math.max(1.38, state.pseudoOctaveRatio));
  const contourLog = normToLeadLog(sampleCurve(state.curves.melody, normPos));

  const styleStep = lead.style === 'lyrical' ? 0.14 : lead.style === 'leaps' ? 0.28 : 0.20;
  let desiredDirLog = lead.x + (noteSpec.step || 0) * styleStep;
  // Narmour gap-fill: after a wide leap, pull gently back inside the gap
  if (Math.abs(lead.lastLeap) > 0.34) {
    desiredDirLog = lead.x - Math.sign(lead.lastLeap) * 0.16;
  }

  const candidates = [];
  for (let oct = 0; oct <= 3; oct++) {
    for (const sr of state.emergentScaleRatios) {
      const cx = rootLog + Math.log2(sr) + oct * octLog;
      if (cx >= LEAD_MIN_LOG - 0.04 && cx <= LEAD_MAX_LOG + 0.04) {
        candidates.push({
          x: cx,
          isHomeOct: Math.abs(sr - 1.0) < 0.03 || Math.abs(sr - state.pseudoOctaveRatio) < 0.04
        });
      }
    }
  }
  if (!candidates.length) candidates.push({ x: contourLog, isHomeOct: false });

  let bestX = contourLog;
  let bestE = Infinity;
  const prevHz = Math.pow(2, lead.x);
  const dSpan = Math.max(0.03, state.dissonanceMax - state.dissonanceMin);

  for (const cand of candidates) {
    const cx = cand.x;
    const fCand = Math.pow(2, cx);

    // 1. Vertical harmony with Bass + Chords
    let rawD = crossVoiceDissonance(fCand, rootHz, state) * 1.6;
    let wSum = 1.6;
    for (let i = 1; i < state.voices.length; i++) {
      rawD += crossVoiceDissonance(fCand, Math.pow(2, state.voices[i].x), state) * 0.7;
      wSum += 0.7;
    }
    const normD = clamp((rawD / wSum - state.dissonanceMin) / dSpan, 0, 1.25);
    const desiredD = noteSpec.isCadence
      ? 0.02
      : noteSpec.isQuestion
        ? Math.min(0.55, state.targetTension + 0.18)
        : state.targetTension * 0.78;
    const eVert = 2.4 * Math.pow(normD - desiredD, 2) - 0.52 * spectralCoherence(fCand, rootHz, state);

    // 2. Contour tracking + horizontal smoothness / gap-fill
    const eContour = 2.1 * Math.pow(cx - contourLog, 2);
    const eDir = 0.85 * Math.pow(cx - desiredDirLog, 2);
    const stepDist = Math.abs(cx - lead.x);
    const repeatPen = stepDist < 0.025 && !noteSpec.isCadence ? 0.35 : 0;
    const leapWeight = lead.style === 'lyrical' ? 1.15 : lead.style === 'leaps' ? 0.25 : 0.60;
    const leapPen = leapWeight * stepDist * stepDist;
    const eHoriz = 0.42 * normalizedPairDissonance(fCand, prevHz, state);

    // 3. Cadential resolution to Home
    const eCadence = noteSpec.isCadence && cand.isHomeOct ? -1.6 * state.homeGravity : 0;

    const jitter = state.variationStrength > 0.01 ? (rng() - 0.5) * 0.12 * state.variationStrength : 0;
    const energy = eVert + eContour + eDir + leapPen + repeatPen + eHoriz + eCadence + jitter;
    if (energy < bestE) {
      bestE = energy;
      bestX = cx;
    }
  }
  return bestX;
}

/**
 * Solves microtonal pitch for Counter-Melody (C) using scaleless counterpoint physics.
 */
export function solveCounterNote(noteSpec, normPos, state = defaultState, rng = Math.random) {
  const counter = state.counter;
  const lead = state.lead;
  const rootLog = state.currentRootLog;
  const rootHz = Math.pow(2, rootLog);
  const octLog = Math.log2(Math.max(1.38, state.pseudoOctaveRatio));

  const contourLog = normToLeadLog(sampleCurve(state.curves.melody, normPos));
  const leadRefLog = lead.enabled ? lead.x : contourLog;
  const leadRefHz = Math.pow(2, leadRefLog);

  const idealCenterLog = clamp(
    leadRefLog - octLog * 0.34,
    COUNTER_MIN_LOG + 0.08,
    COUNTER_MAX_LOG - 0.10
  );

  const stepSize = counter.style === 'duet' ? 0.14 : 0.17;
  let targetDirLog = counter.x + (noteSpec.step || 0) * stepSize;
  if (counter.style !== 'duet' && Math.abs(lead.lastLeap) > 0.10) {
    targetDirLog = counter.x - Math.sign(lead.lastLeap) * Math.min(0.28, Math.abs(lead.lastLeap) * 0.65);
  }

  const candidates = [];
  for (let oct = 0; oct <= 2; oct++) {
    for (const sr of state.emergentScaleRatios) {
      const cx = rootLog + Math.log2(sr) + oct * octLog;
      if (cx >= COUNTER_MIN_LOG - 0.05 && cx <= COUNTER_MAX_LOG + 0.05) {
        candidates.push({
          x: cx,
          isHarmonicPartner: sr > 1.14 && sr < state.pseudoOctaveRatio * 0.88
        });
      }
    }
  }
  // Also include direct spectral sub-harmonies relative to Lead (M)
  for (const sr of state.emergentScaleRatios) {
    if (sr < 1.12 || sr > state.pseudoOctaveRatio * 0.92) continue;
    const cx = leadRefLog - Math.log2(sr);
    if (cx >= COUNTER_MIN_LOG && cx <= COUNTER_MAX_LOG) {
      candidates.push({ x: cx, isHarmonicPartner: true });
    }
  }
  if (!candidates.length) candidates.push({ x: idealCenterLog, isHarmonicPartner: true });

  let bestX = idealCenterLog;
  let bestE = Infinity;
  const prevHz = Math.pow(2, counter.x);
  const dSpan = Math.max(0.03, state.dissonanceMax - state.dissonanceMin);

  for (const cand of candidates) {
    const cx = cand.x;
    const fCand = Math.pow(2, cx);

    // 1. Vertical harmony with Bass + Chords
    let rawD = crossVoiceDissonance(fCand, rootHz, state) * 1.5;
    let wSum = 1.5;
    for (let i = 1; i < state.voices.length; i++) {
      rawD += crossVoiceDissonance(fCand, Math.pow(2, state.voices[i].x), state) * 0.8;
      wSum += 0.8;
    }
    const normD = clamp((rawD / wSum - state.dissonanceMin) / dSpan, 0, 1.25);
    const desiredD = noteSpec.isCadence ? 0.02 : state.targetTension * 0.72;
    const eVert = 2.2 * Math.pow(normD - desiredD, 2) - 0.55 * spectralCoherence(fCand, rootHz, state);

    // 2. Direct Counterpoint with Lead (M): consonant yet independent
    let eDuet = 0;
    if (lead.enabled) {
      const duetD = normalizedPairDissonance(fCand, leadRefHz, state);
      const duetCoh = spectralCoherence(fCand, leadRefHz, state);
      eDuet += 1.65 * Math.pow(duetD - desiredD * 0.8, 2) - 0.70 * duetCoh;

      const distLead = Math.abs(cx - leadRefLog);
      if (distLead < 0.14) eDuet += 3.2 * Math.pow((0.14 - distLead) / 0.14, 2) + 0.65;
      if (Math.abs(distLead - octLog) < 0.06 && !noteSpec.isCadence) eDuet += 1.1;
      if (cx > leadRefLog - 0.06 && leadRefLog > COUNTER_MIN_LOG + 0.42) {
        eDuet += 1.35 * Math.pow(cx - (leadRefLog - 0.06), 2) + 0.25;
      }
    }

    const eBassSpace = cx < rootLog + 0.28 ? 2.8 * Math.pow(rootLog + 0.28 - cx, 2) : 0;
    const eReg = 1.05 * Math.pow(cx - idealCenterLog, 2);
    const eDir = (counter.style === 'duet' ? 0.55 : 1.15) * Math.pow(cx - targetDirLog, 2);
    const stepDist = Math.abs(cx - counter.x);
    const eSmooth = 0.68 * stepDist * stepDist + (stepDist < 0.03 && !noteSpec.isCadence ? 0.45 : 0);
    const eHoriz = 0.35 * normalizedPairDissonance(fCand, prevHz, state);
    const eCadence = noteSpec.isCadence ? (cand.isHarmonicPartner ? -1.2 * state.homeGravity : 0.4) : 0;

    const jitter = state.variationStrength > 0.01 ? (rng() - 0.5) * 0.10 * state.variationStrength : 0;
    const energy = eVert + eDuet + eBassSpace + eReg + eDir + eSmooth + eHoriz + eCadence + jitter;
    if (energy < bestE) {
      bestE = energy;
      bestX = cx;
    }
  }
  return bestX;
}

export function applyMelodicNoteState(voiceState, xLog, durEighths, bpm, minDurSec, durScale, recordLeap = true) {
  if (recordLeap && Math.abs(xLog - voiceState.x) > 0.025) {
    voiceState.lastLeap = xLog - voiceState.x;
    voiceState.prevX = voiceState.x;
    voiceState.leapHistory.push({
      fromX: voiceState.x,
      toX: xLog,
      ratio: Math.pow(2, Math.abs(xLog - voiceState.x)),
      up: xLog > voiceState.x,
      age: 0
    });
    if (voiceState.leapHistory.length > 3) voiceState.leapHistory.shift();
  }
  voiceState.targetX = xLog;
  voiceState.x = xLog;
  voiceState.sounding = true;
  voiceState.pulseEnv = 1.0;

  const eighthSec = (60 / bpm) * 0.5;
  const durSec = Math.max(minDurSec, durEighths * eighthSec * durScale);
  voiceState.noteTimeLeft = durSec;
  return durSec;
}
