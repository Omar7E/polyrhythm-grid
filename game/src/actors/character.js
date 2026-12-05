// Rigged, skinned characters driven by motion-captured clips.
// Drop-in replacement for the procedural Humanoid: same public fields
// (speed, crouch, aim, sit, ride, lie, lieTarget, carry, carried, subdue,
// talk, lookYaw, phase, height, gun, headG, root, setOutfit, update).
//
// Bodies: a Ready Player Me avatar for men, Mixamo "Michelle" for women and
// the Mixamo "Vanguard" soldier for tactical security. Clips come from the
// Mixamo X Bot and are retargeted by bone name. Poses the clips do not cover
// (aiming, sitting, riding, carrying, choking, lying) are layered on top
// procedurally by pointing bones in world space, which works on any rig.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { Humanoid as ProceduralHumanoid } from './humanoid.js';
import { clamp, lerp, damp, smoothstep } from '../util.js';

// Outfit ids are kept from the first version so disguises, zones and saves
// keep working; names and looks are present-day.
export const OUTFITS = {
  drifter: { name: 'Signature Suit', body: 'man', top: 0x15171c, bottom: 0x15171c, shoes: 0x0a0a0a, keepTex: true },
  ranchhand: { name: 'Farmhand', body: 'man', top: 0x6a3a26, bottom: 0x2c3a52, shoes: 0x4a3020, hat: true },
  lawman: { name: "Sheriff's Deputy", body: 'man', top: 0x8a7a58, bottom: 0x3a3428, shoes: 0x1a1410, hat: true },
  outlaw: { name: 'Militia', body: 'soldier', tint: 0x7a7458 },
  caretaker: { name: 'Groundskeeper', body: 'man', top: 0x4a5a3a, bottom: 0x4a4238, shoes: 0x3a2a1a },
  preacher: { name: 'Pastor', body: 'man', top: 0x121214, bottom: 0x121214, shoes: 0x0a0a0a },
  baron: { name: 'Executive', body: 'man', top: 0x3a4250, bottom: 0x2a2e36, shoes: 0x2a1a10, keepTex: true },
  doctor: { name: 'Doctor', body: 'man', top: 0xe8ecef, bottom: 0x3a4a5a, shoes: 0x202020 },
  barkeep: { name: 'Bartender', body: 'man', top: 0x1a1a1a, bottom: 0x1a1a1a, shoes: 0x101010 },
  shopkeep: { name: 'Store Clerk', body: 'man', top: 0x2a5a8a, bottom: 0x3a3a3e, shoes: 0x202020 },
  citizen: { name: 'Civilian', body: 'man', random: true },
  lady: { name: 'Civilian', body: 'woman', random: true },
  underwear: { name: 'Undershirt', body: 'man', top: 0xd8d4cc, bottom: 0x3a3a40, shoes: 0x303030 },
  // city
  police: { name: 'Police Officer', body: 'man', top: 0x1c2638, bottom: 0x161c28, shoes: 0x0a0a0a, cap: true },
  security: { name: 'Private Security', body: 'soldier', tint: 0x3a3e46 },
  bodyguard: { name: 'Bodyguard', body: 'man', top: 0x0e0e10, bottom: 0x0e0e10, shoes: 0x050505, keepTex: true },
  chef: { name: 'Chef', body: 'man', top: 0xf2f2ee, bottom: 0x2a2a2a, shoes: 0x101010 },
  waiter: { name: 'Waiter', body: 'man', top: 0xf0eee8, bottom: 0x141414, shoes: 0x0a0a0a },
  worker: { name: 'Dock Worker', body: 'man', top: 0xe07a1a, bottom: 0x2a3440, shoes: 0x3a2a1a, hat: true },
  mechanic: { name: 'Mechanic', body: 'man', top: 0x3a4a62, bottom: 0x3a4a62, shoes: 0x202020 },
  guest: { name: 'Gala Guest', body: 'man', top: 0x0c0c0e, bottom: 0x0c0c0e, shoes: 0x050505, keepTex: true },
  janitor: { name: 'Janitor', body: 'man', top: 0x5a6a6a, bottom: 0x4a5656, shoes: 0x202020 },
};

