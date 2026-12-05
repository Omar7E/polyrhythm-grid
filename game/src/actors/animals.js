import * as THREE from 'three';
import { Quadruped } from './quadruped.js';
import { HorseModel, horseModelReady } from './horsemodel.js';
import { G, groundAt, isDeep } from '../state.js';
import { resolve } from '../world/colliders.js';
import { slopeAt, heightAt, placeAt } from '../world/terrain.js';
import { EXT } from '../world/layout.js';
import { INTERACTABLES } from '../world/settlements.js';
import { angleDiff, clamp, damp, mulberry32 } from '../util.js';

// ---------------- The player's horse ----------------
export class Horse {
  constructor(x, z) {
    this.q = horseModelReady() ? new HorseModel({ tint: 0x9a7a62 }) : new Quadruped('horse', { saddle: true, color: 0x5a3a22, mane: 0x1a1410 });
    this.root = this.q.root;
    G.scene.add(this.root);
    this.pos = new THREE.Vector3(x, groundAt(x, z), z);
    this.yaw = 0.5; this.speed = 0; this.gait = 0; this.stamina = 1;
    this.called = false; this.stepAcc = 0; this.name = 'Juniper';
  }
  update(dt, input, rider) {
    const P = G.player;
    let targetSpeed = 0, turn = 0;
    if (rider) {
      // camera-relative steering
      const f = input.down('KeyW'), b = input.down('KeyS'), l = input.down('KeyA'), r = input.down('KeyD');
      if (input.hit('KeyW') && this.gait < 2) this.gait++;
      if (!f) this.gait = Math.min(this.gait, 1);
      const sprint = input.down('ShiftLeft') || input.down('ShiftRight');
      if (f || l || r) {
        let want = P.camYaw;
        if (l && !f) want += Math.PI / 2; else if (r && !f) want -= Math.PI / 2;
        else if (l) want += 0.6; else if (r) want -= 0.6;
        turn = angleDiff(this.yaw, want);
        targetSpeed = sprint && this.stamina > 0.05 ? 11.5 : this.gait >= 2 ? 7.5 : this.gait === 1 || f ? 4.2 : 1.8;
        if (!f) targetSpeed = Math.min(targetSpeed, 2.2);
      }
      if (b) targetSpeed = this.speed > 0.5 ? 0 : -1.2;
      if (sprint && this.speed > 9) this.stamina = Math.max(0, this.stamina - dt * 0.06); else this.stamina = Math.min(1, this.stamina + dt * 0.05);
    } else if (this.called) {
      const d = this.pos.distanceTo(P.pos);
      if (d < 3) { this.called = false; G.audio?.neigh(d); }
      else {
        if (d > 90) { // catch up off-screen
          const back = new THREE.Vector3(-Math.sin(P.camYaw), 0, -Math.cos(P.camYaw)).multiplyScalar(45).add(P.pos);
          this.pos.set(back.x, groundAt(back.x, back.z), back.z);
        }
        turn = angleDiff(this.yaw, Math.atan2(P.pos.x - this.pos.x, P.pos.z - this.pos.z));
        targetSpeed = d > 15 ? 9 : 3;
      }
    }
    this.speed = damp(this.speed, targetSpeed, targetSpeed > this.speed ? 1.4 : 2.5, dt);
    this.yaw += clamp(turn, -1, 1) * dt * (2.4 - Math.min(Math.abs(this.speed) / 12, 0.8) * 1.4) * (Math.abs(this.speed) > 0.2 || rider ? 1 : 0.5) * 1.6;
    const nx = this.pos.x + Math.sin(this.yaw) * this.speed * dt, nz = this.pos.z + Math.cos(this.yaw) * this.speed * dt;
    const steep = slopeAt(nx, nz) > 1.15 && heightAt(nx, nz) > this.pos.y;
    if (!steep && !isDeep(nx, nz)) { this.pos.x = nx; this.pos.z = nz; } else this.speed *= 0.5;
    if (Math.abs(this.speed) > 0.1) if (resolve(this.pos, 0.75)) this.speed *= 0.9;
    this.pos.x = clamp(this.pos.x, EXT.x0 + 60, EXT.x1 - 60); this.pos.z = clamp(this.pos.z, EXT.z0 + 60, EXT.z1 - 60);
    this.pos.y = groundAt(this.pos.x, this.pos.z, this.pos.y + 0.5);
    this.q.speed = Math.abs(this.speed);
    this.q.headDown = damp(this.q.headDown, this.speed < 0.1 && !rider ? 0.6 + Math.sin(G.t * 0.3) * 0.2 : 0, 1.5, dt);
    this.q.update(dt, G.t);
    // pitch with terrain
    const ahead = groundAt(this.pos.x + Math.sin(this.yaw) * 1, this.pos.z + Math.cos(this.yaw) * 1);
    const behind = groundAt(this.pos.x - Math.sin(this.yaw) * 1, this.pos.z - Math.cos(this.yaw) * 1);
    this.root.position.copy(this.pos);
    this.root.rotation.set(0, this.yaw, 0);
    this.root.rotateX(-Math.atan2(ahead - behind, 2) * 0.8);
    // hoof sounds
    this.stepAcc += Math.abs(this.speed) * dt;
    const stride = this.speed > 8 ? 2.6 : 1.3;
    if (this.stepAcc > stride) { this.stepAcc = 0; const d = this.pos.distanceTo(G.camera.position); G.audio?.hoof(0.35 / (1 + d * 0.08)); }
  }
  saddlePos(out) {
    out.set(0, this.q.saddleY + this.q.bodyG.position.y - this.q.T.height - 0.25, 0.08);
    return this.root.localToWorld(out);
  }
}

