import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { smoothstep, lerp, clamp, mulberry32 } from '../util.js';
import { terrainUniforms } from './terrain.js';

const tmpC = new THREE.Color();
function lerpColor(stops, v) {
  if (v <= stops[0][0]) return tmpC.setRGB(...stops[0][1]);
  for (let i = 0; i < stops.length - 1; i++) {
    const [a, ca] = stops[i], [b, cb] = stops[i + 1];
    if (v <= b) {
      const t = (v - a) / (b - a);
      return tmpC.setRGB(lerp(ca[0], cb[0], t), lerp(ca[1], cb[1], t), lerp(ca[2], cb[2], t));
    }
  }
  return tmpC.setRGB(...stops[stops.length - 1][1]);
}

const FOG_STOPS = [
  [-0.25, [0.012, 0.017, 0.032]],
  [-0.06, [0.07, 0.07, 0.11]],
  [0.02, [0.62, 0.38, 0.26]],
  [0.12, [0.86, 0.64, 0.44]],
  [0.3, [0.74, 0.74, 0.72]],
  [0.6, [0.62, 0.71, 0.8]],
];
const SUN_STOPS = [
  [-0.05, [1.0, 0.35, 0.15]],
  [0.06, [1.0, 0.5, 0.25]],
  [0.2, [1.0, 0.78, 0.55]],
  [0.5, [1.0, 0.95, 0.88]],
];
const HEMI_SKY = [
  [-0.2, [0.06, 0.09, 0.18]],
  [0.0, [0.45, 0.35, 0.42]],
  [0.2, [0.62, 0.7, 0.85]],
  [0.6, [0.55, 0.68, 0.92]],
];

