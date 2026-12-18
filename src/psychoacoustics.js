import {
  FIELD_SAMPLES,
  MAX_LOG,
  MIN_LOG,
  TUNING_WORLDS,
  clamp
} from './constants.js';
import { state as defaultState } from './state.js';

/**
 * Sethares parameterization of Plomp-Levelt sensory dissonance between two pure partials.
 */
export function partialRoughness(fa, aa, fb, ab) {
  const fMin = fa < fb ? fa : fb;
  const df = Math.abs(fb - fa);
  if (df < 0.001) return 0;
  const s = 0.24 / (0.0207 * fMin + 18.96);
  const x = s * df;
  if (x > 3.2) return 0;
  const d = Math.exp(-3.5 * x) - Math.exp(-5.75 * x);
  return d > 0 ? Math.min(aa, ab) * d : 0;
}

/**
 * Sensory roughness between two complex tones sharing the active spectrum.
 */
export function crossVoiceDissonance(f1, f2, state = defaultState) {
  const ratios = state.activeRatios;
  const amps = state.activeAmps;
  const n = ratios.length;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const fa = f1 * ratios[i];
    const aa = amps[i];
    for (let j = 0; j < n; j++) {
      sum += partialRoughness(fa, aa, f2 * ratios[j], amps[j]);
    }
  }
  return sum;
}

/**
 * Spectral overtone alignment (harmonicity / acoustic fusion) between two frequencies.
 * Rewards intervals whose partials coincide in the active Tuning World.
 */
export function spectralCoherence(f1, f2, state = defaultState) {
  const ratios = state.activeRatios;
  const amps = state.activeAmps;
  const n = ratios.length;
  let score = 0;
  const invTwoSig2 = 1 / (2 * 0.018 * 0.018);
  for (let i = 0; i < n; i++) {
    const logA = Math.log2(f1 * ratios[i]);
    for (let j = 0; j < n; j++) {
      const diff = logA - Math.log2(f2 * ratios[j]);
      if (Math.abs(diff) < 0.06) {
        score += amps[i] * amps[j] * Math.exp(-diff * diff * invTwoSig2);
      }
    }
  }
  return Math.min(1.6, score * 0.55);
}

/**
 * Updates active partial ratios from current Tuning World and Morph alpha.
 */
export function computeActiveSpectrum(state = defaultState) {
  const world = TUNING_WORLDS[state.worldIdx];
  const alpha = state.morphAlpha;
  state.activeRatios = world.baseRatios.map((r, i) => (i === 0 ? 1.0 : Math.pow(r, alpha)));
  state.activeAmps = world.baseAmps.slice();
  state.pseudoOctaveRatio = Math.pow(world.pseudoOctave, alpha);
}

/**
 * Scans Plomp-Levelt valleys + spectral coherence directly from the active spectrum
 * to discover emergent scale steps and musical functions (Home, Mediant, Subdom, Dominant, Color).
 */
export function deriveEmergentFunctionalGrammar(state = defaultState) {
  const refHz = Math.pow(2, state.homeBaseLog + state.driftOffsetOct);
  const maxR = Math.min(3.15, Math.max(1.68, state.pseudoOctaveRatio * 1.04));
  const steps = 220;
  const ratios = new Float32Array(steps);
  const scores = new Float32Array(steps);

  for (let i = 0; i < steps; i++) {
    const r = 1.0 + (i / (steps - 1)) * (maxR - 1.0);
    ratios[i] = r;
    const f2 = refHz * r;
    const rough = crossVoiceDissonance(refHz, f2, state);
    const coh = spectralCoherence(refHz, f2, state);
    // Lower score = purer acoustic valley
    scores[i] = rough - coh * 0.34;
  }

  // Detect local minima (valleys)
  const valleys = [{ r: 1.0, score: scores[0] - 0.5 }];
  for (let i = 2; i < steps - 2; i++) {
    if (
      scores[i] < scores[i - 1] &&
      scores[i] <= scores[i + 1] &&
      scores[i] < scores[i - 2] &&
      scores[i] <= scores[i + 2]
    ) {
      const r = ratios[i];
      if (r > 1.06 && r < state.pseudoOctaveRatio * 0.985) {
        valleys.push({ r, score: scores[i] });
      }
    }
  }
  valleys.push({ r: state.pseudoOctaveRatio, score: -0.6 });

  // Deduplicate close valleys
  valleys.sort((a, b) => a.r - b.r);
  const clean = [];
  for (const v of valleys) {
    if (!clean.length || Math.abs(Math.log2(v.r / clean[clean.length - 1].r)) > 0.045) {
      clean.push(v);
    } else if (v.score < clean[clean.length - 1].score) {
      clean[clean.length - 1] = v;
    }
  }

  // Ensure at least 5 useful emergent scale degrees even for extreme morph settings
  const oct = state.pseudoOctaveRatio;
  const fallbackFracs = [0.22, 0.35, 0.50, 0.65, 0.80];
  if (clean.length < 6) {
    for (const f of fallbackFracs) {
      const r = Math.pow(oct, f);
      if (!clean.some((v) => Math.abs(Math.log2(v.r / r)) < 0.06)) {
        clean.push({ r, score: 0.2 });
      }
    }
    clean.sort((a, b) => a.r - b.r);
  }

  state.emergentScaleRatios = clean.map((v) => v.r);

  // Assign musical functions to distinct acoustic regions within the pseudo-octave
  const pickNearFrac = (targetFrac, used) => {
    const targetR = Math.pow(oct, targetFrac);
    let best = targetR;
    let bestCost = Infinity;
    for (const v of clean) {
      if (v.r <= 1.07 || v.r >= oct * 0.96) continue;
      const dup = used.some((u) => Math.abs(Math.log2(v.r / u)) < 0.055);
      const dist = Math.abs(Math.log2(v.r / targetR));
      const cost = dist * 2.6 + v.score * 0.35 + (dup ? 0.55 : 0);
      if (cost < bestCost) {
        bestCost = cost;
        best = v.r;
      }
    }
    used.push(best);
    return best;
  };

  const used = [1.0];
  const dominant = pickNearFrac(0.585, used); // ~3:2 in harmonic, ~1.32 in golden
  const subdom = pickNearFrac(0.415, used);   // ~4:3
  const mediant = pickNearFrac(0.280, used);  // ~5:4 or 6:5
  const color = pickNearFrac(0.750, used);    // ~5:3 or 7:4

  state.grammar = { home: 1.0, mediant, subdom, dominant, color };
  return state.grammar;
}

