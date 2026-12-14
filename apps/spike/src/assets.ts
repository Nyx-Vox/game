/**
 * Licensed character models (05 §6): loads optimized Mixamo GLBs listed in public/assets/manifest.json,
 * retargets animation-only GLBs onto each character by bone name, and bakes every clip into a vertex
 * animation texture so the crowd stays one thin-instanced draw per mesh part (ADR-0003).
 * Any missing or failing role falls back to the procedural placeholder.
 */
import "@babylonjs/loaders/glTF";
import {
  Color3, LoadAssetContainerAsync, Material, Matrix, Mesh, PBRMaterial, Quaternion, RawTexture, Scene, StandardMaterial, Texture, TransformNode,
  Vector3, VertexData, type Animation, type AssetContainer, type Bone,
} from "@babylonjs/core";
import type { ClipName, CrowdPart, CrowdSource } from "./crowd";

export type Variant = "lo" | "md" | "hi";
interface RoleEntry {
  model: string; height: number; clips: Partial<Record<ClipName, string>>; tris: number;
  /** Higher-quality builds of the same character (quality tiers, near LOD). */
  variants?: Partial<Record<Exclude<Variant, "lo">, { model: string; tris: number }>>;
}
interface Manifest { version: 1; roles: Record<string, RoleEntry> }

const BASE = `${import.meta.env.BASE_URL}assets/`;
const SAMPLE_FPS = 30;
/** Max baked frames per clip (VAT height); long clips are truncated. */
const MAX_FRAMES: Record<ClipName, number> = { run: 64, attack: 60, death: 75, shoot: 24, strafeL: 64, strafeR: 64 };
const LOOPING: Record<ClipName, boolean> = { run: true, attack: true, shoot: true, death: false, strafeL: true, strafeR: true };

let manifestPromise: Promise<Manifest | null> | null = null;
const bytes = new Map<string, Promise<Uint8Array>>();

export function loadManifest(): Promise<Manifest | null> {
  manifestPromise ??= fetch(`${BASE}manifest.json`)
    .then((r) => (r.ok ? (r.json() as Promise<Manifest>) : null))
    .catch(() => null);
  return manifestPromise;
}

function fetchBytes(file: string): Promise<Uint8Array> {
  let p = bytes.get(file);
  if (!p) {
    p = fetch(BASE + file).then(async (r) => {
      if (!r.ok) throw new Error(`${file}: HTTP ${r.status}`);
      return new Uint8Array(await r.arrayBuffer());
    });
    bytes.set(file, p);
    p.catch(() => bytes.delete(file));
  }
  return p;
}

async function loadContainer(file: string, scene: Scene): Promise<AssetContainer> {
  // useSRGBBuffers off: we render with StandardMaterial, which expects base colour sampled as stored (sRGB).
  // With sRGB GPU buffers the sampler linearizes the texels and every character came out ~2.2 gamma too dark.
  return LoadAssetContainerAsync(await fetchBytes(file), scene, { pluginExtension: ".glb", name: file, pluginOptions: { gltf: { useSRGBBuffers: false } } });
}

const boneKey = (name: string) => name.replace(/^.*:/, "").toLowerCase();

interface Track { node: TransformNode; anim: Animation; kind: "rot" | "hips" }
interface Clip {
  tracks: Track[]; frames: number; fps: number; startKey: number; upper?: { clip: Clip; nodes: Set<TransformNode> };
  /** Root travel of the source clip in hips-heights per second (0 for in-place clips): used to stop foot sliding. */
  travel: number;
  /**
   * Strafe synthesis (radians): the legs and pelvis turn by this yaw about world up while the torso is
   * turned back (half at the spine, the rest at spine1), so the soldier side-steps while aiming forward.
   */
  yaw?: number;
}

