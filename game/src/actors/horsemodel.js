// Galloping horse from a morph-target animated mesh (three.js "ro.me" horse),
// with a modern saddle and bridle. Same surface as the procedural Quadruped
// used by Horse: root, speed, headDown, update(dt), saddleY, bodyG, T.
import * as THREE from 'three';
import { assets } from './character.js';
import { clamp, damp } from '../util.js';

export const horseModelReady = () => !!assets.horse;

export class HorseModel {
  constructor(opts = {}) {
    const H = assets.horse;
    this.root = new THREE.Group();
    this.speed = 0; this.headDown = 0; this.lie = 0; this.lieTarget = 0;
    this.T = { height: 0 };
    this.bodyG = new THREE.Object3D();
    const mesh = H.scene.getObjectByProperty('isMesh', true).clone();
    mesh.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0, color: opts.tint ?? 0x8a6a52 });
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.morphTargetInfluences = mesh.morphTargetInfluences.slice();
    mesh.position.set(0, 0, 0); mesh.rotation.set(0, 0, 0); mesh.scale.set(1, 1, 1);
    // measure the base pose only (the morph targets inflate computeBoundingBox)
    const pa = mesh.geometry.attributes.position, bb = new THREE.Box3(), v = new THREE.Vector3();
    for (let i = 0; i < pa.count; i++) bb.expandByPoint(v.fromBufferAttribute(pa, i));
    const size = bb.getSize(new THREE.Vector3());
    mesh.frustumCulled = false;
    const holder = new THREE.Group();
    holder.add(mesh);
    // the source faces +Z when it is longer along Z; scale to a 2.3 m nose-to-tail length
    const long = Math.max(size.x, size.z);
    const s = 2.35 / long;
    holder.scale.setScalar(s);
    if (size.x > size.z) holder.rotation.y = -Math.PI / 2;
    holder.position.y = -bb.min.y * s;
    this.root.add(holder);
    this.height = size.y * s;
    this.saddleY = this.height * 0.66 + 0.25;
    // saddle, blanket, bridle
    const leather = new THREE.MeshStandardMaterial({ color: 0x2a1a12, roughness: 0.55 });
    const blanket = new THREE.MeshStandardMaterial({ color: 0x1e2a3a, roughness: 0.9 });
    const sad = new THREE.Group();
    const seat = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.32, 4, 10), leather); seat.rotation.x = Math.PI / 2; seat.scale.set(1.05, 1, 0.35);
    const bl = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.025, 0.7), blanket); bl.position.y = -0.06;
    for (const m of [seat, bl]) { m.castShadow = true; sad.add(m); }
    sad.position.set(0, this.height * 0.66, 0.08);
    this.saddle = sad; this.root.add(sad);
    this.mixer = new THREE.AnimationMixer(mesh);
    this.action = this.mixer.clipAction(H.clip);
    this.action.play();
    this.dur = H.clip.duration;
    this.standT = this.dur * 0.08;
  }
  update(dt) {
    const sp = Math.abs(this.speed);
    // one gallop cycle covers ~3.2 m; slow gaits reuse it at a lower rate
    const rate = sp < 0.15 ? 0 : clamp(sp / (sp > 8 ? 7.5 : 4.5), 0.35, 1.6);
    if (rate === 0) {
      const t = this.action.time;
      this.action.time = t + (this.standT - t) * Math.min(1, dt * 4);
      this.action.timeScale = 0;
    } else this.action.timeScale = rate;
    this.mixer.update(dt);
    this.bodyG.position.y = 0;
  }
}
