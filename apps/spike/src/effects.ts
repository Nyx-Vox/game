/**
 * Pooled, thin-instanced combat effects (05 §4 caps per tier). Cosmetic only:
 * driven by sim events, never feeding back into the sim.
 */
import { Color3, Matrix, Mesh, MeshBuilder, Scene, StandardMaterial, VertexData } from "@babylonjs/core";

interface Particle { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; size: number; grow: number }

/** A pool of camera-facing-ish quads (crossed planes) drawn in one call. */
class Burst {
  readonly mesh: Mesh;
  private parts: Particle[] = [];
  private buf: Float32Array;
  constructor(scene: Scene, name: string, color: Color3, private cap: number, alpha = 1, crossed = true) {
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
    mat.emissiveColor = color;
    mat.diffuseColor = Color3.Black();
    mat.specularColor = Color3.Black();
    mat.disableLighting = true;
    mat.alpha = alpha;
    mat.backFaceCulling = false;
    m.material = mat;
    this.buf = new Float32Array(16 * cap);
    m.thinInstanceSetBuffer("matrix", this.buf, 16, false);
    m.thinInstanceCount = 0;
    m.alwaysSelectAsActiveMesh = true;
    m.isPickable = false;
    this.mesh = m;
  }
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

export class Effects {
  private flashes: Burst;
  private sparks: Burst;
  private dust: Burst;
  private blasts: Burst;
  private rings: Rings;
  private strikeRings: Rings;
  private rnd = 1;

  constructor(scene: Scene, cap: number) {
    this.flashes = new Burst(scene, "fx-flash", new Color3(1, 0.82, 0.45), cap);
    this.sparks = new Burst(scene, "fx-spark", new Color3(1, 0.65, 0.25), cap * 2);
    this.dust = new Burst(scene, "fx-dust", new Color3(0.45, 0.42, 0.38), cap, 0.55);
    this.blasts = new Burst(scene, "fx-blast", new Color3(1, 0.5, 0.15), Math.max(16, cap / 4), 0.85);
    this.rings = new Rings(scene, "fx-recruit", Color3.FromHexString("#42b8ad"), 48);
    this.strikeRings = new Rings(scene, "fx-strike", Color3.FromHexString("#ff5a4f"), 8);
  }

  private r(): number {
    this.rnd = (this.rnd * 1103515245 + 12345) & 0x7fffffff;
    return this.rnd / 0x7fffffff;
  }

  muzzle(x: number, z: number): void {
    this.flashes.emit({ x: x + 0.28, y: 1.2, z: z + 0.6, vx: 0, vy: 0, vz: 0, life: 0.05, max: 0.05, size: 0.35 + this.r() * 0.2, grow: -0.6 });
  }

  impact(x: number, z: number, big: boolean): void {
    for (let i = 0; i < (big ? 2 : 1); i++) {
      this.sparks.emit({ x, y: 1.1 + this.r() * 0.4, z, vx: (this.r() - 0.5) * 3, vy: 1 + this.r() * 2, vz: -this.r() * 2, life: 0.18, max: 0.18, size: 0.12, grow: -0.8 });
    }
    if (big) this.blasts.emit({ x, y: 1, z, vx: 0, vy: 0, vz: 0, life: 0.3, max: 0.3, size: 0.6, grow: 2.2 });
  }

  death(x: number, z: number, scale = 1): void {
    for (let i = 0; i < 3; i++) {
      this.dust.emit({ x: x + (this.r() - 0.5) * 0.5 * scale, y: 0.3, z: z + (this.r() - 0.5) * 0.5 * scale, vx: (this.r() - 0.5), vy: 0.6, vz: (this.r() - 0.5), life: 0.6, max: 0.6, size: 0.5 * scale, grow: 1.5 });
    }
  }

  recruit(x: number, z: number): void { this.rings.emit(x, z, 0.2, 1.2, 0.45); }
  strike(x: number, z: number, width: number): void { this.strikeRings.emit(x, z, 0.5, width, 0.5); }

  update(dt: number): void {
    this.flashes.update(dt);
    this.sparks.update(dt);
    this.dust.update(dt);
    this.blasts.update(dt);
    this.rings.update(dt);
    this.strikeRings.update(dt);
  }
}
