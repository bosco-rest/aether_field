import { SpectralAudioEngine } from './audio.js';
import { BLUEPRINTS } from './blueprints.js';
import {
  applyMelodicNoteState,
  buildSongCounterPlan,
  generateMotifSeeds,
  getBarBassLog,
  initVoices,
  resolveMidBarSuspension,
  solveChordTransition,
  solveCounterNote,
  solveMelodyNote
} from './composer.js';
import {
  BARS,
  PHRASE_NAMES,
  SIXTEENTHS_PER_BAR,
  TOTAL_SIXTEENTHS,
  TUNING_WORLDS,
  clamp,
  freqToNoteInfo,
  leadLogToNorm,
  normToLeadLog
} from './constants.js';
import { makeCurveFromAnchors, sampleCurve } from './curves.js';
import { bindInteractions } from './interactions.js';
import {
  computeActiveSpectrum,
  deriveEmergentFunctionalGrammar,
  recomputeFieldCurve
} from './psychoacoustics.js';
import { createRenderer } from './renderer.js';
import {
  getBassActionForStep,
  getCompingVoicesForStep,
  getGrooveHitsForStep,
  getWorldGrooveProfile,
  swingOffsetSec
} from './rhythm.js';
import { state } from './state.js';
import { createUI, getDomRefs } from './ui.js';

const dom = getDomRefs();
const renderer = createRenderer(dom, state);

let ui;
const audioEngine = new SpectralAudioEngine(state, (msg) => ui.showToast(msg));

// Lookahead Web Audio Sequencer state
const LOOKAHEAD_SEC = 0.10;
const SCHEDULER_INTERVAL_MS = 25;
let schedulerTimer = null;
let nextStepIdx = 0;
let nextStepTime = 0;

function sixteenthDurationSec() {
  return (60 / state.bpm) * 0.25;
}

function resetSchedulerAtPlayhead() {
  const slot = Math.min(TOTAL_SIXTEENTHS - 1, Math.max(0, Math.floor(state.playhead * TOTAL_SIXTEENTHS)));
  nextStepIdx = slot;
  if (audioEngine.ctx) {
    nextStepTime = audioEngine.ctx.currentTime + 0.02;
  }
}

function advanceStepIndex(idx) {
  let next = idx + 1;
  if (state.loopBarIdx >= 0) {
    const start = state.loopBarIdx * SIXTEENTHS_PER_BAR;
    const end = start + SIXTEENTHS_PER_BAR;
    if (next >= end || next < start) next = start;
  } else if (next >= TOTAL_SIXTEENTHS) {
    next = 0;
  }
  return next;
}

function updateActiveSpectrum(recomputeGrammar = false) {
  computeActiveSpectrum(state);
  if (recomputeGrammar) {
    deriveEmergentFunctionalGrammar(state);
    ui.renderGrammarUI();
    ui.renderValleyChips();
    ui.renderBarStrip();
  }
  recomputeFieldCurve(state);
  renderer.drawMiniSpectrum();
  if (state.audioRunning) {
    audioEngine.syncSpectrumAndFreqs();
  }
}

function runChordTransition(barIdx, when = null) {
  const triggered = solveChordTransition(barIdx, state);
  if (state.audioRunning) {
    for (const t of triggered) {
      audioEngine.triggerChordVoice(t.voiceIdx, t.freqHz, t.feel, t.velocity, when, t.staccato);
    }
  }
  ui.updateLiveScoreUI();
}

function triggerLeadNote(xLog, durSixteenths, accent, recordLeap = true, when = null, staccato = false) {
  const durSec = applyMelodicNoteState(
    state.lead,
    xLog,
    durSixteenths,
    state.bpm,
    0.09,
    0.92,
    recordLeap,
    staccato
  );
  if (state.audioRunning && state.lead.enabled) {
    audioEngine.triggerLeadNote(Math.pow(2, xLog), durSec, accent, when, staccato);
  }
  ui.updateLiveScoreUI();
}