/** Retarget one animation GLB onto the character's nodes: rotations by bone name, hips height scaled, no root drift. */
async function retarget(file: string, scene: Scene, nodes: Map<string, TransformNode>, charHipsY: number, name: ClipName): Promise<Clip | null> {
  const c = await loadContainer(file, scene);
  try {
    const group = c.animationGroups[0];
    if (!group) return null;
    const animHips = c.transformNodes.find((n) => boneKey(n.name) === "hips");
    const ratio = animHips && Math.abs(animHips.position.y) > 1e-3 ? charHipsY / animHips.position.y : 1;
    const tracks: Track[] = [];
    let maxKey = 0;
    let minKey = Infinity;
    let fps = 60;
    let travel = 0;
    for (const ta of group.targetedAnimations) {
      const target = ta.target as TransformNode;
      const node = nodes.get(boneKey(target.name ?? ""));
      if (!node) continue;
      const keys = ta.animation.getKeys();
      if (keys.length === 0) continue;
      maxKey = Math.max(maxKey, keys[keys.length - 1]!.frame);
      minKey = Math.min(minKey, keys[0]!.frame);
      fps = ta.animation.framePerSecond;
      if (ta.animation.targetProperty === "rotationQuaternion") tracks.push({ node, anim: ta.animation, kind: "rot" });
      else if (ta.animation.targetProperty === "position" && boneKey(node.name) === "hips") {
        // Keep only the vertical bob, scaled to this character: clips play in place. The horizontal root
        // travel is measured first so playback speed can match the ground speed.
        const a = keys[0]!.value as Vector3;
        const b = keys[keys.length - 1]!.value as Vector3;
        const span = (keys[keys.length - 1]!.frame - keys[0]!.frame) / ta.animation.framePerSecond;
        const hy = Math.abs(animHips?.position.y ?? 0);
        if (span > 0 && hy > 1e-3) travel = Math.hypot(b.x - a.x, b.z - a.z) / hy / span;
        const scaled = ta.animation.clone();
        scaled.setKeys(keys.map((k) => ({ ...k, value: new Vector3(0, (k.value as Vector3).y * ratio, 0) })));
        tracks.push({ node, anim: scaled, kind: "hips" });
      }
    }
    if (tracks.length === 0) return null;
    const dur = (maxKey - minKey) / fps;
    const frames = Math.max(1, Math.min(MAX_FRAMES[name], Math.round(dur * SAMPLE_FPS) + (LOOPING[name] ? 0 : 1)));
    return { tracks, frames, fps, startKey: minKey, travel };
  } finally {
    c.dispose();
  }
}

function toStandard(scene: Scene, src: Material | null, name: string, detail: boolean): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.specularColor = new Color3(0.06, 0.06, 0.06);
  if (src instanceof PBRMaterial) {
    const t = src.albedoTexture as Texture | null;
    if (t) {
      m.diffuseTexture = t;
      if (src.transparencyMode === Material.MATERIAL_ALPHATEST || src.needAlphaTesting()) {
        t.hasAlpha = true;
        m.transparencyMode = Material.MATERIAL_ALPHATEST;
        m.alphaCutOff = 0.5;
      }
    }
    m.diffuseColor = t ? Color3.White() : src.albedoColor.clone();
    const n = src.bumpTexture as Texture | null;
    if (detail && n) {
      // md/hi builds: tangent-space normal map (TBN from screen derivatives, so the mirrored VAT space is fine)
      // and a soft specular so cloth folds, straps and skin read in daylight.
      m.bumpTexture = n;
      m.invertNormalMapX = src.invertNormalMapX;
      m.invertNormalMapY = src.invertNormalMapY;
      m.specularColor = new Color3(0.16, 0.16, 0.15);
      m.specularPower = 28;
    }
  }
  m.emissiveColor = new Color3(0.04, 0.04, 0.04);
  return m;
}

function flipWinding(mesh: Mesh): void {
  const idx = mesh.getIndices();
  if (!idx) return;
  const out = Array.from(idx);
  for (let i = 0; i < out.length; i += 3) { const t = out[i + 1]!; out[i + 1] = out[i + 2]!; out[i + 2] = t; }
  mesh.setIndices(out);
}

