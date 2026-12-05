import * as THREE from 'three';

function radialTex(inner, outer) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, inner); gr.addColorStop(1, outer);
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export class FX {
  constructor(scene) {
    this.scene = scene;
    this.parts = [];
    this.flashTex = radialTex('rgba(255,230,180,1)', 'rgba(255,140,40,0)');
    this.smokeTex = radialTex('rgba(200,195,185,0.55)', 'rgba(200,195,185,0)');
    this.bloodTex = radialTex('rgba(110,8,4,0.95)', 'rgba(80,0,0,0)');
    this.dustTex = radialTex('rgba(170,140,100,0.7)', 'rgba(170,140,100,0)');
    this.flashLight = new THREE.PointLight(0xffb060, 0, 14, 2);
    scene.add(this.flashLight);
    this.flashT = 0;
    this.tracers = [];
    this.tracerMat = new THREE.LineBasicMaterial({ color: 0xffe0a0, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending });
  }
  sprite(tex, pos, size, life, vel, opts = {}) {
    const m = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending: opts.add ? THREE.AdditiveBlending : THREE.NormalBlending, color: opts.color ?? 0xffffff });
    const s = new THREE.Sprite(m);
    s.position.copy(pos); s.scale.setScalar(size);
    this.scene.add(s);
    this.parts.push({ s, life, max: life, vel: vel.clone(), grow: opts.grow ?? 1, size, grav: opts.grav ?? 0 });
  }
  muzzle(pos, dir) {
    this.sprite(this.flashTex, pos.clone().addScaledVector(dir, 0.15), 0.7, 0.06, new THREE.Vector3(), { add: true });
    for (let i = 0; i < 3; i++) this.sprite(this.smokeTex, pos.clone().addScaledVector(dir, 0.3), 0.3, 1.2 + Math.random(), dir.clone().multiplyScalar(0.8).add(new THREE.Vector3(0, 0.4, 0)), { grow: 3 });
    this.flashLight.position.copy(pos);
    this.flashLight.intensity = 30;
    this.flashT = 0.05;
  }
  tracer(a, b) {
    const g = new THREE.BufferGeometry().setFromPoints([a, b]);
    const l = new THREE.Line(g, this.tracerMat.clone());
    this.scene.add(l);
    this.tracers.push({ l, life: 0.06 });
  }
  blood(pos, dir) {
    for (let i = 0; i < 8; i++) {
      const v = dir.clone().multiplyScalar(1 + Math.random() * 2).add(new THREE.Vector3((Math.random() - 0.5) * 1.5, Math.random() * 1.5, (Math.random() - 0.5) * 1.5));
      this.sprite(this.bloodTex, pos, 0.18 + Math.random() * 0.2, 0.5 + Math.random() * 0.4, v, { grav: 9, grow: 1.5 });
    }
  }
  dust(pos, n = 5, size = 0.4) {
    for (let i = 0; i < n; i++) this.sprite(this.dustTex, pos, size, 0.8 + Math.random() * 0.8, new THREE.Vector3((Math.random() - 0.5) * 1.2, Math.random() * 1.2, (Math.random() - 0.5) * 1.2), { grow: 2.5 });
  }
  explosion(pos) {
    for (let i = 0; i < 16; i++) this.sprite(this.flashTex, pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 2, Math.random() * 2, (Math.random() - 0.5) * 2)), 2 + Math.random() * 2, 0.4 + Math.random() * 0.3, new THREE.Vector3((Math.random() - 0.5) * 8, Math.random() * 8, (Math.random() - 0.5) * 8), { add: true, grow: 2 });
    for (let i = 0; i < 24; i++) this.sprite(this.smokeTex, pos.clone().add(new THREE.Vector3(0, 1, 0)), 1.5, 3 + Math.random() * 3, new THREE.Vector3((Math.random() - 0.5) * 5, 2 + Math.random() * 5, (Math.random() - 0.5) * 5), { grow: 5, color: 0x605850 });
    this.flashLight.position.copy(pos).y += 2;
    this.flashLight.intensity = 400; this.flashLight.distance = 60;
    this.flashT = 0.35;
  }
  update(dt) {
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i];
      p.life -= dt;
      if (p.life <= 0) { this.scene.remove(p.s); p.s.material.dispose(); this.parts.splice(i, 1); continue; }
      p.vel.y -= p.grav * dt;
      p.s.position.addScaledVector(p.vel, dt);
      p.vel.multiplyScalar(1 - dt * 1.2);
      const k = 1 - p.life / p.max;
      p.s.scale.setScalar(p.size * (1 + (p.grow - 1) * k));
      p.s.material.opacity = 1 - k;
    }
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i]; t.life -= dt;
      if (t.life <= 0) { this.scene.remove(t.l); t.l.geometry.dispose(); this.tracers.splice(i, 1); }
    }
    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) { this.flashLight.intensity = 0; this.flashLight.distance = 14; } }
  }
}