function triggerCounterNote(xLog, durSixteenths, accent, recordLeap = true, when = null, staccato = false) {
  const durSec = applyMelodicNoteState(
    state.counter,
    xLog,
    durSixteenths,
    state.bpm,
    0.10,
    0.92,
    recordLeap,
    staccato
  );
  if (state.audioRunning && state.counter.enabled) {
    audioEngine.triggerCounterNote(Math.pow(2, xLog), durSec, accent, when, staccato);
  }
  ui.updateLiveScoreUI();
}

function syncParamsFromPlayhead() {
  const p = state.playhead;
  const melVal = sampleCurve(state.curves.melody, p);
  const tenVal = sampleCurve(state.curves.tension, p);
  const morVal = sampleCurve(state.curves.morph, p);
  const varVal = sampleCurve(state.curves.variation, p);

  state.targetTension = tenVal;
  state.variationStrength = varVal;

  const melHz = Math.pow(2, normToLeadLog(melVal));
  const melNi = freqToNoteInfo(melHz);
  dom.valCurveMelody.textContent = state.showNotes ? melNi.name : `${Math.round(melHz)}Hz`;
  dom.valCurveTension.textContent = tenVal.toFixed(2);
  dom.valCurveMorph.textContent = morVal.toFixed(2);
  dom.valCurveVar.textContent = varVal.toFixed(2);

  if (Math.abs(morVal - state.morphAlpha) > 0.004) {
    state.morphAlpha = morVal;
    updateActiveSpectrum(false);
  }
}

function syncRhythmControlsUI() {
  dom.sldSwing.value = state.swing;
  dom.valSwing.textContent = `${Math.round(state.swing * 100)}%`;
  dom.sldDelay.value = state.delayMix;
  dom.valDelay.textContent = `${Math.round(state.delayMix * 100)}%`;
  dom.sldRhythm.value = state.rhythmComplexity;
  dom.valRhythm.textContent = `${Math.round(state.rhythmComplexity * 100)}%`;
}

function setGlobalTuningWorld(idx, notify = true) {
  state.worldIdx = idx;
  const groove = getWorldGrooveProfile(idx);
  state.swing = groove.defaultSwing;
  syncRhythmControlsUI();
  for (let s = 0; s < TOTAL_SIXTEENTHS; s++) {
    if (state.songMelodyPlan[s]) delete state.songMelodyPlan[s].playedNorm;
    if (state.songCounterPlan[s]) delete state.songCounterPlan[s].playedNorm;
  }
  state.motifIntervalsA = [];
  state.leadHistory = [];
  ui.renderWorldBar();
  updateActiveSpectrum(true);
  runChordTransition(Math.min(BARS - 1, Math.floor(state.playhead * BARS)));
  if (notify) ui.showToast(`Tuning World: ${TUNING_WORLDS[idx].name}`);
}

function loadBlueprint(idx, notify = false) {
  const bp = BLUEPRINTS[idx] || BLUEPRINTS[0];
  state.worldIdx = bp.worldIdx;
  state.bpm = bp.bpm;
  state.homeBaseHz = bp.homeHz;
  state.homeBaseLog = Math.log2(bp.homeHz);
  state.driftOffsetOct = 0;
  state.counter.style = bp.counterStyle;
  state.lead.style = bp.melodyStyle;
  state.swing = bp.swing ?? getWorldGrooveProfile(bp.worldIdx).defaultSwing;
  state.delayMix = bp.delayMix ?? 0.28;
  state.rhythmComplexity = bp.rhythmComplexity ?? 0.65;

  dom.valBpm.textContent = `${state.bpm} BPM`;
  dom.selCounterStyle.value = state.counter.style;
  dom.selMelodyStyle.value = state.lead.style;
  syncRhythmControlsUI();

  for (let b = 0; b < BARS; b++) {
    state.bars[b] = { root: bp.roots[b], feel: bp.feels[b] };
  }
  state.curves.melody = makeCurveFromAnchors(bp.melody);
  state.curves.tension = makeCurveFromAnchors(bp.tension);
  state.curves.morph = makeCurveFromAnchors(bp.morph);
  state.curves.variation = makeCurveFromAnchors(bp.variation);

  state.playhead = 0;
  state.lastSixteenthIdx = -1;
  state.lastBarIdx = -1;
  state.loopBarIdx = -1;
  state.memoryHills = [];
  state.motifIntervalsA = [];
  state.leadHistory = [];
  resetSchedulerAtPlayhead();

  ui.renderWorldBar();
  syncParamsFromPlayhead();
  updateActiveSpectrum(true);
  initVoices(state.voiceCount, state);
  if (state.audioRunning) {
    audioEngine.rebuildVoiceNodes();
    audioEngine.syncMix();
    audioEngine.syncDelayTime();
  }
  generateMotifSeeds(state);
  runChordTransition(0);
  ui.renderBarStrip();
  ui.renderBarEditor();
  ui.updateLiveScoreUI();

  if (notify) ui.showToast(`Loaded: ${bp.name}`);
}

