import * as THREE from 'three';
import { makeNoise, fbm, ridged, smoothstep, lerp, clamp, distToPolyline } from '../util.js';
import { WORLD_HALF, WATER_Y, PLACES, LAKE, RIVER, ROADS, ROAD_WIDTH, HIGHWAY, CITY, EXT } from './layout.js';

const SEG = 400;
const SIZE = WORLD_HALF * 2;
const CELL = SIZE / SEG;
const N = SEG + 1;

const nA = makeNoise(11), nB = makeNoise(23), nC = makeNoise(37), nD = makeNoise(51);

export const field = {
  h: new Float32Array(N * N),
  road: new Float32Array(N * N), // distance to nearest road edge (<=0 inside road)
  water: new Float32Array(N * N), // distance to river centerline / lake edge
  place: new Float32Array(N * N), // 1 inside a settlement
  meadow: new Float32Array(N * N),
};

function baseHeight0(x, z) {
  let h = 12 + fbm(nA, x / 430, z / 430, 4) * 20 + fbm(nB, x / 120, z / 120, 4) * 5;
  // Valley rim: tall mountains all around.
  const ex = Math.abs(x), ez = Math.abs(z);
  const edge = Math.pow(Math.pow(ex, 4) + Math.pow(ez, 4), 0.25);
  const m = smoothstep(560, 870, edge + fbm(nC, x / 200, z / 200, 3) * 90);
  const rg = ridged(nD, x / 330, z / 330, 4);
  h += m * (80 + (rg * rg * 0.7 + (fbm(nA, x / 180, z / 180, 3) * 0.5 + 0.5) * 0.3) * 300);
  // Blackrock badlands: mesas in the south-east.
  const db = Math.hypot(x - 470, z - 440 * -1);
  const mesa = smoothstep(330, 140, db);
  if (mesa > 0) {
    const r = ridged(nC, x / 90, z / 90, 4);
    h += mesa * (18 + smoothstep(0.55, 0.7, r) * 38);
  }
  // Gentle northern foothills
  h += smoothstep(-200, -700, z) * 25 * (0.5 + 0.5 * fbm(nA, x / 150, z / 150, 3));
  return h;
}

const HW_Y0 = 14 + fbm(nA, 520 / 430, -60 / 430, 4) * 20;
const hwBox = (() => { let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity; for (const [x, z] of HIGHWAY) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); } return [x0 - 130, z0 - 130, x1 + 130, z1 + 130]; })();
export function highwayDist(x, z) {
  if (x < hwBox[0] || x > hwBox[2] || z < hwBox[1] || z > hwBox[3]) return 1e4;
  return distToPolyline(x, z, HIGHWAY);
}
export function coastX(z) { return CITY.coast + fbm(nB, 3.3, z / 600, 3) * 90; }
// Height everywhere: the valley's own shape, then the eastern lowlands, the
// city plateau, the coast and the highway cut through the pass.
function baseHeight(x, z) {
  let h = baseHeight0(x, z);
  const e = smoothstep(1050, 1550, x);
  if (e > 0) {
    let plain = 8 + fbm(nA, x / 520, z / 520, 3) * 7 + fbm(nB, x / 140, z / 140, 3) * 1.5;
    // ridges north and south close the lowlands
    const az = Math.abs(z);
    const rim = smoothstep(1250, 1900, az + fbm(nC, x / 260, z / 260, 3) * 160);
    const rg = ridged(nD, x / 300, z / 300, 4);
    plain += rim * (60 + rg * rg * 260);
    // city plateau
    const cx = Math.max(CITY.x0 - x, 0, x - CITY.x1), cz = Math.max(CITY.z0 - z, 0, z - CITY.z1);
    const cd = Math.hypot(cx, cz);
    plain = lerp(plain, CITY.y, smoothstep(160, 10, cd));
    // sea
    const cX = coastX(z);
    plain = lerp(plain, -14, smoothstep(cX - 30, cX + 160, x));
    h = lerp(h, plain, e);
  }
  const dh = highwayDist(x, z);
  if (dh < 120) {
    const grade = lerp(HW_Y0, CITY.y, smoothstep(520, 1500, x));
    const f = smoothstep(120, 17, dh);
    h = lerp(h, grade, f * (x < 2100 ? 1 : 0.0));
  }
  return h;
}

function lowHeight(x, z) {
  return 12 + fbm(nA, x / 430, z / 430, 4) * 20;
}

const placeHeights = {};
for (const k in PLACES) {
  const p = PLACES[k];
  placeHeights[k] = Math.max(baseHeight(p.x, p.z), 4);
}
placeHeights.blackrock += 6;
export { placeHeights };

