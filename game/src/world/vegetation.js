import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, hash2, makeNoise, fbm, smoothstep, clamp } from '../util.js';
import { heightAt, slopeAt, roadDistAt, waterDistAt, placeAt, meadowAt } from './terrain.js';
import { WORLD_HALF, WATER_Y } from './layout.js';
import { addCircle } from './colliders.js';

export const windUniforms = { uTime: { value: 0 }, uWind: { value: 0.6 } };

// ---------- Procedural foliage textures ----------
function leafTexture(kind) {
  const S = 256;
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  const r = mulberry32(kind === 'pine' ? 3 : kind === 'sage' ? 9 : 4);
  g.clearRect(0, 0, S, S);
  if (kind === 'pine') {
    // a drooping bough: stem + many needles
    for (let b = 0; b < 3; b++) {
      const ox = 40 + b * 70, oy = 30 + r() * 30;
      g.strokeStyle = 'rgb(70,50,35)'; g.lineWidth = 3;
      g.beginPath(); g.moveTo(ox, oy); g.quadraticCurveTo(ox + 10, oy + 100, ox - 5, oy + 210); g.stroke();
      for (let i = 0; i < 220; i++) {
        const t = r();
        const sx = ox + 10 * t * (1 - t) * 4 - 5 * t, sy = oy + t * 210;
        const ang = (r() < 0.5 ? -1 : 1) * (0.5 + r() * 0.9) + Math.PI / 2;
        const len = 12 + r() * 26 * (1 - t * 0.5);
        const shade = 0.6 + r() * 0.6;
        g.strokeStyle = `rgb(${(38 * shade) | 0},${(70 * shade) | 0},${(40 * shade) | 0})`;
        g.lineWidth = 2;
        g.beginPath(); g.moveTo(sx, sy); g.lineTo(sx + Math.cos(ang) * len, sy + Math.sin(ang) * len * 0.6 + 6); g.stroke();
      }
    }
  } else {
    const base = kind === 'sage' ? [118, 128, 96] : [88, 120, 46];
    const n = kind === 'sage' ? 500 : 340;
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2, d = Math.pow(r(), 0.6) * S * 0.46;
      const x = S / 2 + Math.cos(a) * d, y = S / 2 + Math.sin(a) * d;
      const s = kind === 'sage' ? 4 + r() * 6 : 7 + r() * 9;
      const sh = 0.55 + r() * 0.65;
      g.fillStyle = `rgb(${(base[0] * sh) | 0},${(base[1] * sh) | 0},${(base[2] * sh) | 0})`;
      g.save(); g.translate(x, y); g.rotate(r() * 6.28);
      g.beginPath(); g.ellipse(0, 0, s, s * 0.5, 0, 0, Math.PI * 2); g.fill();
      g.restore();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// ---------- Geometry builders ----------
function card(w, h, center, normal, up, outN) {
  // quad centered at `center`, facing `normal`, with given up vector; vertex normals = outN (for soft lighting)
  const right = new THREE.Vector3().crossVectors(up, normal).normalize();
  const u = new THREE.Vector3().crossVectors(normal, right).normalize();
  const p = [];
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (const [a, b] of corners) p.push(center.clone().addScaledVector(right, a * w / 2).addScaledVector(u, b * h / 2));
  const pos = new Float32Array([...p[0].toArray(), ...p[1].toArray(), ...p[2].toArray(), ...p[0].toArray(), ...p[2].toArray(), ...p[3].toArray()]);
  const uv = new Float32Array([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]);
  const nrm = new Float32Array(18);
  for (let i = 0; i < 6; i++) nrm.set(outN.toArray(), i * 3);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

function cottonwoodCrown(seed) {
  const r = mulberry32(seed);
  const parts = [];
  const blobs = 5 + Math.floor(r() * 3);
  const crownC = new THREE.Vector3(0, 7.5, 0);
  for (let b = 0; b < blobs; b++) {
    const c = new THREE.Vector3((r() - 0.5) * 4.5, 6 + r() * 4.5, (r() - 0.5) * 4.5);
    const rad = 1.8 + r() * 1.4;
    const ico = new THREE.IcosahedronGeometry(rad, 1);
    const pa = ico.attributes.position;
    const used = new Set();
    for (let i = 0; i < pa.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(pa, i);
      const k = v.toArray().map((x) => x.toFixed(2)).join();
      if (used.has(k)) continue; used.add(k);
      const n = v.clone().normalize();
      const center = c.clone().add(v.multiplyScalar(0.85));
      const outN = center.clone().sub(crownC).normalize().lerp(new THREE.Vector3(0, 1, 0), 0.25).normalize();
      const up = new THREE.Vector3(r() - 0.5, 1, r() - 0.5).normalize();
      const s = rad * (1.0 + r() * 0.5);
      parts.push(card(s, s, center, n, Math.abs(n.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : up, outN));
    }
  }
  return mergeGeometries(parts);
}

function pineCrown(seed) {
  const r = mulberry32(seed);
  const parts = [];
  const H = 13;
  const tiers = 11;
  for (let t = 0; t < tiers; t++) {
    const y = 2.6 + (t / tiers) * (H - 2.6);
    const radius = (1 - t / tiers) * 3.4 + 0.4;
    const n = Math.max(4, Math.round(9 - t * 0.5));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + r() * 0.6 + t;
      const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      const center = dir.clone().multiplyScalar(radius * 0.5).add(new THREE.Vector3(0, y - 0.35, 0));
      // card lies along the branch, tilted downward, facing mostly up/out
      const normal = new THREE.Vector3(0, 1, 0).addScaledVector(dir, 0.55).normalize();
      const up = dir.clone().add(new THREE.Vector3(0, -0.35, 0)).normalize();
      const outN = dir.clone().multiplyScalar(0.8).add(new THREE.Vector3(0, 0.6, 0)).normalize();
      parts.push(card(radius * 0.75, radius * 1.15, center, normal, up, outN));
      // a vertical card for volume from the side
      const n2 = new THREE.Vector3(-dir.z, 0, dir.x);
      parts.push(card(radius * 0.9, radius * 0.9, center.clone().add(new THREE.Vector3(0, 0.15, 0)), n2, new THREE.Vector3(0, 1, 0), outN));
    }
  }
  // top spike
  parts.push(card(1.2, 2.4, new THREE.Vector3(0, H + 0.5, 0), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 1, 0)));
  parts.push(card(1.2, 2.4, new THREE.Vector3(0, H + 0.5, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 1, 0)));
  return mergeGeometries(parts);
}

function sageGeo() {
  const parts = [];
  const r = mulberry32(12);
  for (let i = 0; i < 7; i++) {
    const a = r() * 6.28;
    const n = new THREE.Vector3(Math.cos(a), 0.3 + r() * 0.5, Math.sin(a)).normalize();
    const c = new THREE.Vector3((r() - 0.5) * 0.5, 0.45 + r() * 0.2, (r() - 0.5) * 0.5);
    parts.push(card(1.2, 1.0, c, n, new THREE.Vector3(0, 1, 0), new THREE.Vector3(c.x, 0.8, c.z).normalize()));
  }
  return mergeGeometries(parts);
}

function rockGeo(seed) {
  const g = new THREE.IcosahedronGeometry(1, 3);
  const n = makeNoise(seed);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const d = 1 + fbm(n, v.x * 1.3, v.y * 1.3 + v.z, 4) * 0.35;
    v.multiplyScalar(d);
    v.y *= 0.65;
    if (v.y < -0.2) v.y = -0.2 + (v.y + 0.2) * 0.3;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  // planar uv projection
  const uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) * 0.6 + p.getZ(i) * 0.3, p.getY(i) * 0.6);
  return g;
}

