// World streaming. The county is cut into 300 m chunks around the hand-built
// valley. Each chunk is (re)built on demand at a detail level picked from its
// distance to the player, a few per frame so the frame rate holds:
//
//   terrain   always present; 48/24/12/6 quads per side by distance, with
//             skirts so neighbouring levels never crack
//   city      far: a skyline of the tall towers only; near (<1.4 km): every
//             building, kerb and setback; close (<450 m): colliders, street
//             lights, trees, plus hooks other systems use to spawn traffic,
//             pedestrians and parked cars
//
// Loading and unloading use different radii (hysteresis) so a player walking
// along a chunk border does not make it flicker in and out.
import * as THREE from 'three';
import { CHUNK, EXT, WORLD_HALF, CITY } from './layout.js';
import { buildChunkGeometry, terrainMaterial, inCity } from './terrain.js';
import { buildCityChunk, blockBuildings, cityBlocks, blockRect, streetLinesX, streetLinesZ, getBuildingMaterial } from './city.js';
import { addBox, addCircle, removeCollider } from './colliders.js';
import { mulberry32 } from '../util.js';

const LOD = [[520, 48], [1150, 24], [2100, 12], [Infinity, 6]];
const NEAR_IN = 1400, NEAR_OUT = 1650; // detailed city buildings
const CLOSE_IN = 450, CLOSE_OUT = 620; // colliders, props, spawns

const keyOf = (i, j) => i + ',' + j;
const inValleyChunk = (i, j) => i * CHUNK >= -WORLD_HALF && (i + 1) * CHUNK <= WORLD_HALF && j * CHUNK >= -WORLD_HALF && (j + 1) * CHUNK <= WORLD_HALF;

