// Hand-placed set pieces the story and side jobs happen around: Rosie's Diner
// on Highway 9, the hotel gala forecourt, the harbour crane, the precinct yard,
// Club Velvet's alley, the stage under Meridian Tower, and the bounty boards.
// Everything here is small and permanent (a few dozen meshes and colliders).
import * as THREE from 'three';
import { heightAt } from './terrain.js';
import { CITY } from './layout.js';
import { addBox } from './colliders.js';
import { makeSign } from './city.js';
import { SPOTS } from './settlements.js';

// Positions the missions use. City scenes sit on CITY.y.
export const SCENES = {
  diner: { x: 1640, z: 60, door: { x: 1636, z: 61.5, rot: Math.PI }, booth: { x: 1647, z: 57.5, rot: Math.PI } },
  gala: { bar: { x: 2846, z: -256.4 }, sip: { x: 2846, z: -254.6, rot: Math.PI }, centre: { x: 2828, z: -251 }, gateW: { x: 2798, z: -244, rot: 0 }, gateE: { x: 2860, z: -244, rot: 0 }, zone: [2784, -262, 2874, -244.5] },
  docks: { crane: { x: 3660, z: -356 }, under: { x: 3660, z: -356.5, rot: 0 }, office: { x: 3640, z: -372 }, quay: { x: 3655, z: -340 }, zone: [3606, -398, 3684, -318] },
  precinct: { car: { x: 2732, z: 226 }, carDoor: { x: 2728.6, z: 226 }, yard: { x: 2700, z: 216 }, gate: { x: 2706, z: 241, rot: 0 }, zone: [2660, 200, 2758, 239], board: { x: 2706, z: 140.6, rot: Math.PI } },
  club: { door: { x: 3233.5, z: 342, rot: -Math.PI / 2 }, alley: { x: 3220, z: 355 }, front: { x: 3200, z: 270 }, zoneA: [3200, 350.2, 3240, 360], zoneB: [3226.2, 300, 3240, 360], board: { x: 3237.5, z: 288, rot: Math.PI / 2 } },
  park: { bench: { x: 2829, z: 300, rot: 0 } },
  tower: { podium: { x: 2949, z: -15, rot: 0 }, stage: { x: 2949, z: -12 }, wings: [{ x: 2934, z: -8 }, { x: 2964, z: -8 }], zone: [2900, -25.5, 2998, -2] },
  safehouse: { door: { x: 2317, z: -432 } },
};

const mats = {};
function mat(color, opts = {}) {
  const k = color + JSON.stringify(opts);
  return mats[k] || (mats[k] = new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...opts }));
}
function box(g, w, h, d, color, x, y, z, opts = {}) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color, opts.mat));
  m.position.set(x, y + h / 2, z);
  if (opts.rot) m.rotation.y = opts.rot;
  m.castShadow = opts.shadow !== false; m.receiveShadow = true;
  g.add(m);
  if (opts.collide) addBox(x - w / 2, z - d / 2, x + w / 2, z + d / 2, { top: y + h, h, occlude: opts.occlude ?? h > 1.6 });
  return m;
}
function cyl(g, r, h, color, x, y, z, opts = {}) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, opts.r2 ?? r, h, opts.seg || 12), mat(color, opts.mat));
  m.position.set(x, y + h / 2, z); m.castShadow = true; m.receiveShadow = true; g.add(m);
  return m;
}
function sign(g, text, x, y, z, rot, o) {
  const s = makeSign(text, o); s.position.set(x, y, z); s.rotation.y = rot; g.add(s); return s;
}

