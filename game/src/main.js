import * as THREE from 'three';
import { G } from './state.js';
import { buildField, buildTerrainMesh, buildWater, heightAt, waterDistAt, terrainUniforms } from './world/terrain.js';
import { SkySystem, G_TUNE } from './world/sky.js';
import { buildVegetation, GrassField, windUniforms } from './world/vegetation.js';
import { makeMaterials, buildSettlements, updateSettlementLights, DYNAMIC, INTERACTABLES } from './world/settlements.js';
import { PLACES, zoneAt } from './world/layout.js';
import { spawnPopulation } from './actors/npc.js';
import { loadCharacterModels, Humanoid } from './actors/character.js';
import { Speech } from './speech.js';
import { WorldStreamer } from './world/streaming.js';
import { buildCityGround, buildHighway, cityUniforms } from './world/city.js';
import { spawnWildlife, Horse } from './actors/animals.js';
import { Player } from './actors/player.js';
import { ContractSystem } from './contracts.js';
import { Dialogue } from './story/dialogue.js';
import { MissionSystem } from './story/missions.js';
import { VehicleSystem, Pedestrians } from './world/vehicles.js';
import { HUD } from './hud.js';
import { AudioEngine } from './audio.js';
import { FX } from './fx.js';
import { Input } from './input.js';
import { createPost } from './render/post.js';

const $ = (s) => document.querySelector(s);
// Storage can be unavailable (private mode, sandboxed embeds): never let it break the game.
const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
  del(k) { try { localStorage.removeItem(k); } catch (e) {} },
};
const params = new URLSearchParams(location.search);
const QUALITY = {
  low: { pr: 0.75, shadow: 1024, grass: 0.45, bloom: false },
  med: { pr: 1, shadow: 2048, grass: 0.75, bloom: true },
  high: { pr: Math.min(devicePixelRatio, 1.5), shadow: 4096, grass: 1, bloom: true },
};
let quality = params.get('q') || store.get('pl_quality') || 'med';

const loadBar = $('#loading .bar i'), loadMsg = $('#loadmsg');
const step = async (p, msg) => { loadBar.style.width = `${p * 100}%`; loadMsg.textContent = msg; await new Promise((r) => setTimeout(r, 16)); };