/** CPU-skins a sample of vertices with one frame's matrices to find the posed bounds (fit + scale). */
function posedBounds(parts: Array<{ mesh: Mesh; frame0: Float32Array }>): { minY: number; maxY: number; cx: number; cz: number } {
  let minY = Infinity, maxY = -Infinity, minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  const v = new Vector3();
  const acc = new Vector3();
  const tmp = new Vector3();
  const m = new Matrix();
  for (const { mesh, frame0 } of parts) {
    const pos = mesh.getVerticesData("position");
    const idx = mesh.getVerticesData("matricesIndices");
    const wts = mesh.getVerticesData("matricesWeights");
    if (!pos || !idx || !wts) continue;
    const n = pos.length / 3;
    const step = Math.max(1, Math.floor(n / 1500));
    for (let i = 0; i < n; i += step) {
      v.set(pos[i * 3]!, pos[i * 3 + 1]!, pos[i * 3 + 2]!);
      acc.setAll(0);
      for (let k = 0; k < 4; k++) {
        const w = wts[i * 4 + k]!;
        if (w <= 0) continue;
        Matrix.FromArrayToRef(frame0, idx[i * 4 + k]! * 16, m);
        Vector3.TransformCoordinatesToRef(v, m, tmp);
        acc.addInPlace(tmp.scaleInPlace(w));
      }
      minY = Math.min(minY, acc.y); maxY = Math.max(maxY, acc.y);
      minX = Math.min(minX, acc.x); maxX = Math.max(maxX, acc.x);
      minZ = Math.min(minZ, acc.z); maxZ = Math.max(maxZ, acc.z);
    }
  }
  return { minY, maxY, cx: (minX + maxX) / 2, cz: (minZ + maxZ) / 2 };
}

/** Load one role: character + clips, baked to VAT. Throws on any failure (caller falls back). */
/**
 * Procedural rifle (original placeholder prop; Mixamo characters carry no weapons), skinned 100% to the
 * right hand. Built in bind (T-pose) space around the palm.
 */
/**
 * Procedural rifle (original placeholder prop; Mixamo characters carry no weapons), skinned 100% to the
 * right hand. Oriented from the aiming pose itself: `aim` is the hand's final matrix on the first run frame,
 * so the barrel points exactly down +Z (the squad's forward) whatever the rig's bone axes are.
 * `aim` is the hand's matrix on the first standing-fire frame.
 */
function rifleMesh(scene: Scene, role: string, primary: Mesh, handNode: TransformNode, handIndex: number, pWorld: Matrix, aim: Matrix): { mesh: Mesh; tip: Vector3 } {
  // Rest pose: nodes were reset before this call.
  const hp = handNode.computeWorldMatrix(true).multiply(pWorld.clone().invert()).getTranslation();
  const inv = aim.clone().invert();
  const f = Vector3.TransformNormal(new Vector3(0, 0, 1), inv).normalize();
  let u = Vector3.TransformNormal(new Vector3(0, 1, 0), inv).normalize();
  const r = Vector3.Cross(u, f).normalize();
  u = Vector3.Cross(f, r).normalize();
  const basis = Matrix.FromValues(r.x, r.y, r.z, 0, u.x, u.y, u.z, 0, f.x, f.y, f.z, 0, hp.x, hp.y, hp.z, 1);
  const boxes: Array<[number, number, number, number, number, number]> = [
    // w, h, d, x, y, z (metres, rifle frame: +Z barrel, +Y up, origin at the palm)
    [0.06, 0.09, 0.62, 0, -0.03, 0.16], // receiver + barrel shroud
    [0.03, 0.03, 0.3, 0, -0.01, 0.58], // barrel
    [0.045, 0.16, 0.06, 0, -0.13, 0.1], // magazine
    [0.05, 0.12, 0.22, 0, -0.06, -0.24], // stock
    [0.04, 0.05, 0.08, 0, 0.04, 0.12], // sight
  ];
  const parts = boxes.map(([w, h, d, x, y, z]) => {
    const vd = VertexData.CreateBox({ width: w, height: h, depth: d });
    vd.transform(Matrix.Translation(x, y, z).multiply(basis));
    return vd;
  });
  const vd = parts[0]!;
  vd.merge(parts.slice(1), true);
  const n = vd.positions!.length / 3;
  vd.matricesIndices = Array.from({ length: n * 4 }, (_, i) => (i % 4 === 0 ? handIndex : 0));
  vd.matricesWeights = Array.from({ length: n * 4 }, (_, i) => (i % 4 === 0 ? 1 : 0));
  const mesh = new Mesh(`${role}-rifle`, scene);
  vd.applyToMesh(mesh, false);
  mesh.skeleton = primary.skeleton;
  mesh.numBoneInfluencers = 1;
  const mat = new StandardMaterial(`${role}-rifle-mat`, scene);
  mat.diffuseColor = new Color3(0.12, 0.13, 0.14);
  mat.specularColor = new Color3(0.35, 0.35, 0.35);
  mesh.material = mat;
  const tip = Vector3.TransformCoordinates(new Vector3(0, -0.01, 0.74), basis);
  return { mesh, tip };
}

