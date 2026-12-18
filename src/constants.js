export const MIN_HZ = 92;
export const MAX_HZ = 1080;
export const MIN_LOG = Math.log2(MIN_HZ);
export const MAX_LOG = Math.log2(MAX_HZ);

// Lead & Counter melodic registers (mapped onto the Timeline's vertical pitch staff)
export const LEAD_MIN_HZ = 250; // ~B3
export const LEAD_MAX_HZ = 980; // ~B5
export const LEAD_MIN_LOG = Math.log2(LEAD_MIN_HZ);
export const LEAD_MAX_LOG = Math.log2(LEAD_MAX_HZ);

export const COUNTER_MIN_HZ = 175; // ~F3
export const COUNTER_MAX_HZ = 760; // ~F#5
export const COUNTER_MIN_LOG = Math.log2(COUNTER_MIN_HZ);
export const COUNTER_MAX_LOG = Math.log2(COUNTER_MAX_HZ);

export const BARS = 8;
export const SIXTEENTHS_PER_BAR = 16;
export const TOTAL_SIXTEENTHS = BARS * SIXTEENTHS_PER_BAR; // 128 slots
export const CURVE_POINTS = 64;
export const FIELD_SAMPLES = 260;
export const MAX_PARTIALS = 7;

// Metric strength for each 16th-note position in a 4/4 bar (0..15)
// Strong beats demand consonance; weak off-beat 16ths allow passing tones & suspensions
export const METRIC_WEIGHTS = [
  1.00, 0.16, 0.38, 0.22,
  0.64, 0.16, 0.36, 0.24,
  0.84, 0.16, 0.38, 0.22,
  0.62, 0.18, 0.42, 0.26
];

export const TIMELINE_LEFT_GUTTER = 46;
export const TIMELINE_TOP_RAIL = 24;
export const TIMELINE_BOT_PAD = 14;

export const FIELD_PAD = {
  top: 24,
  bottom: 46,
  left: 14,
  right: 14
};

export const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

export const STAFF_NOTES = [
  { label: 'B5', midi: 83 },
  { label: 'G5', midi: 79 },
  { label: 'E5', midi: 76 },
  { label: 'C5', midi: 72, isC: true },
  { label: 'A4', midi: 69 },
  { label: 'F4', midi: 65 },
  { label: 'D4', midi: 62 },
  { label: 'C4', midi: 60, isC: true }
];

export const FIELD_NOTE_TICKS = [
  { label: 'G2', midi: 43 },
  { label: 'C3', midi: 48, isC: true },
  { label: 'E3', midi: 52 },
  { label: 'G3', midi: 55 },
  { label: 'C4', midi: 60, isC: true },
  { label: 'E4', midi: 64 },
  { label: 'G4', midi: 67 },
  { label: 'C5', midi: 72, isC: true },
  { label: 'E5', midi: 76 },
  { label: 'G5', midi: 79 },
  { label: 'C6', midi: 84, isC: true }
];