const SKIN = [0xffffff, 0xf0dcc8, 0xd8b090, 0xb88a66, 0x9a6a48, 0x7a5236];
const CASUAL_TOP = [0x7a2a22, 0x2a4a6a, 0x5a6a4a, 0xcfc8b8, 0x3a3a40, 0x8a6a3a, 0x6a3a5a, 0x2a2a2e, 0xa8a090, 0x4a6a7a];
const CASUAL_BOTTOM = [0x2a3448, 0x3a3a3e, 0x4a4032, 0x1e1e22, 0x5a5448];

// ---------------------------------------------------------------- assets
const A = { ready: false };
const baseName = (n) => n.replace(/^mixamorig:?/, '');

// World-space retarget: every source bone's rotation relative to its rest
// pose is applied, in world space, to the target bone with the same name.
// That is independent of each rig's local bone axes, as long as both rest
// poses are roughly a T-pose.
function retarget(srcScene, dstScene, clip, fps = 30) {
  srcScene.updateMatrixWorld(true); dstScene.updateMatrixWorld(true);
  const srcBones = {}, dstList = [];
  srcScene.traverse((o) => { if (o.isBone) srcBones[baseName(o.name)] = o; });
  dstScene.traverse((o) => { if (o.isBone) dstList.push(o); }); // traverse order = parents first
  const rest = new Map();
  const wq = (o) => o.getWorldQuaternion(new THREE.Quaternion());
  for (const b of Object.values(srcBones)) rest.set(b, { w: wq(b), l: b.quaternion.clone() });
  for (const b of dstList) rest.set(b, { w: wq(b), l: b.quaternion.clone() });
  const savedSrc = Object.values(srcBones).map((b) => [b, b.quaternion.clone(), b.position.clone()]);
  const mixer = new THREE.AnimationMixer(srcScene);
  const action = mixer.clipAction(clip); action.play();
  const frames = Math.max(2, Math.round(clip.duration * fps) + 1);
  const times = new Float32Array(frames);
  const vals = new Map(dstList.map((b) => [b, new Float32Array(frames * 4)]));
  const worldNow = new Map();
  const D = new THREE.Quaternion(), W = new THREE.Quaternion(), L = new THREE.Quaternion(), P = new THREE.Quaternion();
  for (let f = 0; f < frames; f++) {
    const t = Math.min(clip.duration, f / fps);
    times[f] = t;
    mixer.setTime(t);
    srcScene.updateMatrixWorld(true);
    worldNow.clear();
    for (const b of dstList) {
      const r = rest.get(b);
      const pw = b.parent && worldNow.has(b.parent) ? worldNow.get(b.parent) : b.parent.getWorldQuaternion(P.clone());
      const sb = srcBones[baseName(b.name)];
      if (sb) {
        D.copy(wq(sb)).multiply(rest.get(sb).w.clone().invert());
        W.copy(D).multiply(r.w);
      } else W.copy(pw).multiply(r.l);
      worldNow.set(b, W.clone());
      L.copy(pw).invert().multiply(W);
      L.toArray(vals.get(b), f * 4);
    }
  }
  mixer.stopAllAction(); mixer.uncacheRoot(srcScene);
  for (const [b, q, p] of savedSrc) { b.quaternion.copy(q); b.position.copy(p); }
  srcScene.updateMatrixWorld(true);
  const tracks = [];
  for (const b of dstList) {
    if (!srcBones[baseName(b.name)]) continue;
    tracks.push(new THREE.QuaternionKeyframeTrack(b.name + '.quaternion', times, vals.get(b)));
  }
  return new THREE.AnimationClip(clip.name, clip.duration, tracks);
}

function tPose(scene) {
  scene.updateMatrixWorld(true);
  const B = {};
  scene.traverse((o) => { if (o.isBone) B[baseName(o.name)] = o; });
  const X = new THREE.Vector3(1, 0, 0), NX = new THREE.Vector3(-1, 0, 0), DN = new THREE.Vector3(0, -1, 0), UP = new THREE.Vector3(0, 1, 0);
  for (const [a, b] of [['Spine', 'Spine1'], ['Spine1', 'Spine2'], ['Spine2', 'Neck'], ['Neck', 'Head']]) if (B[a] && B[b]) aimBone(B[a], B[b], UP, 1);
  for (const [side, dir] of [['Left', X], ['Right', NX]]) {
    aimBone(B[side + 'Arm'], B[side + 'ForeArm'], dir, 1);
    aimBone(B[side + 'ForeArm'], B[side + 'Hand'], dir, 1);
    aimBone(B[side + 'UpLeg'], B[side + 'Leg'], DN, 1);
    aimBone(B[side + 'Leg'], B[side + 'Foot'], DN, 1);
  }
  scene.updateMatrixWorld(true);
}

