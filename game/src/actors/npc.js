import * as THREE from 'three';
import { Humanoid } from './character.js';
import { G, groundAt, isDeep } from '../state.js';
import { resolve, losBlocked } from '../world/colliders.js';
import { SPOTS } from '../world/settlements.js';
import { zoneAt } from '../world/layout.js';
import { angleDiff, clamp, lerp, damp } from '../util.js';

const _v = new THREE.Vector3(), _w = new THREE.Vector3();

export const LINES = {
  town: [
    "Brennick takes his coffee out back of the station, nine sharp. Regular as the news.",
    "Doc Halloway keeps oleander extract in the back. For the heart, he says. In the right dose.",
    "Phone signal's been garbage since the tower went down. County won't fix it.",
    "Some company out of Port Meridian keeps buying up farms. Castellan-something. Cash offers.",
    "They say a man in a dark suit turns up every few years. Then somebody important has a heart attack.",
    "Blackrock boys hit a fuel truck on Highway 9 last week. Sheriff didn't even file a report.",
    "Saw Pastor Pike's Escalade parked up at Blackrock. Twice.",
    "Cattle prices are in the toilet. Vane's men have been in an ugly mood.",
    "My cousin drives for the docks in the city. Says the containers come in light and leave heavy.",
  ],
  ranch: [
    "Mister Vane checks the hayloft every afternoon, three o'clock. That old pulley's held together with zip ties.",
    "Boss doesn't let strangers past the fence. Only hands in Ridgemont red.",
    "Foreman knows every man on the payroll by face. Keep your head down.",
    "Them cattle won't tag themselves.",
  ],
  chapel: [
    "Pastor rings the noon bell himself. Won't let a soul touch that rope.",
    "Old Amos keeps the sacristy. Says the bell yoke's been rotten since before he was born.",
    "Sermon ran long today. Livestream crashed again.",
    "Fish aren't biting. Lake's too warm.",
  ],
  gang: [
    "Crow sits by that fire every night like a king. Right next to the blasting caps, the damn fool.",
    "Anybody without the Blackrock patch gets a bullet. Them's the rules.",
    "Lookout says some guy in a suit's been driving around the valley.",
    "Next job's the Ysidro Savings. Crow's waiting on word from the pastor.",
  ],
  law: [
    "Keep that thing holstered in town, sir.",
    "Brennick's spending more than a deputy's salary at the Spur.",
    "Quiet day. I like quiet days.",
  ],
  city: [
    "Rent went up again. Castellan owns the whole block now.",
    "Did you see the Tower lit up last night? Halden's throwing another gala.",
    "Don't go down by the docks after dark. I mean it.",
    "Cops on every corner and still nobody's safe.",
    "I'm late, I'm late, I'm so late...",
    "They're saying the commissioner's on somebody's payroll. Like that's news.",
    "Best coffee in the city is at Rosie's, out on the highway. Worth the drive.",
    "My landlord sold to some holding company. Now the heat doesn't work.",
  ],
};
export const GREET = {
  lawman: ['Deputy.', 'Morning, Deputy.', 'Afternoon, Officer.'],
  police: ['Officer.', 'Evening, officer.'],
  outlaw: ["Don't want no trouble.", '...'],
  ranchhand: ['Hey.', "Ridgemont's hiring again?"],
  caretaker: ["Evening, Amos... wait. You're not Amos.", 'Bless you, friend.'],
  preacher: ['Pastor.', 'Bless you, Pastor.'],
  drifter: ['Hi.', 'Afternoon.', "Don't think I've seen you around."],
  underwear: ['Whoa! Put some clothes on, man!', 'Are you serious right now?'],
};

