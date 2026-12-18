import { BARS, CURVE_POINTS, FIELD_SAMPLES, TOTAL_SIXTEENTHS } from './constants.js';

export function createInitialState() {
  return {
    audioRunning: false,
    playing: false,
    bpm: 88,
    playhead: 0, // 0..1 across 8 bars
    lastSixteenthIdx: -1,
    lastBarIdx: -1,
    selectedBar: 0,
    loopBarIdx: -1, // -1 = full 8 bars, 0..7 = loop selected bar

    // Rhythmic Feel & Space
    swing: 0.16,            // 0..0.45
    rhythmComplexity: 0.65, // 0..1 (scales Euclidean density, bassline activity, comping & 16ths)
    delayMix: 0.28,         // 0..0.65 (tempo-synced dotted-8th stereo ping-pong delay)

    // Global Tuning World
    worldIdx: 0,
    morphAlpha: 1.0,
    activeRatios: [1, 2, 3, 4, 5, 6, 7],
    activeAmps: [1.0, 0.72, 0.52, 0.38, 0.28, 0.20, 0.14],
    pseudoOctaveRatio: 2.0,

    // Emergent Functional Harmony Grammar (derived live from active spectrum)
    homeBaseHz: 146.83,
    homeBaseLog: Math.log2(146.83),
    currentRootLog: Math.log2(146.83),
    driftOffsetOct: 0,
    driftMode: 'anchored', // 'anchored' | 'free' | 'escher_up' | 'escher_down'
    homeGravity: 0.72,
    emergentScaleRatios: [1, 1.25, 1.333, 1.5, 1.667, 2.0],
    grammar: {
      home: 1.0,
      mediant: 1.25,
      subdom: 1.333,
      dominant: 1.5,
      color: 1.667
    },

    // 8-Bar Song Plan
    bars: Array.from({ length: BARS }, () => ({ root: 'home', feel: 'harp' })),

    // 4 Directly Grabbable Curves
    curves: {
      melody: new Float32Array(CURVE_POINTS),
      tension: new Float32Array(CURVE_POINTS),
      morph: new Float32Array(CURVE_POINTS),
      variation: new Float32Array(CURVE_POINTS)
    },
    targetTension: 0.20,
    variationStrength: 0.30,

    // Bass (index 0) + Chord Voices (index 1..N-1)
    voiceCount: 4,
    voices: [],
    pendingSuspension: null, // { voiceIdx, resolveX, barIdx }

    // Lead Melody (M)
    lead: {
      enabled: true,
      style: 'balanced',
      x: Math.log2(440),
      targetX: Math.log2(440),
      prevX: Math.log2(440),
      lastLeap: 0,
      sounding: false,
      pulseEnv: 0,
      noteTimeLeft: 0,
      leapHistory: []
    },

    // Counter-Melody (C)
    counter: {
      enabled: true,
      style: 'echo', // 'echo' | 'contrary' | 'duet' | 'canon'
      x: Math.log2(330),
      targetX: Math.log2(330),
      prevX: Math.log2(330),
      lastLeap: 0,
      sounding: false,
      pulseEnv: 0,
      noteTimeLeft: 0,
      leapHistory: []
    },

    grooveEnabled: true,
    motifSeedA: [],
    motifSeedB: [],
    motifIntervalsA: [], // Actual log-pitch deltas played by Lead during Phrase A
    leadHistory: [],     // Recent { slot, xLog, deltaLog } for imitative Canon counterpoint
    songMelodyPlan: new Array(TOTAL_SIXTEENTHS).fill(null),
    songCounterPlan: new Array(TOTAL_SIXTEENTHS).fill(null),

    // Spectral Memory (short-term repulsion hills)
    memoryHills: [],

    // Precomputed Plomp-Levelt Field Curve
    fieldX: new Float32Array(FIELD_SAMPLES),
    fieldRaw: new Float32Array(FIELD_SAMPLES),
    fieldNorm: new Float32Array(FIELD_SAMPLES),
    dissonanceMin: 0,
    dissonanceMax: 1,
    liveChordDissonance: 0.14,

    // Mix & View
    masterVolume: 0.74,
    leadVolume: 0.78,
    counterVolume: 0.68,
    reverbMix: 0.45,
    warmth: 0.62,
    showNotes: true,
    show12TET: true,

    // Pointer Interaction State
    draggingVoiceIdx: -1, // -1 none, 0..N-1 chord/bass, -2 lead M, -3 counter C
    draggingCurve: null,  // 'melody' | 'tension' | 'morph' | 'variation' | 'scrub' | null
    hoveredCurve: null,
    hoverTimelineX: -1,
    hoverTimelineY: -1,
    lastTimelinePtIdx: -1,
    ripples: []
  };
}

export const state = createInitialState();
