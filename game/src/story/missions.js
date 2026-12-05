// Missions: a story told across the county, side jobs offered by people you
// meet, bounty boards, and random trouble on the road.
//
// A mission is data: who offers it, what it pays, and a list of steps. Each
// step is a small object ({ obj, wp, start, update, skip }) built by helpers
// below (goTo, talk, eliminate, collect, radio, leave...). The MissionSystem
// runs every active mission, keeps the Journal, the HUD objective and the
// waypoint in sync, and saves progress.
import * as THREE from 'three';
import { G } from '../state.js';
import { NPC, LINES } from '../actors/npc.js';
import { INTERACTABLES } from '../world/settlements.js';
import { ZONES, PLACES, CITY } from '../world/layout.js';
import { SCENES, buildLandmarks, updateLandmarkLights } from '../world/landmarks.js';
import { CONTRACTS, rateRun } from '../contracts.js';
import { heightAt, waterDistAt } from '../world/terrain.js';
import { mulberry32 } from '../util.js';
import { query } from '../world/colliders.js';

const S = (h, spot, act = 'stand', opts) => [h, spot, act, opts];
const Y = CITY.y;
const ODETTE = 'radio:Odette Laurent';
const ME = 'Sexton';
const dist2 = (a, x, z) => Math.hypot(a.x - x, a.z - z);
const pick = (r, a) => a[Math.floor(r() * a.length)];

// ---------------------------------------------------------------------------
// Conversation builder. Items are [who, text] or { id, who, text, choices, next, do, end }.
// Consecutive items link to each other; the last one ends the conversation.
export function conv(items) {
  const g = { start: '_0' };
  items.forEach((it, i) => {
    const n = Array.isArray(it) ? { who: it[0], text: it[1] } : { ...it };
    const id = n.id || '_' + i;
    if (i === 0) g.start = id;
    const nx = items[i + 1];
    if (!n.next && !n.choices && !n.end) {
      if (nx) n.next = Array.isArray(nx) ? '_' + (i + 1) : nx.id || '_' + (i + 1);
      else n.end = true;
    }
    g[id] = n;
  });
  return g;
}

// ---------------------------------------------------------------------------
// Step builders
function goTo(x, z, r, text, label) {
  return { obj: text, wp: { x, z, label: label || text }, update: () => dist2(G.player.pos, x, z) < r };
}
function leave(x, z, r, text = 'Leave the area') {
  return { obj: () => (G.heat > 0 ? 'Lose your pursuers' : text), wp: null, update: () => dist2(G.player.pos, x, z) > r && G.heat === 0 && !G.player.dead };
}
function radio(build) {
  return {
    obj: 'Incoming call…', isRadio: true, start(m) { m._rdone = false; G.missions.call(build(m), () => (m._rdone = true)); }, update: (m) => m._rdone,
  };
}
// Talk to an NPC: a temporary "Talk" interactable that plays a conversation.
function talk(getNpc, build, text, opts = {}) {
  return {
    obj: text,
    wp: (m) => { const n = getNpc(m); return n ? { x: n.pos.x, z: n.pos.z, label: n.name } : null; },
    start(m) {
      m._tdone = false;
      const it = {
        get pos() { const n = getNpc(m); return n ? n.pos : new THREE.Vector3(1e9, 0, 1e9); },
        radius: 3, prio: 2,
        label: () => `Talk to ${getNpc(m)?.name}`,
        enabled: () => { const n = getNpc(m); return !!n && n.alive && !m._tdone && G.heat === 0; },
        action: () => {
          const n = getNpc(m);
          n.busyLock = true;
          G.dialogue.run(build(m, n)).then((res) => { n.busyLock = false; if (res) m.flags[res] = true; m._tdone = true; });
        },
      };
      m.items.push(it); INTERACTABLES.push(it);
    },
    update: (m) => m._tdone || (opts.ifDead && !getNpc(m)?.alive && (m.flags[opts.ifDead] = true)),
    end(m) { G.missions.dropItems(m); },
  };
}
// Eliminate one or more targets. allowKO: a knocked-out target counts.
function eliminate(getTargets, text, opts = {}) {
  return {
    obj: text,
    wp: (m) => { const t = getTargets(m).find((n) => n && n.alive); return t ? { x: t.pos.x, z: t.pos.z, label: t.name, moving: true } : null; },
    start(m) { if (!G.contracts.active) G.contracts.resetStats(); for (const t of getTargets(m)) if (t) t.mtarget = m.def.id; },
    update: (m) => getTargets(m).every((t) => !t || t.dead || (opts.allowKO && t.ko)),
  };
}
function collect(x, z, label, text, onTake) {
  return {
    obj: text, wp: { x, z, label },
    start(m) {
      m._got = false;
      const it = { pos: new THREE.Vector3(x, 0, z), radius: 2.2, label: () => label, enabled: () => !m._got, action: () => { m._got = true; G.player.busy(1.4, 'kneel'); G.audio?.ding(); onTake?.(m); } };
      m.items.push(it); INTERACTABLES.push(it);
    },
    update: (m) => m._got,
    end(m) { G.missions.dropItems(m); },
  };
}
function custom(obj, update, extra = {}) { return { obj, update, ...extra }; }

// A scripted accident: an interactable that arms it, then a trigger on the target.
function opportunity(m, o) {
  const it = {
    pos: new THREE.Vector3(o.x, 0, o.z), radius: 2.2,
    label: () => (m.flags['opp_' + o.key] ? null : o.label + (o.need === 'poison' && G.poison <= 0 ? ' (need poison)' : '')),
    enabled: () => !m.flags['opp_' + o.key] && !!o.target(m)?.alive,
    action: () => {
      if (o.need === 'poison') { if (G.poison <= 0) { G.hud.toast('Opportunity', 'You need poison.'); return; } G.poison--; }
      m.flags['opp_' + o.key] = true;
      G.player.busy(2, 'tamper'); G.player.crimeT = 0;
      G.hud.toast('Opportunity', o.done); G.audio?.ding();
    },
  };
  m.items.push(it); INTERACTABLES.push(it);
  m.opps.push(o);
}
function runOpps(m, dt) {
  for (const o of m.opps) {
    if (!m.flags['opp_' + o.key] || m.flags['fired_' + o.key]) continue;
    const n = o.target(m);
    if (!n || !n.alive) continue;
    if (n.state !== 'routine' || dist2(n.pos, o.trig.x, o.trig.z) > (o.trig.r || 2.5)) { n._oppT = 0; continue; }
    n._oppT = (n._oppT || 0) + dt;
    if (n._oppT > (o.delay ?? 2)) { m.flags['fired_' + o.key] = true; accident(o.effect, n, o); }
  }
}
function accident(kind, n, o) {
  if (kind === 'poison') {
    n.say(o.line || '*sips* ...that\'s... rather bitter.', true);
    G.dynamic.push({ t: 0, update(dt) { this.t += dt; if (this.t > 5) { if (n.alive) n.die({ accident: true, cause: 'poison' }); return false; } } });
  } else if (kind === 'drop') {
    const mesh = G.landmarks.group.getObjectByName(o.mesh);
    n.say(o.line || 'What\'s that noise—', true);
    n.busyLock = true;
    let vy = 0;
    const tx = n.pos.x, tz = n.pos.z, floor = n.pos.y + (o.rest ?? 1.3);
    if (mesh) { mesh.position.x = tx; mesh.position.z = tz; }
    G.dynamic.push({ update(dt) {
      if (!mesh) { n.busyLock = false; n.die({ accident: true, cause: 'crush' }); return false; }
      vy -= 18 * dt; mesh.position.y += vy * dt;
      if (mesh.position.y <= floor) { mesh.position.y = floor; mesh.rotation.z = 0.12; G.audio?.thud(3); G.fx.dust(mesh.position.clone(), 14, 1.4); G.shake = 0.6; n.busyLock = false; n.die({ accident: true, cause: 'crush' }); G.noise(n.pos, 40, 'thud'); return false; }
    } });
  } else if (kind === 'shock') {
    n.say(o.line || 'Is this mic on? Can everyone hear—', true);
    let t = 0;
    G.dynamic.push({ update(dt) {
      t += dt; if (Math.random() < 0.5) G.fx.dust(n.pos.clone().setY(n.pos.y + 1 + Math.random()), 2, 0.25);
      n.h.talk = 1; n.root.rotation.z = Math.sin(t * 60) * 0.05;
      if (t > 1.6) { n.root.rotation.z = 0; G.audio?.thud(1); n.die({ accident: true, cause: 'electric' }); G.noise(n.pos, 40, 'thud'); return false; }
    } });
  }
}

// ---------------------------------------------------------------------------
// The cast
const CAST = {
  rosie: { name: 'Rosie Albright', outfit: 'chef', female: true, role: 'civ', seed: 51, schedule: [S(0, SCENES.diner.door, 'stand')],
    lines: ['Coffee\'s fresh. Pie\'s fresher.', 'Highway\'s been busier since the city started building out this way.', 'You eat something, hon. You look like a funeral.'] },
  nadia: { name: 'Nadia Okafor', outfit: 'lady', female: true, role: 'civ', seed: 88, schedule: [S(0, SCENES.park.bench, 'stand')],
    lines: ['Every story in this city ends at the same address.', 'Halden owns the paper I used to write for. Now I write for whoever\'s brave enough.'] },
  eli: { name: 'Eli Marsh', outfit: 'citizen', role: 'civ', seed: 707, facial: 1, schedule: [S(0, SCENES.diner.booth, 'stand')], lines: ['...'] },
};

// Who the side-job givers in the valley are (spawned by the base population).
const VALLEY_GIVERS = { doc: 'Doc Halloway', ezra: 'Ezra' };

