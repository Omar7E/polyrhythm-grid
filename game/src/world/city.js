// Port Meridian: a deterministic city generated block by block, so any chunk
// can be built (or rebuilt after being unloaded) on demand by the streamer.
import * as THREE from 'three';
import { CITY, CITY_PLACES, CHUNK, HIGHWAY } from './layout.js';
import { heightAt, coastX } from './terrain.js';
import { mulberry32, clamp, smoothstep } from '../util.js';

export const cityUniforms = { uNight: { value: 0 }, uTime: { value: 0 } };

const B = CITY.block, ST = CITY.street;
const hashI = (i, j) => ((i * 73856093) ^ (j * 19349663)) >>> 0;

// ------------------------------------------------------------ materials
let buildingMat = null;
export function getBuildingMaterial() {
  if (buildingMat) return buildingMat;
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.05 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = cityUniforms.uNight;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aKind;\nattribute float aSeed;\nvarying float vKind;\nvarying float vSeed;\nvarying vec3 vWP;\nvarying vec3 vWN;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvKind = aKind; vSeed = aSeed;\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uNight;
varying float vKind; varying float vSeed; varying vec3 vWP; varying vec3 vWN;
float bh(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float winM; float litM; float roofM;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  vec3 n = normalize(vWN);
  float wall = 1.0 - step(0.5, abs(n.y));
  roofM = step(0.5, n.y);
  float u = dot(vWP.xz, vec2(-n.z, n.x));
  float k = vKind;
  float colW = k < 0.5 ? 3.3 : k < 1.5 ? 1.9 : k < 2.5 ? 3.9 : 7.0;
  float flH = k < 1.5 ? 3.7 : 3.1;
  vec2 c = vec2(u / colW, vWP.y / flH);
  vec2 f = fract(c);
  float w;
  if (k < 0.5) w = step(0.16, f.x) * step(f.x, 0.84) * step(0.3, f.y) * step(f.y, 0.86);
  else if (k < 1.5) w = step(0.04, f.x) * step(f.x, 0.96) * step(0.12, f.y) * step(f.y, 0.97);
  else if (k < 2.5) w = step(0.3, f.x) * step(f.x, 0.7) * step(0.3, f.y) * step(f.y, 0.82);
  else if (k < 3.5) w = step(0.1, f.x) * step(f.x, 0.9) * step(0.78, f.y) * step(f.y, 0.92) * step(fract(c.y / 3.0), 0.34);
  else w = 0.0;
  winM = w * wall;
  float cellR = bh(floor(c) + vSeed * 13.7);
  litM = step(0.58 - uNight * 0.2, cellR) * uNight;
  vec3 glass = k > 0.5 && k < 1.5 ? vec3(0.16, 0.22, 0.27) : vec3(0.09, 0.11, 0.13);
  glass += vec3(0.05) * cellR;
  diffuseColor.rgb = mix(diffuseColor.rgb, glass, winM);
  diffuseColor.rgb *= mix(1.0, 0.55, roofM);
  // grime toward the street
  diffuseColor.rgb *= mix(0.78, 1.0, smoothstep(0.0, 9.0, vWP.y - 5.0) * 0.6 + 0.4);
}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.12, winM);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0.55, winM);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += winM * litM * mix(vec3(1.0, 0.78, 0.5), vec3(0.75, 0.85, 1.0), step(0.8, bh(floor(vec2(vSeed, 3.0))))) * 1.6;');
  };
  buildingMat = m;
  return m;
}