// shared street furniture
let lampGeo, lampMat, lampHeadMat, treeTrunkGeo, treeCrownGeo, trunkMat, crownMat;
function furniture() {
  if (lampGeo) return;
  lampGeo = new THREE.CylinderGeometry(0.08, 0.12, 7, 6); lampGeo.translate(0, 3.5, 0);
  const head = new THREE.BoxGeometry(0.35, 0.18, 1.6); head.translate(0, 7, 0.7);
  lampGeo = mergeTwo(lampGeo, head);
  lampMat = new THREE.MeshStandardMaterial({ color: 0x3a3e44, roughness: 0.5, metalness: 0.6 });
  lampHeadMat = new THREE.MeshStandardMaterial({ color: 0xfff2d0, emissive: 0xffd9a0, emissiveIntensity: 0 });
  treeTrunkGeo = new THREE.CylinderGeometry(0.15, 0.22, 3.2, 6); treeTrunkGeo.translate(0, 1.6, 0);
  treeCrownGeo = new THREE.IcosahedronGeometry(2.4, 1); treeCrownGeo.scale(1, 1.15, 1); treeCrownGeo.translate(0, 4.6, 0);
  trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3a2a, roughness: 0.9 });
  crownMat = new THREE.MeshStandardMaterial({ color: 0x3e5a2c, roughness: 0.85, flatShading: true });
}
function mergeTwo(a, b) {
  const g = new THREE.BufferGeometry();
  const ap = a.toNonIndexed(), bp = b.toNonIndexed();
  const pos = new Float32Array(ap.attributes.position.count * 3 + bp.attributes.position.count * 3);
  pos.set(ap.attributes.position.array, 0); pos.set(bp.attributes.position.array, ap.attributes.position.count * 3);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

export class WorldStreamer {
  constructor(scene) {
    this.scene = scene;
    this.chunks = new Map();
    this.queue = [];
    this.listeners = { close: [], far: [] };
    this.group = new THREE.Group(); this.group.name = 'streamed'; scene.add(this.group);
    this.i0 = Math.floor(EXT.x0 / CHUNK); this.i1 = Math.ceil(EXT.x1 / CHUNK) - 1;
    this.j0 = Math.floor(EXT.z0 / CHUNK); this.j1 = Math.ceil(EXT.z1 / CHUNK) - 1;
    this.stats = { terrain: 0, city: 0, close: 0, builds: 0 };
    this.lampMeshes = [];
    furniture();
  }
  on(kind, fn) { this.listeners[kind].push(fn); }

  chunk(i, j) {
    const k = keyOf(i, j);
    let c = this.chunks.get(k);
    if (!c) {
      const x0 = i * CHUNK, z0 = j * CHUNK;
      c = { i, j, k, x0, z0, cx: x0 + CHUNK / 2, cz: z0 + CHUNK / 2, seg: 0, terrain: null, far: null, near: null, close: null, city: false };
      c.city = x0 + CHUNK > CITY.x0 && x0 < CITY.x1 && z0 + CHUNK > CITY.z0 && z0 < CITY.z1;
      this.chunks.set(k, c);
    }
    return c;
  }

  // Synchronous first pass at boot: every chunk at its distance level.
  prime(px, pz, onProgress) {
    const all = [];
    for (let i = this.i0; i <= this.i1; i++) for (let j = this.j0; j <= this.j1; j++) all.push(this.chunk(i, j));
    let n = 0;
    for (const c of all) {
      this.updateChunk(c, px, pz, true);
      if (onProgress && ++n % 40 === 0) onProgress(n / all.length);
    }
  }

  wantSeg(d) { for (const [r, s] of LOD) if (d < r) return s; return 6; }

  updateChunk(c, px, pz, sync) {
    // distance from the player to the chunk rectangle
    const dx = Math.max(c.x0 - px, 0, px - (c.x0 + CHUNK)), dz = Math.max(c.z0 - pz, 0, pz - (c.z0 + CHUNK));
    const d = Math.hypot(dx, dz);
    c.d = d;
    const jobs = [];
    if (!inValleyChunk(c.i, c.j)) {
      const seg = this.wantSeg(d);
      if (seg !== c.seg) jobs.push(() => this.buildTerrain(c, seg));
    }
    if (c.city) {
      if (!c.far) jobs.push(() => this.buildFar(c));
      if (!c.near && d < NEAR_IN) jobs.push(() => this.buildNear(c));
      else if (c.near && d > NEAR_OUT) this.dropNear(c);
      if (c.near) { c.near.castShadow = d < 700; if (c.far) c.far.visible = false; }
      else if (c.far) c.far.visible = true;
    }
    if (!c.close && d < CLOSE_IN) jobs.push(() => this.buildClose(c));
    else if (c.close && d > CLOSE_OUT) this.dropClose(c);
    if (sync) jobs.forEach((f) => f());
    else for (const f of jobs) this.queue.push({ d, f, c });
  }

  buildTerrain(c, seg) {
    const geo = buildChunkGeometry(c.x0, c.z0, CHUNK, seg);
    if (c.terrain) { c.terrain.geometry.dispose(); c.terrain.geometry = geo; }
    else {
      c.terrain = new THREE.Mesh(geo, terrainMaterial);
      c.terrain.receiveShadow = true;
      c.terrain.name = 'terrain-chunk';
      this.group.add(c.terrain);
    }
    c.seg = seg;
    this.stats.builds++;
  }

  // Skyline: only towers taller than 28 m, no kerbs, no shadows.
  buildFar(c) {
    if (c.far) return;
    const r = buildCityChunk(c.i, c.j, { minHeight: 28 });
    c.far = r ? r.mesh : new THREE.Object3D();
    if (r) { r.mesh.castShadow = false; r.mesh.receiveShadow = false; }
    this.group.add(c.far);
  }
  buildNear(c) {
    if (c.near) return;
    const r = buildCityChunk(c.i, c.j);
    if (!r) { c.near = new THREE.Object3D(); c.footprints = []; c.named = []; this.group.add(c.near); return; }
    c.near = r.mesh; c.footprints = r.footprints; c.named = r.named;
    this.group.add(c.near);
    if (c.far) c.far.visible = false;
    this.stats.builds++;
  }
  dropNear(c) {
    this.group.remove(c.near); c.near.geometry?.dispose(); c.near = null;
    if (c.far) c.far.visible = true;
  }

  // Close range: colliders, street lamps, park trees, then notify listeners
  // (traffic, pedestrians, parked cars) so they can populate the chunk.
  buildClose(c) {
    if (c.close) return;
    const cl = { colliders: [], objects: [], rnd: mulberry32((c.i * 92821) ^ (c.j * 68917)) };
    c.close = cl;
    if (c.city) {
      if (!c.near) this.buildNear(c);
      for (const b of c.footprints || []) cl.colliders.push(addBox(b.x0, b.z0, b.x1, b.z1, { top: CITY.y + b.h, h: b.h }));
      // street lamps along the streets crossing this chunk
      const pts = [];
      const xs = streetLinesX(), zs = streetLinesZ();
      for (const x of xs) {
        if (x < c.x0 || x >= c.x0 + CHUNK) continue;
        for (let z = Math.max(c.z0, CITY.z0); z < Math.min(c.z0 + CHUNK, CITY.z1); z += 30) pts.push([x + 10.5, z + 7, -Math.PI / 2], [x - 10.5, z + 22, Math.PI / 2]);
      }
      for (const z of zs) {
        if (z < c.z0 || z >= c.z0 + CHUNK) continue;
        for (let x = Math.max(c.x0, CITY.x0); x < Math.min(c.x0 + CHUNK, CITY.x1); x += 30) pts.push([x + 7, z + 10.5, Math.PI], [x + 22, z - 10.5, 0]);
      }
      const good = pts.filter(([x, z]) => inCity(x, z) && !this.insideBuilding(c, x, z));
      if (good.length) {
        const im = new THREE.InstancedMesh(lampGeo, lampMat, good.length);
        const ih = new THREE.InstancedMesh(new THREE.BoxGeometry(0.3, 0.06, 1.2).translate(0, 6.9, 0.75), lampHeadMat, good.length);
        const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1);
        good.forEach(([x, z, a], n) => {
          q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), a);
          m.compose(new THREE.Vector3(x, CITY.y, z), q, s);
          im.setMatrixAt(n, m); ih.setMatrixAt(n, m);
          cl.colliders.push(addCircle(x, z, 0.2, { occlude: false }));
        });
        im.castShadow = true;
        this.group.add(im, ih); cl.objects.push(im, ih);
        this.lampMeshes.push(ih);
      }
      // trees in open lots and the park
      const { nx, nz } = cityBlocks();
      const trees = [];
      for (let bi = 0; bi < nx; bi++) for (let bj = 0; bj < nz; bj++) {
        const r = blockRect(bi, bj);
        if (r.cx < c.x0 || r.cx >= c.x0 + CHUNK || r.cz < c.z0 || r.cz >= c.z0 + CHUNK) continue;
        if (blockBuildings(bi, bj).length === 0 && r.x1 < CITY.coast - 60) {
          for (let k = 0; k < 26; k++) trees.push([r.x0 + 6 + cl.rnd() * (r.x1 - r.x0 - 12), r.z0 + 6 + cl.rnd() * (r.z1 - r.z0 - 12)]);
        }
      }
      if (trees.length) {
        const t1 = new THREE.InstancedMesh(treeTrunkGeo, trunkMat, trees.length), t2 = new THREE.InstancedMesh(treeCrownGeo, crownMat, trees.length);
        const m = new THREE.Matrix4();
        trees.forEach(([x, z], n) => {
          const s = 0.8 + cl.rnd() * 0.5;
          m.makeScale(s, s, s).setPosition(x, CITY.y, z);
          t1.setMatrixAt(n, m); t2.setMatrixAt(n, m);
          cl.colliders.push(addCircle(x, z, 0.35));
        });
        t1.castShadow = t2.castShadow = true;
        this.group.add(t1, t2); cl.objects.push(t1, t2);
      }
    }
    this.stats.close++;
    for (const fn of this.listeners.close) fn(c);
  }
  insideBuilding(c, x, z) {
    for (const b of c.footprints || []) if (x > b.x0 - 0.5 && x < b.x1 + 0.5 && z > b.z0 - 0.5 && z < b.z1 + 0.5) return true;
    return false;
  }
  dropClose(c) {
    for (const fn of this.listeners.far) fn(c);
    for (const col of c.close.colliders) removeCollider(col);
    for (const o of c.close.objects) {
      this.group.remove(o);
      const li = this.lampMeshes.indexOf(o); if (li >= 0) this.lampMeshes.splice(li, 1);
      o.dispose?.();
    }
    c.close = null;
    this.stats.close--;
  }

  update(px, pz, dt, nightF) {
    // re-evaluate a slice of the chunks every frame
    this.scanT = (this.scanT || 0) - dt;
    if (this.scanT <= 0) {
      this.scanT = 0.25;
      this.queue.length = 0;
      for (const c of this.chunks.values()) this.updateChunk(c, px, pz, false);
      this.queue.sort((a, b) => a.d - b.d);
    }
    // time-sliced builds: nearest first, a small budget per frame
    const t0 = performance.now();
    while (this.queue.length && performance.now() - t0 < 6) {
      const job = this.queue.shift();
      job.f();
      // a job may have made later ones for the same chunk stale; rescan soon
      this.scanT = Math.min(this.scanT, 0.05);
    }
    lampHeadMat.emissiveIntensity = nightF * 2.2;
  }
}
