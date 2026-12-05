import * as THREE from 'three';
import { Humanoid, OUTFITS } from './character.js';
import { G, groundAt, isDeep } from '../state.js';
import { resolve, rayBoxes } from '../world/colliders.js';
import { heightAt, placeAt } from '../world/terrain.js';
import { EXT } from '../world/layout.js';
import { INTERACTABLES, HIDING, SPOTS } from '../world/settlements.js';
import { PLACES } from '../world/layout.js';
import { clamp, damp, lerp, angleDiff } from '../util.js';

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _ray = new THREE.Ray();

export class Player {
  constructor() {
    this.h = new Humanoid('drifter', { seed: 1899, skin: 0xc8946c, facial: 0, hair: 0x2a1c10, skinIdx: 1, silenced: true, height: 1.0 });
    this.root = this.h.root;
    G.scene.add(this.root);
    const c = PLACES.camp;
    this.pos = new THREE.Vector3(c.x + 3, 0, c.z + 4);
    this.pos.y = groundAt(this.pos.x, this.pos.z);
    this.vel = new THREE.Vector3();
    this.yaw = 2.6; this.camYaw = 2.6; this.camPitch = -0.12;
    this.camSide = 1; this.camDist = 3.6;
    this.hp = 100; this.stamina = 1; this.ammo = 6; this.reserve = 36;
    this.disguise = 'drifter'; this.compromised = false;
    this.crouched = false; this.sprinting = false; this.moving = false; this.aiming = false; this.mounted = null; this.driving = null; this.lookT = 9;
    this.carrying = null; this.crimeT = 0; this.dead = false; this.busyT = 0; this.busyKind = null; this.busyCb = null;
    this.fireCd = 0; this.reloadT = 0; this.hurtT = 99; this.instinct = false; this.onGround = true;
    this.stepPh = 0; this.fov = 62; this.camPos = new THREE.Vector3(); this.recoil = 0;
    this.prompts = [];
  }

  setDisguise(id, look) {
    this.disguise = id;
    this.h.setOutfit(id);
    this.compromised = false;
    G.hud?.toast('Disguise', OUTFITS[id]?.name || id);
  }
  compromise(by) {
    if (!this.compromised) { this.compromised = true; G.contracts?.onSpotted(); G.hud?.toast('Compromised', `${by?.name || 'Someone'} has seen through you. Change disguise or lose them.`); }
  }
  busy(t, kind, cb) { this.busyT = t; this.busyKind = kind; this.busyCb = cb || null; }

  damage(d, from) {
    if (this.dead) return;
    this.hp -= d; this.hurtT = 0;
    G.hud?.damage(Math.min(1, d / 30));
    G.shake = Math.max(G.shake || 0, 0.25);
    if (this.hp <= 0) this.die();
  }
  die() {
    this.dead = true; this.h.lieTarget = 1;
    if (this.mounted) this.dismount();
    if (this.driving) this.exitCar(true);
    if (this.carrying) this.dropBody();
    G.hud?.banner('You Died', 'The valley takes another');
    setTimeout(() => G.respawn(), 3500);
  }

  // ---------- body handling ----------
  pickUp(npc) { this.carrying = npc; npc.carried = true; this.h.carry = 1; }
  dropBody(hideAt) {
    const n = this.carrying; if (!n) return;
    n.carried = false; n.h.carried = 0; this.carrying = null; this.h.carry = 0;
    if (hideAt) { n.hidden = true; n.root.visible = false; n.pos.set(hideAt.x, groundAt(hideAt.x, hideAt.z), hideAt.z); G.hud?.toast('Body hidden', hideAt.label); G.audio?.thud(1); return; }
    n.pos.set(this.pos.x + Math.sin(this.yaw) * 0.9, 0, this.pos.z + Math.cos(this.yaw) * 0.9);
    n.pos.y = groundAt(n.pos.x, n.pos.z);
    n.yaw = this.yaw;
    G.audio?.thud(1);
  }

