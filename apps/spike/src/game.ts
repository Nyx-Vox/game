/**
 * Runtime loop (07 §4): fixed 30 Hz sim steps from rAF deltas, max 5 per frame,
 * interpolated rendering, pause on hidden tab / context loss with no catch-up.
 */
import type { AbstractEngine } from "@babylonjs/core";
import {
  ANCHOR_CLAMP, LATERAL_STEP, ReplayRecorder, WEAPONS, campaignLevel, createSim, result, stressLevel, type LevelConfig, type Replay, type RunResult, type Sim,
  type SimEvent, type WeaponId,
} from "@breakline/sim";
import { GameRenderer, createEngine, type EngineKind, type Tier } from "./renderer";

export type Mode = string; // "L01".."L30" or "STRESS"
const STEP_MS = 1000 / 30;
const MAX_STEPS_PER_FRAME = 5;
const MAX_BACKLOG_MS = 250;

export interface FrameSample { t: number; frameMs: number; simMs: number; steps: number }

export interface GameHooks {
  onHud(text: string): void;
  onState?(sim: Sim, events: SimEvent[]): void;
  onBanner(text: string | null): void;
  onPause(reason: string): void;
  onEnd(res: RunResult, replay: Replay): void;
}

export function levelFor(mode: Mode): LevelConfig {
  return mode === "STRESS" ? stressLevel() : campaignLevel(mode);
}

export class Game {
  sim!: Sim;
  renderer!: GameRenderer;
  engine!: AbstractEngine;
  engineKind = "webgl2";
  private recorder = new ReplayRecorder();
  private target = 0;
  private keyDir = 0;
  private drag: { id: number; startX: number; startTarget: number } | null = null;
  private acc = 0;
  private last = 0;
  private running = false;
  paused = false;
  private countdownUntil = 0;
  readonly samples: FrameSample[] = [];
  private disposers: Array<() => void> = [];
  private ended = false;
  private hudAt = 0;
  /** Developer time scale (1 = real time). Changes how fast ticks are fed, never the tick itself. */
  timeScale = 1;
  /** Dev capture mode (?capture): exactly one sim step per rendered frame, so slow machines still record true frames. */
  fixedStep = false;
  /** Set when dev tools changed the run; such runs never count as verified replays. */
  devModified = false;

  constructor(
    private canvas: HTMLCanvasElement,
    readonly mode: Mode,
    readonly tier: Tier,
    private hooks: GameHooks,
    private opts: { countdown: boolean; weapon?: WeaponId; god?: boolean; models?: boolean } = { countdown: true },
  ) {}

  async init(kind: EngineKind): Promise<void> {
    const { engine, actual } = await createEngine(this.canvas, kind, this.tier);
    this.engine = engine;
    this.engineKind = actual;
    const level = levelFor(this.mode);
    if (this.opts.god) { level.invulnerableSquad = true; this.devModified = true; }
    const weapon = this.opts.weapon ?? (this.mode === "STRESS" ? "W05" : "W01");
    this.sim = createSim(level, WEAPONS[weapon]);
    this.renderer = await GameRenderer.create(engine, level, this.tier, WEAPONS[weapon], this.opts.models !== false);
    this.renderer.snapshot();
    this.renderer.afterStep(this.sim);
    this.bindInput();
    engine.onContextLostObservable.add(() => this.pause("Graphics context lost. Waiting for the browser to restore it."));
    engine.onContextRestoredObservable.add(() => this.hooks.onBanner("Graphics restored. Press Resume."));
    const onResize = () => engine.resize();
    window.addEventListener("resize", onResize);
    this.disposers.push(() => window.removeEventListener("resize", onResize));
    const onVis = () => { if (document.hidden) this.pause("Paused because the tab was hidden."); };
    document.addEventListener("visibilitychange", onVis);
    this.disposers.push(() => document.removeEventListener("visibilitychange", onVis));
  }

