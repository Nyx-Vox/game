/**
 * Babylon renderer. Reads sim state, never writes it (07 §3/§4).
 * Units: sim centimetres -> scene metres. Babylon is left-handed with +Z forward,
 * matching 02's X lateral / Z forward / Y up convention.
 */
import {
  AbstractEngine, Color3, Color4, DirectionalLight, DynamicTexture, Engine, FreeCamera, HemisphericLight, ImageProcessingConfiguration,
  Matrix, Mesh, MeshBuilder, Scene, SceneInstrumentation, ShadowGenerator, SSAO2RenderingPipeline, StandardMaterial, Vector3, WebGPUEngine,
} from "@babylonjs/core";
import { ENEMIES, isTelegraphing, type EnemyType, type GateOp, type LevelConfig, type Sim, type WeaponStats } from "@breakline/sim";
import { audio } from "./audio";
import { Crowd, proceduralSource, type CrowdLook, type CrowdSource } from "./crowd";
import { loadManifest, loadRole, type Variant } from "./assets";
import { Blobs, Effects, tracerMesh } from "./effects";
import { buildWorld, type WorldHandles } from "./world";
import { EnvDresser } from "./env";

export type Tier = "low" | "medium" | "high" | "ultra";
export type EngineKind = "webgl2" | "webgpu";

/**
 * Quality tiers (quality directive §3). far/near: character build used beyond / within nearM metres of the
 * squad (lo 512 px base colour ~2-3k tris; md 1024 px + normal map ~7k; hi source-res + normal map <=16k).
 */
