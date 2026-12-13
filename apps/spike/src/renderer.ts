/**
 * Babylon renderer. Reads sim state, never writes it (07 §3/§4).
 * Units: sim centimetres -> scene metres. Babylon is left-handed with +Z forward,
 * matching 02's X lateral / Z forward / Y up convention.
 */
import {
  AbstractEngine, Color3, Color4, DirectionalLight, DynamicTexture, Engine, FreeCamera, HemisphericLight, Mesh, MeshBuilder,
  Scene, SceneInstrumentation, ShadowGenerator, StandardMaterial, Vector3, WebGPUEngine,
} from "@babylonjs/core";
import { ENEMIES, isTelegraphing, type EnemyType, type GateOp, type LevelConfig, type Sim } from "@breakline/sim";
import { ANIM_ATTACK, ANIM_RUN, Crowd, type CrowdLook } from "./crowd";

export type Tier = "low" | "medium" | "high";
export type EngineKind = "webgl2" | "webgpu";

const TIER = {
  low: { scaling: 1.25, detail: 6, tracers: 32, shadows: false, aa: false },
  medium: { scaling: 1, detail: 8, tracers: 64, shadows: false, aa: false },
  high: { scaling: 0, detail: 10, tracers: 128, shadows: true, aa: true }, // 0 = native device pixels (capped at 2x)
} as const;

const ENEMY_LOOK: Record<EnemyType, Omit<CrowdLook, "detail">> = {
  E1: { color: Color3.FromHexString("#6f7a5e"), scale: 1 },
  E2: { color: Color3.FromHexString("#8a6f5a"), scale: 0.95 },
  E3: { color: Color3.FromHexString("#5b4d45"), scale: 1.15, bulk: 1.6 },
  E4: { color: Color3.FromHexString("#7d8794"), scale: 1.1, bulk: 1.4 },
  E5: { color: Color3.FromHexString("#7a5f72"), scale: 1, crouch: true },
  E6: { color: Color3.FromHexString("#6c8a4e"), scale: 1.05 },
  E7: { color: Color3.FromHexString("#9a4b46"), scale: 1.05 },
  E8: { color: Color3.FromHexString("#5e3c52"), scale: 1.3, bulk: 1.7 },
};

export function gateLabel(op: GateOp): string {
  switch (op.kind) {
    case "add": return `+${op.n}`;
    case "sub": return `−${op.n}`;
    case "mul": return op.den === 1 ? `×${op.num}` : `×${op.num / op.den}`;
    case "div": return `÷${op.d}`;
  }
}
const positive = (op: GateOp) => op.kind === "add" || op.kind === "mul";

interface Pos { px: number; pz: number; x: number; z: number }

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
  const e = new Engine(canvas, aa, { preserveDrawingBuffer: false, stencil: false, disableWebGL2Support: false, powerPreference: "high-performance" }, false);
  if (e.webGLVersion < 2) {
    e.dispose();
    throw new Error("WebGL2 is required (02/07 baseline) and this browser did not provide it.");
  }
  return { engine: e, actual: "webgl2" };
}

export class GameRenderer {
  readonly scene: Scene;
  private readonly camera: FreeCamera;
  private soldiers: Crowd;
  private enemies = new Map<EnemyType, Crowd>();
  private boss: Crowd;
  private tracers: Mesh;
  private tracerBuf: Float32Array;
  private tracerLife: Array<{ x1: number; z1: number; x2: number; z2: number; ttl: number }> = [];
  private telegraph: Mesh;
  private gateTextures: DynamicTexture[] = [];
  private positions = new Map<string, Pos>();
  private readonly instr: SceneInstrumentation;
  private readonly tierCfg: (typeof TIER)[Tier];
  /** Ticks since each enemy last attacked, for the attack animation. */
  private animClock = 0;