function rotM(n: TransformNode, out: Matrix): Matrix {
  Matrix.FromQuaternionToRef(n.rotationQuaternion ?? Quaternion.Identity(), out);
  return out;
}
/**
 * Turn hips (legs and pelvis) by `yaw` about world up, then give the torso back half of it at the spine and
 * the rest at spine1 so the chest and rifle keep facing forward. Babylon composes world = local x parent.
 */
function applyStrafeYaw(hips: TransformNode, spine: TransformNode, spine1: TransformNode, yaw: number, upright: { hips: Quaternion; spine: Quaternion }): void {
  // Work in the hips' parent space (the armature root can carry the glTF mirror, a 90-degree tilt and a
  // 0.01 scale, so world rotations are not decomposed): world up expressed there is the turning axis.
  // Row-vector convention: a child's rotation composes as child x parent.
  const parent = hips.parent as TransformNode | null;
  const axis = new Vector3(0, 1, 0);
  if (parent) Vector3.TransformNormalToRef(axis, Matrix.Invert(parent.computeWorldMatrix(true)), axis);
  axis.normalize();
  // Legs and pelvis: the run, turned by yaw. Torso: the upright standing-fire pose (the rifle run leans
  // forward), with half the turn left at the spine so the waist twist is shared.
  const Rh = rotM(hips, new Matrix());
  const R1 = rotM(spine1, new Matrix());
  const Rh2 = Rh.multiply(Matrix.RotationAxis(axis, yaw));
  const Cs = new Matrix();
  Matrix.FromQuaternionToRef(upright.spine, Cs);
  const Ush = new Matrix();
  Matrix.FromQuaternionToRef(upright.hips, Ush);
  const CsUp = Cs.multiply(Ush);
  const Rs2 = CsUp.multiply(Matrix.RotationAxis(axis, yaw / 2)).multiply(Matrix.Invert(Rh2));
  const R12 = R1.multiply(CsUp).multiply(Matrix.Invert(Rs2.multiply(Rh2)));
  const set = (n: TransformNode, m: Matrix) => {
    const r = new Quaternion();
    Quaternion.FromRotationMatrixToRef(m, r);
    if (n.rotationQuaternion) n.rotationQuaternion.copyFrom(r); else n.rotationQuaternion = r;
  };
  set(hips, Rh2);
  set(spine, Rs2);
  set(spine1, R12);
}

