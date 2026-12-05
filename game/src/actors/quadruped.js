import * as THREE from 'three';
import { clamp, lerp, damp } from '../util.js';
import { clothMat } from './humanoid.js';

const TYPES = {
  horse: { bodyR: 0.36, bodyL: 1.05, height: 1.42, legU: 0.46, legL: 0.5, legR: 0.085, neckL: 0.75, headL: 0.55, headR: 0.11, tail: 0.75, colors: [0x5a3a22, 0x2a1c14, 0x8a6a4a, 0x3a3634, 0xb8a080, 0x6a4a2a] },
  deer: { bodyR: 0.24, bodyL: 0.75, height: 0.98, legU: 0.32, legL: 0.38, legR: 0.045, neckL: 0.5, headL: 0.3, headR: 0.075, tail: 0.15, colors: [0x8a6a48, 0x7a5a3c, 0x9a7a55] },
  cow: { bodyR: 0.42, bodyL: 1.15, height: 1.2, legU: 0.35, legL: 0.38, legR: 0.09, neckL: 0.45, headL: 0.45, headR: 0.13, tail: 0.6, colors: [0x2a2420, 0x6a3a22, 0xd8d0c0, 0x8a5a3a] },
};

export class Quadruped {
  constructor(type = 'horse', opts = {}) {
    const T = TYPES[type];
    this.type = type; this.T = T;
    this.root = new THREE.Group();
    this.color = opts.color ?? T.colors[Math.floor(Math.random() * T.colors.length)];
    const body = clothMat(this.color, 0.65), dark = clothMat(opts.mane ?? 0x1a1410, 0.9), hoof = clothMat(0x1a1612, 0.6);
    const belly = type === 'deer' ? clothMat(0xd8c8a8, 0.8) : body;
    this.phase = Math.random() * 10;
    this.speed = 0;
    this.lie = 0; this.lieTarget = 0;
    this.headDown = 0;
    const mk = (g, m, p) => { const x = new THREE.Mesh(g, m); x.castShadow = true; x.receiveShadow = true; p.add(x); return x; };

    this.bodyG = new THREE.Group(); this.bodyG.position.y = T.height; this.root.add(this.bodyG);
    const bg = new THREE.CapsuleGeometry(T.bodyR, T.bodyL, 6, 14); bg.rotateX(Math.PI / 2); bg.scale(1, 1.05, 1);
    mk(bg, body, this.bodyG);
    const chest = new THREE.SphereGeometry(T.bodyR * 1.05, 12, 10); chest.scale(1, 1.1, 1);
    mk(chest, body, this.bodyG).position.set(0, 0.03, T.bodyL * 0.42);
    const rump = new THREE.SphereGeometry(T.bodyR * 1.08, 12, 10);
    mk(rump, body, this.bodyG).position.set(0, 0.05, -T.bodyL * 0.42);
    if (type === 'deer') { const bl = new THREE.SphereGeometry(T.bodyR * 0.8, 10, 6); bl.scale(0.9, 0.5, 2.2); mk(bl, belly, this.bodyG).position.set(0, -T.bodyR * 0.55, 0); }
    if (type === 'cow' && this.color === 0x2a2420) { const sp = new THREE.SphereGeometry(T.bodyR * 0.7, 8, 6); mk(sp, clothMat(0xe8e0d0), this.bodyG).position.set(T.bodyR * 0.45, 0.05, -0.1); }

    // neck & head
    this.neckG = new THREE.Group(); this.neckG.position.set(0, T.bodyR * 0.35, T.bodyL * 0.5 + T.bodyR * 0.3); this.bodyG.add(this.neckG);
    this.neckBase = type === 'cow' ? -0.25 : type === 'deer' ? -0.85 : -0.75;
    this.neckG.rotation.x = this.neckBase;
    const ng = new THREE.CapsuleGeometry(T.bodyR * 0.55, T.neckL, 4, 10); ng.scale(0.75, 1, 1.15); ng.translate(0, T.neckL / 2, 0);
    mk(ng, body, this.neckG);
    if (type === 'horse') { const mane = new THREE.BoxGeometry(0.05, T.neckL + 0.1, 0.12); mane.translate(0, T.neckL / 2 + 0.05, -T.bodyR * 0.45); mk(mane, dark, this.neckG); }
    this.headG = new THREE.Group(); this.headG.position.y = T.neckL + T.bodyR * 0.25; this.neckG.add(this.headG);
    this.headG.rotation.x = -this.neckBase + 0.9;
    const hg = new THREE.CapsuleGeometry(T.headR, T.headL, 4, 10); hg.scale(0.85, 1, 1); hg.translate(0, T.headL / 2, 0);
    mk(hg, body, this.headG);
    const muzzle = new THREE.SphereGeometry(T.headR * 0.9, 8, 6); muzzle.scale(0.9, 1, 0.85);
    mk(muzzle, type === 'deer' ? clothMat(0x2a2420) : clothMat(0x3a2a20, 0.7), this.headG).position.y = T.headL + T.headR * 0.4;
    for (const s of [-1, 1]) {
      const ear = new THREE.ConeGeometry(T.headR * (type === 'deer' ? 0.5 : 0.3), T.headR * (type === 'deer' ? 1.8 : 1.1), 5);
      const e = mk(ear, body, this.headG); e.position.set(s * T.headR * 0.6, -T.headR * 0.2, -T.headR * 0.8); e.rotation.set(-1.9, 0, s * (type === 'deer' ? 0.9 : 0.2));
      const eye = mk(new THREE.SphereGeometry(T.headR * 0.18, 6, 4), clothMat(0x080808, 0.2), this.headG); eye.position.set(s * T.headR * 0.8, T.headL * 0.25, -T.headR * 0.3);
      if (type === 'cow') { const horn = mk(new THREE.ConeGeometry(0.03, 0.18, 6), clothMat(0xd8ccb0, 0.5), this.headG); horn.position.set(s * 0.12, 0, -0.12); horn.rotation.set(0, 0, -s * 1.2); }
      if (type === 'deer' && opts.antlers) {
        const ag = new THREE.Group(); ag.position.set(s * 0.05, -0.02, -0.1); ag.rotation.set(-0.9, 0, s * 0.4); this.headG.add(ag);
        const am = clothMat(0xd8c8a0, 0.6);
        const beam = new THREE.CylinderGeometry(0.012, 0.02, 0.45, 5); beam.translate(0, 0.22, 0); mk(beam, am, ag);
        for (let t = 0; t < 3; t++) { const tine = new THREE.CylinderGeometry(0.008, 0.012, 0.2, 4); tine.translate(0, 0.1, 0); const m = mk(tine, am, ag); m.position.y = 0.12 + t * 0.12; m.rotation.x = 0.8; }
      }
    }
    // legs
    this.legs = [];
    const fz = T.bodyL * 0.45, hz = -T.bodyL * 0.45, lx = T.bodyR * 0.55;
    for (const [x, z, front] of [[-lx, fz, 1], [lx, fz, 1], [-lx, hz, 0], [lx, hz, 0]]) {
      const top = new THREE.Group(); top.position.set(x, -T.bodyR * 0.4, z); this.bodyG.add(top);
      const ug = new THREE.CapsuleGeometry(T.legR * (front ? 1.2 : 1.5), T.legU, 4, 8); ug.translate(0, -T.legU / 2, 0);
      mk(ug, body, top);
      const knee = new THREE.Group(); knee.position.y = -T.legU; top.add(knee);
      const lg = new THREE.CapsuleGeometry(T.legR * 0.7, T.legL, 4, 8); lg.translate(0, -T.legL / 2, 0);
      mk(lg, type === 'horse' && Math.random() < 0.4 ? clothMat(0xd8d0c0, 0.7) : body, knee);
      const hf = new THREE.CylinderGeometry(T.legR * 0.8, T.legR * 1.0, 0.08, 8); hf.translate(0, -T.legL - T.legR * 0.4, 0);
      mk(hf, hoof, knee);
      this.legs.push({ top, knee, front, side: x > 0 ? 1 : 0 });
    }
    // tail
    this.tailG = new THREE.Group(); this.tailG.position.set(0, T.bodyR * 0.5, -T.bodyL * 0.5 - T.bodyR * 0.8); this.bodyG.add(this.tailG);
    const tg = type === 'horse' ? new THREE.ConeGeometry(0.1, T.tail, 8) : new THREE.ConeGeometry(0.05, T.tail, 6);
    tg.rotateX(Math.PI); tg.translate(0, -T.tail / 2, 0);
    mk(tg, type === 'horse' ? dark : type === 'deer' ? clothMat(0xe8e0d0) : body, this.tailG);
    this.tailG.rotation.x = type === 'deer' ? -2.4 : 0.35;

    if (opts.saddle) {
      const sad = clothMat(0x4a2c18, 0.55);
      const s1 = new THREE.BoxGeometry(0.62, 0.1, 0.7); mk(s1, sad, this.bodyG).position.set(0, T.bodyR + 0.02, 0.1);
      const blanket = new THREE.BoxGeometry(0.8, 0.04, 0.85); mk(blanket, clothMat(0x7a2a1e, 0.9), this.bodyG).position.set(0, T.bodyR - 0.02, 0.1);
      const horn = new THREE.CylinderGeometry(0.04, 0.05, 0.15, 8); mk(horn, sad, this.bodyG).position.set(0, T.bodyR + 0.13, 0.42);
      const cantle = new THREE.BoxGeometry(0.4, 0.15, 0.06); mk(cantle, sad, this.bodyG).position.set(0, T.bodyR + 0.1, -0.22);
      for (const s of [-1, 1]) { const st = new THREE.BoxGeometry(0.04, 0.5, 0.06); mk(st, clothMat(0x2a1a10), this.bodyG).position.set(s * 0.36, T.bodyR - 0.25, 0.12); }
      const bag = new THREE.BoxGeometry(0.2, 0.28, 0.3); for (const s of [-1, 1]) mk(bag, sad, this.bodyG).position.set(s * 0.38, T.bodyR - 0.1, -0.45);
      const roll = new THREE.CylinderGeometry(0.1, 0.1, 0.7, 10); roll.rotateZ(Math.PI / 2); mk(roll, clothMat(0x6a6a50), this.bodyG).position.set(0, T.bodyR + 0.12, -0.38);
    }
    this.saddleY = T.height + T.bodyR + 0.12;
  }

