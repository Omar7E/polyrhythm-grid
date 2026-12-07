// Tiny synthesised sound effects, no audio files.
let ctx: AudioContext | null = null;
export const soundOn = () => localStorage.getItem('gq.sound') !== 'off';
export const setSound = (on: boolean) => localStorage.setItem('gq.sound', on ? 'on' : 'off');

function tone(freq: number, start: number, dur: number, type: OscillatorType = 'sine', vol = 0.12) {
  if (!ctx) return;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(0, ctx.currentTime + start);
  g.gain.linearRampToValueAtTime(vol, ctx.currentTime + start + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + dur);
  o.connect(g).connect(ctx.destination);
  o.start(ctx.currentTime + start); o.stop(ctx.currentTime + start + dur + 0.02);
}

export function play(kind: 'right' | 'wrong' | 'win' | 'tick' | 'pop') {
  if (!soundOn()) return;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    if (kind === 'right') { tone(660, 0, 0.12, 'triangle'); tone(990, 0.08, 0.18, 'triangle'); }
    if (kind === 'wrong') { tone(180, 0, 0.22, 'sawtooth', 0.06); tone(140, 0.1, 0.25, 'sawtooth', 0.05); }
    if (kind === 'win') [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.09, 0.3, 'triangle'));
    if (kind === 'tick') tone(1200, 0, 0.04, 'square', 0.03);
    if (kind === 'pop') tone(520, 0, 0.08, 'sine', 0.1);
  } catch { /* audio unavailable */ }
}
