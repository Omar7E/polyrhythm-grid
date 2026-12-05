import * as THREE from 'three';
import { clamp, lerp, damp } from '../util.js';

export const OUTFITS = {
  drifter: { name: 'Drifter', shirt: 0x40464f, pants: 0x4a3a2c, vest: 0x2a2420, coat: 0x3b2f25, hat: 'stetson', hatColor: 0x1c1814, boots: 0x2a1c12 },
  ranchhand: { name: 'Ranch Hand', shirt: 0x8a2c22, pants: 0x34465e, vest: 0x6a4a2e, hat: 'stetson', hatColor: 0xa88a5c, boots: 0x4a3020, bandana: 0x2a4a8a },
  lawman: { name: 'Deputy', shirt: 0xd8d2c4, pants: 0x4a4a4e, vest: 0x1e1e22, hat: 'stetson', hatColor: 0x2a2622, boots: 0x1e1612, badge: true },
  outlaw: { name: 'Blackrock Outlaw', shirt: 0x2e2a26, pants: 0x3a3028, coat: 0x56584a, hat: 'stetson', hatColor: 0x4a3626, boots: 0x2a1c12, bandana: 0x8a1a14 },
  caretaker: { name: 'Caretaker', shirt: 0xcfc6b0, pants: 0x5a4632, apron: 0x6a5238, hat: 'straw', hatColor: 0xc8a868, boots: 0x3a2a1a },
  preacher: { name: 'Preacher', shirt: 0x1a1a1c, pants: 0x1a1a1c, coat: 0x141416, hat: 'flat', hatColor: 0x121212, boots: 0x101010, collar: true },
  baron: { name: 'Cattle Baron', shirt: 0xe8e4da, pants: 0x5a5048, vest: 0x6a6258, coat: 0x4a4038, hat: 'stetson', hatColor: 0xe8dcc0, boots: 0x3a2416 },
  doctor: { name: 'Doctor', shirt: 0xe8e4da, pants: 0x2a2a2a, vest: 0x3a3a3a, coat: 0x1e1e20, hat: 'bowler', hatColor: 0x1a1a1a, boots: 0x101010 },
  barkeep: { name: 'Barkeep', shirt: 0xe0dccc, pants: 0x3a3430, vest: 0x5a2420, apron: 0xe8e4d8, hat: 'none', boots: 0x201810, hair: 0x2a1c10 },
  shopkeep: { name: 'Shopkeeper', shirt: 0xc8c0a8, pants: 0x4a4038, apron: 0x6a6a5a, hat: 'none', boots: 0x201810, hair: 0x5a4430 },
  citizen: { name: 'Townsfolk', random: true },
  lady: { name: 'Townswoman', random: true, dress: true },
  underwear: { name: 'Union Suit', shirt: 0xd8ccb4, pants: 0xd8ccb4, hat: 'none', boots: 0x5a4a3a, hair: 0x3a2a1a },
};

const SKIN = [0xe0b090, 0xc8946c, 0xa87050, 0x8a5a3c, 0xf0c8a8, 0x6a4430];
const CLOTH = [0x5a3a2a, 0x3a4a5a, 0x6a5a3a, 0x7a2a22, 0x2a3a2a, 0x8a7a5a, 0x4a3a4a, 0x2a2a30, 0x9a8a6a, 0x5a6a7a];
const DRESS = [0x6a2a3a, 0x3a4a6a, 0x5a6a4a, 0x8a6a4a, 0x4a3a5a, 0x7a5a5a, 0x2a3a4a];
const HAIR = [0x1a1410, 0x3a2a1a, 0x6a4a2a, 0x8a6a40, 0x2a2420, 0x9a9080];

const matCache = new Map();
export function clothMat(hex, rough = 0.85, metal = 0) {
  const k = hex + ':' + rough + ':' + metal;
  let m = matCache.get(k);
  if (!m) { m = new THREE.MeshStandardMaterial({ color: hex, roughness: rough, metalness: metal }); matCache.set(k, m); }
  return m;
}