export async function loadCharacterModels(base = 'models/') {
  const loader = new GLTFLoader();
  const get = (f) => loader.loadAsync(base + f);
  const [man, woman, soldier, xbot, horse] = await Promise.all([get('readyplayer.me.glb'), get('Michelle.glb'), get('Soldier.glb'), get('Xbot.glb'), get('Horse.glb').catch(() => null)]);
  if (horse) A.horse = { scene: horse.scene, clip: horse.animations[0] };
  A.proto = { man: man.scene, woman: woman.scene, soldier: soldier.scene };
  A.clips = {};
  const want = ['idle', 'walk', 'run', 'sneak_pose', 'agree', 'headShake'];
  // bring every rig into the same reference T-pose before retargeting
  for (const sc of [xbot.scene, man.scene, woman.scene, soldier.scene]) tPose(sc);
  for (const [k, scene] of Object.entries(A.proto)) {
    const out = { add: {} };
    scene.traverse((o) => { if (o.isBone && /Hips$/.test(o.name)) o.userData.restPos = o.position.clone(); });
    for (const c of xbot.animations) {
      if (!want.includes(c.name)) continue;
      const r = retarget(xbot.scene, scene, c);
      out[c.name] = r;
      if (['sneak_pose', 'agree', 'headShake'].includes(c.name)) {
        const a = r.clone();
        THREE.AnimationUtils.makeClipAdditive(a);
        out.add[c.name] = a;
      }
    }
    A.clips[k] = out;
    scene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(scene);
    A[k + 'H'] = box.max.y - box.min.y;
  }
  A.ready = true;
  return A;
}
export const modelsReady = () => A.ready;
export const assets = A;

// ---------------------------------------------------------------- bone helpers
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);

// Rotate `bone` (in world space) so the segment bone->child points along
// `dirWorld`, blended by `w`. Matrices of bone must be current.
function aimBone(bone, child, dirWorld, w) {
  if (w <= 0.001) return;
  bone.getWorldPosition(_a); child.getWorldPosition(_b);
  _d.subVectors(_b, _a).normalize();
  _q.setFromUnitVectors(_d, dirWorld);
  bone.getWorldQuaternion(_q2);
  _q3.copy(_q).multiply(_q2); // desired world rotation
  bone.parent.getWorldQuaternion(_q);
  _q.invert().multiply(_q3);
  bone.quaternion.slerp(_q, w);
  bone.updateMatrixWorld(true);
}
function twistBone(bone, axisWorld, angle) {
  if (Math.abs(angle) < 1e-4) return;
  _q.setFromAxisAngle(axisWorld, angle);
  bone.getWorldQuaternion(_q2);
  _q3.copy(_q).multiply(_q2);
  bone.parent.getWorldQuaternion(_q);
  bone.quaternion.copy(_q.invert().multiply(_q3));
  bone.updateMatrixWorld(true);
}

const matCache = new Map();
function tinted(src, key, fn) {
  const k = src.uuid + key;
  let m = matCache.get(k);
  if (!m) { m = src.clone(); fn(m); matCache.set(k, m); }
  return m;
}

let uid = 0;
const gunGeo = (() => {
  const slide = new THREE.BoxGeometry(0.03, 0.035, 0.19); slide.translate(0, 0.03, 0.07);
  const grip = new THREE.BoxGeometry(0.028, 0.1, 0.04); grip.rotateX(0.25); grip.translate(0, -0.02, 0);
  const can = new THREE.CylinderGeometry(0.016, 0.016, 0.16, 10); can.rotateX(Math.PI / 2); can.translate(0, 0.03, 0.24);
  return { slide, grip, can };
})();
const gunMat = new THREE.MeshStandardMaterial({ color: 0x18191b, roughness: 0.35, metalness: 0.8 });