let nid = 0;
export class NPC {
  constructor(def) {
    this.id = nid++;
    this.def = def;
    this.name = def.name;
    this.role = def.role || 'civ';
    this.armed = !!def.armed;
    this.enforcer = !!def.enforcer;
    this.h = new Humanoid(def.outfit, { seed: def.seed ?? this.id * 977 + 13, female: def.female, facial: def.facial, skin: def.skin });
    this.outfitId = def.outfit;
    this.root = this.h.root;
    G.scene.add(this.root);
    const start = this.resolveSpot(def.schedule[0][1]);
    this.pos = new THREE.Vector3(start.x + (Math.random() - 0.5) * 2, 0, start.z + (Math.random() - 0.5) * 2);
    this.pos.y = groundAt(this.pos.x, this.pos.z);
    this.yaw = Math.random() * 6.28;
    this.state = 'routine';
    this.sus = 0; this.alarmed = 0;
    this.hp = def.hp ?? 100;
    this.path = []; this.entry = null; this.wanderT = 0; this.stuckT = 0; this.lastPos = this.pos.clone();
    this.stateT = 0; this.fireT = 1 + Math.random(); this.seenT = 0; this.losT = 0;
    this.lastKnown = new THREE.Vector3();
    this.hidden = false; this.found = false; this.ko = false; this.dead = false; this.accident = false;
    this.inside = false; this.sayT = 3 + Math.random() * 10; this.greeted = 0;
    this.target = def.target || null;
    this.speedMul = def.speedMul ?? 1;
    this.lookAtPlayer = 0;
    this.percT = Math.random() * 0.2;
    this.canSee = false; this.dist = 999;
    this.bodyChecked = new Set();
    this.confrontT = 0;
  }
  get alive() { return !this.dead && !this.ko; }
  resolveSpot(s) {
    if (Array.isArray(s)) return { x: s[0], z: s[1] };
    if (typeof s === 'object') return s;
    const sp = SPOTS[s];
    if (!sp) { console.warn('missing spot', s); return { x: 0, z: 0 }; }
    return sp;
  }
  currentEntry(hour) {
    const sch = this.def.schedule;
    let best = sch[sch.length - 1];
    for (const e of sch) if (e[0] <= hour) best = e;
    return best;
  }
  say(text, force = false) {
    if (!force && this.dist > 14) return;
    G.hud?.subtitle(this.name, text);
    G.speech?.say(this, text, { force });
  }

  // ---------------- update ----------------
  update(dt, hour) {
    if (this.dead || this.ko) { this.busyLock = false; this.updateBody(dt); return; }
    if (this.busyLock) { this.h.speed = 0; this.h.update(dt); this.root.position.copy(this.pos); this.root.rotation.y = this.yaw; return; }
    const P = G.player;
    this.dist = this.pos.distanceTo(P.pos);
    const far = this.dist > 170;
    this.root.visible = !far && !this.inside;
    this.percT -= dt;
    if (this.percT <= 0 && !this.inside) { this.percT = far ? 1 : 0.12; this.perceive(far ? 1 : 0.12); }
    this.think(dt, hour);
    this.move(dt, far);
    if (!far) {
      this.h.lodInterval = this.dist > 70 ? 0.12 : this.dist > 35 ? 0.04 : 0;
      this.h.setShadows?.(this.dist < 50);
      this.h.update(dt);
    }
  }

  updateBody(dt) {
    if (this.carried) return;
    this.root.visible = !this.hidden && this.pos.distanceTo(G.player.pos) < 170 && !this.carried;
    if (this.carried) return;
    this.h.lieTarget = 1; this.h.speed = 0; this.h.aim = 0; this.h.sit = 0;
    this.h.update(dt);
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.yaw;
  }

  // ---------------- perception ----------------
  canSeePlayer(range) {
    const P = G.player;
    const d = this.dist;
    if (d > range) return false;
    _v.subVectors(P.pos, this.pos);
    const ang = Math.abs(angleDiff(this.yaw + this.h.headG.rotation.y, Math.atan2(_v.x, _v.z)));
    if (d > 2.2 && ang > 1.05) return false;
    return !losBlocked(this.pos.x, this.pos.y + 1.6, this.pos.z, P.pos.x, P.pos.y + 1.2, P.pos.z);
  }

  viewRange() {
    const P = G.player;
    let r = lerp(34, 15, G.sky.nightF) * lerp(1, 0.65, G.sky.weather);
    if (P.crouched) r *= 0.6;
    if (P.mounted) r *= 1.3;
    if (this.state === 'combat' || this.state === 'search') r *= 1.6;
    return r;
  }