let groundMat = null;
function getGroundMaterial() {
  if (groundMat) return groundMat;
  const m = new THREE.MeshStandardMaterial({ color: 0x2e3033, roughness: 0.92 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = cityUniforms.uNight;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGP;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvGP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vGP;
float gh(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float gn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(gh(i),gh(i+vec2(1,0)),f.x),mix(gh(i+vec2(0,1)),gh(i+vec2(1,1)),f.x),f.y); }
float wetG;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  vec2 p = vGP.xz - vec2(${CITY.x0.toFixed(1)}, ${CITY.z0.toFixed(1)});
  vec2 m = mod(p, ${B.toFixed(1)});
  // distance from the middle of the nearest street, per axis
  vec2 sd = abs(m - ${(ST / 2).toFixed(1)});
  float onX = step(sd.x, ${(ST / 2).toFixed(1)}), onZ = step(sd.y, ${(ST / 2).toFixed(1)});
  float street = max(onX, onZ);
  float inter = onX * onZ;
  float tex = gn(vGP.xz * 0.7) * 0.5 + gn(vGP.xz * 3.1) * 0.3 + gn(vGP.xz * 0.05) * 0.4;
  vec3 asphalt = vec3(0.13, 0.135, 0.145) * (0.8 + tex * 0.35);
  vec3 walk = vec3(0.42, 0.41, 0.39) * (0.85 + tex * 0.2);
  // paving joints on the sidewalk
  vec2 pj = fract(vGP.xz / 1.5);
  walk *= 1.0 - 0.18 * (step(pj.x, 0.04) + step(pj.y, 0.04));
  vec3 col = mix(walk, asphalt, street);
  // centre lines (double yellow) and lane dashes (white), not inside junctions
  float cx = step(abs(sd.x - 0.0), 0.12) + step(abs(sd.x - 0.35), 0.1);
  float cz = step(abs(sd.y - 0.0), 0.12) + step(abs(sd.y - 0.35), 0.1);
  col = mix(col, vec3(0.75, 0.6, 0.15), clamp(cx * onX * (1.0 - onZ) + cz * onZ * (1.0 - onX), 0.0, 1.0) * 0.85);
  float dashX = step(abs(sd.x - 4.5), 0.08) * step(0.5, fract(vGP.z / 6.0));
  float dashZ = step(abs(sd.y - 4.5), 0.08) * step(0.5, fract(vGP.x / 6.0));
  col = mix(col, vec3(0.8), clamp(dashX * onX * (1.0 - onZ) + dashZ * onZ * (1.0 - onX), 0.0, 1.0) * 0.8);
  // zebra crossings at the mouth of each junction
  float zx = onX * (1.0 - onZ) * step(sd.y - ${(ST / 2).toFixed(1)}, 4.0) * step(0.0, sd.y - ${(ST / 2).toFixed(1)}) * step(0.5, fract(vGP.x / 1.2));
  float zz = onZ * (1.0 - onX) * step(sd.x - ${(ST / 2).toFixed(1)}, 4.0) * step(0.0, sd.x - ${(ST / 2).toFixed(1)}) * step(0.5, fract(vGP.z / 1.2));
  col = mix(col, vec3(0.82), clamp(zx + zz, 0.0, 1.0) * 0.75);
  diffuseColor.rgb = col;
  wetG = street;
}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.85, 0.7, wetG);');
  };
  groundMat = m;
  return m;
}

// ------------------------------------------------------------ layout
export function cityBlocks() {
  const nx = Math.floor((CITY.x1 - CITY.x0) / B), nz = Math.floor((CITY.z1 - CITY.z0) / B);
  return { nx, nz };
}
export function blockRect(bi, bj) {
  const x0 = CITY.x0 + bi * B + ST, z0 = CITY.z0 + bj * B + ST;
  return { x0, z0, x1: x0 + B - ST, z1: z0 + B - ST, cx: x0 + (B - ST) / 2, cz: z0 + (B - ST) / 2 };
}
// street centre lines (for traffic and pedestrians)
export function streetLinesX() { const out = []; for (let i = 0; i <= cityBlocks().nx; i++) out.push(CITY.x0 + i * B + ST / 2); return out; }
export function streetLinesZ() { const out = []; for (let j = 0; j <= cityBlocks().nz; j++) out.push(CITY.z0 + j * B + ST / 2); return out; }

const LAND = Object.values(CITY_PLACES);
function landmarkIn(r) {
  for (const p of LAND) if (p.x > r.x0 - 1 && p.x < r.x1 + 1 && p.z > r.z0 - 1 && p.z < r.z1 + 1) return p;
  return null;
}