// ---------------------------------------------------------------- character
export class Character {
  constructor(outfitId, opts = {}) {
    this.id = uid++;
    this.seed = (opts.seed ?? this.id * 7919 + 17) | 0;
    this.root = new THREE.Group();
    this.model = new THREE.Group(); this.root.add(this.model);
    this.female = !!opts.female;
    this.skinIdx = opts.skinIdx ?? Math.floor(this.rand() * SKIN.length);
    this.beard = opts.facial != null ? opts.facial > 1 : this.rand() < 0.45;
    this.height = opts.height ?? 0.96 + this.rand() * 0.08;
    this.phase = this.rand() * 10;
    this.speed = 0; this.crouch = 0; this.aim = 0; this.sit = 0; this.ride = 0;
    this.lie = 0; this.lieTarget = 0; this.carry = 0; this.carried = 0; this.subdue = 0; this.talk = 0;
    this.lookYaw = 0; this.speaking = 0; this.hideGun = false;
    this.headG = new THREE.Object3D(); // npc.js reads headG.rotation.y for its view cone
    this.gun = new THREE.Group();
    const silenced = !!opts.silenced;
    for (const [g, k] of [[gunGeo.slide], [gunGeo.grip], silenced ? [gunGeo.can] : []]) if (g) { const m = new THREE.Mesh(g, gunMat); m.castShadow = true; this.gun.add(m); }
    this.gun.visible = false;
    this.root.add(this.gun);
    this.groundOff = 0;
    this.castShadows = true;
    this.lodSkip = 0;
    this.setOutfit(outfitId);
  }
  rand() { this.seed = (this.seed * 16807 + 11) % 2147483647; return (this.seed % 10000) / 10000; }

  bodyFor(id) {
    const o = OUTFITS[id] || OUTFITS.citizen;
    if (this.female && o.body !== 'soldier') return 'woman';
    return o.body;
  }

  setOutfit(id) {
    if (id === 'lady' && !this.female) id = 'citizen';
    this.outfitId = id;
    const o = OUTFITS[id] || OUTFITS.citizen;
    const body = this.bodyFor(id);
    if (body !== this.body) this.buildBody(body);
    this.dress(o);
  }

  buildBody(body) {
    if (this.scene) { this.model.remove(this.scene); this.mixer?.stopAllAction(); }
    this.body = body;
    const scene = SkeletonUtils.clone(A.proto[body]);
    this.scene = scene;
    const s = (body === 'woman' ? 1.68 : 1.8) / A[body + 'H'];
    scene.scale.setScalar(s);
    this.model.add(scene);
    this.meshes = [];
    this.mouths = [];
    this.bones = {};
    scene.traverse((o) => {
      if (o.isBone) this.bones[o.name.replace(/^mixamorig:?/, '')] = o;
      if (o.isMesh) {
        o.castShadow = true; o.receiveShadow = true;
        this.meshes.push(o);
        if (o.morphTargetDictionary && o.morphTargetDictionary.mouthOpen != null) {
          o.morphTargetInfluences = o.morphTargetInfluences.slice();
          this.mouths.push(o);
        }
      }
    });
    const B = this.bones;
    this.hipsRestY = B.Hips.position.y;
    this.mixer = new THREE.AnimationMixer(scene);
    const C = A.clips[body];
    this.act = {};
    for (const n of ['idle', 'walk', 'run']) {
      const a = this.mixer.clipAction(C[n]);
      a.play(); a.setEffectiveWeight(n === 'idle' ? 1 : 0);
      a.time = this.rand() * C[n].duration;
      this.act[n] = a;
    }
    for (const n of ['sneak_pose', 'agree', 'headShake']) {
      const a = this.mixer.clipAction(C.add[n]);
      a.blendMode = THREE.AdditiveAnimationBlendMode;
      a.play(); a.setEffectiveWeight(0);
      this.act[n] = a;
    }
    // reach the end pose of the additive pose clip and hold it
    this.act.sneak_pose.time = C.add.sneak_pose.duration * 0.5;
    this.act.sneak_pose.timeScale = 0;
    this.mixer.update(0);
  }

