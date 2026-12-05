// Spoken dialogue through the browser's speech synthesiser (Web Speech API).
// Every speaker gets a stable voice, pitch and rate picked from their name,
// lines fade with distance, and the speaker's mouth moves while it plays.
import { G } from './state.js';
import { clamp } from './util.js';

const FEMALE = /female|woman|samantha|victoria|karen|moira|tessa|fiona|zira|susan|hazel|serena|allison|ava|kate|libby|sonia|natasha|aria|jenny|emma|amy|joanna|salli|kimberly|ivy|kendra|veena|catherine|nicky|martha|shelley|sandy|flo|grandma/i;
const MALE = /male|daniel|alex|fred|david|mark|george|james|guy|ryan|thomas|oliver|arthur|aaron|rishi|gordon|lee|reed|rocko|eddy|grandpa|ralph|bruce|junior|albert/i;

function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

export class Speech {
  constructor() {
    this.ok = typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
    this.enabled = true;
    this.voices = { male: [], female: [], any: [] };
    this.current = null; this.queue = [];
    this.lastBy = new Map();
    if (!this.ok) return;
    const load = () => {
      const all = speechSynthesis.getVoices().filter((v) => /^en(-|_|$)/i.test(v.lang));
      if (!all.length) return;
      const f = all.filter((v) => FEMALE.test(v.name)), m = all.filter((v) => MALE.test(v.name) && !FEMALE.test(v.name));
      this.voices = { male: m.length ? m : all, female: f.length ? f : all, any: all };
    };
    load();
    speechSynthesis.addEventListener?.('voiceschanged', load);
  }
  profile(name, female) {
    const h = hashStr(name || 'x');
    const pool = female ? this.voices.female : this.voices.male;
    return {
      voice: pool.length ? pool[h % pool.length] : null,
      pitch: female ? 1.0 + ((h >> 8) % 30) / 100 : 0.78 + ((h >> 8) % 34) / 100,
      rate: 0.94 + ((h >> 16) % 14) / 100,
    };
  }
  // who: an NPC (with .name, .pos, .h) or null for radio/earpiece lines
  say(who, text, opts = {}) {
    if (!this.ok || !this.enabled || !text) return false;
    const P = G.player;
    let vol = 1;
    if (who && who.pos && P) {
      const d = who.pos.distanceTo(P.pos);
      if (d > (opts.range ?? 26)) return false;
      vol = clamp(1.15 - d / 24, 0.12, 1);
    }
    const key = who?.name || opts.name || 'radio';
    const now = performance.now();
    if (!opts.force && now - (this.lastBy.get(key) || 0) < 2500) return false;
    if (this.current && !opts.force && !opts.queue) return false; // ambient lines never interrupt
    this.lastBy.set(key, now);
    const female = opts.female ?? !!(who?.h?.female || who?.female);
    const pr = opts.voice === 'handler' ? this.handlerProfile() : this.profile(key, female);
    const u = new SpeechSynthesisUtterance(text.replace(/[*_]/g, ''));
    if (pr.voice) u.voice = pr.voice;
    u.pitch = opts.pitch ?? pr.pitch; u.rate = opts.rate ?? pr.rate; u.volume = vol * (G.voiceVolume ?? 1);
    const h = who?.h;
    const done = () => { if (h) h.speaking = 0; if (this.current === u) this.current = null; clearTimeout(u._t); if (this.queue.length) { const n = this.queue.shift(); this.say(n[0], n[1], { ...n[2], force: true }); } };
    u.onstart = () => { if (h) h.speaking = 1; };
    u.onend = done; u.onerror = done;
    if (opts.force && this.current && !opts.queue) { speechSynthesis.cancel(); this.queue.length = 0; }
    if (opts.queue && this.current) { this.queue.push([who, text, { ...opts, queue: false }]); return true; }
    this.current = u;
    if (h) h.speaking = 1;
    // some engines never fire onend; estimate the duration as a fallback
    u._t = setTimeout(done, 1200 + text.length * 75);
    speechSynthesis.speak(u);
    return true;
  }
  handlerProfile() {
    const pool = this.voices.female;
    const v = pool.find((x) => /uk|british|en-gb|serena|kate|libby|sonia|hazel|martha/i.test(x.name + x.lang)) || pool[0] || null;
    return { voice: v, pitch: 0.92, rate: 0.98 };
  }
  stop() { if (this.ok) { speechSynthesis.cancel(); this.queue.length = 0; this.current = null; } }
  toggle() { this.enabled = !this.enabled; if (!this.enabled) this.stop(); return this.enabled; }
}