function roadBBoxes() {
  return ROADS.map((pts) => {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const [x, z] of pts) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); }
    return [x0 - 40, z0 - 40, x1 + 40, z1 + 40];
  });
}

export function buildField() {
  const bbs = roadBBoxes();
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const x = -WORLD_HALF + i * CELL, z = -WORLD_HALF + j * CELL;
      const idx = j * N + i;
      let h = baseHeight(x, z);

      // Settlements: flatten
      let place = 0;
      for (const k in PLACES) {
        const p = PLACES[k];
        const d = Math.hypot(x - p.x, z - p.z);
        const f = smoothstep(p.r, p.r * 0.55, d);
        if (f > 0) { h = lerp(h, placeHeights[k], f); place = Math.max(place, smoothstep(p.r * 0.8, p.r * 0.4, d)); }
      }

      // Roads: remove high-frequency detail, mark distance
      let rd = Infinity;
      for (let r = 0; r < ROADS.length; r++) {
        const b = bbs[r];
        if (x < b[0] || x > b[2] || z < b[1] || z > b[3]) continue;
        const d = distToPolyline(x, z, ROADS[r]) - ROAD_WIDTH[r];
        if (d < rd) rd = d;
      }
      if (rd < 14) {
        const f = smoothstep(14, 0, rd) * (1 - place);
        h = lerp(h, Math.min(h, lowHeight(x, z) + 1.5) * 0.5 + h * 0.5, f);
      }

      // Water: river and lake carve
      const dr = distToPolyline(x, z, RIVER);
      const dl = Math.hypot(x - LAKE.x, z - LAKE.z) - LAKE.r;
      const riverBed = WATER_Y - 1.1 - smoothstep(30, -60, dl) * 0;
      if (dr < 34) {
        const f = smoothstep(34, 7, dr);
        h = Math.min(h, lerp(h, riverBed, f));
      }
      if (dl < 60) {
        const f = smoothstep(60, -25, dl);
        const bed = WATER_Y - 1 - smoothstep(-5, -70, dl) * 7;
        h = Math.min(h, lerp(h, bed, f));
      }

      field.h[idx] = h;
      field.road[idx] = Math.min(rd, 500);
      field.water[idx] = Math.min(dr - 8, dl);
      field.place[idx] = place;
      field.meadow[idx] = clamp(fbm(nB, x / 160 + 9, z / 160, 3) * 1.6 + 0.2, 0, 1);
    }
  }
}

function sampleGrid(arr, x, z) {
  const fx = clamp((x + WORLD_HALF) / CELL, 0, SEG - 0.0001), fz = clamp((z + WORLD_HALF) / CELL, 0, SEG - 0.0001);
  const i = Math.floor(fx), j = Math.floor(fz);
  const tx = fx - i, tz = fz - j;
  const a = arr[j * N + i], b = arr[j * N + i + 1], c = arr[(j + 1) * N + i], d = arr[(j + 1) * N + i + 1];
  // match PlaneGeometry triangulation
  if (tx + tz < 1) return a + (b - a) * tx + (c - a) * tz;
  return d + (c - d) * (1 - tx) + (b - d) * (1 - tz);
}

const inValley = (x, z) => x >= -WORLD_HALF && x <= WORLD_HALF && z >= -WORLD_HALF && z <= WORLD_HALF;
// Outside the valley the analytic height is used, blended into the grid over
// the last few metres so the seam does not show.
export function heightAt(x, z) {
  if (inValley(x, z)) return sampleGrid(field.h, x, z);
  const hx = clamp(x, -WORLD_HALF, WORLD_HALF), hz = clamp(z, -WORLD_HALF, WORLD_HALF);
  const out = Math.max(Math.abs(x - hx), Math.abs(z - hz));
  const a = baseHeight(x, z);
  if (out > 40) return a;
  return lerp(sampleGrid(field.h, hx, hz), a, out / 40);
}
export const roadDistAt = (x, z) => (inValley(x, z) ? sampleGrid(field.road, x, z) : highwayDist(x, z) - 9);
export const waterDistAt = (x, z) => (inValley(x, z) ? sampleGrid(field.water, x, z) : Math.max(5, coastX(z) - x));
export const placeAt = (x, z) => (inValley(x, z) ? sampleGrid(field.place, x, z) : inCity(x, z, 30) ? 1 : 0);
export const meadowAt = (x, z) => (inValley(x, z) ? sampleGrid(field.meadow, x, z) : clamp(fbm(nB, x / 160 + 9, z / 160, 3) * 1.6 + 0.2, 0, 1));
export const inCity = (x, z, m = 0) => x > CITY.x0 - m && x < CITY.x1 + m && z > CITY.z0 - m && z < CITY.z1 + m;
export { EXT };