// Shared geometries
const G = {};
function geo() {
  if (G.ready) return G;
  const cap = (r, l) => { const g = new THREE.CapsuleGeometry(r, l, 4, 10); g.translate(0, -(l / 2 + r) + r * 0.6, 0); return g; };
  G.thigh = cap(0.085, 0.3);
  G.shin = cap(0.07, 0.32);
  G.boot = new THREE.BoxGeometry(0.12, 0.12, 0.27); G.boot.translate(0, -0.42, 0.045);
  G.upperArm = cap(0.058, 0.2);
  G.forearm = cap(0.05, 0.2);
  G.hand = new THREE.SphereGeometry(0.052, 8, 6); G.hand.scale(1, 1.25, 0.75); G.hand.translate(0, -0.29, 0);
  G.pelvis = new THREE.CapsuleGeometry(0.15, 0.08, 4, 10); G.pelvis.rotateZ(Math.PI / 2); G.pelvis.scale(1, 1, 0.75);
  G.torso = new THREE.CapsuleGeometry(0.165, 0.3, 4, 12); G.torso.scale(1.12, 1, 0.72); G.torso.translate(0, 0.28, 0);
  G.vest = new THREE.CapsuleGeometry(0.172, 0.22, 4, 12); G.vest.scale(1.13, 1, 0.75); G.vest.translate(0, 0.31, 0.005);
  G.neck = new THREE.CylinderGeometry(0.05, 0.06, 0.1, 8); G.neck.translate(0, 0.58, 0);
  G.head = new THREE.SphereGeometry(0.105, 14, 12); G.head.scale(0.92, 1.08, 1); G.head.translate(0, 0.1, 0);
  G.jaw = new THREE.BoxGeometry(0.13, 0.06, 0.1); G.jaw.translate(0, 0.02, 0.035);
  G.nose = new THREE.BoxGeometry(0.025, 0.04, 0.035); G.nose.translate(0, 0.1, 0.105);
  G.eye = new THREE.SphereGeometry(0.012, 6, 4);
  G.brow = new THREE.BoxGeometry(0.04, 0.01, 0.01);
  G.stache = new THREE.BoxGeometry(0.08, 0.018, 0.02); G.stache.translate(0, 0.055, 0.1);
  G.beard = new THREE.SphereGeometry(0.08, 8, 6); G.beard.scale(1, 0.8, 0.7); G.beard.translate(0, 0.02, 0.05);
  G.hair = new THREE.SphereGeometry(0.11, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55); G.hair.scale(0.95, 1.05, 1.05); G.hair.translate(0, 0.115, -0.008);
  G.brim = new THREE.CylinderGeometry(0.23, 0.24, 0.015, 20); G.brim.scale(1, 1, 1.12);
  // stetson crown with a pinch: lathe
  G.crown = new THREE.LatheGeometry([new THREE.Vector2(0, 0.13), new THREE.Vector2(0.07, 0.125), new THREE.Vector2(0.105, 0.1), new THREE.Vector2(0.115, 0.0)], 14); G.crown.scale(1, 1, 1.18);
  G.band = new THREE.CylinderGeometry(0.117, 0.117, 0.025, 14); G.band.scale(1, 1, 1.18);
  G.bowler = new THREE.SphereGeometry(0.115, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2); G.bowler.scale(1, 0.95, 1.1);
  G.bowlerBrim = new THREE.CylinderGeometry(0.15, 0.155, 0.012, 18); G.bowlerBrim.scale(1, 1, 1.15);
  G.flatCrown = new THREE.CylinderGeometry(0.11, 0.115, 0.09, 14);
  G.flatBrim = new THREE.CylinderGeometry(0.25, 0.25, 0.012, 20);
  G.straw = new THREE.CylinderGeometry(0.28, 0.29, 0.015, 20);
  G.strawCrown = new THREE.CylinderGeometry(0.1, 0.115, 0.1, 14);
  G.bonnet = new THREE.SphereGeometry(0.13, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.6); G.bonnet.rotateX(-0.5);
  G.coat = new THREE.CylinderGeometry(0.2, 0.32, 0.95, 14, 1, true, 0.35, Math.PI * 2 - 0.7); G.coat.translate(0, -0.42, 0);
  G.dress = new THREE.CylinderGeometry(0.19, 0.42, 0.95, 16, 1, false); G.dress.translate(0, -0.45, 0);
  G.apron = new THREE.BoxGeometry(0.3, 0.6, 0.02); G.apron.translate(0, -0.2, 0.135);
  G.bandana = new THREE.ConeGeometry(0.11, 0.14, 10, 1, true); G.bandana.rotateX(Math.PI); G.bandana.translate(0, 0.04, 0.02);
  G.badge = new THREE.CylinderGeometry(0.025, 0.025, 0.01, 5); G.badge.rotateX(Math.PI / 2);
  G.collar = new THREE.BoxGeometry(0.05, 0.03, 0.01);
  G.belt = new THREE.CylinderGeometry(0.165, 0.165, 0.05, 14); G.belt.scale(1.12, 1, 0.78);
  G.holster = new THREE.BoxGeometry(0.06, 0.18, 0.1);
  // revolver
  const barrel = new THREE.CylinderGeometry(0.012, 0.012, 0.2, 8); barrel.rotateX(Math.PI / 2); barrel.translate(0, 0.035, 0.12);
  const cyl = new THREE.CylinderGeometry(0.024, 0.024, 0.05, 8); cyl.rotateX(Math.PI / 2); cyl.translate(0, 0.03, 0.03);
  const grip = new THREE.BoxGeometry(0.03, 0.09, 0.035); grip.rotateX(0.35); grip.translate(0, -0.015, -0.005);
  G.gunMetal = [barrel, cyl]; G.gunGrip = grip;
  G.ready = true;
  return G;
}

