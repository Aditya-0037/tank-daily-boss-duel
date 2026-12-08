import * as THREE from 'three';

/** What the effects can ask of the picture as a whole: bend it round a shock front or over hot air, and flare. */
export interface Lens {
  /**
   * A shock front racing out from a world point to `reach`, bending the picture by up to `strength`. Both are in
   * world units, so a blast bends the same share of the scene however near the camera is and whichever way the
   * phone is held.
   */
  ring(x: number, y: number, z: number, reach: number, life: number, strength: number): void;
  /** Air shimmering over something hot: `radius`, and `strength` (how far it wavers the picture), in world units. */
  haze(x: number, y: number, z: number, radius: number, life: number, strength: number): void;
  /** A flash that opens the exposure for a moment, with a split of colour at the edges for the biggest. */
  punch(exposure: number, split?: number): void;
  /** Keeps the glow running for this many seconds. */
  wake(seconds: number): void;
  /** Advances the bends and flashes by the show's own time step. */
  update(dt: number): void;
}

/** Camera layer of everything that can glow: fire, sparks, lightning, lava, flashes. */
export const GLOW_LAYER = 1;
/** 1 while the glowing things are drawn for the glow alone: smoke then draws black, so it still hides fire behind it. */
export const GLOW_PASS = { value: 0 };

const RINGS = 4;
const HAZES = 3;
const LEVELS = 5;

interface Bend { x: number; y: number; z: number; size: number; life: number; strength: number; age: number }

const VERTEX = 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }';

/** 13 taps that halve the picture without flicker; the first pass also keeps only light brighter than white. */
const DOWN = /* glsl */ `
  uniform sampler2D tMap;
  uniform vec2 uTexel;
  varying vec2 vUv;
  vec3 tap(vec2 o) { return texture2D(tMap, vUv + uTexel * o).rgb; }
  void main() {
    vec3 c = tap(vec2(0.0)) * 0.125
      + (tap(vec2(-2.0, 2.0)) + tap(vec2(2.0, 2.0)) + tap(vec2(-2.0, -2.0)) + tap(vec2(2.0, -2.0))) * 0.03125
      + (tap(vec2(0.0, 2.0)) + tap(vec2(-2.0, 0.0)) + tap(vec2(2.0, 0.0)) + tap(vec2(0.0, -2.0))) * 0.0625
      + (tap(vec2(-1.0, 1.0)) + tap(vec2(1.0, 1.0)) + tap(vec2(-1.0, -1.0)) + tap(vec2(1.0, -1.0))) * 0.125;
    #ifdef BRIGHT
      c = min(c, vec3(60.0));
      float peak = max(c.r, max(c.g, c.b));
      float soft = clamp(peak - 1.2, 0.0, 1.2);
      c *= max(soft * soft / 2.4, peak - 1.8) / max(peak, 1e-4);
    #endif
    gl_FragColor = vec4(c, 1.0);
  }`;

/** A tent filter that spreads a smaller level back over the next larger one. */
const UP = /* glsl */ `
  uniform sampler2D tMap;
  uniform vec2 uTexel;
  varying vec2 vUv;
  void main() {
    vec4 d = uTexel.xyxy * vec4(1.0, 1.0, -1.0, 0.0);
    vec3 s = texture2D(tMap, vUv - d.xy).rgb + texture2D(tMap, vUv - d.zy).rgb
      + texture2D(tMap, vUv + d.zy).rgb + texture2D(tMap, vUv + d.xy).rgb
      + (texture2D(tMap, vUv - d.wy).rgb + texture2D(tMap, vUv + d.zw).rgb
      + texture2D(tMap, vUv + d.xw).rgb + texture2D(tMap, vUv + d.wy).rgb) * 2.0
      + texture2D(tMap, vUv).rgb * 4.0;
    gl_FragColor = vec4(s / 16.0, 1.0);
  }`;

