import * as THREE from 'three';
import { G } from './state.js';
import { SPOTS, INTERACTABLES } from './world/settlements.js';
import { PLACES } from './world/layout.js';

export const CONTRACTS = [
  {
    id: 'brennick', title: 'Tin Star Rot', target: 'Hale Brennick', place: 'Deadwater', at: PLACES.deadwater, pay: 450,
    brief: 'A sheriff\'s deputy who sells Ysidro County to the Blackrock militia: raid tip-offs, missing evidence, the odd body in the river. Internal Affairs looked away. We won\'t.',
    intel: ['Drinks coffee in the station\'s back yard around 9 AM.', 'The yard is off limits to anyone without a badge.', 'Doc Halloway at the clinic sells oleander extract.'],
    opp: { spot: 'coffee', label: 'Poison the coffee pot', need: 'poison', pos: () => SPOTS.coffeePot, verb: 'poisoned the coffee' },
  },
  {
    id: 'vane', title: 'Cattle & Blood', target: 'Cyrus Vane', place: 'Ridgemont Ranch', at: PLACES.ranch, pay: 600,
    brief: 'Agribusiness baron. Farmers who refuse to sell to him have a way of losing barns, then sons. His water rights are worth a fortune to a buyer in the city.',
    intel: ['Inspects the barn hayloft around 3 PM.', 'The homestead is fenced: ranch hands only.', 'Foreman Kessler knows every hand by sight.'],
    opp: { spot: 'barnDoor', label: 'Loosen the hayloft pulley', pos: () => ({ x: SPOTS.hayloft.x, y: null, z: SPOTS.hayloft.z }), verb: 'rigged the pulley' },
  },
  {
    id: 'mercer', title: 'The Crow\'s Nest', target: 'Silas "Crow" Mercer', place: 'Blackrock Camp', at: PLACES.blackrock, pay: 800,
    brief: 'Leader of the Blackrock militia: meth, stolen rifles, highway robbery, and half the graves at Hollow Creek. His camp shoots strangers on sight.',
    intel: ['Holds court by the campfire from 7 PM.', 'Keeps a crate of mining explosives beside the fire.', 'Anyone without the Blackrock patch is shot on sight.'],
    opp: { spot: 'gangFire', label: 'Set a timer on the explosives', pos: () => SPOTS.dynamite, verb: 'set the timer' },
  },
  {
    id: 'pike', title: 'Sins of the Shepherd', target: 'Pastor Josiah Pike', place: 'Hollow Creek', at: PLACES.chapel, pay: 500,
    brief: 'A televangelist who launders Blackrock\'s money through his online ministry, and buries the witnesses himself.',
    intel: ['Rings the chapel bell himself at noon, standing beneath the steeple.', 'The bell yoke can be reached from the sacristy.', 'Old Amos the caretaker keeps the sacristy.'],
    opp: { spot: 'chapelDoor', label: 'Loosen the bell yoke', pos: () => SPOTS.sacristy, verb: 'loosened the bell yoke' },
  },
];

const methodOf = (opts) => (opts.accident ? 'Accident' : opts.weapon === 'car' ? 'Vehicle' : opts.weapon === 'knife' ? 'Knife' : opts.headshot ? 'Headshot' : opts.weapon === 'gun' ? 'Pistol' : 'Other');

// Hitman-style rating and payout for a finished hit.
export function rateRun(s, fee) {
  const sa = s.bodiesFound === 0 && s.spotted === 0 && s.nonTargetKills === 0;
  let rank = 'Butcher';
  if (sa && s.disguises === 0) rank = 'Ghost';
  else if (sa) rank = 'Silent Assassin';
  else if (s.nonTargetKills === 0 && s.spotted <= 1) rank = 'Professional';
  else if (s.nonTargetKills <= 3) rank = 'Loose Cannon';
  let pay = fee;
  const rows = [['Fee', `$${fee}`]];
  if (s.accident) { rows.push(['Accident bonus', `+$${Math.round(fee * 0.25)}`]); pay += Math.round(fee * 0.25); }
  if (sa) { rows.push(['Silent Assassin bonus', `+$${Math.round(fee * 0.5)}`]); pay += Math.round(fee * 0.5); }
  if (s.nonTargetKills) { rows.push([`Non-target kills (${s.nonTargetKills})`, `-$${s.nonTargetKills * 40}`]); pay -= s.nonTargetKills * 40; }
  pay = Math.max(50, pay);
  rows.unshift(['Method', s.method || 'Unknown'], ['Bodies found', s.bodiesFound], ['Times spotted', s.spotted], ['Disguises used', s.disguises]);
  rows.push(['Payout', `$${pay}`]);
  return { rank, rows, pay };
}