let uid = 0;
export class Humanoid {
  constructor(outfitId = 'citizen', opts = {}) {
    geo();
    this.id = uid++;
    this.root = new THREE.Group();
    this.root.userData.humanoid = this;
    this.seed = opts.seed ?? Math.random() * 1e6;
    this.skin = opts.skin ?? SKIN[Math.floor(this.rand() * SKIN.length)];
    this.facial = opts.facial ?? Math.floor(this.rand() * 4); // 0 none 1 stache 2 beard 3 stubble
    this.hairColor = opts.hair ?? HAIR[Math.floor(this.rand() * HAIR.length)];
    this.height = opts.height ?? 0.95 + this.rand() * 0.1;
    this.female = !!opts.female;
    this.root.scale.setScalar(this.height);
    this.phase = this.rand() * 10;
    this.speed = 0; this.crouch = 0; this.aim = 0; this.sit = 0; this.ride = 0;
    this.lie = 0; this.lieTarget = 0; this.carry = 0; this.carried = 0; this.subdue = 0; this.talk = 0;
    this.lookYaw = 0;
    this.build();
    this.setOutfit(outfitId);
  }
  rand() { this.seed = (this.seed * 16807 + 11) % 2147483647; return (this.seed % 10000) / 10000; }

  build() {
    const g = G, skin = clothMat(this.skin, 0.6);
    const mk = (geom, mat, parent, cast = true) => { const m = new THREE.Mesh(geom, mat); m.castShadow = cast; m.receiveShadow = true; parent.add(m); return m; };
    this.hips = new THREE.Group(); this.hips.position.y = 0.95; this.root.add(this.hips);
    this.spine = new THREE.Group(); this.spine.position.y = 0.04; this.hips.add(this.spine);
    this.headG = new THREE.Group(); this.headG.position.y = 0.6; this.spine.add(this.headG);
    this.m = {};
    this.m.pelvis = mk(g.pelvis, null, this.hips);
    this.m.belt = mk(g.belt, clothMat(0x2a1c12, 0.6), this.hips); this.m.belt.position.y = 0.06;
    this.m.holster = mk(g.holster, clothMat(0x3a2414, 0.7), this.hips); this.m.holster.position.set(0.19, -0.05, 0.02);
    this.m.torso = mk(g.torso, null, this.spine);
    this.m.vest = mk(g.vest, null, this.spine);
    this.m.apron = mk(g.apron, null, this.spine); this.m.apron.position.y = 0.2;
    this.m.neck = mk(g.neck, skin, this.spine);
    this.m.bandana = mk(g.bandana, null, this.spine); this.m.bandana.position.y = 0.53;
    this.m.badge = mk(g.badge, clothMat(0xd8b048, 0.3, 1), this.spine); this.m.badge.position.set(-0.1, 0.42, 0.135);
    this.m.collar = mk(g.collar, clothMat(0xf4f4f0, 0.6), this.spine); this.m.collar.position.set(0, 0.55, 0.06);
    this.m.head = mk(g.head, skin, this.headG);
    this.m.jaw = mk(g.jaw, skin, this.headG);
    this.m.nose = mk(g.nose, skin, this.headG);
    const eyeM = clothMat(0x101010, 0.3);
    for (const s of [-1, 1]) {
      const e = mk(g.eye, eyeM, this.headG, false); e.position.set(s * 0.038, 0.125, 0.093);
      const b = mk(g.brow, clothMat(this.hairColor, 0.9), this.headG, false); b.position.set(s * 0.04, 0.15, 0.098); b.rotation.z = -s * 0.15;
    }
    this.m.stache = mk(g.stache, clothMat(this.hairColor, 0.9), this.headG);
    this.m.beard = mk(g.beard, clothMat(this.hairColor, 0.9), this.headG);
    this.m.hair = mk(g.hair, clothMat(this.hairColor, 0.9), this.headG);
    this.hatG = new THREE.Group(); this.hatG.position.y = 0.19; this.headG.add(this.hatG);
    // limbs
    this.legs = []; this.arms = [];
    for (const s of [-1, 1]) {
      const thighG = new THREE.Group(); thighG.position.set(s * 0.095, -0.02, 0); this.hips.add(thighG);
      const thigh = mk(g.thigh, null, thighG);
      const kneeG = new THREE.Group(); kneeG.position.y = -0.43; thighG.add(kneeG);
      const shin = mk(g.shin, null, kneeG);
      const boot = mk(g.boot, null, kneeG);
      this.legs.push({ thighG, kneeG, thigh, shin, boot, s });
      const shG = new THREE.Group(); shG.position.set(s * 0.215, 0.5, 0); this.spine.add(shG);
      const ua = mk(g.upperArm, null, shG);
      const elG = new THREE.Group(); elG.position.y = -0.27; shG.add(elG);
      const fa = mk(g.forearm, null, elG);
      const hand = mk(g.hand, skin, elG);
      this.arms.push({ shG, elG, ua, fa, hand, s });
    }
    this.m.coat = mk(g.coat, null, this.spine); this.m.coat.position.y = 0.52;
    this.m.dress = mk(g.dress, null, this.hips); this.m.dress.position.y = 0.12;
    // revolver in right hand
    this.gun = new THREE.Group();
    const gm = clothMat(0x2a2a2c, 0.35, 0.9), gg = clothMat(0x5a3a22, 0.6);
    for (const p of G.gunMetal) mk(p, gm, this.gun);
    mk(G.gunGrip, gg, this.gun);
    this.gun.position.set(0, -0.31, 0.03);
    this.gun.rotation.x = -Math.PI / 2;
    this.arms[1].elG.add(this.gun);
    this.gun.visible = false;
  }