const PALETTE = {
  office: [0x8a8f96, 0x9a978e, 0x6f747c, 0xb0aa9c, 0x7c8088, 0xa49c8c],
  glass: [0x5a6a78, 0x6a7a86, 0x4c5866, 0x7a8894],
  brick: [0x8a4a3a, 0x7a3e32, 0x9a6a54, 0x6a4a3e, 0xa88a6a, 0x8a7a6a],
  ware: [0x6a7078, 0x7a5a48, 0x56606a, 0x8a8478, 0x4a5a6a],
};

// Buildings of one block: [{x0,z0,x1,z1,h,kind,color,name?,extra?}]
export function blockBuildings(bi, bj) {
  const r = blockRect(bi, bj);
  const rnd = mulberry32(hashI(bi + 101, bj + 977));
  const out = [];
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const lm = landmarkIn(r);
  const dDown = Math.hypot(r.cx - CITY_PLACES.tower.x, r.cz - CITY_PLACES.tower.z);
  const coast = coastX(r.cz);
  if (r.x1 > coast - 30) return out; // the harbour edge stays open
  if (lm === CITY_PLACES.park) return out;
  const docks = r.cx > 3440;
  if (lm === CITY_PLACES.tower) {
    const s = 26;
    out.push({ x0: r.cx - s, z0: r.cz - s, x1: r.cx + s, z1: r.cz + s, h: 34, kind: 0, color: 0x9a9890 });
    out.push({ x0: r.cx - 20, z0: r.cz - 20, x1: r.cx + 20, z1: r.cz + 20, h: 190, kind: 1, color: 0x58687a, name: 'tower' });
    out.push({ x0: r.cx - 14, z0: r.cz - 14, x1: r.cx + 14, z1: r.cz + 14, h: 252, kind: 1, color: 0x607284 });
    out.push({ x0: r.cx - 1, z0: r.cz - 1, x1: r.cx + 1, z1: r.cz + 1, h: 300, kind: 4, color: 0x888888 });
    return out;
  }
  if (lm === CITY_PLACES.hotel) {
    out.push({ x0: r.x0 + 6, z0: r.z0 + 14, x1: r.x1 - 6, z1: r.z1 - 22, h: 64, kind: 0, color: 0xd8cdb4, name: 'hotel' });
    out.push({ x0: r.cx - 9, z0: r.z1 - 22, x1: r.cx + 9, z1: r.z1 - 14, h: 5, kind: 4, color: 0x2a2420 });
    return out;
  }
  if (lm === CITY_PLACES.precinct) {
    out.push({ x0: r.x0 + 10, z0: r.z0 + 10, x1: r.x1 - 10, z1: r.cz + 10, h: 20, kind: 0, color: 0x7a8696, name: 'precinct' });
    return out;
  }
  if (lm === CITY_PLACES.club) {
    out.push({ x0: r.x0 + 14, z0: r.z0 + 20, x1: r.x1 - 14, z1: r.z1 - 10, h: 11, kind: 4, color: 0x1a1a20, name: 'club' });
    out.push({ x0: r.x0 + 2, z0: r.z0 + 2, x1: r.x0 + 28, z1: r.z0 + 18, h: 16, kind: 2, color: 0x6a4a3e });
    return out;
  }
  if (lm === CITY_PLACES.safehouse) {
    out.push({ x0: r.x0 + 4, z0: r.z0 + 4, x1: r.x0 + 34, z1: r.z0 + 26, h: 12, kind: 2, color: 0x8a6a5a, name: 'safehouse' });
  }
  if (docks) {
    const n = 1 + Math.floor(rnd() * 2);
    for (let k = 0; k < n; k++) {
      const z0 = r.z0 + 6 + k * (B - ST) / n, z1 = z0 + (B - ST) / n - 14;
      out.push({ x0: r.x0 + 8, z0, x1: r.x1 - 18, z1, h: 9 + rnd() * 6, kind: 3, color: pick(PALETTE.ware) });
    }
    return out;
  }
  const down = dDown < 330, mid = dDown < 720;
  const lots = down ? 2 : mid ? (rnd() < 0.5 ? 2 : 3) : 3;
  const L = (B - ST) / lots;
  for (let a = 0; a < lots; a++) for (let b = 0; b < lots; b++) {
    if (lm === CITY_PLACES.safehouse && a === 0 && b === 0) continue;
    if (!down && rnd() < 0.08) continue; // a gap: parking lot
    const inset = down ? 2 + rnd() * 3 : 1 + rnd() * 2;
    const x0 = r.x0 + a * L + inset, z0 = r.z0 + b * L + inset, x1 = r.x0 + (a + 1) * L - inset, z1 = r.z0 + (b + 1) * L - inset;
    let h, kind, color;
    if (down) { h = 60 + Math.pow(rnd(), 1.4) * 150 * smoothstep(380, 60, dDown) + rnd() * 30; kind = rnd() < 0.6 ? 1 : 0; color = kind === 1 ? pick(PALETTE.glass) : pick(PALETTE.office); }
    else if (mid) { h = 16 + rnd() * 40; kind = rnd() < 0.55 ? 0 : 2; color = kind === 0 ? pick(PALETTE.office) : pick(PALETTE.brick); }
    else { h = 8 + rnd() * 14; kind = 2; color = pick(PALETTE.brick); }
    out.push({ x0, z0, x1, z1, h, kind, color });
    // setback crown on tall buildings
    if (h > 70 && rnd() < 0.7) {
      const s = 0.18 + rnd() * 0.12, w = x1 - x0, d = z1 - z0;
      out.push({ x0: x0 + w * s, z0: z0 + d * s, x1: x1 - w * s, z1: z1 - d * s, h: h + 10 + rnd() * 30, kind, color });
    }
  }
  return out;
}

