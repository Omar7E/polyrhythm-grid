// Cars: procedural sedans, SUVs, vans, taxis and police cruisers, plus the
// player's sports car (a Draco-compressed glTF). Arcade handling, a chase
// camera (see Player.updateCamera), city/highway traffic that follows the
// street grid, and a small pool of pedestrians on the city sidewalks.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { G, groundAt, isDeep } from '../state.js';
import { resolve } from './colliders.js';
import { roadDistAt, inCity, heightAt } from './terrain.js';
import { CITY, HIGHWAY, PLACES, EXT } from './layout.js';
import { cityBlocks, streetLinesX, streetLinesZ, blockRect } from './city.js';
import { NPC } from '../actors/npc.js';
import { clamp, damp, angleDiff, mulberry32 } from '../util.js';

const _a = new THREE.Vector3(), _b = new THREE.Vector3();
const WHEELBASE = 2.7;

// ------------------------------------------------------------ meshes
const KINDS = {
  sedan: { len: 4.6, w: 1.85, bodyH: 0.62, cabH: 0.56, cabLen: 2.3, cabOff: -0.15, top: 38, accel: 9, brake: 22 },
  hatch: { len: 4.0, w: 1.78, bodyH: 0.6, cabH: 0.6, cabLen: 2.1, cabOff: -0.35, top: 34, accel: 8.5, brake: 21 },
  suv: { len: 4.8, w: 1.95, bodyH: 0.82, cabH: 0.66, cabLen: 2.7, cabOff: -0.35, top: 34, accel: 8, brake: 20 },
  van: { len: 5.2, w: 2.0, bodyH: 1.0, cabH: 0.95, cabLen: 3.9, cabOff: -0.5, top: 28, accel: 6, brake: 17 },
  taxi: { len: 4.6, w: 1.85, bodyH: 0.62, cabH: 0.56, cabLen: 2.3, cabOff: -0.15, top: 38, accel: 9, brake: 22, color: 0xe8b818 },
  police: { len: 4.8, w: 1.9, bodyH: 0.64, cabH: 0.56, cabLen: 2.4, cabOff: -0.15, top: 46, accel: 11, brake: 24, color: 0x14161c },
  sports: { len: 4.5, w: 1.95, bodyH: 0.5, cabH: 0.45, cabLen: 2.0, cabOff: 0.1, top: 62, accel: 15, brake: 28, color: 0xa01010 },
};
const PAINTS = [0x1a1c20, 0xd8d8d4, 0x5a6068, 0x223a5e, 0x6a1a1a, 0x2e4a34, 0x8a8a8e, 0x3a2a22, 0xb0a890, 0x0e2236];

const mats = new Map();
function paint(color) {
  if (!mats.has(color)) mats.set(color, new THREE.MeshStandardMaterial({ color, metalness: 0.55, roughness: 0.32 }));
  return mats.get(color);
}
let M = null;
function shared() {
  if (M) return M;
  M = {
    glass: new THREE.MeshStandardMaterial({ color: 0x141a22, metalness: 0.9, roughness: 0.08 }),
    tire: new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.9 }),
    hub: new THREE.MeshStandardMaterial({ color: 0x9a9ca0, metalness: 0.9, roughness: 0.3 }),
    trim: new THREE.MeshStandardMaterial({ color: 0x0c0c0e, roughness: 0.6 }),
    head: new THREE.MeshStandardMaterial({ color: 0xfff6dd, emissive: 0xfff2cc, emissiveIntensity: 0.2 }),
    tail: new THREE.MeshStandardMaterial({ color: 0x5a0808, emissive: 0xff1a10, emissiveIntensity: 0.3 }),
    white: new THREE.MeshStandardMaterial({ color: 0xe8e8e8, metalness: 0.4, roughness: 0.4 }),
    red: new THREE.MeshStandardMaterial({ color: 0x400000, emissive: 0xff0a0a, emissiveIntensity: 0 }),
    blue: new THREE.MeshStandardMaterial({ color: 0x000040, emissive: 0x1a40ff, emissiveIntensity: 0 }),
    taxiSign: new THREE.MeshStandardMaterial({ color: 0xffe070, emissive: 0xffd040, emissiveIntensity: 0.4 }),
    skin: new THREE.MeshStandardMaterial({ color: 0xb07a58, roughness: 0.8 }),
    shirt: new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.9 }),
    wheel: new THREE.CylinderGeometry(0.36, 0.36, 0.26, 18).rotateZ(Math.PI / 2),
    hubG: new THREE.CylinderGeometry(0.2, 0.2, 0.28, 10).rotateZ(Math.PI / 2),
  };
  return M;
}

// A box whose top face is pulled in: gives sloped windscreens and tumblehome.
function taperBox(w, h, l, topW, frontIn, backIn) {
  const g = new THREE.BoxGeometry(w, h, l, 1, 1, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) > 0) {
      p.setX(i, p.getX(i) * topW);
      p.setZ(i, p.getZ(i) > 0 ? p.getZ(i) - frontIn : p.getZ(i) + backIn);
    }
  }
  g.computeVertexNormals();
  return g;
}

