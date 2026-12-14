/**
 * Babylon renderer. Reads sim state, never writes it (07 §3/§4).
 * Units: sim centimetres -> scene metres. Babylon is left-handed with +Z forward,
 * matching 02's X lateral / Z forward / Y up convention.
 */
import {
  AbstractEngine, Color3, Color4, DirectionalLight, DynamicTexture, Engine, FreeCamera, HemisphericLight, ImageProcessingConfiguration,
  Camera, Matrix, Mesh, MeshBuilder, Scene, SceneInstrumentation, ShadowGenerator, SSAO2RenderingPipeline, StandardMaterial, TransformNode, Vector3, WebGPUEngine,
} from "@babylonjs/core";
import {
  ASSAULT_RATE, BARRICADE_DEPTH, BREACH_Z, CORRIDOR_HALF, ENEMIES, SOLDIER_RADIUS, ITEM_SPEED, ITEM_VIEW_Z, isTelegraphing, type Barricade, type EnemyType, type GateOp, type LevelConfig, type Sim, type Station,
  type WeaponStats,
} from "@breakline/sim";
import { audio } from "./audio";
import { Crowd, proceduralSource, type CrowdLook, type CrowdSource } from "./crowd";
import { loadManifest, loadRole, type Variant } from "./assets";
import { Blobs, ColliderRings, Effects, tracerMesh } from "./effects";
import { buildWorld, type WorldHandles } from "./world";
import { EnvDresser } from "./env";

export type Tier = "low" | "medium" | "high" | "ultra";
export type EngineKind = "webgl2" | "webgpu";

/**
 * Quality tiers (quality directive §3). far/near: character build used beyond / within nearM metres of the
 * squad (lo 512 px base colour ~2-3k tris; md 1024 px + normal map ~7k; hi source-res + normal map <=16k).
 */
const TIER = {
  low: { scaling: 1.25, detail: 6, tracers: 200, fx: 48, shadows: 0, aa: false, far: "lo", near: null, nearM: 0, ssao: false },
  medium: { scaling: 1, detail: 8, tracers: 320, fx: 96, shadows: 1, aa: false, far: "lo", near: null, nearM: 0, ssao: false },
  high: { scaling: 0, detail: 10, tracers: 520, fx: 160, shadows: 2, aa: true, far: "lo", near: "md", nearM: 16, ssao: false }, // 0 = native pixels (max 2x)
  ultra: { scaling: 0, detail: 12, tracers: 720, fx: 220, shadows: 3, aa: true, far: "md", near: "hi", nearM: 22, ssao: true },
} as const satisfies Record<string, { far: Variant; near: Variant | null } & Record<string, unknown>>;

const ENEMY_LOOK: Record<EnemyType, Omit<CrowdLook, "detail">> = {
  E1: { color: Color3.FromHexString("#6f7a5e"), scale: 1 },
  E2: { color: Color3.FromHexString("#8a6f5a"), scale: 0.95 },
  E3: { color: Color3.FromHexString("#5b4d45"), scale: 1.2, bulk: 1.6 },
  E4: { color: Color3.FromHexString("#7d8794"), scale: 1.12, bulk: 1.4 },
  E5: { color: Color3.FromHexString("#7a5f72"), scale: 1, crouch: true },
  E6: { color: Color3.FromHexString("#6c8a4e"), scale: 1.05 },
  E7: { color: Color3.FromHexString("#9a4b46"), scale: 1.05 },
  E8: { color: Color3.FromHexString("#5e3c52"), scale: 1.35, bulk: 1.7 },
};
const ENEMY_FPS: Record<EnemyType, number> = { E1: 26, E2: 44, E3: 22, E4: 24, E5: 40, E6: 26, E7: 48, E8: 22 };
const BOSS_SCALE = 3.0;
/** Above this lateral speed (cm/tick) a soldier is re-forming, not strafing with the squad (LATERAL_STEP is 20). */
const LATERAL_STRIDE = 21;
/** VAT playback rate (frames/s, clips sampled at 30) for model zombies: faster types animate faster. */
const MODEL_FPS: Record<EnemyType, number> = { E1: 26, E2: 32, E3: 26, E4: 24, E5: 30, E6: 28, E7: 38, E8: 24 };

export function gateLabel(op: GateOp): string {
  switch (op.kind) {
    case "add": return `+${op.n}`;
    case "sub": return `−${op.n}`;
    case "mul": return op.den === 1 ? `×${op.num}` : `×${op.num / op.den}`;
    case "div": return `÷${op.d}`;
  }
}
export const positiveGate = (op: GateOp) => op.kind === "add" || op.kind === "mul";

interface Pos { px: number; pz: number; x: number; z: number }
/** A visible bullet travelling down the shot line (cosmetic; damage already happened in the sim). */
interface Tracer { x: number; y: number; z: number; dx: number; dy: number; dz: number; dist: number; t: number; hit: boolean }

/**
 * Per weapon mode (quality directive §8): short warm tracer streaks, never beams.
 * head/tail: hot core and tail colour; width and length in metres; speed m/s; flash size m.
 */
const TRACER_STYLE = {
  SINGLE: { head: "#ffe08a", tail: "#ff8a1c", width: 0.24, len: 1.1, speed: 55, flash: 0.36, burst: 3 },
  PIERCE2: { head: "#ffe69c", tail: "#ff9a2a", width: 0.22, len: 1.5, speed: 66, flash: 0.42, burst: 3 },
  SPLASH: { head: "#ffdc8a", tail: "#ff6a1a", width: 0.28, len: 0.9, speed: 44, flash: 0.48, burst: 2 },
} as const;
/** Cosmetic bullets per sim shot and their spacing (s): a rifle shot reads as a short burst. Damage is per sim shot. */
const BURST_GAP = 0.05;
/**
 * Camera rig (ADR-0010): a fixed defensive view. It never moves forward or follows the squad; the squad
 * sits in the lower part of a portrait screen and the whole street width plus the far spawn end is visible.
 * fov is horizontal on portrait screens (so the street width always fits) and vertical otherwise.
 */