// Six distinct physical spectra (Tuning Worlds)
export const TUNING_WORLDS = [
  {
    id: 'harmonic',
    name: 'Harmonic',
    short: 'Harmonic',
    accent: '#34d399',
    baseRatios: [1, 2, 3, 4, 5, 6, 7],
    baseAmps: [1.0, 0.72, 0.52, 0.38, 0.28, 0.20, 0.14],
    pseudoOctave: 2.0
  },
  {
    id: 'golden',
    name: 'Golden φⁿ',
    short: 'Golden φⁿ',
    accent: '#fbbf24',
    baseRatios: [1, 1.618, 2.618, 4.236, 6.854, 11.09],
    baseAmps: [1.0, 0.78, 0.56, 0.36, 0.22, 0.12],
    pseudoOctave: 1.618
  },
  {
    id: 'bell',
    name: 'Gamelan Bell',
    short: 'Gamelan',
    accent: '#38bdf8',
    baseRatios: [1, 1.594, 2.136, 2.296, 2.653, 2.918, 3.599],
    baseAmps: [1.0, 0.72, 0.54, 0.44, 0.32, 0.22, 0.14],
    pseudoOctave: 2.136
  },
  {
    id: 'bohlen',
    name: 'Bohlen-Pierce',
    short: 'Tritave 3:1',
    accent: '#a78bfa',
    baseRatios: [1, 3, 5, 7, 9, 11],
    baseAmps: [1.0, 0.70, 0.48, 0.34, 0.22, 0.14],
    pseudoOctave: 3.0
  },
  {
    id: 'prime',
    name: 'Prime Series',
    short: 'Primes',
    accent: '#fb7185',
    baseRatios: [1, 2, 3, 5, 7, 11, 13],
    baseAmps: [1.0, 0.70, 0.52, 0.38, 0.28, 0.18, 0.12],
    pseudoOctave: 2.0
  },
  {
    id: 'stretched',
    name: 'Stretched FM',
    short: 'Stretch FM',
    accent: '#e879f9',
    baseRatios: [1, 2.20, 3.50, 4.86, 6.26, 7.70],
    baseAmps: [1.0, 0.74, 0.52, 0.36, 0.24, 0.15],
    pseudoOctave: 2.20
  }
];

export const FUNCTIONS = [
  { key: 'home', label: 'Home', short: '⌂ I', color: '#34d399' },
  { key: 'mediant', label: 'Mediant', short: 'III', color: '#38bdf8' },
  { key: 'subdom', label: 'Subdom', short: 'IV', color: '#a78bfa' },
  { key: 'dominant', label: 'Dominant', short: 'V', color: '#fb7185' },
  { key: 'color', label: 'Color', short: 'VI', color: '#fbbf24' }
];

export const FEELS = [
  { key: 'harp', label: 'Harp' },
  { key: 'felt', label: 'Felt' },
  { key: 'bowed', label: 'Bowed' }
];

export const PHRASE_NAMES = [
  'A • Statement',
  "A' • Development",
  'B • Contrast',
  "A'' • Resolution"
];

export const VOICE_COLORS = ['#34d399', '#a78bfa', '#818cf8', '#c084fc', '#67e8f9'];

export const CURVE_META = {
  melody: { color: '#38bdf8', min: 0, max: 1, dashed: false, label: 'Melody' },
  tension: { color: '#fb7185', min: 0, max: 1, dashed: false, label: 'Tension' },
  morph: { color: '#a78bfa', min: 0.88, max: 1.15, dashed: false, label: 'Morph α' },
  variation: { color: '#fbbf24', min: 0, max: 1, dashed: true, label: 'Variation' }
};

export const CURVE_ORDER = ['variation', 'morph', 'tension', 'melody'];

export function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

export function normToLeadLog(n) {
  return LEAD_MIN_LOG + clamp(n, 0, 1) * (LEAD_MAX_LOG - LEAD_MIN_LOG);
}

export function leadLogToNorm(x) {
  return clamp((x - LEAD_MIN_LOG) / (LEAD_MAX_LOG - LEAD_MIN_LOG), 0, 1);
}

export function midiToLog(midi) {
  return Math.log2(440 * Math.pow(2, (midi - 69) / 12));
}

/**
 * Converts any raw frequency in Hz to nearest 12-TET classical note + microtonal cents offset.
 */
export function freqToNoteInfo(hz) {
  const safeHz = Math.max(20, hz);
  const midiFloat = 69 + 12 * Math.log2(safeHz / 440);
  const midiRound = Math.round(midiFloat);
  const cents = Math.round((midiFloat - midiRound) * 100);
  const pc = ((midiRound % 12) + 12) % 12;
  const octave = Math.floor(midiRound / 12) - 1;
  const name = `${NOTE_NAMES[pc]}${octave}`;
  const sign = cents > 0 ? '+' : '';
  const centsStr = cents === 0 ? '0¢' : `${sign}${cents}¢`;
  const compact = Math.abs(cents) <= 2 ? name : `${name} ${centsStr}`;
  return {
    name,
    octave,
    midiRound,
    cents,
    centsStr,
    compact,
    isClose12TET: Math.abs(cents) <= 10
  };
}