// Wind sway shader injection for foliage cards.
function addWind(mat, strength, heightRef) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = windUniforms.uTime;
    sh.uniforms.uWind = windUniforms.uWind;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime; uniform float uWind;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      {
        vec3 ip = vec3(0.0);
        #ifdef USE_INSTANCING
          ip = instanceMatrix[3].xyz;
        #endif
        float hf = clamp(position.y / ${heightRef.toFixed(1)}, 0.0, 1.0);
        float ph = ip.x * 0.07 + ip.z * 0.05;
        float sway = (sin(uTime * 1.3 + ph) * 0.6 + sin(uTime * 2.7 + ph * 1.7 + position.x) * 0.25) * uWind * ${strength.toFixed(3)};
        transformed.x += sway * hf * hf;
        transformed.z += sway * 0.6 * hf * hf * cos(ph);
      }`);
  };
  mat.customProgramCacheKey = () => 'wind' + strength + heightRef;
}

// ---------- Scatter ----------
const CHUNK = 300;
export function buildVegetation(scene, tex) {
  const rnd = mulberry32(2024);
  const forest = makeNoise(91), noiseB = makeNoise(92);
  const lists = { pine: [], cotton: [], sage: [], rock: [], boulder: [] };
  const STEP = 7;
  for (let z = -WORLD_HALF + 20; z < WORLD_HALF - 20; z += STEP) {
    for (let x = -WORLD_HALF + 20; x < WORLD_HALF - 20; x += STEP) {
      const px = x + (rnd() - 0.5) * STEP, pz = z + (rnd() - 0.5) * STEP;
      const h = heightAt(px, pz);
      if (h < WATER_Y + 0.6) continue;
      const rd = roadDistAt(px, pz), wd = waterDistAt(px, pz), pl = placeAt(px, pz);
      if (rd < 3 || pl > 0.15) continue;
      const sl = slopeAt(px, pz);
      const f = fbm(forest, px / 260, pz / 260, 4);
      const north = smoothstep(0, -500, pz);
      const pineD = (smoothstep(-0.05, 0.4, f) * 0.5 + north * 0.35 + smoothstep(40, 160, h) * 0.6) * (1 - smoothstep(190, 240, h));
      const r = rnd();
      if (sl < 1.1 && r < pineD * 0.42) { lists.pine.push([px, h, pz, 0.7 + rnd() * 0.6, rnd() * 6.28]); addCircle(px, pz, 0.45, { top: h + 10 }); continue; }
      const nearWater = smoothstep(55, 6, wd);
      const cottonD = nearWater * 0.35 + smoothstep(0.3, 0.6, fbm(noiseB, px / 120, pz / 120, 3)) * 0.05;
      if (sl < 0.6 && r < cottonD && wd > 2.5) { lists.cotton.push([px, h, pz, 0.8 + rnd() * 0.5, rnd() * 6.28]); addCircle(px, pz, 0.55, { top: h + 9 }); continue; }
      const dry = clamp(0.4 + (px - pz) / 1500, 0, 1);
      if (sl < 0.9 && rnd() < 0.09 + dry * 0.12) lists.sage.push([px, h, pz, 0.6 + rnd() * 0.8, rnd() * 6.28]);
      if (rnd() < 0.008 + smoothstep(0.5, 1.2, sl) * 0.1 + smoothstep(0.3, 0.9, -fbm(noiseB, px / 70, pz / 70, 2)) * 0.03) {
        const s = 0.5 + Math.pow(rnd(), 3) * 3.5;
        lists.rock.push([px, h - s * 0.15, pz, s, rnd() * 6.28]);
        if (s > 1.2) addCircle(px, pz, s * 0.9, { top: h + s * 0.7 });
      }
    }
  }

  const leafMat = new THREE.MeshStandardMaterial({ map: leafTexture('leaf'), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.85, color: 0xc8d890 });
  const pineMat = new THREE.MeshStandardMaterial({ map: leafTexture('pine'), alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.9, color: 0xa0b08a });
  const sageMat = new THREE.MeshStandardMaterial({ map: leafTexture('sage'), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.95, color: 0xd8dcc0 });
  addWind(leafMat, 0.35, 12); addWind(pineMat, 0.25, 14); addWind(sageMat, 0.08, 1);
  const barkMat = new THREE.MeshStandardMaterial({ map: tex.bark_c, normalMap: tex.bark_n, roughness: 0.95, color: 0x9a8a78 });
  const rockMat = new THREE.MeshStandardMaterial({ map: tex.rock_c, normalMap: tex.rock_n, roughness: 0.85, color: 0xb8a088 });

  const pineTrunk = new THREE.CylinderGeometry(0.12, 0.38, 14, 7); pineTrunk.translate(0, 7, 0);
  const cottonTrunk = (() => {
    const a = new THREE.CylinderGeometry(0.28, 0.5, 6.5, 8); a.translate(0, 3.25, 0);
    const b = new THREE.CylinderGeometry(0.1, 0.22, 4, 6); b.rotateZ(0.6); b.translate(1.0, 7.0, 0);
    const c = new THREE.CylinderGeometry(0.1, 0.2, 4, 6); c.rotateZ(-0.5); c.rotateY(2); c.translate(-0.6, 7.2, 0.8);
    const g = mergeGeometries([a, b, c]);
    const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2, uv.getY(i) * 3);
    return g;
  })();
  { const uv = pineTrunk.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2, uv.getY(i) * 6); }

  const species = [
    { list: lists.pine, parts: [[pineTrunk, barkMat], [pineCrown(7), pineMat]] },
    { list: lists.cotton, parts: [[cottonTrunk, barkMat], [cottonwoodCrown(5), leafMat]] },
    { list: lists.sage, parts: [[sageGeo(), sageMat]], noShadowCast: false, small: true },
    { list: lists.rock, parts: [[rockGeo(3), rockMat]] },
  ];

  const group = new THREE.Group();
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3(), col = new THREE.Color();
  const nChunk = Math.ceil((WORLD_HALF * 2) / CHUNK);
  for (const sp of species) {
    const buckets = new Map();
    for (const it of sp.list) {
      const k = Math.floor((it[0] + WORLD_HALF) / CHUNK) * nChunk + Math.floor((it[2] + WORLD_HALF) / CHUNK);
      if (!buckets.has(k)) buckets.set(k, []);
      buckets.get(k).push(it);
    }
    for (const items of buckets.values()) {
      for (const [geo, mat] of sp.parts) {
        const im = new THREE.InstancedMesh(geo, mat, items.length);
        items.forEach((it, i) => {
          q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, it[4]);
          const s = it[3];
          sc.set(s, s * (sp.list === lists.rock ? 0.8 + hash2(i, 3) * 0.6 : 1), s);
          ps.set(it[0], it[1] - 0.1, it[2]);
          m4.compose(ps, q, sc);
          im.setMatrixAt(i, m4);
          const v = 0.82 + hash2(i, items.length) * 0.32;
          col.setRGB(v * (0.95 + hash2(i, 7) * 0.1), v, v * (0.9 + hash2(i, 9) * 0.15));
          im.setColorAt(i, col);
        });
        im.castShadow = !sp.small;
        im.receiveShadow = true;
        im.computeBoundingSphere();
        group.add(im);
      }
    }
  }
  scene.add(group);
  return { group, lists };
}

// ---------- Grass that streams around the player ----------
export class GrassField {
  constructor(scene, tex) {
    this.R = 58;
    this.spacing = 0.5;
    const blades = [];
    const r = mulberry32(77);
    for (let b = 0; b < 9; b++) {
      const w = 0.028 + r() * 0.02, h = 0.32 + r() * 0.3;
      const a = r() * Math.PI, ox = (r() - 0.5) * 0.45, oz = (r() - 0.5) * 0.45, lean = (r() - 0.5) * 0.5;
      const pos = [], uv = [];
      const segs = 3;
      for (let s = 0; s <= segs; s++) {
        const t = s / segs, ww = w * (1 - t * 0.92);
        const bend = lean * t * t;
        const cx = ox + Math.cos(a + 1.57) * bend, cz = oz + Math.sin(a + 1.57) * bend;
        pos.push(cx - Math.cos(a) * ww, t * h, cz - Math.sin(a) * ww, cx + Math.cos(a) * ww, t * h, cz + Math.sin(a) * ww);
        uv.push(0, t, 1, t);
      }
      const idx = [];
      for (let s = 0; s < segs; s++) { const i = s * 2; idx.push(i, i + 1, i + 3, i, i + 3, i + 2); }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(pos.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
      g.setIndex(idx);
      blades.push(g);
    }
    const geo = mergeGeometries(blades);
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, side: THREE.DoubleSide });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = windUniforms.uTime; sh.uniforms.uWind = windUniforms.uWind;
      sh.uniforms.uCenter = this.centerU; sh.uniforms.uR = { value: this.R };
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime, uWind, uR; uniform vec3 uCenter; varying float vH;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 ip = instanceMatrix[3].xyz;
        float dist = distance(ip.xz, uCenter.xz);
        float fade = 1.0 - smoothstep(uR * 0.72, uR, dist);
        transformed.y *= fade;
        vH = uv.y;
        float ph = ip.x * 0.21 + ip.z * 0.17;
        float gust = sin(uTime * 0.6 + ip.x * 0.02 + ip.z * 0.015) * 0.5 + 0.5;
        float w = (sin(uTime * 2.1 + ph) * 0.35 + gust * 0.8) * uWind * uv.y * uv.y * 0.45;
        transformed.x += w; transformed.z += w * 0.4;`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vH;')
        .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb *= mix(vec3(0.16, 0.17, 0.06), vec3(0.78, 0.72, 0.36), vH);`);
    };
    this.centerU = { value: new THREE.Vector3(1e9, 0, 0) };
    const side = Math.ceil((this.R * 2) / this.spacing);
    this.max = Math.floor(side * side * 0.8);
    this.mesh = new THREE.InstancedMesh(geo, mat, this.max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = false;
    this.mesh.count = 0;
    scene.add(this.mesh);
    this.last = new THREE.Vector3(1e9, 0, 0);
    this.density = 1;
  }

  update(focus) {
    if (this.last.distanceToSquared(focus) < 12 * 12) return;
    this.last.copy(focus);
    this.centerU.value.copy(focus);
    const sp = this.spacing / Math.sqrt(this.density);
    const R = this.R, R2 = R * R;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), col = new THREE.Color();
    const i0 = Math.floor((focus.x - R) / sp), i1 = Math.floor((focus.x + R) / sp);
    const j0 = Math.floor((focus.z - R) / sp), j1 = Math.floor((focus.z + R) / sp);
    let n = 0;
    for (let j = j0; j <= j1 && n < this.max; j++) {
      for (let i = i0; i <= i1 && n < this.max; i++) {
        const hx = hash2(i, j), hz = hash2(j + 999, i);
        const x = (i + hx) * sp, z = (j + hz) * sp;
        const dx = x - focus.x, dz = z - focus.z;
        if (dx * dx + dz * dz > R2) continue;
        const rd = roadDistAt(x, z);
        if (rd < 0.5) continue;
        const pl = placeAt(x, z);
        const md = meadowAt(x, z);
        const dens = (1 - smoothstep(0.2, 0.9, pl)) * smoothstep(0.5, 3, rd) * (0.55 + md * 0.45);
        if (hash2(i * 3 + 1, j * 7 + 5) > dens) continue;
        const h = heightAt(x, z);
        if (h < WATER_Y + 0.25) continue;
        const sl = slopeAt(x, z);
        if (sl > 0.85 || h > 190) continue;
        q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, hash2(i, j * 3) * 6.28);
        const sc = 0.6 + hash2(i * 5, j) * 0.5 + md * 0.3;
        s.set(sc, sc * (0.7 + md * 0.6), sc);
        p.set(x, h - 0.03, z);
        m4.compose(p, q, s);
        this.mesh.setMatrixAt(n, m4);
        const dry = clamp(0.35 + (x - z) / 1400 + md * 0.3, 0, 1);
        const v = 0.8 + hash2(j, i) * 0.35;
        col.setRGB(v * (0.85 + dry * 0.35), v * (0.98 - dry * 0.05), v * (0.75 - dry * 0.25));
        this.mesh.setColorAt(n, col);
        n++;
      }
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