function buildProcedural(kind, color) {
  const K = KINDS[kind], S = shared();
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  const pm = paint(color);
  const L = K.len, W = K.w, y0 = 0.32;
  // lower body with a raked nose and tail
  const lower = new THREE.Mesh(taperBox(W, K.bodyH, L, 0.97, kind === 'van' ? 0.05 : 0.35, kind === 'van' ? 0.05 : 0.2), pm);
  lower.position.y = y0 + K.bodyH / 2; body.add(lower);
  // cabin (glass) + roof (paint)
  const cab = new THREE.Mesh(taperBox(W * 0.9, K.cabH, K.cabLen, 0.86, kind === 'van' ? 0.25 : 0.5, kind === 'van' ? 0.02 : 0.32), S.glass);
  cab.position.set(0, y0 + K.bodyH + K.cabH / 2 - 0.02, K.cabOff); body.add(cab);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(W * 0.76, 0.06, K.cabLen - (kind === 'van' ? 0.3 : 0.86)), pm);
  roof.position.set(0, y0 + K.bodyH + K.cabH, K.cabOff - (kind === 'van' ? 0.12 : 0.09)); body.add(roof);
  // pillars: thin paint strips so the glass reads as windows
  for (const sx of [-1, 1]) {
    const pil = new THREE.Mesh(new THREE.BoxGeometry(0.05, K.cabH * 0.9, 0.12), pm);
    pil.position.set(sx * W * 0.41, y0 + K.bodyH + K.cabH / 2, K.cabOff); body.add(pil);
  }
  // bumpers, lights
  for (const sz of [1, -1]) {
    const bump = new THREE.Mesh(new THREE.BoxGeometry(W * 1.01, 0.2, 0.16), S.trim);
    bump.position.set(0, y0 + 0.08, sz * (L / 2 + 0.02)); body.add(bump);
    for (const sx of [-1, 1]) {
      const li = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.12, 0.06), sz > 0 ? S.head : S.tail);
      li.position.set(sx * (W / 2 - 0.3), y0 + K.bodyH * 0.68, sz * (L / 2 - (sz > 0 ? 0.2 : 0.03))); body.add(li);
    }
  }
  // grille
  const gr = new THREE.Mesh(new THREE.BoxGeometry(W * 0.4, 0.14, 0.05), S.trim);
  gr.position.set(0, y0 + K.bodyH * 0.5, L / 2 - 0.05 - (kind === 'van' ? 0 : 0.17)); body.add(gr);
  // wheels
  const wheels = [];
  const wx = W / 2 - 0.12, wz = L / 2 - 0.85;
  for (const [x, z, front] of [[-wx, wz, 1], [wx, wz, 1], [-wx, -wz, 0], [wx, -wz, 0]]) {
    const piv = new THREE.Group(); piv.position.set(x, 0.36, z);
    const spin = new THREE.Group(); piv.add(spin);
    const t = new THREE.Mesh(S.wheel, S.tire); t.castShadow = true; spin.add(t);
    const h = new THREE.Mesh(S.hubG, S.hub); spin.add(h);
    root.add(piv);
    wheels.push({ piv, spin, front: !!front });
  }
  // extras
  let lightbar = null;
  if (kind === 'police') {
    for (const sz of [-0.6, 0.6]) { const d = new THREE.Mesh(new THREE.BoxGeometry(W * 1.005, K.bodyH * 0.5, 1.2), S.white); d.position.set(0, y0 + K.bodyH * 0.55, sz); body.add(d); }
    lightbar = new THREE.Group(); lightbar.position.set(0, y0 + K.bodyH + K.cabH + 0.08, K.cabOff);
    const r = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.1, 0.22), S.red); r.position.x = -0.28; lightbar.add(r);
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.1, 0.22), S.blue); b.position.x = 0.28; lightbar.add(b);
    body.add(lightbar);
  }
  if (kind === 'taxi') {
    const s = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.2, 0.3), S.taxiSign);
    s.position.set(0, y0 + K.bodyH + K.cabH + 0.12, K.cabOff); body.add(s);
  }
  // a driver silhouette for traffic
  const dm = new THREE.Group(), driver = dm;
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.5, 0.26), S.shirt); torso.position.y = 0.25; driver.add(torso);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), S.skin); head.position.y = 0.62; driver.add(head);
  driver.position.set(0.38, y0 + K.bodyH - 0.12, K.cabOff + 0.15);
  body.add(driver);
  body.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return { root, body, wheels, lightbar, dm };
}