// ---------------------------------------------------------------------------
// Act II/III scenes: spawned when the mission starts.
function sceneGala(m) {
  const g = SCENES.gala;
  m.zone({ id: 'gala', label: 'Castellan Gala', type: 'restricted', allowed: ['waiter', 'security', 'guest', 'bodyguard'], rect: g.zone });
  m.npc('mara', { name: 'Mara Quill', outfit: 'guest', female: true, role: 'civ', hp: 90, seed: 1201,
    schedule: [S(0, g.centre, 'patrol', { spots: [g.centre, g.sip, { x: 2812, z: -252 }, g.sip, { x: 2860, z: -251 }] })],
    lines: ['The Foundation built three schools this year. Write that down.', 'Victor sends his regrets. He\'s saving himself for the pipeline.', 'Charity is just accounting with better lighting.'] });
  for (let i = 0; i < 2; i++) m.npc('bg' + i, { name: 'Quill\'s Bodyguard', outfit: 'bodyguard', role: 'guard', armed: true, enforcer: true, hp: 130, schedule: [S(0, g.centre, 'patrol', { spots: [g.centre, { x: 2840, z: -250 }, { x: 2822, z: -256 }] })] });
  m.npc('gw', { name: 'Gala Security', outfit: 'security', role: 'guard', armed: true, enforcer: true, hp: 120, schedule: [S(0, g.gateW, 'stand')], lines: ['Invitation, please.', 'Keep it moving.'] });
  m.npc('ge', { name: 'Gala Security', outfit: 'security', role: 'guard', armed: true, enforcer: true, hp: 120, schedule: [S(0, g.gateE, 'stand')], lines: ['Invitation, please.'] });
  for (let i = 0; i < 3; i++) m.npc('w' + i, { name: ['Marco', 'Benji', 'Luis'][i], outfit: 'waiter', role: 'civ', schedule: [S(0, g.bar, 'patrol', { spots: [{ x: 2846, z: -254 }, { x: 2806 + i * 20, z: -250 }, { x: 2830, z: -256 }] })], lines: ['Champagne?', 'Canapé, sir?'] });
  for (let i = 0; i < 6; i++) m.npc('g' + i, { name: 'Guest', outfit: i % 2 ? 'lady' : 'guest', female: !!(i % 2), role: 'civ', schedule: [S(0, { x: 2800 + i * 11, z: -251 + (i % 3) }, 'talk')], lines: ['Is that the Mayor?', 'Darling, the canapés are divine.', 'Halden\'s pipeline will make us all very rich.'] });
  opportunity(m, { key: 'champagne', x: g.bar.x + 2.6, z: g.bar.z, label: 'Spike the champagne tower', need: 'poison', done: 'The champagne is spiked. Quill drinks every time someone flatters her.', target: (mm) => mm.n.mara, trig: { ...g.sip, r: 2 }, effect: 'poison', delay: 2, line: 'To the Foundation! ...Oh. Oh, that\'s not right—' });
  m.item({ x: 2878, z: -258, label: 'Take rat poison (service entrance)', once: true, action: () => { G.poison++; G.hud.toast('Item', 'Rat poison. One dose.'); } });
}
function sceneDocks(m) {
  const d = SCENES.docks;
  m.zone({ id: 'docks', label: 'Harbour Docks', type: 'restricted', allowed: ['worker', 'security'], rect: d.zone });
  m.npc('rook', { name: 'Teodor Rook', outfit: 'baron', role: 'civ', hp: 110, facial: 2, seed: 1302,
    schedule: [S(0, d.office, 'patrol', { spots: [d.office, d.under, d.quay, d.under] })],
    lines: ['Container eleven is late. Find out why.', 'The port authority can count to a hundred. We ship ninety.', 'Water\'s worth more than oil now. Ask anyone in the valley.'] });
  for (let i = 0; i < 3; i++) m.npc('s' + i, { name: 'Dock Security', outfit: 'security', role: 'guard', armed: true, enforcer: i === 0, hp: 120, schedule: [S(0, d.quay, 'patrol', { spots: [{ x: 3620, z: -330 + i * -20 }, d.office, { x: 3670, z: -340 - i * 15 }] })] });
  for (let i = 0; i < 4; i++) m.npc('k' + i, { name: 'Dock Worker', outfit: 'worker', role: 'civ', schedule: [S(0, { x: 3635 + i * 9, z: -350 - i * 8 }, 'wander', { r: 6 })], lines: ['Mind the gantry.', 'Rook\'s on the warpath again.'] });
  opportunity(m, { key: 'crane', x: d.crane.x - 5.6, z: d.crane.z + 4.2, label: 'Release the gantry crane\'s load', done: 'The load is held by a single pin now. Wait for Rook to inspect it.', target: (mm) => mm.n.rook, trig: { ...d.under, r: 2.6 }, effect: 'drop', mesh: 'craneLoad', rest: 1.3, line: 'Who\'s up in the cab? Hey—' });
}
function scenePrecinct(m) {
  const p = SCENES.precinct;
  m.zone({ id: 'precinct', label: 'PMPD Motor Pool', type: 'restricted', allowed: ['police'], rect: p.zone });
  m.npc('harrow', { name: 'Commissioner Dale Harrow', outfit: 'police', role: 'law', armed: true, enforcer: true, hp: 140, facial: 1, seed: 1403,
    schedule: [S(0, p.yard, 'patrol', { spots: [p.yard, { x: p.car.x - 4, z: p.car.z - 4 }, { x: 2690, z: 210 }] })],
    lines: ['Close the Okafor file. I don\'t care how.', 'Mr. Halden\'s office called again. Twice.', 'The press can print whatever they like. Nobody reads anymore.'] });
  m.npc('gate', { name: 'Officer Reyes', outfit: 'police', role: 'law', armed: true, enforcer: true, hp: 120, schedule: [S(0, p.gate, 'stand')], lines: ['Yard\'s restricted.'] });
  for (let i = 0; i < 3; i++) m.npc('o' + i, { name: ['Officer Dunn', 'Sgt. Lowe', 'Officer Park'][i], outfit: 'police', role: 'law', armed: true, enforcer: i === 0, hp: 120, schedule: [S(0, p.yard, 'patrol', { spots: [{ x: 2670 + i * 25, z: 205 }, { x: 2700 + i * 10, z: 232 }] })], lines: LINES.law });
  m.item({ x: p.carDoor.x, z: p.carDoor.z, label: 'Photograph Harrow\'s payment ledger', once: true, enabled: () => !m.flags.photo, action: () => { m.flags.photo = true; G.player.busy(2.2, 'tamper'); G.hud.toast('Evidence', 'Every page photographed. Nadia Okafor is at Meridian Park.'); } });
}
function sceneClub(m) {
  const c = SCENES.club;
  m.zone({ id: 'velvetA', label: 'Velvet · Staff Alley', type: 'restricted', allowed: ['bodyguard', 'waiter'], rect: c.zoneA });
  m.zone({ id: 'velvetB', label: 'Velvet · Staff Alley', type: 'restricted', allowed: ['bodyguard', 'waiter'], rect: c.zoneB });
  m.npc('jonah', { name: 'Jonah Pryce', outfit: 'baron', role: 'civ', hp: 90, seed: 1504, schedule: [S(0, c.door, 'stand')], lines: ['Ten minutes. Then I\'ve got a real meeting.', 'Tell Wren his room\'s paid till Sunday.'] });
  m.npc('b0', { name: 'Velvet Security', outfit: 'bodyguard', role: 'guard', armed: true, enforcer: true, hp: 130, schedule: [S(0, { x: 3233, z: 326, rot: Math.PI }, 'stand')], lines: ['Staff only, pal.'] });
  m.npc('b1', { name: 'Velvet Security', outfit: 'bodyguard', role: 'guard', armed: true, enforcer: false, hp: 130, schedule: [S(0, c.alley, 'patrol', { spots: [c.alley, { x: 3233, z: 352 }, { x: 3206, z: 355 }] })] });
  m.npc('f0', { name: 'Bouncer', outfit: 'bodyguard', role: 'guard', armed: true, hp: 130, schedule: [S(0, { ...c.front, rot: Math.PI }, 'stand')], lines: ['Line starts at the corner.'] });
  for (let i = 0; i < 4; i++) m.npc('q' + i, { name: 'Clubber', outfit: i % 2 ? 'lady' : 'citizen', female: !!(i % 2), role: 'civ', schedule: [S(0, { x: 3175 + i * 3, z: 266 }, 'talk')], lines: ['Is it always this slow?', 'I heard Jonah\'s in trouble.'] });
  m.npc('waiter', { name: 'Bar Back', outfit: 'waiter', role: 'civ', schedule: [S(0, { x: 3233, z: 300 }, 'patrol', { spots: [{ x: 3233, z: 300 }, { x: 3233, z: 312 }] })], lines: ['Ice run. Again.'] });
}
function sceneTower(m) {
  const t = SCENES.tower;
  m.zone({ id: 'tower', label: 'Pipeline Ceremony', type: 'restricted', allowed: ['security', 'bodyguard', 'waiter', 'guest'], rect: t.zone });
  m.npc('halden', { name: 'Victor Halden', outfit: 'baron', role: 'civ', hp: 120, facial: 2, seed: 1605,
    schedule: [S(0, t.podium, 'patrol', { spots: [t.podium, t.wings[0], t.podium, t.wings[1]] })],
    lines: ['Port Meridian has always been thirsty. Tonight, we drink.', 'Every great city is built on somebody else\'s land.', 'Ladies and gentlemen... the Meridian Pipeline.'] });
  m.npc('wren', { name: 'Silas Wren', outfit: 'guest', role: 'civ', hp: 80, facial: 0, seed: 1606,
    schedule: [S(0, { x: 2957, z: -6 }, 'patrol', { spots: [{ x: 2957, z: -6 }, { x: 2940, z: -5 }] })],
    lines: ['Every account balances eventually.', 'I never liked the valley. Too much sky.'] });
  for (let i = 0; i < 4; i++) m.npc('h' + i, { name: 'Castellan Security', outfit: i < 2 ? 'bodyguard' : 'security', role: 'guard', armed: true, enforcer: i % 2 === 0, hp: 140, schedule: [S(0, { x: 2930 + i * 12, z: -18 + (i % 2) * 10 }, 'patrol', { spots: [{ x: 2930 + i * 12, z: -20 }, { x: 2925 + i * 14, z: -4 }] })] });
  for (let i = 0; i < 6; i++) m.npc('a' + i, { name: 'Guest', outfit: i % 2 ? 'lady' : 'guest', female: !!(i % 2), role: 'civ', schedule: [S(0, { x: 2935 + (i % 3) * 7, z: -6 + Math.floor(i / 3) * 3, rot: Math.PI }, 'stand')], lines: ['To Victor!', 'The water rights alone are worth billions.'] });
  for (let i = 0; i < 2; i++) m.npc('wt' + i, { name: 'Caterer', outfit: 'waiter', role: 'civ', schedule: [S(0, { x: 2920, z: -10 }, 'patrol', { spots: [{ x: 2920, z: -10 }, { x: 2975, z: -6 }] })], lines: ['Champagne?'] });
  opportunity(m, { key: 'truss', x: 2957.5, z: -17.5, label: 'Sabotage the lighting truss', done: 'The truss hangs by one clamp. Halden takes the podium every few minutes.', target: (mm) => mm.n.halden, trig: { ...t.podium, r: 2 }, effect: 'drop', mesh: 'truss', rest: 0.6, line: 'Ladies and gentlemen, the future of Port Meridian—' });
  opportunity(m, { key: 'mic', x: 2943, z: -16.5, label: 'Strip the microphone cable', done: 'The podium microphone is live in the worst possible way.', target: (mm) => mm.n.halden, trig: { ...t.podium, r: 2 }, effect: 'shock', delay: 3 });
}

