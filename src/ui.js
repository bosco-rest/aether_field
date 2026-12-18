import {
  BARS,
  FEELS,
  FUNCTIONS,
  LEAD_MAX_LOG,
  LEAD_MIN_LOG,
  TUNING_WORLDS,
  freqToNoteInfo
} from './constants.js';

const WORLD_TIPS = {
  harmonic: 'Natural acoustic overtones (1, 2, 3, 4, 5, 6, 7). Produces warm, familiar just-intonation chords.',
  golden: 'Golden Ratio overtones (φⁿ). Non-octave harmony where 1.62× acts like the octave.',
  bell: 'Metallic Indonesian gamelan bell partials with shimmering interlocking percussion.',
  bohlen: 'Odd harmonics only (1, 3, 5, 7, 9, 11). Built around the wide 3:1 tritave instead of an octave.',
  prime: 'Prime-number overtones (1, 2, 3, 5, 7, 11, 13). Bright, edgy microtonal harmonies with a syncopated groove.',
  stretched: 'Stretched FM partials (2.20× octave). Glassy, otherworldly intervals and crisp polyrhythms.'
};

const FUNCTION_TIPS = {
  home: 'Home (I): The tonal center where phrases feel grounded and resolved.',
  mediant: 'Mediant (III): A warm, colorful stepping-stone chord derived from the spectrum.',
  subdom: 'Subdominant (IV): Opens the harmony outward and builds gentle forward motion.',
  dominant: 'Dominant (V): Creates strong harmonic pull back toward the Home root.',
  color: 'Color (VI): A rich, unexpected harmonic shade unique to this Tuning World.'
};

const FEEL_TIPS = {
  harp: 'Plucked, sparkling articulation with active rhythmic arpeggios and crisp staccato bounces.',
  felt: 'Soft, cushioned attack like a felt piano — balanced between pulse and sustain.',
  bowed: 'Slow, swelling sustained chords like strings or bowed glass.'
};

export function getDomRefs() {
  const byId = (id) => document.getElementById(id);
  return {
    selBlueprint: byId('selBlueprint'),
    btnPlay: byId('btnPlay'),
    playIcon: byId('playIcon'),
    playLabel: byId('playLabel'),
    btnBpmDown: byId('btnBpmDown'),
    btnBpmUp: byId('btnBpmUp'),
    valBpm: byId('valBpm'),
    btnNewMotif: byId('btnNewMotif'),
    btnMutate: byId('btnMutate'),
    btnStudio: byId('btnStudio'),
    studioDrawer: byId('studioDrawer'),
    btnGuide: byId('btnGuide'),
    guideModal: byId('guideModal'),
    btnCloseGuide: byId('btnCloseGuide'),
    toast: byId('toast'),

    // Studio controls
    sldVolume: byId('sldVolume'),
    valVolume: byId('valVolume'),
    sldReverb: byId('sldReverb'),
    valReverb: byId('valReverb'),
    sldLeadVol: byId('sldLeadVol'),
    valLeadVol: byId('valLeadVol'),
    sldCounterVol: byId('sldCounterVol'),
    valCounterVol: byId('valCounterVol'),
    sldWarmth: byId('sldWarmth'),
    valWarmth: byId('valWarmth'),
    sldDelay: byId('sldDelay'),
    valDelay: byId('valDelay'),
    sldSwing: byId('sldSwing'),
    valSwing: byId('valSwing'),
    sldRhythm: byId('sldRhythm'),
    valRhythm: byId('valRhythm'),
    btnUnpinAll: byId('btnUnpinAll'),
    selMelodyStyle: byId('selMelodyStyle'),
    selCounterStyle: byId('selCounterStyle'),
    selDriftMode: byId('selDriftMode'),
    sldHomeGravity: byId('sldHomeGravity'),
    valHomeGravity: byId('valHomeGravity'),
    btnClearMemory: byId('btnClearMemory'),
    lblPseudoOct: byId('lblPseudoOct'),
    grammarList: byId('grammarList'),

    // Timeline UI
    worldBar: byId('worldBar'),
    lblPhraseNow: byId('lblPhraseNow'),
    lblDriftCents: byId('lblDriftCents'),
    barStrip: byId('barStrip'),
    lblSelBar: byId('lblSelBar'),
    rootSelector: byId('rootSelector'),
    feelSelector: byId('feelSelector'),
    btnLoopBar: byId('btnLoopBar'),
    valCurveMelody: byId('valCurveMelody'),
    valCurveTension: byId('valCurveTension'),
    valCurveMorph: byId('valCurveMorph'),
    valCurveVar: byId('valCurveVar'),

    // Field UI
    lblLiveDissonance: byId('lblLiveDissonance'),
    btnToggleLead: byId('btnToggleLead'),
    btnToggleCounter: byId('btnToggleCounter'),
    btnToggleGroove: byId('btnToggleGroove'),
    liveScoreList: byId('liveScoreList'),
    hoverReadout: byId('hoverReadout'),
    valleyChips: byId('valleyChips'),

    // Canvases
    timelineCanvas: byId('timelineCanvas'),
    fieldCanvas: byId('fieldCanvas'),
    spectrumCanvas: byId('spectrumCanvas')
  };
}

