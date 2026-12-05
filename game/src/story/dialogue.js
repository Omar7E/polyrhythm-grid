// Conversations: voiced lines with subtitles, letterbox framing, a camera on
// the speaker, and numbered choices that can branch, set story flags or start
// missions. A conversation is a small graph:
//   { start: 'a', a: { who: 'Odette', text: '...', next: 'b' },
//     b: { who: npc, text: '...', choices: [{ t: 'Accept', next: 'c', do: fn }, ...] } }
// `who` is an NPC (camera + lip-sync), a name string, or 'radio:<Name>' for the
// earpiece. Lines advance on E / Space / click, or by themselves after a while.
import * as THREE from 'three';
import { G } from '../state.js';

const css = `
#dlg { position:fixed; left:0; right:0; bottom:0; top:0; pointer-events:none; z-index:30; display:none; }
#dlg.on { display:block; }
#dlg .bar { position:absolute; left:0; right:0; height:11vh; background:#000; transition:transform .45s ease; }
#dlg .bar.t { top:0; transform:translateY(-100%); } #dlg .bar.b { bottom:0; transform:translateY(100%); }
#dlg.on .bar { transform:none; }
body.dlg-on #subs, body.dlg-on #prompts, body.dlg-on #marks { display:none; }
#dlg.radio .bar { display:none; } #dlg.radio .box { bottom:21vh; } #dlg.radio .txt { font-size:18px; }
#dlg .box { position:absolute; left:50%; bottom:13vh; transform:translateX(-50%); width:min(760px, 90vw); text-align:center; }
#dlg .who { font-family:'Oswald', sans-serif; letter-spacing:.22em; text-transform:uppercase; color:#e8443a; font-size:14px; margin-bottom:6px; }
#dlg .who.radio::before { content:'◉ '; color:#e8443a; }
#dlg .txt { font-family:'Helvetica Neue', Arial, sans-serif; font-size:21px; line-height:1.4; color:#f4f4f2; text-shadow:0 2px 6px #000, 0 0 2px #000; }
#dlg .choices { margin-top:16px; display:flex; flex-direction:column; gap:6px; align-items:center; pointer-events:auto; }
#dlg .ch { font-family:'Oswald', sans-serif; letter-spacing:.06em; font-size:17px; color:#f2f2f0; background:rgba(8,9,11,.82); border:1px solid rgba(255,255,255,.18); padding:7px 18px; min-width:340px; text-align:left; cursor:pointer; }
#dlg .ch:hover, #dlg .ch.sel { border-color:#e8443a; background:rgba(60,12,10,.85); }
#dlg .ch b { color:#e8443a; margin-right:10px; }
#dlg .hint { margin-top:10px; font-family:'Oswald'; font-size:11px; letter-spacing:.25em; color:rgba(255,255,255,.45); text-transform:uppercase; }
`;

export class Dialogue {
  constructor() {
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    this.el = document.createElement('div'); this.el.id = 'dlg';
    this.el.innerHTML = '<div class="bar t"></div><div class="bar b"></div><div class="box"><div class="who"></div><div class="txt"></div><div class="choices"></div><div class="hint"></div></div>';
    document.body.appendChild(this.el);
    this.$who = this.el.querySelector('.who'); this.$txt = this.el.querySelector('.txt');
    this.$ch = this.el.querySelector('.choices'); this.$hint = this.el.querySelector('.hint');
    this.active = null;
    this.camPos = new THREE.Vector3(); this.camLook = new THREE.Vector3();
    addEventListener('keydown', (e) => this.key(e));
    this.el.addEventListener('click', () => { if (this.active && !this.active.node?.choices) this.advance(); });
  }
  get on() { return !!this.active; }

  // Returns a promise resolving to the conversation's `result` (set by choices).
  run(graph, opts = {}) {
    if (this.active) this.finish();
    return new Promise((resolve) => {
      this.active = { graph, opts, resolve, result: opts.result ?? null, node: null, t: 0 };
      this.el.classList.add('on');
      this.el.classList.toggle('radio', !!opts.radio);
      G.inDialogue = !opts.radio;
      document.body.classList.toggle('dlg-on', !opts.radio);
      if (!opts.radio && G.player) G.player.prompts = [];
      this.go(graph.start || 'start');
    });
  }

