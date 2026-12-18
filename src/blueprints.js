export const BLUEPRINTS = [
  {
    name: 'Harmonic Nocturne',
    worldIdx: 0,
    bpm: 86,
    homeHz: 146.83, // D3
    counterStyle: 'echo',
    melodyStyle: 'balanced',
    roots: ['home', 'color', 'subdom', 'dominant', 'home', 'mediant', 'dominant', 'home'],
    feels: ['harp', 'harp', 'felt', 'felt', 'harp', 'bowed', 'felt', 'harp'],
    melody: [[0, 0.36], [0.22, 0.50], [0.45, 0.44], [0.68, 0.78], [0.85, 0.52], [1, 0.34]],
    tension: [[0, 0.14], [0.25, 0.22], [0.50, 0.34], [0.72, 0.62], [0.86, 0.28], [1, 0.12]],
    morph: [[0, 1.00], [0.45, 1.00], [0.70, 1.03], [0.88, 1.00], [1, 1.00]],
    variation: [[0, 0.22], [0.55, 0.38], [0.78, 0.48], [1, 0.20]]
  },
  {
    name: 'Golden Song (φⁿ)',
    worldIdx: 1,
    bpm: 92,
    homeHz: 155.56,
    counterStyle: 'echo',
    melodyStyle: 'balanced',
    roots: ['home', 'mediant', 'color', 'dominant', 'subdom', 'color', 'dominant', 'home'],
    feels: ['harp', 'felt', 'harp', 'felt', 'harp', 'harp', 'bowed', 'harp'],
    melody: [[0, 0.40], [0.28, 0.62], [0.50, 0.46], [0.70, 0.80], [0.88, 0.50], [1, 0.38]],
    tension: [[0, 0.16], [0.35, 0.28], [0.68, 0.56], [0.88, 0.22], [1, 0.14]],
    morph: [[0, 1.00], [0.50, 1.00], [0.72, 1.05], [0.90, 1.00], [1, 1.00]],
    variation: [[0, 0.26], [0.60, 0.44], [1, 0.22]]
  },
  {
    name: 'Gamelan Courtyard',
    worldIdx: 2,
    bpm: 96,
    homeHz: 164.81,
    counterStyle: 'contrary',
    melodyStyle: 'lyrical',
    roots: ['home', 'subdom', 'home', 'mediant', 'color', 'dominant', 'subdom', 'home'],
    feels: ['harp', 'harp', 'harp', 'felt', 'harp', 'harp', 'felt', 'harp'],
    melody: [[0, 0.48], [0.25, 0.66], [0.50, 0.54], [0.72, 0.76], [0.90, 0.44], [1, 0.46]],
    tension: [[0, 0.18], [0.40, 0.26], [0.68, 0.50], [0.88, 0.20], [1, 0.16]],
    morph: [[0, 1.00], [0.55, 1.00], [0.75, 1.04], [0.92, 1.00], [1, 1.00]],
    variation: [[0, 0.24], [0.58, 0.42], [1, 0.20]]
  },
  {
    name: 'Prime Groove',
    worldIdx: 4,
    bpm: 102,
    homeHz: 130.81, // C3
    counterStyle: 'contrary',
    melodyStyle: 'leaps',
    roots: ['home', 'color', 'dominant', 'home', 'subdom', 'mediant', 'dominant', 'home'],
    feels: ['harp', 'harp', 'felt', 'harp', 'harp', 'harp', 'felt', 'harp'],
    melody: [[0, 0.34], [0.22, 0.58], [0.45, 0.42], [0.68, 0.84], [0.85, 0.54], [1, 0.36]],
    tension: [[0, 0.20], [0.35, 0.32], [0.66, 0.66], [0.88, 0.24], [1, 0.18]],
    morph: [[0, 1.00], [0.52, 1.00], [0.74, 1.06], [0.90, 1.00], [1, 1.00]],
    variation: [[0, 0.28], [0.62, 0.52], [1, 0.24]]
  },
  {
    name: 'Tritave Cathedral',
    worldIdx: 3,
    bpm: 76,
    homeHz: 123.47,
    counterStyle: 'duet',
    melodyStyle: 'lyrical',
    roots: ['home', 'mediant', 'subdom', 'home', 'color', 'dominant', 'subdom', 'home'],
    feels: ['bowed', 'bowed', 'felt', 'bowed', 'bowed', 'felt', 'bowed', 'bowed'],
    melody: [[0, 0.32], [0.30, 0.52], [0.58, 0.68], [0.76, 0.74], [0.92, 0.40], [1, 0.32]],
    tension: [[0, 0.12], [0.40, 0.24], [0.70, 0.52], [0.90, 0.16], [1, 0.10]],
    morph: [[0, 1.00], [0.55, 1.02], [0.75, 1.04], [0.92, 1.00], [1, 1.00]],
    variation: [[0, 0.16], [0.60, 0.30], [1, 0.15]]
  }
];
