import * as THREE from 'three';
import { makeNoise, fbm, ridged, smoothstep, lerp, clamp, distToPolyline } from '../util.js';
import { WORLD_HALF, WATER_Y, PLACES, LAKE, RIVER, ROADS, ROAD_WIDTH } from './layout.js';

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

function baseHeight(x, z) {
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

export const heightAt = (x, z) => sampleGrid(field.h, x, z);
export const roadDistAt = (x, z) => sampleGrid(field.road, x, z);
export const waterDistAt = (x, z) => sampleGrid(field.water, x, z);
export const placeAt = (x, z) => sampleGrid(field.place, x, z);
export const meadowAt = (x, z) => sampleGrid(field.meadow, x, z);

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
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.name = 'terrain';
  return mesh;
}

export const terrainUniforms = { uWet: { value: 0 } };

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
  nt.repeat.set(160, 160);
  const nt2 = nt.clone(); nt2.repeat.set(70, 70); nt2.needsUpdate = true;
  const mat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0.035, 0.085, 0.09), roughness: 0.04, metalness: 0.0,
    normalMap: nt, normalScale: new THREE.Vector2(0.35, 0.35), transparent: true, opacity: 0.86,
    clearcoat: 1, clearcoatRoughness: 0.08, clearcoatNormalMap: nt2, clearcoatNormalScale: new THREE.Vector2(0.25, 0.25),
    envMapIntensity: 1.2,
  });
  const geo = new THREE.PlaneGeometry(SIZE, SIZE, 1, 1);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = WATER_Y;
  mesh.receiveShadow = true;
  mesh.renderOrder = 1;
  mesh.userData.update = (t) => {
    nt.offset.set(t * 0.004, t * 0.0025);
    nt2.offset.set(-t * 0.003, t * 0.0041);
  };
  return mesh;
}

export { CELL, SEG };