  dress(o) {
    const top = o.random ? CASUAL_TOP[Math.floor(this.rand() * CASUAL_TOP.length)] : o.top;
    const bottom = o.random ? CASUAL_BOTTOM[Math.floor(this.rand() * CASUAL_BOTTOM.length)] : o.bottom;
    const skin = SKIN[this.skinIdx];
    for (const m of this.meshes) {
      const name = m.material.name || '';
      if (this.body === 'man') {
        if (name === 'Wolf3D_Headwear') { m.visible = !!o.hat; continue; }
        if (name === 'Wolf3D_Beard') { m.visible = this.beard; continue; }
        if (!m.userData.src) m.userData.src = m.material;
        const src = m.userData.src;
        if (name === 'Wolf3D_Skin' || name === 'Wolf3D_Body') m.material = tinted(src, 's' + skin, (x) => x.color.setHex(skin));
        else if (name === 'Wolf3D_Outfit_Top') m.material = tinted(src, 't' + top + o.keepTex, (x) => { if (!o.keepTex) { x.map = null; x.roughness = 0.85; } x.color.setHex(top); });
        else if (name === 'Wolf3D_Outfit_Bottom') m.material = tinted(src, 'b' + bottom + o.keepTex, (x) => { if (!o.keepTex) x.map = null; x.color.setHex(bottom); });
        else if (name === 'Wolf3D_Outfit_Footwear') m.material = tinted(src, 'f' + (o.shoes ?? 0x202020), (x) => { x.color.setHex(o.shoes ?? 0x202020); });
      } else if (this.body === 'soldier') {
        if (!m.userData.src) m.userData.src = m.material;
        if (name === 'VanguardBodyMat' && o.tint) m.material = tinted(m.userData.src, 'v' + o.tint, (x) => x.color.setHex(o.tint).lerp(new THREE.Color(1, 1, 1), 0.35));
      }
    }
  }

  setShadows(on) {
    if (on === this.castShadows) return;
    this.castShadows = on;
    for (const m of this.meshes) m.castShadow = on;
  }