function mutateCurrentSong() {
  const midRoots = ['mediant', 'subdom', 'dominant', 'color'];
  const pick = () => midRoots[Math.floor(Math.random() * midRoots.length)];
  state.bars[0].root = 'home';
  state.bars[1].root = pick();
  state.bars[2].root = pick();
  state.bars[3].root = Math.random() < 0.65 ? 'dominant' : 'subdom';
  state.bars[4].root = Math.random() < 0.5 ? 'home' : 'color';
  state.bars[5].root = pick();
  state.bars[6].root = 'dominant';
  state.bars[7].root = 'home';

  const climax = 0.68 + Math.random() * 0.22;
  state.curves.melody = makeCurveFromAnchors([
    [0, 0.30 + Math.random() * 0.16],
    [0.25, 0.44 + Math.random() * 0.20],
    [0.50, 0.36 + Math.random() * 0.18],
    [0.70, climax],
    [0.88, 0.42 + Math.random() * 0.14],
    [1, 0.32 + Math.random() * 0.10]
  ]);
  state.curves.tension = makeCurveFromAnchors([
    [0, 0.12 + Math.random() * 0.10],
    [0.40, 0.24 + Math.random() * 0.16],
    [0.70, 0.50 + Math.random() * 0.26],
    [0.90, 0.18 + Math.random() * 0.10],
    [1, 0.12]
  ]);
  const morphPeak = 1.0 + (Math.random() - 0.35) * 0.09;
  state.curves.morph = makeCurveFromAnchors([
    [0, 1.0],
    [0.50, 1.0],
    [0.72, morphPeak],
    [0.90, 1.0],
    [1, 1.0]
  ]);

  generateMotifSeeds(state);
  ui.renderBarStrip();
  ui.renderBarEditor();
  syncParamsFromPlayhead();
  runChordTransition(Math.min(BARS - 1, Math.floor(state.playhead * BARS)));
  ui.showToast(`Mutated inside ${TUNING_WORLDS[state.worldIdx].name}`);
}

/**
 * Schedules all musical events for a single 16th-note slot (0..127) at sample-accurate `when`.
 */