// ---------------------------------------------------------------------------
// The story
const TARGET_NOTE = {
  brennick: 'The coroner\'s calling Brennick a heart attack. His evidence locker was empty before the body was cold.',
  vane: 'Vane\'s water rights went up for auction an hour after he died. Sold by sunset.',
  mercer: 'Blackrock is leaderless. Half the militia is already on the highway.',
  pike: 'The Pike ministry\'s accounts were wiped clean an hour after the funeral notice.',
};
const COUNT_NOTE = [
  null,
  [[ODETTE, 'The fee has cleared. Paid through a property company in Port Meridian: Castellan Holdings.'], [ODETTE, 'Real-estate people paying for wet work. Odd. Not our business. Usually.']],
  [[ODETTE, 'Second fee, same shell company. And someone bought land off a dead man\'s estate within the hour.'], [ODETTE, 'I\'m starting to dislike coincidences, Sexton.']],
  [[ODETTE, 'I pulled what I could on Castellan. They\'ve been paying Blackrock for two years to run farmers off their land.'], [ODETTE, 'Now someone is cleaning up the cleaners. And the someone is us.']],
];

export const MISSIONS = [
  {
    id: 'quiet', kind: 'story', act: 'I', title: 'Quiet County', giver: 'Odette Laurent (radio)', reward: 'Contract fees',
    summary: 'Four names in Ysidro County: a crooked deputy, a land baron, a militia boss and a preacher with a cash problem. Take them in any order.',
    auto: () => true,
    steps: [
      radio(() => conv([
        [ODETTE, 'Good evening, Sexton. Welcome to Ysidro County. Farmland, one stoplight, and four people who won\'t see the end of the month.'],
        [ODETTE, 'The client is anonymous and the money is very real. A crooked deputy, a land baron, a militia boss, and a preacher with a cash problem.'],
        { who: ODETTE, text: 'The dossiers are in your Journal. Take them in any order. Make it look like the county\'s bad luck, if you can.', choices: [
          { t: 'Who\'s the client?', next: 'client' }, { t: 'Understood.', next: 'end' }] },
        { id: 'client', who: ODETTE, text: 'Someone who pays in advance. That\'s all the curiosity I can afford this quarter.', next: 'end' },
        { id: 'end', who: ODETTE, text: 'The Ledger has had a lean year. Do this cleanly and we both keep the lights on. Journal is on [J].', end: true },
      ])),
      custom(() => 'Complete the four Ysidro County contracts', (m) => CONTRACTS.every((c) => G.contracts.done[c.id]), {
        sub: () => CONTRACTS.map((c) => ({ t: `${c.target} · ${c.place}`, done: !!G.contracts.done[c.id] })),
      }),
    ],
    outro: () => conv([
      [ODETTE, 'That\'s the last name in the valley. Fees paid in full.'],
      [ODETTE, '...And someone inside the Ledger wants to talk to you. Not through me. That has never happened before.'],
    ]),
  },
  {
    id: 'highway', kind: 'story', act: 'I', title: 'Highway 9', giver: 'Odette Laurent (radio)', reward: '$400',
    summary: 'Eli Marsh kept the Ledger\'s books for eleven years, then vanished. He has surfaced at Rosie\'s Diner on Highway 9 and asked for you by name.',
    auto: (st) => st.done('quiet'), pay: 400, at: SCENES.diner,
    scene: (m) => m.npc('eli', CAST.eli),
    steps: [
      radio(() => conv([
        [ODETTE, 'His name is Eli Marsh. He kept our books for eleven years, then disappeared with a briefcase and a bad conscience.'],
        [ODETTE, 'He\'s surfaced at a diner on Highway 9, on the way into the city. Rosie\'s. He asked for you. By name.'],
        { who: ODETTE, text: 'Go and hear him out.', choices: [{ t: 'Should I be worried?', next: 'w' }, { t: 'On my way.', end: true }] },
        { id: 'w', who: ODETTE, text: 'You should always be worried. If it\'s a trap, leave it in pieces.', end: true },
      ])),
      goTo(SCENES.diner.x, SCENES.diner.z, 30, 'Meet Eli Marsh at Rosie\'s Diner on Highway 9', "Rosie's Diner"),
      talk((m) => m.n.eli, (m, n) => conv([
        [n, 'You came. Sit... no. You look like you\'d rather stand.'],
        [n, 'Those four names in the valley. You know who paid for them? Castellan Holdings. Victor Halden\'s company.'],
        [n, 'Halden wants the valley\'s water. Every acre, every well. A highway, a pipeline, and a city that drinks Ysidro County dry.'],
        [n, 'The Ledger used to refuse jobs like that. Now someone inside sells our contracts to whoever pays. We call him the Bursar.'],
        { who: n, text: 'He keeps a second set of books. Every dirty job, every payment. I copied four pages before I ran.', choices: [
          { t: 'Why come to me?', next: 'why' },
          { t: '[Threaten] Hand them over. Now.', next: 'thr', result: 'eliThreatened' }] },
        { id: 'why', who: n, text: 'Because you\'re the one doing the killing. And when Halden is finished, the man who knows too much is you.', next: 'key' },
        { id: 'thr', who: n, text: 'Easy! Easy. I was going to. God, you\'re exactly like your file.', next: 'key' },
        { id: 'key', who: n, text: 'The pages are in an old Ledger safehouse in Port Meridian, near the rail yard. Door code is my daughter\'s birthday. Don\'t ask.' },
        [n, '...That black sedan has been idling outside since you walked in.'],
      ]), 'Talk to Eli Marsh'),
      custom('Protect Eli Marsh: take out the Castellan hit team', (m) => ['h0', 'h1', 'h2'].every((k) => !m.n[k]?.alive), {
        start(m) {
          const e = m.n.eli;
          e.state = 'cower'; e.stateT = -60; e.say('Oh no. No, no, no—', true);
          G.contracts.resetStats();
          for (let i = 0; i < 3; i++) {
            const n = m.npc('h' + i, { name: 'Castellan Contractor', outfit: 'security', role: 'gang', armed: true, hp: 120, at: [1600 + i * 6, 22], schedule: [S(0, [1630 + i * 5, 50], 'stand')] });
            n.mtarget = 'highway'; n.lastKnown.copy(G.player.pos); n.enterCombat();
          }
          G.hud.toast('Ambush', 'Castellan sent a hit team. Keep Eli alive.');
        },
        wp: (m) => { const h = ['h0', 'h1', 'h2'].map((k) => m.n[k]).find((n) => n?.alive); return h ? { x: h.pos.x, z: h.pos.z, label: 'Hit team', moving: true } : null; },
      }),
      custom(null, (m) => {
        if (!m._eliT) {
          m._eliT = G.t;
          const e = m.n.eli;
          if (e?.alive) { m.flags.eliAlive = true; G.missions.flags.eliAlive = true; e.state = 'routine'; e.say('They followed me. They were always going to. Go. Port Meridian. I\'m good at disappearing.', true); e.def.schedule = [S(0, [1500, 30], 'stand')]; e.entry = null; }
          else { G.missions.flags.eliAlive = false; G.missions.call(conv([[ODETTE, 'Marsh is dead. Then his pages are all we have. Get to that safehouse.']])); }
        }
        return G.t - m._eliT > 3;
      }),
      goTo(SCENES.safehouse.door.x, SCENES.safehouse.door.z, 14, 'Reach Eli\'s safehouse in Port Meridian', 'Safehouse'),
      collect(SCENES.safehouse.door.x, SCENES.safehouse.door.z, 'Enter the code and take Eli\'s pages', 'Recover the Bursar\'s ledger pages'),
    ],
    outro: (m) => conv([
      [ODETTE, 'I\'m reading Eli\'s pages now... Sexton, these aren\'t accounts. They\'re receipts. For us.'],
      [ODETTE, 'Four people keep Castellan\'s machine running. Mara Quill, the money. Teodor Rook, the harbour. Commissioner Dale Harrow, the badge.'],
      [ODETTE, 'And a club owner named Jonah Pryce, who knows who the Bursar is.'],
      { who: ODETTE, text: 'There\'s no client this time. No fee. Just us, cleaning our own books. I\'ll pay you from the Ledger\'s reserves. What\'s left of them.', choices: [
        { t: 'And Halden?', next: 'h' }, { t: 'Send me the dossiers.', next: 'd' }] },
      { id: 'h', who: ODETTE, text: 'Halden sits on top. You don\'t reach the top of a tower by climbing the outside. Take the floors out from under him first.', next: 'd' },
      { id: 'd', who: ODETTE, text: 'Four dossiers in your Journal. The city has more eyes and more uniforms than the valley. Use them.', end: true },
    ]),
  },
  {
    id: 'blacktie', kind: 'story', act: 'II', title: 'Black Tie', giver: 'Dossier', reward: '$1,500', pay: 1500,
    summary: 'Mara Quill, Castellan\'s CFO, hosts the Castellan Foundation Gala on the forecourt of the Grand Meridian Hotel. Invitation only.',
    auto: null, requires: (st) => st.done('highway'), at: SCENES.gala.centre, scene: sceneGala,
    steps: [
      radio(() => conv([
        [ODETTE, 'Mara Quill. Castellan\'s chief financial officer. She moves Halden\'s money through charities, shell firms and one very large hotel.'],
        [ODETTE, 'Tonight she hosts the Castellan Foundation Gala on the Grand Meridian forecourt. Security on the rope line, bodyguards on her shoulder.'],
        [ODETTE, 'Waiters come and go as they please. And Quill takes a glass of champagne every time somebody flatters her. Which is often.'],
      ])),
      goTo(SCENES.gala.centre.x, SCENES.gala.centre.z, 70, 'Reach the Grand Meridian Hotel gala', 'Grand Meridian'),
      eliminate((m) => [m.n.mara], 'Eliminate Mara Quill'),
      leave(SCENES.gala.centre.x, SCENES.gala.centre.z, 220),
    ],
    outro: () => conv([
      [ODETTE, 'Quill\'s phone turned up in the hotel\'s lost and found. I\'ve emptied it.'],
      [ODETTE, 'Quarterly payments to the Bursar, six years running. He wasn\'t selling Castellan our services. He was selling them us.'],
    ]),
  },
  {
    id: 'harbour', kind: 'story', act: 'II', title: 'Harbour Lights', giver: 'Dossier', reward: '$1,400', pay: 1400,
    summary: 'Teodor Rook runs the Harbour Docks. Castellan\'s tankers leave full and the port authority never counts them.',
    requires: (st) => st.done('highway'), at: SCENES.docks.quay, scene: sceneDocks,
    steps: [
      radio(() => conv([
        [ODETTE, 'Teodor Rook. He runs the Harbour Docks for Castellan. Tankers leave full of the valley\'s water and come back with things nobody declares.'],
        [ODETTE, 'He inspects every load under the gantry crane himself. Trusts nobody. Which is wise, and won\'t help him.'],
        [ODETTE, 'Dockworkers and security only past the gate. There\'s a release lever at the foot of the crane, if you can reach it.'],
      ])),
      goTo(SCENES.docks.quay.x, SCENES.docks.quay.z, 80, 'Reach the Harbour Docks', 'Harbour Docks'),
      eliminate((m) => [m.n.rook], 'Eliminate Teodor Rook'),
      leave(SCENES.docks.quay.x, SCENES.docks.quay.z, 220),
    ],
    outro: () => conv([
      [ODETTE, 'Rook\'s manifests. Ninety tankers in a year, and a pipeline survey with Ysidro County\'s name on every page.'],
      [ODETTE, 'Halden isn\'t buying the valley, Sexton. He\'s emptying it.'],
    ]),
  },
  {
    id: 'precinct', kind: 'story', act: 'II', title: 'Precinct', giver: 'Dossier', reward: '$1,300 · or $1,800 if exposed',
    summary: 'Commissioner Dale Harrow buries every investigation into Halden. A journalist wants him alive and on trial. Your call.',
    requires: (st) => st.done('highway'), at: SCENES.precinct.yard, scene: scenePrecinct,
    steps: [
      radio(() => conv([
        [ODETTE, 'Commissioner Dale Harrow. Castellan\'s badge. Every case against Halden lands on his desk and dies there.'],
        [ODETTE, 'There\'s a complication. A journalist, Nadia Okafor, has spent a year building a case against him. She\'s at Meridian Park.'],
        [ODETTE, 'Harrow keeps a payment ledger in his cruiser in the precinct motor pool. Photograph it and Nadia can bury him in daylight.'],
        [ODETTE, 'Or bury him yourself. Either way, the badge comes off.'],
      ])),
      goTo(SCENES.precinct.yard.x, SCENES.precinct.yard.z, 80, 'Reach the PMPD motor pool', 'PMPD Motor Pool'),
      custom(() => 'Eliminate Harrow, or photograph his ledger', (m) => {
        if (!m.n.harrow?.alive) { m.flags.path = 'kill'; return true; }
        if (m.flags.photo) { m.flags.path = 'expose'; return true; }
        return false;
      }, {
        start(m) { m.n.harrow.mtarget = m.def.id; if (!G.contracts.active) G.contracts.resetStats(); },
        sub: (m) => [{ t: 'Eliminate Commissioner Harrow' }, { t: 'Or: photograph the ledger in his cruiser', done: !!m.flags.photo }],
        wp: (m) => (m.flags.photo ? null : { x: SCENES.precinct.car.x, z: SCENES.precinct.car.z, label: 'Harrow\'s cruiser' }),
      }),
      { ...leave(SCENES.precinct.yard.x, SCENES.precinct.yard.z, 200), skip: (m) => m.flags.path === 'expose' },
      { ...talk(() => G.missions.cast.nadia, (m, n) => conv([
        [n, 'You\'re the one Odette sent? ...You don\'t look like a source.'],
        [n, 'Let me see. Names, dates, amounts... Castellan, every quarter. My God. He signed them.'],
        [n, 'He\'ll be in handcuffs by Friday. Whoever you are, thank you. And please don\'t tell me your name.'],
      ]), 'Bring the photographs to Nadia Okafor at Meridian Park'), skip: (m) => m.flags.path === 'kill' },
    ],
    payout: (m) => (m.flags.path === 'expose' ? 1800 : 1300),
    outro: (m) => (m.flags.path === 'expose' ? conv([
      [ODETTE, 'Harrow\'s arrest is on every channel. Halden just lost his badge, and the whole city watched.'],
      [ODETTE, 'The Council appreciates subtlety. There\'s a little extra in it for you.'],
    ]) : conv([
      [ODETTE, 'The commissioner is dead. The papers will call it a tragedy. Nadia Okafor will call it a cover-up, and she won\'t be wrong.'],
    ])),
    onDone: (m) => { G.missions.flags.harrowExposed = m.flags.path === 'expose'; },
  },
  {
    id: 'velvet', kind: 'story', act: 'II', title: 'Velvet', giver: 'Dossier', reward: '$1,000', pay: 1000,
    summary: 'Jonah Pryce owns Club Velvet and owes everyone. One of the numbers in his phone belongs to the Bursar.',
    requires: (st) => st.done('highway'), at: SCENES.club.alley, scene: sceneClub,
    steps: [
      radio(() => conv([
        [ODETTE, 'Jonah Pryce owns Club Velvet. Debts, drugs, and a phone full of numbers he shouldn\'t have. One of them belongs to the Bursar.'],
        [ODETTE, 'He takes his meetings by the staff door in the back alley. Bodyguards on the alley. Staff in, everyone else out.'],
        [ODETTE, 'I don\'t need him dead, Sexton. I need a name. What you do after that is between you and your conscience.'],
      ])),
      goTo(SCENES.club.alley.x, SCENES.club.alley.z, 70, 'Reach Club Velvet', 'Club Velvet'),
      talk((m) => m.n.jonah, (m, n) => conv([
        [n, 'Whoa, who let you back here? ...Oh. Oh no. You\'re him. The suit.'],
        { who: n, text: 'Look, whatever they\'re paying you, I can—', choices: [
          { t: 'I want the Bursar\'s name.', next: 'name' },
          { t: 'Relax. I\'m only here to talk.', next: 'relax' }] },
        { id: 'relax', who: n, text: 'Nobody who looks like you is only here to talk.', next: 'name' },
        { id: 'name', who: n, text: 'Wren. Silas Wren. Little guy, glasses, smells like old paper. He sells the Ledger\'s contracts to Halden for a cut of every one.' },
        [n, 'He\'ll be at the Tower tomorrow night when Halden opens the pipeline. Front row. I just rent him a room upstairs. That\'s all, I swear.'],
        { who: n, text: 'So... are we good?', choices: [
          { t: 'Leave the city. Tonight.', next: 'go', result: 'jonahSpared' },
          { t: 'You rented him more than a room.', next: 'no', result: 'jonahCondemned' }] },
        { id: 'go', who: n, text: 'Tonight. Yeah. I\'m gone. Thank you. Thank you.', end: true },
        { id: 'no', who: n, text: 'Wait. Wait, I told you everything—', end: true },
      ]), 'Get the Bursar\'s name from Jonah Pryce', { ifDead: 'jonahDeadEarly' }),
      custom(() => 'Eliminate Jonah Pryce', (m) => !m.n.jonah?.alive, {
        skip: (m) => !m.flags.jonahCondemned,
        start(m) { m.n.jonah.mtarget = m.def.id; m.n.jonah.flee(G.player.pos); },
        wp: (m) => (m.n.jonah?.alive ? { x: m.n.jonah.pos.x, z: m.n.jonah.pos.z, label: 'Jonah Pryce', moving: true } : null),
      }),
      custom(null, (m) => {
        if (m.flags.jonahSpared && m.n.jonah?.alive) { m.n.jonah.def.schedule = [S(0, [3249, 420], 'stand')]; m.n.jonah.entry = null; }
        return true;
      }),
      leave(SCENES.club.alley.x, SCENES.club.alley.z, 200),
    ],
    outro: (m) => conv([
      ...(m.flags.jonahDeadEarly ? [[ODETTE, 'Pryce is dead, and our lead with him... no. His phone survived. One number, saved under "Library". Silas Wren.']] : []),
      [ODETTE, 'Silas Wren. I\'ve known Silas for twenty years. He taught me how to balance a ledger.'],
      [ODETTE, '...Then he can teach me how to close one.'],
    ]),
    onDone: (m) => { G.missions.flags.jonahSpared = !!m.flags.jonahSpared && !!m.n.jonah?.alive; },
  },
  {
    id: 'balance', kind: 'story', act: 'III', title: 'Balance', giver: 'Odette Laurent (radio)', reward: '$3,000 · double for Wren alive',
    summary: 'Victor Halden opens the Meridian Pipeline at the foot of his tower. Silas Wren, the Bursar, will be in the front row.',
    auto: (st) => ['blacktie', 'harbour', 'precinct', 'velvet'].every((id) => st.done(id)), at: SCENES.tower.stage, scene: sceneTower,
    steps: [
      radio(() => conv([
        [ODETTE, 'It\'s done. Quill, Rook, Harrow, Pryce. Halden\'s tower is standing on nothing.'],
        [ODETTE, 'Tonight he opens the Meridian Pipeline at the foot of Meridian Tower. Silas Wren will be in the front row.'],
        [ODETTE, 'Halden dies. Wren... the Council wants him breathing. Bring him down alive and they pay double. Kill him and nobody ever reads his books.'],
        { who: ODETTE, text: 'Your choice, Sexton. It always was.', choices: [
          { t: 'And if his books have your name in them?', next: 'q', result: 'askedOdette' }, { t: 'Understood.', end: true }] },
        { id: 'q', who: ODETTE, text: '...Then they do. Do your job, Sexton.', end: true },
      ])),
      goTo(SCENES.tower.stage.x, SCENES.tower.stage.z, 80, 'Reach the pipeline ceremony at Meridian Tower', 'Meridian Tower'),
      custom(() => 'Eliminate Victor Halden. Deal with Silas Wren.', (m) => !m.n.halden?.alive && (m.n.wren?.dead || m.n.wren?.ko), {
        start(m) { m.n.halden.mtarget = m.def.id; m.n.wren.mtarget = m.def.id; if (!G.contracts.active) G.contracts.resetStats(); },
        sub: (m) => [{ t: 'Eliminate Victor Halden', done: !m.n.halden?.alive }, { t: 'Silas Wren: subdue him (Council pays double) or kill him', done: !!(m.n.wren?.dead || m.n.wren?.ko) }],
        wp: (m) => { const t = m.n.halden?.alive ? m.n.halden : m.n.wren; return t ? { x: t.pos.x, z: t.pos.z, label: t.name, moving: true } : null; },
      }),
      leave(SCENES.tower.stage.x, SCENES.tower.stage.z, 230),
    ],
    payout: (m) => (m.n.wren?.ko && !m.n.wren?.dead ? 6000 : 3000),
    onDone: (m) => { G.missions.flags.ending = m.n.wren?.ko && !m.n.wren?.dead ? 'books' : 'red'; },
    outro: (m) => (m.n.wren?.ko && !m.n.wren?.dead ? conv([
      [ODETTE, 'The Council\'s cleaners have Wren. He\'s talking already. Accounts, names, dates.'],
      [ODETTE, 'Mine too. I signed off on the valley contracts, Sexton. I knew Castellan was paying. I told myself it was just business.'],
      { who: ODETTE, text: 'They\'ll come for me in the morning. I wanted you to hear it from me first.', choices: [
        { t: 'Run.', next: 'run' }, { t: 'Then I\'ll be there in the morning too.', next: 'stay' }] },
      { id: 'run', who: ODETTE, text: 'Run? From the Ledger? ...Goodbye, Sexton. It was an honour keeping your books.', end: true },
      { id: 'stay', who: ODETTE, text: 'Then I\'ll make coffee. Rosie\'s, not mine. Mine is terrible.', end: true },
    ]) : conv([
      [ODETTE, 'Halden is dead. Wren is dead. And whatever he wrote down is ashes now.'],
      [ODETTE, 'Nobody will ever know who paid for the valley. Not the Council. Not anyone. If you take my meaning.'],
      [ODETTE, '...Thank you, Sexton. Take a few days. The county is quiet now.'],
    ])),
    after: () => {
      const f = G.missions.flags;
      G.hud.banner(f.ending === 'books' ? 'The Books Balanced' : 'Red Ink', 'Pale Ledger · The End');
      const notes = [];
      if (f.eliAlive) notes.push('A postcard from Ensenada, no return address: "Paid in full. — E."');
      if (f.harrowExposed) notes.push('Dale Harrow\'s trial opens next month. Nadia Okafor has the front page.');
      if (f.jonahSpared) notes.push('Club Velvet reopens under new management. Jonah Pryce was last seen at a bus station.');
      notes.push('The Meridian Pipeline was never built. The valley keeps its water.');
      notes.forEach((t, i) => setTimeout(() => G.hud.toast('Epilogue', t), 4000 + i * 5000));
      setTimeout(() => G.hud.toast('Free roam', 'Side jobs and bounty boards are still open. The county always has work.'), 6000 + notes.length * 5000);
    },
  },

  // ---------------- Side jobs (offered by people) ----------------
  {
    id: 'housecall', kind: 'side', title: 'House Call', giver: VALLEY_GIVERS.doc, reward: '$180 + 2 doses of poison', pay: 180,
    summary: 'Doc Halloway\'s patient Martha Coyle is being shaken down by two Blackrock militiamen at her farm west of Deadwater.',
    offer: (n) => conv([
      [n, 'You. You\'ve got the look of a man who solves problems. I\'ve got one.'],
      [n, 'Martha Coyle, out at the old Coyle place west of town. Blackrock boys come by every week for "protection". Last week they broke her husband\'s hand.'],
      { who: n, text: 'She won\'t go to Garrity. Garrity won\'t go to Blackrock. Somebody has to.', choices: [
        { t: 'I\'ll pay them a visit.', result: 'accept', next: 'y' }, { t: 'Not my problem.', next: 'n' }, { t: 'Just here to buy.', end: true, do: () => setTimeout(() => { G.hud.openShop('doctor'); G.openPanel(); }, 50) }] },
      { id: 'y', who: n, text: 'Thank you. Go easy on Martha. Don\'t go easy on them.', end: true },
      { id: 'n', who: n, text: 'No. I suppose it never is.', end: true },
    ]),
    at: { x: -222, z: 112 },
    scene: (m) => {
      m.npc('martha', { name: 'Martha Coyle', outfit: 'lady', female: true, role: 'civ', schedule: [S(0, { x: -220, z: 108, rot: 0 }, 'stand')], lines: ['Please. We paid last week.'] });
      for (let i = 0; i < 2; i++) m.npc('t' + i, { name: ['Dirty Lou\'s cousin', 'Rusty Kell'][i], outfit: 'outlaw', role: 'gang', armed: true, hp: 100, schedule: [S(0, { x: -217 + i * 4, z: 112 }, 'talk')], lines: ['Pay up, Martha.', 'Nice place. Shame if it burned.'] });
    },
    steps: [
      goTo(-222, 112, 45, 'Go to the Coyle farm west of Deadwater', 'Coyle Farm'),
      eliminate((m) => [m.n.t0, m.n.t1], 'Deal with the two militiamen', { allowKO: true }),
      talk((m) => m.n.martha, (m, n) => conv([[n, 'Are they... are they gone? Lord.'], [n, 'Tell Doc Halloway I owe him a pie. I owe you a lot more than that.']]), 'Check on Martha Coyle', { ifDead: 'marthaDead' }),
      talk(() => G.missions.giverNpc(VALLEY_GIVERS.doc), (m, n) => conv([[n, m.flags.marthaDead ? 'I heard. Damn it. Damn them.' : 'Martha called. Crying, but the good kind.'], [n, 'Here. And a little something from the back shelf. For your... line of work.']]), 'Return to Doc Halloway'),
    ],
    onDone: () => { G.poison += 2; },
  },
  {
    id: 'rustlers', kind: 'side', title: 'Rustlers', giver: VALLEY_GIVERS.ezra, reward: '$220', pay: 220,
    summary: 'Three rustlers are camped on the lake shore below Hollow Creek, lifting cattle by night.',
    offer: (n) => conv([
      [n, 'Mister? You look like you can handle yourself.'],
      [n, 'Somebody\'s been taking cattle off the south pasture at night. Three of \'em, camped by the lake shore.'],
      { who: n, text: 'Sheriff says it ain\'t his county line. It\'s my whole herd.', choices: [{ t: 'I\'ll handle it.', result: 'accept', next: 'y' }, { t: 'Find someone else.', end: true }] },
      { id: 'y', who: n, text: 'God bless. They got a fire going most nights. Can\'t miss it.', end: true },
    ]),
    at: { x: 302, z: 458 },
    scene: (m) => {
      for (let i = 0; i < 3; i++) m.npc('r' + i, { name: ['Cutter Bell', 'Wiley Gaunt', 'Little Fitch'][i], outfit: i === 0 ? 'outlaw' : 'ranchhand', role: 'gang', armed: true, hp: 100, schedule: [S(0, { x: 300 + i * 3, z: 456 + (i % 2) * 3 }, i === 2 ? 'wander' : 'talk', { r: 8 })], lines: ['Twenty head by Friday.', 'Buyer in the city don\'t ask where beef comes from.'] });
    },
    steps: [
      goTo(302, 458, 50, 'Find the rustlers\' camp on the lake shore', 'Rustler camp'),
      eliminate((m) => [m.n.r0, m.n.r1, m.n.r2], 'Stop the three rustlers', { allowKO: true }),
      talk(() => G.missions.giverNpc(VALLEY_GIVERS.ezra), (m, n) => conv([[n, 'Herd\'s all back on the pasture. I don\'t know how to thank you.'], [n, 'This was for a new truck. Reckon it\'s yours.']]), 'Return to Ezra at Hollow Creek'),
    ],
  },
  {
    id: 'debt', kind: 'side', title: 'Rosie\'s Debt', giver: 'Rosie Albright', reward: '$250 · more if Lenny lives', pay: 250,
    summary: 'Loan shark Lenny Voss says Rosie owes nine grand on a three-grand loan. His crew works out of the Harbor Heights strip.',
    offer: (n) => conv([
      [n, 'Coffee\'s on the house, hon. You look like you need it.'],
      [n, 'You want to help? Lenny Voss. Loan shark, works out of Harbor Heights. Says I owe him nine grand on a three-grand loan.'],
      { who: n, text: 'His boys put a brick through my window every Tuesday. I don\'t want him dead. I want him to stop.', choices: [
        { t: 'I\'ll talk to Lenny.', result: 'accept', next: 'y' }, { t: 'Sorry, Rosie.', end: true }] },
      { id: 'y', who: n, text: 'Talk. Right. You say that like it means something else.', end: true },
    ]),
    at: { x: 1950, z: -300 },
    scene: (m) => {
      m.npc('lenny', { name: 'Lenny Voss', outfit: 'baron', role: 'gang', armed: true, hp: 100, seed: 2201, schedule: [S(0, { x: 1950, z: -300 }, 'wander', { r: 6 })], lines: ['Interest is a law of nature, pal.', 'Rosie\'s late again.'] });
      for (let i = 0; i < 2; i++) m.npc('c' + i, { name: 'Voss Crew', outfit: 'mechanic', role: 'gang', armed: true, hp: 100, schedule: [S(0, { x: 1946 + i * 8, z: -294 }, 'talk')] });
    },
    steps: [
      goTo(1950, -300, 50, 'Find Lenny Voss in Harbor Heights', 'Lenny Voss'),
      eliminate((m) => [m.n.lenny], 'Deal with Lenny Voss (subdue him to spare him)', { allowKO: true }),
      talk(() => G.missions.cast.rosie, (m, n) => conv(m.n.lenny?.dead
        ? [[n, 'I heard about Lenny.'], [n, '...I said I didn\'t want him dead. I suppose I should have said it louder. Here. Just... here.']]
        : [[n, 'Lenny called this morning. Said he "forgives the debt". His voice was very high.'], [n, 'Whatever you said to him, thank you. Pie\'s on me. Forever.']]), 'Return to Rosie'),
    ],
    payout: (m) => (m.n.lenny?.dead ? 250 : 400),
  },
  {
    id: 'papertrail', kind: 'side', title: 'Paper Trail', giver: 'Nadia Okafor', reward: '$300', pay: 300,
    summary: 'A Rook Maritime courier hid the original pipeline contracts in a container at the Harbour Docks before he "fell" into the harbour.',
    offer: (n) => conv([
      [n, 'You\'re not a cop. Cops don\'t walk like that.'],
      [n, 'I need a briefcase. A Rook Maritime courier hid it in a container at the docks, right before he fell into the harbour. Twice, apparently.'],
      { who: n, text: 'Inside are the original Castellan pipeline contracts. Bring them to me and they go on the front page.', choices: [
        { t: 'I\'ll get your briefcase.', result: 'accept', next: 'y' }, { t: 'Not today.', end: true }] },
      { id: 'y', who: n, text: 'North end of the container stacks. And be careful. Dock security doesn\'t ask questions first.', end: true },
    ]),
    at: { x: 3628, z: -312 },
    scene: (m) => {
      for (let i = 0; i < 2; i++) m.npc('s' + i, { name: 'Dock Security', outfit: 'security', role: 'guard', armed: true, hp: 110, schedule: [S(0, { x: 3626, z: -312 }, 'patrol', { spots: [{ x: 3622 + i * 10, z: -305 }, { x: 3640, z: -318 }] })] });
      m.zone({ id: 'paperzone', label: 'Container Stacks', type: 'restricted', allowed: ['worker', 'security'], rect: [3610, -322, 3650, -298] });
    },
    steps: [
      goTo(3628, -312, 40, 'Find the briefcase at the Harbour Docks container stacks', 'Container stacks'),
      collect(3631, -310, 'Take the courier\'s briefcase', 'Take the briefcase'),
      talk(() => G.missions.cast.nadia, (m, n) => conv([[n, 'You actually got it.'], [n, 'Signatures, survey maps, a water-rights deal with a dead man\'s name on it. This is the story. Thank you.']]), 'Bring the briefcase to Nadia Okafor at Meridian Park'),
    ],
  },
];

