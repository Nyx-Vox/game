/**
 * Procedural placeholder humanoid, skinned and baked into a vertex animation
 * texture (VAT), drawn as thin instances: one draw call per enemy type however
 * many are on screen (ADR-0003). Placeholder art only; real GLBs replace the
 * geometry later, the instancing path stays.
 */
import {
  Animation, AnimationRange, BakedVertexAnimationManager, Bone, Color3, Matrix, Mesh, Quaternion, Scene, Skeleton, StandardMaterial, Vector3,
  VertexAnimationBaker, VertexData, type BaseTexture,
} from "@babylonjs/core";

export type ClipName = "run" | "attack" | "death" | "shoot" | "strafeL" | "strafeR";

/** One drawable part (a skinned mesh) and its baked animation texture. */
export interface CrowdPart { mesh: Mesh; vat: BaseTexture }
/** What a Crowd draws: parts sharing one VAT frame layout, and named frame ranges. */
export interface CrowdSource {
  parts: CrowdPart[];
  clips: Partial<Record<ClipName, [number, number]>>;
  /** "procedural" or the model file, for the dev panel. */
  label: string;
  /** Ground speed (m/s) of the run clip at its native 30 fps, when the source clip had root motion. */
  runSpeed?: number;
  /** Rifle muzzle position in instance space (metres), if the model carries a rifle. */
  muzzle?: { x: number; y: number; z: number };
}

export interface CrowdLook {
  color: Color3;
  /** Uniform scale relative to a 1.8 m human. */
  scale: number;
  /** Width multiplier for brutes/bosses. */
  bulk?: number;
  /** Crawler: lower and flatter. */
  crouch?: boolean;
  /** Soldier: arms held forward (rifle pose). */
  rifle?: boolean;
  /** Tessellation level; low tier uses fewer segments. */
  detail: number;
}

const FRAMES_RUN = 24; // frames 0..23
const FRAMES_ATTACK = 16; // frames 24..39
export const ANIM_RUN: [number, number] = [0, FRAMES_RUN - 1];
export const ANIM_ATTACK: [number, number] = [FRAMES_RUN, FRAMES_RUN + FRAMES_ATTACK - 1];

type BoneName = "root" | "legL" | "legR" | "armL" | "armR";
const BONE_INDEX: Record<BoneName, number> = { root: 0, legL: 1, legR: 2, armL: 3, armR: 4 };

function part(vd: VertexData, bone: BoneName, m: Matrix): VertexData {
  vd.transform(m);
  const n = vd.positions!.length / 3;
  vd.matricesIndices = new Array(n * 4).fill(0).map((_, i) => (i % 4 === 0 ? BONE_INDEX[bone] : 0));
  vd.matricesWeights = new Array(n * 4).fill(0).map((_, i) => (i % 4 === 0 ? 1 : 0));
  return vd;
}

function buildGeometry(look: CrowdLook): VertexData {
  const t = Math.max(4, look.detail);
  const bulk = look.bulk ?? 1;
  const hip = look.crouch ? 0.45 : 0.9;
  const shoulder = look.crouch ? 0.8 : 1.45;
  const parts: VertexData[] = [];
  const cyl = (h: number, d: number, tess: number) => VertexData.CreateCylinder({ height: h, diameter: d, tessellation: tess, subdivisions: 2 });
  // Torso and head on root.
  const torsoLen = shoulder - hip + 0.1;
  parts.push(part(cyl(torsoLen, 0.42 * bulk, t + 2), "root", Matrix.Scaling(1, 1, 0.65).multiply(Matrix.Translation(0, hip + torsoLen / 2, 0))));
  parts.push(part(VertexData.CreateSphere({ diameter: 0.28 * (look.bulk ? 1.1 : 1), segments: Math.max(4, t - 2) }), "root", Matrix.Translation(0, shoulder + 0.2, look.crouch ? 0.2 : 0)));
  // Legs hang from the hip pivot, arms from the shoulder pivot.
  for (const [bone, x] of [["legL", -0.12 * bulk], ["legR", 0.12 * bulk]] as const) {
    parts.push(part(cyl(hip, 0.16 * bulk, t), bone, Matrix.Translation(x, hip / 2, 0)));
  }
  const armLen = look.crouch ? 0.5 : 0.62;
  for (const [bone, x] of [["armL", -0.28 * bulk], ["armR", 0.28 * bulk]] as const) {
    parts.push(part(cyl(armLen, 0.12 * bulk, t), bone, Matrix.Translation(x, shoulder - armLen / 2, 0)));
  }
  if (look.rifle) {
    // Placeholder rifle block on the right arm.
    parts.push(part(VertexData.CreateBox({ width: 0.07, height: 0.09, depth: 0.7 }), "armR", Matrix.Translation(0.28, shoulder - armLen, 0.2)));
  }
  const merged = parts[0]!;
  merged.merge(parts.slice(1), true);
  return merged;
}