function scheduleSixteenthSlot(slotIdx, when) {
  const barIdx = Math.floor(slotIdx / SIXTEENTHS_PER_BAR);
  const stepInBar = slotIdx % SIXTEENTHS_PER_BAR;
  const normPos = (slotIdx + 0.5) / TOTAL_SIXTEENTHS;
  const phraseIdx = Math.floor(barIdx / 2);
  const bar = state.bars[barIdx];

  state.lastSixteenthIdx = slotIdx;
  dom.lblPhraseNow.textContent = PHRASE_NAMES[phraseIdx];

  // 1. Bar boundary -> Solve new chord voicing & Bass root
  if (stepInBar === 0 || barIdx !== state.lastBarIdx) {
    state.lastBarIdx = barIdx;
    runChordTransition(barIdx, when);
    ui.renderBarStrip();
  } else {
    // 1b. Mid-bar harmonic suspension resolution on beat 3 (step 8)
    if (stepInBar === 8) {
      const resolved = resolveMidBarSuspension(barIdx, state);
      if (resolved && state.audioRunning) {
        audioEngine.triggerChordVoice(
          resolved.voiceIdx,
          resolved.freqHz,
          resolved.feel,
          resolved.velocity,
          when,
          false
        );
      }
    }

    // 1c. Rhythmic Bassline ostinato & next-bar root anticipation
    const bassAction = getBassActionForStep(
      barIdx,
      stepInBar,
      state.worldIdx,
      bar.feel,
      state.rhythmComplexity
    );
    if (bassAction && state.voices[0] && !state.voices[0].pinned && state.draggingVoiceIdx !== 0) {
      const octLog = Math.log2(Math.max(1.38, state.pseudoOctaveRatio));
      let bassTargetLog = state.currentRootLog;
      if (bassAction.kind === 'octave') {
        bassTargetLog = Math.min(Math.log2(340), state.currentRootLog + octLog * 0.5);
      } else if (bassAction.kind === 'anticipation') {
        const nextBarIdx = state.loopBarIdx >= 0 ? state.loopBarIdx : (barIdx + 1) % BARS;
        bassTargetLog = getBarBassLog(nextBarIdx, state);
      }
      state.voices[0].pulseEnv = 0.72;
      if (state.audioRunning) {
        audioEngine.triggerChordVoice(
          0,
          Math.pow(2, bassTargetLog),
          bar.feel,
          bassAction.velocity,
          when,
          bassAction.staccato
        );
      }
    }

    // 1d. Euclidean interlocking chord comping / Gamelan kotekan
    const compHits = getCompingVoicesForStep(
      barIdx,
      stepInBar,
      state.voices.length,
      state.worldIdx,
      bar.feel,
      state.rhythmComplexity
    );
    for (const hit of compHits) {
      const v = state.voices[hit.voiceIdx];
      if (v) {
        v.pulseEnv = Math.max(v.pulseEnv, 0.65);
        if (state.audioRunning) {
          audioEngine.triggerChordVoice(
            hit.voiceIdx,
            Math.pow(2, v.x),
            bar.feel,
            hit.velocity,
            when,
            hit.staccato
          );
        }
      }
    }
  }

  // 2. World-specific Euclidean percussion & turnaround fills
  if (state.grooveEnabled && state.audioRunning) {
    const hits = getGrooveHitsForStep(
      barIdx,
      stepInBar,
      state.worldIdx,
      state.targetTension,
      state.rhythmComplexity
    );
    for (const h of hits) {
      audioEngine.triggerGrooveHit(h.type, h.velocity, when);
    }
  }

  // 3. Lead Melody (M)
  if (state.lead.enabled && state.draggingVoiceIdx !== -2) {
    const noteSpec = state.songMelodyPlan[slotIdx];
    if (noteSpec) {
      const prevLeadX = state.lead.x;
      const chosenLog = solveMelodyNote(noteSpec, normPos, state);
      noteSpec.playedNorm = leadLogToNorm(chosenLog);
      noteSpec.playedHz = Math.pow(2, chosenLog);

      // Record Phrase A's actual pitch intervals for true motivic development in A', B, A''
      if (noteSpec.phrase === 0 && noteSpec.motifIdx >= 0) {
        state.motifIntervalsA[noteSpec.motifIdx] = noteSpec.motifIdx === 0 ? 0 : chosenLog - prevLeadX;
      }
      state.leadHistory.push({ slot: slotIdx, xLog: chosenLog, deltaLog: chosenLog - prevLeadX });
      if (state.leadHistory.length > 24) state.leadHistory.shift();

      triggerLeadNote(chosenLog, noteSpec.dur, noteSpec.accent, true, when, noteSpec.staccato);
    } else if (
      state.variationStrength > 0.65 &&
      stepInBar === 15 &&
      Math.random() < 0.35 * state.rhythmComplexity
    ) {
      // Spontaneous 16th-note pickup leading into the next bar
      const pickupLog = solveMelodyNote(
        {
          slot: 15,
          dur: 1,
          accent: 0.62,
          step: 1,
          staccato: true,
          metricWeight: 0.26,
          isCadence: false,
          isQuestion: false
        },
        normPos,
        state
      );
      triggerLeadNote(pickupLog, 1, 0.58, true, when, true);
    }
  }

  // 4. Counter-Melody (C)
  if (state.counter.enabled && state.draggingVoiceIdx !== -3) {
    const cSpec = state.songCounterPlan[slotIdx];
    if (cSpec) {
      const chosenCounterLog = solveCounterNote(cSpec, normPos, state);
      cSpec.playedNorm = leadLogToNorm(chosenCounterLog);
      cSpec.playedHz = Math.pow(2, chosenCounterLog);
      triggerCounterNote(chosenCounterLog, cSpec.dur, cSpec.accent, true, when, cSpec.staccato);
    }
  }
}

