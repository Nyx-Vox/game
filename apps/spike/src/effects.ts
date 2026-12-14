/**
 * Pooled, thin-instanced combat effects (05 §4 caps per tier). Cosmetic only:
 * driven by sim events, never feeding back into the sim.
 */
import { Color3, Constants, DynamicTexture, Matrix, Mesh, MeshBuilder, Scene, StandardMaterial, Texture, VertexData } from "@babylonjs/core";

/** Soft radial falloff shared by every particle pool, so sparks and flashes read as glows, not squares. */
const softTex = new WeakMap<Scene, Texture>();
function soft(scene: Scene): Texture {
  let t = softTex.get(scene);
  if (t) return t;
  const dt = new DynamicTexture("fx-soft", { width: 64, height: 64 }, scene, true);
  const ctx = dt.getContext() as CanvasRenderingContext2D;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.35, "rgba(255,255,255,0.8)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  dt.update();
  dt.hasAlpha = true;
  t = dt;
  softTex.set(scene, t);
  return t;
}

/** Muzzle-flash sprite: a small hot core with short irregular spikes (not a round glow). */
const starTex = new WeakMap<Scene, Texture>();
function star(scene: Scene): Texture {
  let t = starTex.get(scene);
  if (t) return t;
  const dt = new DynamicTexture("fx-star", { width: 128, height: 128 }, scene, true);
  const ctx = dt.getContext() as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, 128, 128);
  ctx.translate(64, 64);
  const spikes = [1, 0.55, 0.85, 0.5, 0.95, 0.6, 0.8, 0.45];
  ctx.beginPath();
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const r = i % 2 === 0 ? 60 * spikes[i / 2]! : 14;
    ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath();
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 60);
  g.addColorStop(0, "rgba(255,255,240,1)");
  g.addColorStop(0.25, "rgba(255,220,140,0.95)");
  g.addColorStop(0.6, "rgba(255,150,40,0.55)");
  g.addColorStop(1, "rgba(255,90,10,0)");
  ctx.fillStyle = g;
  ctx.fill();
  dt.update();
  dt.hasAlpha = true;
  t = dt;
  starTex.set(scene, t);
  return t;
}

/**
 * Tracer streak geometry: two crossed ribbons from z=-0.5 (tail) to z=+0.5 (head), UV v along the length.
 * The texture is a hot white-yellow head that fades into a warm, transparent tail; additive blend, no glow layer.
 */