// ---- the sports car glTF (Draco). Built once, cloned per use.
let sportsProto = null, sportsPending = null;
export function loadSportsCar() {
  if (sportsPending) return sportsPending;
  const draco = new DRACOLoader();
  draco.setDecoderPath('./draco/');
  const loader = new GLTFLoader();
  loader.setDRACOLoader(draco);
  sportsPending = new Promise((res) => {
    loader.load('./models/ferrari.glb', (gltf) => {
      const s = gltf.scene;
      s.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = true; o.receiveShadow = true;
        const n = o.material?.name || '';
        if (/body/i.test(o.name) || n === 'Body_Color') o.material = new THREE.MeshPhysicalMaterial({ color: 0x8a0a0a, metalness: 1, roughness: 0.45, clearcoat: 1, clearcoatRoughness: 0.03 });
        else if (/glass/i.test(o.name)) o.material = new THREE.MeshPhysicalMaterial({ color: 0x101418, metalness: 0.25, roughness: 0, transmission: 0.0, opacity: 0.85, transparent: true });
      });
      sportsProto = s;
      res(s);
    }, undefined, (e) => { console.warn('sports car failed to load', e); res(null); });
  });
  return sportsPending;
}
function buildSports() {
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  const s = sportsProto.clone(true);
  s.rotation.y = Math.PI; // the model faces -z, ours face +z
  body.add(s);
  const wheels = [];
  for (const nm of ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr']) {
    const w = s.getObjectByName(nm);
    if (!w) continue;
    // steer around a pivot in the model frame, spin the wheel inside it
    const piv = new THREE.Group(); piv.position.copy(w.position);
    w.parent.add(piv); w.position.set(0, 0, 0); piv.add(w);
    wheels.push({ gl: w, piv, front: nm.includes('_f') });
  }
  return { root, body, wheels, lightbar: null, dm: null, gltf: true };
}

// ------------------------------------------------------------ the car
let cid = 0;
export class Car {
  constructor(kind = 'sedan', opts = {}) {
    this.id = cid++;
    this.kind = kind;
    this.K = KINDS[kind];
    this.color = opts.color ?? this.K.color ?? PAINTS[Math.floor(Math.random() * PAINTS.length)];
    const m = kind === 'sports' && sportsProto ? buildSports() : buildProcedural(kind === 'sports' ? 'sedan' : kind, this.color);
    Object.assign(this, m);
    if (kind === 'sports' && !sportsProto) loadSportsCar().then(() => this.upgradeMesh());
    G.scene.add(this.root);
    this.pos = new THREE.Vector3(opts.x || 0, 0, opts.z || 0);
    this.pos.y = heightAt(this.pos.x, this.pos.z);
    this.yaw = opts.yaw || 0; this.speed = 0; this.steer = 0; this.pitch = 0; this.roll = 0;
    this.ctl = { throttle: 0, steer: 0, hand: false };
    this.driver = opts.driver || null; // 'player' | 'ai' | null
    this.owned = !!opts.owned;
    this.name = opts.name || null;
    this.hp = 100; this.wrecked = false;
    this.spin = 0; this.flash = 0; this.siren = !!opts.siren;
    this.stopT = 0; this.honkT = 0;
    this.ai = null;
    this.place();
  }
  upgradeMesh() {
    if (!sportsProto) return;
    G.scene.remove(this.root);
    const m = buildSports();
    Object.assign(this, { root: m.root, body: m.body, wheels: m.wheels, lightbar: null, dm: null, gltf: true });
    G.scene.add(this.root);
    this.place();
  }
  get fwdX() { return Math.sin(this.yaw); }
  get fwdZ() { return Math.cos(this.yaw); }