// ---------------------------------------------------------------------------
// Bounties
const BOUNTY = {
  sheriff: { label: "Sheriff's Notices", crimes: ['Armed robbery', 'Cattle theft', 'Arson', 'Assaulting a deputy', 'Cooking meth', 'Truck hijacking'], outfits: ['outlaw', 'ranchhand', 'citizen'], reward: [120, 260],
    spots: [[-300, -60], [150, -250], [-520, 300], [520, -120], [250, 130], [-120, 300], [60, -420], [-640, -80]] },
  police: { label: 'PMPD · Most Wanted', crimes: ['Carjacking ring', 'Racketeering', 'Hit-and-run', 'Armed robbery', 'Witness intimidation'], outfits: ['mechanic', 'worker', 'citizen', 'janitor'], reward: [250, 500],
    spots: [[2289, -111], [3009, 489], [2529, 609], [3369, -351], [2409, 249], [3129, -591], [2649, -711]] },
  underground: { label: 'Contracts · No Questions', crimes: ['Skimming from the wrong people', 'Talked to the cops', 'Sold a bad shipment', 'Owes everyone', 'Took a bribe and didn\'t deliver'], outfits: ['bodyguard', 'baron', 'security', 'chef'], reward: [400, 800],
    spots: [[2769, 489], [3249, -111], [2409, -591], [3489, 249], [2889, 609], [2529, -231]] },
};
const FIRST = ['Danny', 'Rico', 'Vince', 'Marla', 'Tommy', 'Ray', 'Carl', 'Nico', 'Benny', 'Lou', 'Frankie', 'Ike', 'Gus', 'Teo', 'Wade', 'Della'];
const LAST = ['Kessler', 'Moreau', 'Pratt', 'Santangelo', 'Briggs', 'Okonjo', 'Varga', 'Dunphy', 'Lisle', 'Crane', 'Marlowe', 'Haskins', 'Quarles', 'Tate'];
const NICK = ['"Two Times"', '"The Mule"', '"Sugar"', '"Lefty"', '"Bones"', '"Deacon"', '"Slick"', '"Pigeon"'];