export function slopeAt(x, z) {
  const e = 2;
  const dx = heightAt(x + e, z) - heightAt(x - e, z);
  const dz = heightAt(x, z + e) - heightAt(x, z - e);
  return Math.hypot(dx, dz) / (2 * e);
}

export function normalAt(x, z, out = new THREE.Vector3()) {
  const e = 1.5;
  out.set(heightAt(x - e, z) - heightAt(x + e, z), 2 * e, heightAt(x, z - e) - heightAt(x, z + e));
  return out.normalize();
}

export function buildTerrainMesh(tex) {
  const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const splat = new Float32Array(N * N * 4);
  const col = new Float32Array(N * N * 3);
  // PlaneGeometry rotated: vertex order runs z from -half to +half? After rotateX(-PI/2), y->-z. Rows go from z=-half.
  for (let v = 0; v < pos.count; v++) {
    const x = pos.getX(v), z = pos.getZ(v);
    const h = heightAt(x, z);
    pos.setY(v, h);
    uv.setXY(v, x / 6, z / 6);
  }
  geo.computeVertexNormals();
  const nrm = geo.attributes.normal;
  for (let v = 0; v < pos.count; v++) {
    const x = pos.getX(v), z = pos.getZ(v), h = pos.getY(v);
    const ny = nrm.getY(v);
    const slope = Math.sqrt(Math.max(0, 1 - ny * ny)) / Math.max(ny, 0.05);
    const rd = roadDistAt(x, z), place = placeAt(x, z), wd = waterDistAt(x, z), md = meadowAt(x, z);
    let rock = smoothstep(0.55, 0.95, slope) + smoothstep(150, 230, h) * 0.6;
    let dirt = Math.max(smoothstep(2.5, -1.5, rd), place * 0.85, smoothstep(6, -2, wd) * 0.7);
    dirt += (1 - smoothstep(0.0, 0.35, md)) * 0.25 * smoothstep(-200, 200, x * 0.3 - z);
    let meadow = md * (1 - dirt);
    let grass = Math.max(0, 1 - meadow - dirt);
    rock = clamp(rock, 0, 1);
    const sum = grass + meadow + dirt + 0.0001;
    grass = (grass / sum) * (1 - rock); meadow = (meadow / sum) * (1 - rock); dirt = (dirt / sum) * (1 - rock);
    splat.set([grass, meadow, dirt, rock], v * 4);
    // macro tint: dry warm tones in the south-east, lush in the north-west, varied by noise
    const t = fbm(nC, x / 300, z / 300, 3) * 0.5 + 0.5;
    const dry = clamp(0.5 + (x - z) / 1400, 0, 1);
    const tint = new THREE.Color().setRGB(lerp(0.92, 1.08, dry) * lerp(0.9, 1.05, t), lerp(1.0, 0.92, dry) * lerp(0.92, 1.04, t), lerp(0.95, 0.78, dry));
    col.set([tint.r, tint.g, tint.b], v * 3);
  }
  geo.setAttribute('splat', new THREE.BufferAttribute(splat, 4));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));

  const mat = new THREE.MeshStandardMaterial({
    map: tex.grass_c, normalMap: tex.grass_n, normalScale: new THREE.Vector2(1.1, 1.1),
    vertexColors: true, roughness: 1, metalness: 0,
  });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, {
      tMeadow: { value: tex.meadow_c }, tMeadowN: { value: tex.meadow_n },
      tDirt: { value: tex.dirt_c }, tDirtN: { value: tex.dirt_n },
      tRock: { value: tex.rock_c }, tRockN: { value: tex.rock_n },
      uWet: terrainUniforms.uWet,
    });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 splat;\nvarying vec4 vSplat;\nvarying vec3 vWPos;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvSplat = splat;\nvWPos = (modelMatrix * vec4(transformed,1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D tMeadow, tMeadowN, tDirt, tDirtN, tRock, tRockN;
uniform float uWet;
varying vec4 vSplat;
varying vec3 vWPos;
vec4 sp; vec2 uvw; float snowF; float wetF;
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash12(i),hash12(i+vec2(1,0)),f.x),mix(hash12(i+vec2(0,1)),hash12(i+vec2(1,1)),f.x),f.y); }`)
      .replace('#include <map_fragment>', `