  // Arcade bicycle model. ctl.throttle in [-1, 1], ctl.steer in [-1, 1] (+ = left).
  physics(dt) {
    const K = this.K, c = this.ctl;
    const offroad = !inCity(this.pos.x, this.pos.z, 4) && roadDistAt(this.pos.x, this.pos.z) > 2;
    const top = this.wrecked ? 6 : K.top * (offroad ? 0.55 : 1);
    if (this.wrecked) c.throttle *= 0.3;
    if (c.throttle > 0) {
      if (this.speed < -0.5) this.speed += K.brake * dt;
      else this.speed += K.accel * c.throttle * dt * (1 - Math.max(0, this.speed) / top);
    } else if (c.throttle < 0) {
      if (this.speed > 0.5) this.speed -= K.brake * -c.throttle * dt;
      else this.speed = Math.max(-9, this.speed + K.accel * 0.7 * c.throttle * dt);
    } else this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), (1.2 + Math.abs(this.speed) * 0.04) * dt);
    if (c.hand) this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), 14 * dt);
    if (offroad) this.speed -= this.speed * 0.4 * dt;
    const maxSteer = 0.6 / (1 + Math.abs(this.speed) / 16);
    this.steer = damp(this.steer, c.steer * maxSteer, 7, dt);
    const slip = c.hand && Math.abs(this.speed) > 6 ? 1.7 : 1;
    this.yaw += (this.speed / WHEELBASE) * Math.tan(this.steer) * dt * slip;
    const px = this.pos.x, pz = this.pos.z;
    this.pos.x += this.fwdX * this.speed * dt;
    this.pos.z += this.fwdZ * this.speed * dt;
    // static collisions: a circle at each axle
    let hit = 0;
    for (const s of [1.25, -1.25]) {
      _a.set(this.pos.x + this.fwdX * s, 0, this.pos.z + this.fwdZ * s);
      _b.copy(_a);
      if (resolve(_a, this.K.w * 0.52)) { this.pos.x += _a.x - _b.x; this.pos.z += _a.z - _b.z; hit = Math.max(hit, Math.hypot(_a.x - _b.x, _a.z - _b.z)); }
    }
    if (hit > 0.01) this.impact(Math.abs(this.speed), null);
    if (isDeep(this.pos.x, this.pos.z)) { this.pos.x = px; this.pos.z = pz; this.speed = 0; }
    this.pos.x = clamp(this.pos.x, EXT.x0 + 60, EXT.x1 - 60); this.pos.z = clamp(this.pos.z, EXT.z0 + 60, EXT.z1 - 60);
    // roll a little into corners
    this.roll = damp(this.roll, -this.steer * Math.min(1, Math.abs(this.speed) / 20) * 0.12, 5, dt);
  }
  impact(v, other) {
    if (v > 3) {
      this.speed *= -0.25;
      if (v > 7) {
        const vol = Math.min(1, v / 25);
        G.audio?.crash(vol);
        if (this.driver === 'player') { G.shake = Math.max(G.shake || 0, vol * 0.9); if (v > 22) G.player.damage((v - 22) * 3); }
        this.hp -= v * 1.2;
        if (this.hp <= 0 && !this.wrecked) { this.wrecked = true; G.fx?.smoke?.(this.pos.clone().setY(this.pos.y + 1.2)); if (this.driver === 'player') G.hud?.toast('Wrecked', 'The engine is shot. Find another car.'); }
      }
    } else this.speed *= 0.5;
  }
  place() {
    const fy = heightAt(this.pos.x + this.fwdX * 1.4, this.pos.z + this.fwdZ * 1.4);
    const ry = heightAt(this.pos.x - this.fwdX * 1.4, this.pos.z - this.fwdZ * 1.4);
    this.pos.y = Math.max(-0.4, (fy + ry) / 2); // cars hug the ground
    this.pitch = Math.atan2(fy - ry, 2.8);
    this.root.position.copy(this.pos);
    this.root.rotation.set(0, 0, 0);
    this.root.rotateY(this.yaw); this.root.rotateX(-this.pitch); this.root.rotateZ(this.roll);
  }
  animate(dt) {
    this.spin += (this.speed * dt) / 0.36;
    for (const w of this.wheels) {
      if (w.gl) { w.gl.rotation.x = -this.spin; if (w.front) w.piv.rotation.y = this.steer; }
      else { w.spin.rotation.x = this.spin; if (w.front) w.piv.rotation.y = this.steer; }
    }
    if (this.lightbar) {
      this.flash += dt;
      const on = this.siren ? Math.floor(this.flash * 6) % 2 : -1;
      this.lightbar.children[0].material.emissiveIntensity = on === 0 ? 3 : 0;
      this.lightbar.children[1].material.emissiveIntensity = on === 1 ? 3 : 0;
    }
  }
  update(dt) {
    if (this.dm) this.dm.visible = this.driver === 'ai';
    if (this.driver === 'player' || Math.abs(this.speed) > 0.01 || this.ctl.throttle) this.physics(dt);
    this.place();
    this.animate(dt);
  }
  dispose() { G.scene.remove(this.root); }
}