  private bindInput(): void {
    const c = this.canvas;
    const down = (e: PointerEvent) => {
      if (this.paused) return;
      c.setPointerCapture(e.pointerId);
      this.drag = { id: e.pointerId, startX: e.clientX, startTarget: this.target };
    };
    const move = (e: PointerEvent) => {
      if (!this.drag || e.pointerId !== this.drag.id) return;
      // Normalized drag: a full canvas-width drag sweeps the whole corridor (02 GD-01).
      const w = c.clientWidth || 1;
      this.target = clampT(this.drag.startTarget + ((e.clientX - this.drag.startX) / w) * ANCHOR_CLAMP * 2.2);
    };
    const up = (e: PointerEvent) => { if (this.drag && e.pointerId === this.drag.id) this.drag = null; };
    c.addEventListener("pointerdown", down);
    c.addEventListener("pointermove", move);
    c.addEventListener("pointerup", up);
    c.addEventListener("pointercancel", up);
    c.addEventListener("lostpointercapture", up);
    const keys = new Set<string>();
    const kd = (e: KeyboardEvent) => {
      if (["ArrowLeft", "a", "A", "ArrowRight", "d", "D"].includes(e.key)) { keys.add(e.key.toLowerCase()); e.preventDefault(); }
      if (e.key === "Escape" || e.key === "p") this.pause("Paused.");
      this.keyDir = (keys.has("arrowright") || keys.has("d") ? 1 : 0) - (keys.has("arrowleft") || keys.has("a") ? 1 : 0);
    };
    const ku = (e: KeyboardEvent) => {
      keys.delete(e.key.toLowerCase());
      this.keyDir = (keys.has("arrowright") || keys.has("d") ? 1 : 0) - (keys.has("arrowleft") || keys.has("a") ? 1 : 0);
    };
    window.addEventListener("keydown", kd);
    window.addEventListener("keyup", ku);
    this.disposers.push(() => {
      c.removeEventListener("pointerdown", down);
      c.removeEventListener("pointermove", move);
      c.removeEventListener("pointerup", up);
      c.removeEventListener("pointercancel", up);
      c.removeEventListener("lostpointercapture", up);
      window.removeEventListener("keydown", kd);
      window.removeEventListener("keyup", ku);
    });
  }

  /** On-screen buttons behave like held keys. */
  setButtonDir(dir: number): void { this.keyDir = dir; }

  start(): void {
    this.running = true;
    this.countdownUntil = this.opts.countdown ? performance.now() + 3000 : 0;
    this.last = performance.now();
    this.engine.runRenderLoop(() => this.frame());
  }

  /** Dev recording (?record): the render loop idles and an evidence script drives frames one by one. */
  manual = false;
  /** Dev recording: step `ticks` sim ticks toward targetCm, then render one frame (30 fps video = 1 tick/frame). */
  captureFrame(targetCm: number, ticks = 1): void {
    for (let i = 0; i < ticks && !this.sim.isOver(); i++) {
      this.target = clampT(targetCm);
      const tq = Math.trunc(this.target);
      this.recorder.record(this.sim.state.tick, tq);
      this.renderer.snapshot();
      this.sim.step(tq);
      this.renderer.afterStep(this.sim);
      this.hooks.onState?.(this.sim, this.sim.events);
    }
    this.renderer.render(this.sim, 1, (STEP_MS / 1000) * ticks);
    this.hooks.onHud(this.hudText(0));
  }

  private frame(): void {
    if (this.manual) return;
    const now = performance.now();
    const dt = Math.min(250, now - this.last);
    this.last = now;
    if (!this.running) return;
    let steps = 0;
    let simMs = 0;
    if (!this.paused) {
      if (now < this.countdownUntil) {
        this.hooks.onBanner(String(Math.ceil((this.countdownUntil - now) / 1000)));
      } else {
        if (this.countdownUntil) { this.countdownUntil = 0; this.hooks.onBanner(null); }
        this.acc += this.fixedStep ? STEP_MS : dt * this.timeScale;
        const t0 = performance.now();
        const maxSteps = MAX_STEPS_PER_FRAME * Math.max(1, Math.ceil(this.timeScale));
        while (this.acc >= STEP_MS && steps < maxSteps && !this.sim.isOver()) {
          if (this.keyDir !== 0) this.target = clampT(this.target + this.keyDir * LATERAL_STEP);
          const tq = Math.trunc(this.target);
          this.recorder.record(this.sim.state.tick, tq);
          this.renderer.snapshot();
          this.sim.step(tq);
          this.renderer.afterStep(this.sim);
          this.hooks.onState?.(this.sim, this.sim.events);
          this.acc -= STEP_MS;
          steps++;
        }
        simMs = performance.now() - t0;
        if (this.acc > MAX_BACKLOG_MS * Math.max(1, this.timeScale)) {
          this.acc = 0;
          // Warm-up grace: first frames compile shaders and upload model textures; drop that backlog silently.
          if (this.sim.state.tick >= 90) this.pause("Paused: this device fell behind the 30 Hz simulation (performance warning).");
        }
        if (this.sim.isOver() && !this.ended) {
          this.ended = true;
          const res = result(this.sim);
          this.hooks.onEnd(res, this.recorder.build(this.sim.level.levelId, this.sim.weapon.id, this.sim.state.tick));
        }
      }
    }
    const alpha = this.paused ? 1 : Math.min(1, this.acc / STEP_MS);
    const r0 = performance.now();
    this.renderer.render(this.sim, alpha, this.paused ? 0 : this.fixedStep ? STEP_MS / 1000 : (dt / 1000) * this.timeScale);
    const frameMs = dt;
    this.samples.push({ t: now, frameMs, simMs, steps });
    if (this.samples.length > 20000) this.samples.splice(0, 10000);
    if (now - this.hudAt > 200) { this.hudAt = now; this.hooks.onHud(this.hudText(performance.now() - r0)); }
  }