// ------------------------------------------------------------ geometry
function pushBox(G, b, y0) {
  const { x0, z0, x1, z1 } = b, y1 = y0 + b.h;
  const col = new THREE.Color(b.color);
  const seed = (Math.abs(x0 * 7.13 + z0 * 3.71) % 97) / 97;
  const faces = [
    // +x
    [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0]],
    // -x
    [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0]],
    // +z
    [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1]],
    // -z
    [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1]],
    // top
    [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0]],
  ];
  for (const f of faces) {
    const base = G.pos.length / 3;
    for (let k = 0; k < 4; k++) { G.pos.push(...f[k]); G.nor.push(...f[4]); G.col.push(col.r, col.g, col.b); G.kind.push(b.kind); G.seed.push(seed); }
    G.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
}
function finish(G) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(G.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(G.nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(G.col, 3));
  g.setAttribute('aKind', new THREE.Float32BufferAttribute(G.kind, 1));
  g.setAttribute('aSeed', new THREE.Float32BufferAttribute(G.seed, 1));
  g.setIndex(G.idx);
  g.computeBoundingSphere();
  return g;
}

// All buildings whose block centre lies in chunk (ci, cj), as one mesh.
export function buildCityChunk(ci, cj, opts = {}) {
  const minH = opts.minHeight || 0;
  const x0 = ci * CHUNK, z0 = cj * CHUNK, x1 = x0 + CHUNK, z1 = z0 + CHUNK;
  const { nx, nz } = cityBlocks();
  const G = { pos: [], nor: [], col: [], kind: [], seed: [], idx: [] };
  const footprints = [];
  const named = [];
  for (let bi = 0; bi < nx; bi++) for (let bj = 0; bj < nz; bj++) {
    const r = blockRect(bi, bj);
    if (r.cx < x0 || r.cx >= x1 || r.cz < z0 || r.cz >= z1) continue;
    if (r.x1 > coastX(r.cz) - 30) continue;
    // kerb slab
    if (!minH) pushBox(G, { x0: r.x0, z0: r.z0, x1: r.x1, z1: r.z1, h: 0.14, kind: 4, color: 0x8a8884 }, CITY.y);
    for (const b of blockBuildings(bi, bj)) {
      if (b.h < minH) continue;
      pushBox(G, b, CITY.y - 0.5);
      if (b.h > 3 && (b.x1 - b.x0) > 2) footprints.push(b);
      if (b.name) named.push(b);
    }
  }
  if (!G.pos.length) return null;
  const mesh = new THREE.Mesh(finish(G), getBuildingMaterial());
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  return { mesh, footprints, named };
}