// ---------------------------------------------------------------------------
// Bounty boards: a cork panel whose posters are redrawn from live bounty data.
export class Board {
  constructor(g, { x, z, rot, title, y }) {
    this.pos = new THREE.Vector3(x, y, z);
    this.title = title;
    const root = new THREE.Group(); root.position.set(x, y, z); root.rotation.y = rot; g.add(root);
    box(root, 0.14, 2.6, 0.14, 0x3a3028, -1.25, 0, 0); box(root, 0.14, 2.6, 0.14, 0x3a3028, 1.25, 0, 0);
    box(root, 2.7, 0.16, 0.3, 0x2a2420, 0, 2.62, 0);
    this.canvas = document.createElement('canvas'); this.canvas.width = 512; this.canvas.height = 340;
    this.tex = new THREE.CanvasTexture(this.canvas); this.tex.colorSpace = THREE.SRGBColorSpace;
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.6), new THREE.MeshStandardMaterial({ map: this.tex, roughness: 0.9 }));
    panel.position.set(0, 1.75, 0.08); root.add(panel);
    const back = box(root, 2.5, 1.7, 0.1, 0x5a4634, 0, 0.9, 0); back.castShadow = true;
    addBox(x - 1.3, z - 1.3, x + 1.3, z + 1.3, { top: y + 2.7, h: 2.7, occlude: false });
    this.draw([]);
  }
  draw(posters) {
    const c = this.canvas.getContext('2d');
    c.fillStyle = '#8a6a48'; c.fillRect(0, 0, 512, 340);
    for (let i = 0; i < 900; i++) { c.fillStyle = `rgba(${60 + Math.random() * 40},${40 + Math.random() * 30},20,.35)`; c.fillRect(Math.random() * 512, Math.random() * 340, 2, 2); }
    c.fillStyle = '#111'; c.fillRect(0, 0, 512, 44);
    c.fillStyle = '#f2f2f0'; c.font = '600 28px Oswald, sans-serif'; c.textAlign = 'center'; c.fillText(this.title.toUpperCase(), 256, 32);
    posters.slice(0, 3).forEach((p, i) => {
      const x = 22 + i * 164, y = 60, w = 140, h = 260;
      c.save(); c.translate(x + w / 2, y + h / 2); c.rotate((i - 1) * 0.04); c.translate(-w / 2, -h / 2);
      c.fillStyle = p.taken ? '#bdb5a5' : '#efe8d8'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#b0201a'; c.font = '700 22px Oswald, sans-serif'; c.fillText('WANTED', w / 2, 30);
      c.fillStyle = '#2a2420'; c.beginPath(); c.ellipse(w / 2, 92, 26, 32, 0, 0, 7); c.fill();
      c.beginPath(); c.moveTo(18, 168); c.quadraticCurveTo(w / 2, 108, w - 18, 168); c.fill();
      c.font = '600 15px Oswald, sans-serif'; c.fillText(p.name.length > 16 ? p.name.slice(0, 15) + '…' : p.name, w / 2, 194);
      c.font = '12px Helvetica, Arial'; c.fillText(p.crime, w / 2, 214);
      c.fillStyle = '#b0201a'; c.font = '700 20px Oswald, sans-serif'; c.fillText('$' + p.reward, w / 2, 244);
      if (p.taken) { c.strokeStyle = '#b0201a'; c.lineWidth = 6; c.beginPath(); c.moveTo(8, 8); c.lineTo(w - 8, h - 8); c.moveTo(w - 8, 8); c.lineTo(8, h - 8); c.stroke(); }
      c.restore();
    });
    this.tex.needsUpdate = true;
  }
}

// A few warm scene lights (fixed count so shaders never recompile); they fade
// in at night and only while the player is close enough to see them.
const LIGHTS = [];
function sceneLight(g, x, y, z, color, intensity, range) {
  const l = new THREE.PointLight(color, 0, range, 1.6);
  l.position.set(x, y, z); g.add(l);
  LIGHTS.push({ l, intensity });
}
export function updateLandmarkLights(nightF, px, pz) {
  for (const o of LIGHTS) {
    const d = Math.hypot(o.l.position.x - px, o.l.position.z - pz);
    o.l.intensity = o.intensity * Math.max(0.15, nightF) * Math.max(0, Math.min(1, (260 - d) / 80));
  }
}