const CAM = { y: 22, z: -10, look: 10, fov: 36 };
{
  // Dev: ?cam=y,z,look,fov to try framings in the phone simulator.
  const c = new URLSearchParams(location.search).get("cam")?.split(",").map(Number);
  if (c && c.length >= 3 && c.every(Number.isFinite)) { CAM.y = c[0]!; CAM.z = c[1]!; CAM.look = c[2]!; if (c[3]) CAM.fov = c[3]; }
}
let MUZZLE = { x: 0.24, y: 1.22, z: 0.78 };
interface Corpse { kind: EnemyType | "BOSS" | "SOLDIER"; x: number; z: number; age: number; yaw: number }

export async function createEngine(canvas: HTMLCanvasElement, kind: EngineKind, tier: Tier): Promise<{ engine: AbstractEngine; actual: string }> {
  const aa = TIER[tier].aa;
  if (kind === "webgpu" && "gpu" in navigator) {
    try {
      const e = new WebGPUEngine(canvas, { antialias: aa, adaptToDeviceRatio: false });
      await e.initAsync();
      return { engine: e, actual: "webgpu" };
    } catch (err) {
      console.warn("WebGPU init failed, falling back to WebGL2", err);
    }
  }
  const e = new Engine(canvas, aa, { preserveDrawingBuffer: false, stencil: true, disableWebGL2Support: false, powerPreference: "high-performance" }, false);
  if (e.webGLVersion < 2) {
    e.dispose();
    throw new Error("WebGL2 is required (02/07 baseline) and this browser did not provide it.");
  }
  return { engine: e, actual: "webgl2" };
}

export class GameRenderer {
  readonly scene: Scene;
  private readonly camera: FreeCamera;
  private soldiers!: Crowd;
  private enemies = new Map<EnemyType, Crowd>();
  /** Near-LOD crowds (High/Ultra): richer builds for zombies close to the squad. */
  private enemiesNear = new Map<EnemyType, Crowd>();
  private world!: WorldHandles;
  private shadowGen: ShadowGenerator | null = null;
  private boss!: Crowd;
  private sun: DirectionalLight;
  /** Which roles use licensed models vs placeholders (dev panel / evidence). */
  readonly assetReport: Record<string, string> = {};
  private tracers: Mesh;
  private tracerBuf: Float32Array;
  private tracerLife: Tracer[] = [];
  private style: (typeof TRACER_STYLE)[keyof typeof TRACER_STYLE];
  private heavy: boolean;
  /** Lateral squad speed (m/s) for strafe animation, and the interpolated assault timeline. */
  private strafe = 0;
  private lastAnchorX = 0;
  private progPrev = 0;
  private progCur = 0;
  /** Moving gates and barricades (ADR-0010): one node each, positioned from the sim timeline every frame. */
  private gateNodes = new Map<number, TransformNode>();
  private barricadeNodes = new Map<number, TransformNode>();
  private gateFrame!: { post: Mesh; beam: Mesh; cap: Mesh };
  private barricadeParts!: { body: Mesh; stripe: Mesh };
  /** Recoil timers per soldier and hit-reaction timers per enemy (seconds left). */
  private recoil = new Map<number, number>();
  private hitReact = new Map<number, number>();
  private frameShots = 0;
  private frameKills = 0;
  private telegraph: Mesh;
  private gateTextures: Array<{ tex: DynamicTexture; op: GateOp }> = [];
  private gatePanels = new Map<string, Mesh>();
  private gatePulse = new Map<string, number>();
  private positions = new Map<string, Pos>();
  private lastType = new Map<number, EnemyType | "BOSS">();
  private corpses: Corpse[] = [];
  private readonly instr: SceneInstrumentation;
  private readonly tierCfg: (typeof TIER)[Tier];
  readonly fx: Effects;
  private blobs!: Blobs;
  private rings!: ColliderRings;
  private breachLine!: Mesh;
  /** Dev: draw sim collision bodies and the breach line. */
  showColliders = false;
  private enemyYaw = new Map<number, number>();
  private shake = 0;
  reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

  /** Dev weapon swap: tracer style and gunfire sound follow the new weapon. */
  setWeapon(w: WeaponStats): void {
    this.weapon = w;
    this.style = TRACER_STYLE[w.mode];
    this.heavy = w.damage >= 50;
  }