  mount(horse) {
    this.mounted = horse; this.h.ride = 1; horse.called = false;
    G.hud?.toast(horse.name, 'Mounted. W to ride, Shift to gallop, E to dismount.');
  }
  dismount() {
    const h = this.mounted; this.mounted = null; this.h.ride = 0;
    this.pos.set(h.pos.x + Math.cos(h.yaw) * 1.2, 0, h.pos.z - Math.sin(h.yaw) * 1.2);
    resolve(this.pos, 0.35);
    this.pos.y = groundAt(this.pos.x, this.pos.z);
    h.speed = 0;
  }

  // ---------- cars ----------
  enterCar(car) {
    if (car.driver === 'ai') {
      // carjacking: the driver bolts, anyone watching saw a crime
      car.driver = null; car.ai = null; car.speed = 0;
      this.crimeT = 2; G.noise(car.pos, 18, 'thud');
      G.hud?.toast('Carjacked', `You pulled the driver out of a ${car.kind === 'police' ? 'police cruiser' : car.kind}.`);
      if (car.kind === 'police') G.raiseHeat(2, { name: 'Police' });
    }
    this.driving = car; car.driver = 'player'; car.ctl.throttle = 0;
    this.root.visible = false; this.crouched = false; this.aiming = false; this.h.aim = 0;
    this.camDistUser = undefined; this.camYaw = car.yaw; this.camPitch = -0.16; this.lookT = 9;
    if (!G.flags) G.flags = {};
    if (!G.flags.droveOnce) { G.flags.droveOnce = true; G.hud?.toast('Driving', 'W/S throttle and brake, A/D steer, Space handbrake, H horn, E to get out.'); }
  }
  exitCar(force) {
    const car = this.driving; if (!car) return;
    if (!force && Math.abs(car.speed) > 9) return;
    this.driving = null; car.driver = null; car.ctl.throttle = 0; car.ctl.steer = 0; car.ctl.hand = true;
    for (const side of [1, -1]) {
      // left door first (driver's side), then the right if that's blocked
      const lx = Math.cos(car.yaw) * side, lz = -Math.sin(car.yaw) * side;
      this.pos.set(car.pos.x + lx * (car.K.w / 2 + 0.7), 0, car.pos.z + lz * (car.K.w / 2 + 0.7));
      const bx = this.pos.x, bz = this.pos.z;
      resolve(this.pos, 0.35);
      if (Math.hypot(this.pos.x - bx, this.pos.z - bz) < 0.3) break;
    }
    this.pos.y = groundAt(this.pos.x, this.pos.z);
    this.vel.set(0, 0, 0); this.yaw = car.yaw;
    this.root.visible = true;
    G.audio?.engine(false);
  }
  updateDriving(dt, input) {
    const car = this.driving;
    const c = car.ctl;
    c.throttle = (input.down('KeyW') ? 1 : 0) - (input.down('KeyS') ? 1 : 0);
    c.steer = (input.down('KeyA') ? 1 : 0) - (input.down('KeyD') ? 1 : 0);
    c.hand = input.down('Space');
    if (input.hit('KeyH')) G.audio?.horn(1);
    G.audio?.engine(!car.wrecked, car.speed, Math.max(0, c.throttle));
    this.pos.copy(car.pos); this.yaw = car.yaw;
    this.moving = Math.abs(car.speed) > 0.5; this.sprinting = false;
    // the camera swings back behind the car unless the player is looking around
    this.lookT += dt;
    if (input.mouse.dx || input.mouse.dy) this.lookT = 0;
    if (this.lookT > 1.2 && Math.abs(car.speed) > 2) {
      const behind = car.speed < -2 ? car.yaw + Math.PI : car.yaw;
      this.camYaw += angleDiff(this.camYaw, behind) * Math.min(1, dt * 2.5);
      this.camPitch = damp(this.camPitch, -0.16, 2, dt);
    }
    this.prompts = Math.abs(car.speed) > 1 ? [] : [{ k: 'E', t: 'Get out' }, { k: 'H', t: 'Horn' }];
    if (input.hit('KeyE')) this.exitCar();
    this.root.position.copy(this.pos);
    this.updateCamera(dt, input);
  }