  update(dt, t) {
    const T = this.T, sp = this.speed;
    const gallop = clamp((sp - 5) / 4, 0, 1), trot = clamp((sp - 2) / 2, 0, 1) * (1 - gallop);
    const mv = clamp(sp / 1, 0, 1);
    const scale = this.type === 'horse' ? 1 : this.type === 'deer' ? 1.4 : 1.1;
    this.phase += dt * (sp * 1.35 * scale / (1 + gallop * 0.6) + 0.0001);
    const ph = this.phase;
    const amp = lerp(0.35, 0.55, trot) * mv + gallop * 0.75;
    const offs = gallop > 0.5 ? [0, 0.1, 0.55, 0.65] : trot > 0.5 ? [0, 0.5, 0.5, 0] : [0.25, 0.75, 0, 0.5];
    this.legs.forEach((L, i) => {
      const p = (ph + offs[i] * Math.PI * 2);
      const sw = Math.sin(p) * amp;
      L.top.rotation.x = sw * (L.front ? 1 : 0.9) * (1 - this.lie);
      L.knee.rotation.x = (L.front ? -1 : 1) * Math.max(0, Math.sin(p + (L.front ? -1.4 : 1.4))) * amp * 1.4 * (1 - this.lie) + this.lie * (L.front ? -2.4 : 2.4);
    });
    this.lie = damp(this.lie, this.lieTarget, 3, dt);
    const bob = Math.abs(Math.sin(ph * (gallop > 0.5 ? 1 : 2))) * 0.06 * (trot + gallop * 1.5);
    this.bodyG.position.y = lerp(T.height + bob, T.bodyR + 0.05, this.lie);
    this.bodyG.rotation.x = Math.sin(ph) * 0.06 * gallop;
    this.bodyG.rotation.z = this.lie * 1.3;
    const hd = this.headDown;
    this.neckG.rotation.x = this.neckBase + Math.sin(ph) * 0.08 * (trot + gallop) + hd * 1.5 + (gallop * 0.3);
    this.headG.rotation.x = -this.neckBase + 0.9 + hd * 0.6;
    this.tailG.rotation.z = Math.sin(t * 2.1 + this.phase) * 0.15;
    this.tailG.rotation.x = (this.type === 'deer' ? -2.4 : 0.35) + gallop * 0.6;
  }
}
