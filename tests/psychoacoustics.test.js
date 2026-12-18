import test from 'node:test';
import assert from 'node:assert/strict';

import { FIELD_SAMPLES, TUNING_WORLDS } from '../src/constants.js';
import {
  computeActiveSpectrum,
  crossVoiceDissonance,
  depositMemory,
  deriveEmergentFunctionalGrammar,
  memoryPenaltyAt,
  partialRoughness,
  recomputeFieldCurve,
  spectralCoherence
} from '../src/psychoacoustics.js';
import { createInitialState } from '../src/state.js';

test('partialRoughness is zero for unison and positive for close beating partials', () => {
  assert.equal(partialRoughness(440, 1, 440, 1), 0);
  const roughSemi = partialRoughness(440, 1, 466.16, 1);
  const roughOct = partialRoughness(440, 1, 880, 1);
  assert.ok(roughSemi > 0.1);
  assert.ok(roughSemi > roughOct);
});

test('harmonic spectrum prefers octave and fifth over minor second', () => {
  const state = createInitialState();
  computeActiveSpectrum(state);
  const dOctave = crossVoiceDissonance(220, 440, state);
  const dFifth = crossVoiceDissonance(220, 330, state);
  const dMinor2 = crossVoiceDissonance(220, 233.08, state);

  assert.ok(dOctave < dMinor2);
  assert.ok(dFifth < dMinor2);
  assert.ok(spectralCoherence(220, 440, state) > spectralCoherence(220, 233.08, state));
});

test('deriveEmergentFunctionalGrammar discovers valid ratios across all 6 tuning worlds', () => {
  for (let idx = 0; idx < TUNING_WORLDS.length; idx++) {
    const state = createInitialState();
    state.worldIdx = idx;
    computeActiveSpectrum(state);
    const g = deriveEmergentFunctionalGrammar(state);

    assert.equal(g.home, 1.0);
    assert.ok(state.emergentScaleRatios.length >= 6);
    for (const key of ['mediant', 'subdom', 'dominant', 'color']) {
      assert.ok(g[key] > 1.0 && g[key] < state.pseudoOctaveRatio, `Invalid ${key} in world ${idx}`);
    }
  }
});

test('recomputeFieldCurve populates normalized dissonance field', () => {
  const state = createInitialState();
  computeActiveSpectrum(state);
  recomputeFieldCurve(state);
  assert.equal(state.fieldNorm.length, FIELD_SAMPLES);
  assert.ok(state.dissonanceMax >= state.dissonanceMin);
  for (let i = 0; i < FIELD_SAMPLES; i++) {
    assert.ok(state.fieldNorm[i] >= 0 && state.fieldNorm[i] <= 1);
  }
});

test('spectral memory deposits and decays repulsion penalty', () => {
  const state = createInitialState();
  state.variationStrength = 0.5;
  const x = Math.log2(330);
  assert.equal(memoryPenaltyAt(x, state), 0);
  depositMemory(x, 0.5, state);
  assert.ok(memoryPenaltyAt(x, state) > 0.2);
  assert.ok(memoryPenaltyAt(x + 0.5, state) < memoryPenaltyAt(x, state));
});