  setOutfit(id) {
    let o = OUTFITS[id] || OUTFITS.citizen;
    this.outfitId = id;
    if (o.random) {
      const r = () => this.rand();
      const pick = (arr) => arr[Math.floor(r() * arr.length)];
      o = {
        name: o.name, dress: o.dress,
        shirt: o.dress ? pick(DRESS) : pick([0xd8d0c0, 0xb8a888, 0x8a9aa8, ...CLOTH]),
        pants: pick(CLOTH), vest: r() < 0.5 ? pick(CLOTH) : null, coat: !o.dress && r() < 0.25 ? pick(CLOTH) : null,
        hat: o.dress ? (r() < 0.6 ? 'bonnet' : 'none') : pick(['stetson', 'stetson', 'bowler', 'straw', 'none']),
        hatColor: pick([0x2a2420, 0x5a4430, 0x8a7050, 0x3a3a3a, 0xa89070]), boots: pick([0x2a1c12, 0x3a2a1a, 0x1a1410]),
        bandana: r() < 0.2 ? pick([0x8a2a22, 0x2a4a8a, 0x3a3a2a]) : null,
        apron: o.dress && r() < 0.3 ? 0xe8e4d8 : null,
      };
      this.female = !!o.dress;
    }
    this.outfit = o;
    const m = this.m;
    const shirt = clothMat(o.shirt), pants = clothMat(o.pants), boots = clothMat(o.boots ?? 0x2a1c12, 0.55);
    m.pelvis.material = pants;
    m.torso.material = shirt;
    m.vest.visible = !!o.vest; if (o.vest) m.vest.material = clothMat(o.vest, 0.75);
    m.coat.visible = !!o.coat && !o.dress; if (o.coat) m.coat.material = clothMat(o.coat, 0.9);
    m.coat.material && (m.coat.material.side = THREE.DoubleSide);
    m.dress.visible = !!o.dress; if (o.dress) m.dress.material = clothMat(o.shirt, 0.9);
    m.apron.visible = !!o.apron; if (o.apron) m.apron.material = clothMat(o.apron, 0.9);
    m.bandana.visible = !!o.bandana; if (o.bandana) { m.bandana.material = clothMat(o.bandana, 0.9); m.bandana.material.side = THREE.DoubleSide; }
    m.badge.visible = !!o.badge;
    m.collar.visible = !!o.collar;
    m.holster.visible = !o.dress && id !== 'underwear';
    m.belt.visible = !o.dress;
    for (const L of this.legs) { L.thigh.material = pants; L.shin.material = o.dress ? clothMat(0x2a2420) : pants; L.boot.material = boots; L.thigh.visible = L.shin.visible = true; }
    const sleeve = o.coat ? clothMat(o.coat, 0.9) : shirt;
    for (const A of this.arms) { A.ua.material = sleeve; A.fa.material = sleeve; }
    m.stache.visible = !this.female && (this.facial === 1 || this.facial === 2);
    m.beard.visible = !this.female && this.facial === 2;
    m.hair.material = clothMat(o.hair ?? this.hairColor, 0.9);
    m.hair.scale.set(1, this.female ? 1.15 : 1, this.female ? 1.2 : 1);
    // hat
    this.hatG.clear();
    const hc = clothMat(o.hatColor ?? 0x2a2420, 0.9);
    const add = (geom, mat, y = 0) => { const h = new THREE.Mesh(geom, mat); h.position.y = y; h.castShadow = true; this.hatG.add(h); return h; };
    if (o.hat === 'stetson') { add(G.brim, hc, 0); add(G.crown, hc, 0.005); add(G.band, clothMat(0x1a1410), 0.02); this.hatG.rotation.x = -0.06; }
    else if (o.hat === 'bowler') { add(G.bowlerBrim, hc, 0); add(G.bowler, hc, 0.0); }
    else if (o.hat === 'flat') { add(G.flatBrim, hc, 0); add(G.flatCrown, hc, 0.045); }
    else if (o.hat === 'straw') { add(G.straw, hc, 0); add(G.strawCrown, hc, 0.05); }
    else if (o.hat === 'bonnet') { const b = add(G.bonnet, hc, -0.06); b.position.z = -0.01; }
    m.hair.visible = o.hat === 'none' || o.hat === 'bonnet' || this.female;
  }