// ------------------------------------------------------------ traffic
// City street grid as a graph of junctions; highway as a polyline.
const SX = streetLinesX(), SZ = streetLinesZ();
const NX = cityBlocks().nx - 1, NZ = cityBlocks().nz - 1; // stay off the harbour edge and the outer line
const HW = (() => {
  const pts = HIGHWAY.filter((p) => p[0] <= CITY.x0 + 9);
  const acc = [0];
  for (let i = 1; i < pts.length; i++) acc.push(acc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { pts, acc };
})();
const CITY_ENTRY_J = SZ.findIndex((z) => Math.abs(z - HIGHWAY[HIGHWAY.length - 1][1]) < 2);
const LANE = 2.6, HW_LANE = 3.2;

function node(i, j) { return [SX[i], SZ[j]]; }
function laneOff(dx, dz, off) { return [-dz * off, dx * off]; } // right-hand traffic

// A driver that strings waypoints together junction by junction.
class Route {
  constructor(car, mode, a, b) { this.car = car; this.mode = mode; this.pts = []; this.at = a; this.dir = b; this.extend(); }
  extend() {
    while (this.pts.length < 3) {
      if (this.mode === 'city') {
        const [i, j] = this.at, [di, dj] = this.dir;
        const ni = i + di, nj = j + dj;
        if (di === -1 && i === 0 && j === CITY_ENTRY_J) { // leave the city onto Highway 9, westbound
          this.mode = 'hw'; this.at = HW.pts.length - 1; this.dir = -1; continue;
        }
        const [ax, az] = node(i, j), [bx, bz] = node(ni, nj);
        const [ox, oz] = laneOff(di, dj, LANE);
        this.pts.push([ax + ox + di * 11, az + oz + dj * 11], [bx + ox - di * 11, bz + oz - dj * 11, 1]);
        this.at = [ni, nj];
        // pick the next direction: mostly straight, sometimes turn, never a U-turn
        const opts = [];
        for (const d of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          if (d[0] === -di && d[1] === -dj) continue;
          const ti = ni + d[0], tj = nj + d[1];
          const exitWest = d[0] === -1 && ni === 0 && nj === CITY_ENTRY_J;
          if (!exitWest && (ti < 0 || ti > NX || tj < 0 || tj > NZ)) continue;
          opts.push(d, ...(d[0] === di && d[1] === dj ? [d, d] : []));
        }
        this.dir = opts.length ? opts[Math.floor(Math.random() * opts.length)] : [-di, -dj];
      } else {
        const k = this.at, nk = k + this.dir;
        if (nk < 0) { this.pts.push(null); return; } // end of the line: despawn
        if (nk >= HW.pts.length) { // into the city on Meridian Avenue
          this.mode = 'city'; this.at = [0, CITY_ENTRY_J]; this.dir = [1, 0]; continue;
        }
        const [x0, z0] = HW.pts[k], [x1, z1] = HW.pts[nk];
        let dx = x1 - x0, dz = z1 - z0; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
        const [ox, oz] = laneOff(dx, dz, HW_LANE);
        this.pts.push([x1 + ox, z1 + oz]);
        this.at = nk;
      }
    }
  }
  get speed() { return this.mode === 'hw' ? 24 : 12; }
}

function spawnPoint(px, pz) {
  // city junction ring around the player, or a point on Highway 9
  if (inCity(px, pz, 260)) {
    for (let tries = 0; tries < 20; tries++) {
      const i = Math.floor(Math.random() * (NX + 1)), j = Math.floor(Math.random() * (NZ + 1));
      const [x, z] = node(i, j);
      const d = Math.hypot(x - px, z - pz);
      if (d > 100 && d < 280) {
        const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([a, b]) => i + a >= 0 && i + a <= NX && j + b >= 0 && j + b <= NZ);
        return { mode: 'city', at: [i, j], dir: dirs[Math.floor(Math.random() * dirs.length)] };
      }
    }
  }
  // highway: nearest index, then 120-300 m along it
  let best = 0, bd = 1e9;
  for (let k = 0; k < HW.pts.length; k++) { const d = Math.hypot(HW.pts[k][0] - px, HW.pts[k][1] - pz); if (d < bd) { bd = d; best = k; } }
  if (bd > 400) return null;
  const want = HW.acc[best] + (Math.random() < 0.5 ? -1 : 1) * (120 + Math.random() * 180);
  let k = HW.acc.findIndex((a) => a >= want); if (k < 0) k = HW.pts.length - 2; k = clamp(k, 1, HW.pts.length - 2);
  if (Math.hypot(HW.pts[k][0] - px, HW.pts[k][1] - pz) < 90) return null;
  return { mode: 'hw', at: k, dir: Math.random() < 0.5 ? 1 : -1 };
}

const TRAFFIC_KINDS = ['sedan', 'sedan', 'sedan', 'hatch', 'hatch', 'suv', 'suv', 'van', 'taxi', 'police'];

export class VehicleSystem {
  constructor() {
    this.cars = [];
    this.spawnT = 0;
    this.max = 14;
    loadSportsCar();
    // the player's own car, parked where the camp track meets the trail
    this.mine = this.add('sports', { x: PLACES.camp.x + 9, z: PLACES.camp.z + 14, yaw: 0.45, owned: true, name: 'your car' });
    // a few parked cars worth stealing
    this.add('suv', { x: 1640 - 12, z: 60 + 10, yaw: Math.PI / 2 });
    this.add('hatch', { x: -14, z: 7, yaw: Math.PI / 2 });
    this.add('van', { x: 2317 + 6, z: -432 + 9, yaw: 0 });
    this.parkedCity = false;
    G.cars = this.cars;
  }
  add(kind, opts) { const c = new Car(kind, opts); this.cars.push(c); return c; }
  remove(c) { c.dispose(); const i = this.cars.indexOf(c); if (i >= 0) this.cars.splice(i, 1); }