  // ---------- target finding ----------
  meleeTarget() {
    let best = null, bd = 1.9;
    for (const n of G.npcs) {
      if (!n.alive || n.inside) continue;
      const d = n.pos.distanceTo(this.pos);
      if (d > bd) continue;
      const a = Math.abs(angleDiff(this.yaw, Math.atan2(n.pos.x - this.pos.x, n.pos.z - this.pos.z)));
      if (a > 1.0) continue;
      best = n; bd = d;
    }
    return best;
  }
  nearBody() {
    let best = null, bd = 2.0;
    for (const n of G.npcs) {
      if ((!n.dead && !n.ko) || n.hidden || n.carried) continue;
      const d = n.pos.distanceTo(this.pos);
      if (d < bd) { best = n; bd = d; }
    }
    return best;
  }

  // ---------- shooting ----------
  shoot() {
    if (this.ammo <= 0) { G.audio?.click(); this.reload(); return; }
    if (this.fireCd > 0 || this.reloadT > 0) return;
    this.ammo--; this.fireCd = 0.42; this.recoil = 1;
    G.contracts.stats.shots++;
    const cam = G.camera;
    _ray.origin.copy(cam.position);
    cam.getWorldDirection(_ray.direction);
    const spread = (this.moving ? 0.02 : 0.004) + (this.mounted ? 0.02 : 0);
    _ray.direction.x += (Math.random() - 0.5) * spread; _ray.direction.y += (Math.random() - 0.5) * spread; _ray.direction.normalize();
    // advance origin to the player's shoulder plane to avoid hitting things behind
    const along = _w.subVectors(this.pos, cam.position).dot(_ray.direction);
    _ray.origin.addScaledVector(_ray.direction, Math.max(0, along - 0.5));
    const maxD = 220;
    let best = { t: maxD, kind: 'none' };
    // NPCs
    const sph = (center, r) => { const s = new THREE.Sphere(center, r); return _ray.intersectSphere(s, _w) ? _ray.origin.distanceTo(_w) : Infinity; };
    for (const n of G.npcs) {
      if (n.inside || n.carried || n.hidden) continue;
      if (n.pos.distanceTo(this.pos) > maxD) continue;
      const s = n.h.height;
      if (n.dead || n.ko) { const t = sph(_v.copy(n.pos).setY(n.pos.y + 0.2), 0.5); if (t < best.t) best = { t, kind: 'corpse', n }; continue; }
      const parts = [[1.66, 0.14, 'head', 999], [1.3, 0.26, 'chest', 60], [0.95, 0.22, 'hips', 45], [0.5, 0.18, 'legs', 30]];
      for (const [y, r, part, dmg] of parts) {
        const yy = n.h.sit > 0.5 ? y - 0.35 : n.h.crouch > 0.5 ? y - 0.3 : y;
        const t = sph(_v.copy(n.pos).setY(n.pos.y + yy * s), r);
        if (t < best.t) best = { t, kind: 'npc', n, part, dmg };
      }
    }
    for (const a of G.animals) {
      if (a.dead) continue;
      const t = sph(_v.copy(a.pos).setY(a.pos.y + a.center), a.radius * 1.4);
      if (t < best.t) best = { t, kind: 'animal', a };
    }
    const tb = rayBoxes(_ray.origin.x, _ray.origin.y, _ray.origin.z, _ray.direction.x, _ray.direction.y, _ray.direction.z, best.t);
    if (tb < best.t) best = { t: tb, kind: 'wall' };
    // terrain march
    for (let t = 0.5; t < best.t; t += 1.0) {
      _v.copy(_ray.origin).addScaledVector(_ray.direction, t);
      if (_v.y < heightAt(_v.x, _v.z)) { best = { t, kind: 'ground' }; break; }
    }
    const hitP = _ray.origin.clone().addScaledVector(_ray.direction, best.t);
    const muzzle = new THREE.Vector3(); this.h.gun.getWorldPosition(muzzle);
    G.fx.muzzle(muzzle, _ray.direction);
    G.fx.tracer(muzzle, hitP);
    G.audio?.gunshot(0, 0);
    // crime & noise
    const inTown = placeAt(this.pos.x, this.pos.z) > 0.05 || G.npcs.some((n) => n.alive && n.dist < 55);
    if (inTown) this.crimeT = 1.5;
    G.noise(this.pos, 130, 'gunshot');
    if (best.kind === 'npc') {
      const n = best.n;
      G.fx.blood(hitP, _ray.direction);
      G.hud?.hitmark();
      this.crimeT = 1.5;
      const head = best.part === 'head';
      n.hit(head ? 999 : best.dmg, { byPlayer: true, weapon: 'gun', headshot: head, dir: _ray.direction.clone() });
    } else if (best.kind === 'animal') {
      G.fx.blood(hitP, _ray.direction); G.hud?.hitmark();
      best.a.hit();
    } else if (best.kind === 'ground' || best.kind === 'wall') G.fx.dust(hitP, 4, 0.25);
  }
  reload() {
    if (this.reloadT > 0 || this.ammo >= 6 || this.reserve <= 0) return;
    this.reloadT = 1.5; G.audio?.reload();
  }

