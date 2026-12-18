import { SpectralAudioEngine } from './audio.js';
import { BLUEPRINTS } from './blueprints.js';
import {
  applyMelodicNoteState,
  buildSongCounterPlan,
  generateMotifSeeds,
  initVoices,
  solveChordTransition,
  solveCounterNote,
  solveMelodyNote
} from './composer.js';
import {
  BARS,
  EIGHTHS_PER_BAR,
  PHRASE_NAMES,
  TOTAL_EIGHTHS,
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
import { state } from './state.js';
import { createUI, getDomRefs } from './ui.js';

const dom = getDomRefs();
const renderer = createRenderer(dom, state);

let ui;
const audioEngine = new SpectralAudioEngine(state, (msg) => ui.showToast(msg));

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

function runChordTransition(barIdx) {
  const triggered = solveChordTransition(barIdx, state);
  if (state.audioRunning) {
    for (const t of triggered) {
      audioEngine.triggerChordVoice(t.voiceIdx, t.freqHz, t.feel, t.velocity);
    }
  }
  ui.updateLiveScoreUI();
}

function triggerLeadNote(xLog, durEighths, accent, recordLeap = true) {
  const durSec = applyMelodicNoteState(state.lead, xLog, durEighths, state.bpm, 0.14, 0.90, recordLeap);
  if (state.audioRunning && state.lead.enabled) {
    audioEngine.triggerLeadNote(Math.pow(2, xLog), durSec, accent);
  }
  ui.updateLiveScoreUI();
}

function triggerCounterNote(xLog, durEighths, accent, recordLeap = true) {
  const durSec = applyMelodicNoteState(state.counter, xLog, durEighths, state.bpm, 0.16, 0.92, recordLeap);
  if (state.audioRunning && state.counter.enabled) {
    audioEngine.triggerCounterNote(Math.pow(2, xLog), durSec, accent);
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

function setGlobalTuningWorld(idx, notify = true) {
  state.worldIdx = idx;
  for (let s = 0; s < TOTAL_EIGHTHS; s++) {
    if (state.songMelodyPlan[s]) delete state.songMelodyPlan[s].playedNorm;
    if (state.songCounterPlan[s]) delete state.songCounterPlan[s].playedNorm;
  }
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

  dom.valBpm.textContent = `${state.bpm} BPM`;
  dom.selCounterStyle.value = state.counter.style;
  dom.selMelodyStyle.value = state.lead.style;

  for (let b = 0; b < BARS; b++) {
    state.bars[b] = { root: bp.roots[b], feel: bp.feels[b] };
  }
  state.curves.melody = makeCurveFromAnchors(bp.melody);
  state.curves.tension = makeCurveFromAnchors(bp.tension);
  state.curves.morph = makeCurveFromAnchors(bp.morph);
  state.curves.variation = makeCurveFromAnchors(bp.variation);

  state.playhead = 0;
  state.lastEighthIdx = -1;
  state.lastBarIdx = -1;
  state.loopBarIdx = -1;
  state.memoryHills = [];

  ui.renderWorldBar();
  syncParamsFromPlayhead();
  updateActiveSpectrum(true);
  initVoices(state.voiceCount, state);
  if (state.audioRunning) audioEngine.rebuildVoiceNodes();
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

async function togglePlay() {
  if (!state.playing) {
    const ok = await audioEngine.start();
    if (!ok) return;
    state.playing = true;
    state.lastEighthIdx = -1;
    dom.playIcon.textContent = '■';
    dom.playLabel.textContent = 'Stop';
    dom.btnPlay.className =
      'flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-rose-500 to-pink-500 text-white font-bold text-xs shadow-lg shadow-rose-500/25 hover:brightness-110 active:scale-95 transition-all';
  } else {
    state.playing = false;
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
  state.bpm = clamp(nextBpm, 56, 144);
  dom.valBpm.textContent = `${state.bpm} BPM`;
}

function onEighthSlot(slotIdx) {
  const barIdx = Math.floor(slotIdx / EIGHTHS_PER_BAR);
  const inBar = slotIdx % EIGHTHS_PER_BAR;
  const normPos = (slotIdx + 0.5) / TOTAL_EIGHTHS;
  const phraseIdx = Math.floor(barIdx / 2);

  dom.lblPhraseNow.textContent = PHRASE_NAMES[phraseIdx];

  // 1. Bar boundary -> Change Chord & Bass together
  if (inBar === 0 || barIdx !== state.lastBarIdx) {
    state.lastBarIdx = barIdx;
    runChordTransition(barIdx);
    ui.renderBarStrip();
  } else if (inBar === 4 && state.bars[barIdx].feel === 'harp') {
    const vIdx = 1 + (barIdx % Math.max(1, state.voices.length - 1));
    if (state.voices[vIdx]) {
      state.voices[vIdx].pulseEnv = 0.7;
      if (state.audioRunning) {
        audioEngine.triggerChordVoice(vIdx, Math.pow(2, state.voices[vIdx].x), 'harp', 0.55);
      }
    }
  }

  // 2. Subtle organic frame-drum pulse
  if (state.grooveEnabled && state.audioRunning) {
    if (inBar === 0) audioEngine.triggerGrooveHit('low', 0.72);
    else if (inBar === 4) audioEngine.triggerGrooveHit('mid', 0.48);
    else if (inBar === 2 || inBar === 6) audioEngine.triggerGrooveHit('tick', 0.25);
    else if (inBar === 7 && barIdx % 2 === 1) audioEngine.triggerGrooveHit('mid', 0.30);
  }

  // 3. Lead Melody (M)
  if (state.lead.enabled && state.draggingVoiceIdx !== -2) {
    const noteSpec = state.songMelodyPlan[slotIdx];
    if (noteSpec) {
      const chosenLog = solveMelodyNote(noteSpec, normPos, state);
      noteSpec.playedNorm = leadLogToNorm(chosenLog);
      noteSpec.playedHz = Math.pow(2, chosenLog);
      triggerLeadNote(chosenLog, noteSpec.dur, noteSpec.accent, true);
    } else if (state.variationStrength > 0.75 && inBar === 7 && Math.random() < 0.30) {
      const pickupLog = solveMelodyNote(
        { slot: 7, dur: 1, accent: 0.60, step: 1, isCadence: false, isQuestion: false },
        normPos,
        state
      );
      triggerLeadNote(pickupLog, 1, 0.56, true);
    }
  }

  // 4. Counter-Melody (C)
  if (state.counter.enabled && state.draggingVoiceIdx !== -3) {
    const cSpec = state.songCounterPlan[slotIdx];
    if (cSpec) {
      const chosenCounterLog = solveCounterNote(cSpec, normPos, state);
      cSpec.playedNorm = leadLogToNorm(chosenCounterLog);
      cSpec.playedHz = Math.pow(2, chosenCounterLog);
      triggerCounterNote(chosenCounterLog, cSpec.dur, cSpec.accent, true);
    }
  }
}

ui = createUI(dom, state, {
  onSelectWorld: (idx) => setGlobalTuningWorld(idx, true),
  onSelectBar: (b) => {
    state.selectedBar = b;
    state.playhead = b / BARS;
    state.lastEighthIdx = -1;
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
    triggerLeadNote(targetLog, 3, 0.9, true);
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
      state.lastEighthIdx = -1;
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
    const labels = { echo: 'Call & Response', contrary: 'Contrary Motion', duet: 'Spectral Duet' };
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

  if (state.playing) {
    const songDurationSec = (60 / state.bpm) * 4 * BARS;
    state.playhead += dt / songDurationSec;

    if (state.loopBarIdx >= 0) {
      const bStart = state.loopBarIdx / BARS;
      const bEnd = (state.loopBarIdx + 1) / BARS;
      if (state.playhead >= bEnd || state.playhead < bStart) {
        state.playhead = bStart + ((state.playhead - bStart + 1) % (1 / BARS));
      }
    } else if (state.playhead >= 1) {
      state.playhead -= 1;
    }

    syncParamsFromPlayhead();

    const eighthIdx = Math.min(TOTAL_EIGHTHS - 1, Math.floor(state.playhead * TOTAL_EIGHTHS));
    if (eighthIdx !== state.lastEighthIdx) {
      state.lastEighthIdx = eighthIdx;
      onEighthSlot(eighthIdx);
    }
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
    triggerLeadNote,
    triggerCounterNote,
    togglePlay
  }
});

window.addEventListener('resize', renderer.resizeCanvases);
window.addEventListener('load', () => {
  renderer.resizeCanvases();
  loadBlueprint(0, false);
  requestAnimationFrame(tick);
});
