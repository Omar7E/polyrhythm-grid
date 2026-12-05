import * as THREE from 'three';
import { heightAt } from './world/terrain.js';
import { PLATFORMS } from './world/settlements.js';

// Global game state shared across modules.
export const G = {
  scene: null, camera: null, renderer: null,
  player: null, horse: null, npcs: [], animals: [],
  hud: null, audio: null, fx: null, sky: null, contracts: null,
  money: 40, pelts: 0, poison: 0, tonics: 1,
  heat: 0, heatTimer: 0, lastSeenPos: new THREE.Vector3(),
  gameSpeed: 1, // game minutes per real second
  paused: true, started: false,
  t: 0,
};

export function groundAt(x, z, fromY = Infinity) {
  let h = heightAt(x, z);
  for (const p of PLATFORMS) {
    if (x >= p.x0 && x <= p.x1 && z >= p.z0 && z <= p.z1 && p.y > h && p.y <= fromY + 0.6) h = p.y;
  }
  return h;
}
export function isDeep(x, z) {
  if (heightAt(x, z) > -0.85) return false;
  for (const p of PLATFORMS) if (x >= p.x0 && x <= p.x1 && z >= p.z0 && z <= p.z1) return false;
  return true;
}