// One big street surface for the whole city.
export function buildCityGround() {
  const w = CITY.x1 - CITY.x0 + 40, d = CITY.z1 - CITY.z0 + 40;
  const g = new THREE.PlaneGeometry(w, d, 1, 1); g.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(g, getGroundMaterial());
  m.position.set((CITY.x0 + CITY.x1) / 2, CITY.y + 0.03, (CITY.z0 + CITY.z1) / 2);
  m.receiveShadow = true;
  return m;
}

// Highway 9 ribbon from the valley to the city edge.
export function buildHighway() {
  const pts = HIGHWAY.filter((p) => p[0] <= CITY.x0 + 10);
  const W = 8;
  const pos = [], uv = [], idx = [];
  let acc = 0;
  for (let k = 0; k < pts.length; k++) {
    const [x, z] = pts[k];
    const [nx2, nz2] = pts[Math.min(k + 1, pts.length - 1)], [px, pz] = pts[Math.max(k - 1, 0)];
    let tx = nx2 - px, tz = nz2 - pz; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
    if (k) acc += Math.hypot(x - pts[k - 1][0], z - pts[k - 1][1]);
    for (const s of [-1, 1]) {
      const vx = x - tz * W * s, vz = z + tx * W * s;
      pos.push(vx, heightAt(vx, vz) + 0.25, vz);
      uv.push(s < 0 ? 0 : 1, acc / 8);
    }
    if (k) { const b = (k - 1) * 2; idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  const c = document.createElement('canvas'); c.width = 128; c.height = 256;
  const x = c.getContext('2d');
  x.fillStyle = '#2a2b2e'; x.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 1600; i++) { const v = 30 + Math.random() * 30; x.fillStyle = `rgb(${v},${v},${v + 3})`; x.fillRect(Math.random() * 128, Math.random() * 256, 2, 2); }
  x.fillStyle = '#c9a227'; x.fillRect(61, 0, 2, 256); x.fillRect(65, 0, 2, 256);
  x.fillStyle = '#d8d8d8'; x.fillRect(4, 0, 3, 256); x.fillRect(121, 0, 3, 256);
  x.fillRect(31, 0, 2, 120); x.fillRect(95, 0, 2, 120);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: t, roughness: 0.88, polygonOffset: true, polygonOffsetFactor: -2, side: THREE.DoubleSide }));
  m.receiveShadow = true;
  return m;
}

// Lit sign on a canvas.
export function makeSign(text, { w = 6, h = 1.4, bg = '#111', fg = '#fff', glow = false, font = 'Oswald' } = {}) {
  const c = document.createElement('canvas'); c.width = 512; c.height = Math.round(512 * h / w);
  const x = c.getContext('2d');
  x.fillStyle = bg; x.fillRect(0, 0, c.width, c.height);
  x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle';
  let fs = c.height * 0.62; x.font = `600 ${fs}px ${font}, sans-serif`;
  while (x.measureText(text).width > c.width * 0.9 && fs > 8) { fs -= 2; x.font = `600 ${fs}px ${font}, sans-serif`; }
  if (glow) { x.shadowColor = fg; x.shadowBlur = 18; }
  x.fillText(text, c.width / 2, c.height / 2);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshStandardMaterial({ map: t, emissive: glow ? 0xffffff : 0x000000, emissiveMap: glow ? t : null, emissiveIntensity: glow ? 1.4 : 0, roughness: 0.6 });
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
}