  perceive(dt) {
    const P = G.player;
    const range = this.viewRange();
    const sees = this.canSeePlayer(range);
    this.canSee = sees;
    if (sees) { this.lastKnown.copy(P.pos); this.seenT = 0; } else this.seenT += dt;

    // bodies
    if (this.state !== 'combat' && this.state !== 'flee') {
      for (const b of G.npcs) {
        if ((!b.dead && !b.ko) || b.hidden || b.carried || this.bodyChecked.has(b.id) || b === this) continue;
        const d = b.pos.distanceTo(this.pos);
        if (d > 22) continue;
        _v.subVectors(b.pos, this.pos);
        const ang = Math.abs(angleDiff(this.yaw, Math.atan2(_v.x, _v.z)));
        if (ang > 1.1 && d > 3) continue;
        if (losBlocked(this.pos.x, this.pos.y + 1.6, this.pos.z, b.pos.x, b.pos.y + 0.3, b.pos.z)) continue;
        this.bodyChecked.add(b.id);
        if (b.accident) { this.say('Lord have mercy... an accident!'); this.investigate(b.pos, 'accident'); continue; }
        if (!b.found) { b.found = true; G.contracts?.onBodyFound(b); }
        if (this.armed) { this.say(b.dead ? 'Man down! Find who did this!' : "Somebody knocked him cold. Search the area!", true); this.alert(b.pos, 'search'); }
        else { this.say(b.dead ? 'Murder! MURDER!' : 'Help! Somebody help!', true); this.flee(b.pos); this.report(b.pos); }
        return;
      }
    }
    if (!sees) {
      this.sus = Math.max(0, this.sus - dt * (this.state === 'curious' ? 0.12 : 0.2));
      return;
    }

    // suspicion from the player's behaviour
    const z = zoneAt(P.pos.x, P.pos.z);
    const allowed = !z || z.allowed.includes(P.disguise);
    const k = clamp(1.5 - this.dist / range, 0.3, 1.4);
    let rate = 0, instant = null;
    const hostileToMe = (this.role === 'gang' && P.disguise !== 'outlaw') || P.compromised;
    if (P.crimeT > 0) instant = 'crime';
    else if (P.carrying) instant = 'body';
    else if (P.aiming && this.dist < 30) instant = 'weapon';
    else if (this.armed && hostileToMe && (this.role !== 'gang' || (z && z.id === 'blackrock') || P.compromised)) rate += 1.6;
    if (!instant) {
      if (z && !allowed) rate += z.type === 'hostile' ? 1.4 : 0.55;
      if (P.sprinting && this.dist < 12) rate += 0.15;
      if (P.crouched && P.moving && this.dist < 10) rate += 0.18;
      if (this.enforcer && this.outfitId === P.disguise && P.disguise !== 'drifter') rate += this.dist < 5 ? 0.9 : this.dist < 12 ? 0.3 : 0;
      if (P.disguise === 'underwear') rate += 0.25;
      if (P.trespassClimb) rate += 0.5;
    }
    if (instant) {
      this.sus = 1;
      this.react(instant);
      return;
    }
    const prevSus = this.sus;
    if (rate > 0) this.sus = Math.min(1, this.sus + rate * k * dt);
    else this.sus = Math.max(0, this.sus - dt * 0.15);
    if (this.sus > 0.25 && this.state === 'routine') { this.state = 'curious'; this.stateT = 0; }
    if (this.sus >= 1 && prevSus < 1) {
      if (z && !allowed && z.type === 'restricted' && !P.compromised) this.react('trespass');
      else if (z && !allowed && z.type === 'hostile') this.react('hostile');
      else if (this.armed && hostileToMe) this.react('hostile');
      else if (this.enforcer) this.react('enforcer');
      else this.react('odd');
    }
  }

  react(kind) {
    const P = G.player;
    G.audio?.stinger('alert');
    if (kind === 'crime' || kind === 'weapon' || kind === 'hostile' || kind === 'body') {
      if (kind !== 'hostile' || this.role !== 'gang') P.compromise(this);
      if (this.armed) {
        if (this.state !== 'combat') this.say(kind === 'weapon' ? 'Drop that iron!' : kind === 'body' ? "What've you got there?! Hands up!" : 'There! Shoot him!', true);
        this.enterCombat();
      } else {
        if (this.state !== 'flee') this.say(kind === 'weapon' ? "He's got a gun!" : 'Murderer! Help!', true);
        this.flee(P.pos); this.report(P.pos);
      }
    } else if (kind === 'trespass') {
      if (this.armed) { this.state = 'confront'; this.stateT = 0; this.say("Hey! You ain't supposed to be back here. Move along.", true); }
      else { this.say("You're not allowed back here! I'm callin' for the boss.", true); this.report(P.pos, true); this.state = 'routine'; this.sus = 0.4; }
    } else if (kind === 'enforcer') {
      this.say(this.role === 'law' ? "Hold on. You ain't one of ours." : this.role === 'gang' ? "I don't know your face. Who sent you?" : "You ain't on the payroll, friend.", true);
      if (this.armed) { P.compromise(this); this.enterCombat(); } else { this.report(P.pos); this.state = 'routine'; }
    } else {
      this.say("Somethin' ain't right about you...", false);
      this.sus = 0.6; this.state = 'curious';
    }
  }