function runLookaheadScheduler() {
  if (!state.playing || !audioEngine.ctx) return;
  const now = audioEngine.ctx.currentTime;
  const stepSec = sixteenthDurationSec();

  // Guard against background-tab catch-up bursts
  if (nextStepTime < now - 0.15) {
    nextStepTime = now + 0.01;
  }

  while (nextStepTime < now + LOOKAHEAD_SEC) {
    const stepInBar = nextStepIdx % SIXTEENTHS_PER_BAR;
    const swungTime = nextStepTime + swingOffsetSec(stepInBar, stepSec, state.swing);
    scheduleSixteenthSlot(nextStepIdx, swungTime);
    nextStepIdx = advanceStepIndex(nextStepIdx);
    nextStepTime += stepSec;
  }
}

function startScheduler() {
  stopScheduler();
  resetSchedulerAtPlayhead();
  runLookaheadScheduler();
  schedulerTimer = setInterval(runLookaheadScheduler, SCHEDULER_INTERVAL_MS);
}

function stopScheduler() {
  if (schedulerTimer !== null) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
}

async function togglePlay() {
  if (!state.playing) {
    const ok = await audioEngine.start();
    if (!ok) return;
    state.playing = true;
    state.lastSixteenthIdx = -1;
    dom.playIcon.textContent = '■';
    dom.playLabel.textContent = 'Stop';
    dom.btnPlay.className =
      'flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-rose-500 to-pink-500 text-white font-bold text-xs shadow-lg shadow-rose-500/25 hover:brightness-110 active:scale-95 transition-all';
    startScheduler();
  } else {
    state.playing = false;
    stopScheduler();
    audioEngine.stopAllSound();
    state.lead.sounding = false;
    state.counter.sounding = false;
    dom.playIcon.textContent = '▶';
    dom.playLabel.textContent = 'Play';
    dom.btnPlay.className =
      'flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 text-obsidian font-bold text-xs shadow-lg shadow-emerald-500/25 hover:brightness-110 active:scale-95 transition-all';
    ui.updateLiveScoreUI();
  }
}

function setBpm(nextBpm) {
  state.bpm = clamp(nextBpm, 56, 148);
  dom.valBpm.textContent = `${state.bpm} BPM`;
  audioEngine.syncDelayTime();
}

ui = createUI(dom, state, {
  onSelectWorld: (idx) => setGlobalTuningWorld(idx, true),
  onSelectBar: (b) => {
    state.selectedBar = b;
    state.playhead = b / BARS;
    state.lastSixteenthIdx = -1;
    resetSchedulerAtPlayhead();
    syncParamsFromPlayhead();
    runChordTransition(b);
    ui.renderBarStrip();
    ui.renderBarEditor();
  },
  onSelectBarRoot: (barIdx, rootKey) => {
    state.bars[barIdx].root = rootKey;
    ui.renderBarStrip();
    ui.renderBarEditor();
    if (Math.floor(state.playhead * BARS) === barIdx) {
      runChordTransition(barIdx);
    }
  },
  onSelectBarFeel: (barIdx, feelKey) => {
    state.bars[barIdx].feel = feelKey;
    ui.renderBarEditor();
  },
  onAuditionValley: async (targetLog) => {
    if (!state.audioRunning) await audioEngine.start();
    triggerLeadNote(targetLog, 4, 0.9, true);
  }
});