  constructor(readonly engine: AbstractEngine, readonly level: LevelConfig, readonly tier: Tier) {
    this.tierCfg = TIER[tier];
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    engine.setHardwareScalingLevel(this.tierCfg.scaling === 0 ? 1 / dpr : this.tierCfg.scaling);
    const scene = new Scene(engine);
    this.scene = scene;
    this.instr = new SceneInstrumentation(scene);
    scene.clearColor = new Color4(0.55, 0.62, 0.68, 1);
    scene.fogMode = Scene.FOGMODE_LINEAR;
    scene.fogColor = new Color3(0.55, 0.62, 0.68);
    scene.fogStart = 40;
    scene.fogEnd = 80;
    scene.skipPointerMovePicking = true;
    scene.autoClear = true;

    const cam = new FreeCamera("cam", new Vector3(0, 8, -10), scene);
    cam.fov = (48 * Math.PI) / 180; // vertical FOV per 02 §1
    cam.minZ = 0.5;
    cam.maxZ = 120;
    cam.inputs.clear();
    this.camera = cam;

    const hemi = new HemisphericLight("hemi", new Vector3(0, 1, 0), scene);
    hemi.intensity = 0.65;
    hemi.groundColor = new Color3(0.25, 0.27, 0.3);
    const sun = new DirectionalLight("sun", new Vector3(-0.4, -1, 0.6), scene);
    sun.intensity = 0.9;

    this.buildWorld();

    const detail = this.tierCfg.detail;
    this.soldiers = new Crowd(scene, "soldier", { color: Color3.FromHexString("#2f4a5c"), scale: 1, rifle: true, detail }, 24);
    for (const t of Object.keys(ENEMIES) as EnemyType[]) {
      this.enemies.set(t, new Crowd(scene, `enemy-${t}`, { ...ENEMY_LOOK[t], detail }, 120));
    }
    this.boss = new Crowd(scene, "boss", { color: Color3.FromHexString("#4a2f3a"), scale: 2.0, bulk: 1.8, detail }, 1);

    if (this.tierCfg.shadows) {
      sun.position = new Vector3(20, 40, -20);
      const sg = new ShadowGenerator(1024, sun);
      sg.usePercentageCloserFiltering = true;
      sg.addShadowCaster(this.soldiers.mesh);
      sg.addShadowCaster(this.boss.mesh);
    }

    // Tracers: one thin-instanced box mesh, pooled (05 §4 effect caps per tier).
    const tr = MeshBuilder.CreateBox("tracer", { width: 0.04, height: 0.04, depth: 1 }, scene);
    const trMat = new StandardMaterial("tracerMat", scene);
    trMat.emissiveColor = Color3.FromHexString("#ffd27a");
    trMat.disableLighting = true;
    tr.material = trMat;
    this.tracerBuf = new Float32Array(16 * this.tierCfg.tracers);
    tr.thinInstanceSetBuffer("matrix", this.tracerBuf, 16, false);
    tr.thinInstanceCount = 0;
    tr.alwaysSelectAsActiveMesh = true;
    this.tracers = tr;

    const tg = MeshBuilder.CreateGround("telegraph", { width: 1, height: 6 }, scene);
    const tgMat = new StandardMaterial("tgMat", scene);
    tgMat.emissiveColor = Color3.FromHexString("#b84c50");
    tgMat.disableLighting = true;
    tgMat.alpha = 0.45;
    tg.material = tgMat;
    tg.position.y = 0.03;
    tg.isVisible = false;
    this.telegraph = tg;

    scene.freezeMaterials?.call(scene); // materials never change after setup
    engine.onContextRestoredObservable.add(() => this.redrawGateLabels());
  }

  private buildWorld(): void {
    const scene = this.scene;
    const len = this.level.routeLengthCm / 100;
    const total = len + 40;
    const ground = MeshBuilder.CreateGround("road", { width: 8, height: total }, scene);
    ground.position.z = total / 2 - 10;
    const gm = new StandardMaterial("roadMat", scene);
    gm.diffuseColor = Color3.FromHexString("#5d6266");
    gm.specularColor = Color3.Black();
    ground.material = gm;
    ground.receiveShadows = true;
    ground.freezeWorldMatrix();

    const side = MeshBuilder.CreateGround("side", { width: 60, height: total }, scene);
    side.position.set(0, -0.02, total / 2 - 10);
    const sm = new StandardMaterial("sideMat", scene);
    sm.diffuseColor = Color3.FromHexString("#b2ada0");
    sm.specularColor = Color3.Black();
    side.material = sm;
    side.freezeWorldMatrix();

    // Lane dashes + edge lines: thin instances of one box (static, frozen).
    const dash = MeshBuilder.CreateBox("dash", { width: 0.12, height: 0.01, depth: 1.2 }, scene);
    const dm = new StandardMaterial("dashMat", scene);
    dm.emissiveColor = new Color3(0.85, 0.85, 0.8);
    dm.disableLighting = true;
    dash.material = dm;
    const dashes: number[] = [];
    for (let z = -10; z < len + 30; z += 4) dashes.push(0, z);
    const dbuf = new Float32Array(16 * dashes.length / 2);
    for (let i = 0; i < dashes.length / 2; i++) {
      const m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, dashes[i * 2]!, 0.01, dashes[i * 2 + 1]!, 1];
      dbuf.set(m, i * 16);
    }
    dash.thinInstanceSetBuffer("matrix", dbuf, 16, true);
    for (const x of [-4, 4]) {
      const edge = MeshBuilder.CreateBox("edge", { width: 0.15, height: 0.05, depth: total }, scene);
      edge.position.set(x, 0.02, total / 2 - 10);
      edge.material = dm;
      edge.freezeWorldMatrix();
    }

