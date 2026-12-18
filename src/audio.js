import { MAX_PARTIALS } from './constants.js';
import { state as defaultState } from './state.js';

/**
 * Web Audio API Additive Synthesizer with a zero-click fixed oscillator pool.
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
      return true;
    } catch (err) {
      console.error('Audio init error:', err);
      if (this.onError) this.onError('Could not initialize Web Audio in this browser');
      return false;
    }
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
      panner.pan.value = isBass ? 0 : (i % 2 === 1 ? -0.18 : 0.18) * Math.min(1, i * 0.45);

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

    this.leadNode = buildSoloVoice(Math.pow(2, state.lead.x), 0.22, 5.1, 1.45, 0.88);
    this.counterNode = buildSoloVoice(Math.pow(2, state.counter.x), -0.26, 4.5, 1.05, 0.76);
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

  triggerChordVoice(idx, freqHz, feel = 'harp', velocity = 0.8) {
    const state = this.state;
    if (!this.ctx || !state.audioRunning || !this.voiceNodes[idx]) return;
    const vn = this.voiceNodes[idx];
    const now = this.ctx.currentTime;
    const isBass = vn.isBass;
    const baseLevel = isBass ? 0.24 : 0.16 / Math.sqrt(Math.max(1, state.voices.length - 1));
    const peak = baseLevel * velocity;

    const ratios = state.activeRatios;
    for (let k = 0; k < MAX_PARTIALS; k++) {
      const r = k < ratios.length ? ratios[k] : k + 1;
      const f = Math.min(12500, Math.max(45, freqHz * r));
      vn.oscillators[k].osc.frequency.setTargetAtTime(f, now, feel === 'bowed' ? 0.065 : 0.014);
    }

    const barSec = (60 / state.bpm) * 4;
    const atk = feel === 'harp' ? 0.012 : feel === 'felt' ? 0.045 : 0.24;
    const sus = feel === 'harp' ? peak * 0.34 : feel === 'felt' ? peak * 0.52 : peak * 0.78;
    const relTau = feel === 'harp' ? 0.42 : feel === 'felt' ? 0.60 : 0.85;

    vn.envGain.gain.cancelScheduledValues(now);
    vn.envGain.gain.setValueAtTime(Math.max(0.0001, vn.envGain.gain.value), now);
    vn.envGain.gain.linearRampToValueAtTime(peak, now + atk);
    vn.envGain.gain.setTargetAtTime(sus, now + atk + 0.03, relTau);
    vn.envGain.gain.setTargetAtTime(0.0001, now + Math.max(0.25, barSec * 0.92), 0.22);

    const baseCutoff = this.warmthToCutoff(state.warmth);
    vn.filter.frequency.cancelScheduledValues(now);
    if (isBass) {
      vn.filter.frequency.setValueAtTime(Math.min(2600, baseCutoff * 0.95), now);
      vn.filter.frequency.exponentialRampToValueAtTime(Math.max(240, baseCutoff * 0.34), now + 0.42);
    } else {
      const openMul = feel === 'harp' ? 1.55 : feel === 'felt' ? 1.15 : 0.95;
      vn.filter.frequency.setValueAtTime(Math.min(7200, baseCutoff * openMul), now);
      vn.filter.frequency.exponentialRampToValueAtTime(
        Math.max(520, baseCutoff * 0.65),
        now + Math.min(1.2, barSec * 0.6)
      );
    }
  }

  triggerLeadNote(freqHz, durSec, accent = 0.85) {
    const state = this.state;
    if (!this.ctx || !state.audioRunning || !this.leadNode || !state.lead.enabled) return;
    const ln = this.leadNode;
    const now = this.ctx.currentTime;
    const vol = Math.max(0.01, state.leadVolume * 0.32);
    const peak = vol * (0.58 + 0.52 * accent);
    const sustain = peak * 0.56;

    const ratios = state.activeRatios;
    for (let k = 0; k < MAX_PARTIALS; k++) {
      const r = k < ratios.length ? ratios[k] : k + 1;
      const f = Math.min(12500, Math.max(55, freqHz * r));
      ln.oscillators[k].osc.frequency.setTargetAtTime(f, now, 0.009);
    }

    ln.envGain.gain.cancelScheduledValues(now);
    ln.envGain.gain.setValueAtTime(Math.max(0.0001, ln.envGain.gain.value), now);
    ln.envGain.gain.linearRampToValueAtTime(peak, now + 0.014);
    ln.envGain.gain.setTargetAtTime(sustain, now + 0.04, 0.14);
    ln.envGain.gain.setTargetAtTime(0.0001, now + Math.max(0.08, durSec * 0.82), 0.09);

    const baseCutoff = this.warmthToCutoff(state.warmth);
    ln.filter.frequency.cancelScheduledValues(now);
    ln.filter.frequency.setValueAtTime(Math.min(8200, baseCutoff * (1.45 + accent * 0.65)), now);
    ln.filter.frequency.exponentialRampToValueAtTime(
      Math.max(850, baseCutoff * 0.88),
      now + Math.min(0.45, durSec)
    );

    ln.vibGain.gain.cancelScheduledValues(now);
    ln.vibGain.gain.setValueAtTime(0, now);
    if (durSec > 0.28) {
      ln.vibGain.gain.setTargetAtTime(11.5, now + 0.18, 0.18);
    }

    // Subtle physical pluck/breath micro-transient
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = Math.min(4800, freqHz * 2.4);
      bp.Q.value = 3.2;
      const cg = this.ctx.createGain();
      cg.gain.setValueAtTime(0.042 * accent * state.leadVolume, now);
      cg.gain.exponentialRampToValueAtTime(0.0001, now + 0.022);
      src.connect(bp);
      bp.connect(cg);
      cg.connect(this.dryGain);
      src.start(now, Math.random() * 0.5, 0.03);
    }
  }

  triggerCounterNote(freqHz, durSec, accent = 0.80) {
    const state = this.state;
    if (!this.ctx || !state.audioRunning || !this.counterNode || !state.counter.enabled) return;
    const cn = this.counterNode;
    const now = this.ctx.currentTime;
    const vol = Math.max(0.01, state.counterVolume * 0.30);
    const peak = vol * (0.56 + 0.50 * accent);
    const sustain = peak * 0.60;

    const ratios = state.activeRatios;
    for (let k = 0; k < MAX_PARTIALS; k++) {
      const r = k < ratios.length ? ratios[k] : k + 1;
      const f = Math.min(12500, Math.max(55, freqHz * r));
      cn.oscillators[k].osc.frequency.setTargetAtTime(f, now, 0.012);
    }

    cn.envGain.gain.cancelScheduledValues(now);
    cn.envGain.gain.setValueAtTime(Math.max(0.0001, cn.envGain.gain.value), now);
    cn.envGain.gain.linearRampToValueAtTime(peak, now + 0.028);
    cn.envGain.gain.setTargetAtTime(sustain, now + 0.06, 0.16);
    cn.envGain.gain.setTargetAtTime(0.0001, now + Math.max(0.10, durSec * 0.84), 0.11);

    const baseCutoff = this.warmthToCutoff(state.warmth);
    cn.filter.frequency.cancelScheduledValues(now);
    cn.filter.frequency.setValueAtTime(Math.min(6200, baseCutoff * (1.15 + accent * 0.5)), now);
    cn.filter.frequency.exponentialRampToValueAtTime(
      Math.max(680, baseCutoff * 0.72),
      now + Math.min(0.48, durSec)
    );

    cn.vibGain.gain.cancelScheduledValues(now);
    cn.vibGain.gain.setValueAtTime(0, now);
    if (durSec > 0.32) {
      cn.vibGain.gain.setTargetAtTime(9.5, now + 0.22, 0.22);
    }
  }

  triggerGrooveHit(type, velocity = 0.5) {
    if (!this.ctx || !this.state.audioRunning) return;
    const now = this.ctx.currentTime;
    if (type === 'low' || type === 'mid') {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      const fStart = type === 'low' ? 115 : 185;
      const fEnd = type === 'low' ? 48 : 88;
      osc.frequency.setValueAtTime(fStart, now);
      osc.frequency.exponentialRampToValueAtTime(fEnd, now + 0.11);
      g.gain.setValueAtTime(0.16 * velocity, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
      osc.connect(g);
      g.connect(this.dryGain);
      osc.start(now);
      osc.stop(now + 0.19);
    } else if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 3400;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.04 * velocity, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.035);
      src.connect(hp);
      hp.connect(g);
      g.connect(this.dryGain);
      src.start(now, Math.random() * 0.4, 0.04);
    }
  }

  syncMix() {
    if (!this.ctx) return;
    const state = this.state;
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(state.masterVolume * 0.65, now, 0.04);
    this.dryGain.gain.setTargetAtTime(1.0 - state.reverbMix * 0.35, now, 0.04);
    this.wetGain.gain.setTargetAtTime(state.reverbMix * 0.72, now, 0.04);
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
