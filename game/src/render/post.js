import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { FXAAPass } from 'three/addons/postprocessing/FXAAPass.js';

// Filmic grade: split-toning, contrast, saturation, vignette, grain, chromatic fringe,
// plus gameplay overlays (instinct desaturation, damage pulse, sun haze).
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uInstinct: { value: 0 },
    uDamage: { value: 0 },
    uSat: { value: 1.05 },
    uContrast: { value: 1.08 },
    uWarm: { value: 0.5 },
    uVignette: { value: 0.32 },
    uFade: { value: 0 },
    uRes: { value: new THREE.Vector2(1, 1) },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uTime, uInstinct, uDamage, uSat, uContrast, uWarm, uVignette, uFade; uniform vec2 uRes;
    varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){
      vec2 uv = vUv;
      vec2 dc = uv - 0.5;
      float r2 = dot(dc, dc);
      // subtle lens chromatic aberration at the edges
      float ca = 0.0016 * r2 * 4.0 + uDamage * 0.004;
      vec3 c;
      c.r = texture2D(tDiffuse, uv + dc * ca).r;
      c.g = texture2D(tDiffuse, uv).g;
      c.b = texture2D(tDiffuse, uv - dc * ca).b;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      // split tone: warm highlights, teal shadows
      vec3 sh = vec3(0.92, 1.0, 1.06), hi = vec3(1.07, 1.0, 0.88);
      c *= mix(sh, hi, smoothstep(0.05, 0.75, l) * uWarm + (1.0 - uWarm) * 0.5);
      // contrast around mid grey (in display space)
      c = (c - 0.5) * uContrast + 0.5;
      l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, uSat);
      // instinct: desaturate and cool
      c = mix(c, vec3(l) * vec3(0.75, 0.85, 1.0), uInstinct * 0.75);
      // damage: red rim
      float vig = (1.0 - smoothstep(0.2, 0.85, r2 * 2.2));
      c = mix(c, c * vec3(1.4, 0.4, 0.35), uDamage * (1.0 - vig) * 0.9);
      // vignette
      c *= mix(1.0, vig, uVignette + uInstinct * 0.25);
      // film grain
      float g = hash(uv * uRes + fract(uTime * 7.13) * 100.0) - 0.5;
      c += g * 0.035 * (1.0 - l * 0.5);
      c = mix(c, vec3(0.0), uFade);
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }`,
};

export function createPost(renderer, scene, camera) {
  const size = renderer.getSize(new THREE.Vector2());
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  // Guard against NaN/Inf or absurd specular samples before bloom spreads them over the frame.
  composer.addPass(new ShaderPass({
    uniforms: { tDiffuse: { value: null } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
      void main(){ vec4 c = texture2D(tDiffuse, vUv);
        if (any(isnan(c.rgb)) || any(isinf(c.rgb))) c.rgb = vec3(0.0);
        float m = max(max(c.r, c.g), c.b);
        if (m > 10.0) c.rgb *= 10.0 / m;
        gl_FragColor = c; }`,
  }));
  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.22, 0.4, 5.0);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const grade = new ShaderPass(GradeShader);
  composer.addPass(grade);
  const fxaa = new FXAAPass();
  composer.addPass(fxaa);
  const api = {
    composer, bloom, grade,
    setSize(w, h, pr) {
      composer.setPixelRatio(pr);
      composer.setSize(w, h);
      grade.uniforms.uRes.value.set(w * pr, h * pr);
    },
    render(dt) { grade.uniforms.uTime.value += dt; composer.render(dt); },
  };
  return api;
}