  spawnTraffic(P) {
    const sp = spawnPoint(P.pos.x, P.pos.z);
    if (!sp) return;
    const kind = TRAFFIC_KINDS[Math.floor(Math.random() * TRAFFIC_KINDS.length)];
    const c = this.add(kind, { driver: 'ai' });
    c.ai = new Route(c, sp.mode, sp.at, sp.dir);
    const p0 = c.ai.pts[0];
    if (!p0) { this.remove(c); return; }
    c.pos.set(p0[0], 0, p0[1]);
    const p1 = c.ai.pts[1] || p0;
    c.yaw = Math.atan2(p1[0] - p0[0], p1[1] - p0[1]);
    c.speed = c.ai.speed * 0.8;
    c.place();
  }

  // Parked cars along the kerbs of the city blocks near the player.
  parkCity(P) {
    const rnd = mulberry32(77);
    for (let i = 0; i < NX; i++) for (let j = 0; j < NZ; j++) {
      if (rnd() > 0.35) continue;
      const r = blockRect(i, j);
      const side = rnd() < 0.5;
      const along = 15 + rnd() * (r.x1 - r.x0 - 30);
      const x = side ? r.x0 + along : r.x0 - 7.4, z = side ? r.z0 - 7.4 : r.z0 + along;
      if (Math.abs(x - 2709) < 70 && Math.abs(z - 189) < 70) continue; // the precinct yard has its own cruiser
      const kind = TRAFFIC_KINDS[Math.floor(rnd() * 8)];
      this.add(kind, { x, z, yaw: side ? Math.PI / 2 : 0, parkedCity: true });
    }
  }

  // A cruiser that spots a wanted player gives chase, siren on.
  chase(c, dt) {
    const P = G.player;
    c.siren = true;
    const dx = P.pos.x - c.pos.x, dz = P.pos.z - c.pos.z, d = Math.hypot(dx, dz);
    const err = angleDiff(c.yaw, Math.atan2(dx, dz));
    c.ctl.throttle = d < 12 && !P.driving ? -1 : Math.abs(err) > 1.6 && d < 25 ? -0.6 : 1;
    c.ctl.steer = clamp(err * 2, -1, 1) * (c.speed < 0 ? -1 : 1);
    c.ctl.hand = false;
    c.physics(dt);
    if (c.stuckT === undefined) c.stuckT = 0;
    c.stuckT = Math.abs(c.speed) < 1 && d > 14 ? c.stuckT + dt : 0;
    if (c.stuckT > 2) { c.speed = -6; c.stuckT = -1; }
    // ram
    if (d < 4.2 && P.driving && Math.abs(c.speed) > 6) { P.driving.speed *= 0.7; P.driving.impact(8, c); c.speed *= 0.3; }
    if (c.honkT-- <= 0) { c.honkT = 90; }
  }
  driveAI(c, dt) {
    if (c.kind === 'police' && !c.wrecked) {
      if (G.heat >= 2 && c.dist < 170) { c.chasing = true; this.chase(c, dt); return; }
      if (c.chasing) { c.siren = false; c.ai = null; c.chasing = false; c.ctl.throttle = 0; }
    }
    if (!c.ai) { c.physics(dt); if (c.dist > 110) c.gone = true; return; }
    const R = c.ai;
    R.extend();
    let tgt = R.pts[0];
    if (!tgt) { c.gone = true; return; }
    let dx = tgt[0] - c.pos.x, dz = tgt[1] - c.pos.z;
    let d = Math.hypot(dx, dz);
    if (d < 4) { R.pts.shift(); R.extend(); tgt = R.pts[0]; if (!tgt) { c.gone = true; return; } dx = tgt[0] - c.pos.x; dz = tgt[1] - c.pos.z; d = Math.hypot(dx, dz); }
    const want = Math.atan2(dx, dz);
    const err = angleDiff(c.yaw, want);
    // slow for corners and for anything in the way
    let vmax = R.speed;
    const nxt = R.pts[1];
    if (tgt[2] && nxt) { const turn = Math.abs(angleDiff(want, Math.atan2(nxt[0] - tgt[0], nxt[1] - tgt[1]))); if (turn > 0.5 && d < 22) vmax = Math.min(vmax, 6); }
    if (Math.abs(err) > 0.6) vmax = Math.min(vmax, 5);
    const blockD = this.aheadBlocked(c);
    if (blockD < 16) vmax = Math.min(vmax, Math.max(0, (blockD - 5) * 1.2));
    if (c.stopT > 0) { c.stopT -= dt; vmax = 0; }
    c.speed = damp(c.speed, vmax, vmax < c.speed ? 3 : 0.8, dt);
    c.yaw += clamp(err, -1, 1) * Math.min(1, dt * (1.2 + Math.abs(c.speed) * 0.12));
    c.steer = clamp(err * 1.5, -0.5, 0.5);
    c.pos.x += c.fwdX * c.speed * dt;
    c.pos.z += c.fwdZ * c.speed * dt;
    // honk at a player standing in the road
    c.honkT -= dt;
    if (blockD < 9 && this.blocker === 'player' && c.honkT <= 0 && c.pos.distanceTo(G.player.pos) < 40) { c.honkT = 3 + Math.random() * 3; G.audio?.horn?.(Math.min(1, 8 / (1 + c.pos.distanceTo(G.player.pos)))); }
  }
  aheadBlocked(c) {
    let best = 99; this.blocker = null;
    const fx = c.fwdX, fz = c.fwdZ;
    const test = (x, z, who, w = 1.6) => {
      const dx = x - c.pos.x, dz = z - c.pos.z;
      const along = dx * fx + dz * fz;
      if (along < 0 || along > 20) return;
      const lat = Math.abs(dx * fz - dz * fx);
      if (lat < w && along < best) { best = along; this.blocker = who; }
    };
    for (const o of this.cars) if (o !== c && !o.gone) test(o.pos.x, o.pos.z, 'car', 1.9);
    const P = G.player;
    test(P.pos.x, P.pos.z, 'player', P.driving ? 2.2 : 1.4);
    for (const n of G.npcs) if (n.alive && !n.inside && n.dist < 60) test(n.pos.x, n.pos.z, 'npc', 1.3);
    return best;
  }