  /** Dev: advance the simulation n ticks at once (used by ?skip=N for screenshots deep into a level). */
  fastForward(n: number): void {
    for (let i = 0; i < n && !this.sim.isOver(); i++) {
      const tq = Math.trunc(this.target);
      this.recorder.record(this.sim.state.tick, tq);
      this.renderer.snapshot();
      this.sim.step(tq);
      this.renderer.afterStep(this.sim);
    }
    this.renderer.clearTransient();
  }

  pause(reason: string): void {
    if (this.paused || this.ended) return;
    this.paused = true;
    this.acc = 0; // no catch-up ticks after a pause (02 GD-04)
    this.drag = null;
    this.keyDir = 0;
    this.hooks.onPause(reason);
  }

  resume(): void {
    this.paused = false;
    this.acc = 0;
    this.last = performance.now();
    this.hooks.onBanner(null);
  }

  summary(windowMs = 10_000): { fps: number; p50: number; p95: number; p99: number; simP95: number; n: number } {
    const now = performance.now();
    const w = this.samples.filter((s) => now - s.t <= windowMs);
    const ft = w.map((s) => s.frameMs).sort((a, b) => a - b);
    const sm = w.map((s) => s.simMs / Math.max(1, s.steps)).filter((v) => v > 0).sort((a, b) => a - b);
    const q = (a: number[], p: number) => (a.length ? a[Math.min(a.length - 1, Math.floor(a.length * p))]! : 0);
    const mean = ft.reduce((a, b) => a + b, 0) / Math.max(1, ft.length);
    return { fps: mean ? 1000 / mean : 0, p50: q(ft, 0.5), p95: q(ft, 0.95), p99: q(ft, 0.99), simP95: q(sm, 0.95), n: ft.length };
  }

  private hudText(renderCpuMs: number): string {
    const s = this.sim.state;
    const st = this.renderer.stats();
    const sm = this.summary(5000);
    const regs = s.enemies.filter((e) => e.type !== "BOSS").length;
    const boss = s.enemies.find((e) => e.type === "BOSS");
    return [
      `${this.sim.level.levelId}  ${s.phase}  tick ${s.tick}  squad ${s.soldiers.length}  enemies ${regs}${boss ? `  boss ${boss.hp}` : ""}`,
      `FPS ${sm.fps.toFixed(0)}  frame p50 ${sm.p50.toFixed(1)} p95 ${sm.p95.toFixed(1)} ms  sim/tick p95 ${sm.simP95.toFixed(2)} ms`,
      `draws ${st.drawCalls}  tris ${(st.triangles / 1000).toFixed(0)}k  cpu render ${renderCpuMs.toFixed(1)} ms  ${this.engineKind}/${this.tier}`,
      `kills ${s.kills}  breaches ${s.breaches}/${s.breachLimit || "∞"}  timeline ${(s.progress / 100).toFixed(0)}/${this.sim.level.routeLengthCm / 100} m`,
    ].join("\n");
  }

  trace(): object {
    const gl = (this.canvas.getContext("webgl2") as WebGL2RenderingContext | null);
    let gpu = "unknown";
    try {
      const ext = gl?.getExtension("WEBGL_debug_renderer_info");
      if (gl && ext) gpu = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL));
    } catch { /* not available */ }
    return {
      kind: "breakline-spike-trace",
      when: new Date().toISOString(),
      mode: this.mode,
      tier: this.tier,
      engine: this.engineKind,
      userAgent: navigator.userAgent,
      gpu,
      dpr: window.devicePixelRatio,
      canvas: [this.canvas.width, this.canvas.height],
      summaryLast10s: this.summary(10_000),
      summaryAll: this.summary(1e12),
      stats: this.renderer.stats(),
      memory: (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? null,
      frames: this.samples.map((s) => [Math.round(s.t), +s.frameMs.toFixed(2), +s.simMs.toFixed(3), s.steps]),
    };
  }

  dispose(): void {
    this.running = false;
    this.engine.stopRenderLoop();
    for (const d of this.disposers) d();
    this.disposers = [];
    this.renderer.dispose();
    this.engine.dispose();
  }
}

function clampT(v: number): number {
  return Math.max(-ANCHOR_CLAMP, Math.min(ANCHOR_CLAMP, v));
}