  enterCombat() {
    if (this.state !== 'combat') { this.state = 'combat'; this.stateT = 0; this.fireT = 0.8 + Math.random(); }
    G.raiseHeat(this.role === 'law' ? 2 : 1, this);
  }
  alert(pos, mode = 'search') { this.state = mode; this.stateT = 0; this.lastKnown.copy(pos); this.path = [[pos.x + (Math.random() - 0.5) * 4, pos.z + (Math.random() - 0.5) * 4]]; }
  investigate(pos) { if (this.state === 'combat') return; this.state = 'investigate'; this.stateT = 0; this.lastKnown.copy(pos); this.path = [[pos.x, pos.z]]; }
  flee(from) {
    this.state = 'flee'; this.stateT = 0;
    _v.subVectors(this.pos, from); _v.y = 0;
    if (_v.lengthSq() < 0.01) _v.set(Math.random() - 0.5, 0, Math.random() - 0.5);
    _v.normalize().multiplyScalar(45);
    this.path = [[this.pos.x + _v.x, this.pos.z + _v.z]];
  }
  report(pos, mild = false) {
    // nearest armed allies come running
    let n = 0;
    for (const o of G.npcs) {
      if (!o.armed || !o.alive || o === this) continue;
      if (o.pos.distanceTo(this.pos) > 70) continue;
      if (o.state === 'combat') continue;
      if (mild) { o.state = 'confront'; o.stateT = 0; o.sus = 0.8; }
      else o.alert(pos, 'search');
      if (++n >= 3) break;
    }
  }
  hearNoise(pos, kind) {
    if (!this.alive) return;
    const d = this.pos.distanceTo(pos);
    if (kind === 'gunshot') {
      if (this.armed) { if (this.state !== 'combat') this.alert(pos, 'search'); }
      else if (d < 45) this.flee(pos);
      else { this.state = 'curious'; this.sus = Math.max(this.sus, 0.3); }
    } else if (kind === 'thud' && d < 12 && this.state === 'routine') this.investigate(pos);
  }

  // ---------------- decision making ----------------
  think(dt, hour) {
    const P = G.player;
    this.stateT += dt;
    if (this.state === 'routine' || this.state === 'curious') {
      const e = this.currentEntry(hour);
      if (e !== this.entry) {
        this.entry = e; this.inside = false;
        const spot = this.resolveSpot(e[1]);
        this.path = [...(e[3]?.via || []).map((p) => [p[0], p[1]]), [spot.x, spot.z]];
        this.arrived = false;
      }
      if (this.state === 'curious') {
        this.lookAtPlayer = 1;
        if (this.sus < 0.15) { this.state = 'routine'; }
      } else this.lookAtPlayer = Math.max(0, this.lookAtPlayer - dt);
      // idle chatter and greetings
      this.sayT -= dt;
      if (this.sayT <= 0) {
        this.sayT = 10 + Math.random() * 18;
        if (this.dist < 9 && this.def.lines && Math.random() < 0.6) this.say(this.def.lines[Math.floor(Math.random() * this.def.lines.length)]);
      }
      if (this.dist < 4 && this.greeted <= 0 && this.state === 'routine' && !this.target) {
        this.greeted = 60;
        const pool = GREET[P.disguise] || GREET.drifter;
        if (Math.random() < 0.5) this.say(pool[Math.floor(Math.random() * pool.length)]);
      }
      this.greeted -= dt;
    } else if (this.state === 'confront') {
      this.lookAtPlayer = 1;
      const z = zoneAt(P.pos.x, P.pos.z);
      const allowed = !z || z.allowed.includes(P.disguise);
      if (allowed || this.dist > 40) { if (this.stateT > 2) { this.state = 'routine'; this.sus = 0.3; this.entry = null; } }
      else {
        this.path = this.dist > 3 ? [[P.pos.x, P.pos.z]] : [];
        if (this.stateT > 9) { this.say("I warned you!", true); P.compromise(this); this.enterCombat(); }
        else if (this.stateT > 5 && this.stateT - dt <= 5) this.say('Last warning. Git!', true);
      }
    } else if (this.state === 'investigate' || this.state === 'search') {
      this.lookAtPlayer = 0;
      if (this.path.length === 0) {
        this.wanderT -= dt;
        if (this.wanderT <= 0) { this.wanderT = 3 + Math.random() * 3; this.path = [[this.lastKnown.x + (Math.random() - 0.5) * 16, this.lastKnown.z + (Math.random() - 0.5) * 16]]; }
      }
      if (this.stateT > (this.state === 'search' ? 35 : 10)) { this.state = 'routine'; this.entry = null; this.sus = 0.2; }
    } else if (this.state === 'flee') {
      if (this.path.length === 0 && this.stateT > 6) { this.state = 'cower'; this.stateT = 0; }
    } else if (this.state === 'cower') {
      if (this.stateT > 25) { this.state = 'routine'; this.entry = null; this.sus = 0; }
    } else if (this.state === 'combat') {
      this.updateCombat(dt);
    }
  }

  updateCombat(dt) {
    const P = G.player;
    if (!this.armed) { this.flee(P.pos); return; }
    if (P.dead) { this.state = 'search'; this.stateT = 0; return; }
    const sees = this.canSee;
    if (sees) this.losT = 0; else this.losT += dt;
    this.lookAtPlayer = 1;
    const want = 13 + (this.id % 5) * 2;
    if (!sees || this.dist > want + 6) this.path = [[this.lastKnown.x, this.lastKnown.z]];
    else if (this.dist < 6) { _v.subVectors(this.pos, P.pos).setY(0).normalize(); this.path = [[this.pos.x + _v.x * 4 + _v.z * 3, this.pos.z + _v.z * 4 - _v.x * 3]]; }
    else this.path = [];
    this.h.aim = damp(this.h.aim, sees ? 1 : 0.3, 6, dt);
    this.fireT -= dt;
    if (sees && this.fireT <= 0 && this.dist < 60) {
      this.fireT = 1.1 + Math.random() * 1.2;
      this.shootAt(P);
    }
    if (this.losT > 12) { this.state = 'search'; this.stateT = 0; this.h.aim = 0; }
  }

