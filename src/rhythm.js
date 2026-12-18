import { SIXTEENTHS_PER_BAR, clamp } from './constants.js';

/**
 * Generates a Bjorklund/Bresenham Euclidean rhythm distributing `pulses` evenly across `steps`.
 * Optionally rotates the pattern by `rotation` steps.
 */
export function euclideanRhythm(pulses, steps, rotation = 0) {
  const out = new Array(steps).fill(false);
  if (steps <= 0 || pulses <= 0) return out;
  const k = Math.min(pulses, steps);
  let bucket = 0;
  for (let i = 0; i < steps; i++) {
    bucket += k;
    if (bucket >= steps) {
      bucket -= steps;
      const idx = ((i + rotation) % steps + steps) % steps;
      out[idx] = true;
    }
  }
  return out;
}

/**
 * Computes swing delay in seconds for a 16th-note slot (0..15).
 * Delays odd 16ths (swingAmount in 0..0.45) and adds subtle 8th-note groove lean.
 */
export function swingOffsetSec(stepInBar, sixteenthSec, swingAmount) {
  const s = clamp(swingAmount, 0, 0.45);
  if (s < 0.005) return 0;
  if (stepInBar % 2 === 1) {
    return sixteenthSec * s * 0.65;
  }
  if (stepInBar % 4 === 2) {
    return sixteenthSec * s * 0.18;
  }
  return 0;
}

// Per-Tuning-World rhythmic DNA
export const WORLD_GROOVES = [
  // 0: Harmonic — lyrical neo-classical / warm trip-hop pulse
  {
    id: 'harmonic',
    lowSteps: [0, 6, 10],
    midSteps: [4, 12],
    rimSteps: [7, 15],
    tickPulses: 7,
    tickRot: 1,
    bellSteps: [],
    bassSteps: [0, 6, 10, 14],
    compPulses: 5,
    compRot: 0,
    defaultSwing: 0.16
  },
  // 1: Golden φⁿ — asymmetric 5-over-16 polymetric flow
  {
    id: 'golden',
    lowSteps: [0, 5, 10],
    midSteps: [3, 8, 13],
    rimSteps: [6, 11, 15],
    tickPulses: 9,
    tickRot: 2,
    bellSteps: [0, 5, 13],
    bassSteps: [0, 5, 10, 15],
    compPulses: 5,
    compRot: 2,
    defaultSwing: 0.22
  },
  // 2: Gamelan Bell — interlocking kotekan metallic shimmer
  {
    id: 'bell',
    lowSteps: [0, 8],
    midSteps: [4, 10, 14],
    rimSteps: [2, 6, 12],
    tickPulses: 11,
    tickRot: 0,
    bellSteps: [0, 3, 6, 8, 11, 14],
    bassSteps: [0, 6, 8, 14],
    compPulses: 7,
    compRot: 1,
    defaultSwing: 0.08
  },
  // 3: Bohlen-Pierce (Tritave) — spacious cathedral pulse with triple-grouped accents
  {
    id: 'bohlen',
    lowSteps: [0, 9],
    midSteps: [6, 12],
    rimSteps: [3, 15],
    tickPulses: 5,
    tickRot: 0,
    bellSteps: [0, 6, 12],
    bassSteps: [0, 9, 15],
    compPulses: 3,
    compRot: 0,
    defaultSwing: 0.10
  },
  // 4: Prime Series — punchy 3+3+2+3+3+2 / tresillo funk groove
  {
    id: 'prime',
    lowSteps: [0, 3, 6, 10, 14],
    midSteps: [4, 12],
    rimSteps: [2, 7, 9, 15],
    tickPulses: 11,
    tickRot: 1,
    bellSteps: [6, 14],
    bassSteps: [0, 3, 6, 10, 13, 15],
    compPulses: 7,
    compRot: 0,
    defaultSwing: 0.24
  },
  // 5: Stretched FM — glitchy syncopated crystalline polyrhythm
  {
    id: 'stretched',
    lowSteps: [0, 7, 10],
    midSteps: [4, 11, 14],
    rimSteps: [2, 5, 9, 13],
    tickPulses: 9,
    tickRot: 3,
    bellSteps: [2, 7, 12],
    bassSteps: [0, 7, 10, 14],
    compPulses: 6,
    compRot: 1,
    defaultSwing: 0.18
  }
];

export function getWorldGrooveProfile(worldIdx) {
  return WORLD_GROOVES[worldIdx] || WORLD_GROOVES[0];
}

/**
 * Returns percussion hits for a given 16th-note step, scaled by tension & rhythmComplexity.
 * Includes ghost notes and bar-8 turnaround fills.
 */