  constructor(readonly engine: AbstractEngine, readonly level: LevelConfig, readonly tier: Tier, public weapon: WeaponStats) {
    this.tierCfg = TIER[tier];
    this.style = TRACER_STYLE[weapon.mode];
    this.heavy = weapon.damage >= 50;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    engine.setHardwareScalingLevel(this.tierCfg.scaling === 0 ? 1 / dpr : this.tierCfg.scaling);
    const scene = new Scene(engine);
    this.scene = scene;
    this.instr = new SceneInstrumentation(scene);
    // Daylight grade (quality directive §4): bright sky, neutral tone mapping that keeps albedo colours,
    // gentle contrast, a faint vignette. No bloom; fog only far down the road.
    const sky = Color3.FromHexString("#c4d8ea");
    scene.clearColor = new Color4(sky.r, sky.g, sky.b, 1);
    scene.ambientColor = new Color3(0.3, 0.3, 0.32);
    scene.fogMode = Scene.FOGMODE_LINEAR;
    scene.fogColor = sky;
    scene.fogStart = 75;
    scene.fogEnd = 170;
    scene.skipPointerMovePicking = true;
    const ip = scene.imageProcessingConfiguration;
    ip.toneMappingEnabled = true;
    ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_KHR_PBR_NEUTRAL;
    ip.exposure = 1.0;
    ip.contrast = 1.08;
    ip.vignetteEnabled = true;
    ip.vignetteWeight = 0.5;
    ip.vignetteColor = new Color4(0.1, 0.12, 0.15, 0);

    const cam = new FreeCamera("cam", new Vector3(0, CAM.y, CAM.z), scene);
    cam.fov = (CAM.fov * Math.PI) / 180;
    cam.minZ = 0.5;
    cam.maxZ = 260;
    cam.inputs.clear();
    this.camera = cam;
    if (this.tierCfg.ssao) {
      // Ultra: screen-space ambient occlusion for contact darkening where characters meet the road and each other.
      const ao = new SSAO2RenderingPipeline("ssao", scene, { ssaoRatio: 0.5, blurRatio: 1 }, [cam], true);
      ao.radius = 0.9;
      ao.totalStrength = 0.85;
      ao.samples = 16;
      ao.maxZ = 60;
      ao.expensiveBlur = true;
    }

    // Sky fill from above with a warm asphalt bounce, plus a warm sun from behind the camera and to the
    // left so the squad's backs and the horde's faces both catch light.
    const hemi = new HemisphericLight("hemi", new Vector3(0.1, 1, -0.15), scene);
    hemi.intensity = 1.0;
    hemi.diffuse = Color3.FromHexString("#e8f0ff");
    hemi.groundColor = Color3.FromHexString("#9a978f");
    hemi.specular = Color3.Black();
    const sun = new DirectionalLight("sun", new Vector3(0.35, -1, 0.3), scene);
    sun.intensity = 1.6;
    sun.diffuse = Color3.FromHexString("#fff8ec");
    sun.specular = Color3.FromHexString("#fff8ec").scale(0.3);
    sun.position = new Vector3(-20, 40, -20);

    this.world = buildWorld(scene, level, this.tierCfg.shadows > 0);
    this.buildGates();
    this.buildBarricades();

    this.sun = sun;

    // Tracers: one thin-instanced streak mesh (crossed ribbons, additive, hot head fading to a warm tail), pooled.
    const tr = tracerMesh(scene, this.style);
    this.tracerBuf = new Float32Array(16 * this.tierCfg.tracers);
    tr.thinInstanceSetBuffer("matrix", this.tracerBuf, 16, false);
    tr.thinInstanceCount = 0;
    tr.alwaysSelectAsActiveMesh = true;
    this.tracers = tr;

    this.fx = new Effects(scene, this.tierCfg.fx);
    this.blobs = new Blobs(scene, 200);
    this.rings = new ColliderRings(scene, 400);
    this.breachLine = MeshBuilder.CreateGround("dev-breach", { width: (CORRIDOR_HALF * 2) / 100, height: 0.08 }, scene);
    const blm = new StandardMaterial("dev-breach-mat", scene);
    blm.disableLighting = true;
    blm.emissiveColor = new Color3(1, 0.2, 0.15);
    this.breachLine.material = blm;
    this.breachLine.position.set(0, 0.07, BREACH_Z / 100);
    this.breachLine.setEnabled(false);

    const tg = MeshBuilder.CreateGround("telegraph", { width: 1, height: 1 }, scene);
    const tgMat = new StandardMaterial("tgMat", scene);
    tgMat.emissiveColor = Color3.FromHexString("#ff4a3d");
    tgMat.disableLighting = true;
    tgMat.alpha = 0.4;
    tg.material = tgMat;
    tg.position.y = 0.04;
    tg.isVisible = false;
    this.telegraph = tg;

    engine.onContextRestoredObservable.add(() => this.redrawGateLabels());
  }

  /** Construct and load character crowds (licensed models where available, else placeholders). */
  static async create(engine: AbstractEngine, level: LevelConfig, tier: Tier, weapon: WeaponStats, useModels = true): Promise<GameRenderer> {
    const r = new GameRenderer(engine, level, tier, weapon);
    await r.buildCrowds(useModels);
    if (useModels) {
      // Licensed environment (Poly Haven, CC0) when installed; procedural placeholders otherwise.
      const env = new EnvDresser(r.scene, tier === "high" || tier === "ultra");
      try {
        const t0 = performance.now();
        if (await env.dress(r.world)) {
          r.assetReport.env = `${Object.keys(env.report).length} props, ${Math.round(performance.now() - t0)} ms`;
          if (r.shadowGen) for (const m of env.casters) r.shadowGen.addShadowCaster(m);
        }
      } catch (err) {
        console.warn("environment assets failed, keeping placeholders", err);
      }
    }
    return r;
  }

  private async buildCrowds(useModels: boolean): Promise<void> {
    const scene = this.scene;
    const t0 = performance.now();
    const detail = this.tierCfg.detail;
    const manifest = useModels ? await loadManifest() : null;
    const tc = this.tierCfg;
    const source = async (role: string, fallback: () => CrowdSource, variant: Variant = tc.far): Promise<CrowdSource> => {
      const entry = manifest?.roles[role];
      if (entry) {
        try {
          const src = await loadRole(scene, role, entry, { rifle: role === "soldier", variant });
          this.assetReport[variant === tc.far ? role : `${role}/${variant}`] = src.label + (src.runSpeed ? ` (clip ${src.runSpeed.toFixed(2)} m/s)` : "");
          return src;
        } catch (err) {
          console.warn(`model for ${role} failed, using placeholder`, err);
        }
      }
      this.assetReport[role] = "placeholder";
      return fallback();
    };
    // Soldiers and the boss are always close to the camera: they use the near build when the tier has one.
    const best = tc.near ?? tc.far;
    const soldierSrc = await source("soldier", () => proceduralSource(scene, "soldier", { color: Color3.FromHexString("#2c4a66"), scale: 1, rifle: true, detail }), best);
    this.soldiers = new Crowd(scene, soldierSrc, 1, 48);
    MUZZLE = soldierSrc.muzzle ?? { x: 0.24, y: 1.22, z: 0.78 };
    for (const t of Object.keys(ENEMIES) as EnemyType[]) {
      const src = await source(t, () => proceduralSource(scene, `enemy-${t}`, { ...ENEMY_LOOK[t], detail }));
      // Models carry their own size; placeholders use the look scale.
      this.enemies.set(t, new Crowd(scene, src, src.label === "procedural" ? ENEMY_LOOK[t].scale : 1, 200, true));
      if (tc.near && src.label !== "procedural") {
        const near = await source(t, () => src, tc.near);
        if (near !== src) this.enemiesNear.set(t, new Crowd(scene, near, 1, 120, true));
      }
    }
    const bossSrc = await source("boss", () => proceduralSource(scene, "boss", { color: Color3.FromHexString("#4a2f3a"), scale: 1, bulk: 1.8, detail }), best);
    this.boss = new Crowd(scene, bossSrc, BOSS_SCALE, 2, true);
    this.assetReport.loadMs = String(Math.round(performance.now() - t0));

    if (this.tierCfg.shadows > 0) {
      const sg = new ShadowGenerator(this.tierCfg.shadows > 2 ? 4096 : this.tierCfg.shadows > 1 ? 2048 : 1024, this.sun);
      sg.usePercentageCloserFiltering = true;
      sg.bias = 0.002;
      sg.darkness = 0.45; // soft daylight shadows, never pitch black
      this.shadowGen = sg;
      this.sun.autoUpdateExtends = true;
      for (const m of [...this.soldiers.meshes, ...this.boss.meshes]) sg.addShadowCaster(m);
      if (this.tierCfg.shadows > 1) for (const c of [...this.enemies.values(), ...this.enemiesNear.values()]) for (const m of c.meshes) sg.addShadowCaster(m);
    }
  }