function makeBounties(board, day) {
  const B = BOUNTY[board];
  const r = mulberry32(day * 7919 + board.length * 131);
  const used = new Set();
  const out = [];
  for (let i = 0; i < 3; i++) {
    let s; do { s = Math.floor(r() * B.spots.length); } while (used.has(s)); used.add(s);
    const female = r() < 0.2;
    const name = `${female ? pick(r, ['Marla', 'Della', 'Rita', 'June']) : pick(r, FIRST)} ${r() < 0.35 ? pick(r, NICK) + ' ' : ''}${pick(r, LAST)}`;
    const reward = Math.round((B.reward[0] + r() * (B.reward[1] - B.reward[0])) / 10) * 10;
    out.push({ id: `${board}-${day}-${i}`, board, name, female, crime: pick(r, B.crimes), reward, outfit: pick(r, B.outfits), at: B.spots[s], crew: 1 + Math.floor(r() * 3), taken: false });
  }
  return out;
}

// ---------------------------------------------------------------------------
const JOURNAL_CSS = `
#ledger .tabs { display:flex; gap:6px; margin:6px 0 16px; }
#ledger .tab { font-family:'Oswald'; letter-spacing:.12em; text-transform:uppercase; font-size:13px; padding:6px 14px; border:1px solid rgba(255,255,255,.18); cursor:pointer; color:#ddd; }
#ledger .tab.on { border-color:#e8443a; color:#fff; background:rgba(232,68,58,.15); }
#ledger .mission { position:relative; padding:14px 16px; border:1px solid rgba(255,255,255,.12); background:rgba(255,255,255,.03); cursor:pointer; }
#ledger .mission:hover { border-color:rgba(232,68,58,.6); }
#ledger .mission.tracked { border-color:#e8443a; box-shadow:inset 3px 0 0 #e8443a; }
#ledger .mission h3 { margin:0 0 2px; font-family:'Oswald'; font-weight:500; letter-spacing:.04em; font-size:20px; }
#ledger .mission .act { font-family:'Oswald'; font-size:11px; letter-spacing:.25em; color:#e8443a; text-transform:uppercase; }
#ledger .mission .who { color:#aaa; font-size:13px; margin-bottom:6px; }
#ledger .mission p { margin:6px 0; font-size:14px; line-height:1.45; color:#d8d8d4; }
#ledger .mission .st { font-family:'Oswald'; font-size:12px; letter-spacing:.15em; text-transform:uppercase; color:#999; }
#ledger .mission .st b { color:#e8443a; font-weight:500; }
#ledger .mission ul { margin:6px 0 0 0; padding-left:18px; font-size:13px; color:#ccc; }
#ledger .mission li.done { text-decoration:line-through; color:#777; }
#ledger .mission .btn { margin-top:8px; }
#ledger .empty { color:#888; font-style:italic; padding:10px 0; }
#board { } #board .poster { display:flex; gap:14px; align-items:center; padding:12px 14px; border:1px solid rgba(255,255,255,.14); margin-bottom:10px; }
#board .poster.taken { opacity:.45; }
#board .poster .info { flex:1; } #board .poster h3 { margin:0; font-family:'Oswald'; font-weight:500; font-size:19px; }
#board .poster .rw { font-family:'Oswald'; color:#e8443a; font-size:22px; }
.giver { position:absolute; transform:translate(-50%,-100%); font-family:'Oswald'; font-weight:600; color:#ffd24a; font-size:22px; text-shadow:0 0 6px #000; }
`;