uvw = vMapUv;
sp = vSplat;
// sharpen transitions with a noise mask so layers interlock instead of smearing
float nmask = vnoise(vWPos.xz * 0.35) * 0.6 + vnoise(vWPos.xz * 1.7) * 0.4;
sp.z = smoothstep(0.0, 1.0, clamp(sp.z * 1.6 + (nmask - 0.5) * 0.9 * sp.z, 0.0, 1.0));
sp.w = clamp(sp.w * 1.3 + (nmask - 0.5) * 0.6 * sp.w, 0.0, 1.0);
sp /= max(sp.x + sp.y + sp.z + sp.w, 0.001);
vec3 cg = texture2D(map, uvw).rgb * 0.6 + texture2D(map, uvw * 0.21 + 0.37).rgb * 0.4;
vec3 cm = texture2D(tMeadow, uvw * 0.7).rgb * 0.6 + texture2D(tMeadow, uvw * 0.17 + 0.5).rgb * 0.4;
vec3 cd = texture2D(tDirt, uvw * 1.1).rgb * 0.65 + texture2D(tDirt, uvw * 0.26 + 0.2).rgb * 0.35;
vec3 cr = texture2D(tRock, uvw * 0.45).rgb * 0.6 + texture2D(tRock, uvw * 0.11).rgb * 0.4;
cg *= vec3(1.02, 0.96, 0.72); // sun-baked grass
cm *= vec3(1.1, 0.98, 0.72);
vec3 tc = cg * sp.x + cm * sp.y + cd * sp.z + cr * sp.w;
float macro = vnoise(vWPos.xz * 0.012) * 0.35 + vnoise(vWPos.xz * 0.05) * 0.2 + 0.62;
tc *= macro;
snowF = smoothstep(205.0, 265.0, vWPos.y + vnoise(vWPos.xz * 0.02) * 40.0) * smoothstep(0.2, 0.75, vNormal.y * 0.0 + 1.0);
wetF = (1.0 - smoothstep(-0.2, 1.4, vWPos.y)) * 0.85 + uWet * 0.5;
tc = mix(tc, tc * 0.55, (1.0 - smoothstep(0.0, 1.4, vWPos.y)));
tc = mix(tc, vec3(0.9, 0.92, 0.97), snowF);
diffuseColor.rgb *= tc;`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = roughness * (0.95 * sp.x + 0.97 * sp.y + 0.9 * sp.z + 0.78 * sp.w);
roughnessFactor = mix(roughnessFactor, 0.35, wetF * 0.8);
roughnessFactor = mix(roughnessFactor, 0.6, snowF);`)
      .replace('#include <normal_fragment_maps>', `
vec3 ng = texture2D(normalMap, uvw).xyz * 2.0 - 1.0;
vec3 nm = texture2D(tMeadowN, uvw * 0.7).xyz * 2.0 - 1.0;
vec3 nd = texture2D(tDirtN, uvw * 1.1).xyz * 2.0 - 1.0;
vec3 nr = texture2D(tRockN, uvw * 0.45).xyz * 2.0 - 1.0;
vec3 mapN = normalize(ng * sp.x + nm * sp.y + nd * sp.z + nr * sp.w * 1.4 + vec3(0.0, 0.0, 0.001));
mapN.xy *= normalScale * (1.0 - snowF * 0.7);
normal = normalize(tbn * mapN);`);
  };
  terrainMaterial = mat;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.name = 'terrain';
  return mesh;
}

export const terrainUniforms = { uWet: { value: 0 } };
export let terrainMaterial = null;

