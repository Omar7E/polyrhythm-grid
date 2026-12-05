import * as THREE from 'three';
import { G } from './state.js';
import { OUTFITS } from './actors/character.js';
import { zoneAt, PLACES, WORLD_HALF, ZONES, CITY, CITY_PLACES, HIGHWAY } from './world/layout.js';
import { field, SEG, heightAt, coastX } from './world/terrain.js';
import { cityBlocks, blockRect, blockBuildings } from './world/city.js';

// The map covers the whole county: the valley, the pass and Port Meridian.
const MAP = { cx: 1400, cz: -60, half: 2560 };
import { query } from './world/colliders.js';
import { CONTRACTS } from './contracts.js';
import { clamp, smoothstep } from './util.js';

const $ = (s) => document.querySelector(s);
const N = SEG + 1;

export class HUD {
  constructor() {
    this.el = { hud: $('#hud'), obj: $('#objective'), clock: $('#clock'), day: $('#day'), money: $('#money'), wanted: $('#wanted'), dis: $('#disguise'), zone: $('#zone'), ammo: $('#ammo'), prompts: $('#prompts'), notify: $('#notify'), subs: $('#subs'), cross: $('#cross'), marks: $('#marks'), strip: $('#compass .strip'), hp: $('#bars .hp > i'), st: $('#bars .st > i'), banner: $('#banner'), hint: $('#hint') };
    this.mm = $('#mm canvas'); this.mmx = this.mm.getContext('2d');
    this.waypoint = null;
    this.subT = 0; this.markPool = []; this.lastObj = '';
    this.buildMapImage();
    this.buildCompass();
    $('#map canvas').addEventListener('click', (e) => this.mapClick(e));
    document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => this.closePanels()));
  }

  // ---------- map image from terrain data ----------
  buildMapImage() {
    const S = 1024;
    const c = document.createElement('canvas'); c.width = c.height = S;
    const g = c.getContext('2d');
    const img = g.createImageData(S, S);
    const H = (i, j) => field.h[clamp(j, 0, N - 1) * N + clamp(i, 0, N - 1)];
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const i = Math.floor((x / S) * SEG), j = Math.floor((y / S) * SEG);
      const idx = j * N + i;
      const h = field.h[idx];
      const shade = clamp(1 + (H(i - 1, j - 1) - H(i + 1, j + 1)) * 0.06, 0.55, 1.4);
      let r, gg, b;
      if (h < -0.05) { const d = clamp(-h / 8, 0, 1); r = 60 - d * 30; gg = 92 - d * 40; b = 104 - d * 30; }
      else {
        const dry = clamp(0.4 + (x - y) / S * 0.6, 0, 1);
        r = 150 + dry * 40; gg = 140 + dry * 10; b = 98 - dry * 10;
        if (field.meadow[idx] > 0.5) { r += 15; gg += 8; }
        if (h > 60) { const t = smoothstep(60, 200, h); r = r * (1 - t) + 128 * t; gg = gg * (1 - t) + 118 * t; b = b * (1 - t) + 108 * t; }
        if (h > 210) { r = 220; gg = 220; b = 224; }
        if (field.road[idx] < 0.5) { r = 196; gg = 170; b = 124; }
        if (field.place[idx] > 0.5) { r = r * 0.9 + 20; gg = gg * 0.9 + 14; b = b * 0.9 + 6; }
      }
      const o = (y * S + x) * 4;
      img.data[o] = r * shade; img.data[o + 1] = gg * shade; img.data[o + 2] = b * shade; img.data[o + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    // contour lines
    g.globalAlpha = 0.12; g.fillStyle = '#2a1e10';
    for (let y = 0; y < S; y += 2) for (let x = 0; x < S; x += 2) {
      const i = Math.floor((x / S) * SEG), j = Math.floor((y / S) * SEG);
      const h = field.h[j * N + i], h2 = field.h[j * N + Math.min(i + 1, SEG)];
      if (Math.floor(h / 15) !== Math.floor(h2 / 15)) g.fillRect(x, y, 2, 2);
    }
    g.globalAlpha = 1;
    // building footprints
    g.fillStyle = 'rgba(52,36,24,0.95)';
    const toM = (v) => ((v + WORLD_HALF) / (WORLD_HALF * 2)) * S;
    const seen = new Set();
    for (const p of Object.values(PLACES)) {
      for (const it of query(p.x, p.z, p.r + 20)) {
        if (it.t !== 1 || seen.has(it) || it.occlude === false) continue; seen.add(it);
        g.fillRect(toM(it.x0), toM(it.z0), Math.max(1.5, toM(it.x1) - toM(it.x0)), Math.max(1.5, toM(it.z1) - toM(it.z0)));
      }
    }
    // vignette/parchment
    const gr = g.createRadialGradient(S / 2, S / 2, S * 0.3, S / 2, S / 2, S * 0.72);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(40,24,8,0.55)');
    g.fillStyle = gr; g.fillRect(0, 0, S, S);
    this.mapImg = this.composeCounty(c); this.mapS = this.mapImg.width;
    this.mapK = this.mapS / (MAP.half * 2);
  }
  // The valley image sits inside a county map drawn from the terrain, the
  // highway and the city grid.
  composeCounty(valley) {
    const S = 4096, k = S / (MAP.half * 2);
    const c = document.createElement('canvas'); c.width = c.height = S;
    const g = c.getContext('2d');
    // coarse terrain colour
    const n = 420, lo = document.createElement('canvas'); lo.width = lo.height = n;
    const lg = lo.getContext('2d'), img = lg.createImageData(n, n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = MAP.cx - MAP.half + ((i + 0.5) / n) * MAP.half * 2, z = MAP.cz - MAP.half + ((j + 0.5) / n) * MAP.half * 2;
      const h = heightAt(x, z), o = (j * n + i) * 4;
      let r, gg, b;
      if (h < -0.5 || x > coastX(z)) { r = 46; gg = 74; b = 92; }
      else { const t = clamp(h / 260, 0, 1); const snow = smoothstep(300, 380, h) * 90; r = 150 - t * 30 + snow; gg = 146 - t * 34 + snow; b = 100 - t * 6 + snow * 1.3; }
      const sh = clamp(1 + (heightAt(x - 15, z - 15) - h) * 0.012, 0.82, 1.18);
      img.data[o] = r * sh; img.data[o + 1] = gg * sh; img.data[o + 2] = b * sh; img.data[o + 3] = 255;
    }
    lg.putImageData(img, 0, 0);
    g.imageSmoothingEnabled = true;
    g.drawImage(lo, 0, 0, S, S);
    const M = (x, z) => [(x - MAP.cx + MAP.half) * k, (z - MAP.cz + MAP.half) * k];
    // the valley, in detail
    const [vx, vy] = M(-WORLD_HALF, -WORLD_HALF);
    g.drawImage(valley, vx, vy, WORLD_HALF * 2 * k, WORLD_HALF * 2 * k);
    // highway 9
    g.strokeStyle = '#3c3c40'; g.lineWidth = Math.max(3, 16 * k); g.lineJoin = g.lineCap = 'round';
    g.beginPath(); HIGHWAY.forEach(([x, z], i) => (i ? g.lineTo(...M(x, z)) : g.moveTo(...M(x, z)))); g.stroke();
    g.strokeStyle = '#c9a227'; g.lineWidth = 1; g.stroke();
    // the city: streets, kerbs, footprints, the park
    const [cx0, cz0] = M(CITY.x0, CITY.z0), [cx1, cz1] = M(CITY.x1, CITY.z1);
    g.fillStyle = '#4a4b50'; g.fillRect(cx0, cz0, cx1 - cx0, cz1 - cz0);
    const { nx, nz } = cityBlocks();
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const r = blockRect(i, j);
      const [a, b] = M(r.x0, r.z0);
      const park = Math.abs(r.cx - CITY_PLACES.park.x) < 40 && Math.abs(r.cz - CITY_PLACES.park.z) < 40;
      g.fillStyle = park ? '#5d7a4a' : '#8a877f'; g.fillRect(a, b, (r.x1 - r.x0) * k, (r.z1 - r.z0) * k);
      g.fillStyle = '#2e3036';
      for (const f of blockBuildings(i, j)) { const [fa, fb] = M(f.x0, f.z0); g.fillRect(fa, fb, Math.max(1, (f.x1 - f.x0) * k), Math.max(1, (f.z1 - f.z0) * k)); }
    }
    // the sea
    g.fillStyle = '#2e4a5c';
    g.beginPath(); g.moveTo(S, 0);
    for (let z = MAP.cz - MAP.half; z <= MAP.cz + MAP.half; z += 20) g.lineTo(...M(coastX(z), z));
    g.lineTo(S, S); g.closePath(); g.fill();
    return c;
  }
  w2m(x, z, S = this.mapS) { const k = S / (MAP.half * 2); return [(x - MAP.cx + MAP.half) * k, (z - MAP.cz + MAP.half) * k]; }

  buildCompass() {
    const el = this.el.strip;
    el.innerHTML = '';
    this.compassItems = [];
    const cards = { 0: 'S', 90: 'E', 180: 'N', 270: 'W', 45: 'SE', 135: 'NE', 225: 'NW', 315: 'SW' };
    for (let a = 0; a < 360; a += 15) {
      const d = document.createElement('div');
      if (cards[a]) { d.className = 'card'; d.textContent = cards[a]; if (cards[a].length > 1) d.style.fontSize = '11px'; }
      else d.className = 'tick';
      el.appendChild(d);
      this.compassItems.push({ el: d, a: (a * Math.PI) / 180 });
    }
    this.compassMarks = [];
    for (let i = 0; i < 6; i++) { const d = document.createElement('div'); d.className = 'mk'; el.appendChild(d); this.compassMarks.push(d); }
  }

  show(on) { this.el.hud.classList.toggle('hidden', !on); }
  toast(h, text) {
    const d = document.createElement('div');
    d.className = 'toast panel';
    d.innerHTML = `<div class="h">${h}</div>${text}`;
    this.el.notify.prepend(d);
    setTimeout(() => { d.style.transition = 'opacity .6s'; d.style.opacity = 0; setTimeout(() => d.remove(), 700); }, 5200);
    while (this.el.notify.children.length > 4) this.el.notify.lastChild.remove();
  }
  subtitle(name, text) { this.el.subs.innerHTML = `<b>${name}</b>${text}`; this.subT = 4 + text.length * 0.035; }
  banner(a, b) {
    this.el.banner.querySelector('.b1').textContent = a; this.el.banner.querySelector('.b2').textContent = b;
    this.el.banner.style.opacity = 1;
    clearTimeout(this.bannerT); this.bannerT = setTimeout(() => (this.el.banner.style.opacity = 0), 3200);
  }
  damage(k) { G.post.grade.uniforms.uDamage.value = Math.max(G.post.grade.uniforms.uDamage.value, 0.5 + k * 0.5); }
  hitmark() { this.el.cross.classList.add('hit'); setTimeout(() => this.el.cross.classList.remove('hit'), 150); }

  // ---------- per frame ----------
  update(dt) {
    const P = G.player, el = this.el;
    // clock etc.
    el.clock.textContent = G.sky.clockString();
    const w = G.sky.weather;
    el.day.textContent = `Day ${G.sky.day} · ${w > 0.8 ? 'Storm' : w > 0.55 ? 'Rain' : w > 0.3 ? 'Overcast' : 'Clear'}`;
    el.money.textContent = `$${G.money.toFixed(2)}`;
    el.wanted.textContent = G.heat > 0 ? '★'.repeat(G.heat) + (G.heat >= 2 ? '  WANTED' : '  HOSTILE') : '';
    // objective
    const o = G.missions.objectives();
    const html = `<div class="label">${o.label}</div><div class="ctitle">${o.title}</div>` + o.lines.map((l) => `<div class="line ${l.done ? 'done' : ''}">${l.t}</div>`).join('');
    if (html !== this.lastObj) { el.obj.innerHTML = html; this.lastObj = html; }
    // disguise & zone
    const dname = OUTFITS[P.disguise]?.name || P.disguise;
    el.dis.innerHTML = `<span class="label">Disguise</span>&nbsp; ${dname}${P.mounted ? ' · Riding' : P.crouched ? ' · Sneaking' : ''}`;
    const z = zoneAt(P.pos.x, P.pos.z);
    let zc = '', zt = '';
    if (P.compromised) { zc = 'compromised'; zt = 'Compromised'; }
    else if (z && !z.allowed.includes(P.disguise)) { zc = z.type === 'hostile' ? 'hostile' : 'restricted'; zt = (z.type === 'hostile' ? 'Hostile Area · ' : 'Trespassing · ') + z.label; }
    else if (z) { zc = 'hidden'; zt = 'Blending in · ' + z.label; }
    el.zone.className = zc; el.zone.textContent = zt; el.zone.classList.toggle('hidden', !zc);
    // bars & ammo
    el.hp.style.width = `${P.hp}%`; el.st.style.width = `${(P.mounted ? G.horse.stamina : P.stamina) * 100}%`;
    el.ammo.querySelector('.cyl').textContent = '●'.repeat(P.ammo) + '○'.repeat(6 - P.ammo);
    el.ammo.querySelector('.res').textContent = `${P.reloadT > 0 ? 'Reloading… ' : ''}${P.reserve} rounds · Painkillers ×${G.tonics} [1] · Hides ${G.pelts}${G.poison ? ' · Poison ×' + G.poison : ''}`;
    el.cross.classList.toggle('hidden', !P.aiming);
    // prompts
    const ph = P.prompts.map((p) => `<div class="prompt"><b>${p.k}</b>${p.t}</div>`).join('');
    if (ph !== this.lastPrompts) { el.prompts.innerHTML = ph; this.lastPrompts = ph; }
    // subtitles
    if (this.subT > 0) { this.subT -= dt; if (this.subT <= 0) el.subs.innerHTML = ''; }
    this.updateCompass();
    this.updateMarks();
    this.drawMinimap();
    const gu = G.post.grade.uniforms;
    gu.uDamage.value = Math.max(0, gu.uDamage.value - dt * 1.2, P.hp < 35 ? 0.35 + Math.sin(G.t * 6) * 0.1 : 0);
    gu.uInstinct.value += ((P.instinct ? 1 : 0) - gu.uInstinct.value) * Math.min(1, dt * 8);
  }

  updateCompass() {
    const yaw = G.player.camYaw;
    const W = 520, span = Math.PI * 0.9;
    const place = (el, a) => {
      let d = ((a - yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      d = -d;
      const x = W / 2 + (d / span) * W;
      el.style.left = x + 'px'; el.style.display = Math.abs(d) < span / 2 + 0.1 ? '' : 'none';
    };
    for (const c of this.compassItems) place(c.el, c.a);
    const P = G.player.pos;
    const marks = [];
    if (this.waypoint) marks.push({ x: this.waypoint.x, z: this.waypoint.z, s: '◆', c: '#d8b46a' });
    if (G.horse && G.horse.pos.distanceTo(P) > 15 && !G.player.mounted) marks.push({ x: G.horse.pos.x, z: G.horse.pos.z, s: '♞', c: '#e9dfc8' });
    marks.push({ x: PLACES.camp.x, z: PLACES.camp.z, s: '⛺', c: '#9cd0ff' });
    this.compassMarks.forEach((el, i) => {
      const m = marks[i];
      if (!m) { el.style.display = 'none'; return; }
      el.textContent = m.s; el.style.color = m.c;
      place(el, Math.atan2(m.x - P.x, m.z - P.z));
    });
  }

  // markers over NPC heads: suspicion eyes, target arrow, instinct dots
  updateMarks() {
    const cam = G.camera, P = G.player;
    const w = innerWidth, h = innerHeight;
    let used = 0;
    const v = new THREE.Vector3();
    const get = () => {
      let m = this.markPool[used];
      if (!m) { m = document.createElement('div'); this.el.marks.appendChild(m); this.markPool.push(m); }
      used++; m.style.display = ''; return m;
    };
    const active = G.contracts.active;
    const mm = new Map(); for (const o of G.missions?.marks() || []) mm.set(o.n, o);
    for (const n of G.npcs) {
      if (n.inside || n.hidden || n.carried) continue;
      const d = n.pos.distanceTo(P.pos);
      const mk = mm.get(n);
      const isTarget = (active && n.target === active.id && n.alive) || mk?.cls === 'tgt';
      const showGiver = mk?.cls === 'giver' && (d < 45 || P.instinct) && !isTarget;
      const showSus = n.alive && (n.sus > 0.04 || n.state === 'combat' || n.state === 'confront') && d < 60;
      const showInst = P.instinct && d < 70;
      const showTgt = isTarget && (d < 40 || P.instinct);
      if (!showSus && !showInst && !showTgt && !showGiver) continue;
      v.copy(n.pos); v.y += (n.alive ? 2.15 : 0.5) * n.h.height;
      v.project(cam);
      if (v.z > 1 || Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1) continue;
      const x = (v.x * 0.5 + 0.5) * w, y = (-v.y * 0.5 + 0.5) * h;
      if (showGiver) { const m = get(); m.className = 'giver'; m.textContent = '!'; m.style.left = x + 'px'; m.style.top = y - (showSus ? 30 : 0) + 'px'; }
      if (showTgt) { const m = get(); m.className = 'tgt'; m.textContent = 'TARGET'; m.style.left = x + 'px'; m.style.top = y - (showSus ? 30 : 0) + 'px'; }
      if (showSus) {
        const m = get(); m.className = 'mark'; m.style.left = x + 'px'; m.style.top = y + 'px';
        const hostile = n.state === 'combat';
        const col = hostile ? '#ff4a30' : n.sus >= 1 || n.state === 'confront' ? '#ffb030' : '#f4ecd8';
        const fill = hostile ? 1 : n.sus;
        m.innerHTML = `<svg viewBox="0 0 30 30"><path d="M3 15 Q15 4 27 15 Q15 26 3 15Z" fill="rgba(0,0,0,.5)" stroke="${col}" stroke-width="1.5"/><clipPath id="c${n.id}"><rect x="0" y="${30 - fill * 30}" width="30" height="30"/></clipPath><path d="M3 15 Q15 4 27 15 Q15 26 3 15Z" fill="${col}" clip-path="url(#c${n.id})" opacity=".85"/><circle cx="15" cy="15" r="3.5" fill="#000"/></svg>`;
      } else if (showInst && !showTgt) {
        const m = get(); m.className = 'inst ' + (!n.alive ? 'ko' : n.role === 'law' ? 'law' : n.role === 'gang' || n.role === 'guard' ? 'gang' : '');
        m.innerHTML = ''; m.style.left = x + 'px'; m.style.top = y + 'px';
      }
    }
    for (let i = used; i < this.markPool.length; i++) this.markPool[i].style.display = 'none';
  }

  drawMinimap() {
    const g = this.mmx, S = 420, P = G.player;
    const scale = P.driving ? 0.8 : P.mounted ? 1.3 : 2.2; // px per meter (canvas px)
    g.save();
    g.clearRect(0, 0, S, S);
    g.translate(S / 2, S / 2);
    g.rotate(P.camYaw + Math.PI);
    const k = this.mapK;
    const [mx, my] = this.w2m(P.pos.x, P.pos.z);
    g.scale(scale / k, scale / k);
    g.drawImage(this.mapImg, -mx, -my);
    g.restore();
    const toS = (x, z) => {
      const dx = (x - P.pos.x) * scale, dz = (z - P.pos.z) * scale;
      const a = P.camYaw + Math.PI;
      return [S / 2 + dx * Math.cos(a) - dz * Math.sin(a), S / 2 + dx * Math.sin(a) + dz * Math.cos(a)];
    };
    // zones
    g.save();
    for (const z of ZONES) {
      g.strokeStyle = z.type === 'hostile' ? 'rgba(255,90,60,.8)' : 'rgba(255,200,80,.7)'; g.lineWidth = 2; g.setLineDash([6, 4]);
      g.beginPath();
      if (z.rect) { const [a, b, c, d] = z.rect; const pts = [toS(a, b), toS(c, b), toS(c, d), toS(a, d)]; g.moveTo(...pts[0]); pts.slice(1).forEach((p) => g.lineTo(...p)); g.closePath(); }
      else { const [x, z2, r] = z.circle; const [sx, sy] = toS(x, z2); g.arc(sx, sy, r * scale, 0, 7); }
      g.stroke();
    }
    g.restore();
    // npcs
    const active = G.contracts.active;
    for (const n of G.npcs) {
      if (n.inside || n.hidden) continue;
      const d = n.pos.distanceTo(P.pos);
      if (d > 95) continue;
      const [x, y] = toS(n.pos.x, n.pos.z);
      const tgt = active && n.target === active.id;
      if (!tgt && !P.instinct && n.state !== 'combat' && n.sus < 0.3) { g.fillStyle = 'rgba(240,230,210,.55)'; g.fillRect(x - 2, y - 2, 4, 4); continue; }
      g.fillStyle = tgt ? '#ff3a20' : n.state === 'combat' ? '#ff6040' : !n.alive ? '#6ab0ff' : n.role === 'law' ? '#ffd060' : n.armed ? '#ff9a60' : '#f0e8d8';
      g.beginPath(); g.arc(x, y, tgt ? 6 : 4, 0, 7); g.fill();
    }
    // cars: your own in gold, police in blue
    for (const c of G.cars || []) {
      if (c === P.driving || c.dist > 220) continue;
      if (!(c.owned || (c.kind === 'police' && c.driver === 'ai'))) continue;
      const [x, y] = toS(c.pos.x, c.pos.z);
      g.fillStyle = c.owned ? '#d8b46a' : c.siren && Math.floor(G.t * 4) % 2 ? '#ff3030' : '#4a7aff';
      g.fillRect(x - 4, y - 4, 8, 8);
    }
    // story givers and mission targets
    for (const o of G.missions?.marks() || []) {
      if (!o.n || o.n.inside) continue;
      const [x, y] = toS(o.n.pos.x, o.n.pos.z);
      if (Math.hypot(x - S / 2, y - S / 2) > 200) continue;
      if (o.cls === 'giver') { g.fillStyle = '#ffd24a'; g.font = 'bold 22px Oswald'; g.textAlign = 'center'; g.fillText('!', x, y + 8); }
      else { g.fillStyle = '#ff3a20'; g.beginPath(); g.arc(x, y, 6, 0, 7); g.fill(); }
    }
    if (G.horse && !P.mounted) { const [x, y] = toS(G.horse.pos.x, G.horse.pos.z); g.fillStyle = '#e9dfc8'; g.font = '20px serif'; g.textAlign = 'center'; g.fillText('♞', x, y + 7); }
    if (this.waypoint) { let [x, y] = toS(this.waypoint.x, this.waypoint.z); const dx = x - S / 2, dy = y - S / 2, dl = Math.hypot(dx, dy); if (dl > 190) { x = S / 2 + (dx / dl) * 190; y = S / 2 + (dy / dl) * 190; } g.fillStyle = '#d8b46a'; g.save(); g.translate(x, y); g.rotate(Math.PI / 4); g.fillRect(-7, -7, 14, 14); g.restore(); }
    // player arrow
    g.save(); g.translate(S / 2, S / 2); g.rotate(-(P.yaw - P.camYaw));
    g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, -14); g.lineTo(9, 10); g.lineTo(0, 5); g.lineTo(-9, 10); g.closePath(); g.fill(); g.stroke();
    g.restore();
    // north marker
    const [nx, ny] = toS(P.pos.x, P.pos.z - 1000);
    const dx = nx - S / 2, dy = ny - S / 2, dl = Math.hypot(dx, dy);
    g.fillStyle = '#d8b46a'; g.font = 'bold 24px Oswald, sans-serif'; g.textAlign = 'center';
    g.fillText('N', S / 2 + (dx / dl) * 186, S / 2 + (dy / dl) * 186 + 8);
  }

  // ---------- full map ----------
  openMap() {
    const c = $('#map canvas'), g = c.getContext('2d'), S = c.width;
    g.drawImage(this.mapImg, 0, 0, S, S);
    const toM = (x, z) => this.w2m(x, z, S);
    g.textAlign = 'center';
    for (const p of Object.values(PLACES)) {
      const [x, y] = toM(p.x, p.z);
      g.font = '18px Oswald, sans-serif'; g.fillStyle = 'rgba(20,14,8,.9)'; g.fillText(p.name, x, y - 10);
    }
    g.font = 'bold 34px Oswald, sans-serif'; g.fillStyle = 'rgba(240,236,228,.85)';
    { const [x, y] = toM(2900, -900); g.fillText('PORT MERIDIAN', x, y); const [vx, vy] = toM(0, -960); g.fillStyle = 'rgba(30,20,10,.75)'; g.fillText('SAN YSIDRO VALLEY', vx, vy); }
    for (const p of Object.values(CITY_PLACES)) {
      const [x, y] = toM(p.x, p.z);
      g.font = '16px Oswald, sans-serif'; g.fillStyle = '#fff'; g.strokeStyle = 'rgba(0,0,0,.8)'; g.lineWidth = 3;
      g.strokeText(p.name, x, y - 8); g.fillText(p.name, x, y - 8);
      g.fillStyle = '#d8b46a'; g.beginPath(); g.arc(x, y, 3.5, 0, 7); g.fill();
    }
    // mission givers and boards
    for (const o of G.missions?.marks() || []) {
      if (o.cls !== 'giver' || !o.n) continue;
      const [x, y] = toM(o.n.pos.x, o.n.pos.z);
      g.fillStyle = '#ffd24a'; g.font = 'bold 22px Oswald'; g.strokeStyle = '#000'; g.lineWidth = 3; g.strokeText('!', x, y); g.fillText('!', x, y);
    }
    if (G.vehicles?.mine) { const c = G.vehicles.mine; const [x, y] = toM(c.pos.x, c.pos.z); g.fillStyle = '#d8b46a'; g.strokeStyle = '#000'; g.lineWidth = 2; g.fillRect(x - 6, y - 4, 12, 8); g.strokeRect(x - 6, y - 4, 12, 8); }
    for (const z of ZONES) {
      g.strokeStyle = z.type === 'hostile' ? 'rgba(200,40,20,.9)' : 'rgba(200,140,20,.9)'; g.lineWidth = 3; g.setLineDash([10, 6]);
      g.beginPath();
      if (z.rect) { const [a, b] = toM(z.rect[0], z.rect[1]), [c2, d] = toM(z.rect[2], z.rect[3]); g.rect(a, b, c2 - a, d - b); } else { const [x, y] = toM(z.circle[0], z.circle[1]); g.arc(x, y, (z.circle[2] / (MAP.half * 2)) * S, 0, 7); }
      g.stroke(); g.setLineDash([]);
    }
    for (const ct of CONTRACTS) {
      if (G.contracts.done[ct.id]) continue;
      const [x, y] = toM(ct.at.x, ct.at.z);
      g.fillStyle = G.contracts.active?.id === ct.id ? '#b01a10' : 'rgba(120,20,10,.75)';
      g.beginPath(); g.arc(x, y, 14, 0, 7); g.fill();
      g.fillStyle = '#f4e8d0'; g.font = 'bold 16px Oswald'; g.fillText('✕', x, y + 6);
    }
    const P = G.player;
    const [px, py] = toM(P.pos.x, P.pos.z);
    g.save(); g.translate(px, py); g.rotate(-P.yaw + Math.PI);
    g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(0, -18); g.lineTo(12, 13); g.lineTo(0, 6); g.lineTo(-12, 13); g.closePath(); g.fill(); g.stroke(); g.restore();
    if (this.waypoint) { const [x, y] = toM(this.waypoint.x, this.waypoint.z); g.fillStyle = '#d8b46a'; g.strokeStyle = '#000'; g.save(); g.translate(x, y); g.rotate(Math.PI / 4); g.fillRect(-10, -10, 20, 20); g.strokeRect(-10, -10, 20, 20); g.restore(); }
    if (G.horse) { const [x, y] = toM(G.horse.pos.x, G.horse.pos.z); g.fillStyle = '#2a1a0a'; g.font = '30px serif'; g.fillText('♞', x, y + 10); }
    $('#map').classList.remove('hidden');
  }
  mapClick(e) {
    const c = e.target, r = c.getBoundingClientRect();
    const x = MAP.cx - MAP.half + ((e.clientX - r.left) / r.width) * MAP.half * 2, z = MAP.cz - MAP.half + ((e.clientY - r.top) / r.height) * MAP.half * 2;
    this.waypoint = { x, z, label: 'Waypoint' };
    this.openMap();
  }

  openLedger() {
    if (G.missions) { G.missions.openJournal(); return; }
    const box = $('#ledger .contracts');
    box.innerHTML = '';
    for (const c of CONTRACTS) {
      const d = document.createElement('div');
      const done = G.contracts.done[c.id], active = G.contracts.active?.id === c.id;
      d.className = 'contract' + (done ? ' done' : '') + (active ? ' active' : '');
      d.innerHTML = `${done ? '<div class="stamp">PAID</div>' : ''}<canvas class="portrait" width="70" height="86"></canvas><h3>${c.title}</h3><div class="who">${c.target} · ${c.place}</div><p>${c.brief}</p><div class="meta">Fee $${c.pay}</div><p style="font-size:14px;color:#bfb196">${c.intel.map((i) => '• ' + i).join('<br>')}</p>`;
      if (!done) d.addEventListener('click', () => { G.contracts.activate(c.id); this.openLedger(); });
      box.appendChild(d);
      this.drawPortrait(d.querySelector('canvas'), c);
    }
    $('#ledger').classList.remove('hidden');
  }
  drawPortrait(cv, c) {
    // a sketched wanted-poster silhouette
    const g = cv.getContext('2d');
    g.fillStyle = '#d8c8a0'; g.fillRect(0, 0, 70, 86);
    g.fillStyle = 'rgba(60,40,20,.15)'; for (let i = 0; i < 40; i++) g.fillRect(Math.random() * 70, Math.random() * 86, 2, 2);
    g.fillStyle = '#3a2a1a';
    g.beginPath(); g.ellipse(35, 40, 13, 16, 0, 0, 7); g.fill();
    g.beginPath(); g.moveTo(8, 86); g.quadraticCurveTo(35, 52, 62, 86); g.fill();
    const hat = { brennick: 'stet', vane: 'stet', mercer: 'stet', pike: 'flat' }[c.id];
    g.fillRect(14, 25, 42, 4);
    if (hat === 'stet') g.fillRect(23, 13, 24, 13); else g.fillRect(25, 17, 20, 9);
    g.fillStyle = '#8a1a10'; g.font = 'bold 9px Oswald'; g.textAlign = 'center'; g.fillText('WANTED', 35, 9);
  }

  openShop(kind) {
    const defs = {
      store: { title: 'Dawson\'s General Store', sub: 'Groceries, hardware & ammunition', items: [['9mm rounds ×12', 4, () => (G.player.reserve += 12)], ['Painkillers', 8, () => G.tonics++], [`Sell deer hides (×${G.pelts})`, -9 * G.pelts, () => (G.pelts = 0)]] },
      doctor: { title: 'Halloway Urgent Care', sub: 'No questions asked, cash only', items: [['Oleander extract (poison)', 25, () => G.poison++], ['Painkillers', 10, () => G.tonics++]] },
      gunsmith: { title: 'Grant & Son Guns & Ammo', sub: 'Background checks pending', items: [['9mm rounds ×24', 7, () => (G.player.reserve += 24)], ['9mm rounds ×60', 15, () => (G.player.reserve += 60)]] },
    };
    const d = defs[kind];
    $('#shop h2').textContent = d.title; $('#shop .sub').textContent = d.sub;
    const box = $('#shop .items'); box.innerHTML = '';
    for (const [name, price, fn] of d.items) {
      if (price === 0) continue;
      const it = document.createElement('div'); it.className = 'item';
      it.innerHTML = `<span>${name}</span><span>${price < 0 ? '+$' + -price : '$' + price}</span>`;
      it.addEventListener('click', () => {
        if (price > G.money) { this.toast('Shop', 'Not enough money.'); return; }
        G.money -= price; fn(); G.audio?.coins(); this.openShop(kind);
      });
      box.appendChild(it);
    }
    $('#shop').classList.remove('hidden');
  }
  showRating(c, rank, rows) {
    $('#rating h2').textContent = c.title;
    $('#rating .rank').textContent = rank;
    $('#rating table').innerHTML = rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('');
    $('#rating').classList.remove('hidden');
    G.openPanel();
  }
  closePanels() {
    for (const id of ['#ledger', '#map', '#shop', '#rating', '#pause', '#board']) $(id)?.classList.add('hidden');
    G.closePanel();
  }
  anyPanel() { return ['#ledger', '#map', '#shop', '#rating', '#pause', '#board'].some((id) => $(id) && !$(id).classList.contains('hidden')); }
}
