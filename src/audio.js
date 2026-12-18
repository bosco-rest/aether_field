import { MAX_PARTIALS, clamp } from './constants.js';
import { state as defaultState } from './state.js';

/**
 * Web Audio API Additive Synthesizer with:
 *  - Zero-click fixed oscillator pool
 *  - Sample-accurate `when` scheduling for lookahead sequencer
 *  - Per-partial spectral attack/decay bloom
 *  - Tempo-synced dotted-8th stereo ping-pong delay
 *  - World-aware percussion palette (frame drum, tabla/tom, rim, shaker, spectral bell)
 */
export class SpectralAudioEngine {
  constructor(state = defaultState, onError = null) {
    this.state = state;
    this.onError = onError;
    this.ctx = null;
    this.masterGain = null;
    this.dryGain = null;
    this.wetGain = null;
    this.convolver = null;
    this.delaySend = null;
    this.delayL = null;
    this.delayR = null;
    this.delayWetGain = null;
    this.noiseBuffer = null;
    this.voiceNodes = [];
    this.leadNode = null;
    this.counterNode = null;
  }

  warmthToCutoff(w) {
    return 750 + Math.pow(w, 1.7) * 5800;
  }

  makeWarmSatCurve(amount = 14) {
    const n = 1024;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      curve[i] = ((1 + amount) * x) / (1 + amount * Math.abs(x));
    }
    return curve;
  }

  createReverbImpulse(seconds = 2.4, decay = 2.6) {
    const rate = this.ctx.sampleRate;
    const len = Math.floor(rate * seconds);
    const buf = this.ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        const env = Math.pow(1 - i / len, decay);
        data[i] = (Math.random() * 2 - 1) * env * 0.45;
      }
    }
    return buf;
  }

  createNoiseBuffer() {
    const len = Math.floor(this.ctx.sampleRate * 1.0);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  async start() {
    const state = this.state;
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        this.ctx = new AC();

        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = state.masterVolume * 0.65;

        const limiter = this.ctx.createDynamicsCompressor();
        limiter.threshold.value = -10;
        limiter.knee.value = 18;
        limiter.ratio.value = 4;

        this.dryGain = this.ctx.createGain();
        this.dryGain.gain.value = 1.0 - state.reverbMix * 0.35;

        this.wetGain = this.ctx.createGain();
        this.wetGain.gain.value = state.reverbMix * 0.72;

        this.convolver = this.ctx.createConvolver();
        this.convolver.buffer = this.createReverbImpulse(2.3, 2.5);
        this.noiseBuffer = this.createNoiseBuffer();

        // Tempo-synced dotted-8th stereo ping-pong delay
        this.delaySend = this.ctx.createGain();
        this.delaySend.gain.value = 1.0;

        this.delayL = this.ctx.createDelay(1.5);
        this.delayR = this.ctx.createDelay(1.5);
        const dottedEighth = (60 / state.bpm) * 0.75;
        this.delayL.delayTime.value = clamp(dottedEighth, 0.12, 1.2);
        this.delayR.delayTime.value = clamp(dottedEighth * 0.5, 0.08, 1.2);

        const fbL = this.ctx.createGain();
        const fbR = this.ctx.createGain();
        fbL.gain.value = 0.34;
        fbR.gain.value = 0.34;

        const delayTone = this.ctx.createBiquadFilter();
        delayTone.type = 'lowpass';
        delayTone.frequency.value = 2600;

        const panL = this.ctx.createStereoPanner();
        panL.pan.value = -0.62;
        const panR = this.ctx.createStereoPanner();
        panR.pan.value = 0.62;

        this.delayWetGain = this.ctx.createGain();
        this.delayWetGain.gain.value = state.delayMix * 0.55;

        this.delaySend.connect(delayTone);
        delayTone.connect(this.delayL);
        this.delayL.connect(panL);
        this.delayL.connect(fbL);
        fbL.connect(this.delayR);
        this.delayR.connect(panR);
        this.delayR.connect(fbR);
        fbR.connect(delayTone);

        panL.connect(this.delayWetGain);
        panR.connect(this.delayWetGain);
        this.delayWetGain.connect(limiter);

        this.dryGain.connect(limiter);
        this.convolver.connect(this.wetGain);
        this.wetGain.connect(limiter);
        limiter.connect(this.masterGain);
        this.masterGain.connect(this.ctx.destination);

        this.rebuildVoiceNodes();
      }
      if (this.ctx.state === 'suspended') {
        await this.ctx.resume();
      }
      state.audioRunning = true;
      this.syncMix();
      this.syncDelayTime();
      return true;
    } catch (err) {
      console.error('Audio init error:', err);
      if (this.onError) this.onError('Could not initialize Web Audio in this browser');
      return false;
    }
  }

  syncDelayTime() {
    if (!this.ctx || !this.delayL || !this.delayR) return;
    const now = this.ctx.currentTime;
    const dottedEighth = (60 / this.state.bpm) * 0.75;
    this.delayL.delayTime.setTargetAtTime(clamp(dottedEighth, 0.12, 1.2), now, 0.08);
    this.delayR.delayTime.setTargetAtTime(clamp(dottedEighth * 0.5, 0.08, 1.2), now, 0.08);
  }

  stopAllSound() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    for (const vn of this.voiceNodes) {
      vn.envGain.gain.cancelScheduledValues(now);
      vn.envGain.gain.setTargetAtTime(0.0001, now, 0.06);
    }
    if (this.leadNode) {
      this.leadNode.envGain.gain.cancelScheduledValues(now);
      this.leadNode.envGain.gain.setTargetAtTime(0.0001, now, 0.06);
    }
    if (this.counterNode) {
      this.counterNode.envGain.gain.cancelScheduledValues(now);
      this.counterNode.envGain.gain.setTargetAtTime(0.0001, now, 0.06);
    }
  }

  muteSoloVoice(which) {
    if (!this.ctx) return;
    const node = which === 'lead' ? this.leadNode : this.counterNode;
    if (node) {
      node.envGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.04);
    }
  }

  teardownNodes() {
    for (const vn of this.voiceNodes) {
      try {
        vn.oscillators.forEach((o) => {
          o.osc.stop();
          o.osc.disconnect();
        });
        vn.envGain.disconnect();
        vn.filter.disconnect();
        if (vn.shaper) vn.shaper.disconnect();
        vn.panner.disconnect();
      } catch {
        // Ignore teardown errors on stopped nodes
      }
    }
    this.voiceNodes = [];

    const killSolo = (node) => {
      if (!node) return;
      try {
        node.oscillators.forEach((o) => {
          o.osc.stop();
          o.osc.disconnect();
        });
        node.vibOsc.stop();
        node.vibOsc.disconnect();
        node.vibGain.disconnect();
        node.envGain.disconnect();
        node.filter.disconnect();
        node.panner.disconnect();
      } catch {
        // Ignore teardown errors on stopped nodes
      }
    };
    killSolo(this.leadNode);
    killSolo(this.counterNode);
    this.leadNode = null;
    this.counterNode = null;
  }

  rebuildVoiceNodes() {
    if (!this.ctx) return;
    const state = this.state;
    this.teardownNodes();
    const now = this.ctx.currentTime;
    const cutoff = this.warmthToCutoff(state.warmth);

    // Bass (0) + Chord Voices (1..N-1)
    for (let i = 0; i < state.voices.length; i++) {
      const isBass = i === 0;
      const freq = Math.pow(2, state.voices[i].x);
      const envGain = this.ctx.createGain();
      envGain.gain.setValueAtTime(0.0001, now);

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = isBass ? Math.min(1800, cutoff * 0.65) : cutoff;
      filter.Q.value = isBass ? 1.1 : 0.7;

      const panner = this.ctx.createStereoPanner();
      panner.pan.value = isBass ? 0 : (i % 2 === 1 ? -0.22 : 0.22) * Math.min(1, i * 0.45);

      let shaper = null;
      if (isBass) {
        shaper = this.ctx.createWaveShaper();
        shaper.curve = this.makeWarmSatCurve(10);
        envGain.connect(shaper);
        shaper.connect(filter);
      } else {
        envGain.connect(filter);
      }
      filter.connect(panner);
      panner.connect(this.dryGain);
      panner.connect(this.convolver);
      if (!isBass && this.delaySend) {
        panner.connect(this.delaySend);
      }

      const oscillators = [];
      for (let k = 0; k < MAX_PARTIALS; k++) {
        const osc = this.ctx.createOscillator();
        osc.type = 'sine';
        const r = state.activeRatios[k] || k + 1;
        const a = state.activeAmps[k] || 0;
        const f = Math.min(12500, Math.max(45, freq * r));
        osc.frequency.setValueAtTime(f, now);

        const pGain = this.ctx.createGain();
        const bassTilt = isBass ? (k === 0 ? 1.25 : Math.pow(0.68, k)) : 1.0;
        const hfRoll = f > 4200 ? Math.max(0.12, 4200 / f) : 1.0;
        pGain.gain.setValueAtTime(Math.max(0.00001, a * bassTilt * hfRoll), now);

        osc.connect(pGain);
        pGain.connect(envGain);
        osc.start(now);
        oscillators.push({ osc, pGain });
      }

      this.voiceNodes.push({ envGain, filter, shaper, panner, oscillators, isBass });
    }

    const buildSoloVoice = (initFreq, panVal, vibHz, cutoffMul, warmExp) => {
      const envGain = this.ctx.createGain();
      envGain.gain.setValueAtTime(0.0001, now);

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = Math.min(7800, cutoff * cutoffMul);
      filter.Q.value = 1.0;

      const panner = this.ctx.createStereoPanner();
      panner.pan.value = panVal;

      envGain.connect(filter);
      filter.connect(panner);
      panner.connect(this.dryGain);
      panner.connect(this.convolver);
      if (this.delaySend) panner.connect(this.delaySend);

      const vibOsc = this.ctx.createOscillator();
      vibOsc.type = 'sine';
      vibOsc.frequency.value = vibHz;
      const vibGain = this.ctx.createGain();
      vibGain.gain.setValueAtTime(0, now);
      vibOsc.connect(vibGain);
      vibOsc.start(now);

      const oscillators = [];
      for (let k = 0; k < MAX_PARTIALS; k++) {
        const osc = this.ctx.createOscillator();
        osc.type = 'sine';
        const r = state.activeRatios[k] || k + 1;
        const a = state.activeAmps[k] || 0;
        const f = Math.min(12500, Math.max(55, initFreq * r));
        osc.frequency.setValueAtTime(f, now);
        vibGain.connect(osc.detune);

        const pGain = this.ctx.createGain();
        const tilt = k === 0 ? 1.15 : Math.pow(warmExp, k);
        const hfRoll = f > 4200 ? Math.max(0.14, 4200 / f) : 1.0;
        pGain.gain.setValueAtTime(Math.max(0.00001, a * tilt * hfRoll), now);

        osc.connect(pGain);
        pGain.connect(envGain);
        osc.start(now);
        oscillators.push({ osc, pGain });
      }

      return { envGain, filter, panner, vibOsc, vibGain, oscillators, warmExp };
    };

    this.leadNode = buildSoloVoice(Math.pow(2, state.lead.x), 0.24, 5.1, 1.45, 0.88);
    this.counterNode = buildSoloVoice(Math.pow(2, state.counter.x), -0.28, 4.5, 1.05, 0.76);
  }

  syncSpectrumAndFreqs() {
    const state = this.state;
    if (!this.ctx || !state.audioRunning) return;
    const now = this.ctx.currentTime;
    const ratios = state.activeRatios;
    const amps = state.activeAmps;

    for (let i = 0; i < this.voiceNodes.length && i < state.voices.length; i++) {
      const vn = this.voiceNodes[i];
      const freq = Math.max(45, Math.pow(2, state.voices[i].x));
      for (let k = 0; k < MAX_PARTIALS; k++) {
        const has = k < ratios.length;
        const f = has
          ? Math.min(12500, Math.max(45, freq * ratios[k]))
          : Math.min(12500, freq * (k + 1));
        const tilt = vn.isBass ? (k === 0 ? 1.25 : Math.pow(0.68, k)) : 1.0;
        const hfRoll = f > 4200 ? Math.max(0.12, 4200 / f) : 1.0;
        const a = has ? Math.max(0.00001, amps[k] * tilt * hfRoll) : 0.00001;
        vn.oscillators[k].osc.frequency.setTargetAtTime(f, now, 0.025);
        vn.oscillators[k].pGain.gain.setTargetAtTime(a, now, 0.035);
      }
    }

    const syncSolo = (node, xLog, tauF) => {
      if (!node) return;
      const freq = Math.max(65, Math.pow(2, xLog));
      for (let k = 0; k < MAX_PARTIALS; k++) {
        const has = k < ratios.length;
        const f = has
          ? Math.min(12500, Math.max(55, freq * ratios[k]))
          : Math.min(12500, freq * (k + 1));
        const tilt = k === 0 ? 1.15 : Math.pow(node.warmExp, k);
        const hfRoll = f > 4200 ? Math.max(0.14, 4200 / f) : 1.0;
        const a = has ? Math.max(0.00001, amps[k] * tilt * hfRoll) : 0.00001;
        node.oscillators[k].osc.frequency.setTargetAtTime(f, now, tauF);
        node.oscillators[k].pGain.gain.setTargetAtTime(a, now, 0.035);
      }
    };
    syncSolo(this.leadNode, state.lead.x, 0.014);
    syncSolo(this.counterNode, state.counter.x, 0.018);
  }

  /**
   * Triggers a Bass or Chord voice with optional sample-accurate `when` and `staccato` feel.
   */
  triggerChordVoice(idx, freqHz, feel = 'harp', velocity = 0.8, when = null, staccato = false) {
    const state = this.state;
    if (!this.ctx || !state.audioRunning || !this.voiceNodes[idx]) return;
    const vn = this.voiceNodes[idx];
    const t = Math.max(this.ctx.currentTime, when ?? this.ctx.currentTime);
    const isBass = vn.isBass;
    const baseLevel = isBass ? 0.25 : 0.16 / Math.sqrt(Math.max(1, state.voices.length - 1));
    const peak = baseLevel * velocity;

    const ratios = state.activeRatios;
    const amps = state.activeAmps;
    for (let k = 0; k < MAX_PARTIALS; k++) {
      const has = k < ratios.length;
      const r = has ? ratios[k] : k + 1;
      const f = Math.min(12500, Math.max(45, freqHz * r));
      vn.oscillators[k].osc.frequency.setTargetAtTime(f, t, feel === 'bowed' ? 0.065 : 0.012);

      // Per-partial spectral bloom: upper partials brighten attack then decay faster than fundamental
      if (has && k > 0 && feel !== 'bowed') {
        const tilt = isBass ? Math.pow(0.68, k) : 1.0;
        const hfRoll = f > 4200 ? Math.max(0.12, 4200 / f) : 1.0;
        const baseA = Math.max(0.00001, amps[k] * tilt * hfRoll);
        const attackA = Math.min(1.0, baseA * (1.28 + 0.25 * velocity));
        const sustainA = baseA * Math.pow(0.84, k);
        vn.oscillators[k].pGain.gain.cancelScheduledValues(t);
        vn.oscillators[k].pGain.gain.setValueAtTime(attackA, t);
        vn.oscillators[k].pGain.gain.setTargetAtTime(sustainA, t + 0.015, 0.14 / (1 + k * 0.35));
      }
    }

    const barSec = (60 / state.bpm) * 4;
    const atk = staccato ? 0.007 : feel === 'harp' ? 0.011 : feel === 'felt' ? 0.042 : 0.22;
    const sus = staccato
      ? peak * 0.16
      : feel === 'harp'
        ? peak * 0.34
        : feel === 'felt'
          ? peak * 0.52
          : peak * 0.78;
    const relTau = staccato ? 0.09 : feel === 'harp' ? 0.36 : feel === 'felt' ? 0.56 : 0.85;
    const holdDur = staccato ? Math.min(0.16, barSec * 0.12) : Math.max(0.25, barSec * 0.88);

    vn.envGain.gain.cancelScheduledValues(t);
    vn.envGain.gain.setTargetAtTime(peak, t, atk * 0.55);
    vn.envGain.gain.setTargetAtTime(sus, t + atk + 0.02, relTau);
    vn.envGain.gain.setTargetAtTime(0.0001, t + holdDur, staccato ? 0.06 : 0.20);

    const baseCutoff = this.warmthToCutoff(state.warmth);
    vn.filter.frequency.cancelScheduledValues(t);
    if (isBass) {
      vn.filter.frequency.setValueAtTime(Math.min(2800, baseCutoff * (staccato ? 1.15 : 0.95)), t);
      vn.filter.frequency.exponentialRampToValueAtTime(Math.max(240, baseCutoff * 0.34), t + (staccato ? 0.18 : 0.40));
    } else {
      const openMul = staccato ? 1.75 : feel === 'harp' ? 1.55 : feel === 'felt' ? 1.15 : 0.95;
      vn.filter.frequency.setValueAtTime(Math.min(7600, baseCutoff * openMul), t);
      vn.filter.frequency.exponentialRampToValueAtTime(
        Math.max(520, baseCutoff * 0.65),
        t + Math.min(staccato ? 0.22 : 1.1, barSec * 0.55)
      );
    }
  }

  triggerLeadNote(freqHz, durSec, accent = 0.85, when = null, staccato = false) {
    const state = this.state;
    if (!this.ctx || !state.audioRunning || !this.leadNode || !state.lead.enabled) return;
    const ln = this.leadNode;
    const t = Math.max(this.ctx.currentTime, when ?? this.ctx.currentTime);
    const vol = Math.max(0.01, state.leadVolume * 0.32);
    const peak = vol * (0.58 + 0.52 * accent);
    const sustain = staccato ? peak * 0.22 : peak * 0.56;

    const ratios = state.activeRatios;
    const amps = state.activeAmps;
    for (let k = 0; k < MAX_PARTIALS; k++) {
      const has = k < ratios.length;
      const r = has ? ratios[k] : k + 1;
      const f = Math.min(12500, Math.max(55, freqHz * r));
      ln.oscillators[k].osc.frequency.setTargetAtTime(f, t, 0.008);

      if (has && k > 0) {
        const tilt = Math.pow(ln.warmExp, k);
        const hfRoll = f > 4200 ? Math.max(0.14, 4200 / f) : 1.0;
        const baseA = Math.max(0.00001, amps[k] * tilt * hfRoll);
        ln.oscillators[k].pGain.gain.cancelScheduledValues(t);
        ln.oscillators[k].pGain.gain.setValueAtTime(Math.min(1.0, baseA * (1.2 + 0.35 * accent)), t);
        ln.oscillators[k].pGain.gain.setTargetAtTime(baseA * Math.pow(0.86, k), t + 0.015, 0.16 / (1 + k * 0.3));
      }
    }

    ln.envGain.gain.cancelScheduledValues(t);
    ln.envGain.gain.setTargetAtTime(peak, t, staccato ? 0.005 : 0.009);
    ln.envGain.gain.setTargetAtTime(sustain, t + (staccato ? 0.018 : 0.036), staccato ? 0.055 : 0.14);
    ln.envGain.gain.setTargetAtTime(0.0001, t + Math.max(0.05, durSec * (staccato ? 0.65 : 0.84)), staccato ? 0.045 : 0.085);

    const baseCutoff = this.warmthToCutoff(state.warmth);
    ln.filter.frequency.cancelScheduledValues(t);
    ln.filter.frequency.setValueAtTime(
      Math.min(8600, baseCutoff * (staccato ? 1.75 : 1.45 + accent * 0.65)),
      t
    );
    ln.filter.frequency.exponentialRampToValueAtTime(
      Math.max(850, baseCutoff * 0.88),
      t + Math.min(staccato ? 0.16 : 0.45, durSec)
    );

    ln.vibGain.gain.cancelScheduledValues(t);
    ln.vibGain.gain.setValueAtTime(0, t);
    if (!staccato && durSec > 0.26) {
      ln.vibGain.gain.setTargetAtTime(11.5, t + 0.16, 0.16);
    }

    // Subtle physical pluck/breath micro-transient
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = Math.min(5200, freqHz * (staccato ? 3.0 : 2.4));
      bp.Q.value = 3.2;
      const cg = this.ctx.createGain();
      cg.gain.setValueAtTime((staccato ? 0.055 : 0.040) * accent * state.leadVolume, t);
      cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.022);
      src.connect(bp);
      bp.connect(cg);
      cg.connect(this.dryGain);
      src.start(t, Math.random() * 0.5, 0.03);
    }
  }

  triggerCounterNote(freqHz, durSec, accent = 0.80, when = null, staccato = false) {
    const state = this.state;
    if (!this.ctx || !state.audioRunning || !this.counterNode || !state.counter.enabled) return;
    const cn = this.counterNode;
    const t = Math.max(this.ctx.currentTime, when ?? this.ctx.currentTime);
    const vol = Math.max(0.01, state.counterVolume * 0.30);
    const peak = vol * (0.56 + 0.50 * accent);
    const sustain = staccato ? peak * 0.24 : peak * 0.60;

    const ratios = state.activeRatios;
    for (let k = 0; k < MAX_PARTIALS; k++) {
      const r = k < ratios.length ? ratios[k] : k + 1;
      const f = Math.min(12500, Math.max(55, freqHz * r));
      cn.oscillators[k].osc.frequency.setTargetAtTime(f, t, 0.011);
    }

    cn.envGain.gain.cancelScheduledValues(t);
    cn.envGain.gain.setTargetAtTime(peak, t, staccato ? 0.008 : 0.018);
    cn.envGain.gain.setTargetAtTime(sustain, t + (staccato ? 0.025 : 0.055), staccato ? 0.065 : 0.16);
    cn.envGain.gain.setTargetAtTime(0.0001, t + Math.max(0.07, durSec * (staccato ? 0.68 : 0.84)), staccato ? 0.05 : 0.10);

    const baseCutoff = this.warmthToCutoff(state.warmth);
    cn.filter.frequency.cancelScheduledValues(t);
    cn.filter.frequency.setValueAtTime(Math.min(6400, baseCutoff * (1.15 + accent * 0.5)), t);
    cn.filter.frequency.exponentialRampToValueAtTime(
      Math.max(680, baseCutoff * 0.72),
      t + Math.min(staccato ? 0.20 : 0.48, durSec)
    );

    cn.vibGain.gain.cancelScheduledValues(t);
    cn.vibGain.gain.setValueAtTime(0, t);
    if (!staccato && durSec > 0.30) {
      cn.vibGain.gain.setTargetAtTime(9.5, t + 0.20, 0.20);
    }
  }

  /**
   * Triggers organic & spectral percussion hits at sample-accurate timestamp `when`.
   * Types: 'low' (frame drum), 'mid' (tabla/tom), 'rim' (wood click), 'tick' (shaker), 'bell' (world-tuned chime).
   */
  triggerGrooveHit(type, velocity = 0.5, when = null) {
    if (!this.ctx || !this.state.audioRunning) return;
    const t = Math.max(this.ctx.currentTime, when ?? this.ctx.currentTime);

    if (type === 'low' || type === 'mid') {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      const fStart = type === 'low' ? 122 : 195;
      const fEnd = type === 'low' ? 46 : 86;
      osc.frequency.setValueAtTime(fStart, t);
      osc.frequency.exponentialRampToValueAtTime(fEnd, t + 0.10);
      g.gain.setValueAtTime(0.17 * velocity, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.17);
      osc.connect(g);
      g.connect(this.dryGain);
      osc.start(t);
      osc.stop(t + 0.18);
      return;
    }

    if (type === 'rim') {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(840, t);
      osc.frequency.exponentialRampToValueAtTime(380, t + 0.028);
      g.gain.setValueAtTime(0.095 * velocity, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.042);
      osc.connect(g);
      g.connect(this.dryGain);
      osc.start(t);
      osc.stop(t + 0.05);
      return;
    }

    if (type === 'bell') {
      // Spectral metallic ping tuned to the active Tuning World's upper partial!
      const rootHz = Math.pow(2, this.state.currentRootLog);
      const r1 = this.state.activeRatios[2] || 3.0;
      const r2 = this.state.activeRatios[4] || 5.0;
      const baseF = Math.min(3600, rootHz * r1 * 2);
      for (const [freq, amp, dur] of [
        [baseF, 0.045 * velocity, 0.22],
        [Math.min(5400, rootHz * r2 * 2), 0.025 * velocity, 0.13]
      ]) {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(amp, t);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        osc.connect(g);
        g.connect(this.dryGain);
        if (this.delaySend) g.connect(this.delaySend);
        osc.start(t);
        osc.stop(t + dur + 0.01);
      }
      return;
    }

    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 3800;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.042 * velocity, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.032);
      src.connect(hp);
      hp.connect(g);
      g.connect(this.dryGain);
      src.start(t, Math.random() * 0.4, 0.04);
    }
  }

  syncMix() {
    if (!this.ctx) return;
    const state = this.state;
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(state.masterVolume * 0.65, now, 0.04);
    this.dryGain.gain.setTargetAtTime(1.0 - state.reverbMix * 0.35, now, 0.04);
    this.wetGain.gain.setTargetAtTime(state.reverbMix * 0.72, now, 0.04);
    if (this.delayWetGain) {
      this.delayWetGain.gain.setTargetAtTime(state.delayMix * 0.55, now, 0.04);
    }
    const cutoff = this.warmthToCutoff(state.warmth);
    for (const vn of this.voiceNodes) {
      vn.filter.frequency.setTargetAtTime(
        vn.isBass ? Math.min(1800, cutoff * 0.65) : cutoff,
        now,
        0.04
      );
    }
    if (this.leadNode) {
      this.leadNode.filter.frequency.setTargetAtTime(Math.min(8200, cutoff * 1.45), now, 0.04);
    }
    if (this.counterNode) {
      this.counterNode.filter.frequency.setTargetAtTime(Math.min(5400, cutoff * 1.05), now, 0.04);
    }
  }
}