export async function loadRole(scene: Scene, role: string, entry: RoleEntry, opts: { yaw?: number; rifle?: boolean; variant?: Variant } = {}): Promise<CrowdSource> {
  const variant = opts.variant && opts.variant !== "lo" && entry.variants?.[opts.variant] ? opts.variant : "lo";
  const modelFile = variant === "lo" ? entry.model : entry.variants![variant]!.model;
  const c = await loadContainer(modelFile, scene);
  c.addAllToScene();
  for (const g of c.animationGroups) g.dispose();
  const nodes = new Map<string, TransformNode>();
  for (const n of c.transformNodes) nodes.set(boneKey(n.name), n);
  const hips = nodes.get("hips");
  if (!hips) throw new Error(`${role}: no hips bone`);
  const rest = new Map<TransformNode, { p: Vector3; q: Quaternion | null }>();
  for (const n of c.transformNodes) rest.set(n, { p: n.position.clone(), q: n.rotationQuaternion?.clone() ?? null });

  const order: ClipName[] = ["run", "attack", "shoot", "death"];
  const clips: Array<{ name: ClipName; clip: Clip }> = [];
  for (const name of order) {
    const file = entry.clips[name];
    if (!file) continue;
    const clip = await retarget(file, scene, nodes, rest.get(hips)!.p.y, name);
    if (clip) clips.push({ name, clip });
  }
  if (!clips.some((x) => x.name === "run")) throw new Error(`${role}: no run clip`);
  // Soldiers: run with the legs, aim and fire with the upper body (spine up taken from the firing clip),
  // so the squad shoots forward while advancing. Loop length is the LCM of both clips when it is short.
  const runC = clips.find((x) => x.name === "run")!.clip;
  const shootC = clips.find((x) => x.name === "shoot")?.clip;
  const spine = nodes.get("spine1");
  if (opts.rifle && shootC && spine) {
    const upper = new Set<TransformNode>([spine, ...spine.getDescendants(false).filter((d): d is TransformNode => d instanceof TransformNode)]);
    const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
    const lcm = (runC.frames * shootC.frames) / gcd(runC.frames, shootC.frames);
    const composite: Clip = { ...runC, frames: lcm <= 48 ? lcm : runC.frames, upper: { clip: shootC, nodes: upper } };
    clips.splice(clips.findIndex((x) => x.name === "run"), 1, { name: "run", clip: composite });
    // No in-place strafe clips in the asset set yet: build them from the firing run (ADR-0010).
    if (nodes.get("spine")) {
      clips.push({ name: "strafeR", clip: { ...composite, yaw: Math.PI / 2 } });
      clips.push({ name: "strafeL", clip: { ...composite, yaw: -Math.PI / 2 } });
    }
  }

  const skinned = c.meshes.filter((m): m is Mesh => m instanceof Mesh && !!m.skeleton && m.getTotalVertices() > 0);
  if (skinned.length === 0) throw new Error(`${role}: no skinned mesh`);
  // Mixamo characters can have several skins (e.g. a head skin holding only neck/head joints, whose root
  // bone has no parent in its own skeleton and so would never follow the body). Rebind every part onto the
  // largest skeleton by bone name: move its vertices into the primary mesh space and remap bone indices.
  // Valid because all Mixamo skins share one bind pose.
  const primary = skinned.reduce((x, y) => (y.skeleton!.bones.length > x.skeleton!.bones.length ? y : x));
  const pSk = primary.skeleton!;
  const pWorld = primary.computeWorldMatrix(true).clone();
  const pIndex = new Map(pSk.bones.map((bn) => [boneKey(bn.name), bn.getIndex()]));
  for (const m of skinned) {
    if (m.skeleton === pSk) continue;
    const remap = new Map<number, number>();
    for (const bn of m.skeleton!.bones) {
      let cur: Bone | null = bn;
      while (cur && !pIndex.has(boneKey(cur.name))) cur = cur.getParent();
      remap.set(bn.getIndex(), cur ? pIndex.get(boneKey(cur.name))! : 0);
    }
    for (const kind of ["matricesIndices", "matricesIndicesExtra"]) {
      const idx = m.getVerticesData(kind);
      if (idx) m.setVerticesData(kind, Array.from(idx, (v) => remap.get(v) ?? 0), false, 4);
    }
    // glTF ignores a skinned node's own transform: every skin's vertices are already in bind (model) space.
    const xf = Matrix.Identity();
    const pos = m.getVerticesData("position");
    const nrm = m.getVerticesData("normal");
    const v = new Vector3();
    if (pos) {
      const out = new Float32Array(pos.length);
      for (let i = 0; i < pos.length; i += 3) { v.set(pos[i]!, pos[i + 1]!, pos[i + 2]!); Vector3.TransformCoordinatesToRef(v, xf, v); out[i] = v.x; out[i + 1] = v.y; out[i + 2] = v.z; }
      m.setVerticesData("position", out, false, 3);
    }
    if (nrm) {
      const out = new Float32Array(nrm.length);
      for (let i = 0; i < nrm.length; i += 3) { v.set(nrm[i]!, nrm[i + 1]!, nrm[i + 2]!); Vector3.TransformNormalToRef(v, xf, v); v.normalize(); out[i] = v.x; out[i + 1] = v.y; out[i + 2] = v.z; }
      m.setVerticesData("normal", out, false, 3);
    }
    m.skeleton = pSk;
  }
  const totalFrames = clips.reduce((a, x) => a + x.clip.frames, 0);
  const stride = (pSk.bones.length + 1) * 16;
  const data = new Float32Array(stride * totalFrames);

  // Sample every frame: pose nodes, update skeletons, copy skin matrices (x mesh world).
  const ranges: Partial<Record<ClipName, [number, number]>> = {};
  let row = 0;
  const tmpM = new Matrix();
  for (const { name, clip } of clips) {
    ranges[name] = [row, row + clip.frames - 1];
    for (let f = 0; f < clip.frames; f++, row++) {
      for (const [n, r] of rest) { n.position.copyFrom(r.p); if (r.q && n.rotationQuaternion) n.rotationQuaternion.copyFrom(r.q); }
      const base = clip.upper ? runC : clip;
      const key = base.startKey + ((f % base.frames) / SAMPLE_FPS) * base.fps;
      for (const t of clip.tracks) {
        if (clip.upper?.nodes.has(t.node)) continue;
        const val = t.anim.evaluate(key) as Quaternion | Vector3;
        if (t.kind === "rot") { if (t.node.rotationQuaternion) t.node.rotationQuaternion.copyFrom(val as Quaternion); else t.node.rotationQuaternion = (val as Quaternion).clone(); }
        else t.node.position.y = (val as Vector3).y;
      }
      if (clip.upper) {
        const u = clip.upper.clip;
        const ukey = u.startKey + ((f % u.frames) / SAMPLE_FPS) * u.fps;
        for (const t of u.tracks) {
          if (t.kind !== "rot" || !clip.upper.nodes.has(t.node)) continue;
          const val = t.anim.evaluate(ukey) as Quaternion;
          if (t.node.rotationQuaternion) t.node.rotationQuaternion.copyFrom(val); else t.node.rotationQuaternion = val.clone();
        }
      }
      // Every soldier clip built on the firing run keeps the upright standing-fire torso (rifle level); the
      // strafe clips also turn the legs (ADR-0010).
      if (clip.upper && nodes.get("spine")) {
        const u = clip.upper.clip;
        const ukey = u.startKey + ((f % u.frames) / SAMPLE_FPS) * u.fps;
        const spine0 = nodes.get("spine")!;
        const pick = (n: TransformNode) => {
          const t = u.tracks.find((x) => x.kind === "rot" && x.node === n);
          return t ? (t.anim.evaluate(ukey) as Quaternion) : (rest.get(n)!.q ?? Quaternion.Identity());
        };
        applyStrafeYaw(hips, spine0, spine!, clip.yaw ?? 0, { hips: pick(hips), spine: pick(spine0) });
      }
      pSk.prepare(true);
      const mats = pSk.getTransformMatrices(primary);
      for (let bi = 0; bi < stride / 16; bi++) {
        Matrix.FromArrayToRef(mats, bi * 16, tmpM);
        tmpM.multiplyToArray(pWorld, data, row * stride + bi * 16);
      }
    }
  }

  // Fit: feet on the ground, centred, scaled to the role height, facing +Z.
  const runStart = ranges.run![0];
  const b = posedBounds(skinned.map((m) => ({ mesh: m, frame0: data.subarray(runStart * stride, (runStart + 1) * stride) })));
  const s = entry.height / Math.max(0.1, b.maxY - b.minY);
  // The glTF loader's handedness conversion is a mirror (negative determinant). Kept in the VAT so decals
  // read correctly; Babylon would normally flip culling for a mirrored world, so reverse the winding instead.
  const mirrored = pWorld.determinant() < 0;
  const fit = Matrix.Translation(-b.cx, -b.minY, -b.cz).multiply(Matrix.Scaling(s, s, s)).multiply(Matrix.RotationY(opts.yaw ?? 0));
  for (let o = 0; o < data.length; o += 16) {
    Matrix.FromArrayToRef(data, o, tmpM);
    tmpM.multiplyToArray(fit, data, o);
  }
  const vat = RawTexture.CreateRGBATexture(data, stride / 4, totalFrames, scene, false, false, Texture.NEAREST_NEAREST, 1);
  vat.name = `VAT-${role}`;
  let muzzle: Vector3 | undefined;
  const parts: CrowdPart[] = [];
  const keepTextures = new Set<unknown>();
  for (let i = 0; i < skinned.length; i++) {
    const mesh = skinned[i]!;
    mesh.setParent(null);
    mesh.position.setAll(0);
    mesh.rotationQuaternion = Quaternion.Identity();
    mesh.scaling.setAll(1);
    mesh.name = `${role}-${variant}-${i}`;
    if (mirrored) flipWinding(mesh);
    const mat = toStandard(scene, mesh.material, `${role}-${variant}-mat-${i}`, variant !== "lo");
    if (mat.diffuseTexture) keepTextures.add(mat.diffuseTexture);
    if (mat.bumpTexture) keepTextures.add(mat.bumpTexture);
    mesh.material = mat;
    parts.push({ mesh, vat });
  }
  if (opts.rifle) {
    for (const [n, r] of rest) { n.position.copyFrom(r.p); if (r.q && n.rotationQuaternion) n.rotationQuaternion.copyFrom(r.q); }
    const hand = pSk.bones.find((bn) => boneKey(bn.name) === "righthand");
    const node = hand?.getTransformNode();
    if (hand && node) {
      // ADR-0010: soldiers hold the line, so the rifle is aligned on the standing fire pose (the rifle run
      // leans forward ~35 degrees and would leave the barrel pointing at the sky while standing).
      const aimRow = ranges.shoot?.[0] ?? runStart;
      const aim = Matrix.FromArray(data, aimRow * stride + hand.getIndex() * 16);
      const { mesh, tip } = rifleMesh(scene, role, primary, node, hand.getIndex(), pWorld, aim);
      if (mirrored) flipWinding(mesh);
      parts.push({ mesh, vat });
      // Muzzle in instance space on the first run frame, so tracers leave the barrel.
      Matrix.FromArrayToRef(data, aimRow * stride + hand.getIndex() * 16, tmpM);
      muzzle = Vector3.TransformCoordinates(tip, tmpM);
    }
  }
  for (const bone of pSk.bones) bone.linkTransformNode(null);
  // Drop everything else the GLB brought in (nodes, unused meshes, PBR materials, other textures).
  for (const n of c.transformNodes) n.dispose(true);
  for (const m of c.meshes) if (!skinned.includes(m as Mesh)) m.dispose(true);
  for (const m of c.materials) m.dispose(false, false);
  for (const t of c.textures) if (!keepTextures.has(t)) t.dispose();
  // Ground speed (m/s) the run clip covers at its native rate; Mixamo hips sit at about 53% of body height.
  const runSpeed = runC.travel * 0.53 * entry.height;
  return {
    parts, clips: ranges, label: modelFile,
    ...(runSpeed > 0.8 ? { runSpeed } : {}), // smaller values are in-place clips with drift, not real travel
    ...(muzzle ? { muzzle: { x: muzzle.x, y: muzzle.y, z: muzzle.z } } : {}),
  };
}
