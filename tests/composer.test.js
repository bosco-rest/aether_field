import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildSongCounterPlan,
  generateMotifSeeds,
  initVoices,
  resolveMidBarSuspension,
  solveChordTransition,
  solveCounterNote,
  solveMelodyNote
} from '../src/composer.js';
import {
  COUNTER_MAX_LOG,
  COUNTER_MIN_LOG,
  LEAD_MAX_LOG,
  LEAD_MIN_LOG,
  TOTAL_SIXTEENTHS
} from '../src/constants.js';
import { makeCurveFromAnchors } from '../src/curves.js';
import {
  computeActiveSpectrum,
  deriveEmergentFunctionalGrammar
} from '../src/psychoacoustics.js';
import { createInitialState } from '../src/state.js';

function makeDeterministicState() {
  const state = createInitialState();
  state.variationStrength = 0;
  state.curves.melody = makeCurveFromAnchors([[0, 0.4], [0.5, 0.6], [1, 0.4]]);
  state.curves.tension = makeCurveFromAnchors([[0, 0.2], [1, 0.2]]);
  state.curves.morph = makeCurveFromAnchors([[0, 1.0], [1, 1.0]]);
  state.curves.variation = makeCurveFromAnchors([[0, 0], [1, 0]]);
  computeActiveSpectrum(state);
  deriveEmergentFunctionalGrammar(state);
  initVoices(4, state);
  return state;
}

test("generateMotifSeeds builds 8-bar (128-sixteenth) A-A'-B-A'' plan with final cadence", () => {
  const state = makeDeterministicState();
  generateMotifSeeds(state, () => 0);

  assert.equal(state.songMelodyPlan.length, TOTAL_SIXTEENTHS);
  const notes = state.songMelodyPlan.filter(Boolean);
  assert.ok(notes.length >= 24);
  assert.ok(notes.some((n) => n.phrase === 1 && n.isQuestion));
  assert.ok(notes.some((n) => n.phrase === 3 && n.isCadence));
  assert.ok(notes.every((n) => typeof n.metricWeight === 'number'));
});

test('buildSongCounterPlan supports echo, contrary, duet, and canon styles', () => {
  const state = makeDeterministicState();
  generateMotifSeeds(state, () => 0);

  for (const style of ['echo', 'contrary', 'duet', 'canon']) {
    state.counter.style = style;
    buildSongCounterPlan(state);
    const counterNotes = state.songCounterPlan.filter(Boolean);
    assert.ok(counterNotes.length > 0, `Expected counter notes for style=${style}`);
    assert.ok(
      counterNotes.some((n) => n.isCadence),
      `Expected cadence counter note for style=${style}`
    );
  }
});

test('solveChordTransition is deterministic when variationStrength is 0', () => {
  const s1 = makeDeterministicState();
  const s2 = makeDeterministicState();

  const t1 = solveChordTransition(0, s1, () => 0.5);
  const t2 = solveChordTransition(0, s2, () => 0.5);

  assert.equal(t1.length, 4);
  assert.deepEqual(
    t1.map((t) => t.freqHz),
    t2.map((t) => t.freqHz)
  );
  assert.ok(t1[0].freqHz >= 97.9 && t1[0].freqHz <= 215.1);
});

test('high-tension non-home bar creates a mid-bar suspension that resolves on beat 3', () => {
  const state = makeDeterministicState();
  state.bars[1].root = 'dominant';
  state.targetTension = 0.55;
  solveChordTransition(1, state, () => 0.5);

  assert.ok(state.pendingSuspension !== null);
  const resolved = resolveMidBarSuspension(1, state);
  assert.ok(resolved !== null);
  assert.equal(state.pendingSuspension, null);
});

test('solveMelodyNote and solveCounterNote stay within their registers', () => {
  const state = makeDeterministicState();
  solveChordTransition(0, state, () => 0.5);

  const leadX = solveMelodyNote(
    { slot: 0, dur: 2, accent: 0.9, step: 1, metricWeight: 1.0, isCadence: false, isQuestion: false },
    0.25,
    state,
    () => 0.5
  );
  assert.ok(leadX >= LEAD_MIN_LOG - 0.05 && leadX <= LEAD_MAX_LOG + 0.05);

  state.lead.x = leadX;
  const counterX = solveCounterNote(
    { slot: 2, dur: 2, accent: 0.8, step: -1, metricWeight: 0.38, isCadence: false, isQuestion: false },
    0.25,
    state,
    () => 0.5
  );
  assert.ok(counterX >= COUNTER_MIN_LOG - 0.06 && counterX <= COUNTER_MAX_LOG + 0.06);
});