// ---------------- Wildlife ----------------
class Deer {
  constructor(x, z, herd, buck) {
    this.q = new Quadruped('deer', { antlers: buck });
    this.root = this.q.root; G.scene.add(this.root);
    this.pos = new THREE.Vector3(x, groundAt(x, z), z);
    this.yaw = Math.random() * 6.28; this.speed = 0; this.state = 'graze'; this.t = Math.random() * 5;
    this.herd = herd; this.dead = false; this.skinned = false; this.goal = null; this.kind = 'deer';
    this.radius = 0.45; this.center = 0.95;
  }
  update(dt) {
    const P = G.player;
    const d = this.pos.distanceTo(P.pos);
    this.root.visible = d < 220;
    if (this.dead) { this.q.lieTarget = 1; this.q.speed = 0; if (this.root.visible) this.q.update(dt, G.t); this.root.position.copy(this.pos); return; }
    this.t -= dt;
    const scare = (P.sprinting || P.mounted ? 45 : P.crouched ? 14 : 26);
    if (d < scare && this.state !== 'flee') this.startFlee(P.pos);
    if (this.state === 'flee') {
      if (this.t <= 0 || d > 90) { this.state = 'graze'; this.t = 4; this.speed = 0; }
    } else if (this.t <= 0) {
      if (this.state === 'graze') { this.state = 'walk'; this.t = 3 + Math.random() * 5; const a = Math.random() * 6.28; this.goal = [this.herd.x + Math.cos(a) * 18, this.herd.z + Math.sin(a) * 18]; }
      else { this.state = 'graze'; this.t = 4 + Math.random() * 8; }
    }
    let ts = 0;
    if (this.state === 'walk' && this.goal) { ts = 1.1; this.yaw += angleDiff(this.yaw, Math.atan2(this.goal[0] - this.pos.x, this.goal[1] - this.pos.z)) * dt * 2; }
    if (this.state === 'flee') ts = 9.5;
    this.speed = damp(this.speed, ts, 3, dt);
    const nx = this.pos.x + Math.sin(this.yaw) * this.speed * dt, nz = this.pos.z + Math.cos(this.yaw) * this.speed * dt;
    if (!isDeep(nx, nz) && slopeAt(nx, nz) < 1.3) { this.pos.x = nx; this.pos.z = nz; } else this.yaw += 1.5;
    if (this.speed > 0.2) resolve(this.pos, 0.4);
    this.pos.y = groundAt(this.pos.x, this.pos.z);
    this.q.speed = this.speed;
    this.q.headDown = damp(this.q.headDown, this.state === 'graze' ? 1 : 0, 2, dt);
    if (this.root.visible) this.q.update(dt, G.t);
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.yaw;
  }
  startFlee(from) {
    this.state = 'flee'; this.t = 7 + Math.random() * 3;
    this.yaw = Math.atan2(this.pos.x - from.x, this.pos.z - from.z) + (Math.random() - 0.5) * 0.8;
    for (const o of this.herd.members) if (o !== this && !o.dead && o.state !== 'flee') o.startFlee(from);
  }
  hit() {
    if (this.dead) return;
    this.dead = true;
    for (const o of this.herd.members) if (!o.dead) o.startFlee(this.pos);
    const self = this;
    INTERACTABLES.push({
      id: 'skin', get pos() { return self.pos; }, radius: 2.2,
      label: () => 'Skin deer', enabled: () => !self.skinned,
      action: () => { self.skinned = true; G.pelts++; G.player.busy(2.2, 'kneel'); G.hud.toast('Hunting', 'Deer pelt +1. Sell pelts at the General Store.'); setTimeout(() => { self.root.visible = false; G.scene.remove(self.root); }, 30000); },
    });
  }
}

