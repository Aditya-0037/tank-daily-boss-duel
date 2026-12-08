import * as THREE from 'three';
import { GLOW_PASS } from './post.ts';

export type RGB = readonly [number, number, number];

/** A CSS colour in linear light, the space the scene is lit and blended in. */
export const lin = (hex: string): RGB => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};

export const GRAVITY = 260;

/** How fire, smoke and powder are lit: the day's sun and sky, and the blast's own light. */
export interface Shade {
  uSun: { value: THREE.Color };
  uSunDir: { value: THREE.Vector3 };
  uSky: { value: THREE.Color };
  uGround: { value: THREE.Color };
  /** Where the blast light is (xyz) and how strong (w). */
  uFlash: { value: THREE.Vector4 };
  uFlashColor: { value: THREE.Color };
}

const PREMULTIPLIED = {
  transparent: true,
  depthWrite: false,
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
} as const;

/**
 * Ends an effect shader: the colour is tone mapped and encoded the way the canvas does it (in a high-range target it
 * stays linear), and only then premultiplied, so it blends right in whichever space it lands in.
 */
const finish = (color: string, cover: string, alpha: string) => `
  gl_FragColor = vec4(${color}, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor = vec4(gl_FragColor.rgb * (${cover}), ${alpha});`;

/* ============================================================== noise */

/**
 * A tiling cloud texture made once at start: R is lumpy like a cumulus (cellular noise turned inside out), G is
 * fine noise for wisps and flicker, and B/A hold the slope of R so a puff can be lit as if it had a surface.
 */