export function getGrooveHitsForStep(barIdx, stepInBar, worldIdx, tension, complexity = 0.6) {
  const profile = getWorldGrooveProfile(worldIdx);
  const hits = [];
  const c = clamp(complexity, 0, 1);

  // Low drum
  if (profile.lowSteps.includes(stepInBar)) {
    const isDownbeat = stepInBar === 0;
    if (isDownbeat || c >= 0.25) {
      hits.push({
        type: 'low',
        velocity: isDownbeat ? 0.78 : 0.48 + tension * 0.22
      });
    }
  }

  // Mid drum / snare-like accent
  if (profile.midSteps.includes(stepInBar)) {
    hits.push({
      type: 'mid',
      velocity: 0.44 + tension * 0.24
    });
  }

  // Rim / ghost accents when complexity > 0.35
  if (c > 0.35 && profile.rimSteps.includes(stepInBar)) {
    hits.push({
      type: 'rim',
      velocity: (0.20 + tension * 0.22) * c
    });
  }

  // Euclidean high-frequency shaker/tick
  const tickPulses = Math.max(2, Math.round(profile.tickPulses * (0.45 + c * 0.65)));
  const tickPattern = euclideanRhythm(tickPulses, SIXTEENTHS_PER_BAR, profile.tickRot);
  if (tickPattern[stepInBar]) {
    const accent = stepInBar % 4 === 0 ? 1.15 : stepInBar % 2 === 0 ? 0.85 : 0.55;
    hits.push({
      type: 'tick',
      velocity: (0.16 + c * 0.16) * accent
    });
  }

  // World-specific metallic bell ping (Gamelan, Golden, Cathedral, etc.)
  if (c > 0.30 && profile.bellSteps.includes(stepInBar)) {
    hits.push({
      type: 'bell',
      velocity: (0.18 + tension * 0.20) * c
    });
  }

  // Bar 4 (half-phrase) & Bar 8 (turnaround) fills on last 3 sixteenths
  if ((barIdx === 3 || barIdx === 7) && c > 0.35 && stepInBar >= 13) {
    const ramp = (stepInBar - 12) / 4;
    hits.push({
      type: stepInBar === 15 ? 'low' : 'mid',
      velocity: 0.36 + ramp * 0.36
    });
  }

  return hits;
}

/**
 * Decides bassline articulation on each 16th-note step:
 *  - 'root'         : main bar root on beat 1 (or syncopated re-trigger)
 *  - 'octave'       : pseudo-octave bounce for rhythmic drive
 *  - 'anticipation' : dominant/approach pickup on step 14/15 leading into next bar
 */
export function getBassActionForStep(barIdx, stepInBar, worldIdx, feel, complexity = 0.6) {
  if (stepInBar === 0) {
    return { kind: 'root', velocity: 0.96, staccato: false };
  }
  // Bowed feel keeps bass mostly sustained, only adding gentle anticipation at bar end
  if (feel === 'bowed') {
    if (complexity > 0.55 && stepInBar === 14 && barIdx % 2 === 1) {
      return { kind: 'anticipation', velocity: 0.58, staccato: false };
    }
    return null;
  }

  const profile = getWorldGrooveProfile(worldIdx);
  const c = clamp(complexity, 0, 1);
  if (c < 0.20) return null;

  if (!profile.bassSteps.includes(stepInBar)) return null;

  // Last 16th/8th pickup anticipates the next bar's harmonic root
  if (stepInBar >= 14) {
    return { kind: 'anticipation', velocity: 0.64 + c * 0.18, staccato: true };
  }
  // Mid-bar bounce to pseudo-octave or fifth for groove lift
  if (stepInBar === 6 || stepInBar === 10 || stepInBar === 5 || stepInBar === 7) {
    return { kind: 'octave', velocity: 0.52 + c * 0.22, staccato: feel === 'harp' };
  }
  return { kind: 'root', velocity: 0.66, staccato: feel === 'harp' };
}

/**
 * Distributes chord voice triggers (1..voiceCount-1) across a Euclidean comping grid
 * so chords interlock rhythmically instead of sounding only as static whole-note blocks.
 */
export function getCompingVoicesForStep(barIdx, stepInBar, voiceCount, worldIdx, feel, complexity = 0.6) {
  const upperCount = Math.max(0, voiceCount - 1);
  if (upperCount === 0 || stepInBar === 0) return [];

  const c = clamp(complexity, 0, 1);
  if (feel === 'bowed') {
    // Bowed chords only shimmer gently on beat 3 if complexity is high
    if (stepInBar === 8 && c > 0.5) {
      const vIdx = 1 + (barIdx % upperCount);
      return [{ voiceIdx: vIdx, velocity: 0.50, staccato: false }];
    }
    return [];
  }

  const profile = getWorldGrooveProfile(worldIdx);
  const pulses = Math.max(2, Math.round(profile.compPulses * (0.5 + c * 0.75)));
  const pattern = euclideanRhythm(pulses, SIXTEENTHS_PER_BAR, (profile.compRot + barIdx) % SIXTEENTHS_PER_BAR);
  if (!pattern[stepInBar]) return [];

  // Count how many hits occurred before this step to cycle cleanly through upper voices
  let hitOrdinal = 0;
  for (let s = 0; s < stepInBar; s++) {
    if (pattern[s]) hitOrdinal++;
  }
  const vIdx = 1 + ((hitOrdinal + barIdx) % upperCount);
  const isAccent = stepInBar === 8 || stepInBar === 6 || stepInBar === 14;
  const out = [
    {
      voiceIdx: vIdx,
      velocity: (isAccent ? 0.62 : 0.46) + c * 0.14,
      staccato: feel === 'harp' && stepInBar % 2 === 1
    }
  ];

  // In Gamelan (kotekan) or high complexity, interlock a second upper voice on syncopated accents
  if (upperCount >= 2 && (worldIdx === 2 || c > 0.72) && isAccent) {
    const vIdx2 = 1 + ((hitOrdinal + barIdx + 1) % upperCount);
    out.push({
      voiceIdx: vIdx2,
      velocity: 0.42 + c * 0.12,
      staccato: true
    });
  }
  return out;
}