  setShadows(on) { this.root.traverse((o) => { if (o.isMesh) o.castShadow = on; }); }

  // Animation. state: {speed, crouch, aim, sit, ride, dead}
  update(dt) {
    const sp = this.speed;
    const run = clamp((sp - 2.2) / 3, 0, 1);
    const moving = clamp(sp / 1.2, 0, 1);
    this.phase += dt * (sp * (2.3 - run * 0.6) + 0.0001);
    const ph = this.phase;
    const A = lerp(0.45, 0.85, run) * moving * (1 - this.crouch * 0.3);
    const L = this.legs, Ar = this.arms;

    if (this.lie > 0.001 || this.lieTarget > 0) this.lie = damp(this.lie, this.lieTarget, 5, dt);
    const lie = this.lie;
    const sit = this.sit, ride = this.ride;
    const crouch = this.crouch;

    // hips height + lean
    const bob = Math.abs(Math.sin(ph)) * 0.05 * moving * (1 + run);
    let hipsY = 0.95 - crouch * 0.32 + bob - sit * 0.38 - ride * 0.0;
    hipsY = lerp(hipsY, 0.14, lie);
    this.hips.position.y = hipsY;
    this.hips.position.z = lerp(0, -0.5, lie);
    this.hips.rotation.x = lerp(0, -Math.PI / 2, lie);
    this.hips.rotation.y = Math.sin(ph) * 0.12 * moving * (1 - lie);
    this.spine.rotation.x = (run * 0.22 + crouch * 0.45 - this.aim * crouch * 0.25 + sit * 0.05) * (1 - lie) + this.carry * 0.25;
    this.spine.rotation.y = -Math.sin(ph) * 0.18 * moving * (1 - lie) + this.aim * 0.25;
    this.headG.rotation.y = clamp(this.lookYaw, -1.1, 1.1) * (1 - lie) - this.aim * 0.25;
    this.headG.rotation.x = -crouch * 0.3 + (this.talk ? Math.sin(performance.now() * 0.008 + this.id) * 0.04 : 0) + lie * 0.2;

    for (const leg of L) {
      const s = leg.s, p = ph + (s > 0 ? Math.PI : 0);
      let tx = Math.sin(p) * A - crouch * 0.6;
      let kn = (Math.max(0, Math.sin(p + 1.3)) * A * 1.6) + crouch * 1.1 + 0.05;
      let tz = 0;
      tx = lerp(tx, -1.5, sit); kn = lerp(kn, 1.5, sit);
      tx = lerp(tx, -1.2, ride); kn = lerp(kn, 1.25, ride); tz = lerp(0, s * 0.45, ride);
      tx = lerp(tx, 0.05, lie); kn = lerp(kn, 0.1, lie); tz = lerp(tz, s * 0.12, lie);
      leg.thighG.rotation.set(-tx, 0, tz);
      leg.kneeG.rotation.x = kn;
    }
    // arms
    for (const arm of Ar) {
      const s = arm.s, p = ph + (s > 0 ? 0 : Math.PI);
      let sx = Math.sin(p) * A * 0.8 + crouch * 0.3;
      let sz = s * 0.12;
      let el = -0.15 - run * 1.1 - crouch * 0.4;
      // idle breathing
      sz += s * Math.sin(performance.now() * 0.0015 + this.id) * 0.02;
      if (s > 0) {
        // right arm aims
        sx = lerp(sx, -1.5, this.aim); el = lerp(el, -0.08, this.aim); sz = lerp(sz, -0.1, this.aim);
      } else {
        sx = lerp(sx, -1.1, this.aim * 0.7); el = lerp(el, -0.6, this.aim * 0.7); sz = lerp(sz, 0.35, this.aim * 0.7);
      }
      sx = lerp(sx, -0.5, sit * (1 - this.aim)); el = lerp(el, -0.9, sit * (1 - this.aim));
      sx = lerp(sx, -0.9, ride * (1 - this.aim)); el = lerp(el, -0.8, ride * (1 - this.aim));
      sx = lerp(sx, -1.4, this.subdue); el = lerp(el, -1.5, this.subdue); sz = lerp(sz, -s * 0.2, this.subdue);
      if (s < 0) { sx = lerp(sx, -2.6, this.carry); el = lerp(el, -1.2, this.carry); }
      sx = lerp(sx, -0.3, lie); sz = lerp(sz, s * 0.6, lie); el = lerp(el, -0.2, lie);
      if (this.talk && s < 0 && !this.aim) { sx += Math.sin(performance.now() * 0.004 + this.id) * 0.15 - 0.3; el -= 0.5; }
      arm.shG.rotation.set(sx, 0, sz);
      arm.elG.rotation.x = el;
    }
    this.gun.visible = this.aim > 0.2 && !this.hideGun;
    // being carried: limp over the shoulder
    if (this.carried) {
      this.hips.rotation.x = Math.PI / 2 * 0.95;
      this.hips.position.set(0, 1.45, 0.05);
      this.spine.rotation.x = 0.4;
      for (const leg of L) { leg.thighG.rotation.set(-0.5, 0, 0); leg.kneeG.rotation.x = 0.6; }
      for (const arm of Ar) { arm.shG.rotation.set(0.2, 0, arm.s * 0.1); arm.elG.rotation.x = -0.1; }
    }
  }
}