export class MissionSystem {
  constructor() {
    const st = document.createElement('style'); st.textContent = JOURNAL_CSS; document.head.appendChild(st);
    this.board = document.createElement('div'); this.board.id = 'board'; this.board.className = 'screen hidden';
    this.board.innerHTML = '<div class="sheet panel" style="width:min(640px,92vw)"><h2></h2><div class="sub">Accept one bounty at a time. Dead pays the posted reward; brought in alive (subdued and tagged) pays half again.</div><div class="list"></div><div style="text-align:right;margin-top:14px"><button class="btn" data-close>Close [Esc]</button></div></div>';
    document.body.appendChild(this.board);
    this.board.querySelector('[data-close]').addEventListener('click', () => G.hud.closePanels());

    this.state = {};   // id -> 'available' | 'active' | 'done' | 'failed' | undefined (locked)
    this.flags = {};   // story flags
    this.runs = [];    // active mission runtimes
    this.tracked = null;
    this.queue = [];   // radio calls waiting to play
    this.callT = 3;
    this.contractsSeen = new Set();
    this.trash = [];   // NPCs to remove once out of sight
    this.tab = 'story';
    this.day = -1;
    this.bounties = {};
    this.bountyRun = null;
    this.encounter = null;
    this.encT = 150 + Math.random() * 120;
    this.cast = {};
    G.landmarks = buildLandmarks(G.scene);
    this.boards = G.landmarks.boards;
    for (const k of Object.keys(CAST)) if (k !== 'eli') this.cast[k] = this.spawnNPC(CAST[k]);
    this.registerGivers();
    this.registerBoards();
  }

  // ---------- helpers ----------
  spawnNPC(def) {
    const d = { ...def };
    if (d.at) d.schedule = d.schedule || [S(0, d.at, 'stand')];
    const n = new NPC(d);
    if (d.at) { n.pos.set(d.at[0], 0, d.at[1]); n.pos.y = heightAt(n.pos.x, n.pos.z); }
    n.missionNPC = true;
    G.npcs.push(n);
    return n;
  }
  removeNPC(n) {
    G.scene.remove(n.root);
    const i = G.npcs.indexOf(n); if (i >= 0) G.npcs.splice(i, 1);
  }
  giverNpc(name) { return G.npcs.find((n) => n.name === name && !n.missionNPC) || G.npcs.find((n) => n.name === name); }
  dropItems(m) { for (const it of m.items) { const i = INTERACTABLES.indexOf(it); if (i >= 0) INTERACTABLES.splice(i, 1); } m.items.length = 0; }
  done(id) { return this.state[id] === 'done'; }
  def(id) { return MISSIONS.find((d) => d.id === id); }
  run(id) { return this.runs.find((r) => r.def.id === id); }

  // Queue a radio call (plays when the player isn't busy).
  call(graph, onEnd) { this.queue.push({ graph, onEnd }); }