  shootAt(P) {
    const muzzle = new THREE.Vector3(0, 0, 0);
    this.h.gun.getWorldPosition(muzzle);
    const target = P.pos.clone(); target.y += 1.2;
    const dir = target.clone().sub(muzzle).normalize();
    let chance = 0.55 - this.dist / 90 - (P.moving ? 0.15 : 0) - (P.sprinting ? 0.1 : 0) - (P.crouched ? 0.08 : 0) + Math.min(this.stateT * 0.01, 0.15);
    if (P.mounted) chance -= 0.1;
    chance = clamp(chance, 0.06, 0.65);
    const hit = Math.random() < chance;
    const end = hit ? target : target.clone().add(new THREE.Vector3((Math.random() - 0.5) * 3, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 3));
    G.fx.muzzle(muzzle, dir);
    G.fx.tracer(muzzle, end);
    G.audio?.gunshot(this.dist, 0);
    if (hit) P.damage(14 + Math.random() * 12, this);
    else G.fx.dust(end.setY(groundAt(end.x, end.z) + 0.1), 3, 0.3);
  }

  // ---------------- locomotion ----------------
  move(dt, far) {
    if (this.carried) return;
    let speed = 0;
    let goal = this.path[0];
    if (goal) {
      const dx = goal[0] - this.pos.x, dz = goal[1] - this.pos.z;
      const d = Math.hypot(dx, dz);
      const run = this.state === 'flee' || this.state === 'combat' || (this.state === 'search' && this.stateT < 8);
      if (d < (run ? 1.2 : 0.5)) {
        this.path.shift();
        if (this.path.length === 0) this.arrived = true;
      } else {
        speed = (run ? 4.6 : 1.35) * this.speedMul;
        const ty = Math.atan2(dx, dz);
        if (!(this.state === 'combat' && this.canSee)) this.yaw += angleDiff(this.yaw, ty) * Math.min(1, dt * 6);
        this.pos.x += Math.sin(ty) * speed * dt;
        this.pos.z += Math.cos(ty) * speed * dt;
      }
    }
    // arrival behaviour
    const e = this.entry;
    if ((this.state === 'routine' || this.state === 'curious') && this.path.length === 0 && e) {
      const act = e[2];
      const spot = this.resolveSpot(e[1]);
      if (act === 'sit') { this.h.sit = damp(this.h.sit, 1, 6, dt); this.pos.x = damp(this.pos.x, spot.x, 8, dt); this.pos.z = damp(this.pos.z, spot.z, 8, dt); if (spot.rot !== undefined && this.state === 'routine') this.yaw += angleDiff(this.yaw, spot.rot) * Math.min(1, dt * 4); }
      else if (act === 'wander' || act === 'patrol') {
        this.wanderT -= dt;
        if (this.wanderT <= 0) {
          this.wanderT = 6 + Math.random() * 10;
          if (act === 'patrol') {
            const list = e[3].spots; this.patrolI = ((this.patrolI ?? -1) + 1) % list.length;
            const sp = this.resolveSpot(list[this.patrolI]);
            this.path = [[sp.x + (Math.random() - 0.5) * 3, sp.z + (Math.random() - 0.5) * 3]];
          } else {
            const r = e[3]?.r ?? 10;
            this.path = [[spot.x + (Math.random() - 0.5) * r * 2, spot.z + (Math.random() - 0.5) * r * 2]];
          }
        }
      } else if (act === 'home') { this.inside = true; }
      else if (spot.rot !== undefined && this.state === 'routine') this.yaw += angleDiff(this.yaw, spot.rot) * Math.min(1, dt * 3);
      this.h.talk = act === 'talk' || act === 'preach' ? 1 : 0;
    } else { this.h.sit = damp(this.h.sit, 0, 8, dt); this.h.talk = 0; }
    if (this.state === 'cower') { this.h.crouch = damp(this.h.crouch, 1, 4, dt); } else this.h.crouch = damp(this.h.crouch, 0, 4, dt);
    if (this.state !== 'combat') this.h.aim = damp(this.h.aim, 0, 4, dt);

    // look at player
    if (this.lookAtPlayer > 0 && this.dist < 40) {
      const ty = Math.atan2(G.player.pos.x - this.pos.x, G.player.pos.z - this.pos.z);
      const rel = angleDiff(this.yaw, ty);
      if (speed < 0.1 && (Math.abs(rel) > 1.0 || this.state === 'combat')) this.yaw += rel * Math.min(1, dt * 5);
      this.h.lookYaw = damp(this.h.lookYaw, clamp(angleDiff(this.yaw, ty), -1.1, 1.1), 6, dt);
    } else this.h.lookYaw = damp(this.h.lookYaw, 0, 4, dt);

    if (!far && speed > 0) {
      resolve(this.pos, 0.32);
      // separation from other npcs
      for (const o of G.npcs) {
        if (o === this || !o.alive || o.inside) continue;
        const dx = this.pos.x - o.pos.x, dz = this.pos.z - o.pos.z, d2 = dx * dx + dz * dz;
        if (d2 < 0.45 && d2 > 1e-6) { const d = Math.sqrt(d2); this.pos.x += (dx / d) * (0.67 - d) * 0.5; this.pos.z += (dz / d) * (0.67 - d) * 0.5; }
      }
      // stuck handling: sidestep, then give up on this waypoint
      this.stuckT += dt;
      if (this.stuckT > 0.8) {
        const moved = this.pos.distanceTo(this.lastPos);
        if (moved < 0.25 * speed) {
          this.stuckCount = (this.stuckCount || 0) + 1;
          const side = this.stuckCount % 2 ? 1 : -1;
          this.path.unshift([this.pos.x + Math.cos(this.yaw) * 3 * side, this.pos.z - Math.sin(this.yaw) * 3 * side]);
          if (this.stuckCount > 6 && this.dist > 40) { const g = this.path[this.path.length - 1]; this.pos.set(g[0], 0, g[1]); this.path = []; this.stuckCount = 0; }
        } else this.stuckCount = 0;
        this.stuckT = 0; this.lastPos.copy(this.pos);
      }
    }
    if (isDeep(this.pos.x, this.pos.z)) { this.pos.copy(this.lastPos); this.path.shift(); }
    const sitLift = this.h.sit > 0.5 ? 0.22 : 0;
    this.pos.y = groundAt(this.pos.x, this.pos.z, this.pos.y) + sitLift * this.h.sit;
    this.h.speed = damp(this.h.speed, speed, 8, dt);
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.yaw;
  }