function buildSkeleton(scene: Scene, name: string, look: CrowdLook): Skeleton {
  const hip = look.crouch ? 0.45 : 0.9;
  const shoulder = look.crouch ? 0.8 : 1.45;
  const bulk = look.bulk ?? 1;
  const sk = new Skeleton(`${name}-sk`, `${name}-sk`, scene);
  const root = new Bone("root", sk, null, Matrix.Identity());
  const pivots: Record<Exclude<BoneName, "root">, Vector3> = {
    legL: new Vector3(-0.12 * bulk, hip, 0),
    legR: new Vector3(0.12 * bulk, hip, 0),
    armL: new Vector3(-0.28 * bulk, shoulder, 0),
    armR: new Vector3(0.28 * bulk, shoulder, 0),
  };
  const bones: Record<string, Bone> = { root };
  for (const key of Object.keys(pivots) as Array<keyof typeof pivots>) {
    bones[key] = new Bone(key, sk, root, Matrix.Translation(pivots[key].x, pivots[key].y, pivots[key].z));
  }
  // Keyframes: run cycle (legs/arms swing), then attack (arms thrust forward).
  const total = FRAMES_RUN + FRAMES_ATTACK;
  const swing = look.crouch ? 0.35 : 0.7;
  for (const key of Object.keys(pivots) as Array<keyof typeof pivots>) {
    const p = pivots[key];
    const keys: Array<{ frame: number; value: Matrix }> = [];
    for (let f = 0; f < total; f++) {
      let ax: number;
      if (f < FRAMES_RUN) {
        const ph = (f / FRAMES_RUN) * Math.PI * 2;
        const sign = key === "legL" || key === "armR" ? 1 : -1;
        if (look.rifle && key.startsWith("arm")) ax = 1.35 + 0.05 * Math.sin(ph * 2);
        else ax = sign * swing * Math.sin(ph) * (key.startsWith("arm") ? 0.8 : 1);
      } else {
        const k = (f - FRAMES_RUN) / FRAMES_ATTACK;
        ax = key.startsWith("arm") ? 1.6 * Math.sin(k * Math.PI) : 0.15 * Math.sin(k * Math.PI);
      }
      const m = new Matrix();
      Matrix.ComposeToRef(Vector3.One(), Quaternion.RotationAxis(Vector3.Right(), ax), p, m);
      keys.push({ frame: f, value: m });
    }
    const anim = new Animation(`${name}-${key}`, "_matrix", 30, Animation.ANIMATIONTYPE_MATRIX, Animation.ANIMATIONLOOPMODE_CYCLE);
    anim.setKeys(keys);
    bones[key]!.animations.push(anim);
  }
  return sk;
}

/** Placeholder source: procedural humanoid with run + attack clips. */
export function proceduralSource(scene: Scene, name: string, look: CrowdLook): CrowdSource {
  const mesh = new Mesh(name, scene);
  buildGeometry(look).applyToMesh(mesh, false);
  mesh.skeleton = buildSkeleton(scene, name, look);
  const mat = new StandardMaterial(`${name}-mat`, scene);
  mat.diffuseColor = look.color;
  mat.specularColor = new Color3(0.08, 0.08, 0.08);
  mesh.material = mat;
  const baker = new VertexAnimationBaker(scene, mesh);
  const data = baker.bakeVertexDataSync([new AnimationRange("all", 0, FRAMES_RUN + FRAMES_ATTACK - 1)], false);
  return { parts: [{ mesh, vat: baker.textureFromBakedVertexData(data) }], clips: { run: ANIM_RUN, attack: ANIM_ATTACK }, label: "procedural" };
}