export function cloudTexture(size = 128): THREE.DataTexture {
  let seed = 9;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const wrap = (v: number, n: number) => ((v % n) + n) % n;
  const billow = new Float32Array(size * size);
  const fine = new Float32Array(size * size);
  for (const [cells, amp] of [[4, 0.52], [8, 0.3], [16, 0.18]] as const) {
    const pts = Float32Array.from({ length: cells * cells * 2 }, random);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const fx = (x / size) * cells;
        const fy = (y / size) * cells;
        const cx = Math.floor(fx);
        const cy = Math.floor(fy);
        let near = 9;
        for (let j = -1; j <= 1; j++) {
          for (let i = -1; i <= 1; i++) {
            const k = wrap(cy + j, cells) * cells + wrap(cx + i, cells);
            const dx = cx + i + pts[k * 2]! - fx;
            const dy = cy + j + pts[k * 2 + 1]! - fy;
            near = Math.min(near, dx * dx + dy * dy);
          }
        }
        billow[y * size + x]! += amp * (1 - Math.min(1, Math.sqrt(near)));
      }
    }
  }
  for (const [cells, amp] of [[8, 0.5], [16, 0.25], [32, 0.15], [64, 0.1]] as const) {
    const lattice = Float32Array.from({ length: cells * cells }, random);
    const at = (i: number, j: number) => lattice[wrap(j, cells) * cells + wrap(i, cells)]!;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const fx = (x / size) * cells;
        const fy = (y / size) * cells;
        const i = Math.floor(fx);
        const j = Math.floor(fy);
        const u = (fx - i) ** 2 * (3 - 2 * (fx - i));
        const v = (fy - j) ** 2 * (3 - 2 * (fy - j));
        const top = at(i, j) + (at(i + 1, j) - at(i, j)) * u;
        const bottom = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * u;
        fine[y * size + x]! += amp * (top + (bottom - top) * v);
      }
    }
  }
  const stretch = (a: Float32Array) => {
    let lo = Infinity;
    let hi = -Infinity;
    for (const v of a) {
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    for (let i = 0; i < a.length; i++) a[i] = (a[i]! - lo) / (hi - lo);
  };
  stretch(billow);
  stretch(fine);
  const data = new Uint8Array(size * size * 4);
  const b = (x: number, y: number) => billow[wrap(y, size) * size + wrap(x, size)]!;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const sx = (b(x + 1, y) - b(x - 1, y)) * size * 0.06;
      const sy = (b(x, y + 1) - b(x, y - 1)) * size * 0.06;
      data.set([billow[i]! * 255, fine[i]! * 255, Math.max(0, Math.min(1, 0.5 + sx)) * 255, Math.max(0, Math.min(1, 0.5 + sy)) * 255], i * 4);
    }
  }
  const t = new THREE.DataTexture(data, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/* ============================================================== particles */

/**
 * A pool of instanced quads the GPU moves by itself: each particle is written once when it is thrown, and its path
 * under drag, gravity, lift and wind has a closed form, so a burst of hundreds costs the CPU nothing afterwards.
 */
class Field {
  readonly mesh: THREE.Mesh;
  /** Clock time when the last particle written so far dies. */
  end = 0;
  protected readonly clock: { value: number };
  private readonly data: Float32Array[] = [];
  private readonly attrs: THREE.InstancedBufferAttribute[] = [];
  private readonly max: number;
  private next = 0;
  private lo = Infinity;
  private hi = -1;

  constructor(parent: THREE.Object3D, max: number, names: string[], material: THREE.ShaderMaterial, order: number, clock: { value: number }) {
    this.max = max;
    this.clock = clock;
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    for (const name of names) {
      const array = new Float32Array(max * 4);
      const attr = new THREE.InstancedBufferAttribute(array, 4);
      attr.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute(name, attr);
      this.data.push(array);
      this.attrs.push(attr);
    }
    geo.instanceCount = max;
    this.mesh = new THREE.Mesh(geo, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
    parent.add(this.mesh);
  }

  protected write(ends: number, ...rows: number[][]): void {
    const i = this.next;
    this.next = (i + 1) % this.max;
    this.lo = Math.min(this.lo, i);
    this.hi = Math.max(this.hi, i);
    rows.forEach((row, k) => this.data[k]!.set(row, i * 4));
    this.end = Math.max(this.end, ends);
  }

  /** Sends this frame's new particles to the GPU, only the slots that changed. */
  flush(): void {
    if (this.hi < 0) return;
    for (const attr of this.attrs) {
      attr.clearUpdateRanges();
      attr.addUpdateRange(this.lo * 4, (this.hi - this.lo + 1) * 4);
      attr.needsUpdate = true;
    }
    this.lo = Infinity;
    this.hi = -1;
  }

}

/** A fireball, a puff of smoke or steam, a cloud of dust or of Holi colour. */
export interface Billow {
  x: number; y: number; z?: number;
  vx?: number; vy?: number;
  delay?: number;
  life: number;
  /** Radius at birth, in world units. */
  size: number;
  /** How much wider it ends than it starts; most of the swelling happens early. */
  grow?: number;
  /** 1 starts white hot and cools through orange into smoke; 0 never burns. */
  heat?: number;
  /** Share of its life it takes to cool. */
  burn?: number;
  /** Smoke shade, 0 white steam to 1 black soot. */
  dark?: number;
  /** Colour of powder or dust, in place of the grey. */
  tint?: RGB;
  opacity?: number;
  /** Lift, in units per second squared. */
  rise?: number;
  drag?: number;
  /** 1 draws it as a cartoon: hard edges, flat bands of light and colour, and an ink line. */
  toon?: number;
  /** Turns per second. */
  spin?: number;
  /** Height over width. */
  tall?: number;
  /** How wispy it is from the start, 0 a full ball. */
  thin?: number;
  /** 0 to 1: how soft its edge is, for powder and dust. */
  soft?: number;
  /** 0 to 1: how much of the lumpy detail is smoothed away. */
  smooth?: number;
}

/**
 * Billows are lit noise balls that thin away by erosion: the cloud texture is cut at a level that rises with age,
 * so a puff breaks into lumps and wisps as it dies instead of fading as a disc. Fire is the same puff run hot: its
 * dense heart burns white, the rest orange, and it cools from the outside in.
 */
export class Billows extends Field {
  constructor(parent: THREE.Object3D, max: number, order: number, clock: { value: number }, wind: { value: number }, cloud: THREE.Texture, shade: Shade) {
    super(parent, max, ['d0', 'd1', 'd2', 'd3', 'd4', 'd5', 'd6'], new THREE.ShaderMaterial({
      uniforms: { uTime: clock, uWind: wind, uCloud: { value: cloud }, uGlowPass: GLOW_PASS, ...shade },
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uWind;
        attribute vec4 d0; // x y z born
        attribute vec4 d1; // vx vy drag rise
        attribute vec4 d2; // life size grow seed
        attribute vec4 d3; // heat burn dark opacity
        attribute vec4 d4; // tint rgb, tint share
        attribute vec4 d5; // toon spin tall thin
        attribute vec4 d6; // soft grain - -
        varying vec2 vUv;
        varying vec2 vTex;
        varying vec2 vTurn;
        varying vec2 vWorld;
        varying float vAge;
        varying vec4 vLook;
        varying vec4 vTint;
        varying vec2 vForm;
        varying vec2 vTouch;
        void main() {
          float t = uTime - d0.w;
          if (t < 0.0 || t >= d2.x) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
          float age = t / d2.x;
          float k = max(d1.z, 0.0001);
          vec2 g = vec2(uWind, d1.w);
          float e = exp(-k * t);
          vec2 drift = g / k;
          vec2 p = d0.xy + drift * t + (d1.xy - drift) * (1.0 - e) / k;
          float size = d2.y * (1.0 + d2.z * (1.0 - exp(-5.0 * age)) / 0.9933) * (1.0 - d5.x * 0.8 * smoothstep(0.5, 1.0, age));
          vec2 corner = position.xy * vec2(1.0, max(d5.z, 0.2)) * size;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p + corner, d0.z, 1.0);
          float a = d2.w * 6.2832 + d5.y * t;
          vTurn = vec2(cos(a), sin(a));
          vUv = position.xy;
          vTex = mat2(vTurn.x, vTurn.y, -vTurn.y, vTurn.x) * position.xy * 0.3 + d2.w * vec2(7.31, 3.17);
          vWorld = p + corner;
          vAge = age;
          vLook = d3;
          vTint = d4;
          vForm = vec2(d5.x, d5.w);
          vTouch = d6.xy;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uCloud;
        uniform float uTime;
        uniform vec3 uSun;
        uniform vec3 uSunDir;
        uniform vec3 uSky;
        uniform vec3 uGround;
        uniform vec4 uFlash;
        uniform vec3 uFlashColor;
        uniform float uGlowPass;
        varying vec2 vUv;
        varying vec2 vTex;
        varying vec2 vTurn;
        varying vec2 vWorld;
        varying float vAge;
        varying vec4 vLook;
        varying vec4 vTint;
        varying vec2 vForm;
        varying vec2 vTouch;
        vec3 fire(float t) {
          vec3 c = mix(vec3(0.3, 0.025, 0.008), vec3(1.4, 0.2, 0.028), smoothstep(0.05, 0.3, t));
          c = mix(c, vec3(2.2, 0.72, 0.09), smoothstep(0.3, 0.55, t));
          c = mix(c, vec3(3.3, 2.0, 0.55), smoothstep(0.55, 0.8, t));
          return mix(c, vec3(6.5, 5.6, 4.0), smoothstep(0.88, 1.05, t));
        }
        vec3 cartoon(float t) {
          return t > 0.93 ? vec3(3.0, 2.6, 1.4) : t > 0.68 ? vec3(1.75, 1.0, 0.12) : t > 0.44 ? vec3(1.2, 0.36, 0.035) : vec3(0.6, 0.08, 0.02);
        }
        void main() {
          float r2 = dot(vUv, vUv);
          if (r2 >= 1.0) discard;
          vec4 cloud = texture2D(uCloud, vTex + vec2(0.0, -vAge * 0.07));
          float wisp = texture2D(uCloud, vTex * 2.6 + vec2(0.31, -uTime * 0.11)).g;
          float body = 1.0 - r2;
          float toon = vForm.x;
          float lumps = mix(0.12 + 1.1 * cloud.r, 0.45 + 0.5 * cloud.r, vTouch.y);
          float density = sqrt(body) * lumps + (wisp - 0.5) * 0.3 * (1.0 - toon) * (1.0 - vTouch.y);
          float edge = mix(vForm.y + 0.1, mix(1.08, 0.5, toon), pow(vAge, 1.2));
          float soft = mix(mix(0.08, 0.2, vTouch.x), max(0.008, fwidth(density) * 0.9), toon);
          float alpha = smoothstep(edge - soft, edge + soft, density);
          if (alpha < 0.004) discard;

          vec2 slope = mat2(vTurn.x, -vTurn.y, vTurn.y, vTurn.x) * (cloud.ba - 0.5) * 2.0;
          vec3 n = normalize(vec3(vUv * 0.85 - slope * mix(0.9, 0.35, max(toon, vTouch.y)), sqrt(body) + 0.25));
          float sun = dot(n, uSunDir);
          float soft_sun = clamp(sun * 0.6 + 0.4, 0.0, 1.0);
          float band_sun = 0.2 + 0.5 * smoothstep(-0.1, -0.04, sun) + 0.3 * smoothstep(0.45, 0.5, sun);
          sun = mix(soft_sun, band_sun, toon);
          vec3 grey = mix(vec3(0.55, 0.57, 0.62), vec3(0.028, 0.028, 0.034), vLook.z);
          vec3 albedo = mix(grey, vTint.rgb, vTint.a);
          vec3 ambient = mix(uGround, uSky, n.y * 0.5 + 0.5) + 0.25;
          ambient = mix(vec3(dot(ambient, vec3(0.3, 0.59, 0.11))), ambient, 0.5);
          vec3 daylight = mix(vec3(dot(uSun, vec3(0.3, 0.59, 0.11))), uSun, 0.5);
          vec2 off = vWorld - uFlash.xy;
          vec3 flash = uFlashColor * uFlash.w / (1.0 + dot(off, off) / 4000.0) * (0.6 - 0.4 * n.y);
          vec3 color = albedo * (ambient + daylight * sun * 0.8 + flash);

          float hot = vLook.x * pow(1.0 - clamp(vAge / max(vLook.y, 0.01), 0.0, 1.0), 1.6);
          float depth = clamp((density - edge) / 0.55, 0.0, 1.0);
          float temp = hot * (0.15 + 0.95 * depth + (wisp - 0.5) * 0.3 * (1.0 - toon));
          bool banded = toon > 0.5;
          float burning = banded ? step(0.2, temp) : smoothstep(0.04, 0.16, temp);
          color = mix(color, banded ? cartoon(temp) : fire(temp), burning);
          color *= 1.0 - toon * 0.6 * (1.0 - smoothstep(edge, edge + max(0.03, fwidth(density) * 2.0), density));
          if (uGlowPass > 0.5) color = burning * (banded ? cartoon(temp) * 0.45 : fire(temp));
          float o = alpha * vLook.w * (1.0 - toon * smoothstep(0.88, 1.0, vAge));
          ${finish('color', 'o', 'o * (1.0 - 0.3 * burning)')}
        }`,
      ...PREMULTIPLIED,
    }), order, clock);
  }

  add(b: Billow): void {
    const born = this.clock.value + (b.delay ?? 0);
    this.write(born + b.life,
      [b.x, b.y, b.z ?? 8, born],
      [b.vx ?? 0, b.vy ?? 0, b.drag ?? 2, b.rise ?? 10],
      [b.life, b.size, b.grow ?? 0.8, Math.random()],
      [b.heat ?? 0, b.burn ?? 0.4, b.dark ?? 0.4, b.opacity ?? 0.9],
      b.tint ? [b.tint[0], b.tint[1], b.tint[2], 1] : [0, 0, 0, 0],
      [b.toon ?? 0, b.spin ?? 0, b.tall ?? 1, b.thin ?? 0.05],
      [b.soft ?? 0, b.smooth ?? 0, 0, 0],
    );
  }
}

/** A spark, a lava drop, a clod of dirt or a grain of powder: thrown, slowed, pulled down, and at rest where it lands. */
export interface Spark {
  x: number; y: number; z?: number;
  vx: number; vy: number; vz?: number;
  delay?: number;
  life: number;
  /** The colour it burns (or, if solid, simply is), in linear light. */
  color: RGB;
  size?: number;
  /** Streak length per unit of speed, in seconds. */
  stretch?: number;
  drag?: number;
  /** Share of gravity: 1 falls like a stone, 0.1 drifts like ash. */
  gravity?: number;
  /** Brightness at its hottest; above 3 it blooms. */
  glow?: number;
  /** Seconds it stays white hot. */
  cool?: number;
  /** 0 is light, 1 is matter: painted and lit, not glowing. */
  solid?: number;
  twinkle?: number;
  shrink?: number;
  /** Seconds after which it rests on the ground. */
  land?: number;
}

export class Sparks extends Field {
  constructor(parent: THREE.Object3D, max: number, order: number, clock: { value: number }, wind: { value: number }, light: { value: THREE.Color }) {
    super(parent, max, ['s0', 's1', 's2', 's3', 's4', 's5'], new THREE.ShaderMaterial({
      uniforms: { uTime: clock, uWind: wind, uGravity: { value: GRAVITY }, uLight: light, uGlowPass: GLOW_PASS },
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uWind;
        uniform float uGravity;
        uniform vec3 uLight;
        attribute vec4 s0; // x y z born
        attribute vec4 s1; // vx vy vz drag
        attribute vec4 s2; // r g b life
        attribute vec4 s3; // size stretch gravity glow
        attribute vec4 s4; // seed cool solid land
        attribute vec4 s5; // twinkle shrink - -
        varying vec2 vUv;
        varying float vTail;
        varying vec3 vColor;
        varying float vAlpha;
        varying float vSolid;
        void main() {
          float t = uTime - s0.w;
          if (t < 0.0 || t >= s2.w) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
          float age = t / s2.w;
          float flight = min(t, s4.w);
          float k = max(s1.w, 0.0001);
          vec3 g = vec3(uWind, -uGravity * s3.z, 0.0);
          float e = exp(-k * flight);
          vec3 drift = g / k;
          vec3 pos = s0.xyz + drift * flight + (s1.xyz - drift) * (1.0 - e) / k;
          vec3 vel = t < s4.w ? drift + (s1.xyz - drift) * e : vec3(0.0);
          float speed = length(vel.xy);
          vec2 dir = speed > 0.001 ? vel.xy / speed : vec2(1.0, 0.0);
          vec2 side = vec2(-dir.y, dir.x);
          float hs = s3.x * 0.5 * (1.0 - s5.y * age);
          float tail = min(speed * s3.y, 80.0);
          float along = mix(-(hs + tail), hs, position.x * 0.5 + 0.5);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(pos + vec3(dir * along + side * position.y * hs, 0.0), 1.0);
          vUv = vec2(along / hs, position.y);
          vTail = tail / hs;
          float heat = 1.0 - smoothstep(0.0, max(s4.y, 0.001), t);
          float cool = smoothstep(0.3, 1.0, age);
          vec3 hotColor = mix(s2.rgb, vec3(1.0, 0.9, 0.75), heat * 0.85);
          hotColor = mix(hotColor, vec3(0.45, 0.03, 0.005), cool * 0.85) * s3.w * (1.0 - 0.8 * cool);
          vSolid = s4.z;
          vColor = mix(hotColor, s2.rgb * uLight, s4.z);
          float blink = fract(sin(floor(t * 20.0) * 12.9898 + s4.x * 78.233) * 43758.5453);
          vAlpha = smoothstep(0.0, 0.02, t) * (1.0 - smoothstep(0.75, 1.0, age)) * mix(1.0, step(0.35, blink) * 1.4, s5.x * smoothstep(0.2, 0.5, age));
        }`,
      fragmentShader: /* glsl */ `
        uniform float uGlowPass;
        varying vec2 vUv;
        varying float vTail;
        varying vec3 vColor;
        varying float vAlpha;
        varying float vSolid;
        void main() {
          float d = length(vUv);
          float fade = 1.0;
          if (vUv.x < 0.0 && vTail > 0.05) {
            float f = clamp(-vUv.x / (vTail + 1.0), 0.0, 1.0);
            d = abs(vUv.y) / mix(1.0, 0.12, f);
            fade = 1.0 - f * f;
          }
          float a = smoothstep(1.0, mix(0.35, 0.8, vSolid), d) * fade * vAlpha;
          if (a < 0.003) discard;
          vec3 c = vColor * (1.0 - uGlowPass * vSolid);
          ${finish('c', 'a', 'a * mix(0.25, 1.0, vSolid)')}
        }`,
      ...PREMULTIPLIED,
    }), order, clock);
  }

  add(s: Spark): void {
    const born = this.clock.value + (s.delay ?? 0);
    this.write(born + s.life,
      [s.x, s.y, s.z ?? 12, born],
      [s.vx, s.vy, s.vz ?? 0, s.drag ?? 1.2],
      [s.color[0], s.color[1], s.color[2], s.life],
      [s.size ?? 3, s.stretch ?? 0.04, s.gravity ?? 0.5, s.glow ?? 4],
      [Math.random(), s.cool ?? 0.06, s.solid ?? 0, s.land ?? 1e4],
      [s.twinkle ?? 0, s.shrink ?? 0.3, 0, 0],
    );
  }
}

/** A scrap of paper confetti: thrown, then tumbling, flipping and fluttering down. */
export interface Scrap {
  x: number; y: number;
  vx: number; vy: number;
  delay?: number;
  life: number;
  color: RGB;
  size: number;
}

export class Confetti extends Field {
  constructor(parent: THREE.Object3D, max: number, order: number, clock: { value: number }, wind: { value: number }, light: { value: THREE.Color }) {
    super(parent, max, ['c0', 'c1', 'c2', 'c3'], new THREE.ShaderMaterial({
      uniforms: { uTime: clock, uWind: wind, uGravity: { value: GRAVITY }, uLight: light },
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uWind;
        uniform float uGravity;
        uniform vec3 uLight;
        attribute vec4 c0; // x y z born
        attribute vec4 c1; // vx vy spin drag
        attribute vec4 c2; // r g b life
        attribute vec4 c3; // size seed - -
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          float t = uTime - c0.w;
          if (t < 0.0 || t >= c2.w) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
          float k = c1.w;
          vec2 g = vec2(uWind, -uGravity * 0.5);
          float e = exp(-k * t);
          vec2 drift = g / k;
          vec2 p = c0.xy + drift * t + (c1.xy - drift) * (1.0 - e) / k;
          p.x += sin(t * 4.5 + c3.y * 40.0) * 9.0 * (1.0 - e);
          float a = c1.z * t + c3.y * 6.283;
          float flip = cos(c1.z * 1.6 * t + c3.y * 9.0);
          vec2 q = position.xy * vec2(c3.x * flip, c3.x * 0.55);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p + vec2(q.x * cos(a) - q.y * sin(a), q.x * sin(a) + q.y * cos(a)), c0.z, 1.0);
          vColor = c2.rgb * uLight * (0.45 + 0.55 * abs(flip)) + c2.rgb * pow(abs(flip), 24.0) * 2.5;
          vAlpha = 1.0 - smoothstep(0.85, 1.0, t / c2.w);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          ${finish('vColor', 'vAlpha', 'vAlpha')}
        }`,
      ...PREMULTIPLIED,
      side: THREE.DoubleSide,
    }), order, clock);
  }

  add(s: Scrap): void {
    const born = this.clock.value + (s.delay ?? 0);
    this.write(born + s.life,
      [s.x, s.y, 14, born],
      [s.vx, s.vy, (4 + Math.random() * 7) * (Math.random() < 0.5 ? -1 : 1), 2.4],
      [s.color[0], s.color[1], s.color[2], s.life],
      [s.size, Math.random(), 0, 0],
    );
  }
}

/** How a smoke wake looks: its width, how it swells and rises, how long it lingers, and its shade. */
export interface WakeLook {
  width: number;
  grow: number;
  life: number;
  rise?: number;
  dark?: number;
  tint?: RGB;
  opacity?: number;
}

/**
 * The smoke a round leaves in the air: one continuous ribbon laid along its path. Each point remembers when it was
 * laid, so the old end has swollen, risen and broken into wisps while the new end is still a thin line.
 */
export class Wake {
  readonly mesh: THREE.Mesh;
  private readonly clock: { value: number };
  private readonly life: number;
  private readonly cap: number;
  private readonly center: Float32Array;
  private readonly tangent: Float32Array;
  private readonly born: Float32Array;
  private readonly along: Float32Array;
  private count = 0;
  private length = 0;

  constructor(parent: THREE.Object3D, look: WakeLook, clock: { value: number }, wind: { value: number }, cloud: THREE.Texture, shade: Shade, cap = 700) {
    this.clock = clock;
    this.life = look.life;
    this.cap = cap;
    this.center = new Float32Array(cap * 4);
    this.tangent = new Float32Array(cap * 4);
    this.born = new Float32Array(cap * 2);
    this.along = new Float32Array(cap * 2);
    const side = new Float32Array(cap * 2).map((_, i) => (i % 2 ? 1 : -1));
    const index: number[] = [];
    for (let i = 0; i < cap - 1; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(cap * 6), 3));
    geo.setAttribute('center', new THREE.BufferAttribute(this.center, 2));
    geo.setAttribute('tangent', new THREE.BufferAttribute(this.tangent, 2));
    geo.setAttribute('born', new THREE.BufferAttribute(this.born, 1));
    geo.setAttribute('along', new THREE.BufferAttribute(this.along, 1));
    geo.setAttribute('side', new THREE.BufferAttribute(side, 1));
    geo.setIndex(index);
    geo.setDrawRange(0, 0);
    const tint = look.tint ?? [0, 0, 0];
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: clock, uWind: wind, uCloud: { value: cloud }, ...shade,
        uLife: { value: look.life }, uWidth: { value: look.width }, uGrow: { value: look.grow }, uRise: { value: look.rise ?? 6 },
        uShade: { value: new THREE.Vector4(tint[0], tint[1], tint[2], look.tint ? 1 : 0) }, uDark: { value: look.dark ?? 0.3 },
        uOpacity: { value: look.opacity ?? 0.8 }, uSeed: { value: Math.random() },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uWind;
        uniform float uLife;
        uniform float uWidth;
        uniform float uGrow;
        uniform float uRise;
        attribute vec2 center;
        attribute vec2 tangent;
        attribute float born;
        attribute float along;
        attribute float side;
        varying vec2 vTex;
        varying float vSide;
        varying float vAge;
        varying vec2 vAcross;
        void main() {
          float t = max(0.0, uTime - born);
          float age = clamp(t / uLife, 0.0, 1.0);
          float w = uWidth * (0.3 + uGrow * (1.0 - exp(-3.5 * age)));
          vec2 perp = vec2(-tangent.y, tangent.x);
          vec2 p = center + perp * side * w + vec2(uWind * 0.6, uRise) * t * t * 0.5;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 0.0, 1.0);
          vTex = vec2(along, side * w) * 0.045;
          vSide = side;
          vAge = age;
          vAcross = perp;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uCloud;
        uniform float uSeed;
        uniform vec3 uSun;
        uniform vec3 uSunDir;
        uniform vec3 uSky;
        uniform vec3 uGround;
        uniform vec4 uShade;
        uniform float uDark;
        uniform float uOpacity;
        varying vec2 vTex;
        varying float vSide;
        varying float vAge;
        varying vec2 vAcross;
        void main() {
          float across = 1.0 - vSide * vSide;
          vec4 cloud = texture2D(uCloud, vTex + uSeed);
          float wisp = texture2D(uCloud, vTex * 2.3 + uSeed * 1.7).g;
          float density = sqrt(across) * (0.15 + 1.05 * cloud.r) + (wisp - 0.5) * 0.25;
          float edge = mix(0.16, 1.05, pow(vAge, 0.85));
          float a = smoothstep(edge - 0.07, edge + 0.07, density) * uOpacity * smoothstep(0.0, 0.02, vAge);
          if (a < 0.004) discard;
          vec3 n = normalize(vec3(vAcross * vSide * 0.9 - (cloud.ba - 0.5) * 1.4, sqrt(across) + 0.25));
          float sun = clamp(dot(n, uSunDir) * 0.6 + 0.4, 0.0, 1.0);
          vec3 albedo = mix(mix(vec3(0.55, 0.57, 0.62), vec3(0.028, 0.028, 0.034), uDark), uShade.rgb, uShade.a);
          vec3 light = mix(uGround, uSky, n.y * 0.5 + 0.5) + 0.25 + uSun * sun * 0.8;
          vec3 color = albedo * mix(vec3(dot(light, vec3(0.3, 0.59, 0.11))), light, 0.5);
          ${finish('color', 'a', 'a')}
        }`,
      ...PREMULTIPLIED,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(geo, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 15;
    parent.add(this.mesh);
  }

  /** Clock time when the last laid point has thinned away. */
  get end(): number {
    return this.count ? this.born[(this.count - 1) * 2]! + this.life : 0;
  }

  /** Lays the wake up to (x, y), adding points no more than `step` apart. */
  add(x: number, y: number, step = 3): void {
    const prev = this.count ? { x: this.center[(this.count - 1) * 4]!, y: this.center[(this.count - 1) * 4 + 1]! } : null;
    if (!prev) return this.point(x, y, 1, 0);
    const d = Math.hypot(x - prev.x, y - prev.y);
    if (d < 0.5) return;
    const n = Math.ceil(d / step);
    for (let i = 1; i <= n; i++) this.point(prev.x + ((x - prev.x) * i) / n, prev.y + ((y - prev.y) * i) / n, (x - prev.x) / d, (y - prev.y) / d);
  }

  private point(x: number, y: number, tx: number, ty: number): void {
    if (this.count >= this.cap) return;
    const i = this.count++;
    if (i) this.length += Math.hypot(x - this.center[(i - 1) * 4]!, y - this.center[(i - 1) * 4 + 1]!);
    if (i === 1) this.tangent.set([tx, ty, tx, ty], 0);
    this.center.set([x, y, x, y], i * 4);
    this.tangent.set([tx, ty, tx, ty], i * 4);
    this.born.set([this.clock.value, this.clock.value], i * 2);
    this.along.set([this.length, this.length], i * 2);
    const geo = this.mesh.geometry;
    for (const name of ['center', 'tangent', 'born', 'along']) {
      const attr = geo.attributes[name] as THREE.BufferAttribute;
      attr.addUpdateRange(Math.max(0, i - 1) * attr.itemSize * 2, attr.itemSize * 4);
      attr.needsUpdate = true;
    }
    geo.setDrawRange(0, Math.max(0, i) * 6);
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

/* ============================================================== lightning */

/**
 * A stroke of lightning: a white-hot core in a coloured glow, laid along a fractal path (each half of the line is
 * kinked again and again, finer each time), so it forks and wanders like the real thing.
 */
export class Bolt {
  readonly mesh: THREE.Mesh;
  private readonly positions: Float32Array;
  private readonly n: number;
  private readonly material: THREE.ShaderMaterial;
  private readonly path: Float32Array;

  constructor(parent: THREE.Object3D, glow: RGB, core = 7, levels = 5) {
    this.n = (1 << levels) + 1;
    this.path = new Float32Array(this.n * 2);
    this.positions = new Float32Array(this.n * 2 * 3);
    const across = new Float32Array(this.n * 2);
    const index: number[] = [];
    for (let i = 0; i < this.n; i++) {
      across[i * 2] = -1;
      across[i * 2 + 1] = 1;
      if (i < this.n - 1) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geo.setAttribute('across', new THREE.BufferAttribute(across, 1));
    geo.setIndex(index);
    this.material = new THREE.ShaderMaterial({
      uniforms: { uGlow: { value: new THREE.Vector3(...glow) }, uCore: { value: core }, uAlpha: { value: 1 } },
      vertexShader: /* glsl */ `
        attribute float across;
        varying float vAcross;
        void main() { vAcross = across; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uGlow;
        uniform float uCore;
        uniform float uAlpha;
        varying float vAcross;
        void main() {
          float x = abs(vAcross);
          float core = 1.0 - smoothstep(0.12, 0.3, x);
          float glow = exp(-x * x * 3.5);
          vec3 c = uGlow * glow * 1.6 + vec3(uCore) * core;
          ${finish('c', 'uAlpha', 'max(core, glow * 0.6) * 0.7 * uAlpha')}
        }`,
      ...PREMULTIPLIED,
      depthTest: false,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 24;
    parent.add(this.mesh);
  }

  /** Lays the bolt from a to b along a fresh path; returns the path's points (x, y pairs). */
  strike(ax: number, ay: number, bx: number, by: number, width: number, jag = 0.22, z = 14): Float32Array {
    const p = this.path;
    const last = this.n - 1;
    p[0] = ax;
    p[1] = ay;
    p[last * 2] = bx;
    p[last * 2 + 1] = by;
    for (let step = last, amp = jag; step > 1; step >>= 1, amp *= 0.56) {
      for (let i = step >> 1; i < last; i += step) {
        const l = i - (step >> 1);
        const r = i + (step >> 1);
        const dx = p[r * 2]! - p[l * 2]!;
        const dy = p[r * 2 + 1]! - p[l * 2 + 1]!;
        const off = (Math.random() - 0.5) * 2 * amp;
        p[i * 2] = (p[l * 2]! + p[r * 2]!) / 2 - dy * off;
        p[i * 2 + 1] = (p[l * 2 + 1]! + p[r * 2 + 1]!) / 2 + dx * off;
      }
    }
    for (let i = 0; i < this.n; i++) {
      const j = Math.min(last, i + 1);
      const k = Math.max(0, i - 1);
      const tx = p[j * 2]! - p[k * 2]!;
      const ty = p[j * 2 + 1]! - p[k * 2 + 1]!;
      const tl = Math.hypot(tx, ty) || 1;
      const w = width * (1 - 0.6 * (i / last));
      this.positions.set([p[i * 2]! + (ty / tl) * w, p[i * 2 + 1]! - (tx / tl) * w, z, p[i * 2]! - (ty / tl) * w, p[i * 2 + 1]! + (tx / tl) * w, z], i * 6);
    }
    (this.mesh.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    return p;
  }

  set alpha(a: number) {
    this.material.uniforms.uAlpha!.value = a;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

/* ============================================================== shield */

/**
 * A tank's energy shield: a dome of hexagonal cells with a glowing rim. It builds up cell by cell from the ground,
 * ripples out from wherever something strikes it, dents there and springs back, and gives way cell by cell.
 */
export class Bubble {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;
  private readonly hits: THREE.Vector4[];
  private readonly clock: { value: number };
  private next = 0;

  constructor(parent: THREE.Object3D, cloud: THREE.Texture, clock: { value: number }, color: RGB) {
    this.clock = clock;
    this.hits = Array.from({ length: 3 }, () => new THREE.Vector4(0, 1, 0, -1));
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: clock, uCloud: { value: cloud }, uColor: { value: new THREE.Vector3(...color) }, uHits: { value: this.hits },
        uReveal: { value: 0 }, uBreak: { value: 0 }, uAlpha: { value: 1 }, uWobble: { value: 0 },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform vec4 uHits[3];
        uniform float uWobble;
        varying vec3 vLocal;
        varying vec3 vNormal;
        varying vec3 vView;
        void main() {
          vec3 n = normalize(position);
          float push = 0.0;
          for (int i = 0; i < 3; i++) {
            float age = uTime - uHits[i].w;
            if (uHits[i].w < 0.0 || age < 0.0) continue;
            push += pow(max(0.0, dot(n, uHits[i].xyz)), 8.0) * exp(-age * 7.0) * 0.22;
          }
          vec3 p = n * (1.0 - push + sin(uTime * 19.0 + n.y * 4.0 + n.x * 3.0) * uWobble * 0.035);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          vLocal = n;
          vNormal = normalize(normalMatrix * n);
          vView = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uCloud;
        uniform float uTime;
        uniform vec3 uColor;
        uniform vec4 uHits[3];
        uniform float uReveal;
        uniform float uBreak;
        uniform float uAlpha;
        varying vec3 vLocal;
        varying vec3 vNormal;
        varying vec3 vView;
        vec4 hex(vec2 p) {
          const vec2 s = vec2(1.0, 1.7320508);
          vec4 c = floor(vec4(p, p - vec2(0.5, 1.0)) / s.xyxy) + 0.5;
          vec4 h = vec4(p - c.xy * s, p - (c.zw + 0.5) * s);
          return dot(h.xy, h.xy) < dot(h.zw, h.zw) ? vec4(h.xy, c.xy) : vec4(h.zw, c.zw + 0.5);
        }
        void main() {
          float rim = pow(1.0 - abs(dot(vNormal, vView)), 2.4);
          vec4 h = hex(vLocal.xy * 4.6);
          vec2 a = abs(h.xy);
          float line = 1.0 - smoothstep(0.015, 0.06, 0.5 - max(dot(a, vec2(0.5, 0.8660254)), a.x));
          float cell = fract(sin(dot(h.zw, vec2(127.1, 311.7))) * 43758.5453);
          float lit = uReveal * 1.3 - (vLocal.y * 0.5 + 0.5) - cell * 0.2;
          float shown = step(0.0, lit);
          float fresh = shown * (1.0 - smoothstep(0.0, 0.18, lit));
          float wave = 0.0;
          float hot = 0.0;
          for (int i = 0; i < 3; i++) {
            float age = uTime - uHits[i].w;
            if (uHits[i].w < 0.0 || age < 0.0) continue;
            float angle = acos(clamp(dot(vLocal, uHits[i].xyz), -1.0, 1.0));
            wave += exp(-pow((angle - age * 5.0) * 4.0, 2.0)) * exp(-age * 1.6);
            hot += exp(-angle * 4.5) * exp(-age * 4.0);
          }
          float gone = step(cell * 0.75 + 0.25, uBreak);
          float flare = smoothstep(cell * 0.75, cell * 0.75 + 0.25, uBreak) * (1.0 - gone);
          float flow = texture2D(uCloud, vLocal.xy * 0.6 + vec2(uTime * 0.02, -uTime * 0.04)).g;
          float energy = rim * 2.0 + line * (0.45 + rim * 1.2 + flow * 0.4 + wave * 2.4) + wave * 0.45 + hot * 3.0 + flare * 2.6 + fresh * 2.5;
          float cover = clamp((rim * 0.65 + line * 0.4 + 0.07 + wave * 0.25 + hot * 0.5 + flare * 0.4 + fresh * 0.4) * shown * (1.0 - gone) * uAlpha, 0.0, 1.0);
          vec3 c = uColor * energy;
          ${finish('c', 'cover', 'cover * 0.35')}
        }`,
      ...PREMULTIPLIED,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), this.material);
    this.mesh.renderOrder = 21;
    this.mesh.visible = false;
    parent.add(this.mesh);
  }

  /** How much of the dome has built up, 0 to 1, from the ground upward. */
  set reveal(v: number) {
    this.material.uniforms.uReveal!.value = v;
  }

  /** How far it has given way, 0 to 1, cell by cell. */
  set shatter(v: number) {
    this.material.uniforms.uBreak!.value = v;
  }

  set alpha(v: number) {
    this.material.uniforms.uAlpha!.value = v;
  }

  set wobble(v: number) {
    this.material.uniforms.uWobble!.value = v;
  }

  /** Something struck the dome from `dir`, a unit vector from its centre in its own space. */
  strike(dir: THREE.Vector3): void {
    this.hits[this.next]!.set(dir.x, dir.y, dir.z, this.clock.value);
    this.next = (this.next + 1) % this.hits.length;
  }
}

/* ============================================================== ground marks */

/** What a blast leaves on the ground: soot, lava cooling in its cracks, a plasma burn, or a splash of Holi colour. */
export type Mark = 'soot' | 'lava' | 'plasma' | 'powder';
const MARK: Record<Mark, number> = { soot: 0, lava: 1, plasma: 2, powder: 3 };

/** A patch laid over the terrain round a blast, re-fitted each frame so it settles into the crater as it is dug. */
export class Scar {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;
  private static readonly COLS = 28;
  private static readonly ROWS = 7;

  constructor(parent: THREE.Object3D, cloud: THREE.Texture, x: number, radius: number, mark: Mark, tint: RGB, light: { value: THREE.Color }, front: number) {
    const { COLS, ROWS } = Scar;
    const geo = new THREE.PlaneGeometry(1, 1, COLS, ROWS);
    const p = geo.attributes.position as THREE.BufferAttribute;
    const local = new Float32Array(p.count * 2);
    const z0 = -radius * 0.8;
    const z1 = Math.min(radius * 0.8, front - 1.5);
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) + 0.5;
      const z = z1 - (p.getY(i) + 0.5) * (z1 - z0);
      p.setXYZ(i, x - radius + u * radius * 2, 0, z);
      local[i * 2] = u * 2 - 1;
      local[i * 2 + 1] = z / radius;
    }
    geo.setAttribute('local', new THREE.BufferAttribute(local, 2));
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uCloud: { value: cloud }, uAge: { value: 0 }, uLife: { value: 8 }, uKind: { value: MARK[mark] },
        uTint: { value: new THREE.Vector3(...tint) }, uSeed: { value: Math.random() }, uLight: light, uGlowPass: GLOW_PASS,
      },
      vertexShader: /* glsl */ `
        attribute vec2 local;
        varying vec2 vLocal;
        void main() { vLocal = local; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uCloud;
        uniform float uAge;
        uniform float uLife;
        uniform float uKind;
        uniform vec3 uTint;
        uniform float uSeed;
        uniform vec3 uLight;
        uniform float uGlowPass;
        varying vec2 vLocal;
        void main() {
          float d = length(vLocal);
          float n = texture2D(uCloud, vLocal * 0.42 + uSeed).r;
          float mask = 1.0 - smoothstep(0.3, 1.0, d + (n - 0.5) * 0.6);
          float a = mask * (1.0 - smoothstep(0.55 * uLife, uLife, uAge));
          vec3 c = vec3(0.0);
          float share = 1.0;
          float cover = a * 0.8;
          if (uKind > 0.5 && uKind < 2.5) {
            float plasma = step(1.5, uKind);
            float spread = smoothstep(0.0, mix(0.5, 0.15, plasma), uAge);
            float f = texture2D(uCloud, vLocal * 0.7 + uSeed * 3.1).g;
            float vein = 1.0 - smoothstep(0.0, mix(0.05, 0.035, plasma), abs(f - 0.5));
            float hot = exp(-uAge * mix(0.42, 1.3, plasma)) * mask;
            float reach = 1.0 - smoothstep(spread * 0.9, spread, d);
            c = uTint * (vein * reach * 7.0 + (1.0 - smoothstep(0.0, 0.42, d)) * 2.5 * (1.0 - plasma)) * hot;
          }
          if (uKind > 2.5) {
            c = uTint * uLight * (1.0 - uGlowPass);
            share = a;
            cover = a * 0.92;
          }
          ${finish('c', 'share', 'cover')}
        }`,
      ...PREMULTIPLIED,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    parent.add(this.mesh);
  }

  /** Lays the patch over the ground as it is now. */
  fit(surface: (x: number, z: number) => number): void {
    const p = this.mesh.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) p.setY(i, surface(p.getX(i), p.getZ(i)) + 0.9);
    p.needsUpdate = true;
  }

  set age(t: number) {
    this.material.uniforms.uAge!.value = t;
  }

  set life(t: number) {
    this.material.uniforms.uLife!.value = t;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