// ---------- renderer ----------
const canvas = $('#gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: params.has('shot') });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, 6000);
G.scene = scene; G.camera = camera; G.renderer = renderer; G.dynamic = [];

async function loadTextures() {
  const loader = new THREE.TextureLoader();
  const names = ['grass', 'dirt', 'rock', 'meadow', 'siding', 'planks', 'bark'];
  const tex = {};
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const jobs = [];
  for (const n of names) for (const k of ['c', 'n', 'r']) {
    jobs.push(loader.loadAsync(`tex/${n}_${k}.jpg`).then((t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso;
      if (k === 'c') t.colorSpace = THREE.SRGBColorSpace;
      tex[`${n}_${k}`] = t;
    }).catch(() => { tex[`${n}_${k}`] = null; }));
  }
  let done = 0;
  for (const j of jobs) j.then(() => { done++; loadBar.style.width = `${10 + (done / jobs.length) * 25}%`; });
  await Promise.all(jobs);
  return tex;
}

let post, grass, input, M;

async function boot() {
  await step(0.05, 'Loading textures…');
  const tex = await loadTextures();
  await step(0.38, 'Raising the mountains…');
  buildField();
  scene.add(buildTerrainMesh(tex));
  const water = buildWater(); scene.add(water); G.water = water;
  await step(0.44, 'Laying Highway 9 and raising Port Meridian…');
  G.world = new WorldStreamer(scene);
  scene.add(buildCityGround(), buildHighway());
  G.world.prime(PLACES.camp.x, PLACES.camp.z);
  await step(0.5, 'Painting the sky…');
  G.sky = new SkySystem(renderer, scene);
  await step(0.58, 'Planting forests…');
  buildVegetation(scene, tex);
  grass = new GrassField(scene, tex);
  await step(0.7, 'Building Deadwater…');
  M = makeMaterials(tex);
  buildSettlements(scene, M);
  await step(0.8, 'Casting the townsfolk…');
  try { await loadCharacterModels('models/'); } catch (e) { console.warn('character models failed, using procedural bodies', e); }
  G.fx = new FX(scene);
  G.hud = null;
  spawnPopulation();
  spawnWildlife();
  G.player = new Player();
  const c = PLACES.camp;
  G.horse = new Horse(c.x - 4, c.z + 7);
  G.contracts = new ContractSystem();
  await step(0.9, 'Writing the story…');
  G.dialogue = new Dialogue();
  G.missions = new MissionSystem();
  G.vehicles = new VehicleSystem();
  G.peds = new Pedestrians(10);
  G.hud = new HUD();
  G.audio = new AudioEngine();
  G.speech = new Speech();
  post = createPost(renderer, scene, camera);
  G.post = post;
  registerInteractables();
  input = new Input(canvas);
  G.input = input;
  applyQuality(quality);
  onResize();
  load();
  // warm up: compile shaders with a first frame
  G.sky.update(0.016, 0, camera, G.player.pos);
  titleCam(0);
  renderer.compile(scene, camera);
  await step(1, 'Ready.');
  $('#loading').classList.add('hidden');
  $('.menu').classList.remove('hidden');
  $('.quality').classList.remove('hidden');
  $('#bContinue').textContent = store.get('pl_save') ? 'Continue' : 'Begin';
  markQuality();
  requestAnimationFrame(frame);
  setTimeout(() => fadeTo(0), 100);
  if (params.has('play')) startGame();
}

function markQuality() { document.querySelectorAll('[data-q]').forEach((b) => b.classList.toggle('primary', b.dataset.q === quality)); }
function applyQuality(q) {
  quality = q; store.set('pl_quality', q);
  const Q = QUALITY[q];
  G.sky.sun.shadow.mapSize.set(Q.shadow, Q.shadow);
  if (G.sky.sun.shadow.map) { G.sky.sun.shadow.map.dispose(); G.sky.sun.shadow.map = null; }
  grass.density = Q.grass;
  post.bloom.enabled = Q.bloom;
  onResize();
}
function onResize() {
  const pr = QUALITY[quality].pr;
  renderer.setPixelRatio(pr);
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  post?.setSize(innerWidth, innerHeight, pr);
}
addEventListener('resize', onResize);

// ---------- systems glue ----------
G.raiseHeat = (lvl, by) => {
  const prev = G.heat;
  G.heat = Math.max(G.heat, lvl); G.heatTimer = 0;
  G.lastSeenPos.copy(G.player.pos);
  if (G.heat > prev) { G.audio?.stinger('alert'); if (prev === 0) G.hud?.toast('Hostile', `${by?.name || 'Someone'} is after you. Break line of sight and lie low.`); }
};
G.noise = (pos, radius, kind) => {
  for (const n of G.npcs) if (n.alive && !n.inside && n.pos.distanceTo(pos) < radius) n.hearNoise(pos, kind);
  if (kind === 'gunshot') for (const a of G.animals) if (a.startFlee && a.pos.distanceTo(pos) < 160) a.startFlee(pos);
};
G.openPanel = () => { G.paused = true; input?.unlock(); };
G.closePanel = () => { if (G.started) { G.paused = false; input.lock(); } };
G.save = () => {
  const P = G.player;
  const data = { money: G.money, pelts: G.pelts, poison: G.poison, tonics: G.tonics, done: G.contracts.done, missions: G.missions.save(), time: G.sky.time, day: G.sky.day, reserve: P.reserve, disguise: P.disguise, pos: [P.pos.x, P.pos.z] };
  store.set('pl_save', JSON.stringify(data));
  G.hud?.toast('Journal', 'Progress saved.');
};
function load() {
  try {
    const d = JSON.parse(store.get('pl_save') || 'null');
    if (!d) return false;
    Object.assign(G, { money: d.money, pelts: d.pelts, poison: d.poison, tonics: d.tonics });
    G.contracts.done = d.done || {};
    for (const id of Object.keys(G.contracts.done)) { const n = G.contracts.targetNPC(id); if (n) { n.hp = 0; n.state = 'dead'; n.root.visible = false; n.inside = true; } }
    G.sky.time = d.time; G.sky.day = d.day; G.player.reserve = d.reserve;
    if (d.disguise && d.disguise !== 'drifter') G.player.setDisguise(d.disguise);
    G.missions.load(d.missions);
    return true;
  } catch (e) { console.warn('save load failed', e); return false; }
}
function newGame() { store.del('pl_save'); location.reload(); }

G.respawn = () => {
  fadeTo(1, () => {
    const P = G.player, c = PLACES.camp;
    if (P.driving) P.exitCar(true);
    P.dead = false; P.hp = 100; P.h.lieTarget = 0; P.h.lie = 0; P.compromised = false;
    P.pos.set(c.x + 3, heightAt(c.x + 3, c.z + 4), c.z + 4);
    G.heat = 0; G.money = Math.max(0, G.money * 0.85);
    for (const n of G.npcs) if (n.alive && (n.state === 'combat' || n.state === 'search')) { n.state = 'routine'; n.sus = 0; }
    G.sky.time = (G.sky.time + 6) % 24;
    G.hud.toast('Drifter\'s Camp', 'You wake by the fire, lighter in the pocket.');
    setTimeout(() => fadeTo(0), 400);
  });
};

function fadeTo(v, cb) {
  const el = $('#fade'); el.style.opacity = v;
  if (cb) setTimeout(cb, 700);
}

function registerInteractables() {
  for (const n of G.npcs) {
    if (!n.shop) continue;
    INTERACTABLES.push({
      get pos() { return n.pos; }, radius: 2.6,
      label: () => `Trade with ${n.name}`,
      enabled: () => n.alive && n.state === 'routine' && !n.inside && G.heat === 0,
      action: () => { n.say(n.shop === 'doctor' ? 'Ailin\'? Or after somethin\' stronger?' : 'What can I do for you, stranger?', true); G.hud.openShop(n.shop); G.openPanel(); },
    });
  }
  const c = PLACES.camp;
  INTERACTABLES.push({
    pos: new THREE.Vector3(c.x, 0, c.z), radius: 3,
    label: () => (G.heat ? null : 'Rest by the fire (save, wait until morning)'),
    action: () => rest(),
  });
}
function rest() {
  if (G.heat) return;
  fadeTo(1, () => {
    const t = G.sky.time;
    const target = t < 6 ? 6.5 : t < 17 ? 18 : 30.5;
    G.sky.time = target % 24; if (target >= 24) G.sky.day++;
    G.player.hp = 100;
    G.save();
    setTimeout(() => fadeTo(0), 500);
  });
}

// ---------- menus ----------
function startGame() {
  G.audio.init();
  $('#title').classList.add('hidden');
  G.hud.show(true);
  G.started = true; G.paused = false;
  input.enabled = true;
  input.lock();
  if (!store.get('pl_save')) {
    setTimeout(() => G.hud.banner('Pale Ledger', 'Ysidro County · Present Day'), 600);
    setTimeout(() => G.hud.toast('Juniper', 'Your horse waits by camp. [E] to mount, [H] to whistle.'), 30000);
  }
}
$('#bContinue').onclick = startGame;
$('#bNew').onclick = newGame;
$('#bControls').onclick = () => $('#controls').classList.toggle('hidden');
document.querySelectorAll('[data-q]').forEach((b) => (b.onclick = () => { applyQuality(b.dataset.q); markQuality(); }));
$('#bResume').onclick = () => G.hud.closePanels();
$('#bSave').onclick = () => G.save();
$('#bRest').onclick = () => { G.hud.closePanels(); rest(); };
canvas.addEventListener('click', () => { if (G.started && !G.paused && !input.locked) input.lock(); });

function togglePanel(id, open) {
  const el = $(id);
  if (!el.classList.contains('hidden')) { G.hud.closePanels(); return; }
  if (G.hud.anyPanel()) G.hud.closePanels();
  open(); G.openPanel();
}
addEventListener('keydown', (e) => {
  if (!G.started) return;
  if (e.code === 'Tab') e.preventDefault();
  if (e.code === 'KeyN' && G.started) { const on = G.speech.toggle(); G.hud.toast('Voices', on ? 'Spoken dialogue on' : 'Spoken dialogue off (subtitles only)'); }
  if (e.code === 'KeyJ') togglePanel('#ledger', () => G.hud.openLedger());
  else if (e.code === 'KeyM') togglePanel('#map', () => G.hud.openMap());
  else if (e.code === 'Escape' || e.code === 'KeyP') {
    if (G.hud.anyPanel()) G.hud.closePanels();
    else if (e.code === 'KeyP') togglePanel('#pause', () => {});
  }
});
// Esc exits pointer lock in browsers; treat losing lock as a pause.
document.addEventListener('pointerlockchange', () => {
  if (!document.pointerLockElement && G.started && !G.paused && !G.player.dead && !G.inDialogue && !params.has('shot')) { $('#pause').classList.remove('hidden'); G.paused = true; }
});

// ---------- title camera ----------
function titleCam(t) {
  const a = t * 0.02 + 0.6;
  const cx = PLACES.deadwater.x + Math.sin(a) * 190, cz = PLACES.deadwater.z + Math.cos(a) * 190;
  camera.position.set(cx, heightAt(cx, cz) + 38, cz);
  camera.lookAt(PLACES.deadwater.x, 6, PLACES.deadwater.z);
}

// ---------- main loop ----------
let last = performance.now(), titleT = 0, envT = 0, heatSeen = 0;
const focus = new THREE.Vector3();
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (params.has('shot')) dt = 1 / 30;
  G.t += dt;
  const P = G.player;
  const playing = G.started && !G.paused;
  let gameMin = 0;
  if (playing) {
    const fast = input.down('KeyT') && G.heat === 0 && !P.mounted;
    gameMin = dt * (fast ? 30 : 1) * (G.gameSpeed || 1);
    if (fast) G.hud.el.hint.classList.add('hidden');
  }
  const hour = G.sky.time;
  // simulation
  if (playing) {
    if (G.inDialogue) { P.h.speed = 0; P.h.aim = 0; P.h.update(dt); P.root.position.copy(P.pos); P.root.rotation.set(0, P.yaw, 0); P.prompts = []; }
    else P.update(dt, input);
    G.world.update(P.pos.x, P.pos.z, dt, G.sky.nightF);
    cityUniforms.uNight.value = G.sky.nightF;
    G.horse.update(dt, input, P.mounted === G.horse ? P : null);
    G.vehicles.update(dt);
    G.peds.update(dt);
    const hourFast = gameMin / dt > 5;
    const ndt = hourFast ? dt * 3 : dt;
    for (const n of G.npcs) n.update(ndt, hour);
    for (const a of G.animals) a.update(dt);
    for (const b of G.birds) b.update(dt);
    G.contracts.update(dt, hour);
    G.missions.update(dt);
    updateHeat(dt);
  } else if (!G.started) {
    titleT += dt; titleCam(titleT);
    for (const n of G.npcs) if (n.dist === undefined || n.pos.distanceTo(camera.position) < 400) n.update(dt, hour);
    for (const b of G.birds) b.update(dt);
    gameMin = dt * 0.5;
  }
  G.dialogue.update(dt);
  for (let i = G.dynamic.length - 1; i >= 0; i--) if (G.dynamic[i].update(dt) === false) G.dynamic.splice(i, 1);
  for (const d of DYNAMIC) d.update(dt, G.t, windUniforms.uWind.value);
  G.fx.update(dt);

  // world
  focus.copy(G.started ? P.pos : new THREE.Vector3(PLACES.deadwater.x, 0, PLACES.deadwater.z));
  G.sky.update(dt, gameMin, camera, focus);
  windUniforms.uTime.value = G.t;
  windUniforms.uWind.value = 0.5 + G.sky.weather * 1.4;
  G.water.userData.update?.(G.t);
  grass.update(G.started ? P.pos : camera.position);
  envT += dt;
  if (envT > 0.25) { envT = 0; updateSettlementLights(M, G.sky.nightF, G.t); }

  // audio + hud
  if (G.started) {
    const z = zoneAt(P.pos.x, P.pos.z);
    const tension = G.heat > 0 ? 1 : G.npcs.some((n) => n.alive && n.dist < 30 && n.sus > 0.5) ? 0.5 : 0;
    G.audio.update(dt, { wind: windUniforms.uWind.value, altitude: P.pos.y, paused: G.paused, rain: G.sky.weather > 0.55 ? (G.sky.weather - 0.55) / 0.45 : 0, waterDist: waterDistAt(P.pos.x, P.pos.z), night: G.sky.nightF > 0.5, indoorsTown: !!z, tension });
    G.hud.update(dt);
  }
  post.render(dt);
  input?.endFrame();
}

function updateHeat(dt) {
  if (G.heat <= 0) return;
  const P = G.player;
  const seen = G.npcs.some((n) => n.alive && n.state === 'combat' && n.canSee);
  if (seen) { G.heatTimer = 0; G.lastSeenPos.copy(P.pos); heatSeen = 1; }
  else G.heatTimer += dt;
  const far = P.pos.distanceTo(G.lastSeenPos) > 90;
  if (G.heatTimer > (far ? 12 : 30)) {
    G.heat = 0; G.heatTimer = 0; P.compromised = false;
    for (const n of G.npcs) if (n.alive && (n.state === 'combat' || n.state === 'search')) { n.state = 'routine'; n.sus = 0; n.path = []; }
    G.hud.toast('Lost them', 'The trail has gone cold. You are no longer hunted.');
  }
}

// debug hook for automated screenshots
window.__pl = { G, startGame, applyQuality, THREE, TUNE: G_TUNE, Humanoid, store };

boot().catch((e) => { console.error(e); loadMsg.textContent = 'Error: ' + e.message; });