  // ---------- givers & boards ----------
  registerGivers() {
    const sys = this;
    const byGiver = {};
    for (const d of MISSIONS) if (d.offer) (byGiver[d.giver] = byGiver[d.giver] || []).push(d);
    for (const [name, defs] of Object.entries(byGiver)) {
      INTERACTABLES.push({
        get pos() { return sys.giverNpc(name)?.pos || new THREE.Vector3(1e9, 0, 1e9); },
        radius: 3, prio: 1,
        offer() { return defs.find((d) => sys.state[d.id] === 'available'); },
        label() { const d = this.offer(); return d ? `Talk to ${name.split(' ')[0]} · ${d.title}` : null; },
        enabled() { const n = sys.giverNpc(name); return !!n && n.alive && !n.inside && n.state === 'routine' && G.heat === 0 && !!this.offer() && !sys.runs.some((r) => r.def.giver === name); },
        action() {
          const d = this.offer(), n = sys.giverNpc(name);
          n.busyLock = true;
          G.dialogue.run(d.offer(n)).then((res) => { n.busyLock = false; if (res === 'accept') sys.start(d.id); });
        },
      });
    }
  }
  registerBoards() {
    for (const [k, b] of Object.entries(this.boards)) {
      INTERACTABLES.push({ pos: b.pos.clone().setY(0), radius: 2.6, label: () => `Read the board · ${b.title}`, enabled: () => G.heat === 0, action: () => this.openBoard(k) });
    }
  }
  refreshBounties() {
    const day = G.sky?.day ?? 1;
    if (day === this.day) return;
    this.day = day;
    for (const k of Object.keys(this.boards)) {
      this.bounties[k] = makeBounties(k, day);
      if (this.bountyRun) for (const b of this.bounties[k]) if (b.id === this.bountyRun.b.id) b.taken = true;
      this.boards[k].draw(this.bounties[k]);
    }
  }
  openBoard(k) {
    this.refreshBounties();
    const el = this.board;
    el.querySelector('h2').textContent = this.boards[k].title;
    const list = el.querySelector('.list'); list.innerHTML = '';
    for (const b of this.bounties[k]) {
      const d = document.createElement('div'); d.className = 'poster' + (b.taken ? ' taken' : '');
      const where = k === 'sheriff' ? 'Ysidro County' : 'Port Meridian';
      d.innerHTML = `<div class="info"><h3>${b.name}</h3><div class="who">${b.crime} · last seen in ${where} · ${b.crew} known associate${b.crew > 1 ? 's' : ''}</div></div><div class="rw">$${b.reward}</div>`;
      if (!b.taken) {
        const btn = document.createElement('button'); btn.className = 'btn primary';
        btn.textContent = this.bountyRun ? 'One at a time' : 'Accept';
        btn.disabled = !!this.bountyRun;
        btn.addEventListener('click', () => { this.startBounty(b); G.hud.closePanels(); });
        d.appendChild(btn);
      }
      list.appendChild(d);
    }
    el.classList.remove('hidden');
    G.openPanel();
    G.audio?.ding?.();
  }

  // ---------- lifecycle ----------
  start(id, quiet, resume) {
    const def = this.def(id);
    if (!def || this.run(id)) return;
    this.state[id] = 'active';
    const m = this.makeRun(def);
    this.runs.push(m);
    def.scene?.(m);
    this.tracked = m;
    if (!quiet) G.hud.toast(def.kind === 'side' ? 'Job accepted' : def.kind === 'bounty' ? 'Bounty accepted' : `Act ${def.act}`, def.title);
    if (resume && def.steps[0]?.isRadio) m.step = 0; // a resumed mission skips its briefing
    this.enterStep(m);
  }
  makeRun(def) {
    const sys = this;
    const m = {
      def, step: -1, flags: {}, n: {}, items: [], opps: [], zones: [], spawned: [],
      npc(key, d) { const def2 = { ...d }; const n = sys.spawnNPC(def2); m.n[key] = n; m.spawned.push(n); return n; },
      zone(z) { ZONES.push(z); m.zones.push(z); },
      item(o) {
        const it = { pos: new THREE.Vector3(o.x, 0, o.z), radius: 2.2, label: () => o.label, enabled: () => !(o.once && it.used) && (!o.enabled || o.enabled()), action: () => { it.used = true; G.player.busy(1.2, 'kneel'); o.action(); } };
        m.items.push(it); INTERACTABLES.push(it);
      },
    };
    m.step = -1;
    return m;
  }
  enterStep(m) {
    const prev = m.def.steps[m.step];
    prev?.end?.(m);
    m.step++;
    while (m.step < m.def.steps.length && m.def.steps[m.step].skip?.(m)) m.step++;
    if (m.step >= m.def.steps.length) { this.finish(m); return; }
    const s = m.def.steps[m.step];
    s.start?.(m);
    if (this.tracked === m) this.syncWaypoint(true);
  }
  finish(m) {
    const def = m.def;
    this.dropItems(m);
    for (const z of m.zones) { const i = ZONES.indexOf(z); if (i >= 0) ZONES.splice(i, 1); }
    this.trash.push(...m.spawned.filter((n) => !Object.values(this.cast).includes(n)));
    this.runs.splice(this.runs.indexOf(m), 1);
    if (def.kind === 'bounty') { this.payBounty(m); return; }
    this.state[def.id] = 'done';
    def.onDone?.(m);
    const pay = def.payout ? def.payout(m) : def.pay || 0;
    if (pay) {
      if (def.kind === 'story' && def.act !== 'I' || def.id === 'highway') {
        const { rank, rows, pay: total } = rateRun(G.contracts.stats, pay);
        G.money += total;
        G.hud.showRating({ title: def.title }, rank, rows);
      } else { G.money += pay; G.hud.toast(def.title, `Job done. +$${pay}`); G.audio?.coins(); }
    }
    G.hud.banner(def.kind === 'side' ? 'Job Complete' : 'Mission Complete', def.title);
    if (def.outro) this.call(def.outro(m), () => def.after?.());
    else def.after?.();
    if (this.tracked === m) { this.tracked = this.runs[0] || null; this.syncWaypoint(true); }
    G.save();
  }

  startBounty(b) {
    b.taken = true;
    this.boards[b.board].draw(this.bounties[b.board]);
    const def = {
      id: 'bounty:' + b.id, kind: 'bounty', title: `Wanted: ${b.name}`, giver: BOUNTY[b.board].label, summary: `${b.crime}. Dead: $${b.reward}. Alive: $${Math.round(b.reward * 1.5)}.`, reward: `$${b.reward}`,
      steps: [
        goTo(b.at[0], b.at[1], 45, `Find ${b.name}`, b.name),
        eliminate((m) => [m.n.t], `Bring in ${b.name}, dead or alive`, { allowKO: true }),
        custom(null, (m) => m.n.t.dead || m.flags.tagged, {
          obj: (m) => (m.n.t.dead ? 'Collect your reward' : `Tag ${b.name} for pickup`),
          skip: (m) => m.n.t.dead,
          start(m) { const it = { get pos() { return m.n.t.pos; }, radius: 2.4, prio: 3, label: () => `Tag ${b.name} for pickup`, enabled: () => !m.flags.tagged && m.n.t.ko && !m.n.t.dead, action: () => { m.flags.tagged = true; G.player.busy(1.2, 'kneel'); } }; m.items.push(it); INTERACTABLES.push(it); },
          wp: (m) => ({ x: m.n.t.pos.x, z: m.n.t.pos.z, label: b.name }),
        }),
      ],
    };
    const m = this.makeRun(def);
    m.b = b;
    const [x, z] = b.at;
    m.npc('t', { name: b.name, outfit: b.outfit, female: b.female, role: 'gang', armed: true, hp: 120, at: [x, z], schedule: [S(0, [x, z], 'wander', { r: 10 })], lines: ['You lost? Keep walking.', 'Cops ain\'t been round in a week.'] });
    for (let i = 0; i < b.crew; i++) m.npc('c' + i, { name: 'Associate', outfit: b.board === 'sheriff' ? 'outlaw' : pick(Math.random, ['mechanic', 'security', 'worker']), role: 'gang', armed: true, hp: 100, at: [x + 4 + i * 3, z - 3], schedule: [S(0, [x + 3 + i * 3, z - 2], 'talk')] });
    this.runs.push(m); this.bountyRun = m; this.tracked = m;
    G.hud.toast('Bounty accepted', `${b.name}: ${b.crime}. Last seen ${dist2(G.player.pos, x, z) > 900 ? 'across the county' : 'nearby'}.`);
    this.enterStep(m);
  }
  payBounty(m) {
    const b = m.b, alive = !m.n.t.dead;
    const pay = alive ? Math.round(b.reward * 1.5) : b.reward;
    G.money += pay; G.audio?.coins();
    G.hud.banner('Bounty Collected', `${b.name} · $${pay}${alive ? ' (alive)' : ''}`);
    if (alive) this.trash.push(m.n.t);
    this.bountyRun = null;
    if (this.tracked === m) { this.tracked = this.runs[0] || null; this.syncWaypoint(true); }
  }

  // ---------- per frame ----------
  update(dt) {
    const P = G.player;
    this.refreshBounties();
    updateLandmarkLights(G.sky.nightF, P.pos.x, P.pos.z);
    // newly available / auto-start missions
    const fresh = [];
    for (const d of MISSIONS) {
      if (this.state[d.id]) continue;
      if (d.auto && d.auto(this)) this.start(d.id, true);
      else if (!d.auto && (!d.requires || d.requires(this))) {
        this.state[d.id] = 'available';
        if (d.kind === 'story') fresh.push(d.title);
      }
    }
    if (fresh.length && this.ready) G.hud.toast(fresh.length > 1 ? 'New dossiers' : 'New dossier', `${fresh.join(', ')}. Open the Journal [J] to begin.`);
    this.ready = true;
    // radio calls
    this.callT -= dt;
    if (this.queue.length && this.callT <= 0 && !G.dialogue.on && G.heat === 0 && !P.dead && !G.paused) {
      const c = this.queue.shift();
      G.audio?.ding?.();
      G.dialogue.run(c.graph, { radio: true }).then(() => c.onEnd?.());
      this.callT = 2;
    }
    // Act I: an Odette call after each valley contract
    const q = this.run('quiet');
    for (const c of CONTRACTS) {
      if (!G.contracts.done[c.id] || this.contractsSeen.has(c.id)) continue;
      this.contractsSeen.add(c.id);
      const n = this.contractsSeen.size;
      if (q && n < 4) this.call(conv([[ODETTE, TARGET_NOTE[c.id]], ...COUNT_NOTE[n]]));
    }
    // active missions
    for (const m of [...this.runs]) {
      runOpps(m, dt);
      const s = m.def.steps[m.step];
      if (s && s.update(m, dt)) this.enterStep(m);
    }
    if (!this.tracked && this.runs.length) this.tracked = this.runs[0];
    this.syncWaypoint(false, dt);
    this.updateEncounter(dt);
    // clean up finished mission NPCs once nobody can see them
    for (let i = this.trash.length - 1; i >= 0; i--) {
      const n = this.trash[i];
      if (n.pos.distanceTo(P.pos) > 190 && !n.carried) { this.removeNPC(n); this.trash.splice(i, 1); }
    }
  }
  syncWaypoint(force, dt = 0) {
    const m = this.tracked;
    this._wpT = (this._wpT || 0) - dt;
    if (!force && this._wpT > 0) return;
    this._wpT = 0.5;
    if (G.contracts.active && (!m || m.def.id === 'quiet')) return; // contract owns the waypoint
    if (!m) { if (force && G.hud.waypoint?.mission) G.hud.waypoint = null; return; }
    const s = m.def.steps[m.step];
    let wp = s ? (typeof s.wp === 'function' ? s.wp(m) : s.wp) : null;
    if (!wp && s?.wp === undefined && m.def.at && m.step >= 0) wp = { ...m.def.at, label: m.def.title };
    if (wp) G.hud.waypoint = { x: wp.x, z: wp.z, label: wp.label, mission: true };
    else if (G.hud.waypoint?.mission) G.hud.waypoint = null;
  }