  // Player car vs NPCs and other cars.
  playerCollisions(car, dt) {
    const v = Math.abs(car.speed);
    const P = G.player;
    for (const n of G.npcs) {
      if (n.dead || n.inside || n.carried) continue;
      const dx = n.pos.x - car.pos.x, dz = n.pos.z - car.pos.z;
      const along = dx * car.fwdX + dz * car.fwdZ, lat = Math.abs(dx * car.fwdZ - dz * car.fwdX);
      if (Math.abs(along) < car.K.len / 2 + 0.3 && lat < car.K.w / 2 + 0.35) {
        if (v > 5 && !n.ko) {
          const dir = new THREE.Vector3(car.fwdX * Math.sign(car.speed), 0, car.fwdZ * Math.sign(car.speed));
          G.audio?.thud(1);
          G.fx?.blood?.(n.pos.clone().setY(n.pos.y + 1), dir);
          if (v > 11) n.die({ byPlayer: true, weapon: 'car', dir }); else n.knockOut();
          n.pos.addScaledVector(dir, 1.5);
          P.crimeT = 2.5;
          G.noise(car.pos, 25, 'gunshot');
          car.speed *= 0.8;
        } else if (n.alive) {
          // nudge them aside
          const s = lat < 0.01 ? 1 : Math.sign(dx * car.fwdZ - dz * car.fwdX);
          n.pos.x += car.fwdZ * s * 2 * dt * 10; n.pos.z -= car.fwdX * s * 2 * dt * 10;
          if (v > 1.5 && n.state === 'routine') { n.say('Hey! Watch it!'); n.flee(car.pos); }
        }
      }
    }
    for (const o of this.cars) {
      if (o === car) continue;
      const dx = o.pos.x - car.pos.x, dz = o.pos.z - car.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > 6) continue;
      // two circles per car
      let pen = 0, nx = 0, nz = 0;
      for (const s1 of [1.2, -1.2]) for (const s2 of [1.2, -1.2]) {
        const ax = car.pos.x + car.fwdX * s1, az = car.pos.z + car.fwdZ * s1;
        const bx = o.pos.x + o.fwdX * s2, bz = o.pos.z + o.fwdZ * s2;
        const ex = ax - bx, ez = az - bz, e = Math.hypot(ex, ez);
        const p = 1.95 - e;
        if (p > pen) { pen = p; nx = ex / (e || 1); nz = ez / (e || 1); }
      }
      if (pen > 0) {
        car.pos.x += nx * pen * 0.6; car.pos.z += nz * pen * 0.6;
        o.pos.x -= nx * pen * 0.4; o.pos.z -= nz * pen * 0.4;
        const rel = Math.abs(car.speed - o.speed * (car.fwdX * o.fwdX + car.fwdZ * o.fwdZ));
        if (rel > 3) {
          o.speed += car.speed * 0.4;
          car.impact(rel, o);
          o.hp -= rel; o.stopT = 4 + Math.random() * 3;
          if (o.driver === 'ai' && rel > 6) G.audio?.horn?.(0.6);
          if (o.kind === 'police' && rel > 4) { P.crimeT = 2; G.raiseHeat(2, { name: 'Police' }); }
        }
      }
    }
  }

  update(dt) {
    const P = G.player;
    // traffic population
    this.spawnT -= dt;
    if (this.spawnT <= 0) {
      this.spawnT = 0.6;
      const traffic = this.cars.filter((c) => c.driver === 'ai').length;
      if (traffic < this.max) this.spawnTraffic(P);
      if (!this.parkedCity && inCity(P.pos.x, P.pos.z, 600)) { this.parkedCity = true; this.parkCity(P); }
    }
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const c = this.cars[i];
      const d = Math.hypot(c.pos.x - P.pos.x, c.pos.z - P.pos.z);
      c.dist = d;
      if (c.driver === 'ai') {
        if (d > 340 || c.gone) { this.remove(c); continue; }
        this.driveAI(c, dt);
      }
      // keep far parked cars cheap
      c.root.visible = d < 320;
      if (d > 320 && c.driver !== 'player') continue;
      if (c.driver === 'player') { c.update(dt); this.playerCollisions(c, dt); }
      else if (c.driver === 'ai') { if (c.dm) c.dm.visible = true; c.place(); c.animate(dt); }
      else c.update(dt);
    }
    // headlights at night
    const night = G.sky?.nightF ?? 0;
    const S = shared();
    S.head.emissiveIntensity = 0.2 + night * 2.5; S.tail.emissiveIntensity = 0.3 + night * 1.5;
  }

  // The nearest car the player can get into.
  nearest(pos, r = 3.2) {
    let best = null, bd = r;
    for (const c of this.cars) {
      if (c.driver === 'player') continue;
      const dx = pos.x - c.pos.x, dz = pos.z - c.pos.z;
      // distance to the car's side, not its centre
      const along = Math.abs(dx * c.fwdX + dz * c.fwdZ), lat = Math.abs(dx * c.fwdZ - dz * c.fwdX);
      const d = Math.max(0, along - c.K.len / 2) + Math.max(0, lat - c.K.w / 2);
      if (d < bd - 1.4 && Math.abs(c.speed) < 6) { bd = d + 1.4; best = c; }
    }
    return best;
  }
}