export class ContractSystem {
  constructor() {
    this.active = null;
    this.done = {};
    this.armed = {};
    this.killed = {};
    this.exfil = null;
    this.resetStats();
    this.pendingAccident = null;
    // opportunity interactables
    for (const c of CONTRACTS) {
      INTERACTABLES.push({
        id: 'opp-' + c.id,
        get pos() { const p = c.opp.pos(); return new THREE.Vector3(p.x, p.y ?? 0, p.z); },
        radius: 2.2,
        label: () => (this.armed[c.id] ? null : c.opp.label + (c.opp.need === 'poison' && G.poison <= 0 ? ' (need poison)' : '')),
        enabled: () => !this.armed[c.id] && !this.killed[c.id],
        action: () => {
          if (c.opp.need === 'poison') { if (G.poison <= 0) { G.hud.toast('Opportunity', 'You need poison. Doc Halloway sells it.'); return; } G.poison--; }
          this.armed[c.id] = true;
          G.player.busy(2.0, 'tamper');
          G.hud.toast('Opportunity', `You ${c.opp.verb}. Now wait for ${c.target}.`);
          G.audio?.ding();
        },
      });
    }
  }
  resetStats() { this.stats = { bodiesFound: 0, spotted: 0, nonTargetKills: 0, disguises: 0, shots: 0, accident: false, method: '' }; }
  activate(id) {
    if (this.done[id]) return;
    this.active = CONTRACTS.find((c) => c.id === id);
    if (!this.exfil) this.resetStats();
    G.hud.toast('Contract', `${this.active.title}: ${this.active.target}, ${this.active.place}.`);
    G.hud.waypoint = { x: this.active.at.x, z: this.active.at.z, label: this.active.place };
  }
  targetNPC(id) { return G.npcs.find((n) => n.target === id); }

  objectives() {
    const c = this.active;
    if (!c) return { title: 'No active contract', lines: [{ t: 'Open the Ledger [J] to choose a name.' }] };
    const lines = [];
    if (this.killed[c.id]) {
      lines.push({ t: `Eliminate ${c.target}`, done: true });
      lines.push({ t: G.heat > 0 ? 'Lose the law before leaving' : `Leave ${c.place}` });
    } else {
      lines.push({ t: `Eliminate ${c.target}` });
      lines.push({ t: `Opportunity: ${c.opp.label}`, done: !!this.armed[c.id] });
      if (G.player.disguise === 'drifter' && c.id !== 'pike') lines.push({ t: 'Optional: find a disguise' });
    }
    return { title: c.title, lines };
  }

  onKO(npc) { if (npc.target || npc.mtarget) this.stats.method = 'Subdued'; }
  onDeath(npc, opts) {
    if (npc.mtarget) {
      // a mission target (the mission system tracks it)
      this.stats.accident = !!opts.accident;
      this.stats.method = methodOf(opts);
      G.hud.toast('Target down', `${npc.name}${opts.accident ? '. A tragic accident.' : '.'}`);
      if (npc.mtarget !== 'highway' && !String(npc.mtarget).startsWith('bounty')) G.audio?.stinger('win');
      return;
    }
    if (npc.target) {
      this.killed[npc.target] = true;
      this.stats.accident = !!opts.accident;
      this.stats.method = methodOf(opts);
      const c = CONTRACTS.find((k) => k.id === npc.target);
      G.hud.toast('Target eliminated', `${c.target} is dead${opts.accident ? '. A tragic accident.' : '.'}`);
      G.hud.banner('Target Eliminated', c.target);
      G.audio?.stinger('win');
      if (!this.active || this.active.id !== c.id) this.active = c;
      this.exfil = { c, pos: npc.pos.clone() };
    } else if (opts.byPlayer || opts.accident) this.stats.nonTargetKills++;
  }
  onBodyFound(npc) { if (!(npc.target && npc.accident)) this.stats.bodiesFound++; }
  onSpotted() { this.stats.spotted++; }

