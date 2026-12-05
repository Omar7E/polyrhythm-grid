import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, smoothPath, distToPolyline } from '../util.js';
import { heightAt, placeHeights } from './terrain.js';
import { PLACES, LAKE, ROADS } from './layout.js';
import { addBox, addCircle } from './colliders.js';

// Registries shared with gameplay
export const SPOTS = {};
export const INTERACTABLES = [];
export const DYNAMIC = []; // {update(dt, t)}
export const LIGHTS = []; // night lights {light, base}
export const HIDING = []; // places to stash bodies {x,z,label}
export const PLATFORMS = []; // walkable raised floors {x0,z0,x1,z1,y}
function platform(B, lx0, lz0, lx1, lz1, top) {
  const a = B.world(lx0, lz0), b = B.world(lx1, lz1);
  PLATFORMS.push({ x0: Math.min(a[0], b[0]), z0: Math.min(a[1], b[1]), x1: Math.max(a[0], b[0]), z1: Math.max(a[1], b[1]), y: B.y + top });
}

const R = mulberry32(1899);

// ---------- Static batcher ----------
class Batcher {
  constructor() { this.groups = new Map(); }
  add(geo, mat, matrix) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(matrix);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (!this.groups.has(mat)) this.groups.set(mat, []);
    this.groups.get(mat).push(g);
  }
  build(scene) {
    for (const [mat, geos] of this.groups) {
      // merge in spatial buckets so frustum/shadow culling still helps
      const buckets = new Map();
      for (const g of geos) {
        g.computeBoundingSphere();
        const c = g.boundingSphere.center;
        const k = Math.floor(c.x / 160) + ':' + Math.floor(c.z / 160);
        if (!buckets.has(k)) buckets.set(k, []);
        buckets.get(k).push(g);
      }
      for (const list of buckets.values()) {
        const merged = mergeGeometries(list);
        const m = new THREE.Mesh(merged, mat);
        m.castShadow = !mat.userData.noCast;
        m.receiveShadow = true;
        scene.add(m);
      }
    }
  }
}

// ---------- Materials ----------
export function makeMaterials(tex) {
  const std = (o) => new THREE.MeshStandardMaterial(o);
  const M = {
    siding: std({ map: tex.siding_c, normalMap: tex.siding_n, roughnessMap: tex.siding_r, color: 0xc9b29a }),
    sidingGrey: std({ map: tex.siding_c, normalMap: tex.siding_n, roughnessMap: tex.siding_r, color: 0xb8b4ae }),
    sidingRed: std({ map: tex.planks_c, normalMap: tex.planks_n, roughnessMap: tex.planks_r, color: 0x8a3226 }),
    paintWhite: std({ map: tex.planks_c, normalMap: tex.planks_n, roughness: 0.8, color: 0xe6e1d6 }),
    paintTeal: std({ map: tex.planks_c, normalMap: tex.planks_n, roughness: 0.8, color: 0x6f9690 }),
    paintMustard: std({ map: tex.planks_c, normalMap: tex.planks_n, roughness: 0.8, color: 0xc79a4a }),
    planks: std({ map: tex.planks_c, normalMap: tex.planks_n, roughnessMap: tex.planks_r, color: 0x9c8064 }),
    darkWood: std({ map: tex.planks_c, normalMap: tex.planks_n, roughness: 0.9, color: 0x4a3626 }),
    roof: std({ map: tex.siding_c, normalMap: tex.siding_n, roughness: 0.9, color: 0x6a5a4c }),
    tin: std({ map: tex.siding_c, normalMap: tex.siding_n, roughness: 0.45, metalness: 0.7, color: 0x8a8580 }),
    stone: std({ map: tex.rock_c, normalMap: tex.rock_n, roughness: 0.9, color: 0xb0a090 }),
    iron: std({ color: 0x2a2826, roughness: 0.5, metalness: 0.8 }),
    canvas: std({ color: 0xd8ccb0, roughness: 0.95, side: THREE.DoubleSide }),
    canvasDark: std({ color: 0x8a7a60, roughness: 0.95, side: THREE.DoubleSide }),
    window: std({ color: 0x141a20, roughness: 0.1, metalness: 0.2, emissive: 0xffa040, emissiveIntensity: 0 }),
    lantern: std({ color: 0x302010, emissive: 0xffb060, emissiveIntensity: 0 }),
    hay: std({ map: tex.meadow_c, roughness: 1, color: 0xe8c878 }),
    red: std({ color: 0x8a1e14, roughness: 0.7 }),
    fire: new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
    grave: std({ map: tex.rock_c, roughness: 0.9, color: 0x9a968e }),
    brass: std({ color: 0xb08a40, roughness: 0.35, metalness: 0.9 }),
  };
  M.fire.userData.noCast = true;
  M.window.userData.noCast = true;
  return M;
}

// ---------- Geometry helpers ----------
function box(w, h, d, tile = 2.2) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) {
    const i = f * 4 + v;
    uv.setXY(i, uv.getX(i) * dims[f][0] / tile, uv.getY(i) * dims[f][1] / tile);
  }
  return g;
}
function cyl(rt, rb, h, seg = 10) { return new THREE.CylinderGeometry(rt, rb, h, seg); }
const M4 = (x, y, z, ry = 0, rx = 0, rz = 0, s = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(s, s, s));

class Builder {
  // local frame: origin at building front-center on ground, +z = facing direction (street)
  constructor(batch, x, y, z, rot) { this.b = batch; this.T = M4(x, y, z, rot); this.x = x; this.y = y; this.z = z; this.rot = rot; }
  part(geo, mat, x, y, z, ry = 0, rx = 0, rz = 0) { this.b.add(geo, mat, this.T.clone().multiply(M4(x, y, z, ry, rx, rz))); }
  world(lx, lz) { const v = new THREE.Vector3(lx, 0, lz).applyMatrix4(this.T); return [v.x, v.z]; }
  worldRot(r = 0) { return this.rot + r; }
  collider(x0, z0, x1, z1, top, opts) {
    const a = this.world(x0, z0), b = this.world(x1, z1);
    return addBox(a[0], a[1], b[0], b[1], { top: this.y + top, ...opts });
  }
}