  // Random trouble: someone being mugged near the player.
  updateEncounter(dt) {
    const P = G.player;
    const e = this.encounter;
    if (e) {
      const thugsDown = e.thugs.every((t) => !t.alive);
      if (!e.saved && thugsDown && e.victim.alive) {
        e.saved = true;
        const pay = 40 + Math.floor(Math.random() * 60);
        e.victim.state = 'routine'; e.victim.say(pick(Math.random, ['Thank you! Here, it\'s all I have on me.', 'You saved my life. Please, take this.', 'Oh my God. Thank you. Thank you.']), true);
        G.money += pay; G.hud.toast('Good Samaritan', `+$${pay}`); G.audio?.coins();
      }
      if (e.victim.pos.distanceTo(P.pos) > 230 || (e.saved && e.victim.pos.distanceTo(P.pos) > 80)) {
        this.trash.push(e.victim, ...e.thugs); this.encounter = null; this.encT = 200 + Math.random() * 200;
      } else if (!e.cried && e.victim.pos.distanceTo(P.pos) < 45 && !e.saved) { e.cried = true; e.victim.say(pick(Math.random, ['Somebody help me!', 'Please! Somebody!', 'Leave me alone!']), true); }
      return;
    }
    if (G.heat > 0 || G.dialogue.on || P.dead) return;
    this.encT -= dt;
    if (this.encT > 0) return;
    this.encT = 60;
    const a = P.yaw + (Math.random() - 0.5) * 1.2, d = 55 + Math.random() * 25;
    const x = P.pos.x + Math.sin(a) * d, z = P.pos.z + Math.cos(a) * d;
    if (waterDistAt(x, z) < 6 || query(x, z, 3, []).some((c) => c.t === 1) || ZONES.some((zn) => zn.rect ? x > zn.rect[0] && x < zn.rect[2] && z > zn.rect[1] && z < zn.rect[3] : false)) return;
    const city = x > 1500;
    const victim = this.spawnNPC({ name: Math.random() < 0.5 ? 'Passer-by' : 'Commuter', outfit: Math.random() < 0.5 ? 'lady' : 'citizen', female: Math.random() < 0.5, role: 'civ', at: [x, z], schedule: [S(0, [x, z], 'stand')] });
    victim.state = 'cower'; victim.stateT = -80;
    const thugs = [];
    const k = 1 + Math.floor(Math.random() * 2);
    for (let i = 0; i < k; i++) {
      const t = this.spawnNPC({ name: city ? 'Mugger' : 'Highwayman', outfit: city ? pick(Math.random, ['mechanic', 'worker', 'janitor']) : 'outlaw', role: 'gang', armed: true, hp: 90, at: [x + 2 + i * 1.5, z + 1.5], schedule: [S(0, [x + 1.6 + i * 1.2, z + 1.2], 'talk')], lines: ['Wallet. Phone. Now.', 'Don\'t make me ask twice.'] });
      thugs.push(t);
    }
    this.encounter = { victim, thugs, saved: false };
  }

  // ---------- HUD ----------
  objectives() {
    const m = this.tracked;
    if (G.contracts.active && (!m || m.def.id === 'quiet')) return { label: 'Contract', ...G.contracts.objectives() };
    if (!m) return { label: 'Free Roam', title: 'Nothing tracked', lines: [{ t: 'Open the Journal [J] to choose a job.' }] };
    const s = m.def.steps[m.step];
    const lines = [];
    const o = s && (typeof s.obj === 'function' ? s.obj(m) : s.obj);
    if (o && typeof o === 'string') lines.push({ t: o });
    if (s?.sub) lines.push(...s.sub(m));
    if (m.def.id === 'quiet' && s?.sub) lines.push({ t: 'Pick a contract in the Journal [J]' });
    for (const op of m.opps) if (!m.flags['fired_' + op.key] && op.target(m)?.alive) lines.push({ t: `Opportunity: ${op.label}`, done: !!m.flags['opp_' + op.key] });
    const label = m.def.kind === 'story' ? `Act ${m.def.act}` : m.def.kind === 'side' ? 'Job' : 'Bounty';
    return { label, title: m.def.title, lines };
  }
  // Markers over heads: targets, and "!" over people who have work for you.
  marks() {
    const out = [];
    for (const m of this.runs) for (const n of Object.values(m.n)) if (n?.mtarget && n.alive) out.push({ n, cls: 'tgt', text: 'TARGET' });
    for (const d of MISSIONS) {
      if (this.state[d.id] !== 'available' || !d.offer) continue;
      const n = this.giverNpc(d.giver);
      if (n && n.alive && !this.runs.some((r) => r.def.giver === d.giver)) out.push({ n, cls: 'giver', text: '!' });
    }
    return out;
  }

  // ---------- Journal ----------
  openJournal() {
    const root = document.querySelector('#ledger');
    const box = root.querySelector('.contracts');
    let tabs = root.querySelector('.tabs');
    if (!tabs) {
      tabs = document.createElement('div'); tabs.className = 'tabs';
      box.before(tabs);
      for (const [k, t] of [['story', 'Story'], ['side', 'Jobs'], ['bounty', 'Bounties'], ['done', 'Completed']]) {
        const b = document.createElement('div'); b.className = 'tab'; b.dataset.k = k; b.textContent = t;
        b.addEventListener('click', () => { this.tab = k; this.openJournal(); });
        tabs.appendChild(b);
      }
    }
    tabs.querySelectorAll('.tab').forEach((b) => b.classList.toggle('on', b.dataset.k === this.tab));
    box.innerHTML = '';
    const card = (d, st) => {
      const el = document.createElement('div');
      const m = this.run(d.id);
      el.className = 'mission' + (this.tracked && m === this.tracked ? ' tracked' : '');
      const status = st === 'active' ? (this.tracked === m ? '<b>Tracked</b>' : 'In progress · click to track') : st === 'available' ? (d.offer ? `Offered by ${d.giver}` : '<b>Ready</b> · click to begin') : st === 'done' ? 'Complete' : '';
      el.innerHTML = `<div class="act">${d.kind === 'story' ? 'Act ' + d.act : d.kind === 'side' ? 'Job' : 'Bounty'}</div><h3>${d.title}</h3><div class="who">${d.giver}${d.reward ? ' · ' + d.reward : ''}</div><p>${d.summary}</p><div class="st">${status}</div>`;
      if (m) {
        const s = d.steps[m.step], o = s && (typeof s.obj === 'function' ? s.obj(m) : s.obj);
        if (o && typeof o === 'string') el.insertAdjacentHTML('beforeend', `<ul><li>${o}</li></ul>`);
      }
      if (d.id === 'quiet' && st !== 'done') {
        const ul = document.createElement('ul');
        for (const c of CONTRACTS) {
          const li = document.createElement('li');
          const dn = G.contracts.done[c.id], act = G.contracts.active?.id === c.id;
          li.className = dn ? 'done' : '';
          li.innerHTML = `<b>${c.title}</b> · ${c.target}, ${c.place} · $${c.pay}${act ? ' · <b>ACTIVE</b>' : ''}<br><span style="color:#999">${c.brief}</span>`;
          li.style.margin = '6px 0'; li.style.cursor = dn ? 'default' : 'pointer';
          if (!dn) li.addEventListener('click', (e) => { e.stopPropagation(); G.contracts.activate(c.id); this.tracked = this.run('quiet'); this.openJournal(); });
          ul.appendChild(li);
        }
        el.appendChild(ul);
      }
      el.addEventListener('click', () => {
        if (m) { this.tracked = m; this.syncWaypoint(true); }
        else if (st === 'available' && !d.offer) { this.start(d.id); G.hud.closePanels(); return; }
        this.openJournal();
      });
      box.appendChild(el);
    };
    const show = (filter) => {
      let k = 0;
      for (const d of MISSIONS) { const st = this.state[d.id]; if (filter(d, st)) { card(d, st); k++; } }
      return k;
    };
    let k = 0;
    if (this.tab === 'story') k = show((d, st) => d.kind === 'story' && (st === 'active' || st === 'available'));
    else if (this.tab === 'side') k = show((d, st) => d.kind === 'side' && (st === 'active' || st === 'available'));
    else if (this.tab === 'done') k = show((d, st) => st === 'done');
    else if (this.tab === 'bounty') {
      if (this.bountyRun) { card(this.bountyRun.def, 'active'); k++; }
      const hint = document.createElement('div'); hint.className = 'empty';
      hint.textContent = "Bounty boards: Sheriff's Notices outside the Deadwater sheriff's office, PMPD Most Wanted outside the police department, and the no-questions board in the alley beside Club Velvet.";
      box.appendChild(hint); k++;
    }
    if (!k) box.innerHTML = `<div class="empty">${this.tab === 'side' ? 'No jobs yet. People with work for you are marked with a yellow ! nearby. Talk to them.' : 'Nothing here yet.'}</div>`;
    root.classList.remove('hidden');
  }

  // ---------- save / load ----------
  save() { return { state: this.state, flags: this.flags, seen: [...this.contractsSeen], tracked: this.tracked?.def.kind !== 'bounty' ? this.tracked?.def.id : null }; }
  load(d) {
    if (!d) { for (const c of CONTRACTS) if (G.contracts.done[c.id]) this.contractsSeen.add(c.id); return; }
    this.flags = d.flags || {};
    for (const id of d.seen || []) this.contractsSeen.add(id);
    for (const [id, st] of Object.entries(d.state || {})) {
      if (st !== 'active') this.state[id] = st;
    }
    for (const [id, st] of Object.entries(d.state || {})) if (st === 'active' && this.def(id)) this.start(id, true, true);
    if (d.tracked) this.tracked = this.run(d.tracked) || this.tracked;
  }
}