    // Decorative blocks outside the corridor (never collide; 03 §1).
    const block = MeshBuilder.CreateBox("block", { size: 1 }, scene);
    const bm = new StandardMaterial("blockMat", scene);
    bm.diffuseColor = Color3.FromHexString("#526272");
    bm.specularColor = Color3.Black();
    block.material = bm;
    const blocks: number[] = [];
    let seed = 1234;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff); // cosmetic only
    for (let z = -10; z < len + 30; z += 6) {
      for (const sideX of [-1, 1]) {
        const w = 2 + rnd() * 3;
        const h = 2 + rnd() * 8;
        const x = sideX * (6 + w / 2 + rnd() * 4);
        blocks.push(w, h, x, z + rnd() * 3);
      }
    }
    const bbuf = new Float32Array(16 * blocks.length / 4);
    for (let i = 0; i < blocks.length / 4; i++) {
      const [w, h, x, z] = blocks.slice(i * 4, i * 4 + 4) as [number, number, number, number];
      bbuf.set([w, 0, 0, 0, 0, h, 0, 0, 0, 0, w, 0, x, h / 2, z, 1], i * 16);
    }
    block.thinInstanceSetBuffer("matrix", bbuf, 16, true);

    // Gates: two half-track panels per station with dynamic labels (signs + shape, not colour alone).
    for (const st of this.level.stations) {
      for (const [lane, op] of [["L", st.left], ["R", st.right]] as const) {
        const plane = MeshBuilder.CreatePlane(`gate-${st.id}-${lane}`, { width: 3.9, height: 2 }, scene);
        plane.position.set(lane === "L" ? -2 : 2, 1.6, st.z / 100);
        const tex = new DynamicTexture(`gtex-${st.id}-${lane}`, { width: 256, height: 128 }, scene, false);
        tex.hasAlpha = true;
        (tex as DynamicTexture & { __op?: GateOp }).__op = op;
        this.gateTextures.push(tex);
        const mat = new StandardMaterial(`gmat-${st.id}-${lane}`, scene);
        mat.diffuseTexture = tex;
        mat.emissiveColor = new Color3(1, 1, 1);
        mat.disableLighting = true;
        mat.useAlphaFromDiffuseTexture = true;
        mat.backFaceCulling = false;
        plane.material = mat;
        plane.freezeWorldMatrix();
      }
    }
    this.redrawGateLabels();

    // Hazards: low barricades sized to their damage band.
    const hm = new StandardMaterial("hazMat", scene);
    hm.diffuseColor = Color3.FromHexString("#eaa63c");
    for (const hz of this.level.hazards) {
      const w = (hz.xMax - hz.xMin) / 100;
      const b = MeshBuilder.CreateBox(`haz-${hz.id}`, { width: w, height: 0.6, depth: 0.5 }, scene);
      b.position.set((hz.xMin + hz.xMax) / 200, 0.3, hz.z / 100);
      b.material = hm;
      b.freezeWorldMatrix();
    }
    // Extraction line.
    const ex = MeshBuilder.CreateGround("extract", { width: 8, height: 0.4 }, scene);
    ex.position.set(0, 0.02, len);
    const em = new StandardMaterial("exMat", scene);
    em.emissiveColor = Color3.FromHexString("#42b8ad");
    em.disableLighting = true;
    ex.material = em;
  }

  private redrawGateLabels(): void {
    for (const tex of this.gateTextures) {
      const op = (tex as DynamicTexture & { __op?: GateOp }).__op!;
      const ctx = tex.getContext() as CanvasRenderingContext2D;
      ctx.clearRect(0, 0, 256, 128);
      ctx.fillStyle = positive(op) ? "rgba(66,184,173,0.55)" : "rgba(184,76,80,0.55)";
      ctx.fillRect(0, 0, 256, 128);
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 6;
      if (positive(op)) ctx.strokeRect(6, 6, 244, 116);
      else { ctx.setLineDash([16, 10]); ctx.strokeRect(6, 6, 244, 116); ctx.setLineDash([]); }
      ctx.fillStyle = "#fff";
      ctx.font = "bold 80px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(gateLabel(op), 128, 68);
      tex.update();
    }
  }

  /** Call before each sim.step() so interpolation has the previous positions. */
  snapshot(): void {
    for (const p of this.positions.values()) { p.px = p.x; p.pz = p.z; }
  }

  /** After a step: copy fresh positions in as "current" (prev set by snapshot()). */
  afterStep(sim: Sim): void {
    const s = sim.state;
    const seen = new Set<string>();
    const set = (key: string, x: number, z: number) => {
      seen.add(key);
      const p = this.positions.get(key);
      if (p) { p.x = x; p.z = z; } else this.positions.set(key, { px: x, pz: z, x, z });
    };
    set("anchor", s.anchorX, s.anchorZ);
    for (const so of s.soldiers) set(`s${so.id}`, so.x, so.z);
    for (const e of s.enemies) set(`e${e.id}`, e.x, e.z);
    for (const k of this.positions.keys()) if (!seen.has(k)) this.positions.delete(k);
    for (const ev of sim.events) {
      if (ev.t === "shot") {
        if (this.tracerLife.length >= this.tierCfg.tracers) this.tracerLife.shift();
        this.tracerLife.push({ x1: ev.x1 / 100, z1: ev.z1 / 100, x2: ev.x2 / 100, z2: ev.z2 / 100, ttl: 3 });
      }
    }
  }

  private lerp(key: string, a: number): [number, number] {
    const p = this.positions.get(key);
    if (!p) return [0, 0];
    return [(p.px + (p.x - p.px) * a) / 100, (p.pz + (p.z - p.pz) * a) / 100];
  }

  render(sim: Sim, alpha: number, dtSeconds: number): void {
    const s = sim.state;
    this.animClock += dtSeconds;
    const [ax, az] = this.lerp("anchor", alpha);
    this.camera.position.set(ax * 0.6, 8, az - 10);
    this.camera.setTarget(new Vector3(ax * 0.6, 0, az + 6));

    this.soldiers.begin();
    for (const so of s.soldiers) {
      const [x, z] = this.lerp(`s${so.id}`, alpha);
      this.soldiers.push(x, z, 0, ANIM_RUN, so.id * 3);
    }
    this.soldiers.end();

    for (const c of this.enemies.values()) c.begin();
    this.boss.begin();
    for (const e of s.enemies) {
      const [x, z] = this.lerp(`e${e.id}`, alpha);
      const attacking = e.atkCd >= 0;
      if (e.type === "BOSS") { this.boss.push(x, z, Math.PI, attacking ? ANIM_ATTACK : ANIM_RUN, 0, 20); continue; }
      const range = attacking || isTelegraphing(e) ? ANIM_ATTACK : ANIM_RUN;
      this.enemies.get(e.type)!.push(x, z, Math.PI, range, e.id * 7, e.type === "E2" || e.type === "E7" ? 45 : 28);
    }
    for (const c of this.enemies.values()) { c.end(); c.advance(dtSeconds); }
    this.boss.end();
    this.boss.advance(dtSeconds);
    this.soldiers.advance(dtSeconds);

    // Tracers.
    let n = 0;
    for (const t of this.tracerLife) {
      const dx = t.x2 - t.x1;
      const dz = t.z2 - t.z1;
      const len = Math.max(0.01, Math.hypot(dx, dz));
      const yaw = Math.atan2(dx, dz);
      const c = Math.cos(yaw);
      const sn = Math.sin(yaw);
      // Scale z by len, rotate about Y, translate to the midpoint at chest height.
      this.tracerBuf.set([c, 0, -sn, 0, 0, 1, 0, 0, sn * len, 0, c * len, 0, (t.x1 + t.x2) / 2, 1.2, (t.z1 + t.z2) / 2, 1], n * 16);
      n++;
      t.ttl--;
    }
    this.tracerLife = this.tracerLife.filter((t) => t.ttl > 0);
    this.tracers.thinInstanceCount = n;
    this.tracers.thinInstanceBufferUpdated("matrix");

    const b = s.boss;
    if (b && b.telegraphStart >= 0) {
      const boss = s.enemies.find((e) => e.id === b.enemyId);
      this.telegraph.isVisible = true;
      this.telegraph.scaling.x = (b.regionXMax - b.regionXMin) / 100;
      this.telegraph.position.x = (b.regionXMin + b.regionXMax) / 200;
      this.telegraph.position.z = boss ? (s.anchorZ + boss.z) / 200 : az + 4;
      this.telegraph.scaling.z = boss ? Math.max(1, (boss.z - s.anchorZ) / 100 + 4) / 6 : 2;
    } else this.telegraph.isVisible = false;

    this.scene.render();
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