  // ---------------- damage ----------------
  hit(dmg, opts = {}) {
    if (this.dead) return;
    this.hp -= dmg;
    if (this.hp <= 0 || opts.lethal) { this.die(opts); return; }
    if (this.armed) { this.lastKnown.copy(G.player.pos); this.enterCombat(); }
    else { this.flee(G.player.pos); this.report(G.player.pos); }
  }
  die(opts = {}) {
    if (this.dead) return;
    const wasKO = this.ko;
    this.dead = true; this.ko = false;
    this.accident = !!opts.accident;
    this.h.aim = 0; this.h.sit = 0; this.inside = false;
    this.path = [];
    this.h.lieTarget = 1;
    if (opts.dir) this.yaw = Math.atan2(-opts.dir.x, -opts.dir.z);
    G.contracts?.onDeath(this, opts);
  }
  knockOut() {
    this.ko = true; this.path = []; this.h.aim = 0; this.h.sit = 0; this.h.lieTarget = 1;
    G.contracts?.onKO(this);
  }
}

// --------------------------------------------------------------------------
// Population of the valley
// --------------------------------------------------------------------------
const S = (h, spot, act = 'stand', opts) => [h, spot, act, opts];
const TOWN_SPOTS = ['saloon', 'hotel', 'bank', 'store', 'barber', 'telegraph', 'gunsmith', 'doctor', 'undertaker', 'cafe', 'assay', 'land', 'streetW', 'streetE', 'streetC', 'livery'];
const BENCHES = ['saloon_bench', 'hotel_bench', 'store_bench', 'cafe_bench', 'doctor_bench', 'bank_bench', 'telegraph_bench', 'gunsmith_bench'];

function randomTownSchedule(r, i) {
  const a = TOWN_SPOTS[Math.floor(r() * TOWN_SPOTS.length)], b = TOWN_SPOTS[Math.floor(r() * TOWN_SPOTS.length)];
  const bench = BENCHES[i % BENCHES.length];
  return [
    S(0, a, 'home'),
    S(6 + r() * 2, a, 'wander', { r: 12 }),
    S(9 + r() * 2, bench, 'sit'),
    S(11 + r() * 2, b, 'wander', { r: 14 }),
    S(13 + r() * 2, 'streetC', 'wander', { r: 30 }),
    S(16 + r() * 2, bench, 'sit'),
    S(18 + r() * 2, r() < 0.5 ? 'saloon' : b, 'talk'),
    S(21 + r() * 2.5, a, 'home'),
  ];
}