const TIER = {
  low: { scaling: 1.25, detail: 6, tracers: 96, fx: 48, shadows: 0, aa: false, far: "lo", near: null, nearM: 0, ssao: false },
  medium: { scaling: 1, detail: 8, tracers: 160, fx: 96, shadows: 1, aa: false, far: "lo", near: null, nearM: 0, ssao: false },
  high: { scaling: 0, detail: 10, tracers: 256, fx: 160, shadows: 2, aa: true, far: "lo", near: "md", nearM: 16, ssao: false }, // 0 = native pixels (max 2x)
  ultra: { scaling: 0, detail: 12, tracers: 320, fx: 220, shadows: 3, aa: true, far: "md", near: "hi", nearM: 22, ssao: true },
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
  SINGLE: { head: "#ffd978", tail: "#ff7410", width: 0.045, len: 1.2, speed: 150, flash: 0.34 },
  PIERCE2: { head: "#ffe9a8", tail: "#ffa020", width: 0.04, len: 1.8, speed: 210, flash: 0.4 },
  SPLASH: { head: "#ffc860", tail: "#ff5a0a", width: 0.075, len: 0.6, speed: 75, flash: 0.44 },
} as const;
/** Muzzle offset from the soldier origin (rifle tip), metres. */
/** Camera rig (ADR-0006): high chase camera, squad in the lower third, long view of the road. */
const CAM = { y: 15, z: -10.5, look: 9.5, fov: 50 };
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
  private readonly style: (typeof TRACER_STYLE)[keyof typeof TRACER_STYLE];
  private readonly heavy: boolean;
  private squadSpeed = 0;
  private lastAnchorZ = 0;
  /** Recoil timers per soldier and hit-reaction timers per enemy (seconds left). */
  private recoil = new Map<number, number>();
  private hitReact = new Map<number, number>();
  private frameShots = 0;
  /** Smoothed visual offset of each soldier from the anchor, so formation changes glide (cosmetic). */
  private soldierVis = new Map<number, { x: number; z: number }>();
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
  private enemyYaw = new Map<number, number>();
  private camX = 0;
  private shake = 0;
  reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

  constructor(readonly engine: AbstractEngine, readonly level: LevelConfig, readonly tier: Tier, readonly weapon: WeaponStats) {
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

    const cam = new FreeCamera("cam", new Vector3(0, 8, -10), scene);
    cam.fov = (CAM.fov * Math.PI) / 180; // vertical FOV (02 §1 amended by the quality directive §10)
    cam.minZ = 0.5;
    cam.maxZ = 180;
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
    hemi.intensity = 0.95;
    hemi.diffuse = Color3.FromHexString("#eef4ff");
    hemi.groundColor = Color3.FromHexString("#7d776e");
    hemi.specular = Color3.Black();
    const sun = new DirectionalLight("sun", new Vector3(0.35, -1, 0.3), scene);
    sun.intensity = 1.55;
    sun.diffuse = Color3.FromHexString("#fff1dc");
    sun.specular = Color3.FromHexString("#fff1dc").scale(0.3);
    sun.position = new Vector3(-20, 40, -20);

    this.world = buildWorld(scene, level, this.tierCfg.shadows > 0);
    this.buildGates();
    this.buildHazards();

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
      this.enemies.set(t, new Crowd(scene, src, src.label === "procedural" ? ENEMY_LOOK[t].scale : 1, 200));
      if (tc.near && src.label !== "procedural") {
        const near = await source(t, () => src, tc.near);
        if (near !== src) this.enemiesNear.set(t, new Crowd(scene, near, 1, 120));
      }
    }
    const bossSrc = await source("boss", () => proceduralSource(scene, "boss", { color: Color3.FromHexString("#4a2f3a"), scale: 1, bulk: 1.8, detail }), best);
    this.boss = new Crowd(scene, bossSrc, BOSS_SCALE, 2);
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

  private buildGates(): void {
    const scene = this.scene;
    const frameMat = new StandardMaterial("gateFrame", scene);
    frameMat.diffuseColor = Color3.FromHexString("#263442");
    frameMat.specularColor = new Color3(0.3, 0.3, 0.3);
    // Posts and beams for every station: two thin-instanced meshes (2 draw calls total).
    const post = MeshBuilder.CreateBox("gatePost", { width: 0.18, height: 3.2, depth: 0.18 }, scene);
    const beam = MeshBuilder.CreateBox("gateBeam", { width: 8.3, height: 0.2, depth: 0.2 }, scene);
    post.material = frameMat;
    beam.material = frameMat;
    const posts: number[] = [];
    const beams: number[] = [];
    for (const st of this.level.stations) {
      for (const x of [-4.05, 0, 4.05]) posts.push(x, 1.6, st.z / 100);
      beams.push(0, 3.2, st.z / 100);
    }
    const tbuf = (xyz: number[]) => {
      const b = new Float32Array((xyz.length / 3) * 16);
      for (let i = 0; i < xyz.length / 3; i++) b.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, xyz[i * 3]!, xyz[i * 3 + 1]!, xyz[i * 3 + 2]!, 1], i * 16);
      return b;
    };
    post.thinInstanceSetBuffer("matrix", tbuf(posts), 16, true);
    beam.thinInstanceSetBuffer("matrix", tbuf(beams), 16, true);
    if (this.level.stations.length === 0) { post.isVisible = false; beam.isVisible = false; }
    for (const st of this.level.stations) {
      const z = st.z / 100;
      for (const [lane, op] of [["L", st.left], ["R", st.right]] as const) {
        const plane = MeshBuilder.CreatePlane(`gate-${st.id}-${lane}`, { width: 3.95, height: 2.9 }, scene);
        plane.position.set(lane === "L" ? -2.02 : 2.02, 1.55, z);
        const tex = new DynamicTexture(`gtex-${st.id}-${lane}`, { width: 256, height: 192 }, scene, false);
        tex.hasAlpha = true;
        this.gateTextures.push({ tex, op });
        const mat = new StandardMaterial(`gmat-${st.id}-${lane}`, scene);
        mat.diffuseTexture = tex;
        mat.emissiveTexture = tex;
        mat.emissiveColor = new Color3(0.9, 0.9, 0.9);
        mat.alpha = 0.8;
        mat.disableLighting = true;
        mat.useAlphaFromDiffuseTexture = true;
        mat.backFaceCulling = false;
        plane.material = mat;
        this.gatePanels.set(`${st.id}${lane}`, plane);
      }
    }
    this.redrawGateLabels();
  }

  private buildHazards(): void {
    const scene = this.scene;
    const hm = new StandardMaterial("hazMat", scene);
    hm.diffuseColor = Color3.FromHexString("#eaa63c");
    const stripe = new StandardMaterial("hazStripe", scene);
    stripe.diffuseColor = Color3.FromHexString("#1b1f24");
    const stripes: number[] = [];
    for (const hz of this.level.hazards) {
      const w = (hz.xMax - hz.xMin) / 100;
      const b = MeshBuilder.CreateBox(`haz-${hz.id}`, { width: w, height: 0.7, depth: 0.6 }, scene);
      b.position.set((hz.xMin + hz.xMax) / 200, 0.35, hz.z / 100);
      b.material = hm;
      b.freezeWorldMatrix();
      for (let i = 0; i < Math.floor(w / 0.8); i++) stripes.push(hz.xMin / 100 + 0.4 + i * 0.8, hz.z / 100);
    }
    if (stripes.length) {
      const s = MeshBuilder.CreateBox("hazS", { width: 0.25, height: 0.72, depth: 0.62 }, scene);
      s.material = stripe;
      const c = Math.cos(0.5);
      const sn = Math.sin(0.5);
      const buf = new Float32Array((stripes.length / 2) * 16);
      for (let i = 0; i < stripes.length / 2; i++) buf.set([c, sn, 0, 0, -sn, c, 0, 0, 0, 0, 1, 0, stripes[i * 2]!, 0.35, stripes[i * 2 + 1]!, 1], i * 16);
      s.thinInstanceSetBuffer("matrix", buf, 16, true);
    }
  }

  private redrawGateLabels(): void {
    for (const { tex, op } of this.gateTextures) {
      const ctx = tex.getContext() as CanvasRenderingContext2D;
      const pos = positiveGate(op);
      ctx.clearRect(0, 0, 256, 192);
      const g = ctx.createLinearGradient(0, 0, 0, 192);
      g.addColorStop(0, pos ? "rgba(66,184,173,0.55)" : "rgba(200,70,70,0.55)");
      g.addColorStop(1, pos ? "rgba(30,110,140,0.3)" : "rgba(120,30,40,0.3)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 256, 192);
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 8;
      if (pos) ctx.strokeRect(6, 6, 244, 180);
      else { ctx.setLineDash([18, 12]); ctx.strokeRect(6, 6, 244, 180); ctx.setLineDash([]); }
      ctx.fillStyle = "#fff";
      ctx.shadowColor = "rgba(0,0,0,0.6)";
      ctx.shadowBlur = 8;
      ctx.font = "900 104px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(gateLabel(op), 128, 100);
      ctx.shadowBlur = 0;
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
    this.squadSpeed = Math.max(0, (s.anchorZ - this.lastAnchorZ) * 0.3); // cm/tick -> m/s at 30 Hz
    this.lastAnchorZ = s.anchorZ;
    // Events first, while dead entities still have known positions.
    for (const ev of sim.events) {
      switch (ev.t) {
        case "shot": {
          if (this.tracerLife.length >= this.tierCfg.tracers) this.tracerLife.shift();
          const x = ev.x1 / 100 + MUZZLE.x;
          const z = ev.z1 / 100 + MUZZLE.z;
          const hit = ev.enemyId !== 0;
          const tx = ev.x2 / 100;
          const tz = ev.z2 / 100;
          const ty = hit ? (this.lastType.get(ev.enemyId) === "BOSS" ? 2.6 : 1.05) : MUZZLE.y - 0.15;
          const len = Math.max(0.01, Math.hypot(tx - x, ty - MUZZLE.y, tz - z));
          this.tracerLife.push({ x, y: MUZZLE.y, z, dx: (tx - x) / len, dy: (ty - MUZZLE.y) / len, dz: (tz - z) / len, dist: len, t: 0, hit });
          this.fx.muzzle(x, MUZZLE.y, z, this.style.flash, big, this.squadSpeed);
          this.recoil.set(ev.soldierId, 0.09);
          if (hit) this.hitReact.set(ev.enemyId, 0.14);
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
          if (p) { this.corpses.push({ kind: "SOLDIER", x: p.x / 100, z: p.z / 100, age: 0, yaw: 0 }); this.fx.death(p.x / 100, p.z / 100); }
          break;
        }
        case "gate": {
          if (ev.after > ev.before) newSoldierFrom = Math.min(newSoldierFrom, s.nextSoldierId - (ev.after - ev.before));
          this.gatePulse.set(`${ev.stationId}${ev.lane}`, 0.4);
          audio.gate(ev.after >= ev.before);
          break;
        }
        case "strike": {
          this.fx.strike((ev.xMin + ev.xMax) / 200, s.anchorZ / 100, (ev.xMax - ev.xMin) / 100);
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
    set("anchor", s.anchorX, s.anchorZ);
    for (const so of s.soldiers) set(`s${so.id}`, so.x, so.z);
    for (const e of s.enemies) { set(`e${e.id}`, e.x, e.z); this.lastType.set(e.id, e.type); }
    for (const k of this.positions.keys()) if (!seen.has(k)) this.positions.delete(k);
    if (this.lastType.size > 2000) {
      const live = new Set(s.enemies.map((e) => e.id));
      for (const id of this.lastType.keys()) if (!live.has(id)) this.lastType.delete(id);
    }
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
    const [ax, az] = this.lerp("anchor", alpha);
    // Camera (ADR-0006): higher and steeper than 02 §1 so the wide squad and the incoming horde both
    // fit; lateral follow is damped and partial.
    this.camX += (ax * 0.45 - this.camX) * Math.min(1, dt * 6);
    this.shake = Math.max(0, this.shake - dt);
    const sh = this.shake > 0 ? Math.sin(performance.now() * 0.09) * this.shake * 0.25 : 0;
    this.camera.position.set(this.camX + sh, CAM.y + sh * 0.5, az + CAM.z);
    this.camera.setTarget(new Vector3(this.camX, 0, az + CAM.look));

    this.soldiers.begin();
    this.blobs.begin();
    const follow = Math.min(1, dt * 10);
    const liveIds = new Set<number>();
    for (const so of s.soldiers) {
      const [tx, tz] = this.lerp(`s${so.id}`, alpha);
      liveIds.add(so.id);
      let v = this.soldierVis.get(so.id);
      if (!v) { v = { x: 0, z: 0 }; this.soldierVis.set(so.id, v); } // recruits spread out from the squad centre
      v.x += (tx - ax - v.x) * follow;
      v.z += (tz - az - v.z) * follow;
      const x = ax + v.x;
      const z = az + v.z;
      const rc = this.recoil.get(so.id) ?? 0;
      const k = rc > 0 ? rc / 0.09 : 0;
      const arena = s.phase === "ARENA";
      this.blobs.add(x, z, 0.38);
      const runFps = this.soldiers.runSpeed ? Math.max(18, Math.min(60, (30 * this.squadSpeed) / this.soldiers.runSpeed)) : 30;
      this.soldiers.push(x, z - 0.07 * k, 0, this.soldiers.clip(arena ? "shoot" : "run"), so.id * 3, arena && !this.soldiers.clips.shoot ? 14 : arena ? 30 : runFps, -0.06 * k);
    }
    for (const id of this.soldierVis.keys()) if (!liveIds.has(id)) this.soldierVis.delete(id);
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
        this.boss.push(x, z + 1.2 + hb * 0.3, Math.PI, this.boss.clip(winding ? "attack" : "run"), 0, 22, -hb * 0.15);
        continue;
      }
      const crowd = this.crowdFor(e.type, z - az);
      const range = crowd.clip(attacking || isTelegraphing(e) ? "attack" : "run");
      // Hit reaction: a short knock back and recoil of the torso.
      const h = (this.hitReact.get(e.id) ?? 0) / 0.14;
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
      crowd.push(x, z + 0.18 * h, yaw, range, e.id * 7, fps, -0.3 * h);
    }
    for (const id of this.enemyYaw.keys()) if (!seenE.has(id)) this.enemyYaw.delete(id);
    this.blobs.end();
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
      const zNear = s.anchorZ / 100 - 6;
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