/** The picture as the canvas would have shown it, bent, flared and with the glow laid over it like light. */
const COMPOSITE = /* glsl */ `
  uniform sampler2D tScene;
  uniform sampler2D tBloom;
  uniform sampler2D tNoise;
  uniform float uBloom;
  uniform float uFlare;
  uniform float uSplit;
  uniform float uAspect;
  uniform float uTime;
  uniform vec4 uRings[RINGS];
  uniform vec4 uHaze[HAZES];
  varying vec2 vUv;
  vec3 decode(vec3 c) { return mix(pow((c + 0.055) / 1.055, vec3(2.4)), c / 12.92, vec3(lessThanEqual(c, vec3(0.04045)))); }
  vec3 encode(vec3 c) { return mix(1.055 * pow(c, vec3(0.41666)) - 0.055, c * 12.92, vec3(lessThanEqual(c, vec3(0.0031308)))); }
  void main() {
    vec2 aspect = vec2(uAspect, 1.0);
    vec2 bend = vec2(0.0);
    for (int i = 0; i < RINGS; i++) {
      vec4 r = uRings[i];
      vec2 d = (vUv - r.xy) * aspect;
      float len = max(length(d), 1e-4);
      float x = (len - r.z) / (0.012 + r.z * 0.16);
      bend += d / len * r.w * x * exp(-x * x);
    }
    for (int i = 0; i < HAZES; i++) {
      vec4 h = uHaze[i];
      vec2 d = (vUv - h.xy) * aspect;
      float m = 1.0 - smoothstep(0.0, h.z, length(d * vec2(1.0, 0.55)));
      vec2 n = texture2D(tNoise, vUv * aspect * 4.0 + vec2(0.0, -uTime * 0.45)).rg - 0.5;
      bend += n * m * h.w;
    }
    vec2 uv = vUv - bend / aspect;
    vec3 c = texture2D(tScene, uv).rgb;
    if (uSplit > 0.0) {
      vec2 s = (uv - 0.5) * uSplit;
      c = vec3(texture2D(tScene, uv + s).r, c.g, texture2D(tScene, uv - s).b);
    }
    vec3 light = decode(c) * (1.0 + uFlare);
    vec3 glow = texture2D(tBloom, uv).rgb * uBloom;
    light += (1.0 - min(light, 1.0)) * (1.0 - exp(-glow));
    gl_FragColor = vec4(encode(clamp(light, 0.0, 1.0)), 1.0);
  }`;

/**
 * What the effects add to the picture once the scene is drawn. While anything is glowing or bending, the scene is
 * drawn into a target that stores exactly what the canvas would have shown; the glowing things alone are drawn again
 * in high range into a small target and spread into a glow; then the picture is bent round shock fronts and over hot
 * air, and the glow is laid over it. When nothing is happening the scene goes straight to the canvas as before.
 */
export class Post implements Lens {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly target: THREE.WebGLRenderTarget;
  private readonly glow: THREE.WebGLRenderTarget;
  private readonly levels: THREE.WebGLRenderTarget[];
  private readonly quad: THREE.Mesh;
  private readonly flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly bright: THREE.ShaderMaterial;
  private readonly down: THREE.ShaderMaterial;
  private readonly up: THREE.ShaderMaterial;
  private readonly composite: THREE.ShaderMaterial;
  private readonly rings: Bend[] = [];
  private readonly hazes: Bend[] = [];
  private readonly size = new THREE.Vector2();
  private readonly point = new THREE.Vector3();
  private readonly clear = new THREE.Color();
  private awake = 0;
  private flare = 0;
  private split = 0;
  private time = 0;

  /** False where the GPU cannot draw into half-float targets; the effects then go without glow and bends. */
  static supported(renderer: THREE.WebGLRenderer): boolean {
    return renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');
  }