  // ---------- per-frame ----------
  update(dt, input) {
    const cam = G.camera;
    if (this.dead) { this.h.speed = 0; this.h.update(dt); this.updateCamera(dt, input); return; }
    this.crimeT = Math.max(0, this.crimeT - dt);
    this.fireCd -= dt; this.hurtT += dt;
    if (this.hurtT > 6 && this.hp < 100) this.hp = Math.min(100, this.hp + dt * 5);
    if (this.reloadT > 0) { this.reloadT -= dt; if (this.reloadT <= 0) { const n = Math.min(6 - this.ammo, this.reserve); this.ammo += n; this.reserve -= n; } }

    // look
    const sens = 0.0022 * (this.aiming ? 0.55 : 1);
    this.camYaw -= input.mouse.dx * sens;
    this.camPitch = clamp(this.camPitch - input.mouse.dy * sens, -1.2, 0.75);
    if (input.hit('KeyV')) this.camSide *= -1;
    this.instinct = input.down('Tab');

    // busy actions (subdue, tamper, etc.)
    if (this.busyT > 0) {
      this.busyT -= dt;
      this.h.speed = 0;
      this.h.crouch = damp(this.h.crouch, this.busyKind === 'kneel' || this.busyKind === 'tamper' ? 1 : 0.3, 8, dt);
      this.h.subdue = this.busyKind === 'subdue' || this.busyKind === 'knife' ? 1 : 0;
      if (this.busyT <= 0) { this.h.subdue = 0; if (this.busyCb) this.busyCb(); this.busyCb = null; this.busyKind = null; }
      this.trespassClimb = this.busyKind === 'tamper';
      this.h.update(dt); this.place(); this.updateCamera(dt, input); return;
    }
    this.trespassClimb = false;

    // aiming
    const canAim = !this.carrying;
    this.aiming = canAim && input.mouse.right;
    this.h.aim = damp(this.h.aim, this.aiming ? 1 : 0, 12, dt);
    if (this.aiming && input.mouse.leftPressed) this.shoot();
    if (input.hit('KeyR')) this.reload();
    if (input.hit('Digit1') && !G.dialogue?.active?.choices?.length && G.tonics > 0 && this.hp < 100) { G.tonics--; this.hp = Math.min(100, this.hp + 60); G.hud.toast('Painkillers', 'You feel steadier.'); }

    if (this.mounted) { this.updateMounted(dt, input); return; }
    if (this.driving) { this.aiming = false; this.h.aim = 0; this.updateDriving(dt, input); return; }

    // movement
    if (input.hit('KeyC')) this.crouched = !this.crouched;
    const f = (input.down('KeyW') ? 1 : 0) - (input.down('KeyS') ? 1 : 0);
    const s = (input.down('KeyD') ? 1 : 0) - (input.down('KeyA') ? 1 : 0);
    const len = Math.hypot(f, s);
    this.moving = len > 0;
    const wantSprint = (input.down('ShiftLeft') || input.down('ShiftRight')) && this.moving && !this.carrying && this.stamina > 0.05;
    this.sprinting = wantSprint && !this.aiming;
    if (this.sprinting) { this.crouched = false; this.stamina = Math.max(0, this.stamina - dt * 0.12); } else this.stamina = Math.min(1, this.stamina + dt * 0.2);
    const wading = heightAt(this.pos.x, this.pos.z) < -0.2;
    let speed = this.sprinting ? 6.4 : this.crouched ? 1.5 : this.aiming ? 1.7 : 2.6;
    if (this.carrying) speed = 1.6;
    if (wading) speed *= 0.6;
    if (this.moving) {
      const fx = Math.sin(this.camYaw), fz = Math.cos(this.camYaw);
      const mx = (fx * f - fz * s) / len, mz = (fz * f + fx * s) / len;
      this.vel.x = damp(this.vel.x, mx * speed, 10, dt);
      this.vel.z = damp(this.vel.z, mz * speed, 10, dt);
      if (!this.aiming) this.yaw += angleDiff(this.yaw, Math.atan2(mx, mz)) * Math.min(1, dt * 10);
    } else { this.vel.x = damp(this.vel.x, 0, 12, dt); this.vel.z = damp(this.vel.z, 0, 12, dt); }
    if (this.aiming) this.yaw += angleDiff(this.yaw, this.camYaw) * Math.min(1, dt * 18);
    const prevX = this.pos.x, prevZ = this.pos.z;
    this.pos.x += this.vel.x * dt; this.pos.z += this.vel.z * dt;
    // gravity & jump
    const g = groundAt(this.pos.x, this.pos.z, this.pos.y);
    if (this.onGround && input.hit('Space') && !this.carrying) { this.vel.y = 4.6; this.onGround = false; this.crouched = false; }
    this.vel.y -= 18 * dt;
    this.pos.y += this.vel.y * dt;
    if (this.pos.y <= g) { if (!this.onGround && this.vel.y < -9) this.damage((-this.vel.y - 9) * 6); this.pos.y = g; this.vel.y = 0; this.onGround = true; }
    else if (this.pos.y - g > 0.4) this.onGround = false;
    resolve(this.pos, 0.35);
    if (isDeep(this.pos.x, this.pos.z)) { this.pos.x = prevX; this.pos.z = prevZ; }
    this.pos.x = clamp(this.pos.x, EXT.x0 + 60, EXT.x1 - 60); this.pos.z = clamp(this.pos.z, EXT.z0 + 60, EXT.z1 - 60);
    const hs = Math.hypot(this.vel.x, this.vel.z);
    this.h.speed = hs;
    this.h.crouch = damp(this.h.crouch, this.crouched ? 1 : 0, 10, dt);
    // footsteps
    const prevPh = this.h.phase - dt * hs * 2.3;
    if (Math.floor(this.h.phase / Math.PI) !== Math.floor(prevPh / Math.PI) && hs > 0.5 && this.onGround) G.audio?.step(this.crouched ? 0.04 : this.sprinting ? 0.16 : 0.09, wading ? 2 : g > heightAt(this.pos.x, this.pos.z) + 0.1 ? 1 : 0);

    this.interactions(input);
    this.h.update(dt);
    this.place();
    this.updateCamera(dt, input);
  }