export function buildLandmarks(scene) {
  const g = new THREE.Group(); g.name = 'landmarks'; scene.add(g);
  const Y = CITY.y;
  const boards = {};
  sceneLight(g, 2829, Y + 7, -250, 0xffd6a0, 140, 45);   // gala forecourt
  sceneLight(g, 2949, Y + 9, -8, 0xfff0e0, 170, 45);    // pipeline stage
  sceneLight(g, 1640, heightAt(1640, 60) + 6, 56, 0xffc890, 80, 32); // diner lot

  // ---- Rosie's Diner, Highway 9 ----
  {
    const { x, z } = SCENES.diner; const y = heightAt(x, z + 12) - 0.1;
    box(g, 40, 0.25, 34, 0x3a3a3c, x, y - 0.05, z + 2, { shadow: false }); // lot
    box(g, 28, 4.2, 14, 0xd9d4c8, x, y, z + 13, { collide: true });
    box(g, 28.6, 0.7, 14.6, 0xb03028, x, y + 4.2, z + 13);
    box(g, 26, 1.6, 0.1, 0x1a2a34, x, y + 1.4, z + 5.95, { mat: { emissive: 0xffd9a0, emissiveIntensity: 0.25, roughness: 0.2 } }); // windows
    box(g, 2, 2.4, 0.12, 0x6a3a28, x - 4, y, z + 5.95);
    box(g, 28, 0.2, 3, 0xb03028, x, y + 3.2, z + 4.6);
    for (const dx of [-11, -5, 3, 9]) { cyl(g, 0.6, 0.06, 0xe8e2d8, x + dx, y + 0.92, z + 1.5); cyl(g, 0.06, 0.92, 0x888888, x + dx, y, z + 1.5); }
    cyl(g, 0.18, 9, 0x555555, x + 17, y, z - 3);
    sign(g, "ROSIE'S DINER", x + 17, y + 9.6, z - 3, Math.PI, { w: 7, h: 1.8, bg: '#1a0d0d', fg: '#ff5a48', glow: true });
    sign(g, 'OPEN 24 HRS · COFFEE · PIE', x + 17, y + 8.2, z - 3, Math.PI, { w: 7, h: 0.9, bg: '#111', fg: '#f2e6c8', glow: true });
    sign(g, "ROSIE'S", x, y + 5.2, z + 5.6, Math.PI, { w: 8, h: 1.4, bg: '#b03028', fg: '#fff3e0', glow: true });
    // parked pickup and a sedan
    box(g, 2, 1.2, 4.6, 0x4a5a6a, x - 14, y + 0.3, z - 4, { collide: true }); box(g, 1.9, 0.8, 2.2, 0x4a5a6a, x - 14, y + 1.5, z - 4.6);
    box(g, 1.9, 1.0, 4.4, 0x8a2a22, x - 8, y + 0.3, z - 6, { collide: true }); box(g, 1.8, 0.7, 2.4, 0x8a2a22, x - 8, y + 1.3, z - 6);
  }

  // ---- Grand Meridian gala forecourt ----
  {
    const G2 = SCENES.gala;
    box(g, 4, 0.03, 18, 0x8a1010, 2829, Y, -253, { shadow: false }); // red carpet
    box(g, 5, 1.1, 1.2, 0x2a1a14, G2.bar.x, Y, G2.bar.z, { collide: true });
    box(g, 5.2, 0.08, 1.4, 0xe8e4dc, G2.bar.x, Y + 1.1, G2.bar.z);
    for (let i = 0; i < 4; i++) for (let k = 0; k <= i; k++) cyl(g, 0.07, 0.16, 0xf0e0a0, G2.bar.x - 0.3 * i + 0.6 * k - 0.6 + 0.6, Y + 1.18 + (3 - i) * 0.16, G2.bar.z, { mat: { roughness: 0.1, transparent: true, opacity: 0.8 } });
    for (const [tx, tz] of [[2808, -250], [2816, -256], [2838, -249], [2856, -250], [2866, -256]]) { cyl(g, 0.5, 0.05, 0xf4f0e8, tx, Y + 1.05, tz); cyl(g, 0.05, 1.05, 0x222222, tx, Y, tz); }
    for (const px of [2790, 2810, 2848, 2868]) { cyl(g, 0.08, 4.5, 0x222222, px, Y, -244); }
    // string lights
    const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.09, 6, 4), new THREE.MeshStandardMaterial({ color: 0xffe0a0, emissive: 0xffd080, emissiveIntensity: 2 }), 40);
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < 40; i++) { const t = i / 39; m4.makeTranslation(2790 + t * 78, Y + 4.3 - Math.sin(t * Math.PI * 3) * 0.4, -244); bulbs.setMatrixAt(i, m4); }
    g.add(bulbs);
    sign(g, 'GRAND MERIDIAN', 2829, Y + 6.5, -253.9, 0, { w: 14, h: 1.8, bg: '#14110c', fg: '#e8c878', glow: true });
    sign(g, 'CASTELLAN FOUNDATION GALA', 2829, Y + 5.3, -253.9, 0, { w: 10, h: 0.8, bg: '#14110c', fg: '#f4f0e8', glow: true });
    // velvet ropes along the street edge, leaving the carpet open
    for (const [a, b] of [[2786, 2825], [2833, 2872]]) box(g, b - a, 0.9, 0.12, 0x6a0a10, (a + b) / 2, Y, -244.2, { collide: true, occlude: false });
  }

  // ---- Harbour crane and containers ----
  {
    const D = SCENES.docks; const { x, z } = D.crane;
    for (const [dx, dz] of [[-5, -5], [5, -5], [-5, 5], [5, 5]]) box(g, 0.8, 26, 0.8, 0xd8a020, x + dx, Y, z + dz, { collide: true });
    box(g, 11, 1.6, 11, 0xd8a020, x, Y + 26, z);
    box(g, 2, 1.4, 34, 0xd8a020, x, Y + 27.6, z - 6);
    box(g, 4, 3, 4, 0x2a3036, x, Y + 29, z + 6);
    const load = box(g, 2.6, 2.6, 6.2, 0x2a5a8a, x, Y + 17, z - 0.5);
    load.name = 'craneLoad';
    cyl(g, 0.05, 8, 0x111111, x, Y + 19.6, z - 0.5);
    const cols = [0x8a2a22, 0x2a5a8a, 0x3a6a3a, 0xa86a2a, 0x5a5a62];
    for (let i = 0; i < 14; i++) {
      const cx = 3628 + (i % 4) * 7, cz = -392 + Math.floor(i / 4) * 9 + (i % 2) * 0.6;
      if (Math.abs(cx - x) < 9 && Math.abs(cz - z) < 9) continue;
      const h = (i * 7) % 3 === 0 ? 5.2 : 2.6;
      box(g, 2.5, h, 6.2, cols[i % 5], cx, Y, cz, { collide: true });
    }
    box(g, 8, 3.2, 5, 0xc8c8c0, D.office.x, Y, D.office.z - 4, { collide: true });
    sign(g, 'ROOK MARITIME', D.office.x, Y + 2.8, D.office.z - 1.45, 0, { w: 5, h: 0.8, bg: '#123', fg: '#fff' });
    for (let i = 0; i < 9; i++) cyl(g, 0.3, 0.7, 0x222222, 3684, Y, -398 + i * 10); // bollards
  }

  // ---- Precinct motor pool ----
  {
    const P2 = SCENES.precinct;
    const fence = (x0, z0, x1, z1) => box(g, Math.max(0.15, x1 - x0), 2.4, Math.max(0.15, z1 - z0), 0x6a6e72, (x0 + x1) / 2, Y, (z0 + z1) / 2, { collide: true, occlude: false, mat: { transparent: true, opacity: 0.55, metalness: 0.6 } });
    fence(2659, 239, 2700, 239.15); fence(2712, 239, 2759, 239.15);
    fence(2659, 199, 2659.15, 239); fence(2759, 199, 2759.15, 239);
    box(g, 2, 1.0, 4.6, 0xf2f2f2, P2.car.x, Y + 0.3, P2.car.z, { collide: true });
    box(g, 1.9, 0.75, 2.4, 0x111820, P2.car.x, Y + 1.3, P2.car.z + 0.2);
    box(g, 1.2, 0.15, 0.3, 0xd02020, P2.car.x, Y + 2.05, P2.car.z + 0.2, { mat: { emissive: 0xff2020, emissiveIntensity: 1.2 } });
    box(g, 2.02, 0.35, 2.0, 0x1a2a6a, P2.car.x, Y + 0.85, P2.car.z - 0.2);
    for (let i = 0; i < 3; i++) { box(g, 2, 1.0, 4.6, 0xf2f2f2, 2680 + i * 8, Y + 0.3, 228, { collide: true }); box(g, 1.9, 0.75, 2.4, 0x111820, 2680 + i * 8, Y + 1.3, 228.2); }
    sign(g, 'PORT MERIDIAN POLICE', 2709, Y + 12, 199.2, 0, { w: 16, h: 1.6, bg: '#101826', fg: '#e8eef8', glow: true });
    sign(g, 'PORT MERIDIAN POLICE DEPARTMENT', 2709, Y + 12, 147.8, Math.PI, { w: 18, h: 1.6, bg: '#101826', fg: '#e8eef8', glow: true });
  }

  // ---- Club Velvet ----
  {
    sign(g, 'VELVET', 3189, Y + 8.5, 277.8, Math.PI, { w: 10, h: 2.4, bg: '#0a0408', fg: '#ff3a8a', glow: true, font: 'Georgia' });
    box(g, 2.2, 2.6, 0.2, 0x2a0a14, 3189, Y, 277.9);
    box(g, 0.2, 2.4, 1.6, 0x3a3a40, 3226.3, Y, SCENES.club.door.z); // back door
    sign(g, 'STAFF ONLY', 3226.45, Y + 2.8, SCENES.club.door.z, Math.PI / 2, { w: 1.6, h: 0.4, bg: '#600', fg: '#fff' });
    for (let i = 0; i < 4; i++) box(g, 1.2, 1.4, 1.2, 0x2a4a2a, 3236, Y, 312 + i * 3, { collide: true }); // dumpsters
  }

  // ---- Meridian Tower plaza stage ----
  {
    const T = SCENES.tower; const { x, z } = T.stage;
    box(g, 12, 0.06, 5, 0x1a1a1e, x, Y, z - 1, { collide: false });
    box(g, 1.2, 1.25, 0.6, 0x2a2a30, T.podium.x, Y, T.podium.z + 0.9, { collide: true, occlude: false });
    for (const dx of [-6.5, 6.5]) box(g, 0.3, 7, 0.3, 0x333333, x + dx, Y, T.podium.z);
    const truss = box(g, 13.3, 0.4, 0.4, 0x333333, x, Y + 7, T.podium.z);
    truss.name = 'truss';
    for (let i = -2; i <= 2; i++) cyl(g, 0.25, 0.5, 0x111111, x + i * 2.4, Y + 6.5, T.podium.z, { mat: { emissive: 0xfff2d0, emissiveIntensity: 0.6 } });
    sign(g, 'CASTELLAN · BUILDING TOMORROW', x, Y + 4.2, z - 3.7, 0, { w: 11, h: 1.8, bg: '#0c1420', fg: '#f4f4f4', glow: true });
    for (const dx of [-14, -8, 8, 14]) { cyl(g, 0.5, 0.05, 0xf4f0e8, x + dx, Y + 1.05, z + 6); cyl(g, 0.05, 1.05, 0x222222, x + dx, Y, z + 6); }
  }

  // ---- Bounty boards ----
  const sh = SPOTS.sheriff || { x: -23, z: -11.4 };
  boards.sheriff = new Board(g, { x: sh.x + 5.5, z: sh.z + 1.2, rot: 0, y: heightAt(sh.x + 5.5, sh.z + 1.2), title: "Sheriff's Notices" });
  boards.police = new Board(g, { ...SCENES.precinct.board, y: Y, title: 'PMPD · Most Wanted' });
  boards.underground = new Board(g, { ...SCENES.club.board, y: Y, title: 'Contracts · No Questions' });
  return { group: g, boards };
}