  constructor(renderer: THREE.WebGLRenderer, noise: THREE.Texture, samples: number) {
    this.renderer = renderer;
    const options = { type: THREE.HalfFloatType, depthBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter };
    this.target = new THREE.WebGLRenderTarget(1, 1, { samples });
    this.glow = new THREE.WebGLRenderTarget(1, 1, { ...options, depthBuffer: true });
    this.levels = Array.from({ length: LEVELS }, () => new THREE.WebGLRenderTarget(1, 1, options));
    const pass = (fragmentShader: string, extra: Partial<THREE.ShaderMaterialParameters> = {}) => new THREE.ShaderMaterial({
      uniforms: { tMap: { value: null }, uTexel: { value: new THREE.Vector2() } },
      vertexShader: VERTEX, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false, ...extra,
    });
    this.bright = pass(DOWN, { defines: { BRIGHT: '' } });
    this.down = pass(DOWN);
    this.up = pass(UP, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });
    this.composite = new THREE.ShaderMaterial({
      defines: { RINGS, HAZES },
      uniforms: {
        tScene: { value: this.target.texture }, tBloom: { value: this.levels[0]!.texture }, tNoise: { value: noise },
        uBloom: { value: 0 }, uFlare: { value: 0 }, uSplit: { value: 0 }, uAspect: { value: 1 }, uTime: { value: 0 },
        uRings: { value: Array.from({ length: RINGS }, () => new THREE.Vector4()) },
        uHaze: { value: Array.from({ length: HAZES }, () => new THREE.Vector4()) },
      },
      vertexShader: VERTEX, fragmentShader: COMPOSITE, depthTest: false, depthWrite: false, toneMapped: false,
    });
    const triangle = new THREE.BufferGeometry();
    triangle.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.quad = new THREE.Mesh(triangle, this.composite);
    this.quad.frustumCulled = false;
  }

  ring(x: number, y: number, z: number, reach: number, life: number, strength: number): void {
    add(this.rings, RINGS, { x, y, z, size: reach, life, strength, age: 0 });
  }

  haze(x: number, y: number, z: number, radius: number, life: number, strength: number): void {
    add(this.hazes, HAZES, { x, y, z, size: radius, life, strength, age: 0 });
  }

  punch(exposure: number, split = 0): void {
    this.flare = Math.max(this.flare, exposure);
    this.split = Math.max(this.split, split);
  }

  wake(seconds: number): void {
    this.awake = Math.max(this.awake, seconds);
  }

  update(dt: number): void {
    this.time += dt;
    this.awake = Math.max(0, this.awake - dt);
    this.flare = this.flare > 0.002 ? this.flare * Math.exp(-dt * 7) : 0;
    this.split = this.split > 0.0005 ? this.split * Math.exp(-dt * 9) : 0;
    for (const list of [this.rings, this.hazes]) {
      for (const b of list) b.age += dt;
      for (let i = list.length - 1; i >= 0; i--) if (list[i]!.age >= list[i]!.life) list.splice(i, 1);
    }
  }

  /** Draws a frame: straight to the canvas when quiet, through the pass while anything glows, bends or flares. */
  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    const r = this.renderer;
    const glowing = this.awake > 0;
    if (!glowing && !this.rings.length && !this.hazes.length && !this.flare) return void r.render(scene, camera);
    this.fit();
    r.setRenderTarget(this.target);
    r.render(scene, camera);
    if (glowing) this.bloom(scene, camera);
    const u = this.composite.uniforms;
    u.uBloom!.value = glowing ? 0.7 : 0;
    u.uFlare!.value = this.flare;
    u.uSplit!.value = this.split;
    u.uAspect!.value = camera.aspect;
    u.uTime!.value = this.time;
    this.place(u.uRings!.value as THREE.Vector4[], this.rings, camera, b => {
      const k = b.age / b.life;
      return [0.02 + (1 - (1 - k) ** 3), b.strength * (1 - k) ** 1.5];
    });
    this.place(u.uHaze!.value as THREE.Vector4[], this.hazes, camera, b => {
      const k = b.age / b.life;
      return [1, b.strength * Math.min(1, b.age * 3) * (1 - k * k)];
    });
    r.setRenderTarget(null);
    this.quad.material = this.composite;
    r.render(this.quad, this.flat);
  }

  /**
   * Draws only the glowing things, in high range and without the sky, and spreads them into a glow. Shadows are not
   * drawn again: the stage updates them on request, and the scene pass has just taken that request.
   */
  private bloom(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    const r = this.renderer;
    const background = scene.background;
    const mask = camera.layers.mask;
    const alpha = r.getClearAlpha();
    r.getClearColor(this.clear);
    scene.background = null;
    camera.layers.set(GLOW_LAYER);
    r.setClearColor(0x000000, 0);
    GLOW_PASS.value = 1;
    r.setRenderTarget(this.glow);
    r.render(scene, camera);
    GLOW_PASS.value = 0;
    r.setClearColor(this.clear, alpha);
    camera.layers.mask = mask;
    scene.background = background;
    const clear = r.autoClear;
    r.autoClear = false;
    this.pass(this.bright, this.glow, this.levels[0]!);
    for (let i = 1; i < LEVELS; i++) this.pass(this.down, this.levels[i - 1]!, this.levels[i]!);
    for (let i = LEVELS - 1; i > 0; i--) this.pass(this.up, this.levels[i]!, this.levels[i - 1]!);
    r.autoClear = clear;
  }

  /**
   * Writes each bend's screen centre, size and strength, in screen heights; `shape` gives its size share and its
   * strength, in world units, for its age.
   */
  private place(out: THREE.Vector4[], list: Bend[], camera: THREE.PerspectiveCamera, shape: (b: Bend) => [number, number]): void {
    out.forEach((v, i) => {
      const b = list[i];
      if (!b) return void v.set(0, 0, 0, 0);
      const p = this.point.set(b.x, b.y, b.z).project(camera);
      const cx = p.x * 0.5 + 0.5;
      const cy = p.y * 0.5 + 0.5;
      const edge = this.point.set(b.x + b.size, b.y, b.z).project(camera);
      const span = Math.abs(edge.x * 0.5 + 0.5 - cx) * camera.aspect;
      const [share, strength] = shape(b);
      v.set(cx, cy, span * share, (strength * span) / b.size);
    });
  }

  private pass(material: THREE.ShaderMaterial, from: THREE.WebGLRenderTarget, to: THREE.WebGLRenderTarget): void {
    material.uniforms.tMap!.value = from.texture;
    (material.uniforms.uTexel!.value as THREE.Vector2).set(1 / from.width, 1 / from.height);
    this.quad.material = material;
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.quad, this.flat);
  }

  /**
   * Keeps the targets the size of the drawing buffer. The scene target is made as plain 8-bit and then marked the way
   * three.js marks a WebXR framebuffer, so every material tone maps and sRGB-encodes into it, and blends in that
   * space, exactly as it does on the canvas: a frame through the pass is the same picture as one straight to screen.
   */
  private fit(): void {
    const { x, y } = this.renderer.getDrawingBufferSize(this.size);
    if (this.target.width === x && this.target.height === y) return;
    const display = this.target as THREE.WebGLRenderTarget & { isXRRenderTarget?: boolean };
    display.isXRRenderTarget = false;
    this.target.texture.colorSpace = THREE.NoColorSpace;
    this.target.setSize(x, y);
    this.renderer.initRenderTarget(this.target);
    this.target.texture.colorSpace = THREE.SRGBColorSpace;
    display.isXRRenderTarget = true;
    this.glow.setSize(Math.max(1, x >> 1), Math.max(1, y >> 1));
    this.levels.forEach((t, i) => t.setSize(Math.max(1, x >> (i + 1)), Math.max(1, y >> (i + 1))));
  }
}

/** Keeps at most `max` bends, dropping the one nearest its end. */
function add(list: Bend[], max: number, b: Bend): void {
  if (list.length >= max) list.sort((p, q) => q.age / q.life - p.age / p.life).shift();
  list.push(b);
}