function signTexture(text, sub, bg = '#2b2016', fg = '#e8d9b0') {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, 512, 128);
  g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 8; g.strokeRect(6, 6, 500, 116);
  for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.08})`; g.fillRect(0, Math.random() * 128, 512, 1 + Math.random() * 3); }
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `bold ${sub ? 58 : 70}px "Rye", "Georgia", serif`;
  g.fillText(text, 256, sub ? 52 : 66);
  if (sub) { g.font = 'italic 26px Georgia, serif'; g.fillText(sub, 256, 100); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

let scene_;
function addSign(bld, text, sub, w, y, z, opts = {}) {
  const mat = new THREE.MeshStandardMaterial({ map: signTexture(text, sub, opts.bg, opts.fg), roughness: 0.8 });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w / 4), mat);
  m.applyMatrix4(bld.T.clone().multiply(M4(0, y, z + 0.01)));
  m.castShadow = false; m.receiveShadow = true;
  scene_.add(m);
}

// Western false-front shop
function falseFront(batch, M, o) {
  const { x, z, rot, w, d, h, tint = M.siding, sign, sub, porch = true, floors = 1, frontExtra = 2.2 } = o;
  const y = heightAt(x, z) - 0.05;
  const B = new Builder(batch, x, y, z, rot);
  const fz = 0; // front plane
  // foundation + body
  B.part(box(w, 1.2, d), M.stone, 0, -0.3, -d / 2);
  B.part(box(w, h, d), tint, 0, 0.3 + h / 2, -d / 2);
  // gable roof along depth
  const pitch = 0.42, half = w / 2 + 0.35, slab = half / Math.cos(pitch);
  B.part(box(slab, 0.14, d + 0.5), M.roof, -half / 2, 0.3 + h + Math.tan(pitch) * half / 2, -d / 2, 0, 0, pitch);
  B.part(box(slab, 0.14, d + 0.5), M.roof, half / 2, 0.3 + h + Math.tan(pitch) * half / 2, -d / 2, 0, 0, -pitch);
  // back gable triangle
  const tri = new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(w / 2, 0), new THREE.Vector2(0, Math.tan(pitch) * w / 2)]);
  const tg = new THREE.ExtrudeGeometry(tri, { depth: 0.2, bevelEnabled: false });
  B.part(tg, tint, 0, 0.3 + h, -d);
  // false front facade
  const fh = h + frontExtra;
  B.part(box(w + 0.3, fh, 0.3), tint, 0, 0.3 + fh / 2, fz - 0.15);
  B.part(box(w + 0.7, 0.3, 0.55), M.darkWood, 0, 0.3 + fh + 0.1, fz - 0.1); // cornice
  B.part(box(w + 0.5, 0.18, 0.4), M.darkWood, 0, 0.3 + fh - 0.35, fz - 0.05);
  // windows & door on facade
  const fy = 0.3;
  B.part(box(1.5, 2.5, 0.12), M.darkWood, 0, fy + 1.25, fz + 0.02); // door
  B.part(box(1.8, 0.2, 0.2), M.darkWood, 0, fy + 2.6, fz + 0.05);
  const nW = Math.max(1, Math.floor((w - 3) / 3.2));
  for (let f = 0; f < floors; f++) {
    const wy = fy + 1.6 + f * 3.2;
    const cols = f === 0 ? [-w / 2 + 1.6, w / 2 - 1.6] : Array.from({ length: nW + 1 }, (_, i) => -w / 2 + 1.5 + i * ((w - 3) / Math.max(nW, 1)));
    for (const wx of cols) {
      if (f === 0 && Math.abs(wx) < 1.5) continue;
      B.part(box(1.3, 1.6, 0.06), M.window, wx, wy, fz + 0.02);
      B.part(box(1.55, 0.12, 0.16), M.darkWood, wx, wy + 0.86, fz + 0.05);
      B.part(box(1.55, 0.12, 0.2), M.darkWood, wx, wy - 0.86, fz + 0.07);
      B.part(box(0.08, 1.6, 0.1), M.darkWood, wx, wy, fz + 0.06);
    }
  }
  if (floors > 1) {
    // balcony
    B.part(box(w + 0.4, 0.18, 1.6), M.planks, 0, fy + 3.25, fz + 0.8);
    for (let i = 0; i <= 8; i++) B.part(box(0.06, 0.9, 0.06), M.darkWood, -w / 2 + (i / 8) * w, fy + 3.8, fz + 1.55);
    B.part(box(w + 0.4, 0.08, 0.1), M.darkWood, 0, fy + 4.25, fz + 1.55);
  }
  // side windows
  for (let i = 1; i < d / 4; i++) for (const s of [-1, 1]) B.part(box(0.06, 1.4, 1.1), M.window, s * (w / 2 + 0.02), fy + 1.7, -i * 4);
  if (porch) {
    const pd = 3;
    B.part(box(w + 0.8, 0.25, pd), M.planks, 0, fy + 0.05, fz + pd / 2);
    platform(B, -w / 2 - 0.4, 0, w / 2 + 0.4, pd, fy + 0.18);
    B.part(box(w + 0.8, 0.12, pd + 0.4), M.roof, 0, fy + 3.05 + (floors > 1 ? 0 : 0), fz + pd / 2, 0, -0.12);
    const posts = Math.max(2, Math.round(w / 3.5));
    for (let i = 0; i <= posts; i++) B.part(box(0.18, 3, 0.18), M.darkWood, -w / 2 - 0.3 + (i / posts) * (w + 0.6), fy + 1.5, fz + pd - 0.1);
    B.part(box(1.6, 0.2, 0.5), M.planks, 0, -0.05, fz + pd + 0.25); // step
    // hitching rail
    B.part(box(3.2, 0.1, 0.1), M.darkWood, w / 2 - 2, 0.95, fz + pd + 1.6);
    B.part(box(0.12, 1.0, 0.12), M.darkWood, w / 2 - 3.5, 0.5, fz + pd + 1.6);
    B.part(box(0.12, 1.0, 0.12), M.darkWood, w / 2 - 0.5, 0.5, fz + pd + 1.6);
    // bench
    B.part(box(2.2, 0.1, 0.5), M.planks, -w / 2 + 2.2, fy + 0.62, fz + 0.6);
    B.part(box(0.1, 0.5, 0.45), M.darkWood, -w / 2 + 1.2, fy + 0.35, fz + 0.6);
    B.part(box(0.1, 0.5, 0.45), M.darkWood, -w / 2 + 3.2, fy + 0.35, fz + 0.6);
  }
  if (sign) addSign(B, sign, sub, Math.min(w * 0.82, 9), fy + h + frontExtra * 0.45, fz + 0.02);
  B.collider(-w / 2 - 0.2, -d - 0.2, w / 2 + 0.2, 0.2, 0.3 + fh);
  return B;
}

function gableHouse(batch, M, o) {
  const { x, z, rot, w, d, h, tint = M.paintWhite, roofMat = M.roof, porch = true, chimney = true } = o;
  const y = heightAt(x, z) - 0.05;
  const B = new Builder(batch, x, y, z, rot);
  B.part(box(w, 1.2, d), M.stone, 0, -0.3, -d / 2);
  B.part(box(w, h, d), tint, 0, 0.3 + h / 2, -d / 2);
  // gable across width (ridge parallel to front)
  const pitch = 0.6, half = d / 2 + 0.4, slab = half / Math.cos(pitch);
  B.part(box(w + 0.8, 0.16, slab), roofMat, 0, 0.3 + h + Math.tan(pitch) * half / 2 - 0.1, -d / 2 + half / 2, 0, pitch);
  B.part(box(w + 0.8, 0.16, slab), roofMat, 0, 0.3 + h + Math.tan(pitch) * half / 2 - 0.1, -d / 2 - half / 2, 0, -pitch);
  const tri = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(0, Math.tan(pitch) * d / 2)]);
  const tg = new THREE.ExtrudeGeometry(tri, { depth: 0.2, bevelEnabled: false });
  B.part(tg, tint, -w / 2, 0.3 + h, -d / 2, Math.PI / 2);
  B.part(tg, tint, w / 2 - 0.2, 0.3 + h, -d / 2, Math.PI / 2);
  B.part(box(1.3, 2.4, 0.1), M.darkWood, 0, 0.3 + 1.2, 0.02);
  for (const wx of [-w / 2 + 1.6, w / 2 - 1.6]) {
    B.part(box(1.2, 1.5, 0.06), M.window, wx, 1.9, 0.02);
    B.part(box(0.35, 1.6, 0.06), M.darkWood, wx - 0.85, 1.9, 0.04);
    B.part(box(0.35, 1.6, 0.06), M.darkWood, wx + 0.85, 1.9, 0.04);
  }
  if (h > 5) for (const wx of [-w / 2 + 1.6, 0, w / 2 - 1.6]) B.part(box(1.1, 1.3, 0.06), M.window, wx, 5.1, 0.02);
  if (porch) {
    B.part(box(w + 0.6, 0.25, 2.6), M.planks, 0, 0.35, 1.3);
    platform(B, -w / 2 - 0.3, 0, w / 2 + 0.3, 2.6, 0.48);
    B.part(box(w + 0.8, 0.12, 3.0), roofMat, 0, 3.1, 1.3, 0, -0.18);
    for (let i = 0; i <= 3; i++) B.part(box(0.16, 2.8, 0.16), M.paintWhite, -w / 2 + (i / 3) * w, 1.75, 2.5);
    for (let i = 0; i <= 20; i++) if (Math.abs(-w / 2 + (i / 20) * w) > 1) B.part(box(0.05, 0.8, 0.05), M.paintWhite, -w / 2 + (i / 20) * w, 0.9, 2.55);
  }
  if (chimney) B.part(box(0.9, h + 3, 0.9), M.stone, w / 2 - 1.2, 0.3 + (h + 3) / 2, -d * 0.6);
  B.collider(-w / 2 - 0.2, -d - 0.2, w / 2 + 0.2, 0.2, 0.3 + h + 2);
  return B;
}

function barrel(batch, M, x, z, s = 1) {
  const y = heightAt(x, z);
  const T = M4(x, y + 0.5 * s, z, R() * 6, 0, 0, s);
  batch.add(cyl(0.38, 0.33, 1.0, 12), M.planks, T);
  batch.add(cyl(0.4, 0.4, 0.06, 12), M.iron, T.clone().multiply(M4(0, 0.3, 0)));
  batch.add(cyl(0.4, 0.4, 0.06, 12), M.iron, T.clone().multiply(M4(0, -0.3, 0)));
  addCircle(x, z, 0.45 * s, { top: y + s });
}
function crate(batch, M, x, z, s = 1, yOff = 0, rot = R() * 6) {
  const y = heightAt(x, z) + yOff;
  batch.add(box(s, s, s, 1), M.planks, M4(x, y + s / 2, z, rot));
  if (yOff === 0) addCircle(x, z, s * 0.6, { top: y + s });
}
function hayBale(batch, M, x, z, rot = 0) {
  const y = heightAt(x, z);
  batch.add(box(1.2, 0.6, 0.6, 1), M.hay, M4(x, y + 0.3, z, rot));
}
function trough(batch, M, x, z, rot) {
  const y = heightAt(x, z);
  batch.add(box(2.2, 0.6, 0.7, 1.5), M.darkWood, M4(x, y + 0.3, z, rot));
}
function wagon(batch, M, x, z, rot, covered = false) {
  const y = heightAt(x, z);
  const T = M4(x, y, z, rot);
  const add = (g, m, lx, ly, lz, ry = 0, rx = 0, rz = 0) => batch.add(g, m, T.clone().multiply(M4(lx, ly, lz, ry, rx, rz)));
  add(box(1.6, 0.5, 3.4, 1.5), M.planks, 0, 1.05, 0);
  for (const [wx, wz, r] of [[-0.9, 1.1, 0.55], [0.9, 1.1, 0.55], [-0.9, -1.1, 0.7], [0.9, -1.1, 0.7]]) {
    const wheel = new THREE.TorusGeometry(r, 0.06, 6, 18);
    add(wheel, M.darkWood, wx, r, wz, Math.PI / 2);
    for (let s = 0; s < 6; s++) add(box(0.04, r * 2, 0.05), M.darkWood, wx, r, wz, Math.PI / 2, 0, (s / 6) * Math.PI);
  }
  add(box(0.08, 0.08, 2.4), M.darkWood, 0, 0.7, 2.6);
  if (covered) {
    for (let i = 0; i < 4; i++) {
      const arc = new THREE.CylinderGeometry(0.95, 0.95, 0.9, 12, 1, true, -Math.PI / 2, Math.PI);
      add(arc, M.canvas, 0, 1.3, -1.2 + i * 0.8, 0, Math.PI / 2, Math.PI / 2);
    }
  }
  addBox(x - 1.6, z - 1.6, x + 1.6, z + 1.6, { top: y + 2, occlude: false });
}
function lampPost(batch, M, x, z, scene) {
  const y = heightAt(x, z);
  batch.add(box(0.14, 3.6, 0.14), M.darkWood, M4(x, y + 1.8, z));
  batch.add(box(0.8, 0.1, 0.1), M.darkWood, M4(x + 0.3, y + 3.5, z));
  batch.add(box(0.28, 0.4, 0.28), M.lantern, M4(x + 0.62, y + 3.2, z));
  addCircle(x, z, 0.2, { top: y + 3.6 });
  return new THREE.Vector3(x + 0.62, y + 3.2, z);
}
function fence(batch, M, pts, closed = false, h = 1.3) {
  const P = closed ? [...pts, pts[0]] : pts;
  for (let i = 0; i < P.length - 1; i++) {
    const [ax, az] = P[i], [bx, bz] = P[i + 1];
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.round(len / 2.6));
    const rot = Math.atan2(bx - ax, bz - az);
    for (let k = 0; k <= n; k++) {
      const x = ax + (bx - ax) * (k / n), z = az + (bz - az) * (k / n), y = heightAt(x, z);
      batch.add(box(0.14, h + 0.2, 0.14, 1), M.darkWood, M4(x, y + (h + 0.2) / 2 - 0.1, z, R() * 0.2));
      if (k < n) {
        const x2 = ax + (bx - ax) * ((k + 1) / n), z2 = az + (bz - az) * ((k + 1) / n), y2 = heightAt(x2, z2);
        const mx = (x + x2) / 2, mz = (z + z2) / 2, my = (y + y2) / 2;
        const seg = len / n;
        const tilt = Math.atan2(y2 - y, seg);
        for (const ry of [h * 0.45, h * 0.9]) batch.add(box(0.06, 0.14, seg + 0.1, 2), M.planks, M4(mx, my + ry, mz, rot, -tilt));
      }
    }
    // collider along segment (thin boxes in pieces)
    const steps = Math.ceil(len / 3);
    for (let s = 0; s < steps; s++) {
      const x = ax + (bx - ax) * ((s + 0.5) / steps), z = az + (bz - az) * ((s + 0.5) / steps);
      addCircle(x, z, 0.5, { top: heightAt(x, z) + h, fence: true });
    }
  }
}
function tent(batch, M, x, z, rot, s = 1, mat) {
  const y = heightAt(x, z);
  const T = M4(x, y, z, rot, 0, 0, s);
  const shape = new THREE.Shape([new THREE.Vector2(-1.4, 0), new THREE.Vector2(1.4, 0), new THREE.Vector2(0, 1.9)]);
  const g = new THREE.ExtrudeGeometry(shape, { depth: 3, bevelEnabled: false });
  g.translate(0, 0, -1.5);
  batch.add(g, mat || M.canvas, T);
  batch.add(box(0.08, 2.1, 0.08), M.darkWood, T.clone().multiply(M4(0, 1.0, 1.55)));
  addBox(x - 1.4 * s, z - 1.6 * s, x + 1.4 * s, z + 1.6 * s, { top: y + 1.9 * s });
}

const fireParticles = [];
function campfire(batch, M, scene, x, z, big = 1) {
  const y = heightAt(x, z);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    batch.add(new THREE.DodecahedronGeometry(0.22 * big, 0), M.stone, M4(x + Math.cos(a) * 0.75 * big, y + 0.1, z + Math.sin(a) * 0.75 * big, a));
  }
  for (let i = 0; i < 4; i++) batch.add(cyl(0.08, 0.1, 1.2 * big, 6), M.darkWood, M4(x, y + 0.25, z, (i / 4) * Math.PI, 0, Math.PI / 2 - 0.35));
  const light = new THREE.PointLight(0xff8a3a, 0, 22, 1.6);
  light.position.set(x, y + 1.0, z);
  scene.add(light);
  const flames = [];
  for (let i = 0; i < 5; i++) {
    const f = new THREE.Mesh(new THREE.ConeGeometry(0.25 * big, 1.0 * big, 6, 1, true), M.fire);
    f.position.set(x + (Math.random() - 0.5) * 0.3, y + 0.5, z + (Math.random() - 0.5) * 0.3);
    scene.add(f); flames.push(f);
  }
  DYNAMIC.push({
    update(dt, t) {
      const fl = 0.85 + Math.sin(t * 17) * 0.08 + Math.sin(t * 23.3) * 0.07;
      light.intensity = fl * 14 * big;
      flames.forEach((f, i) => { f.scale.set(1, 0.7 + Math.sin(t * (9 + i * 2.3) + i) * 0.3, 1); f.rotation.y = t * (1 + i * 0.3); });
    },
  });
  return { x, y, z, light };
}

// ---------- Settlements ----------
export function buildSettlements(scene, M) {
  scene_ = scene;
  const batch = new Batcher();
  const lampPts = [];

  // ===== DEADWATER =====
  const north = Math.PI; // building front faces -z (toward street)
  const south = 0; // front faces +z
  const nb = [
    { x: -6, w: 16, d: 14, h: 6.6, floors: 2, sign: 'BAR & GRILL', sub: 'The Gilded Spur', tint: M.paintMustard, id: 'saloon' },
    { x: 13, w: 12, d: 12, h: 6.6, floors: 2, sign: 'MOTEL', sub: 'Vacancy · Free WiFi', tint: M.paintTeal, id: 'hotel' },
    { x: -24, w: 10, d: 11, h: 4.4, sign: 'BANK', sub: 'Ysidro Savings', tint: M.sidingGrey, id: 'bank' },
    { x: 30, w: 12, d: 12, h: 4.6, sign: 'GENERAL STORE', sub: 'Groceries · Hardware', tint: M.siding, id: 'store' },
    { x: -40, w: 8, d: 10, h: 4.0, sign: 'BARBER', tint: M.paintWhite, id: 'barber' },
    { x: 45, w: 8, d: 10, h: 4.0, sign: 'POST OFFICE', tint: M.siding, id: 'telegraph' },
    { x: 59, w: 10, d: 11, h: 4.2, sign: 'GUNS & AMMO', tint: M.sidingGrey, id: 'gunsmith' },
  ];
  const sb = [
    { x: -24, w: 12, d: 12, h: 4.6, sign: 'SHERIFF', sub: 'Ysidro County', tint: M.sidingGrey, id: 'sheriff' },
    { x: -6, w: 10, d: 11, h: 4.2, sign: 'CLINIC', sub: 'Urgent Care', tint: M.paintWhite, id: 'doctor' },
    { x: 9, w: 9, d: 10, h: 4.0, sign: 'FUNERAL HOME', tint: M.siding, id: 'undertaker' },
    { x: 24, w: 11, d: 11, h: 4.2, sign: 'DINER', sub: 'Pie · Coffee', tint: M.paintTeal, id: 'cafe' },
    { x: 40, w: 9, d: 10, h: 4.0, sign: 'PHARMACY', tint: M.sidingRed, id: 'assay' },
    { x: -42, w: 9, d: 10, h: 4.0, sign: 'REALTY', tint: M.siding, id: 'land' },
  ];
  const TZ = 13;
  for (const b of nb) { falseFront(batch, M, { ...b, z: TZ, rot: north }); SPOTS[b.id] = { x: b.x + 0.8, z: TZ - 1.6, rot: Math.PI }; SPOTS[b.id + '_bench'] = { x: b.x + b.w / 2 - 2.2, z: TZ - 0.95, rot: Math.PI, sit: true }; }
  for (const b of sb) { falseFront(batch, M, { ...b, z: -TZ, rot: south }); SPOTS[b.id] = { x: b.x + 0.8, z: -TZ + 1.6, rot: 0 }; SPOTS[b.id + '_bench'] = { x: b.x - b.w / 2 + 2.2, z: -TZ + 0.95, rot: 0, sit: true }; }
  // livery stable (big barn) at the west end
  {
    const B = gableHouse(batch, M, { x: -66, z: 14, rot: north, w: 14, d: 16, h: 5.5, tint: M.sidingRed, porch: false, chimney: false });
    trough(batch, M, -60, 5, 0);
    SPOTS.livery = { x: -66, z: 9, rot: 0 };
  }
  // Church-less town: water tower + windmill
  {
    const x = -62, z = -24, y = heightAt(x, z);
    for (const [ox, oz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) batch.add(box(0.3, 9, 0.3), M.darkWood, M4(x + ox, y + 4.5, z + oz));
    batch.add(cyl(2.8, 2.8, 3.6, 18), M.planks, M4(x, y + 10.8, z));
    batch.add(new THREE.ConeGeometry(3.1, 1.4, 18), M.roof, M4(x, y + 13.3, z));
    for (let i = 0; i < 3; i++) batch.add(new THREE.TorusGeometry(2.83, 0.05, 4, 24), M.iron, M4(x, y + 9.6 + i * 1.2, z, 0, Math.PI / 2));
    addBox(x - 2.3, z - 2.3, x + 2.3, z + 2.3, { top: y + 14, occlude: false });
  }
  // street props
  for (let i = 0; i < 26; i++) {
    const x = -70 + R() * 140, side = R() < 0.5 ? -1 : 1, z = side * (9.5 + R() * 1.0);
    if (R() < 0.5) barrel(batch, M, x, z); else crate(batch, M, x, z, 0.7 + R() * 0.3);
  }
  wagon(batch, M, 20, -7, 0.2, true);
  wagon(batch, M, -50, 7, 1.7, false);
  wagon(batch, M, 70, 6, -1.3, true);
  for (let x = -60; x <= 60; x += 20) { lampPts.push(lampPost(batch, M, x, 10.2)); lampPts.push(lampPost(batch, M, x + 10, -10.2)); }
  // houses behind the main street
  for (const [x, z, r] of [[-30, 42, Math.PI], [0, 46, Math.PI], [32, 40, Math.PI], [-10, -42, 0], [20, -44, 0], [55, -38, 0.2], [-48, -46, -0.1]]) {
    gableHouse(batch, M, { x, z, rot: r, w: 8 + R() * 3, d: 7 + R() * 2, h: 3.4, tint: [M.paintWhite, M.siding, M.sidingGrey, M.paintTeal][Math.floor(R() * 4)] });
  }
  // sheriff back yard (restricted) with fence, coffee table, jail wagon
  fence(batch, M, [[-35, -25.5], [-35, -43], [-13, -43], [-13, -25.5]], false, 1.6);
  {
    const x = -24, z = -27.2, y = heightAt(x, z);
    batch.add(box(1.4, 0.08, 0.8, 1), M.planks, M4(x, y + 0.8, z));
    for (const [ox, oz] of [[-0.6, -0.3], [0.6, -0.3], [-0.6, 0.3], [0.6, 0.3]]) batch.add(box(0.06, 0.8, 0.06), M.darkWood, M4(x + ox, y + 0.4, z + oz));
    batch.add(cyl(0.1, 0.13, 0.28, 10), M.iron, M4(x + 0.3, y + 0.98, z)); // coffee pot
    SPOTS.coffee = { x: x, z: z - 1.2, rot: Math.PI };
    SPOTS.coffeePot = { x: x + 0.3, y: y + 1.0, z };
    wagon(batch, M, -18, -37, 0.4, false);
    HIDING.push({ x: -31, z: -40, label: 'Woodpile' });
    for (let i = 0; i < 6; i++) batch.add(cyl(0.16, 0.16, 1.4, 7), M.darkWood, M4(-31, heightAt(-31, -40) + 0.17 + Math.floor(i / 3) * 0.3, -40.4 + (i % 3) * 0.34, Math.PI / 2, 0, Math.PI / 2));
  }
  // outhouses (hiding spots)
  for (const [x, z] of [[-4, -30], [36, 28], [-55, 30]]) {
    const y = heightAt(x, z);
    batch.add(box(1.4, 2.4, 1.4, 1.2), M.planks, M4(x, y + 1.2, z));
    batch.add(box(1.7, 0.1, 1.7), M.roof, M4(x, y + 2.45, z, 0, 0.12));
    addBox(x - 0.7, z - 0.7, x + 0.7, z + 0.7, { top: y + 2.4 });
    HIDING.push({ x, z: z + (z > 0 ? -1.2 : 1.2), label: 'Outhouse' });
  }
  SPOTS.streetW = { x: -50, z: 0 }; SPOTS.streetE = { x: 50, z: 0 }; SPOTS.streetC = { x: 0, z: 0 };

  // ===== RIDGEMONT RANCH =====
  {
    const P = PLACES.ranch;
    gableHouse(batch, M, { x: P.x + 0, z: P.z + 10, rot: Math.PI, w: 12, d: 10, h: 6, tint: M.paintWhite });
    SPOTS.ranchPorch = { x: P.x + 2, z: P.z + 8.6, rot: Math.PI };
    gableHouse(batch, M, { x: P.x - 35, z: P.z + 15, rot: Math.PI / 2, w: 14, d: 18, h: 7, tint: M.sidingRed, porch: false, chimney: false });
    SPOTS.barnDoor = { x: P.x - 33, z: P.z + 15, rot: -Math.PI / 2 };
    // hayloft pulley (opportunity) and hay
    for (let i = 0; i < 8; i++) hayBale(batch, M, P.x - 30 + (i % 4) * 1.3, P.z + (i < 4 ? 0 : 1.2) + 2, 0);
    SPOTS.hayloft = { x: P.x - 33.2, z: P.z + 12, rot: -Math.PI / 2 };
    // corral
    fence(batch, M, [[P.x + 58, P.z - 20], [P.x + 88, P.z - 20], [P.x + 88, P.z + 15], [P.x + 58, P.z + 15]], true);
    SPOTS.corral = { x: P.x + 55, z: P.z - 2, rot: Math.PI / 2 };
    // homestead fence (restricted zone)
    fence(batch, M, [[-365, 200], [-460, 200], [-460, 280], [-350, 280], [-350, 207]], false, 1.1);
    // windmill
    {
      const x = P.x + 22, z = P.z + 46, y = heightAt(x, z);
      for (const [ox, oz] of [[-1.2, -1.2], [1.2, -1.2], [-1.2, 1.2], [1.2, 1.2]]) batch.add(box(0.18, 12, 0.18), M.darkWood, M4(x + ox * 0.6, y + 6, z + oz * 0.6, 0, oz * 0.05, -ox * 0.05));
      const head = new THREE.Group();
      head.position.set(x, y + 12.3, z + 0.6);
      const bladeMat = M.tin;
      for (let i = 0; i < 12; i++) {
        const bl = new THREE.Mesh(box(0.35, 2.4, 0.05, 1), bladeMat);
        bl.position.set(Math.cos((i / 12) * Math.PI * 2) * 1.5, Math.sin((i / 12) * Math.PI * 2) * 1.5, 0);
        bl.rotation.z = (i / 12) * Math.PI * 2 - Math.PI / 2;
        bl.rotation.y = 0.4;
        bl.castShadow = true;
        head.add(bl);
      }
      scene.add(head);
      DYNAMIC.push({ update(dt, t, wind) { head.rotation.z -= dt * (1 + wind * 3); } });
      batch.add(cyl(2, 2, 2.2, 16), M.planks, M4(x + 5, y + 1.1, z));
      addCircle(x, z, 1.2, { top: y + 12 }); addCircle(x + 5, z, 2.1, { top: y + 2.2 });
    }
    for (const [x, z] of [[P.x + 25, P.z + 40]]) {
      const y = heightAt(x, z);
      batch.add(box(1.4, 2.4, 1.4, 1.2), M.planks, M4(x, y + 1.2, z));
      addBox(x - 0.7, z - 0.7, x + 0.7, z + 0.7, { top: y + 2.4 });
      HIDING.push({ x, z: z - 1.2, label: 'Outhouse' });
    }
    HIDING.push({ x: P.x - 28, z: P.z + 4, label: 'Haystack' });
    wagon(batch, M, P.x + 10, P.z - 18, 0.8, true);
    for (let i = 0; i < 6; i++) barrel(batch, M, P.x - 12 + i * 1.0, P.z + 13 + (i % 2) * 0.9);
    SPOTS.ranchYard = { x: P.x + 5, z: P.z - 5 };
    SPOTS.ranchDinner = { x: P.x - 3, z: P.z + 8.6, rot: Math.PI, sit: true };
    // pasture fence along the road
    fence(batch, M, [[P.x - 60, P.z - 60], [P.x - 60, P.z - 120], [P.x + 20, P.z - 120]]);
  }

  // ===== HOLLOW CREEK CHAPEL =====
  {
    const P = PLACES.chapel;
    const cx = P.x + 22, cz = P.z + 18;
    const B = gableHouse(batch, M, { x: cx, z: cz, rot: 0, w: 8, d: 16, h: 6, tint: M.paintWhite, porch: false, chimney: false });
    // steeple
    const y = heightAt(cx, cz);
    const sz = cz + 1.4;
    for (const [ox, oz] of [[-1.5, -1.5], [1.5, -1.5], [-1.5, 1.5], [1.5, 1.5]]) batch.add(box(0.3, 6.3, 0.3), M.paintWhite, M4(cx + ox, y + 3.15, sz + oz));
    batch.add(box(3.4, 0.2, 3.4), M.planks, M4(cx, y + 0.1, sz));
    batch.add(box(3.2, 6, 3.2), M.paintWhite, M4(cx, y + 6.3 + 3, sz));
    batch.add(box(3.4, 0.2, 3.4), M.darkWood, M4(cx, y + 12.4, sz));
    for (const [ox, oz] of [[-1.4, -1.4], [1.4, -1.4], [-1.4, 1.4], [1.4, 1.4]]) batch.add(box(0.25, 2.8, 0.25), M.paintWhite, M4(cx + ox, y + 13.8, sz + oz));
    batch.add(new THREE.ConeGeometry(2.4, 5, 4), M.roof, M4(cx, y + 17.7, sz, Math.PI / 4));
    batch.add(box(0.12, 1.4, 0.12), M.iron, M4(cx, y + 20.8, sz));
    batch.add(box(0.8, 0.12, 0.12), M.iron, M4(cx, y + 21.1, sz));
    // bell
    const bell = new THREE.Mesh(new THREE.LatheGeometry([new THREE.Vector2(0.05, 0.8), new THREE.Vector2(0.45, 0.7), new THREE.Vector2(0.55, 0.2), new THREE.Vector2(0.8, -0.05), new THREE.Vector2(0.75, -0.1)], 18), M.brass);
    bell.position.set(cx, y + 13.4, sz);
    bell.castShadow = true;
    scene.add(bell);
    SPOTS.bell = bell;
    SPOTS.chapelDoor = { x: cx, z: sz + 0.2, rot: 0, y: y + 0.2 };
    SPOTS.pulpit = { x: cx + 1, z: cz + 6, rot: 0 };
    SPOTS.sacristy = { x: 336.2, z: 338, rot: -Math.PI / 2 };
    // sacristy shed (restricted zone) behind/right
    gableHouse(batch, M, { x: 334, z: 338, rot: Math.PI / 2, w: 5, d: 4, h: 3, tint: M.paintWhite, porch: false, chimney: false });
    // cemetery
    const gx = P.x - 18, gz = P.z + 30;
    fence(batch, M, [[gx - 14, gz - 10], [gx + 14, gz - 10], [gx + 14, gz + 12], [gx - 14, gz + 12]], true, 0.9);
    for (let i = 0; i < 22; i++) {
      const x = gx - 11 + (i % 6) * 4.3 + R(), z = gz - 7 + Math.floor(i / 6) * 5 + R(), yy = heightAt(x, z);
      if (R() < 0.5) {
        batch.add(box(0.12, 1.3, 0.12), M.darkWood, M4(x, yy + 0.65, z, R() * 0.2, 0, (R() - 0.5) * 0.2));
        batch.add(box(0.7, 0.12, 0.12), M.darkWood, M4(x, yy + 0.95, z, R() * 0.2));
      } else batch.add(box(0.6, 0.9, 0.16, 1), M.grave, M4(x, yy + 0.4, z, (R() - 0.5) * 0.3, 0, (R() - 0.5) * 0.15));
      batch.add(box(0.9, 0.12, 1.9, 1), M.stone, M4(x, yy + 0.02, z - 1.1));
    }
    SPOTS.graves = { x: gx, z: gz - 12 };
    // houses
    for (const [x, z, r] of [[P.x - 30, P.z - 20, 0.4], [P.x + 5, P.z - 32, 0.1], [P.x + 45, P.z - 10, -0.5]]) gableHouse(batch, M, { x, z, rot: r, w: 7, d: 6, h: 3.2, tint: [M.siding, M.paintTeal, M.sidingGrey][Math.floor(R() * 3)] });
    // dock on the lake
    const dir = new THREE.Vector2(P.x - LAKE.x, P.z - LAKE.z).normalize();
    const dx = LAKE.x + dir.x * (LAKE.r - 6), dz = LAKE.z + dir.y * (LAKE.r - 6);
    const rot = Math.atan2(-dir.x, -dir.y);
    for (let i = 0; i < 9; i++) {
      const x = dx - dir.x * (i * 2.2 - 6), z = dz - dir.y * (i * 2.2 - 6);
      batch.add(box(2.2, 0.15, 2.4, 1.2), M.planks, M4(x, 0.7, z, rot));
      PLATFORMS.push({ x0: x - 1.3, z0: z - 1.3, x1: x + 1.3, z1: z + 1.3, y: 0.78 });
      batch.add(cyl(0.12, 0.12, 3, 6), M.darkWood, M4(x + dir.y * 1.1, -0.5, z - dir.x * 1.1));
      batch.add(cyl(0.12, 0.12, 3, 6), M.darkWood, M4(x - dir.y * 1.1, -0.5, z + dir.x * 1.1));
    }
    const boat = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.6, 4, 10, 1, true, 0, Math.PI), M.planks);
    boat.material = M.darkWood;
    boat.rotation.set(Math.PI / 2, 0, Math.PI);
    const bx = dx + dir.x * 9 + dir.y * 3, bz = dz + dir.y * 9 - dir.x * 3;
    boat.position.set(bx, 0.35, bz);
    scene.add(boat);
    DYNAMIC.push({ update(dt, t) { boat.position.y = 0.35 + Math.sin(t * 1.3) * 0.05; boat.rotation.y = Math.sin(t * 0.4) * 0.15; } });
    SPOTS.dock = { x: dx - dir.x * 10, z: dz - dir.y * 10, rot: rot + Math.PI };
  }

  // ===== BLACKROCK CAMP =====
  {
    const P = PLACES.blackrock;
    const fire = campfire(batch, M, scene, P.x, P.z, 1.4);
    SPOTS.gangFire = { x: P.x + 2.2, z: P.z + 1.2, rot: Math.PI * 0.75, sit: true };
    SPOTS.dynamite = { x: P.x + 3.4, z: P.z - 2.5 };
    crate(batch, M, P.x + 3.4, P.z - 2.5, 0.8);
    batch.add(box(0.5, 0.06, 0.5), M.red, M4(P.x + 3.4, heightAt(P.x + 3.4, P.z - 2.5) + 0.83, P.z - 2.5));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3, r = 16 + R() * 6;
      tent(batch, M, P.x + Math.cos(a) * r, P.z + Math.sin(a) * r, -a + Math.PI / 2, 1 + R() * 0.3, i % 2 ? M.canvasDark : M.canvas);
    }
    for (let i = 0; i < 14; i++) { const a = R() * 6.28, r = 6 + R() * 14; R() < 0.5 ? crate(batch, M, P.x + Math.cos(a) * r, P.z + Math.sin(a) * r, 0.8) : barrel(batch, M, P.x + Math.cos(a) * r, P.z + Math.sin(a) * r); }
    wagon(batch, M, P.x - 12, P.z + 8, 1.1, true);
    wagon(batch, M, P.x + 14, P.z + 10, -0.6, false);
    // lookout tower
    {
      const x = P.x - 22, z = P.z - 18, y = heightAt(x, z);
      for (const [ox, oz] of [[-1.5, -1.5], [1.5, -1.5], [-1.5, 1.5], [1.5, 1.5]]) batch.add(box(0.25, 7, 0.25), M.darkWood, M4(x + ox, y + 3.5, z + oz));
      batch.add(box(3.6, 0.2, 3.6), M.planks, M4(x, y + 6.5, z));
      batch.add(box(3.8, 1, 0.1), M.planks, M4(x, y + 7.1, z + 1.8));
      batch.add(box(3.8, 1, 0.1), M.planks, M4(x, y + 7.1, z - 1.8));
      addBox(x - 1.8, z - 1.8, x + 1.8, z + 1.8, { top: y + 7, occlude: false });
      SPOTS.lookout = { x, z: z + 3, rot: 0 };
    }
    HIDING.push({ x: P.x - 12, z: P.z + 5.5, label: 'Covered wagon' });
    SPOTS.gangA = { x: P.x - 8, z: P.z - 10 }; SPOTS.gangB = { x: P.x + 12, z: P.z - 6 }; SPOTS.gangC = { x: P.x + 4, z: P.z + 14 };
    LIGHTS.push(fire);
  }

  // ===== PLAYER CAMP =====
  {
    const P = PLACES.camp;
    tent(batch, M, P.x - 4, P.z - 3, 0.6, 1.1);
    const fire = campfire(batch, M, scene, P.x, P.z, 1);
    batch.add(box(0.9, 0.12, 2.0, 1), M.canvasDark, M4(P.x + 2.5, heightAt(P.x + 2.5, P.z + 1) + 0.08, P.z + 1, 0.3));
    batch.add(cyl(0.18, 0.2, 2.4, 8), M.darkWood, M4(P.x - 1.6, heightAt(P.x - 1.6, P.z + 2.2) + 0.22, P.z + 2.2, 1.2, 0, Math.PI / 2));
    crate(batch, M, P.x + 1.5, P.z - 2.8, 0.7);
    SPOTS.campFire = { x: P.x + 1.6, z: P.z + 0.8 };
  }

  // ===== Telegraph poles along the chapel & east roads =====
  {
    const wireMat = new THREE.LineBasicMaterial({ color: 0x1a1612, transparent: true, opacity: 0.8 });
    for (const roadIdx of [2, 5, 1]) {
      const road = ROADS[roadIdx];
      const pts = [];
      let acc = 0;
      for (let i = 1; i < road.length; i++) {
        const [ax, az] = road[i - 1], [bx, bz] = road[i];
        const seg = Math.hypot(bx - ax, bz - az);
        acc += seg;
        if (acc > 38) {
          acc = 0;
          const nx = -(bz - az) / seg, nz = (bx - ax) / seg;
          const x = bx + nx * 8, z = bz + nz * 8;
          if (Math.hypot(x, z) < 110) continue;
          const y = heightAt(x, z);
          const rot = Math.atan2(bx - ax, bz - az);
          batch.add(box(0.22, 7.5, 0.22, 1), M.darkWood, M4(x, y + 3.75, z));
          batch.add(box(1.6, 0.12, 0.12, 1), M.darkWood, M4(x, y + 7.0, z, rot + Math.PI / 2));
          pts.push([x, y + 7.1, z, rot]);
          addCircle(x, z, 0.2, { top: y + 7.5 });
        }
      }
      for (const off of [-0.65, 0.65]) {
        const lp = [];
        for (let i = 0; i < pts.length - 1; i++) {
          const [ax, ay, az, ar] = pts[i], [bx, by, bz, br] = pts[i + 1];
          const ox = Math.cos(ar) * off, oz = -Math.sin(ar) * off;
          const ox2 = Math.cos(br) * off, oz2 = -Math.sin(br) * off;
          for (let s = 0; s < 8; s++) {
            const t0 = s / 8, t1 = (s + 1) / 8;
            const sag0 = Math.sin(t0 * Math.PI) * 0.9, sag1 = Math.sin(t1 * Math.PI) * 0.9;
            lp.push(ax + ox + (bx + ox2 - ax - ox) * t0, ay + (by - ay) * t0 - sag0, az + oz + (bz + oz2 - az - oz) * t0);
            lp.push(ax + ox + (bx + ox2 - ax - ox) * t1, ay + (by - ay) * t1 - sag1, az + oz + (bz + oz2 - az - oz) * t1);
          }
        }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3));
        scene.add(new THREE.LineSegments(g, wireMat));
      }
    }
  }

  batch.build(scene);

  // town night lights: a few real lights near the main street + emissive everywhere
  for (let i = 0; i < lampPts.length; i += 3) {
    const l = new THREE.PointLight(0xffa850, 0, 18, 1.8);
    l.position.copy(lampPts[i]);
    scene.add(l);
    LIGHTS.push({ light: l, lamp: true });
  }
  return { materials: M };
}

export function updateSettlementLights(M, nightF, t) {
  M.window.emissiveIntensity = nightF * 2.2;
  M.lantern.emissiveIntensity = nightF * 6;
  for (const L of LIGHTS) if (L.lamp) L.light.intensity = nightF * 10 * (0.95 + Math.sin(t * 7 + L.light.position.x) * 0.05);
}