export const G_TUNE = {};
export class SkySystem {
  constructor(renderer, scene) {
    this.renderer = renderer;
    this.scene = scene;
    this.time = 7.2; // hours
    this.day = 1;
    this.weather = 0; // 0 clear .. 1 storm (smoothed)
    this.weatherTarget = 0;
    this.weatherTimer = 0;
    this.lightningT = 0;
    this.flash = 0;
    this.onThunder = null;

    const sky = new Sky();
    sky.scale.setScalar(9000);
    this.sky = sky;
    const u = sky.material.uniforms;
    u.turbidity.value = 5; u.rayleigh.value = 1.6; u.mieCoefficient.value = 0.0028; u.mieDirectionalG.value = 0.86;
    u.cloudCoverage.value = 0.35; u.cloudDensity.value = 0.45; u.cloudScale.value = 0.00022; u.cloudSpeed.value = 0.00003;
    scene.add(sky);

    // Separate scene used to bake the environment map from the same sky material.
    this.envScene = new THREE.Scene();
    const envSky = new THREE.Mesh(sky.geometry, sky.material);
    envSky.scale.setScalar(100);
    this.envScene.add(envSky);
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envRT = null;
    this.envTimer = 999;

    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = true;
    const sh = this.sun.shadow;
    sh.mapSize.set(2048, 2048);
    sh.camera.near = 1; sh.camera.far = 600;
    const S = 75;
    sh.camera.left = -S; sh.camera.right = S; sh.camera.top = S; sh.camera.bottom = -S;
    sh.bias = -0.0004; sh.normalBias = 0.6; sh.radius = 2.5;
    scene.add(this.sun, this.sun.target);
    this.shadowSize = S;

    this.hemi = new THREE.HemisphereLight(0x9fb8d8, 0x5a4632, 0.6);
    scene.add(this.hemi);

    scene.fog = new THREE.FogExp2(0xaabbcc, 0.0016);

    // Stars
    const rnd = mulberry32(5);
    const sp = new Float32Array(3000 * 3), sc = new Float32Array(3000 * 3);
    for (let i = 0; i < 3000; i++) {
      const th = rnd() * Math.PI * 2, y = rnd() * 0.95 + 0.05;
      const r = Math.sqrt(1 - y * y);
      sp.set([Math.cos(th) * r * 4000, y * 4000, Math.sin(th) * r * 4000], i * 3);
      const b = 0.4 + rnd() * 0.6, warm = rnd();
      sc.set([b * (0.85 + warm * 0.15), b * 0.9, b * (1.0 - warm * 0.2)], i * 3);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    sg.setAttribute('color', new THREE.BufferAttribute(sc, 3));
    this.starMat = new THREE.PointsMaterial({ size: 2.2, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0, depthWrite: false, fog: false, blending: THREE.AdditiveBlending });
    this.stars = new THREE.Points(sg, this.starMat);
    this.stars.renderOrder = -1;
    this.stars.frustumCulled = false;
    scene.add(this.stars);

    // Moon
    const mc = document.createElement('canvas'); mc.width = mc.height = 128;
    const g = mc.getContext('2d');
    const grd = g.createRadialGradient(64, 64, 20, 64, 64, 64);
    grd.addColorStop(0, 'rgba(255,250,235,1)'); grd.addColorStop(0.42, 'rgba(240,236,220,1)'); grd.addColorStop(0.47, 'rgba(200,210,255,0.25)'); grd.addColorStop(1, 'rgba(120,140,255,0)');
    g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
    g.fillStyle = 'rgba(150,150,150,0.25)';
    [[50, 52, 9], [76, 70, 12], [60, 80, 6], [80, 46, 5]].forEach(([x, y, r]) => { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); });
    this.moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(mc), fog: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.moon.scale.setScalar(380);
    scene.add(this.moon);

    // Rain
    const RN = 7000;
    const rp = new Float32Array(RN * 6);
    this.rainSeed = new Float32Array(RN * 3);
    for (let i = 0; i < RN; i++) this.rainSeed.set([rnd() * 70 - 35, rnd() * 40, rnd() * 70 - 35], i * 3);
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(rp, 3));
    this.rain = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: 0xaab4c0, transparent: true, opacity: 0.0, depthWrite: false }));
    this.rain.frustumCulled = false;
    scene.add(this.rain);

    this.sunDir = new THREE.Vector3();
    this.lightDir = new THREE.Vector3();
    this.nightF = 0;
    this.sunEl = 0;
  }

  get hours() { return this.time; }
  clockString() {
    const h = Math.floor(this.time), m = Math.floor((this.time - h) * 60);
    const ap = h >= 12 ? 'PM' : 'AM';
    const hh = ((h + 11) % 12) + 1;
    return `${hh}:${String(m).padStart(2, '0')} ${ap}`;
  }

  setWeather(v) { this.weatherTarget = v; }

  update(dt, gameMinutes, camera, focus) {
    this.time += gameMinutes / 60;
    if (this.time >= 24) { this.time -= 24; this.day++; }

    // Weather drifts over time
    this.weatherTimer -= gameMinutes;
    if (this.weatherTimer <= 0) {
      this.weatherTimer = 180 + Math.random() * 360;
      const r = Math.random();
      this.weatherTarget = r < 0.55 ? 0 : r < 0.8 ? 0.45 : r < 0.93 ? 0.8 : 1;
    }
    this.weather = lerp(this.weather, this.weatherTarget, 1 - Math.exp(-dt * 0.08));
    const w = this.weather;
    const rainAmt = smoothstep(0.55, 0.9, w);

    // Sun path: rises in the east (+x), sets in the west, arcs through the south (-z... north of valley is -z)
    const t = (this.time - 6) / 12; // 0 at sunrise, 1 at sunset
    const el = Math.sin(t * Math.PI) * 1.05 - 0.05;
    const az = Math.PI * t; // +x -> -x
    const sinEl = Math.sin(clamp(el, -1.2, 1.2));
    this.sunEl = sinEl;
    this.sunDir.set(Math.cos(az) * Math.cos(el), sinEl, Math.sin(az) * Math.cos(el) * 0.55 + 0.25).normalize();
    const moonDir = new THREE.Vector3(-this.sunDir.x, Math.abs(this.sunDir.y) * 0.8 + 0.25, -this.sunDir.z + 0.3).normalize();
    const u = this.sky.material.uniforms;
    u.sunPosition.value.copy(this.sunDir);
    u.time.value += dt;
    u.turbidity.value = lerp(4.5, 12, w);
    u.rayleigh.value = lerp(1.4, 3.2, smoothstep(0.35, 0.0, sinEl)) * lerp(1, 0.4, w);
    u.cloudCoverage.value = lerp(0.32, 0.95, w);
    u.cloudDensity.value = lerp(0.45, 0.85, w);

    const dayF = smoothstep(-0.12, 0.12, sinEl);
    this.nightF = 1 - smoothstep(-0.2, 0.05, sinEl);
    this.starMat.opacity = this.nightF * (1 - w * 0.9);
    this.moon.material.opacity = smoothstep(-0.02, -0.25, sinEl) * (1 - w * 0.8) * 0.9;

    // Directional light follows sun during day, moon at night
    const useSun = sinEl > -0.04;
    this.lightDir.copy(useSun ? this.sunDir : moonDir);
    const sunI = smoothstep(-0.04, 0.2, sinEl) * 3.4 * lerp(1, 0.25, w);
    const moonI = smoothstep(-0.04, -0.2, sinEl) * 0.8 * lerp(1, 0.3, w);
    this.sun.intensity = useSun ? sunI : moonI;
    if (useSun) this.sun.color.copy(lerpColor(SUN_STOPS, sinEl));
    else this.sun.color.setRGB(0.55, 0.66, 1.0);

    this.hemi.color.copy(lerpColor(HEMI_SKY, sinEl)).lerp(tmpC.setRGB(0.5, 0.52, 0.55), w * 0.6);
    this.hemi.groundColor.setRGB(0.32, 0.24, 0.16).multiplyScalar(lerp(0.12, 1, dayF));
    this.hemi.intensity = lerp(0.55, 0.7, dayF) + this.flash * 4;
    this.scene.environmentIntensity = (G_TUNE.env ?? 0.14) * lerp(0.3, 1, dayF) * lerp(1, 0.75, w) + this.flash;

    const fog = lerpColor(FOG_STOPS, sinEl);
    const grey = lerp(0.03, 0.55, dayF);
    fog.lerp(tmpC.setRGB(grey, grey * 1.03, grey * 1.08), w * 0.7);
    this.scene.fog.color.copy(fog);
    this.scene.fog.density = lerp(0.00115, 0.0038, w) + (1 - dayF) * 0.0006 + smoothstep(0.15, 0.0, Math.abs(this.time - 6.3) / 5) * 0.0012;

    // Shadow camera follows focus, snapped to texel grid to avoid shimmer
    const sh = this.sun.shadow;
    const texel = (this.shadowSize * 2) / sh.mapSize.x;
    const fx = Math.round(focus.x / texel) * texel, fz = Math.round(focus.z / texel) * texel;
    this.sun.target.position.set(fx, focus.y, fz);
    this.sun.position.copy(this.sun.target.position).addScaledVector(this.lightDir, 300);
    this.sun.castShadow = this.sun.intensity > 0.05;

    this.stars.position.copy(camera.position);
    this.stars.rotation.y = this.time / 24 * Math.PI * 2 * 0.2;
    this.moon.position.copy(camera.position).addScaledVector(moonDir, 3800);
    this.sky.position.copy(camera.position);

    // Rain
    this.rain.material.opacity = rainAmt * 0.45;
    this.rain.visible = rainAmt > 0.01;
    terrainUniforms.uWet.value = lerp(terrainUniforms.uWet.value, rainAmt, 1 - Math.exp(-dt * 0.05));
    if (this.rain.visible) {
      const p = this.rain.geometry.attributes.position.array;
      const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z;
      const seed = this.rainSeed;
      const tt = performance.now() * 0.001;
      for (let i = 0; i < seed.length / 3; i++) {
        const sx = seed[i * 3], sz = seed[i * 3 + 2];
        const y = ((seed[i * 3 + 1] - tt * 22) % 40 + 40) % 40 - 15;
        const x = cx + ((((sx - cx) % 70) + 105) % 70) - 35;
        const z = cz + ((((sz - cz) % 70) + 105) % 70) - 35;
        p[i * 6] = x; p[i * 6 + 1] = cy + y; p[i * 6 + 2] = z;
        p[i * 6 + 3] = x - 0.15; p[i * 6 + 4] = cy + y - 0.7; p[i * 6 + 5] = z - 0.08;
      }
      this.rain.geometry.attributes.position.needsUpdate = true;
    }

    // Lightning in storms
    this.flash = Math.max(0, this.flash - dt * 3.5);
    if (w > 0.85) {
      this.lightningT -= dt;
      if (this.lightningT <= 0) {
        this.lightningT = 6 + Math.random() * 14;
        this.flash = 0.9;
        if (this.onThunder) setTimeout(() => this.onThunder(), 400 + Math.random() * 2000);
      }
    }

    // Re-bake environment light periodically
    this.envTimer += dt;
    if (this.envTimer > 1.5) {
      this.envTimer = 0;
      const old = this.envRT;
      const prevVis = this.stars.visible;
      this.envRT = this.pmrem.fromScene(this.envScene, 0, 0.1, 1000);
      this.scene.environment = this.envRT.texture;
      if (old) old.dispose();
      this.stars.visible = prevVis;
    }
  }
}