  /** Shared gate parts (ADR-0010): posts with glowing caps and a top beam; panels are per gate (they carry the label). */
  private buildGates(): void {
    const scene = this.scene;
    const frameMat = new StandardMaterial("gateFrame", scene);
    frameMat.diffuseColor = Color3.FromHexString("#d9e2ea");
    frameMat.specularColor = new Color3(0.5, 0.5, 0.5);
    frameMat.specularPower = 48;
    const capMat = new StandardMaterial("gateCap", scene);
    capMat.emissiveColor = Color3.FromHexString("#bfefff");
    capMat.diffuseColor = Color3.FromHexString("#7fd8ff");
    const post = MeshBuilder.CreateCylinder("gatePost", { height: 2.6, diameterTop: 0.16, diameterBottom: 0.24, tessellation: 12 }, scene);
    const beam = MeshBuilder.CreateBox("gateBeam", { width: 8.2, height: 0.14, depth: 0.14 }, scene);
    const cap = MeshBuilder.CreateCylinder("gateCap", { height: 0.34, diameterTop: 0.1, diameterBottom: 0.3, tessellation: 12 }, scene);
    post.material = frameMat;
    beam.material = frameMat;
    cap.material = capMat;
    for (const m of [post, beam, cap]) { m.isVisible = false; m.isPickable = false; }
    this.gateFrame = { post, beam, cap };
    for (const st of this.level.stations) this.ensureGate(st);
  }

  private ensureGate(st: Station): TransformNode {
    let node = this.gateNodes.get(st.id);
    if (node) return node;
    const scene = this.scene;
    node = new TransformNode(`gate-${st.id}`, scene);
    for (const x of [-4.05, 0, 4.05]) {
      const p = this.gateFrame.post.createInstance(`gp-${st.id}-${x}`);
      p.parent = node;
      p.position.set(x, 1.3, 0);
      const c = this.gateFrame.cap.createInstance(`gc-${st.id}-${x}`);
      c.parent = node;
      c.position.set(x, 2.75, 0);
    }
    const bm = this.gateFrame.beam.createInstance(`gb-${st.id}`);
    bm.parent = node;
    bm.position.set(0, 2.62, 0);
    for (const [lane, op] of [["L", st.left], ["R", st.right]] as const) {
      const plane = MeshBuilder.CreatePlane(`gate-${st.id}-${lane}`, { width: 3.9, height: 2.1 }, scene);
      plane.parent = node;
      plane.position.set(lane === "L" ? -2.02 : 2.02, 1.55, -0.35);
      // Laid back toward the high defensive camera (it looks down ~65 degrees) so the numbers read clearly.
      plane.rotation.x = 1.0;
      const tex = new DynamicTexture(`gtex-${st.id}-${lane}`, { width: 512, height: 256 }, scene, true);
      tex.hasAlpha = true;
      this.gateTextures.push({ tex, op });
      const mat = new StandardMaterial(`gmat-${st.id}-${lane}`, scene);
      mat.diffuseTexture = tex;
      mat.emissiveTexture = tex; // added to emissiveColor (black): a self-lit sign that still takes some shading
      mat.emissiveColor = Color3.Black();
      mat.useAlphaFromDiffuseTexture = true;
      mat.backFaceCulling = false;
      mat.specularColor = new Color3(0.25, 0.25, 0.25);
      plane.material = mat;
      this.gatePanels.set(`${st.id}${lane}`, plane);
    }
    node.setEnabled(false);
    this.gateNodes.set(st.id, node);
    this.redrawGateLabels();
    return node;
  }

  /** Barricade look: a concrete block wall with hazard-striped facing; one node per barricade. */
  private buildBarricades(): void {
    const scene = this.scene;
    const body = MeshBuilder.CreateBox("barBody", { size: 1 }, scene);
    const bm = new StandardMaterial("barBodyMat", scene);
    bm.diffuseColor = Color3.FromHexString("#b9b4a8");
    bm.specularColor = new Color3(0.05, 0.05, 0.05);
    body.material = bm;
    const stripe = MeshBuilder.CreatePlane("barStripe", { size: 1 }, scene);
    const tex = new DynamicTexture("barStripeTex", { width: 512, height: 64 }, scene, true);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    ctx.fillStyle = "#f0b429";
    ctx.fillRect(0, 0, 512, 64);
    ctx.fillStyle = "#1b1f24";
    for (let x = -64; x < 576; x += 64) { ctx.beginPath(); ctx.moveTo(x, 64); ctx.lineTo(x + 32, 64); ctx.lineTo(x + 64, 0); ctx.lineTo(x + 32, 0); ctx.closePath(); ctx.fill(); }
    tex.update();
    tex.wrapU = 1;
    const sm = new StandardMaterial("barStripeMat", scene);
    sm.diffuseTexture = tex;
    sm.emissiveColor = new Color3(0.25, 0.25, 0.25);
    sm.specularColor = Color3.Black();
    stripe.material = sm;
    for (const m of [body, stripe]) { m.isVisible = false; m.isPickable = false; }
    this.barricadeParts = { body, stripe };
    for (const b of this.level.barricades) this.ensureBarricade(b);
  }