  go(id) {
    const A = this.active;
    if (!A) return;
    const node = id && A.graph[id];
    if (!node) { this.finish(); return; }
    if (node.cond && !node.cond(A)) { this.go(node.else || node.next); return; }
    A.node = node; A.t = 0;
    node.do?.(A);
    const who = node.who;
    const npc = who && typeof who === 'object' ? who : null;
    const radio = typeof who === 'string' && who.startsWith('radio:');
    const name = npc ? npc.name : radio ? who.slice(6) : who || '';
    A.speaker = npc;
    this.$who.textContent = name;
    this.$who.classList.toggle('radio', radio);
    const text = typeof node.text === 'function' ? node.text(A) : node.text;
    this.$txt.textContent = text || '';
    this.$ch.innerHTML = '';
    const choices = (node.choices || []).filter((c) => !c.cond || c.cond(A));
    A.choices = choices;
    choices.forEach((c, i) => {
      const b = document.createElement('div'); b.className = 'ch';
      b.innerHTML = `<b>${i + 1}</b>${c.t}`;
      b.addEventListener('click', (e) => { e.stopPropagation(); this.pick(i); });
      this.$ch.appendChild(b);
    });
    this.$hint.textContent = choices.length ? 'Choose 1–' + choices.length : A.opts.radio ? 'Enter to skip' : 'E / Space to continue';
    A.dur = choices.length ? Infinity : 1.6 + (text || '').length * 0.06;
    if (text) G.speech?.say(npc, text, { force: true, name, voice: radio || node.voice === 'handler' ? 'handler' : undefined, female: node.female });
    if (npc) { npc.h.talk = 1; npc.lookAtPlayer = 3; }
  }
  pick(i) {
    const A = this.active; if (!A) return;
    const c = A.choices?.[i]; if (!c) return;
    if (c.result !== undefined) A.result = c.result;
    c.do?.(A);
    if (A.node?.who && typeof A.node.who === 'object') A.node.who.h.talk = 0;
    if (c.end) { this.finish(); return; }
    this.go(c.next);
  }
  advance() {
    const A = this.active; if (!A || A.choices?.length) return;
    if (A.speaker) A.speaker.h.talk = 0;
    if (A.node.end) { this.finish(); return; }
    this.go(A.node.next);
  }
  finish() {
    const A = this.active; if (!A) return;
    if (A.speaker) A.speaker.h.talk = 0;
    this.active = null;
    this.el.classList.remove('on');
    G.inDialogue = false;
    document.body.classList.remove('dlg-on');
    this.endT = G.t;
    G.speech?.stop();
    A.opts.onEnd?.(A.result, A);
    A.resolve(A.result);
  }
  key(e) {
    if (!this.active) return;
    const A = this.active;
    if (A.choices?.length) {
      const n = parseInt(e.key, 10);
      if (n >= 1 && n <= A.choices.length) { this.pick(n - 1); e.preventDefault(); }
      return;
    }
    if (e.code === 'Enter' || (!A.opts.radio && (e.code === 'KeyE' || e.code === 'Space'))) { this.advance(); e.preventDefault(); }
  }
  // Per frame (also while the world is paused): timing, lip-sync and camera.
  update(dt) {
    const A = this.active; if (!A) return;
    A.t += dt;
    // wait for the voice to finish (within reason) before moving on
    if (A.t > A.dur && !A.opts.manual && !(G.speech?.current && A.t < A.dur * 2.5)) this.advance();
    const npc = A.speaker;
    if (npc && !A.opts.radio) {
      const P = G.player;
      // over-the-shoulder two-shot on the speaker
      const dx = npc.pos.x - P.pos.x, dz = npc.pos.z - P.pos.z, d = Math.hypot(dx, dz) || 1;
      const ux = dx / d, uz = dz / d;
      this.camPos.set(P.pos.x - ux * 1.6 - uz * 0.75, P.pos.y + 1.68, P.pos.z - uz * 1.6 + ux * 0.75);
      this.camLook.set(npc.pos.x, npc.pos.y + 1.55 * npc.h.height, npc.pos.z);
      G.camera.position.lerp(this.camPos, Math.min(1, dt * 4));
      G.camera.lookAt(this.camLook);
      P.yaw = Math.atan2(ux, uz);
      npc.yaw = Math.atan2(-ux, -uz);
    }
  }
}