export function createUI(dom, state, actions) {
  let toastTimer = null;

  function showToast(msg) {
    dom.toast.textContent = msg;
    dom.toast.classList.remove('opacity-0', 'translate-y-2');
    dom.toast.classList.add('opacity-100', 'translate-y-0');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      dom.toast.classList.add('opacity-0', 'translate-y-2');
      dom.toast.classList.remove('opacity-100', 'translate-y-0');
    }, 2200);
  }

  function renderWorldBar() {
    dom.worldBar.innerHTML = '';
    TUNING_WORLDS.forEach((w, idx) => {
      const active = idx === state.worldIdx;
      const btn = document.createElement('button');
      btn.className = active
        ? 'px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-sky-500/20 text-white border border-sky-400/60 shadow-sm transition-all'
        : 'px-2.5 py-1 rounded-lg text-[11px] font-medium bg-obsidian/80 text-slate-400 border border-slate-800 hover:text-slate-200 hover:border-slate-600 transition-all';
      btn.dataset.tipTitle = w.name;
      btn.dataset.tip = WORLD_TIPS[w.id] || 'Switches the active overtone spectrum and emergent scale.';
      btn.innerHTML = `<span class="inline-block w-1.5 h-1.5 rounded-full mr-1.5 align-middle" style="background:${w.accent}"></span>${w.short}`;
      btn.addEventListener('click', () => actions.onSelectWorld(idx));
      dom.worldBar.appendChild(btn);
    });
  }

  function renderBarStrip() {
    dom.barStrip.innerHTML = '';
    const activeBar = Math.min(BARS - 1, Math.floor(state.playhead * BARS));
    const refHz = Math.pow(2, state.homeBaseLog + state.driftOffsetOct);

    for (let b = 0; b < BARS; b++) {
      const bar = state.bars[b];
      const fn = FUNCTIONS.find((f) => f.key === bar.root) || FUNCTIONS[0];
      const ratio = state.grammar[bar.root] || 1.0;
      const noteInfo = freqToNoteInfo(refHz * ratio);
      const isSel = b === state.selectedBar;
      const isNow = b === activeBar;
      const isLoop = b === state.loopBarIdx;
      const phraseTag = b < 2 ? 'A' : b < 4 ? "A'" : b < 6 ? 'B' : "A''";

      const el = document.createElement('button');
      el.className = [
        'text-left rounded-xl px-2.5 py-1.5 border transition-all flex flex-col gap-0.5',
        isSel
          ? 'bg-surface border-sky-400/75 shadow-md shadow-sky-500/10'
          : isNow
            ? 'bg-obsidian/95 border-emerald-400/45'
            : 'bg-obsidian/70 border-slate-800/80 hover:border-slate-600'
      ].join(' ');
      el.dataset.tipTitle = `Bar ${b + 1} (${fn.label} · ${noteInfo.compact})`;
      el.dataset.tip = `Click to jump here and edit this bar's harmonic root, articulation feel (${bar.feel}), or loop toggle.`;

      el.innerHTML = `
        <div class="flex items-center justify-between w-full">
          <span class="text-[10px] font-mono ${isNow ? 'text-emerald-300 font-bold' : 'text-slate-400'}">B${b + 1}${isLoop ? ' ↻' : ''}</span>
          <span class="text-[9.5px] font-mono text-slate-500">${phraseTag}</span>
        </div>
        <div class="flex items-center justify-between w-full">
          <span class="text-[11px] font-semibold" style="color:${fn.color}">${fn.short}</span>
          <span class="text-[9.5px] font-mono text-slate-300">${noteInfo.name}</span>
        </div>
      `;
      el.addEventListener('click', () => actions.onSelectBar(b));
      dom.barStrip.appendChild(el);
    }
  }

  function renderBarEditor() {
    const bar = state.bars[state.selectedBar];
    dom.lblSelBar.textContent = `Bar ${state.selectedBar + 1}:`;

    dom.rootSelector.innerHTML = '';
    FUNCTIONS.forEach((fn) => {
      const active = bar.root === fn.key;
      const btn = document.createElement('button');
      btn.className = active
        ? 'px-2 py-0.5 rounded-md text-[10.5px] font-semibold bg-surface border border-sky-400/60 text-white'
        : 'px-2 py-0.5 rounded-md text-[10.5px] text-slate-400 bg-panel/70 border border-slate-800 hover:text-slate-200';
      btn.style.color = active ? fn.color : '';
      btn.textContent = fn.label;
      btn.dataset.tipTitle = `${fn.label} (${fn.short})`;
      btn.dataset.tip = FUNCTION_TIPS[fn.key];
      btn.addEventListener('click', () => actions.onSelectBarRoot(state.selectedBar, fn.key));
      dom.rootSelector.appendChild(btn);
    });

    dom.feelSelector.innerHTML = '';
    FEELS.forEach((fl) => {
      const active = bar.feel === fl.key;
      const btn = document.createElement('button');
      btn.className = active
        ? 'px-2 py-0.5 rounded-md text-[10.5px] font-semibold bg-violet-500/25 border border-violet-400/50 text-violet-100'
        : 'px-2 py-0.5 rounded-md text-[10.5px] text-slate-400 bg-panel/70 border border-slate-800 hover:text-slate-200';
      btn.textContent = fl.label;
      btn.dataset.tipTitle = `${fl.label} Feel`;
      btn.dataset.tip = FEEL_TIPS[fl.key];
      btn.addEventListener('click', () => actions.onSelectBarFeel(state.selectedBar, fl.key));
      dom.feelSelector.appendChild(btn);
    });

    const loopingThis = state.loopBarIdx === state.selectedBar;
    dom.btnLoopBar.textContent = loopingThis
      ? `↻ Looping B${state.selectedBar + 1}`
      : `↻ Loop Bar ${state.selectedBar + 1}`;
    dom.btnLoopBar.className = loopingThis
      ? 'ml-1 px-2.5 py-0.5 rounded-lg bg-sky-500/25 border border-sky-400/60 text-sky-100 font-semibold transition-colors'
      : 'ml-1 px-2.5 py-0.5 rounded-lg bg-obsidian border border-slate-700 text-slate-300 hover:border-sky-400 hover:text-sky-200 transition-colors font-medium';
  }

  function renderGrammarUI() {
    dom.lblPseudoOct.textContent = `Octave ${state.pseudoOctaveRatio.toFixed(2)}×`;
    dom.grammarList.innerHTML = '';
    const refHz = Math.pow(2, state.homeBaseLog + state.driftOffsetOct);
    for (const fn of FUNCTIONS) {
      const r = state.grammar[fn.key] || 1.0;
      const ni = freqToNoteInfo(refHz * r);
      const cell = document.createElement('div');
      cell.className = 'rounded-lg bg-panel/90 border border-slate-800/80 py-1 px-1 cursor-default';
      cell.dataset.tipTitle = `${fn.label} · ${r.toFixed(2)}× (${ni.compact})`;
      cell.dataset.tip = FUNCTION_TIPS[fn.key];
      cell.innerHTML = `
        <div class="text-[9.5px] font-semibold" style="color:${fn.color}">${fn.short}</div>
        <div class="text-[9.5px] font-mono text-slate-200">${r.toFixed(2)}×</div>
        <div class="text-[8.5px] font-mono text-slate-400">${ni.name}</div>
      `;
      dom.grammarList.appendChild(cell);
    }
  }

  function renderValleyChips() {
    dom.valleyChips.innerHTML = '';
    const rootHz = Math.pow(2, state.currentRootLog);
    state.emergentScaleRatios.forEach((r, idx) => {
      const freq = rootHz * r;
      const ni = freqToNoteInfo(freq);
      const btn = document.createElement('button');
      btn.className =
        'shrink-0 px-2.5 py-1 rounded-lg bg-obsidian/90 border border-emerald-500/30 hover:border-emerald-400 text-[10.5px] font-mono text-emerald-200 hover:bg-emerald-500/15 transition-all active:scale-95';
      btn.innerHTML = `<span>${r.toFixed(2)}×</span> <span class="text-slate-500">·</span> <span class="${ni.isClose12TET ? 'text-sky-200' : 'text-amber-200'}">${ni.compact}</span>`;
      btn.dataset.tipTitle = `Valley #${idx + 1} (${r.toFixed(2)}× · ${Math.round(freq)} Hz)`;
      btn.dataset.tip = `A pure low-roughness interval discovered from the current spectrum. Click to audition it on the Lead voice.`;
      btn.addEventListener('click', () => {
        let targetLog = state.currentRootLog + Math.log2(r);
        const octLog = Math.log2(Math.max(1.38, state.pseudoOctaveRatio));
        while (targetLog < LEAD_MIN_LOG) targetLog += octLog;
        while (targetLog > LEAD_MAX_LOG) targetLog -= octLog;
        actions.onAuditionValley(targetLog);
      });
      dom.valleyChips.appendChild(btn);
    });
  }

  /**
   * Updates the Live Classical Score Panel — every sounding voice stacked high-to-low
   * with its nearest classical 12-TET note name and exact microtonal cents offset.
   */
  function updateLiveScoreUI() {
    const items = [];
    if (state.lead.enabled) {
      items.push({
        tag: '◆ M',
        role: 'Lead Melody',
        hz: Math.pow(2, state.lead.x),
        color: '#38bdf8',
        active: state.lead.sounding
      });
    }
    if (state.counter.enabled) {
      items.push({
        tag: '⬡ C',
        role: 'Counter-Melody',
        hz: Math.pow(2, state.counter.x),
        color: '#e879f9',
        active: state.counter.sounding
      });
    }
    for (let i = state.voices.length - 1; i >= 0; i--) {
      const v = state.voices[i];
      items.push({
        tag: i === 0 ? 'B' : `${i + 1}`,
        role: i === 0 ? 'Bass Root' : `Chord Voice ${i + 1}`,
        hz: Math.pow(2, v.x),
        color: v.color,
        active: true
      });
    }
    items.sort((a, b) => b.hz - a.hz);

    dom.liveScoreList.innerHTML = '';
    for (const it of items) {
      const ni = freqToNoteInfo(it.hz);
      const centsColor = ni.isClose12TET ? 'text-emerald-300' : 'text-amber-300';
      const row = document.createElement('div');
      row.className = `flex items-center justify-between gap-1 px-2 py-1 rounded-lg border cursor-default ${
        it.active ? 'bg-panel/90 border-slate-700/80' : 'bg-panel/35 border-slate-800/60 opacity-55'
      }`;
      row.dataset.tipTitle = `${it.role} · ${ni.compact}`;
      row.dataset.tip = `Currently at ${Math.round(it.hz)} Hz (${ni.isClose12TET ? 'close to standard piano tuning' : 'microtonally between piano keys'}).`;
      row.innerHTML = `
        <span class="text-[10.5px] font-bold font-mono shrink-0" style="color:${it.color}">${it.tag}</span>
        <span class="text-[11.5px] font-bold font-mono text-white">${ni.name}</span>
        <span class="text-[10px] font-mono ${centsColor} min-w-[32px] text-right">${ni.centsStr}</span>
      `;
      dom.liveScoreList.appendChild(row);
    }
  }

  function updateHudBadges() {
    const driftCents = Math.round(state.driftOffsetOct * 1200);
    dom.lblDriftCents.textContent = `Drift ${driftCents >= 0 ? '+' : ''}${driftCents}¢`;

    const d = state.liveChordDissonance;
    const dWord = d < 0.28 ? 'Consonant' : d < 0.56 ? 'Warm Tension' : 'Rough Tension';
    dom.lblLiveDissonance.textContent = `${dWord} • ${d.toFixed(2)}`;
    dom.lblLiveDissonance.className =
      d < 0.28
        ? 'text-[11px] font-mono px-2.5 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 cursor-default'
        : d < 0.56
          ? 'text-[11px] font-mono px-2.5 py-0.5 rounded-md bg-violet-500/15 border border-violet-500/30 text-violet-200 cursor-default'
          : 'text-[11px] font-mono px-2.5 py-0.5 rounded-md bg-rose-500/15 border border-rose-500/30 text-rose-200 cursor-default';
  }

  return {
    showToast,
    renderWorldBar,
    renderBarStrip,
    renderBarEditor,
    renderGrammarUI,
    renderValleyChips,
    updateLiveScoreUI,
    updateHudBadges
  };
}