  place() {
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.yaw;
    if (this.carrying) {
      const n = this.carrying;
      n.h.carried = 1;
      n.root.visible = true;
      n.pos.copy(this.pos);
      n.root.position.copy(this.pos).add(_v.set(Math.cos(this.yaw) * 0.25, 0, -Math.sin(this.yaw) * 0.25));
      n.root.rotation.y = this.yaw + Math.PI / 2;
      n.h.update(0.016);
    }
  }

  updateMounted(dt, input) {
    const h = this.mounted;
    h.update(dt, input, true);
    this.moving = Math.abs(h.speed) > 0.3; this.sprinting = h.speed > 9;
    this.crouched = false;
    h.saddlePos(this.pos);
    this.pos.y -= 0.85;
    this.yaw = this.aiming ? this.yaw + angleDiff(this.yaw, this.camYaw) * Math.min(1, dt * 15) : h.yaw;
    this.h.speed = 0;
    this.h.ride = 1;
    if (input.hit('KeyE')) { this.dismount(); }
    this.prompts = [{ k: 'E', t: 'Dismount' }, { k: 'Shift', t: 'Gallop' }];
    this.h.update(dt);
    this.root.position.copy(this.pos);
    this.root.rotation.set(0, this.yaw, 0);
    this.updateCamera(dt, input);
  }

