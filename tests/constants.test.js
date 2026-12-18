import test from 'node:test';
import assert from 'node:assert/strict';

import {
  TUNING_WORLDS,
  freqToNoteInfo,
  leadLogToNorm,
  midiToLog,
  normToLeadLog
} from '../src/constants.js';
import { BLUEPRINTS } from '../src/blueprints.js';

test('freqToNoteInfo resolves A4 = 440 Hz accurately', () => {
  const info = freqToNoteInfo(440);
  assert.equal(info.name, 'A4');
  assert.equal(info.midiRound, 69);
  assert.equal(info.cents, 0);
  assert.equal(info.centsStr, '0¢');
  assert.equal(info.compact, 'A4');
  assert.equal(info.isClose12TET, true);
});

test('freqToNoteInfo reports microtonal cents offsets for pure 5/4 major third', () => {
  const justE4 = 261.6256 * 1.25; // C4 * 5/4 ≈ 327.03 Hz (E4 -14¢)
  const info = freqToNoteInfo(justE4);
  assert.equal(info.name, 'E4');
  assert.equal(info.cents, -14);
  assert.equal(info.centsStr, '-14¢');
  assert.equal(info.isClose12TET, false);
});

test('midiToLog and lead norm conversions round-trip cleanly', () => {
  assert.ok(Math.abs(Math.pow(2, midiToLog(69)) - 440) < 1e-9);
  for (const n of [0, 0.25, 0.5, 0.75, 1]) {
    assert.ok(Math.abs(leadLogToNorm(normToLeadLog(n)) - n) < 1e-9);
  }
});

test('all tuning worlds and song blueprints have valid structure', () => {
  assert.equal(TUNING_WORLDS.length, 6);
  for (const w of TUNING_WORLDS) {
    assert.equal(w.baseRatios.length, w.baseAmps.length);
    assert.equal(w.baseRatios[0], 1);
    assert.ok(w.pseudoOctave > 1.3);
  }
  assert.equal(BLUEPRINTS.length, 5);
  for (const bp of BLUEPRINTS) {
    assert.ok(bp.worldIdx >= 0 && bp.worldIdx < TUNING_WORLDS.length);
    assert.equal(bp.roots.length, 8);
    assert.equal(bp.feels.length, 8);
  }
});