export function tracerMesh(scene: Scene, style: { head: string; tail: string; width: number }): Mesh {
  const m = new Mesh("tracer", scene);
  const w = style.width / 2;
  const positions = [-w, 0, -0.5, w, 0, -0.5, w, 0, 0.5, -w, 0, 0.5, 0, -w, -0.5, 0, w, -0.5, 0, w, 0.5, 0, -w, 0.5];
  const uvs = [0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1];
  const indices = [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7];
  const vd = new VertexData();
  vd.positions = positions;
  vd.uvs = uvs;
  vd.indices = indices;
  vd.applyToMesh(m);
  // Teardrop streak (reference: short discrete warm projectiles, not beams): a round hot cream head that
  // tapers into a thin golden-orange tail. v=1 is the head.
  const H = 256;
  const Wd = 32;
  const tex = new DynamicTexture(`tracer-tex-${style.tail}`, { width: Wd, height: H }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const head = Color3.FromHexString(style.head);
  const tail = Color3.FromHexString(style.tail);
  const img = ctx.createImageData(Wd, H);
  for (let y = 0; y < H; y++) {
    const k = 1 - y / (H - 1); // 1 at the head end
    // Width profile: rounded cap over the last 12%, then a long taper.
    const cap = k > 0.88 ? Math.sqrt(Math.max(0, 1 - ((k - 0.88) / 0.12) ** 2)) : 1;
    const halfW = cap * (0.18 + 0.82 * Math.pow(Math.min(1, k / 0.88), 1.8));
    const c = Color3.Lerp(tail, head, Math.pow(Math.min(1, k / 0.88), 1.6));
    const a = Math.pow(Math.min(1, k / 0.88), 0.9);
    for (let x = 0; x < Wd; x++) {
      const across = Math.abs((x + 0.5) / (Wd / 2) - 1); // 0 centre .. 1 edge
      const inside = halfW <= 0 ? 0 : Math.max(0, 1 - across / halfW);
      const core = Math.pow(inside, 0.6);
      const i = (y * Wd + x) * 4;
      // The core whitens toward the head so it reads hot against the pale road.
      const wht = 0.3 * core * core * core * Math.min(1, k * 1.1);
      img.data[i] = Math.round(255 * Math.min(1, c.r + (1 - c.r) * wht));
      img.data[i + 1] = Math.round(255 * Math.min(1, c.g + (1 - c.g) * wht));
      img.data[i + 2] = Math.round(255 * Math.min(1, c.b + (1 - c.b) * wht * 0.8));
      img.data[i + 3] = Math.round(255 * a * core);
    }
  }
  ctx.putImageData(img, 0, 0);
  tex.update();
  tex.hasAlpha = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  const mat = new StandardMaterial("tracerMat", scene);
  mat.disableLighting = true;
  mat.emissiveTexture = tex;
  mat.opacityTexture = tex;
  // Babylon adds the emissive texture to emissiveColor, so the colour must be black or the streak bleaches to
  // white. The texture level keeps the hot head under the neutral tone mapper's highlight knee.
  mat.emissiveColor = Color3.Black();
  tex.level = 1.0;
  mat.diffuseColor = Color3.Black();
  mat.specularColor = Color3.Black();
  mat.backFaceCulling = false;
  // Alpha blend rather than additive: on the pale daylight road additive streaks wash out to white.
  mat.alphaMode = Constants.ALPHA_COMBINE;
  mat.disableDepthWrite = true;
  m.material = mat;
  m.isPickable = false;
  return m;
}

interface Particle { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; size: number; grow: number }

/** A pool of camera-facing-ish quads (crossed planes) drawn in one call. */
class Burst {
  readonly mesh: Mesh;
  private parts: Particle[] = [];
  private buf: Float32Array;
  constructor(scene: Scene, name: string, color: Color3, private cap: number, alpha = 1, crossed = true, opts: { tex?: Texture; additive?: boolean; lit?: boolean } = {}) {
    const m = new Mesh(name, scene);
    const vd = VertexData.CreatePlane({ size: 1, sideOrientation: Mesh.DOUBLESIDE });
    if (crossed) {
      const b = VertexData.CreatePlane({ size: 1, sideOrientation: Mesh.DOUBLESIDE });
      b.transform(Matrix.RotationY(Math.PI / 2));
      const c = VertexData.CreatePlane({ size: 1, sideOrientation: Mesh.DOUBLESIDE });
      c.transform(Matrix.RotationX(Math.PI / 2));
      vd.merge([b, c]);
    }
    vd.applyToMesh(m);
    const mat = new StandardMaterial(`${name}-mat`, scene);
    if (opts.lit) {
      // Smoke, dust and blood mist take the scene light so they read as matter, not glow.
      mat.diffuseColor = color;
      mat.emissiveColor = color.scale(0.35);
    } else {
      mat.emissiveColor = color;
      mat.diffuseColor = Color3.Black();
      mat.disableLighting = true;
    }
    mat.specularColor = Color3.Black();
    mat.alpha = alpha;
    mat.opacityTexture = opts.tex ?? soft(scene);
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    if (opts.additive) mat.alphaMode = Constants.ALPHA_ADD;
    m.material = mat;
    this.buf = new Float32Array(16 * cap);
    m.thinInstanceSetBuffer("matrix", this.buf, 16, false);
    m.thinInstanceCount = 0;
    m.alwaysSelectAsActiveMesh = true;
    m.isPickable = false;
    this.mesh = m;
  }
  clear(): void { this.parts = []; this.update(0); }
  emit(p: Particle): void {
    if (this.parts.length >= this.cap) this.parts.shift();
    this.parts.push(p);
  }
  update(dt: number): void {
    let n = 0;
    const keep: Particle[] = [];
    for (const p of this.parts) {
      p.life -= dt;
      if (p.life <= 0) continue;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.vy -= 6 * dt * (p.vy !== 0 ? 1 : 0);
      const k = 1 - p.life / p.max;
      const s = p.size * (1 + p.grow * k) * (p.grow < 0 ? 1 + p.grow * k : 1);
      this.buf.set([s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, p.x, p.y, p.z, 1], n * 16);
      n++;
      keep.push(p);
    }
    this.parts = keep;
    this.mesh.thinInstanceCount = n;
    this.mesh.thinInstanceBufferUpdated("matrix");
  }
}


/** Expanding flat rings on the ground (recruits, boss strikes). */
class Rings {
  readonly mesh: Mesh;
  private rings: Array<{ x: number; z: number; life: number; max: number; r0: number; r1: number }> = [];
  private buf: Float32Array;
  constructor(scene: Scene, name: string, color: Color3, private cap: number) {
    const m = MeshBuilder.CreateTorus(name, { diameter: 1, thickness: 0.06, tessellation: 24 }, scene);
    const mat = new StandardMaterial(`${name}-mat`, scene);
    mat.emissiveColor = color;
    mat.disableLighting = true;
    mat.alpha = 0.8;
    m.material = mat;
    this.buf = new Float32Array(16 * cap);
    m.thinInstanceSetBuffer("matrix", this.buf, 16, false);
    m.thinInstanceCount = 0;
    m.alwaysSelectAsActiveMesh = true;
    this.mesh = m;
  }
  emit(x: number, z: number, r0: number, r1: number, life: number): void {
    if (this.rings.length >= this.cap) this.rings.shift();
    this.rings.push({ x, z, life, max: life, r0, r1 });
  }
  update(dt: number): void {
    let n = 0;
    this.rings = this.rings.filter((r) => (r.life -= dt) > 0);
    for (const r of this.rings) {
      const k = 1 - r.life / r.max;
      const s = r.r0 + (r.r1 - r.r0) * k;
      this.buf.set([s, 0, 0, 0, 0, 1, 0, 0, 0, 0, s, 0, r.x, 0.05, r.z, 1], n++ * 16);
    }
    this.mesh.thinInstanceCount = n;
    this.mesh.thinInstanceBufferUpdated("matrix");
  }
}

/**
 * Contact shadows: one soft dark ground disc per character (all tiers, one draw call). Grounds the crowd
 * in daylight where cascaded shadow maps are too costly for 140 characters.
 */
export class Blobs {
  readonly mesh: Mesh;
  private buf: Float32Array;
  private n = 0;
  constructor(scene: Scene, private cap: number) {
    const m = MeshBuilder.CreateGround("fx-blob", { width: 1, height: 1 }, scene);
    const mat = new StandardMaterial("fx-blob-mat", scene);
    mat.diffuseColor = Color3.Black();
    mat.specularColor = Color3.Black();
    mat.emissiveColor = new Color3(0.02, 0.02, 0.03);
    mat.disableLighting = true;
    mat.opacityTexture = soft(scene);
    mat.alpha = 0.42;
    mat.disableDepthWrite = true;
    mat.zOffset = -2;
    m.material = mat;
    m.isPickable = false;
    this.buf = new Float32Array(16 * cap);
    m.thinInstanceSetBuffer("matrix", this.buf, 16, false);
    m.thinInstanceCount = 0;
    m.alwaysSelectAsActiveMesh = true;
    this.mesh = m;
  }
  begin(): void { this.n = 0; }
  add(x: number, z: number, r: number): void {
    if (this.n >= this.cap) return;
    const d = r * 2;
    this.buf.set([d, 0, 0, 0, 0, 1, 0, 0, 0, 0, d * 1.15, 0, x, 0.03, z, 1], this.n * 16);
    this.n++;
  }
  end(): void {
    this.mesh.thinInstanceCount = this.n;
    this.mesh.thinInstanceBufferUpdated("matrix");
  }
}

/** Dev collision view (ADR-0010): flat rings at true sim body radii; green soldiers, red zombies. */
export class ColliderRings {
  readonly mesh: Mesh;
  private buf: Float32Array;
  private col: Float32Array;
  private n = 0;
  constructor(scene: Scene, private cap: number) {
    const m = MeshBuilder.CreateTorus("dev-ring", { diameter: 2, thickness: 0.05, tessellation: 24 }, scene);
    const mat = new StandardMaterial("dev-ring-mat", scene);
    mat.disableLighting = true;
    mat.emissiveColor = Color3.White();
    mat.disableDepthWrite = true;
    mat.zOffset = -4;
    m.material = mat;
    m.isPickable = false;
    this.buf = new Float32Array(16 * cap);
    this.col = new Float32Array(4 * cap);
    m.thinInstanceSetBuffer("matrix", this.buf, 16, false);
    m.thinInstanceSetBuffer("color", this.col, 4, false);
    m.thinInstanceCount = 0;
    m.alwaysSelectAsActiveMesh = true;
    m.setEnabled(false);
    this.mesh = m;
  }
  begin(): void { this.n = 0; }
  add(x: number, z: number, r: number, red: boolean): void {
    if (this.n >= this.cap) return;
    this.buf.set([r, 0, 0, 0, 0, 1, 0, 0, 0, 0, r, 0, x, 0.06, z, 1], this.n * 16);
    this.col.set(red ? [1, 0.25, 0.2, 1] : [0.3, 1, 0.45, 1], this.n * 4);
    this.n++;
  }
  end(on: boolean): void {
    this.mesh.setEnabled(on);
    this.mesh.thinInstanceCount = on ? this.n : 0;
    if (on) { this.mesh.thinInstanceBufferUpdated("matrix"); this.mesh.thinInstanceBufferUpdated("color"); }
  }
}

export class Effects {
  private flashes: Burst;
  private sparks: Burst;
  private dust: Burst;
  private blasts: Burst;
  private rings: Rings;
  private strikeRings: Rings;
  private hits: Burst;
  private smoke: Burst;
  private blastsThisFrame = 0;
  private rnd = 1;

  constructor(scene: Scene, cap: number) {
    this.flashes = new Burst(scene, "fx-flash", new Color3(1, 0.72, 0.32), cap, 1, true, { tex: star(scene), additive: true });
    this.sparks = new Burst(scene, "fx-spark", new Color3(1, 0.7, 0.3), cap * 2, 1, true, { additive: true });
    this.dust = new Burst(scene, "fx-dust", new Color3(0.34, 0.31, 0.27), cap, 0.25, true, { lit: true });
    this.blasts = new Burst(scene, "fx-blast", new Color3(1, 0.55, 0.2), Math.max(16, cap / 4), 0.8, true, { tex: star(scene), additive: true });
    this.hits = new Burst(scene, "fx-hit", new Color3(0.32, 0.03, 0.03), cap * 2, 0.85, true, { lit: true });
    this.smoke = new Burst(scene, "fx-smoke", new Color3(0.7, 0.7, 0.68), cap / 2, 0.3, true, { lit: true });
    this.rings = new Rings(scene, "fx-recruit", Color3.FromHexString("#42b8ad"), 48);
    this.strikeRings = new Rings(scene, "fx-strike", Color3.FromHexString("#ff5a4f"), 8);
  }

  private r(): number {
    this.rnd = (this.rnd * 1103515245 + 12345) & 0x7fffffff;
    return this.rnd / 0x7fffffff;
  }

  /**
   * Muzzle flash at the rifle tip (x, z already include the muzzle offset). It lives for ~3 frames and
   * rides forward with the squad (vz) so it stays on the barrel.
   */
  muzzle(x: number, y: number, z: number, size = 0.32, big = false, vz = 5): void {
    this.flashes.emit({ x, y, z, vx: 0, vy: 0, vz, life: 0.05, max: 0.05, size: size * (0.75 + this.r() * 0.5), grow: -0.5 });
    if (big && this.r() < 0.5) this.smoke.emit({ x, y: y + 0.05, z: z + 0.15, vx: 0, vy: 0.6, vz: vz + 0.5, life: 0.4, max: 0.4, size: 0.18, grow: 2 });
  }

  /** Bullet hit on a zombie: a dark blood puff plus one or two tiny sparks; splash adds a compact blast. */
  impact(x: number, z: number, big: boolean, y = 1.1): void {
    this.hits.emit({ x, y, z: z - 0.15, vx: 0, vy: 0, vz: 0, life: 0.14, max: 0.14, size: 0.13, grow: 1.2 });
    for (let i = 0; i < 2; i++) this.hits.emit({ x, y, z: z - 0.1, vx: (this.r() - 0.5) * 2.5, vy: 0.5 + this.r() * 1.5, vz: 0.5 + this.r(), life: 0.25, max: 0.25, size: 0.045, grow: 0 });
    if (this.r() < 0.5) this.sparks.emit({ x, y, z: z - 0.2, vx: (this.r() - 0.5) * 3, vy: 0.8 + this.r() * 1.8, vz: -this.r() * 2, life: 0.12, max: 0.12, size: 0.05, grow: -0.6 });
    if (big) {
      this.blasts.emit({ x, y: 0.8, z, vx: 0, vy: 0, vz: 0, life: 0.22, max: 0.22, size: 0.7, grow: 1.6 });
      this.smoke.emit({ x, y: 0.9, z, vx: 0, vy: 0.9, vz: 0, life: 0.8, max: 0.8, size: 0.6, grow: 2 });
      for (let i = 0; i < 4; i++) this.sparks.emit({ x, y: 0.6, z, vx: (this.r() - 0.5) * 6, vy: 2 + this.r() * 3, vz: (this.r() - 0.5) * 6, life: 0.3, max: 0.3, size: 0.06, grow: -0.5 });
      this.blastsThisFrame++;
    }
  }

  /** Splash impacts since the last call (for throttled explosion audio). */
  takeBlasts(): number { const n = this.blastsThisFrame; this.blastsThisFrame = 0; return n; }

  death(x: number, z: number, scale = 1): void {
    for (let i = 0; i < 2; i++) {
      this.dust.emit({ x: x + (this.r() - 0.5) * 0.4 * scale, y: 0.15, z: z + (this.r() - 0.5) * 0.4 * scale, vx: (this.r() - 0.5) * 0.6, vy: 0, vz: (this.r() - 0.5) * 0.6, life: 0.5, max: 0.5, size: 0.35 * scale, grow: 1.2 });
    }
  }

  recruit(x: number, z: number): void { this.rings.emit(x, z, 0.2, 1.2, 0.45); }
  strike(x: number, z: number, width: number): void { this.strikeRings.emit(x, z, 0.5, width, 0.5); }

  /** Drop every live particle (after a dev fast-forward, so stale flashes do not freeze on screen). */
  clear(): void {
    for (const b of [this.flashes, this.sparks, this.dust, this.blasts, this.hits, this.smoke]) b.clear();
  }

  update(dt: number): void {
    this.flashes.update(dt);
    this.sparks.update(dt);
    this.dust.update(dt);
    this.blasts.update(dt);
    this.hits.update(dt);
    this.smoke.update(dt);
    this.rings.update(dt);
    this.strikeRings.update(dt);
  }
}