  update(dt, hour) {
    // opportunities
    for (const c of CONTRACTS) {
      if (!this.armed[c.id] || this.killed[c.id]) continue;
      const n = this.targetNPC(c.id);
      if (!n || !n.alive) continue;
      if (n.state !== 'routine' || !n.entry || n.entry[1] !== c.opp.spot || n.path.length) { n._oppT = 0; continue; }
      n._oppT = (n._oppT || 0) + dt;
      if (c.id === 'brennick' && n._oppT > 3 && !n._fx) { n._fx = 1; n.say('*sip* ...Lord, this is bitter. Why is my... chest...', true); }
      if (c.id === 'brennick' && n._oppT > 7) n.die({ accident: true, cause: 'poison' });
      if (c.id === 'vane' && n._oppT > 3) this.dropBale(n);
      if (c.id === 'pike' && n._oppT > 2 && !n._rang) { n._rang = 1; n.say('Come, all ye faithful!', true); G.audio?.bell(n.dist); this.dropBell(n); }
      if (c.id === 'mercer' && n._oppT > 6) this.blast(n);
    }
    // the bell rings at noon regardless
    if (Math.abs(hour - 12) < 0.02 && !this._rangToday) { this._rangToday = true; const n = this.targetNPC('pike'); if (n && n.alive && !this.armed.pike) G.audio?.bell(G.player.pos.distanceTo(new THREE.Vector3(322, 0, 350))); }
    if (hour > 13) this._rangToday = false;

    // exfiltration
    if (this.exfil) {
      const P = G.player;
      if (P.pos.distanceTo(this.exfil.pos) > 160 && G.heat === 0 && !P.dead) this.complete();
    }
  }

  dropBale(n) {
    if (n._fx) return; n._fx = 1;
    const bale = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.7, 0.7), new THREE.MeshStandardMaterial({ color: 0xd8b870, roughness: 1 }));
    bale.castShadow = true;
    bale.position.set(n.pos.x, n.pos.y + 7, n.pos.z);
    G.scene.add(bale);
    let vy = 0;
    const upd = { update(dt) { if (bale.position.y > n.pos.y + 0.4) { vy -= 9.8 * dt * 2; bale.position.y += vy * dt; if (bale.position.y <= n.pos.y + 0.4) { bale.position.y = n.pos.y + 0.35; G.audio?.thud(2); G.fx.dust(bale.position, 10, 1); n.die({ accident: true, cause: 'bale' }); } } } };
    G.dynamic.push(upd);
    n.say('What\'s that creakin\'—', true);
  }
  dropBell(n) {
    const bell = SPOTS.bell;
    let vy = 0;
    const startY = bell.position.y;
    G.dynamic.push({ update(dt) { if (bell.position.y > n.pos.y + 0.6) { vy -= 9.8 * dt; bell.position.y += vy * dt * 1.5; if (bell.position.y <= n.pos.y + 0.6) { bell.position.y = n.pos.y + 0.55; bell.rotation.z = 0.5; G.audio?.bell(4); G.audio?.thud(1); G.fx.dust(bell.position, 14, 1.2); n.die({ accident: true, cause: 'bell' }); } } } });
  }
  blast(n) {
    if (n._fx) return; n._fx = 1;
    const p = new THREE.Vector3(SPOTS.dynamite.x, n.pos.y, SPOTS.dynamite.z);
    G.fx.explosion(p);
    G.audio?.explosion(G.player.pos.distanceTo(p));
    G.shake = 1;
    for (const o of G.npcs) {
      if (!o.alive) continue;
      const d = o.pos.distanceTo(p);
      if (d < 7) o.die({ accident: true, cause: 'explosion' });
      else if (d < 120) o.hearNoise(p, 'gunshot');
    }
    if (G.player.pos.distanceTo(p) < 7) G.player.damage(80);
  }

  complete() {
    const { c } = this.exfil;
    this.exfil = null;
    this.done[c.id] = true;
    const { rank, rows, pay } = rateRun(this.stats, c.pay);
    G.money += pay;
    G.hud.showRating(c, rank, rows);
    G.audio?.coins();
    this.active = null;
    G.hud.waypoint = null;
    this.resetStats();
    G.save();
  }
}