function bindControls() {
  dom.selBlueprint.addEventListener('change', (e) =>
    loadBlueprint(parseInt(e.target.value, 10), true)
  );
  dom.btnPlay.addEventListener('click', togglePlay);
  dom.btnBpmDown.addEventListener('click', () => setBpm(state.bpm - 4));
  dom.btnBpmUp.addEventListener('click', () => setBpm(state.bpm + 4));
  dom.btnNewMotif.addEventListener('click', () => {
    generateMotifSeeds(state);
    ui.showToast("Generated fresh A–A'–B–A'' motif");
  });
  dom.btnMutate.addEventListener('click', mutateCurrentSong);

  dom.btnStudio.addEventListener('click', () => {
    dom.studioDrawer.classList.toggle('hidden');
    setTimeout(renderer.resizeCanvases, 20);
  });
  dom.btnGuide.addEventListener('click', () => dom.guideModal.classList.remove('hidden'));
  dom.btnCloseGuide.addEventListener('click', () => dom.guideModal.classList.add('hidden'));
  dom.guideModal.addEventListener('click', (e) => {
    if (e.target === dom.guideModal) dom.guideModal.classList.add('hidden');
  });

  dom.btnLoopBar.addEventListener('click', () => {
    state.loopBarIdx = state.loopBarIdx === state.selectedBar ? -1 : state.selectedBar;
    if (state.loopBarIdx !== -1) {
      state.playhead = state.loopBarIdx / BARS;
      state.lastSixteenthIdx = -1;
      resetSchedulerAtPlayhead();
    }
    ui.renderBarStrip();
    ui.renderBarEditor();
  });

  dom.btnToggleLead.addEventListener('click', () => {
    state.lead.enabled = !state.lead.enabled;
    dom.btnToggleLead.textContent = state.lead.enabled ? '♪ Lead ON' : '♪ Lead OFF';
    dom.btnToggleLead.className = state.lead.enabled
      ? 'text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-sky-500/20 border border-sky-400/50 text-sky-200 transition-all active:scale-95'
      : 'text-[11px] font-medium px-2.5 py-1 rounded-lg bg-obsidian/80 border border-slate-800 text-slate-400 transition-all active:scale-95';
    if (!state.lead.enabled) audioEngine.muteSoloVoice('lead');
    ui.updateLiveScoreUI();
  });

  dom.btnToggleCounter.addEventListener('click', () => {
    state.counter.enabled = !state.counter.enabled;
    dom.btnToggleCounter.textContent = state.counter.enabled ? '♫ Counter ON' : '♫ Counter OFF';
    dom.btnToggleCounter.className = state.counter.enabled
      ? 'text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-fuchsia-500/20 border border-fuchsia-400/50 text-fuchsia-200 transition-all active:scale-95'
      : 'text-[11px] font-medium px-2.5 py-1 rounded-lg bg-obsidian/80 border border-slate-800 text-slate-400 transition-all active:scale-95';
    if (!state.counter.enabled) audioEngine.muteSoloVoice('counter');
    ui.updateLiveScoreUI();
  });

  dom.btnToggleGroove.addEventListener('click', () => {
    state.grooveEnabled = !state.grooveEnabled;
    dom.btnToggleGroove.textContent = state.grooveEnabled ? '◉ Pulse ON' : '◉ Pulse OFF';
    dom.btnToggleGroove.className = state.grooveEnabled
      ? 'text-[11px] font-medium px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/40 text-emerald-200 transition-all active:scale-95'
      : 'text-[11px] font-medium px-2.5 py-1 rounded-lg bg-obsidian/80 border border-slate-800 text-slate-400 transition-all active:scale-95';
  });

  const syncNotesToggleUI = () => {
    dom.chkShowNotes.checked = state.showNotes;
    dom.btnToggleNotes.textContent = state.showNotes ? '♩ Notes ON' : '♩ Hz Mode';
    dom.btnToggleNotes.className = state.showNotes
      ? 'text-[11px] font-medium px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-400/40 text-amber-200 transition-all active:scale-95'
      : 'text-[11px] font-medium px-2.5 py-1 rounded-lg bg-obsidian/80 border border-slate-800 text-slate-400 transition-all active:scale-95';
    ui.renderBarStrip();
    ui.renderValleyChips();
    syncParamsFromPlayhead();
  };
  dom.btnToggleNotes.addEventListener('click', () => {
    state.showNotes = !state.showNotes;
    syncNotesToggleUI();
  });
  dom.chkShowNotes.addEventListener('change', (e) => {
    state.showNotes = e.target.checked;
    syncNotesToggleUI();
  });
  dom.chkShow12TET.addEventListener('change', (e) => {
    state.show12TET = e.target.checked;
  });

  // Studio sliders & selectors
  dom.sldVolume.addEventListener('input', (e) => {
    state.masterVolume = parseFloat(e.target.value);
    dom.valVolume.textContent = `${Math.round(state.masterVolume * 100)}%`;
    audioEngine.syncMix();
  });
  dom.sldReverb.addEventListener('input', (e) => {
    state.reverbMix = parseFloat(e.target.value);
    dom.valReverb.textContent = `${Math.round(state.reverbMix * 100)}%`;
    audioEngine.syncMix();
  });
  dom.sldLeadVol.addEventListener('input', (e) => {
    state.leadVolume = parseFloat(e.target.value);
    dom.valLeadVol.textContent = `${Math.round(state.leadVolume * 100)}%`;
  });
  dom.sldCounterVol.addEventListener('input', (e) => {
    state.counterVolume = parseFloat(e.target.value);
    dom.valCounterVol.textContent = `${Math.round(state.counterVolume * 100)}%`;
  });
  dom.sldWarmth.addEventListener('input', (e) => {
    state.warmth = parseFloat(e.target.value);
    dom.valWarmth.textContent = `${Math.round(state.warmth * 100)}%`;
    audioEngine.syncMix();
  });
  dom.sldDelay.addEventListener('input', (e) => {
    state.delayMix = parseFloat(e.target.value);
    dom.valDelay.textContent = `${Math.round(state.delayMix * 100)}%`;
    audioEngine.syncMix();
  });
  dom.sldSwing.addEventListener('input', (e) => {
    state.swing = parseFloat(e.target.value);
    dom.valSwing.textContent = `${Math.round(state.swing * 100)}%`;
  });
  dom.sldRhythm.addEventListener('input', (e) => {
    state.rhythmComplexity = parseFloat(e.target.value);
    dom.valRhythm.textContent = `${Math.round(state.rhythmComplexity * 100)}%`;
  });
  dom.sldHomeGravity.addEventListener('input', (e) => {
    state.homeGravity = parseFloat(e.target.value);
    dom.valHomeGravity.textContent = `${Math.round(state.homeGravity * 100)}%`;
  });

  dom.selMelodyStyle.addEventListener('change', (e) => {
    state.lead.style = e.target.value;
  });
  dom.selCounterStyle.addEventListener('change', (e) => {
    state.counter.style = e.target.value;
    buildSongCounterPlan(state);
    const labels = {
      echo: 'Call & Response',
      contrary: 'Contrary Motion',
      duet: 'Spectral Duet',
      canon: 'Imitative Canon'
    };
    ui.showToast(`Counter style: ${labels[state.counter.style]}`);
  });
  dom.selDriftMode.addEventListener('change', (e) => {
    state.driftMode = e.target.value;
  });

  dom.btnClearMemory.addEventListener('click', () => {
    state.memoryHills = [];
    ui.showToast('Spectral memory cleared');
  });
  dom.btnUnpinAll.addEventListener('click', () => {
    state.voices.forEach((v) => {
      v.pinned = false;
    });
    ui.showToast('All drone pins cleared');
  });

  document.querySelectorAll('.vcount-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cnt = parseInt(btn.dataset.vcount, 10);
      document.querySelectorAll('.vcount-btn').forEach((b) => {
        const active = parseInt(b.dataset.vcount, 10) === cnt;
        b.className = active
          ? 'vcount-btn px-2 py-0.5 rounded-md text-[11px] font-mono bg-emerald-500/20 text-emerald-200 border border-emerald-400/50'
          : 'vcount-btn px-2 py-0.5 rounded-md text-[11px] font-mono bg-slate-800/80 text-slate-300 border border-slate-700';
      });
      initVoices(cnt, state);
      if (state.audioRunning) audioEngine.rebuildVoiceNodes();
      runChordTransition(Math.min(BARS - 1, Math.floor(state.playhead * BARS)));
    });
  });
}