  private ensureBarricade(b: Barricade): TransformNode {
    let node = this.barricadeNodes.get(b.id);
    if (node) return node;
    node = new TransformNode(`bar-${b.id}`, this.scene);
    const w = (b.xMax - b.xMin) / 100;
    const d = BARRICADE_DEPTH / 100;
    // Jersey-style blocks with small gaps so it reads as a built wall, not a slab.
    const blocks = Math.max(1, Math.round(w / 1.5));
    const bw = w / blocks;
    for (let i = 0; i < blocks; i++) {
      const cx = -w / 2 + bw * (i + 0.5);
      const body = this.barricadeParts.body.createInstance(`bb-${b.id}-${i}`);
      body.parent = node;
      body.scaling.set(bw - 0.08, 1.05, d);
      body.position.set(cx, 0.525, d / 2);
      // Hazard stripes on the face toward the squad and across the top, so it reads from the high camera.
      const face = this.barricadeParts.stripe.createInstance(`bs-${b.id}-${i}`);
      face.parent = node;
      face.scaling.set(bw - 0.1, 0.36, 1);
      face.position.set(cx, 0.7, -0.006);
      const top = this.barricadeParts.stripe.createInstance(`bt-${b.id}-${i}`);
      top.parent = node;
      top.scaling.set(bw - 0.1, d - 0.08, 1);
      top.rotation.x = Math.PI / 2;
      top.position.set(cx, 1.056, d / 2);
    }
    node.position.x = (b.xMin + b.xMax) / 200;
    node.setEnabled(false);
    if (this.shadowGen) for (const m of node.getChildMeshes()) this.shadowGen.addShadowCaster(m);
    this.barricadeNodes.set(b.id, node);
    return node;
  }

  /** Interpolated physical z (m) of a timeline item, smooth between sim ticks (cosmetic; the sim decides contact). */
  private itemZm(timelineZ: number, alpha: number): number {
    const prog = this.progPrev + (this.progCur - this.progPrev) * alpha;
    return ((timelineZ - prog) * ITEM_SPEED) / ASSAULT_RATE / 100;
  }