  // ------------------------------------------------------------ animation
  update(dt) {
    if (!this.root.visible) return;
    const B = this.bones;
    if (this.lie > 0.001 || this.lieTarget > 0) this.lie = damp(this.lie, this.lieTarget, 5, dt);
    const lie = this.lie, sit = this.sit, ride = this.ride;
    const s = this.speed;
    this.phase += dt * s * 2.3;
    const still = lie > 0.6 || this.carried;
    // locomotion weights
    const wRun = smoothstep(3.0, 5.0, s) * (1 - sit) * (1 - ride);
    const wMove = smoothstep(0.08, 0.7, s) * (1 - sit) * (1 - ride);
    const wWalk = wMove * (1 - wRun);
    this.act.idle.setEffectiveWeight(1 - wMove);
    this.act.walk.setEffectiveWeight(wWalk);
    this.act.run.setEffectiveWeight(wMove * wRun);
    this.act.walk.timeScale = clamp(s / (this.crouch > 0.5 ? 1.0 : 1.45), 0.5, 1.7);
    this.act.run.timeScale = clamp(s / 5.2, 0.7, 1.4);
    this.act.sneak_pose.setEffectiveWeight(this.crouch * (1 - sit) * (1 - ride));
    this.act.agree.setEffectiveWeight(this.talk && !this.aim ? 0.55 : 0);
    // distant characters animate at a lower rate
    this.lodSkip -= dt;
    if (!still && this.lodSkip <= 0) {
      this.mixer.update(dt + (this.lodAcc || 0));
      this.lodAcc = 0;
      this.lodSkip = this.lodInterval || 0;
    } else if (!still) { this.lodAcc = (this.lodAcc || 0) + dt; }
    if (still && !this.frozen) { this.mixer.update(dt); }
    this.frozen = still;

    // whole-body placement
    const m = this.model;
    m.rotation.set(0, 0, 0); m.position.set(0, 0, 0);
    this.root.scale.setScalar(this.height);
    this.root.updateMatrixWorld(true);
    const fwd = _d.set(0, 0, 1).applyQuaternion(this.root.getWorldQuaternion(_q2)).clone();
    const side = new THREE.Vector3(fwd.z, 0, -fwd.x); // character's left
    const down = new THREE.Vector3(0, -1, 0);

    if (!still) {
      // head look
      const ly = clamp(this.lookYaw, -1.1, 1.1);
      this.headG.rotation.y = ly;
      if (B.Neck) twistBone(B.Neck, _up, ly * 0.4);
      if (B.Head) twistBone(B.Head, _up, ly * 0.6);
      // sitting: thighs forward, shins down
      const legPose = (thighDir, shinDir, w) => {
        for (const L of ['Left', 'Right']) {
          const sgn = L === 'Left' ? 1 : -1;
          const td = thighDir.clone().addScaledVector(side, sgn * (thighDir.y < -0.3 ? 0.35 : 0.08)).normalize();
          aimBone(B[L + 'UpLeg'], B[L + 'Leg'], td, w);
          aimBone(B[L + 'Leg'], B[L + 'Foot'], shinDir, w);
        }
      };
      if (sit > 0.01) legPose(fwd.clone().setY(0.05).normalize(), down.clone().addScaledVector(fwd, 0.15).normalize(), sit);
      if (ride > 0.01) legPose(fwd.clone().multiplyScalar(0.55).add(new THREE.Vector3(0, -0.8, 0)).normalize(), down.clone().addScaledVector(fwd, -0.1).normalize(), ride);
      // arms
      const armPose = (L, upper, lower, w) => {
        aimBone(B[L + 'Arm'], B[L + 'ForeArm'], upper, w);
        aimBone(B[L + 'ForeArm'], B[L + 'Hand'], lower, w);
      };
      if (this.aim > 0.01) {
        const dir = fwd.clone().addScaledVector(side, 0.12).normalize();
        armPose('Right', dir, fwd, this.aim);
        armPose('Left', fwd.clone().addScaledVector(side, -0.55).normalize(), fwd.clone().addScaledVector(side, -0.9).normalize(), this.aim * 0.85);
      }
      if (this.subdue > 0.01) {
        armPose('Right', fwd.clone().addScaledVector(side, -0.2).setY(0.1).normalize(), side.clone().multiplyScalar(1).normalize(), this.subdue);
        armPose('Left', fwd.clone().addScaledVector(side, 0.2).setY(0.1).normalize(), side.clone().multiplyScalar(-1).normalize(), this.subdue);
      }
      if (this.carry > 0.01) {
        armPose('Left', fwd.clone().addScaledVector(_up, 1.3).addScaledVector(side, 0.3).normalize(), fwd.clone().addScaledVector(side, -0.6).normalize(), this.carry);
      }
      if ((sit > 0.5 || ride > 0.5) && this.aim < 0.1) {
        const w = Math.max(sit, ride) * 0.8;
        armPose('Left', down.clone().addScaledVector(fwd, 0.5).addScaledVector(side, 0.15).normalize(), fwd, w);
        armPose('Right', down.clone().addScaledVector(fwd, 0.5).addScaledVector(side, -0.15).normalize(), fwd, w);
      }
      // keep the planted foot on the ground (crouching bends the legs)
      if (sit < 0.5 && ride < 0.5) {
        B.LeftFoot.getWorldPosition(_a); B.RightFoot.getWorldPosition(_b);
        const ry = this.root.getWorldPosition(new THREE.Vector3()).y;
        const footY = Math.min(_a.y, _b.y) - ry;
        const want = 0.09 * this.height;
        this.groundOff = damp(this.groundOff, clamp(want - footY, -0.6, 0.2), 14, dt);
      } else {
        // sit/ride: hips at a fixed height above the root
        B.Hips.getWorldPosition(_a);
        const ry = this.root.getWorldPosition(new THREE.Vector3()).y;
        const want = (sit > 0.5 ? 0.5 : 0.98) * this.height;
        this.groundOff = damp(this.groundOff, want - (_a.y - ry), 14, dt);
      }
      m.position.y = this.groundOff / this.height;
    }
    if (lie > 0.001 && !this.carried) {
      m.rotation.x = -Math.PI / 2 * lie;
      m.position.set(0, 0.12 * lie, 0.9 * lie);
    }
    if (this.carried) {
      m.rotation.set(Math.PI / 2 * 0.95, 0, 0);
      m.position.set(0, 1.45, -0.95);
    }
    // gun follows the right hand, pointing forward
    this.gun.visible = this.aim > 0.25 && !this.hideGun && !still;
    if (this.gun.visible) {
      this.root.updateMatrixWorld(true);
      B.RightHand.getWorldPosition(_a);
      this.root.worldToLocal(_a);
      this.gun.position.copy(_a);
      this.gun.scale.setScalar(1);
    } else {
      this.gun.position.set(0.15, 1.35, 0.4);
    }
    // lip sync while a voice line plays
    if (this.mouths.length) {
      const t = performance.now() * 0.001;
      const v = this.speaking > 0 ? clamp(0.25 + 0.55 * Math.abs(Math.sin(t * 13 + Math.sin(t * 5.3) * 2)), 0, 0.9) : 0;
      for (const mm of this.mouths) {
        const i = mm.morphTargetDictionary.mouthOpen;
        mm.morphTargetInfluences[i] = damp(mm.morphTargetInfluences[i], v, 20, dt);
      }
    }
  }
}

// The game uses `new Humanoid(...)` everywhere; hand out the rigged character
// when the models loaded and fall back to the procedural one otherwise.
export function Humanoid(outfitId, opts) {
  if (A.ready) return new Character(outfitId, opts);
  return new ProceduralHumanoid(outfitId, opts);
}