export function spawnPopulation() {
  const list = [];
  const add = (def) => { const n = new NPC(def); G.npcs.push(n); list.push(n); return n; };
  let seed = 42; const r = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const sheriffVia = [[-15.5, -18], [-15.5, -27.5]];

  // ---- Deadwater law ----
  add({ name: 'Sheriff Tom Garrity', outfit: 'lawman', role: 'law', armed: true, enforcer: true, hp: 160, facial: 1,
    schedule: [S(0, 'sheriff', 'stand'), S(8, 'streetC', 'patrol', { spots: ['streetW', 'sheriff', 'streetC', 'saloon', 'streetE', 'bank'] }), S(20, 'sheriff_bench', 'sit')], lines: LINES.law });
  add({ name: 'Deputy Cole Avery', outfit: 'lawman', role: 'law', armed: true, enforcer: true, hp: 130,
    schedule: [S(0, [-24, -34], 'wander', { r: 7, via: sheriffVia }), S(12, 'streetE', 'patrol', { spots: ['streetE', 'store', 'cafe', 'gunsmith'] }), S(18, [-24, -34], 'wander', { r: 7, via: sheriffVia })], lines: LINES.law });
  add({ name: 'Deputy Wade Pruitt', outfit: 'lawman', role: 'law', armed: true, enforcer: true, hp: 130,
    schedule: [S(0, 'streetW', 'patrol', { spots: ['streetW', 'livery', 'land', 'barber'] }), S(12, [-24, -34], 'wander', { r: 7, via: sheriffVia }), S(20, 'streetW', 'patrol', { spots: ['streetW', 'livery', 'saloon'] })], lines: LINES.law });

  // ---- Target: Deputy Hale Brennick ----
  add({ name: 'Hale Brennick', target: 'brennick', outfit: 'lawman', role: 'law', armed: true, enforcer: true, hp: 140, facial: 2, seed: 777,
    schedule: [S(0, 'saloon', 'home'), S(7, 'sheriff', 'stand'), S(8.7, 'coffee', 'stand', { via: sheriffVia }), S(9.6, 'streetC', 'patrol', { spots: ['streetC', 'bank', 'saloon', 'store', 'streetE'], via: [[-15.5, -27.5], [-15.5, -18]] }), S(13, 'cafe_bench', 'sit'), S(15, 'streetW', 'patrol', { spots: ['streetW', 'sheriff', 'saloon', 'land'] }), S(19, 'saloon_bench', 'sit'), S(23.5, 'saloon', 'home')],
    lines: ["That fool Garrity don't see what's under his nose.", 'Crow pays better than the county ever did.'] });

  // ---- Townsfolk ----
  add({ name: 'Walt the Barkeep', outfit: 'barkeep', role: 'civ', schedule: [S(0, 'saloon', 'home'), S(9, 'saloon', 'stand')], lines: LINES.town });
  add({ name: 'Mae Dawson', outfit: 'shopkeep', role: 'civ', female: true, shop: 'store', schedule: [S(0, 'store', 'home'), S(6.5, 'store', 'stand'), S(21, 'store', 'home')], lines: LINES.town });
  add({ name: 'Doc Halloway', outfit: 'doctor', role: 'civ', shop: 'doctor', facial: 1, schedule: [S(0, 'doctor', 'home'), S(7, 'doctor', 'stand'), S(20, 'saloon_bench', 'sit'), S(23, 'doctor', 'home')], lines: LINES.town });
  add({ name: 'Elias Grant', outfit: 'shopkeep', role: 'civ', shop: 'gunsmith', schedule: [S(0, 'gunsmith', 'home'), S(7, 'gunsmith', 'stand'), S(20, 'gunsmith', 'home')], lines: LINES.town });
  add({ name: 'Undertaker Pell', outfit: 'preacher', role: 'civ', schedule: [S(0, 'undertaker', 'home'), S(7, 'undertaker', 'stand'), S(19, 'undertaker', 'home')], lines: ['Business is steady. Always is, in Deadwater.'] });
  for (let i = 0; i < 16; i++) {
    const female = r() < 0.4;
    add({ name: female ? ['Ada', 'Clara', 'Ruth', 'Hattie', 'Lucinda', 'Nell'][i % 6] : ['Jeb', 'Silas', 'Amos', 'Otis', 'Cyrus', 'Hank', 'Lem', 'Gus', 'Ike', 'Rufus'][i % 10], outfit: female ? 'lady' : 'citizen', female, role: 'civ', schedule: randomTownSchedule(r, i), lines: LINES.town });
  }
  for (let i = 0; i < 3; i++) add({ name: ['Patron', 'Gambler', 'Drunk'][i], outfit: 'citizen', role: 'civ', schedule: [S(0, 'saloon', 'home'), S(10, 'saloon', 'talk'), S(14, 'saloon_bench', 'sit'), S(17, 'saloon', 'talk')], lines: LINES.town });

  // ---- Ridgemont Ranch ----
  const P = { x: -400, z: 250 };
  add({ name: 'Cyrus Vane', target: 'vane', outfit: 'baron', role: 'civ', facial: 2, hp: 100, seed: 991,
    schedule: [S(0, 'ranchPorch', 'home'), S(6, 'ranchPorch', 'stand'), S(9, 'corral', 'stand'), S(12, 'ranchDinner', 'sit'), S(14.5, 'barnDoor', 'stand'), S(16, 'ranchYard', 'talk'), S(19, 'ranchPorch', 'sit'), S(23, 'ranchPorch', 'home')],
    lines: ['Railroad wants my water. Over my dead body.', 'Get those steers branded before the rain.'] });
  add({ name: 'Foreman Dutch Kessler', outfit: 'ranchhand', role: 'guard', armed: true, enforcer: true, hp: 140, facial: 1,
    schedule: [S(0, 'ranchYard', 'patrol', { spots: ['ranchYard', 'barnDoor', 'ranchPorch', 'corral'] })], lines: LINES.ranch });
  for (let i = 0; i < 5; i++) add({ name: ['Hank', 'Billy', 'Jesse', 'Clem', 'Roy'][i], outfit: 'ranchhand', role: 'guard', armed: i < 3, enforcer: false,
    schedule: [S(0, [P.x - 20 + i * 8, P.z - 5], 'wander', { r: 12 }), S(9, 'corral', 'wander', { r: 10 }), S(14, [P.x - 25, P.z + 8], 'wander', { r: 8 }), S(18, 'ranchYard', 'talk')], lines: LINES.ranch });
  add({ name: 'Martha (cook)', outfit: 'lady', female: true, role: 'civ', schedule: [S(0, 'ranchYard', 'home'), S(6, [P.x + 6, P.z + 5], 'wander', { r: 6 }), S(21, 'ranchYard', 'home')], lines: LINES.ranch });

  // ---- Hollow Creek ----
  add({ name: 'Rev. Josiah Pike', target: 'pike', outfit: 'preacher', role: 'civ', hp: 100, facial: 0, seed: 313,
    schedule: [S(0, 'pulpit', 'home'), S(7, 'pulpit', 'preach'), S(11.6, 'chapelDoor', 'stand'), S(12.6, 'graves', 'wander', { r: 9 }), S(17, 'dock', 'stand'), S(20, 'pulpit', 'home')],
    lines: ['The wages of sin is death, brothers and sisters.', 'Repent! The Lord sees what you do in the dark.'] });
  add({ name: 'Old Amos', outfit: 'caretaker', role: 'civ', facial: 2, seed: 444, schedule: [S(0, 'sacristy', 'wander', { r: 4 }), S(10, 'graves', 'wander', { r: 10 }), S(15, 'sacristy', 'wander', { r: 4 })], lines: LINES.chapel });
  for (let i = 0; i < 5; i++) {
    const female = i % 2 === 0;
    add({ name: ['Widow Hale', 'Ezra', 'Prudence', 'Tobias', 'Dorothea'][i], outfit: female ? 'lady' : 'citizen', female, role: 'civ',
      schedule: [S(0, [300 + i * 6 - 20, 300], 'home'), S(6.5, [300 + i * 6 - 20, 305], 'wander', { r: 10 }), S(7.3, { x: 320 + (i - 2) * 1.7, z: 360 + (i % 2) * 1.6, rot: Math.PI }, 'stand'), S(11, [300, 330], 'wander', { r: 25 }), S(17, 'dock', 'wander', { r: 6 }), S(20.5, [300 + i * 6 - 20, 300], 'home')], lines: LINES.chapel });
  }

  // ---- Blackrock ----
  add({ name: 'Silas "Crow" Mercer', target: 'mercer', outfit: 'outlaw', role: 'gang', armed: true, enforcer: true, hp: 180, facial: 2, seed: 666,
    schedule: [S(0, 'gangFire', 'sit'), S(3, 'gangA', 'home'), S(8, 'gangB', 'wander', { r: 10 }), S(12, 'lookout', 'stand'), S(14, 'gangC', 'wander', { r: 12 }), S(19.2, 'gangFire', 'sit')],
    lines: ['Reverend says the bank wagon rolls Thursday.', 'Any man crosses me ends up in the lake.'] });
  for (let i = 0; i < 8; i++) add({ name: ['Snake Ward', 'Dirty Lou', 'Kid Rennick', 'Big Tom', 'Two-Bit', 'Jericho', 'Mule', 'Pike Holt'][i], outfit: 'outlaw', role: 'gang', armed: true, enforcer: i < 3, hp: 110,
    schedule: [S(0, ['gangA', 'gangB', 'gangC'][i % 3], 'wander', { r: 14 }), S(i % 2 ? 6 : 18, i === 0 ? 'lookout' : ['gangB', 'gangC', 'gangA'][i % 3], i === 0 ? 'stand' : 'wander', { r: 12 })], lines: LINES.gang });
  return list;
}