  private redrawGateLabels(): void {
    for (const { tex, op } of this.gateTextures) {
      const ctx = tex.getContext() as CanvasRenderingContext2D;
      const pos = positiveGate(op);
      const W = 512;
      const H = 256;
      ctx.clearRect(0, 0, W, H);
      // Solid banner: saturated blue for gains, red for losses, with a bright rim and a soft top highlight.
      const rr = (x: number, y: number, w: number, h: number, r: number) => {
        ctx.beginPath();
        ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
        ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
      };
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, pos ? "#5fc4ff" : "#ff6f61");
      g.addColorStop(0.55, pos ? "#1f86e0" : "#d6303a");
      g.addColorStop(1, pos ? "#155fb0" : "#981d2a");
      rr(8, 8, W - 16, H - 16, 34);
      ctx.fillStyle = g;
      ctx.fill();
      ctx.lineWidth = 12;
      ctx.strokeStyle = pos ? "#d8f2ff" : "#ffe1dc";
      ctx.stroke();
      const hl = ctx.createLinearGradient(0, 8, 0, H * 0.45);
      hl.addColorStop(0, "rgba(255,255,255,0.45)");
      hl.addColorStop(1, "rgba(255,255,255,0)");
      rr(20, 18, W - 40, H * 0.4, 26);
      ctx.fillStyle = hl;
      ctx.fill();
      ctx.font = "900 168px system-ui, 'Segoe UI', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineJoin = "round";
      ctx.lineWidth = 18;
      ctx.strokeStyle = pos ? "#0b3f7a" : "#5c0f18";
      ctx.strokeText(gateLabel(op), W / 2, H / 2 + 10);
      ctx.fillStyle = "#ffffff";
      ctx.fillText(gateLabel(op), W / 2, H / 2 + 10);
      tex.update();
    }
  }

  /** Dev fast-forward: drop transient effects (tracers, flashes) that piled up without frames in between. */
  clearTransient(): void {
    this.tracerLife = [];
    this.tracers.thinInstanceCount = 0;
    this.fx.clear();
  }

  /** Call before each sim.step() so interpolation has the previous positions. */
  snapshot(): void {
    for (const p of this.positions.values()) { p.px = p.x; p.pz = p.z; }
  }

  /** After a step: fresh positions become "current"; sim events spawn effects. */
  afterStep(sim: Sim): void {
    const s = sim.state;
    const big = sim.weapon.mode === "SPLASH";
    let newSoldierFrom = Infinity;
    this.strafe = (s.anchorX - this.lastAnchorX) * 0.3; // cm/tick -> m/s at 30 Hz (signed)
    this.lastAnchorX = s.anchorX;
    this.progPrev = this.progCur;
    this.progCur = s.progress;
    for (const st of s.stations) this.ensureGate(st);
    for (const b of s.barricades) this.ensureBarricade(b);
    // Events first, while dead entities still have known positions.
    for (const ev of sim.events) {
      switch (ev.t) {
        case "shot": {
          const x = ev.x1 / 100 + MUZZLE.x;
          const z = ev.z1 / 100 + MUZZLE.z;
          const hit = ev.enemyId !== 0;
          const tx = ev.x2 / 100;
          const tz = ev.z2 / 100;
          const ty = hit ? (this.lastType.get(ev.enemyId) === "BOSS" ? 2.6 : 1.05) : MUZZLE.y - 0.15;
          const len = Math.max(0.01, Math.hypot(tx - x, ty - MUZZLE.y, tz - z));
          for (let k = 0; k < this.style.burst; k++) {
            if (this.tracerLife.length >= this.tierCfg.tracers) this.tracerLife.shift();
            // Later rounds start behind the muzzle (negative t = not yet fired) with a little spread.
            const j = k === 0 ? 0 : (((ev.soldierId * 7 + k * 13 + s.tick) % 9) - 4) * 0.012;
            this.tracerLife.push({ x, y: MUZZLE.y, z, dx: (tx - x) / len + j, dy: (ty - MUZZLE.y) / len, dz: (tz - z) / len, dist: len, t: -k * BURST_GAP * this.style.speed, hit: hit && k === 0 });
          }
          this.fx.muzzle(x, MUZZLE.y, z, this.style.flash, big, 0);
          this.recoil.set(ev.soldierId, 0.09);
          if (hit) this.hitReact.set(ev.enemyId, 0.16);
          this.frameShots++;
          break;
        }
        case "kill": {
          const type = this.lastType.get(ev.enemyId) ?? "E1";
          this.corpses.push({ kind: type, x: ev.x / 100, z: ev.z / 100, age: 0, yaw: Math.PI });
          this.fx.death(ev.x / 100, ev.z / 100, type === "BOSS" ? 3 : 1);
          this.frameKills++;
          if (type === "BOSS") { audio.explosion(true); if (!this.reducedMotion) this.shake = 0.5; }
          break;
        }
        case "soldierDied": {
          const p = this.positions.get(`s${ev.soldierId}`);
          if (p && ev.cause !== "gate") { this.corpses.push({ kind: "SOLDIER", x: p.x / 100, z: p.z / 100, age: 0, yaw: 0 }); this.fx.death(p.x / 100, p.z / 100); }
          else if (p) this.fx.recruit(p.x / 100, p.z / 100); // a minus gate dismisses soldiers: a puff, no body
          break;
        }
        case "barricade": {
          // A soldier crushed by a barricade: impact burst at its body, red flash, and a short camera kick.
          this.fx.impact(ev.x / 100, ev.z / 100, true, 0.9);
          this.hitReact.set(-ev.soldierId, 0.3);
          if (!this.reducedMotion) this.shake = Math.max(this.shake, 0.18);
          audio.explosion(false);
          break;
        }
        case "gate": {
          if (ev.after > ev.before) newSoldierFrom = Math.min(newSoldierFrom, s.nextSoldierId - (ev.after - ev.before));
          this.gatePulse.set(`${ev.stationId}${ev.lane}`, 0.4);
          audio.gate(ev.after >= ev.before);
          break;
        }
        case "strike": {
          this.fx.strike((ev.xMin + ev.xMax) / 200, 0, (ev.xMax - ev.xMin) / 100);
          if (!this.reducedMotion) this.shake = 0.35;
          audio.explosion(true);
          break;
        }
        default:
          break;
      }
    }
    for (const so of s.soldiers) if (so.id >= newSoldierFrom) this.fx.recruit(so.x / 100, so.z / 100);
    const seen = new Set<string>();
    const set = (key: string, x: number, z: number) => {
      seen.add(key);
      const p = this.positions.get(key);
      if (p) { p.x = x; p.z = z; } else this.positions.set(key, { px: x, pz: z, x, z });
    };
    set("anchor", s.anchorX, 0);
    for (const so of s.soldiers) set(`s${so.id}`, so.x, so.z);
    for (const e of s.enemies) { set(`e${e.id}`, e.x, e.z); this.lastType.set(e.id, e.type); }
    for (const k of this.positions.keys()) if (!seen.has(k)) this.positions.delete(k);
    if (this.lastType.size > 2000) {
      const live = new Set(s.enemies.map((e) => e.id));
      for (const id of this.lastType.keys()) if (!live.has(id)) this.lastType.delete(id);
    }
  }

  /** Lasting damage tint: badly hurt zombies stay faintly reddened between hits. */
  private hurt(e: { hp: number; maxHp: number }): number {
    return e.maxHp > 0 ? 0.6 * (1 - e.hp / e.maxHp) : 0;
  }

  /** LOD pick: the near build within nearM metres ahead of (or behind) the squad, else the far build. */
  private crowdFor(type: EnemyType, ahead: number): Crowd {
    return (ahead < this.tierCfg.nearM && this.enemiesNear.get(type)) || this.enemies.get(type)!;
  }

  private lerp(key: string, a: number): [number, number] {
    const p = this.positions.get(key);
    if (!p) return [0, 0];
    return [(p.px + (p.x - p.px) * a) / 100, (p.pz + (p.z - p.pz) * a) / 100];
  }

  render(sim: Sim, alpha: number, dt: number): void {
    const s = sim.state;
    const az = 0;
    // Camera (ADR-0010): fixed defensive view; only a brief shake on heavy impacts.
    this.shake = Math.max(0, this.shake - dt);
    const sh = this.shake > 0 ? Math.sin(performance.now() * 0.09) * this.shake * 0.25 : 0;
    const portrait = this.engine.getRenderWidth() < this.engine.getRenderHeight();
    this.camera.fovMode = portrait ? Camera.FOVMODE_HORIZONTAL_FIXED : Camera.FOVMODE_VERTICAL_FIXED;
    this.camera.fov = ((portrait ? CAM.fov * 0.9 : CAM.fov) * Math.PI) / 180;
    this.camera.position.set(sh, CAM.y + sh * 0.5, CAM.z);
    this.camera.setTarget(new Vector3(0, 0, CAM.look));

    // Gates and barricades slide toward the line (positions from the sim timeline, interpolated).
    const viewM = ITEM_VIEW_Z / 100;
    for (const st of s.stations) {
      const node = this.gateNodes.get(st.id);
      if (!node) continue;
      const z = this.itemZm(st.z, alpha);
      node.setEnabled(z < viewM && z > -4);
      node.position.z = z;
    }
    for (const b of s.barricades) {
      const node = this.barricadeNodes.get(b.id);
      if (!node) continue;
      const z = this.itemZm(b.z, alpha);
      node.setEnabled(z < viewM && z > -6);
      node.position.z = z;
    }

    this.soldiers.begin();
    this.blobs.begin();
    this.rings.begin();
    // Soldiers (ADR-0010): drawn exactly at their interpolated sim positions. Holding the line they play the
    // standing fire clip; moving into a slot (recruits, closing up) they run there facing their travel.
    for (const so of s.soldiers) {
      const [x, z] = this.lerp(`s${so.id}`, alpha);
      const p = this.positions.get(`s${so.id}`);
      const vx = p ? p.x - p.px : 0;
      const vz = p ? p.z - p.pz : 0;
      const rc = this.recoil.get(so.id) ?? 0;
      const k = rc > 0 ? rc / 0.09 : 0;
      this.blobs.add(x, z, 0.38);
      if (this.showColliders) this.rings.add(x, z, SOLDIER_RADIUS / 100, false);
      const reforming = Math.abs(vz) > 1.5 || Math.abs(vx) > LATERAL_STRIDE;
      if (reforming && this.soldiers.clips.run) {
        const speed = Math.hypot(vx, vz) * 0.3; // m/s
        const fps = this.soldiers.runSpeed ? Math.max(18, Math.min(60, (30 * speed) / this.soldiers.runSpeed)) : 30;
        this.soldiers.push(x, z, Math.atan2(vx, vz), this.soldiers.clip("run"), so.id * 3, fps);
      } else if (Math.abs(this.strafe) > 0.3 && this.soldiers.clips.strafeR && this.soldiers.clips.strafeL) {
        // Side-step while firing (ADR-0010): legs carry the soldier sideways, the rifle stays on the street.
        const speed = Math.abs(this.strafe);
        const fps = this.soldiers.runSpeed ? Math.max(18, Math.min(60, (30 * speed) / this.soldiers.runSpeed)) : 30;
        this.soldiers.push(x, z - 0.07 * k, 0, this.soldiers.clip(this.strafe > 0 ? "strafeR" : "strafeL"), so.id * 3, fps, -0.06 * k);
      } else {
        // Holding still: standing fire with a slight lean while easing in or out of a side-step.
        const lean = Math.max(-0.12, Math.min(0.12, this.strafe * 0.02));
        this.soldiers.push(x, z - 0.07 * k, lean, this.soldiers.clip("shoot"), so.id * 3, this.soldiers.clips.shoot ? 30 : 14, -0.06 * k);
      }
    }
    for (const c of this.enemies.values()) c.begin();
    for (const c of this.enemiesNear.values()) c.begin();
    this.boss.begin();
    const seenE = new Set<number>();
    for (const e of s.enemies) {
      const [x, z] = this.lerp(`e${e.id}`, alpha);
      const attacking = e.atkCd >= 0;
      if (e.type === "BOSS") {
        const winding = attacking || (s.boss?.telegraphStart ?? -1) >= 0;
        // Visual body is larger than the 85 cm sim radius: draw it set back so it never covers the squad.
        const hb = this.hitReact.get(e.id) ?? 0;
        this.blobs.add(x, z + 1.2, 1.5);
        this.boss.push(x, z + 1.2 + hb * 0.3, Math.PI, this.boss.clip(winding ? "attack" : "run"), 0, 22, -hb * 0.15, 0, hb / 0.14);
        continue;
      }
      const crowd = this.crowdFor(e.type, z - az);
      const range = crowd.clip(attacking || isTelegraphing(e) ? "attack" : "run");
      // Hit reaction: a short knock back and recoil of the torso.
      const h = (this.hitReact.get(e.id) ?? 0) / 0.16;
      // No foot sliding: play the walk/run cycle at the rate that matches this zombie's own ground speed.
      let fps = crowd.label === "procedural" ? ENEMY_FPS[e.type] : MODEL_FPS[e.type];
      if (crowd.runSpeed && range === crowd.clip("run")) {
        const ground = (ENEMIES[e.type].speedZ * (e.pace ?? 100)) / 10000; // m/s
        fps = Math.max(14, Math.min(60, (30 * ground) / crowd.runSpeed));
      }
      // Face the walking direction (lane sway, lunges), smoothed so the crowd never snaps.
      const p = this.positions.get(`e${e.id}`);
      let yaw = this.enemyYaw.get(e.id) ?? Math.PI;
      if (p && !attacking) {
        const vx = p.x - p.px;
        const vz = p.z - p.pz;
        if (vx * vx + vz * vz > 1) {
          let d = Math.atan2(vx, vz) - yaw;
          d = Math.atan2(Math.sin(d), Math.cos(d));
          yaw += d * Math.min(1, dt * 5);
        }
      }
      this.enemyYaw.set(e.id, yaw);
      seenE.add(e.id);
      this.blobs.add(x, z, e.radius / 100 + 0.12);
      if (this.showColliders) this.rings.add(x, z, e.radius / 100, true);
      crowd.push(x, z + 0.18 * h, yaw, range, e.id * 7, fps, -0.3 * h, 0, Math.max(h, this.hurt(e)));
    }
    for (const id of this.enemyYaw.keys()) if (!seenE.has(id)) this.enemyYaw.delete(id);
    this.blobs.end();
    this.rings.end(this.showColliders);
    this.breachLine.setEnabled(this.showColliders);
    // Corpses: play the death clip once (models) or topple (placeholders), rest, then sink and vanish (no gore, 05 §1).
    const keep: Corpse[] = [];
    for (const c of this.corpses) {
      c.age += dt;
      const target = c.kind === "SOLDIER" ? this.soldiers : c.kind === "BOSS" ? this.boss : this.crowdFor(c.kind, c.z - az);
      const death = target.clips.death;
      const life = death ? (death[1] - death[0]) / 30 + 0.9 : 1.8;
      if (c.age > life) continue;
      keep.push(c);
      const y = c.age > life - 0.7 ? -(c.age - (life - 0.7)) * 1.2 : 0;
      if (death) {
        const f = Math.min(death[1], death[0] + Math.floor(c.age * 30));
        target.push(c.x, c.z, c.yaw, [f, f], 0, 0, 0, y);
      } else {
        const fall = Math.min(1, c.age / 0.35);
        target.push(c.x, c.z, c.yaw, target.clip("attack"), 0, 0, (-Math.PI / 2) * (fall * fall), y);
      }
    }
    this.corpses = keep.slice(-150);
    this.soldiers.end();
    for (const c of this.enemies.values()) { c.end(); c.advance(dt); }
    for (const c of this.enemiesNear.values()) { c.end(); c.advance(dt); }
    this.boss.end();
    this.boss.advance(dt);
    this.soldiers.advance(dt);

    // Tracers: bright streaks that fly down the shot line; impacts land when the bullet arrives.
    for (const [k, v] of this.recoil) { const nv = v - dt; if (nv <= 0) this.recoil.delete(k); else this.recoil.set(k, nv); }
    for (const [k, v] of this.hitReact) { const nv = v - dt; if (nv <= 0) this.hitReact.delete(k); else this.hitReact.set(k, nv); }
    let n = 0;
    const st = this.style;
    const keepT: Tracer[] = [];
    for (const t of this.tracerLife) {
      t.t += st.speed * dt;
      const head = Math.min(t.dist, t.t);
      const tail = Math.max(0, t.t - st.len);
      if (tail >= t.dist) {
        if (t.hit) this.fx.impact(t.x + t.dx * t.dist, t.z + t.dz * t.dist, this.weapon.mode === "SPLASH", t.y + t.dy * t.dist);
        continue;
      }
      keepT.push(t);
      if (t.t <= 0) continue; // burst round not fired yet
      const seg = Math.max(0.05, head - tail);
      const mid = (head + tail) / 2;
      // Basis: Z axis along the travel direction, scaled to the streak length.
      const yaw = Math.atan2(t.dx, t.dz);
      const pitch = -Math.asin(Math.max(-1, Math.min(1, t.dy)));
      const cy = Math.cos(yaw);
      const sy = Math.sin(yaw);
      const cp = Math.cos(pitch);
      const sp = Math.sin(pitch);
      this.tracerBuf.set([cy, 0, -sy, 0, sy * sp, cp, cy * sp, 0, sy * cp * seg, -sp * seg, cy * cp * seg, 0,
        t.x + t.dx * mid, t.y + t.dy * mid, t.z + t.dz * mid, 1], n * 16);
      n++;
    }
    this.tracerLife = keepT;
    audio.gunfire(this.frameShots, this.weapon.mode, this.heavy);
    audio.kill(this.frameKills);
    const blasts = this.fx.takeBlasts();
    if (blasts > 0) audio.explosion(false);
    this.frameShots = 0;
    this.frameKills = 0;
    this.tracers.thinInstanceCount = n;
    this.tracers.thinInstanceBufferUpdated("matrix");
    this.fx.update(dt);

    // Gate pulse when crossed, then the used gate fades.
    for (const [key, t] of this.gatePulse) {
      const p = this.gatePanels.get(key);
      const nt = t - dt;
      if (p) { const k = Math.max(0, nt) / 0.4; p.scaling.setAll(1 + 0.25 * k); }
      if (nt <= 0) { this.gatePulse.delete(key); if (p) p.visibility = 0.25; } else this.gatePulse.set(key, nt);
    }

    const b = s.boss;
    if (b && b.telegraphStart >= 0) {
      const boss = s.enemies.find((e) => e.id === b.enemyId);
      (this.telegraph.material as StandardMaterial).alpha = 0.3 + 0.25 * Math.abs(Math.sin(performance.now() * 0.012));
      this.telegraph.isVisible = true;
      this.telegraph.scaling.x = (b.regionXMax - b.regionXMin) / 100;
      const zNear = -6;
      const zFar = boss ? boss.z / 100 : az + 8;
      this.telegraph.scaling.z = Math.max(2, zFar - zNear);
      this.telegraph.position.x = (b.regionXMin + b.regionXMax) / 200;
      this.telegraph.position.z = (zNear + zFar) / 2;
    } else this.telegraph.isVisible = false;

    this.scene.render();
  }

  /** Screen position (CSS px, relative to the canvas) of a sim point, for DOM HUD anchoring. */
  screenOf(xCm: number, yM: number, zCm: number): { x: number; y: number } {
    const eng = this.engine;
    const vp = this.camera.viewport.toGlobal(eng.getRenderWidth(), eng.getRenderHeight());
    const p = Vector3.Project(new Vector3(xCm / 100, yM, zCm / 100), Matrix.Identity(), this.scene.getTransformMatrix(), vp);
    const scale = eng.getHardwareScalingLevel();
    return { x: p.x * scale, y: p.y * scale };
  }

  /** Visible triangles: per-instance triangles x instance counts (thin instances aren't in scene totals). */
  stats(): { triangles: number; drawCalls: number; instances: number } {
    let tris = 0;
    let instances = 0;
    for (const m of this.scene.meshes) {
      if (!m.isEnabled() || !m.isVisible) continue;
      const mesh = m as Mesh;
      const count = mesh.hasThinInstances ? mesh.thinInstanceCount : 1;
      if (count === 0) continue;
      tris += (mesh.getTotalIndices() / 3) * count;
      instances += count;
    }
    return { triangles: Math.round(tris), drawCalls: this.instr.drawCallsCounter.current, instances };
  }

  dispose(): void {
    this.scene.dispose();
  }
}