export class Crowd {
  readonly meshes: Mesh[];
  readonly trianglesPerInstance: number;
  readonly clips: Partial<Record<ClipName, [number, number]>>;
  readonly label: string;
  readonly muzzle: { x: number; y: number; z: number } | undefined;
  readonly runSpeed: number | undefined;
  private matrices: Float32Array;
  private anim: Float32Array;
  /** Per-instance colour multiplier (hit flash). Only allocated for crowds built with tint: true. */
  private colors: Float32Array | null;
  private capacity: number;
  private managers: BakedVertexAnimationManager[] = [];
  count = 0;
  private readonly tmp = new Matrix();
  private readonly scaleV: Vector3;
  private readonly q = new Quaternion();
  private readonly pos = new Vector3();

  constructor(scene: Scene, source: CrowdSource, scale: number, capacity: number, tint = false) {
    this.capacity = capacity;
    this.clips = source.clips;
    this.label = source.label;
    this.muzzle = source.muzzle;
    this.runSpeed = source.runSpeed;
    this.scaleV = new Vector3(scale, scale, scale);
    this.matrices = new Float32Array(16 * capacity);
    this.anim = new Float32Array(4 * capacity);
    this.colors = tint ? new Float32Array(4 * capacity).fill(1) : null;
    this.meshes = source.parts.map((p) => p.mesh);
    let tris = 0;
    for (const { mesh, vat } of source.parts) {
      tris += mesh.getTotalIndices() / 3;
      const manager = new BakedVertexAnimationManager(scene);
      manager.texture = vat;
      mesh.bakedVertexAnimationManager = manager;
      this.managers.push(manager);
      mesh.thinInstanceSetBuffer("matrix", this.matrices, 16, false);
      mesh.thinInstanceRegisterAttribute("bakedVertexAnimationSettingsInstanced", 4);
      mesh.thinInstanceSetBuffer("bakedVertexAnimationSettingsInstanced", this.anim, 4, false);
      if (this.colors) mesh.thinInstanceSetBuffer("color", this.colors, 4, false);
      mesh.thinInstanceCount = 0;
      mesh.alwaysSelectAsActiveMesh = true; // bounding box of thin instances changes every frame
      mesh.isPickable = false;
      mesh.doNotSyncBoundingInfo = true;
    }
    this.trianglesPerInstance = tris;
  }

  /** Frame range for a clip, falling back to run. */
  clip(name: ClipName): [number, number] {
    return this.clips[name] ?? this.clips.run!;
  }

  begin(): void {
    this.count = 0;
  }

  /** x, z in meters; yaw radians; animation range and phase offset (frames); fps 0 holds range[0]. */
  /** flash 0..1: hit flash, a hot red-orange multiplier on the base colour (reference: zombies redden when hit). */
  push(x: number, z: number, yaw: number, range: [number, number], offset: number, fps = 30, pitch = 0, y = 0, flash = 0): void {
    if (this.count >= this.capacity) return;
    const i = this.count++;
    this.pos.set(x, y, z);
    Quaternion.RotationYawPitchRollToRef(yaw, pitch, 0, this.q);
    Matrix.ComposeToRef(this.scaleV, this.q, this.pos, this.tmp);
    this.tmp.copyToArray(this.matrices, i * 16);
    this.anim[i * 4] = range[0];
    this.anim[i * 4 + 1] = range[1];
    this.anim[i * 4 + 2] = offset;
    this.anim[i * 4 + 3] = fps;
    if (this.colors) {
      const f = Math.max(0, Math.min(1, flash));
      this.colors[i * 4] = 1 + 2.4 * f;
      this.colors[i * 4 + 1] = 1 - 0.3 * f;
      this.colors[i * 4 + 2] = 1 - 0.5 * f;
      this.colors[i * 4 + 3] = 1;
    }
  }

  end(): void {
    for (const m of this.meshes) {
      m.thinInstanceCount = this.count;
      m.thinInstanceBufferUpdated("matrix");
      m.thinInstanceBufferUpdated("bakedVertexAnimationSettingsInstanced");
      if (this.colors) m.thinInstanceBufferUpdated("color");
    }
  }

  advance(dtSeconds: number): void {
    for (const m of this.managers) m.time += dtSeconds;
  }
}