/**
 * Recomputes the visible Plomp-Levelt dissonance field against the active chord/bass reference.
 */
export function recomputeFieldCurve(state = defaultState) {
  const refVoices = state.voices.length
    ? state.voices.map((v) => Math.pow(2, v.x))
    : [Math.pow(2, state.currentRootLog)];

  let minV = Infinity;
  let maxV = -Infinity;
  for (let i = 0; i < FIELD_SAMPLES; i++) {
    const t = i / (FIELD_SAMPLES - 1);
    const xLog = MIN_LOG + t * (MAX_LOG - MIN_LOG);
    state.fieldX[i] = xLog;
    const f = Math.pow(2, xLog);

    // Weighted roughness against Bass (strongest anchor) + Chord voices
    let sum = crossVoiceDissonance(f, refVoices[0], state) * 1.5;
    let wSum = 1.5;
    for (let v = 1; v < refVoices.length; v++) {
      sum += crossVoiceDissonance(f, refVoices[v], state) * 0.65;
      wSum += 0.65;
    }
    const val = sum / wSum;
    state.fieldRaw[i] = val;
    if (val < minV) minV = val;
    if (val > maxV) maxV = val;
  }

  const span = Math.max(0.03, maxV - minV);
  state.dissonanceMin = minV;
  state.dissonanceMax = maxV;
  for (let i = 0; i < FIELD_SAMPLES; i++) {
    state.fieldNorm[i] = clamp((state.fieldRaw[i] - minV) / span, 0, 1);
  }

  // Compute current overall chord dissonance readout
  let pairSum = 0;
  let pairCnt = 0;
  for (let i = 0; i < state.voices.length; i++) {
    for (let j = i + 1; j < state.voices.length; j++) {
      pairSum += crossVoiceDissonance(
        Math.pow(2, state.voices[i].x),
        Math.pow(2, state.voices[j].x),
        state
      );
      pairCnt++;
    }
  }
  const avgRaw = pairCnt ? pairSum / pairCnt : minV;
  state.liveChordDissonance = clamp((avgRaw - minV) / span, 0, 1);
}

export function normalizedPairDissonance(f1, f2, state = defaultState) {
  const span = Math.max(0.03, state.dissonanceMax - state.dissonanceMin);
  const raw = crossVoiceDissonance(f1, f2, state);
  return clamp((raw - state.dissonanceMin) / span, 0, 1.25);
}

export function voiceNormalizedDissonance(xLog, skipIdx = -1, state = defaultState) {
  const f = Math.pow(2, xLog);
  let sum = 0;
  let wSum = 0;
  for (let i = 0; i < state.voices.length; i++) {
    if (i === skipIdx) continue;
    const w = i === 0 ? 1.5 : 0.7;
    sum += crossVoiceDissonance(f, Math.pow(2, state.voices[i].x), state) * w;
    wSum += w;
  }
  if (!wSum) return 0.1;
  const span = Math.max(0.03, state.dissonanceMax - state.dissonanceMin);
  return clamp((sum / wSum - state.dissonanceMin) / span, 0, 1);
}

export function memoryPenaltyAt(xLog, state = defaultState) {
  if (!state.memoryHills.length || state.variationStrength < 0.02) return 0;
  let total = 0;
  for (const h of state.memoryHills) {
    const d = xLog - h.x;
    total += h.strength * Math.exp(-(d * d) / (2 * 0.045 * 0.045));
  }
  return total * state.variationStrength;
}

export function depositMemory(xLog, strength = 0.45, state = defaultState) {
  if (state.variationStrength < 0.02) return;
  state.memoryHills.push({ x: xLog, strength });
  if (state.memoryHills.length > 18) state.memoryHills.shift();
}