// One streamed terrain tile outside the valley, with a skirt hanging down
// along its edges so neighbouring tiles at a different detail level never
// show cracks. Normals come from the height function, so tiles match.
export function buildChunkGeometry(x0, z0, size, seg) {
  const R = seg + 3; // grid plus skirt ring
  const pos = new Float32Array(R * R * 3), nor = new Float32Array(R * R * 3), uv = new Float32Array(R * R * 2);
  const splat = new Float32Array(R * R * 4), col = new Float32Array(R * R * 3);
  const step = size / seg, e = Math.max(1.5, step * 0.5);
  const n = new THREE.Vector3(), tint = new THREE.Color();
  for (let j = 0; j < R; j++) for (let i = 0; i < R; i++) {
    const gi = clamp(i - 1, 0, seg), gj = clamp(j - 1, 0, seg);
    const skirt = i === 0 || j === 0 || i === R - 1 || j === R - 1;
    const x = x0 + gi * step, z = z0 + gj * step;
    const h = heightAt(x, z);
    const v = j * R + i;
    pos[v * 3] = x; pos[v * 3 + 1] = skirt ? h - Math.max(8, step * 1.5) : h; pos[v * 3 + 2] = z;
    n.set(heightAt(x - e, z) - heightAt(x + e, z), 2 * e, heightAt(x, z - e) - heightAt(x, z + e)).normalize();
    nor.set([n.x, n.y, n.z], v * 3);
    uv[v * 2] = x / 6; uv[v * 2 + 1] = z / 6;
    const slope = Math.sqrt(Math.max(0, 1 - n.y * n.y)) / Math.max(n.y, 0.05);
    let rock = clamp(smoothstep(0.55, 0.95, slope) + smoothstep(150, 230, h) * 0.6, 0, 1);
    const rd = highwayDist(x, z) - 9;
    const city = inCity(x, z, 40) ? 1 : 0;
    const shore = smoothstep(4, -1, h) * (x > 2000 ? 1 : 0);
    let dirt = Math.max(smoothstep(2.5, -1.5, rd), city * 0.9, shore);
    const md = meadowAt(x, z);
    let meadow = md * (1 - dirt), grass = Math.max(0, 1 - meadow - dirt);
    const sum = grass + meadow + dirt + 0.0001;
    splat.set([(grass / sum) * (1 - rock), (meadow / sum) * (1 - rock), (dirt / sum) * (1 - rock), rock], v * 4);
    const t = fbm(nC, x / 300, z / 300, 3) * 0.5 + 0.5;
    const lush = smoothstep(1000, 1600, x); // greener toward the coast
    tint.setRGB(lerp(1.0, 0.86, lush) * lerp(0.9, 1.05, t), lerp(0.96, 1.04, lush) * lerp(0.92, 1.04, t), lerp(0.85, 0.82, lush));
    col.set([tint.r, tint.g, tint.b], v * 3);
  }
  const idx = [];
  for (let j = 0; j < R - 1; j++) for (let i = 0; i < R - 1; i++) {
    const a = j * R + i, b = a + 1, c = a + R, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('splat', new THREE.BufferAttribute(splat, 4));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  return geo;
}

export function buildWater() {
  // Procedural tiling normal map for ripples
  const S = 256;
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  const img = g.createImageData(S, S);
  const n1 = makeNoise(77);
  const hgt = new Float32Array(S * S);
  const tileN = (x, y, f) => {
    // tileable noise by sampling on a torus
    const a = (x / S) * Math.PI * 2, b = (y / S) * Math.PI * 2;
    return n1(Math.cos(a) * f + 10, Math.sin(a) * f + 10 + Math.cos(b) * f * 0.7) * 0.5 + n1(Math.sin(b) * f + 3, Math.cos(b) * f + Math.sin(a) * f * 0.6) * 0.5;
  };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) hgt[y * S + x] = tileN(x, y, 1.6) + tileN(x, y, 4.1) * 0.35;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const hx = hgt[y * S + ((x + 1) % S)] - hgt[y * S + ((x - 1 + S) % S)];
    const hy = hgt[((y + 1) % S) * S + x] - hgt[((y - 1 + S) % S) * S + x];
    const v = new THREE.Vector3(-hx * 2.5, -hy * 2.5, 1).normalize();
    const o = (y * S + x) * 4;
    img.data[o] = (v.x * 0.5 + 0.5) * 255; img.data[o + 1] = (v.y * 0.5 + 0.5) * 255; img.data[o + 2] = (v.z * 0.5 + 0.5) * 255; img.data[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const nt = new THREE.CanvasTexture(c);
  nt.wrapS = nt.wrapT = THREE.RepeatWrapping;
  const WS = Math.max(EXT.x1 - EXT.x0, EXT.z1 - EXT.z0) + 2000;
  nt.repeat.set(160 * WS / SIZE, 160 * WS / SIZE);
  const nt2 = nt.clone(); nt2.repeat.set(70 * WS / SIZE, 70 * WS / SIZE); nt2.needsUpdate = true;
  const mat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0.035, 0.085, 0.09), roughness: 0.04, metalness: 0.0,
    normalMap: nt, normalScale: new THREE.Vector2(0.35, 0.35), transparent: true, opacity: 0.86,
    clearcoat: 1, clearcoatRoughness: 0.08, clearcoatNormalMap: nt2, clearcoatNormalScale: new THREE.Vector2(0.25, 0.25),
    envMapIntensity: 1.2,
  });
  const geo = new THREE.PlaneGeometry(WS, WS, 1, 1);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set((EXT.x0 + EXT.x1) / 2, WATER_Y, 0);
  mesh.receiveShadow = true;
  mesh.renderOrder = 1;
  mesh.userData.update = (t) => {
    nt.offset.set(t * 0.004, t * 0.0025);
    nt2.offset.set(-t * 0.003, t * 0.0041);
  };
  return mesh;
}

export { CELL, SEG };
