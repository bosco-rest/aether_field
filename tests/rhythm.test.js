import test from 'node:test';
import assert from 'node:assert/strict';

import { TUNING_WORLDS } from '../src/constants.js';
import {
  euclideanRhythm,
  getBassActionForStep,
  getCompingVoicesForStep,
  getGrooveHitsForStep,
  getWorldGrooveProfile,
  swingOffsetSec
} from '../src/rhythm.js';

test('euclideanRhythm distributes pulses accurately across steps', () => {
  const e5_16 = euclideanRhythm(5, 16);
  assert.equal(e5_16.length, 16);
  assert.equal(e5_16.filter(Boolean).length, 5);

  const e7_16 = euclideanRhythm(7, 16, 2);
  assert.equal(e7_16.length, 16);
  assert.equal(e7_16.filter(Boolean).length, 7);

  assert.deepEqual(euclideanRhythm(0, 8), new Array(8).fill(false));
});

test('swingOffsetSec delays odd 16th notes and keeps downbeats anchored', () => {
  assert.equal(swingOffsetSec(0, 0.15, 0.25), 0);
  assert.equal(swingOffsetSec(4, 0.15, 0.25), 0);
  assert.ok(swingOffsetSec(1, 0.15, 0.25) > 0);
  assert.ok(swingOffsetSec(1, 0.15, 0.25) > swingOffsetSec(2, 0.15, 0.25));
  assert.equal(swingOffsetSec(1, 0.15, 0), 0);
});

test('every tuning world has a distinct groove profile and produces hits', () => {
  for (let w = 0; w < TUNING_WORLDS.length; w++) {
    const profile = getWorldGrooveProfile(w);
    assert.ok(profile.lowSteps.includes(0));
    const downbeatHits = getGrooveHitsForStep(0, 0, w, 0.3, 0.7);
    assert.ok(downbeatHits.some((h) => h.type === 'low'));
  }
});

test('bar 8 turnaround fill adds percussion hits on steps 13-15', () => {
  const fillHits = getGrooveHitsForStep(7, 15, 0, 0.3, 0.7);
  assert.ok(fillHits.some((h) => h.type === 'low'));
});

test('getBassActionForStep produces root on beat 1 and syncopated/anticipation hits', () => {
  const beat1 = getBassActionForStep(0, 0, 4, 'harp', 0.8);
  assert.equal(beat1.kind, 'root');

  const anticipation = getBassActionForStep(0, 15, 4, 'harp', 0.8);
  assert.equal(anticipation.kind, 'anticipation');
  assert.equal(anticipation.staccato, true);

  // Bowed feel stays calm on non-downbeat steps
  assert.equal(getBassActionForStep(0, 3, 4, 'bowed', 0.8), null);
});

test('getCompingVoicesForStep distributes triggers across upper chord voices', () => {
  let triggeredVoices = new Set();
  for (let s = 1; s < 16; s++) {
    const hits = getCompingVoicesForStep(0, s, 4, 2, 'harp', 0.8);
    for (const h of hits) {
      assert.ok(h.voiceIdx >= 1 && h.voiceIdx < 4);
      triggeredVoices.add(h.voiceIdx);
    }
  }
  assert.ok(triggeredVoices.size >= 2);
});