class Cow {
  constructor(x, z, area) {
    this.q = new Quadruped('cow'); this.root = this.q.root; G.scene.add(this.root);
    this.pos = new THREE.Vector3(x, groundAt(x, z), z); this.yaw = Math.random() * 6.28; this.area = area; this.t = Math.random() * 6; this.speed = 0; this.kind = 'cow';
    this.radius = 0.6; this.center = 1.1; this.dead = false;
  }
  update(dt) {
    const d = this.pos.distanceTo(G.player.pos);
    this.root.visible = d < 200;
    if (this.dead) { this.q.lieTarget = 1; this.q.speed = 0; this.q.update(dt, G.t); this.root.position.copy(this.pos); return; }
    this.t -= dt;
    if (this.t <= 0) { this.t = 5 + Math.random() * 10; this.walking = !this.walking; if (this.walking) { const a = Math.random() * 6.28, r = Math.random() * this.area.r; this.goal = [this.area.x + Math.cos(a) * r, this.area.z + Math.sin(a) * r]; } }
    let ts = 0;
    if (this.walking && this.goal) { ts = 0.8; this.yaw += angleDiff(this.yaw, Math.atan2(this.goal[0] - this.pos.x, this.goal[1] - this.pos.z)) * dt; }
    this.speed = damp(this.speed, ts, 2, dt);
    this.pos.x += Math.sin(this.yaw) * this.speed * dt; this.pos.z += Math.cos(this.yaw) * this.speed * dt;
    this.pos.y = groundAt(this.pos.x, this.pos.z);
    this.q.speed = this.speed; this.q.headDown = damp(this.q.headDown, this.walking ? 0.2 : 1, 1.5, dt);
    if (this.root.visible) this.q.update(dt, G.t);
    this.root.position.copy(this.pos); this.root.rotation.y = this.yaw;
  }
  hit() { this.dead = true; }
}

class Bird {
  constructor(cx, cz, r, h, color = 0x2a2420, size = 1) {
    const g = new THREE.Group();
    const m = new THREE.MeshStandardMaterial({ color, roughness: 0.9, side: THREE.DoubleSide });
    const body = new THREE.Mesh(new THREE.ConeGeometry(0.12 * size, 0.6 * size, 6), m); body.rotation.x = Math.PI / 2; g.add(body);
    this.wings = [];
    for (const s of [-1, 1]) {
      const wg = new THREE.Group(); g.add(wg);
      const w = new THREE.Mesh(new THREE.PlaneGeometry(0.9 * size, 0.3 * size), m); w.position.x = s * 0.45 * size; w.rotation.x = -Math.PI / 2; wg.add(w);
      this.wings.push({ wg, s });
    }
    this.root = g; G.scene.add(g);
    this.cx = cx; this.cz = cz; this.r = r; this.h = h; this.a = Math.random() * 6.28; this.sp = 0.12 + Math.random() * 0.08;
  }
  update(dt) {
    this.a += this.sp * dt;
    const x = this.cx + Math.cos(this.a) * this.r, z = this.cz + Math.sin(this.a) * this.r;
    const y = heightAt(this.cx, this.cz) + this.h + Math.sin(this.a * 3) * 4;
    this.root.position.set(x, y, z);
    this.root.rotation.set(0, -this.a, Math.sin(this.a * 2) * 0.3 + 0.35);
    const flap = Math.sin(G.t * 7 + this.cx) > 0.6 ? Math.sin(G.t * 14) * 0.6 : 0.08;
    for (const w of this.wings) w.wg.rotation.z = w.s * flap;
  }
}

export function spawnWildlife() {
  const r = mulberry32(555);
  const herds = [[-520, -380], [-250, -560], [140, -470], [600, -150], [-640, 120], [560, 250], [-120, 640], [380, 640], [-330, -40], [250, 120]];
  for (const [hx, hz] of herds) {
    const herd = { x: hx, z: hz, members: [] };
    const n = 3 + Math.floor(r() * 3);
    for (let i = 0; i < n; i++) {
      const d = new Deer(hx + (r() - 0.5) * 16, hz + (r() - 0.5) * 16, herd, i === 0);
      herd.members.push(d); G.animals.push(d);
    }
  }
  const pasture = { x: -420, z: 110, r: 45 };
  for (let i = 0; i < 9; i++) G.animals.push(new Cow(pasture.x + (r() - 0.5) * 50, pasture.z + (r() - 0.5) * 50, pasture));
  G.birds = [];
  for (let i = 0; i < 5; i++) G.birds.push(new Bird((r() - 0.5) * 1000, (r() - 0.5) * 1000, 40 + r() * 60, 60 + r() * 40, 0x3a2a1c, 1.6));
  for (let i = 0; i < 6; i++) G.birds.push(new Bird(-20 + r() * 40, -10 + r() * 20, 15 + r() * 15, 25 + r() * 10, 0x101012, 0.8));
}
