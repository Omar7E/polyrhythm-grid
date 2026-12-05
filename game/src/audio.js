// Fully procedural soundscape (no audio files): ambience, foley, weapons, and an adaptive score.
export class AudioEngine {
  constructor() { this.ctx = null; this.tension = 0; this.musicT = 2; }
  init() {
    if (this.ctx) return;
    const C = (this.ctx = new (window.AudioContext || window.webkitAudioContext)());
    this.master = C.createGain(); this.master.gain.value = 0.8; this.master.connect(C.destination);
    this.sfx = C.createGain(); this.sfx.connect(this.master);
    this.amb = C.createGain(); this.amb.gain.value = 0.6; this.amb.connect(this.master);
    this.mus = C.createGain(); this.mus.gain.value = 0.32; this.mus.connect(this.master);
    // reverb
    this.verb = C.createConvolver();
    const len = C.sampleRate * 2.6, ir = C.createBuffer(2, len, C.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2); }
    this.verb.buffer = ir;
    this.verbOut = C.createGain(); this.verbOut.gain.value = 0.35; this.verb.connect(this.verbOut); this.verbOut.connect(this.master);
    // noise buffer
    const nb = C.createBuffer(1, C.sampleRate * 3, C.sampleRate), nd = nb.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < nd.length; i++) { const w = Math.random() * 2 - 1; b0 = 0.99765 * b0 + w * 0.099; b1 = 0.963 * b1 + w * 0.2965; b2 = 0.57 * b2 + w * 1.0526; nd[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2; }
    this.noiseBuf = nb;
    const white = C.createBuffer(1, C.sampleRate, C.sampleRate), wd = white.getChannelData(0);
    for (let i = 0; i < wd.length; i++) wd[i] = Math.random() * 2 - 1;
    this.whiteBuf = white;
    // wind bed
    this.wind = this.loopNoise(this.amb, 'lowpass', 500, 0.0);
    this.rain = this.loopNoise(this.amb, 'highpass', 1400, 0.0);
    this.water = this.loopNoise(this.amb, 'bandpass', 900, 0.0);
    // drone for score
    this.drone = C.createGain(); this.drone.gain.value = 0; this.drone.connect(this.mus);
    for (const f of [41.2, 61.7, 82.4]) { const o = C.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; const lp = C.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 220; const g = C.createGain(); g.gain.value = 0.12; o.connect(lp); lp.connect(g); g.connect(this.drone); o.start(); }
    this.drumT = 0;
  }
  loopNoise(dest, type, freq, gain) {
    const C = this.ctx, s = C.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true;
    const f = C.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const g = C.createGain(); g.gain.value = gain;
    s.connect(f); f.connect(g); g.connect(dest); s.start();
    return { f, g };
  }
  env(g, t, a, peak, d) { g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); }
  pan(dest, p) { const C = this.ctx; const pn = C.createStereoPanner(); pn.pan.value = Math.max(-1, Math.min(1, p)); pn.connect(dest); return pn; }

  // distance-attenuated one-shot helper
  spatial(vol, dist, pan = 0) {
    const C = this.ctx;
    const g = C.createGain();
    g.gain.value = vol / (1 + dist * dist * 0.004);
    const out = this.pan(this.sfx, pan);
    g.connect(out);
    const send = C.createGain(); send.gain.value = Math.min(0.9, 0.2 + dist * 0.01); g.connect(send); send.connect(this.verb);
    return g;
  }

  gunshot(dist = 0, pan = 0) {
    if (!this.ctx) return;
    const C = this.ctx, t = C.currentTime;
    const out = this.spatial(1.6, dist, pan);
    const s = C.createBufferSource(); s.buffer = this.whiteBuf;
    const lp = C.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(5000 - Math.min(dist * 25, 4000), t); lp.frequency.exponentialRampToValueAtTime(300, t + 0.4);
    const g = C.createGain(); this.env(g, t, 0.002, 1, 0.45);
    s.connect(lp); lp.connect(g); g.connect(out); s.start(t); s.stop(t + 0.6);
    const o = C.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.25);
    const og = C.createGain(); this.env(og, t, 0.002, 0.9, 0.3); o.connect(og); og.connect(out); o.start(t); o.stop(t + 0.4);
  }
  // engine: two detuned saws through a lowpass, pitch follows speed
  engine(on, speed = 0, throttle = 0) {
    if (!this.ctx) return;
    const C = this.ctx, t = C.currentTime;
    if (!this.eng) {
      const g = C.createGain(); g.gain.value = 0; g.connect(this.sfx);
      const lp = C.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 400; lp.Q.value = 2; lp.connect(g);
      const os = [0, 7].map((d) => { const o = C.createOscillator(); o.type = 'sawtooth'; o.detune.value = d; o.connect(lp); o.start(); return o; });
      this.eng = { g, lp, os };
    }
    const gear = Math.abs(speed) < 9 ? Math.abs(speed) / 9 : (Math.abs(speed) % 12) / 12 * 0.6 + 0.4;
    const f = 38 + gear * 70 + throttle * 12;
    for (const o of this.eng.os) o.frequency.setTargetAtTime(f, t, 0.08);
    this.eng.lp.frequency.setTargetAtTime(300 + throttle * 700 + gear * 400, t, 0.1);
    this.eng.g.gain.setTargetAtTime(on ? 0.05 + throttle * 0.06 : 0, t, 0.15);
  }
  horn(vol = 1) {
    if (!this.ctx) return;
    const C = this.ctx, t = C.currentTime;
    const g = C.createGain(); this.env(g, t, 0.01, 0.12 * vol, 0.45); g.connect(this.sfx);
    for (const f of [392, 494]) { const o = C.createOscillator(); o.type = 'square'; o.frequency.value = f; const lp = C.createBiquadFilter(); lp.frequency.value = 1500; o.connect(lp); lp.connect(g); o.start(t); o.stop(t + 0.5); }
  }
  crash(vol = 1) {
    if (!this.ctx) return;
    const C = this.ctx, t = C.currentTime;
    const s = C.createBufferSource(); s.buffer = this.whiteBuf;
    const bp = C.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 0.6;
    const g = C.createGain(); this.env(g, t, 0.003, 0.9 * vol, 0.5);
    s.connect(bp); bp.connect(g); g.connect(this.sfx); s.connect(this.verb); s.start(t); s.stop(t + 0.7);
    this.thud(1);
  }
  click() { if (!this.ctx) return; const C = this.ctx, t = C.currentTime; const o = C.createOscillator(); o.type = 'square'; o.frequency.value = 1800; const g = C.createGain(); this.env(g, t, 0.001, 0.15, 0.03); o.connect(g); g.connect(this.sfx); o.start(t); o.stop(t + 0.05); }
  reload() { if (!this.ctx) return; for (let i = 0; i < 6; i++) setTimeout(() => this.click(), 120 + i * 140); }
  step(vol = 0.12, surface = 0) {
    if (!this.ctx) return;
    const C = this.ctx, t = C.currentTime;
    const s = C.createBufferSource(); s.buffer = this.whiteBuf; s.playbackRate.value = 0.6 + Math.random() * 0.3;
    const f = C.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = surface === 1 ? 900 : surface === 2 ? 1800 : 500; f.Q.value = 1.2;
    const g = C.createGain(); this.env(g, t, 0.004, vol, surface === 1 ? 0.05 : 0.09);
    s.connect(f); f.connect(g); g.connect(this.sfx); s.start(t, Math.random() * 0.5); s.stop(t + 0.15);
  }
  hoof(vol = 0.25) {
    if (!this.ctx) return;
    const C = this.ctx, t = C.currentTime;
    const o = C.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(180 + Math.random() * 40, t); o.frequency.exponentialRampToValueAtTime(70, t + 0.06);
    const g = C.createGain(); this.env(g, t, 0.002, vol, 0.08); o.connect(g); g.connect(this.sfx); o.start(t); o.stop(t + 0.12);
    this.step(vol * 0.5, 0);
  }
  whistle() {
    if (!this.ctx) return;
    const C = this.ctx, t = C.currentTime;
    const o = C.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(1500, t); o.frequency.linearRampToValueAtTime(2300, t + 0.18); o.frequency.setValueAtTime(1700, t + 0.3); o.frequency.linearRampToValueAtTime(2500, t + 0.55);
    const g = C.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.03); g.gain.setValueAtTime(0.25, t + 0.2); g.gain.exponentialRampToValueAtTime(0.02, t + 0.27); g.gain.exponentialRampToValueAtTime(0.25, t + 0.33); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
    o.connect(g); g.connect(this.sfx); g.connect(this.verb); o.start(t); o.stop(t + 0.65);
  }
  neigh(dist = 5) {
    if (!this.ctx) return;
    const C = this.ctx, t = C.currentTime, out = this.spatial(0.5, dist);
    const o = C.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(700, t); o.frequency.linearRampToValueAtTime(950, t + 0.15); o.frequency.linearRampToValueAtTime(500, t + 0.9);
    const lfo = C.createOscillator(); lfo.frequency.value = 22; const lg = C.createGain(); lg.gain.value = 60; lfo.connect(lg); lg.connect(o.frequency);
    const f = C.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1200; f.Q.value = 3;
    const g = C.createGain(); this.env(g, t, 0.05, 0.3, 0.9);
    o.connect(f); f.connect(g); g.connect(out); o.start(t); lfo.start(t); o.stop(t + 1.1); lfo.stop(t + 1.1);
  }
  bell(dist = 30) {
    if (!this.ctx) return;
    const C = this.ctx, t = C.currentTime, out = this.spatial(1.2, dist * 0.3);
    for (const [r, a] of [[1, 0.5], [2.01, 0.3], [2.76, 0.2], [5.4, 0.1], [0.5, 0.25]]) {
      const o = C.createOscillator(); o.frequency.value = 220 * r;
      const g = C.createGain(); this.env(g, t, 0.003, a, 4.5 / r + 0.5);
      o.connect(g); g.connect(out); o.start(t); o.stop(t + 6);
    }
  }
  thunder() {
    if (!this.ctx) return;
    const C = this.ctx, t = C.currentTime;
    const s = C.createBufferSource(); s.buffer = this.noiseBuf;
    const f = C.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 180;
    const g = C.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(1.4, t + 0.25); g.gain.exponentialRampToValueAtTime(0.0001, t + 3.5);
    s.connect(f); f.connect(g); g.connect(this.amb); g.connect(this.verb); s.start(t); s.stop(t + 3.6);
  }
  explosion(dist = 10) {
    if (!this.ctx) return;
    const C = this.ctx, t = C.currentTime, out = this.spatial(2.5, dist * 0.5);
    const s = C.createBufferSource(); s.buffer = this.noiseBuf;
    const f = C.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(2500, t); f.frequency.exponentialRampToValueAtTime(80, t + 2);
    const g = C.createGain(); this.env(g, t, 0.005, 2, 2.2);
    s.connect(f); f.connect(g); g.connect(out); s.start(t); s.stop(t + 2.5);
    this.gunshot(dist + 5);
  }
  thud(dist = 3) { if (!this.ctx) return; const C = this.ctx, t = C.currentTime; const o = C.createOscillator(); o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.2); const g = C.createGain(); this.env(g, t, 0.003, 0.6 / (1 + dist * 0.1), 0.25); o.connect(g); g.connect(this.sfx); o.start(t); o.stop(t + 0.3); }
  ding() { if (!this.ctx) return; const C = this.ctx, t = C.currentTime; for (const [f, d] of [[880, 0], [1320, 0.08]]) { const o = C.createOscillator(); o.type = 'triangle'; o.frequency.value = f; const g = C.createGain(); this.env(g, t + d, 0.005, 0.18, 0.5); o.connect(g); g.connect(this.sfx); o.start(t + d); o.stop(t + d + 0.6); } }
  coins() { if (!this.ctx) return; for (let i = 0; i < 4; i++) setTimeout(() => { const C = this.ctx, t = C.currentTime; const o = C.createOscillator(); o.type = 'square'; o.frequency.value = 2400 + Math.random() * 1600; const g = C.createGain(); this.env(g, t, 0.001, 0.06, 0.12); o.connect(g); g.connect(this.sfx); o.start(t); o.stop(t + 0.15); }, i * 70); }
  stinger(kind = 'alert') {
    if (!this.ctx) return;
    const C = this.ctx, t = C.currentTime;
    const notes = kind === 'alert' ? [164.8, 155.6] : kind === 'win' ? [329.6, 392, 493.9, 659.3] : [110, 103.8];
    notes.forEach((f, i) => this.pluck(f, t + i * (kind === 'win' ? 0.18 : 0.08), kind === 'win' ? 0.4 : 0.6));
  }
  // Karplus-Strong plucked string
  pluck(freq, when, vol = 0.3) {
    const C = this.ctx, sr = C.sampleRate;
    const N = Math.floor(sr / freq), len = Math.floor(sr * 3.2);
    const buf = C.createBuffer(1, len, sr), d = buf.getChannelData(0);
    for (let i = 0; i < N; i++) d[i] = Math.random() * 2 - 1;
    for (let i = N; i < len; i++) d[i] = (d[i - N] + d[i - N + 1]) * 0.4985;
    const s = C.createBufferSource(); s.buffer = buf;
    const g = C.createGain(); g.gain.value = vol;
    const f = C.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2600;
    s.connect(f); f.connect(g); g.connect(this.mus); g.connect(this.verb);
    s.start(when);
  }

  update(dt, s) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const wind = 0.05 + s.wind * 0.12 + s.altitude * 0.0006;
    this.wind.g.gain.setTargetAtTime(wind * (s.paused ? 0.2 : 1), t, 0.5);
    this.wind.f.frequency.setTargetAtTime(300 + s.wind * 500 + Math.sin(t * 0.3) * 120, t, 0.8);
    this.rain.g.gain.setTargetAtTime(s.rain * 0.22, t, 1);
    this.water.g.gain.setTargetAtTime(Math.max(0, 1 - s.waterDist / 40) * 0.06, t, 0.5);
    // birds by day, crickets at night
    if (Math.random() < dt * (s.night ? 3 : 0.6) * (1 - s.rain)) {
      const C = this.ctx, tt = t + Math.random() * 0.2;
      if (s.night) {
        const o = C.createOscillator(); o.frequency.value = 4200 + Math.random() * 600;
        const am = C.createOscillator(); am.frequency.value = 38; const ag = C.createGain(); ag.gain.value = 0.5; am.connect(ag);
        const g = C.createGain(); g.gain.value = 0; ag.connect(g.gain);
        const out = this.pan(this.amb, Math.random() * 2 - 1); const g2 = C.createGain(); this.env(g2, tt, 0.02, 0.025, 0.25);
        o.connect(g); g.connect(g2); g2.connect(out); o.start(tt); am.start(tt); o.stop(tt + 0.35); am.stop(tt + 0.35);
      } else if (!s.indoorsTown) {
        const o = C.createOscillator(); o.type = 'sine';
        const f0 = 2200 + Math.random() * 2400;
        const out = this.pan(this.amb, Math.random() * 2 - 1);
        for (let k = 0; k < 2 + Math.floor(Math.random() * 4); k++) {
          const k0 = tt + k * 0.13;
          o.frequency.setValueAtTime(f0, k0); o.frequency.exponentialRampToValueAtTime(f0 * (1.3 + Math.random() * 0.4), k0 + 0.08);
        }
        const g = C.createGain(); this.env(g, tt, 0.01, 0.03, 0.6);
        o.connect(g); g.connect(out); o.start(tt); o.stop(tt + 0.9);
      }
    }
    // adaptive score: sparse pentatonic guitar; drums swell with tension
    this.tension += (s.tension - this.tension) * Math.min(1, dt * 1.5);
    this.drone.gain.setTargetAtTime(0.05 + this.tension * 0.25, t, 1.0);
    this.musicT -= dt;
    if (this.musicT <= 0 && !s.paused) {
      const scale = [82.4, 98, 110, 123.5, 146.8, 164.8, 196, 220, 246.9, 293.7, 329.6];
      const calm = this.tension < 0.3;
      this.musicT = calm ? 2.5 + Math.random() * 6 : 0.35 + Math.random() * 0.4;
      const n = calm ? 1 + Math.floor(Math.random() * 3) : 1;
      for (let i = 0; i < n; i++) this.pluck(scale[Math.floor(Math.random() * (calm ? scale.length : 6))], t + i * 0.28, calm ? 0.16 : 0.22);
      if (calm && Math.random() < 0.3) this.pluck(41.2 * 2, t, 0.2);
    }
    if (this.tension > 0.35) {
      this.drumT -= dt;
      if (this.drumT <= 0) {
        this.drumT = this.tension > 0.75 ? 0.32 : 0.6;
        const C = this.ctx, o = C.createOscillator(); o.frequency.setValueAtTime(70, t); o.frequency.exponentialRampToValueAtTime(38, t + 0.2);
        const g = C.createGain(); this.env(g, t, 0.004, 0.35 * this.tension, 0.28); o.connect(g); g.connect(this.mus); o.start(t); o.stop(t + 0.32);
      }
    }
  }
}