let lastTs = 0;
function tick(ts) {
  if (!lastTs) lastTs = ts;
  const dt = Math.min(0.05, (ts - lastTs) / 1000);
  lastTs = ts;

  // Smooth visual playhead synced to the lookahead audio clock
  if (state.playing) {
    if (audioEngine.ctx) {
      const stepSec = sixteenthDurationSec();
      const fracIntoPrevStep = clamp(
        1 - (nextStepTime - audioEngine.ctx.currentTime) / stepSec,
        0,
        1
      );
      const curSlot = state.lastSixteenthIdx >= 0 ? state.lastSixteenthIdx : 0;
      state.playhead = clamp((curSlot + fracIntoPrevStep) / TOTAL_SIXTEENTHS, 0, 0.9999);
    } else {
      const songDurationSec = (60 / state.bpm) * 4 * BARS;
      state.playhead = (state.playhead + dt / songDurationSec) % 1;
    }
    syncParamsFromPlayhead();
  }

  // Smooth voice glide & envelope decay
  let voicesMoved = false;
  for (let i = 0; i < state.voices.length; i++) {
    const v = state.voices[i];
    if (state.draggingVoiceIdx !== i) {
      const diff = v.targetX - v.x;
      if (Math.abs(diff) > 0.0004) {
        v.x += diff * Math.min(1, dt * 11);
        voicesMoved = true;
      }
    }
    v.pulseEnv *= Math.exp(-3.6 * dt);
  }

  if (voicesMoved) {
    recomputeFieldCurve(state);
    if (state.audioRunning) audioEngine.syncSpectrumAndFreqs();
  }

  // Lead & Counter decay
  for (const [voice, minPulse, decayRate] of [
    [state.lead, 0.36, 3.4],
    [state.counter, 0.34, 3.2]
  ]) {
    if (voice.noteTimeLeft > 0) {
      voice.noteTimeLeft -= dt;
      if (voice.noteTimeLeft <= 0) {
        voice.sounding = false;
        ui.updateLiveScoreUI();
      }
    }
    voice.pulseEnv = Math.max(voice.sounding ? minPulse : 0, voice.pulseEnv * Math.exp(-decayRate * dt));
    for (let i = voice.leapHistory.length - 1; i >= 0; i--) {
      voice.leapHistory[i].age += dt;
      if (voice.leapHistory[i].age > 3.2) voice.leapHistory.splice(i, 1);
    }
  }

  // Decay spectral memory hills & ripples
  for (let i = state.memoryHills.length - 1; i >= 0; i--) {
    state.memoryHills[i].strength *= Math.exp(-0.22 * dt);
    if (state.memoryHills[i].strength < 0.02) state.memoryHills.splice(i, 1);
  }
  for (let i = state.ripples.length - 1; i >= 0; i--) {
    state.ripples[i].age += dt;
    if (state.ripples[i].age > 0.65) state.ripples.splice(i, 1);
  }

  ui.updateHudBadges();
  renderer.drawTimelineCanvas();
  renderer.drawFieldCanvas();
  requestAnimationFrame(tick);
}

// Wire up interactions, controls, and boot
bindControls();
bindInteractions({
  dom,
  state,
  audioEngine,
  ui,
  actions: {
    syncParamsFromPlayhead,
    onScrubPlayhead: () => {
      resetSchedulerAtPlayhead();
      syncParamsFromPlayhead();
    },
    triggerLeadNote: (xLog, dur, accent, recordLeap) =>
      triggerLeadNote(xLog, dur * 2, accent, recordLeap),
    triggerCounterNote: (xLog, dur, accent, recordLeap) =>
      triggerCounterNote(xLog, dur * 2, accent, recordLeap),
    togglePlay
  }
});

window.addEventListener('resize', renderer.resizeCanvases);
window.addEventListener('load', () => {
  renderer.resizeCanvases();
  loadBlueprint(0, false);
  requestAnimationFrame(tick);
});
