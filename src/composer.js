import {
  BARS,
  COUNTER_MAX_LOG,
  COUNTER_MIN_LOG,
  LEAD_MAX_LOG,
  LEAD_MIN_LOG,
  MAX_LOG,
  METRIC_WEIGHTS,
  MIN_LOG,
  SIXTEENTHS_PER_BAR,
  TOTAL_SIXTEENTHS,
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
import { euclideanRhythm } from './rhythm.js';
import { state as defaultState } from './state.js';

// 2-bar (32-sixteenth) syncopated motif archetypes with pickups, ties & staccato bursts
const MOTIF_ARCHETYPES_A = [
  // Syncopated tresillo statement with 16th-note ornament
  [
    { s: 0, d: 3, a: 0.96, st: 0, stac: false },
    { s: 3, d: 3, a: 0.80, st: 1, stac: false },
    { s: 6, d: 2, a: 0.74, st: 1, stac: true },
    { s: 10, d: 4, a: 0.90, st: -1, stac: false },
    { s: 14, d: 2, a: 0.72, st: 1, stac: true },
    { s: 16, d: 3, a: 0.92, st: 1, stac: false },
    { s: 19, d: 3, a: 0.78, st: -1, stac: false },
    { s: 24, d: 4, a: 0.84, st: -1, stac: false }
  ],
  // Off-beat anacrusis / floating lyrical groove
  [
    { s: 2, d: 4, a: 0.88, st: 0, stac: false },
    { s: 6, d: 2, a: 0.76, st: 1, stac: true },
    { s: 8, d: 3, a: 0.94, st: 1, stac: false },
    { s: 11, d: 3, a: 0.80, st: -1, stac: false },
    { s: 16, d: 4, a: 0.92, st: -1, stac: false },
    { s: 20, d: 2, a: 0.72, st: 1, stac: true },
    { s: 22, d: 4, a: 0.86, st: 1, stac: false }
  ],
  // Dotted-8th drive with crisp 16th turn
  [
    { s: 0, d: 4, a: 0.95, st: 0, stac: false },
    { s: 6, d: 2, a: 0.78, st: 1, stac: true },
    { s: 8, d: 2, a: 0.84, st: 1, stac: true },
    { s: 10, d: 2, a: 0.74, st: -1, stac: true },
    { s: 12, d: 4, a: 0.90, st: 1, stac: false },
    { s: 18, d: 3, a: 0.82, st: -1, stac: false },
    { s: 21, d: 3, a: 0.78, st: -1, stac: false },
    { s: 26, d: 3, a: 0.80, st: 1, stac: false }
  ],
  // 5-over-16 asymmetric phrasing
  [
    { s: 0, d: 3, a: 0.94, st: 0, stac: false },
    { s: 5, d: 3, a: 0.84, st: 1, stac: false },
    { s: 8, d: 2, a: 0.72, st: -1, stac: true },
    { s: 10, d: 4, a: 0.88, st: 1, stac: false },
    { s: 15, d: 3, a: 0.86, st: 1, stac: false },
    { s: 20, d: 2, a: 0.74, st: -1, stac: true },
    { s: 22, d: 4, a: 0.84, st: -1, stac: false }
  ]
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
  state.pendingSuspension = null;
  recomputeFieldCurve(state);
}

/**
 * Computes the bass log-frequency for a given bar's root function.
 */
export function getBarBassLog(barIdx, state = defaultState) {
  const safeIdx = ((barIdx % BARS) + BARS) % BARS;
  const bar = state.bars[safeIdx];
  const funcRatio = state.grammar[bar.root] || 1.0;
  const octLog = Math.log2(Math.max(1.38, state.pseudoOctaveRatio));
  let bassLog = state.homeBaseLog + state.driftOffsetOct + Math.log2(funcRatio);
  while (bassLog > Math.log2(215)) bassLog -= octLog;
  while (bassLog < Math.log2(98)) bassLog += octLog;
  return bassLog;
}

/**
 * Smoothly re-voices Bass (0) + Chord Voices (1..N-1) when entering a new bar root.
 * On higher-tension bars, optionally sets up a mid-bar suspension (resolved at step 8).
 */
export function solveChordTransition(barIdx, state = defaultState, rng = Math.random) {
  const bar = state.bars[barIdx];
  const octLog = Math.log2(Math.max(1.38, state.pseudoOctaveRatio));
  const triggered = [];
  state.pendingSuspension = null;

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

  const bassLog = getBarBassLog(barIdx, state);
  state.currentRootLog = bassLog;

  if (state.voices.length > 0 && !state.voices[0].pinned && state.draggingVoiceIdx !== 0) {
    state.voices[0].targetX = bassLog;
    state.voices[0].pulseEnv = 1.0;
    triggered.push({ voiceIdx: 0, freqHz: Math.pow(2, bassLog), feel: bar.feel, velocity: 0.96, staccato: false });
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

    // Mid-bar suspension: on higher-tension bars, suspend the top chord voice ~1 step above its target
    // and resolve it downward on beat 3 (step 8) for expressive harmonic motion inside the bar
    let startX = bestX;
    if (
      vIdx === state.voices.length - 1 &&
      desiredT > 0.34 &&
      bar.root !== 'home' &&
      !state.pendingSuspension
    ) {
      const susX = Math.min(Math.log2(640), bestX + 0.095);
      state.pendingSuspension = { voiceIdx: vIdx, resolveX: bestX, barIdx };
      startX = susX;
    }

    v.targetX = startX;
    v.pulseEnv = 0.9;
    chosen.push(bestX);
    depositMemory(bestX, 0.25, state);
    triggered.push({ voiceIdx: vIdx, freqHz: Math.pow(2, startX), feel: bar.feel, velocity: 0.78, staccato: false });
  }

  recomputeFieldCurve(state);
  return triggered;
}

/**
 * Resolves any active mid-bar suspension at beat 3 (stepInBar === 8).
 */
export function resolveMidBarSuspension(barIdx, state = defaultState) {
  const sus = state.pendingSuspension;
  if (!sus || sus.barIdx !== barIdx) return null;
  state.pendingSuspension = null;
  const v = state.voices[sus.voiceIdx];
  if (!v || v.pinned || state.draggingVoiceIdx === sus.voiceIdx) return null;
  v.targetX = sus.resolveX;
  v.pulseEnv = 0.78;
  return {
    voiceIdx: sus.voiceIdx,
    freqHz: Math.pow(2, sus.resolveX),
    feel: state.bars[barIdx].feel,
    velocity: 0.66,
    staccato: false
  };
}

/**
 * Generates a fresh 2-bar rhythmic + contour motif pair (A and contrasting B)
 * on a 16th-note grid using Euclidean rhythms + syncopated archetypes.
 */
export function generateMotifSeeds(state = defaultState, rng = Math.random) {
  const baseA = MOTIF_ARCHETYPES_A[Math.floor(rng() * MOTIF_ARCHETYPES_A.length)].map((o) => ({ ...o }));

  // Build contrasting Phrase B using a denser Euclidean rhythm (rhythmic diminution / climax)
  const complexity = state.rhythmComplexity ?? 0.65;
  const pulsesB = Math.round(9 + complexity * 5); // 9..14 notes across 32 sixteenths
  const rotB = Math.floor(rng() * 4);
  const patternB = euclideanRhythm(pulsesB, 30, rotB); // leave 2-sixteenth breath at end of phrase B
  const seedB = [];
  const activeSlots = [];
  for (let s = 0; s < patternB.length; s++) {
    if (patternB[s]) activeSlots.push(s);
  }
  for (let i = 0; i < activeSlots.length; i++) {
    const s = activeSlots[i];
    const nextS = i + 1 < activeSlots.length ? activeSlots[i + 1] : 31;
    const gap = nextS - s;
    const dur = clamp(gap, 1, 4);
    const isShort = dur <= 2 && s % 2 === 1;
    // Invert/arch contour in B: rise in first half, fall in second
    const step = s < 14 ? 1 : -1;
    seedB.push({
      s,
      d: dur,
      a: s % 8 === 0 ? 0.96 : isShort ? 0.74 : 0.84,
      st: step,
      stac: isShort
    });
  }

  state.motifSeedA = baseA;
  state.motifSeedB = seedB;
  state.motifIntervalsA = [];
  state.leadHistory = [];
  buildSongMelodyPlan(state);
}

/**
 * Expands the 2-bar (32-sixteenth) motif seeds into a full 8-bar (128-sixteenth)
 * A - A' - B - A'' song form with pickups, rhythmic development, and cadential resolution.
 */
export function buildSongMelodyPlan(state = defaultState) {
  const plan = new Array(TOTAL_SIXTEENTHS).fill(null);

  const makeSpec = (n, phrase, overrides = {}) => {
    const stepInBar = n.s % SIXTEENTHS_PER_BAR;
    return {
      slot: n.s,
      dur: n.d,
      accent: n.a,
      step: n.st,
      staccato: Boolean(n.stac),
      phrase,
      motifIdx: overrides.motifIdx ?? -1,
      metricWeight: METRIC_WEIGHTS[stepInBar],
      isCadence: false,
      isQuestion: false,
      ...overrides
    };
  };

  // Phrase 0: A (Statement, Bars 1-2, slots 0..31)
  state.motifSeedA.forEach((n, idx) => {
    plan[n.s] = makeSpec(n, 0, { motifIdx: idx });
  });

  // Phrase 1: A' (Development / Question, Bars 3-4, slots 32..63)
  state.motifSeedA.forEach((n, idx) => {
    const isLast = idx === state.motifSeedA.length - 1;
    // Add a subtle 16th-note ornament pickup before the final questioning note
    if (isLast && n.s >= 4 && !plan[32 + n.s - 2]) {
      plan[32 + n.s - 2] = makeSpec(
        { s: n.s - 2, d: 2, a: 0.74, st: 1, stac: true },
        1,
        { motifIdx: -1 }
      );
    }
    plan[32 + n.s] = makeSpec(n, 1, {
      motifIdx: idx,
      dur: isLast ? Math.min(6, n.d + 2) : n.d,
      step: isLast ? 1 : n.st,
      staccato: isLast ? false : Boolean(n.stac),
      isQuestion: isLast
    });
  });

  // Phrase 2: B (Contrast / Climax with rhythmic diminution, Bars 5-6, slots 64..95)
  state.motifSeedB.forEach((n, idx) => {
    plan[64 + n.s] = makeSpec(n, 2, { motifIdx: idx });
  });

  // Phrase 3: A'' (Return & Home Resolution, Bars 7-8, slots 96..127)
  state.motifSeedA.forEach((n, idx) => {
    const isLast = idx === state.motifSeedA.length - 1;
    if (isLast) {
      const cadenceSlot = Math.min(22, n.s);
      plan[96 + cadenceSlot] = makeSpec(
        { s: cadenceSlot, d: 8, a: 0.96, st: -1, stac: false },
        3,
        { motifIdx: idx, isCadence: true }
      );
    } else {
      plan[96 + n.s] = makeSpec(n, 3, { motifIdx: idx });
    }
  });

  state.songMelodyPlan = plan;
  buildSongCounterPlan(state);
}

/**
 * Builds the 8-bar (128-sixteenth) Counter-Melody (C) rhythmic plan from Lead (M):
 *  - 'echo'     : Call & Response (answers in Lead's rests & holds, unites at cadence)
 *  - 'contrary' : Syncopated counterpoint moving in opposite direction to Lead
 *  - 'duet'     : Partner harmony phrasing alongside Lead
 *  - 'canon'    : Imitative canon echoing Lead's actual contour delayed by 4 sixteenths
 */
export function buildSongCounterPlan(state = defaultState) {
  const cPlan = new Array(TOTAL_SIXTEENTHS).fill(null);
  const mPlan = state.songMelodyPlan;
  const style = state.counter.style;

  const withMetric = (globalSlot, spec) => ({
    ...spec,
    metricWeight: METRIC_WEIGHTS[globalSlot % SIXTEENTHS_PER_BAR]
  });

  if (style === 'duet') {
    for (let s = 0; s < TOTAL_SIXTEENTHS; s++) {
      const mn = mPlan[s];
      if (!mn || s === 0) continue;
      cPlan[s] = withMetric(s, {
        slot: mn.slot,
        dur: mn.dur,
        accent: mn.accent * 0.85,
        step: mn.step,
        staccato: mn.staccato,
        phrase: mn.phrase,
        isCadence: mn.isCadence,
        isQuestion: mn.isQuestion,
        role: 'duet'
      });
    }
    state.songCounterPlan = cPlan;
    return;
  }

  if (style === 'canon') {
    const canonDelay = 4; // 1 beat (4 sixteenths) strict imitative echo
    for (let s = 0; s < TOTAL_SIXTEENTHS; s++) {
      const mn = mPlan[s];
      if (!mn) continue;
      if (mn.isCadence) {
        cPlan[s] = withMetric(s, {
          slot: mn.slot,
          dur: mn.dur,
          accent: 0.92,
          step: 1,
          staccato: false,
          phrase: mn.phrase,
          isCadence: true,
          isQuestion: false,
          role: 'canon',
          imitateSlot: s
        });
        continue;
      }
      const targetS = s + canonDelay;
      if (targetS < TOTAL_SIXTEENTHS - 4 && !cPlan[targetS]) {
        cPlan[targetS] = withMetric(targetS, {
          slot: targetS % 32,
          dur: Math.max(2, mn.dur),
          accent: mn.accent * 0.84,
          step: mn.step,
          staccato: mn.staccato,
          phrase: Math.floor(targetS / 32),
          isCadence: false,
          isQuestion: mn.isQuestion,
          role: 'canon',
          imitateSlot: s
        });
      }
    }
    state.songCounterPlan = cPlan;
    return;
  }

  if (style === 'contrary') {
    for (let phrase = 0; phrase < 4; phrase++) {
      const base = phrase * 32;
      const phraseNotes = [];
      for (let k = 0; k < 32; k++) {
        if (mPlan[base + k]) phraseNotes.push({ k, spec: mPlan[base + k] });
      }
      for (let i = 0; i < phraseNotes.length; i++) {
        const { k, spec } = phraseNotes[i];
        if (spec.isCadence) {
          cPlan[base + k] = withMetric(base + k, {
            slot: k,
            dur: spec.dur,
            accent: 0.90,
            step: 1,
            staccato: false,
            phrase,
            isCadence: true,
            isQuestion: false,
            role: 'contrary'
          });
          continue;
        }
        const nextK = i + 1 < phraseNotes.length ? phraseNotes[i + 1].k : 32;
        const offset = nextK - k >= 5 ? 3 : 2;
        const targetK = k + offset;
        if (targetK < 30 && !mPlan[base + targetK] && !cPlan[base + targetK]) {
          const dur = clamp(nextK - targetK + 1, 2, 5);
          cPlan[base + targetK] = withMetric(base + targetK, {
            slot: targetK,
            dur,
            accent: Math.max(0.62, spec.accent * 0.84),
            step: -(spec.step || 1),
            staccato: dur <= 2,
            phrase,
            isCadence: false,
            isQuestion: spec.isQuestion,
            role: 'contrary'
          });
        }
      }
    }
    state.songCounterPlan = cPlan;
    return;
  }

  // Default 'echo' — Musical Call & Response on 16th-note gaps
  const leadBusy = new Uint8Array(TOTAL_SIXTEENTHS);
  for (let s = 0; s < TOTAL_SIXTEENTHS; s++) {
    const mn = mPlan[s];
    if (!mn) continue;
    const cover = Math.min(mn.dur, 3);
    for (let d = 0; d < cover && s + d < TOTAL_SIXTEENTHS; d++) leadBusy[s + d] = 1;
  }

  for (let phrase = 0; phrase < 4; phrase++) {
    const base = phrase * 32;
    let k = 4; // Let Lead state its opening call first
    while (k < 30) {
      if (leadBusy[base + k]) {
        k++;
        continue;
      }
      const startK = k;
      while (k < 32 && !leadBusy[base + k]) k++;
      const gapLen = k - startK;

      if (gapLen >= 5) {
        const d1 = Math.min(3, gapLen - 2);
        const d2 = Math.min(4, Math.max(2, gapLen - d1));
        const mirrorSign = phrase === 2 ? 1 : -1;
        cPlan[base + startK] = withMetric(base + startK, {
          slot: startK,
          dur: d1,
          accent: 0.84,
          step: mirrorSign,
          staccato: d1 <= 2,
          phrase,
          isCadence: false,
          isQuestion: false,
          role: 'echo'
        });
        const s2 = startK + d1;
        if (s2 < 30) {
          cPlan[base + s2] = withMetric(base + s2, {
            slot: s2,
            dur: d2,
            accent: 0.72,
            step: -mirrorSign,
            staccato: false,
            phrase,
            isCadence: false,
            isQuestion: phrase === 1 && s2 >= 24,
            role: 'echo'
          });
        }
      } else if (gapLen >= 3 && (phrase === 2 || startK >= 14)) {
        cPlan[base + startK] = withMetric(base + startK, {
          slot: startK,
          dur: Math.min(3, gapLen),
          accent: 0.76,
          step: -1,
          staccato: gapLen === 3,
          phrase,
          isCadence: false,
          isQuestion: false,
          role: 'echo'
        });
      }
    }
    if (phrase === 3) {
      for (let s = 96; s < 128; s++) {
        if (mPlan[s] && mPlan[s].isCadence) {
          cPlan[s] = withMetric(s, {
            slot: s - 96,
            dur: mPlan[s].dur,
            accent: 0.90,
            step: 1,
            staccato: false,
            phrase: 3,
            isCadence: true,
            isQuestion: false,
            role: 'cadence'
          });
        }
      }
    }
  }
  state.songCounterPlan = cPlan;
}

/**
 * Solves microtonal pitch for Lead Melody (M) combining:
 *  - Metric-weight-aware vertical consonance (strong beats resolve; weak 16ths allow passing tones!)
 *  - Motivic interval memory (recalls Phrase A's shape with sequence in A', inversion in B, return in A'')
 *  - Melody contour curve pull + Narmour gap-fill after leaps
 *  - Home gravity on final cadence
 */
export function solveMelodyNote(noteSpec, normPos, state = defaultState, rng = Math.random) {
  const lead = state.lead;
  const rootLog = state.currentRootLog;
  const rootHz = Math.pow(2, rootLog);
  const octLog = Math.log2(Math.max(1.38, state.pseudoOctaveRatio));
  const contourLog = normToLeadLog(sampleCurve(state.curves.melody, normPos));
  const metricW = noteSpec.metricWeight ?? 0.75;

  const styleStep = lead.style === 'lyrical' ? 0.14 : lead.style === 'leaps' ? 0.28 : 0.20;
  let desiredDirLog = lead.x + (noteSpec.step || 0) * styleStep;

  // True motivic development: recall actual log-pitch deltas from Phrase A
  if (
    noteSpec.motifIdx > 0 &&
    state.motifIntervalsA &&
    state.motifIntervalsA[noteSpec.motifIdx] !== undefined
  ) {
    const recalledDelta = state.motifIntervalsA[noteSpec.motifIdx];
    if (noteSpec.phrase === 1) {
      // A': sequence slightly brighter (+0.04 oct)
      desiredDirLog = lead.x + recalledDelta + 0.04;
    } else if (noteSpec.phrase === 2) {
      // B: melodic inversion
      desiredDirLog = lead.x - recalledDelta * 0.85;
    } else if (noteSpec.phrase === 3 && !noteSpec.isCadence) {
      // A'': faithful return
      desiredDirLog = lead.x + recalledDelta;
    }
  }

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

  // Metric-aware weighting: weak 16ths relax vertical consonance so passing tones emerge naturally
  const vertWeight = noteSpec.isCadence ? 3.0 : 1.15 + metricW * 1.55;
  const passingBonus = metricW < 0.35 ? 1.35 : 0.85;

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
    // Weak beats tolerate slightly higher tension (passing/neighbor dissonance)
    const metricTensionLift = (1 - metricW) * 0.18;
    const desiredD = noteSpec.isCadence
      ? 0.02
      : noteSpec.isQuestion
        ? Math.min(0.58, state.targetTension + 0.18)
        : Math.min(0.75, state.targetTension * 0.78 + metricTensionLift);
    const eVert =
      vertWeight * Math.pow(normD - desiredD, 2) -
      (0.32 + 0.25 * metricW) * spectralCoherence(fCand, rootHz, state);

    // 2. Contour tracking + horizontal smoothness / motivic direction
    const eContour = 1.9 * Math.pow(cx - contourLog, 2);
    const eDir = passingBonus * Math.pow(cx - desiredDirLog, 2);
    const stepDist = Math.abs(cx - lead.x);
    const repeatPen = stepDist < 0.025 && !noteSpec.isCadence ? 0.38 : 0;
    const leapWeight = lead.style === 'lyrical' ? 1.15 : lead.style === 'leaps' ? 0.25 : 0.60;
    const leapPen = leapWeight * stepDist * stepDist;
    const eHoriz = 0.38 * normalizedPairDissonance(fCand, prevHz, state);

    // 3. Cadential resolution to Home
    const eCadence = noteSpec.isCadence && cand.isHomeOct ? -1.8 * state.homeGravity : 0;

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
 * Solves microtonal pitch for Counter-Melody (C) using metric-aware scaleless counterpoint physics
 * and optional imitative canon memory.
 */
export function solveCounterNote(noteSpec, normPos, state = defaultState, rng = Math.random) {
  const counter = state.counter;
  const lead = state.lead;
  const rootLog = state.currentRootLog;
  const rootHz = Math.pow(2, rootLog);
  const octLog = Math.log2(Math.max(1.38, state.pseudoOctaveRatio));
  const metricW = noteSpec.metricWeight ?? 0.6;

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

  // Imitative Canon: echo Lead's actual recorded pitch delta transposed below Lead
  if (noteSpec.role === 'canon' && state.leadHistory && state.leadHistory.length) {
    const match = state.leadHistory.find((h) => h.slot === noteSpec.imitateSlot);
    if (match) {
      targetDirLog = clamp(
        match.xLog - octLog * 0.42,
        COUNTER_MIN_LOG + 0.05,
        COUNTER_MAX_LOG - 0.05
      );
    }
  } else if (counter.style !== 'duet' && Math.abs(lead.lastLeap) > 0.10) {
    targetDirLog =
      counter.x - Math.sign(lead.lastLeap) * Math.min(0.28, Math.abs(lead.lastLeap) * 0.65);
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
  const vertWeight = 1.2 + metricW * 1.2;

  for (const cand of candidates) {
    const cx = cand.x;
    const fCand = Math.pow(2, cx);

    let rawD = crossVoiceDissonance(fCand, rootHz, state) * 1.5;
    let wSum = 1.5;
    for (let i = 1; i < state.voices.length; i++) {
      rawD += crossVoiceDissonance(fCand, Math.pow(2, state.voices[i].x), state) * 0.8;
      wSum += 0.8;
    }
    const normD = clamp((rawD / wSum - state.dissonanceMin) / dSpan, 0, 1.25);
    const desiredD = noteSpec.isCadence
      ? 0.02
      : Math.min(0.70, state.targetTension * 0.72 + (1 - metricW) * 0.14);
    const eVert =
      vertWeight * Math.pow(normD - desiredD, 2) - 0.52 * spectralCoherence(fCand, rootHz, state);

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
    const eReg = (noteSpec.role === 'canon' ? 0.65 : 1.05) * Math.pow(cx - idealCenterLog, 2);
    const eDir =
      (noteSpec.role === 'canon' ? 1.85 : counter.style === 'duet' ? 0.55 : 1.15) *
      Math.pow(cx - targetDirLog, 2);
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

export function applyMelodicNoteState(
  voiceState,
  xLog,
  durSixteenths,
  bpm,
  minDurSec,
  durScale,
  recordLeap = true,
  staccato = false
) {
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

  const sixteenthSec = (60 / bpm) * 0.25;
  const effectiveScale = staccato ? durScale * 0.48 : durScale;
  const durSec = Math.max(minDurSec, durSixteenths * sixteenthSec * effectiveScale);
  voiceState.noteTimeLeft = durSec;
  return durSec;
}