  interactions(input) {
    const P = [];
    // no interactions in, or right after, a conversation (the key that closed it)
    if (G.inDialogue || G.t < (G.dialogue?.endT ?? -9) + 0.4) { this.prompts = P; return; }
    const horse = G.horse;
    // body actions
    if (this.carrying) {
      P.push({ k: 'G', t: 'Drop body' });
      let spot = null;
      for (const h of HIDING) if (Math.hypot(h.x - this.pos.x, h.z - this.pos.z) < 2.8) spot = h;
      if (spot) { P.push({ k: 'E', t: `Hide body (${spot.label})` }); if (input.hit('KeyE')) this.dropBody(spot); }
      if (input.hit('KeyG')) this.dropBody();
      this.prompts = P; return;
    }
    const body = this.nearBody();
    if (body) {
      if (body.outfitId !== this.disguise && body.outfitId !== 'underwear') P.push({ k: 'F', t: `Take disguise: ${OUTFITS[body.outfitId]?.name}` });
      P.push({ k: 'G', t: 'Carry body' });
      if (input.hit('KeyF') && body.outfitId !== 'underwear') {
        const id = body.outfitId === 'lady' ? 'citizen' : body.outfitId;
        this.busy(1.2, 'kneel', () => {
          this.setDisguise(id);
          body.h.setOutfit('underwear'); body.outfitId = 'underwear';
          G.contracts.stats.disguises++;
        });
      }
      if (input.hit('KeyG')) this.pickUp(body);
    }
    // melee
    const m = this.meleeTarget();
    if (m && !body) {
      const aware = m.state === 'combat' || (m.canSee && m.sus > 0.85 && Math.abs(angleDiff(m.yaw, Math.atan2(this.pos.x - m.pos.x, this.pos.z - m.pos.z))) < 0.9);
      if (!aware) { P.push({ k: 'Q', t: `Subdue ${m.name.split(' ')[0]}` }); P.push({ k: 'X', t: 'Knife' }); }
      if ((input.hit('KeyQ') || input.hit('KeyX')) && !aware) {
        const lethal = input.hit('KeyX');
        this.yaw = Math.atan2(m.pos.x - this.pos.x, m.pos.z - this.pos.z);
        m.path = []; m.state = 'routine'; m.carried = false;
        m.yaw = this.yaw;
        this.crimeT = 1.4;
        this.busy(lethal ? 0.8 : 1.4, lethal ? 'knife' : 'subdue', () => {
          if (lethal) { G.fx.blood(m.pos.clone().setY(m.pos.y + 1.4), new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw))); m.die({ byPlayer: true, weapon: 'knife' }); }
          else m.knockOut();
          G.audio?.thud(0.5);
          G.noise(this.pos, 8, 'thud');
        });
        // the victim freezes for the takedown
        m.busyLock = true;
      }
    }
    // cars
    const car = !this.carrying && G.vehicles?.nearest(this.pos);
    if (car) {
      const lbl = car.owned ? `Drive ${car.name || 'car'}` : car.driver === 'ai' ? 'Carjack' : car.wrecked ? null : 'Break into car';
      if (lbl) {
        P.push({ k: 'E', t: lbl });
        if (input.hit('KeyE')) {
          if (car.owned || car.driver === 'ai') this.enterCar(car);
          else { this.busy(1.3, 'tamper', () => { car.owned = true; this.enterCar(car); }); this.crimeT = 1.3; G.audio?.click(); }
          this.prompts = P; return;
        }
      }
    }
    // horse
    if (horse && horse.pos.distanceTo(this.pos) < 2.8) { P.push({ k: 'E', t: `Mount ${horse.name}` }); if (input.hit('KeyE')) { this.mount(horse); this.prompts = P; return; } }
    // world interactables
    let bestI = null, bd = 99;
    for (const it of INTERACTABLES) {
      if (it.enabled && !it.enabled()) continue;
      const p = it.pos;
      const d = Math.hypot(p.x - this.pos.x, p.z - this.pos.z);
      const score = d - (it.prio || 0); // story/job prompts win over shops at the same spot
      if (d < (it.radius || 2) && score < bd) { bd = score; bestI = it; }
    }
    if (bestI) {
      const lbl = typeof bestI.label === 'function' ? bestI.label() : bestI.label;
      if (lbl) { P.push({ k: 'E', t: lbl }); if (input.hit('KeyE')) bestI.action(); }
    }
    if (input.hit('KeyH') && horse) { G.audio?.whistle(); horse.called = true; G.hud.toast(horse.name, 'Whistled for your horse.'); }
    this.prompts = P;
  }

  updateCamera(dt, input) {
    const cam = G.camera;
    const mounted = !!this.mounted || !!this.driving;
    const aim = this.h.aim;
    const baseDist = this.driving ? 7.2 : mounted ? 5.6 : this.carrying ? 4 : 3.4;
    if (!this.aiming && input.mouse.wheel) this.camDist = clamp((this.camDistUser ?? baseDist) + input.mouse.wheel * 0.6, 2, 9);
    if (input.mouse.wheel) this.camDistUser = this.camDist;
    const spd = this.driving ? Math.abs(this.driving.speed) / 30 : this.mounted ? this.mounted.speed / 11 : 0;
    const dist = lerp(this.camDistUser ?? baseDist, mounted ? 3.6 : 1.7, aim) + (mounted && !this.camDistUser ? Math.min(spd, 1) * 1.4 : 0);
    const side = this.driving ? 0 : lerp(0.45, 0.62, aim) * this.camSide;
    const pivotY = this.pos.y + (this.driving ? 1.7 : mounted ? 1.9 : lerp(1.55, 1.15, this.h.crouch)) + (this.dead ? -1 : 0);
    const pivot = _v.set(this.pos.x, pivotY, this.pos.z);
    this.recoil = damp(this.recoil, 0, 10, dt);
    const pitch = this.camPitch + this.recoil * 0.05;
    const fx = Math.sin(this.camYaw) * Math.cos(pitch), fy = Math.sin(pitch), fz = Math.cos(this.camYaw) * Math.cos(pitch);
    const rx = -Math.cos(this.camYaw), rz = Math.sin(this.camYaw);
    const sidePivot = _w.set(pivot.x + rx * side, pivot.y + 0.15, pivot.z + rz * side);
    // collision pull-in
    let d = dist;
    const tb = rayBoxes(sidePivot.x, sidePivot.y, sidePivot.z, -fx, -fy, -fz, dist);
    if (tb < d) d = Math.max(0.6, tb - 0.25);
    let cx = sidePivot.x - fx * d, cy = sidePivot.y - fy * d, cz = sidePivot.z - fz * d;
    const gh = heightAt(cx, cz) + 0.35;
    if (cy < gh) cy = gh;
    const target = new THREE.Vector3(cx, cy, cz);
    if (this.camPos.lengthSq() === 0) this.camPos.copy(target);
    this.camPos.lerp(target, 1 - Math.exp(-dt * 25));
    cam.position.copy(this.camPos);
    const sh = G.shake || 0;
    if (sh > 0) { cam.position.x += (Math.random() - 0.5) * sh * 0.3; cam.position.y += (Math.random() - 0.5) * sh * 0.3; G.shake = Math.max(0, sh - dt * 2); }
    cam.lookAt(cam.position.x + fx, cam.position.y + fy, cam.position.z + fz);
    const fovT = aim > 0.5 ? 48 : this.sprinting ? 68 : this.driving ? 62 + Math.min(10, Math.abs(this.driving.speed) * 0.25) : 62;
    this.fov = damp(this.fov, fovT, 8, dt);
    if (Math.abs(cam.fov - this.fov) > 0.01) { cam.fov = this.fov; cam.updateProjectionMatrix(); }
  }
}