// ------------------------------------------------------------ pedestrians
// A handful of commuters walk the kerbs around the city blocks near the
// player; when one falls far behind it is moved to a block ahead of them.
const PED_OUTFITS = ['citizen', 'lady', 'citizen', 'lady', 'baron', 'citizen', 'worker', 'janitor', 'waiter', 'citizen'];
const PED_NAMES = ['Pedestrian', 'Commuter', 'Passer-by', 'Office Worker', 'Local'];
export class Pedestrians {
  constructor(n = 10) { this.n = n; this.list = []; this.t = 0; }
  route(i, j) {
    const r = blockRect(i, j), o = 1.2;
    const cw = Math.random() < 0.5;
    const pts = [[r.x0 + o, r.z0 + o], [r.x1 - o, r.z0 + o], [r.x1 - o, r.z1 - o], [r.x0 + o, r.z1 - o]];
    return cw ? pts : pts.reverse();
  }
  pick(px, pz, minD) {
    for (let k = 0; k < 30; k++) {
      const i = Math.floor(Math.random() * NX), j = Math.floor(Math.random() * NZ);
      const r = blockRect(i, j);
      const d = Math.hypot(r.cx - px, r.cz - pz);
      if (d > minD && d < 200) return [i, j];
    }
    return null;
  }
  place(n, ij) {
    const pts = this.route(ij[0], ij[1]);
    const k = Math.floor(Math.random() * 4);
    n.def.schedule = [[0, pts[k], 'patrol', { spots: pts }]];
    n.entry = null; n.path = []; n.patrolI = k; n.wanderT = 0;
    n.pos.set(pts[k][0], 0, pts[k][1]); n.pos.y = groundAt(n.pos.x, n.pos.z);
    n.state = 'routine'; n.sus = 0; n.hp = 100; n.dead = false; n.ko = false; n.found = false; n.hidden = false;
    n.h.lieTarget = 0; n.h.lie = 0; n.root.visible = true;
  }
  update(dt) {
    const P = G.player;
    this.t -= dt;
    if (this.t > 0) return;
    this.t = 1;
    if (!inCity(P.pos.x, P.pos.z, 80)) return;
    // spawn lazily, one per tick, so the first visit doesn't hitch
    if (this.list.length < this.n) {
      const ij = this.pick(P.pos.x, P.pos.z, 30);
      if (ij) {
        const k = this.list.length;
        const n = new NPC({ name: PED_NAMES[k % PED_NAMES.length], outfit: PED_OUTFITS[k % PED_OUTFITS.length], female: PED_OUTFITS[k % PED_OUTFITS.length] === 'lady', seed: 5000 + k * 31, schedule: [[0, [0, 0], 'stand']] });
        n.pedestrian = true;
        G.npcs.push(n); this.list.push(n);
        this.place(n, ij);
      }
    }
    // recycle the ones left behind (bodies stay until they're out of sight)
    for (const n of this.list) {
      if (n.carried || n.hidden) continue;
      if (n.state === 'routine' && n.path.length === 0 && n.wanderT > 1.5) n.wanderT = 0.5 + Math.random();
      const d = n.pos.distanceTo(P.pos);
      if (d > 190 || (!n.alive && d > 120)) { const ij = this.pick(P.pos.x, P.pos.z, 90); if (ij) this.place(n, ij); }
    }
  }
}
