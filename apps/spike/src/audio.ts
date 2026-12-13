/**
 * Synthesized combat audio (WebAudio, no sample files, so nothing to license). Cosmetic only.
 * Gunfire is batched per frame: many soldiers firing in one frame become one louder, denser burst,
 * so the squad audibly grows without stacking hundreds of voices on a phone.
 */
import type { WeaponMode } from "@breakline/sim";

export class GameAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private voices = 0;
  muted = localStorage.getItem("bl-muted") === "1";

  /** Must be called from a user gesture (browsers block audio until then). */
  unlock(): void {
    if (this.ctx) { void this.ctx.resume(); return; }
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    this.ctx = ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 6;
    comp.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.55;
    this.master.connect(comp);
    const len = ctx.sampleRate * 0.5;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    let seed = 7;
    for (let i = 0; i < len; i++) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; d[i] = seed / 0x3fffffff - 1; }
  }

  setMuted(m: boolean): void {
    this.muted = m;
    localStorage.setItem("bl-muted", m ? "1" : "0");
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.55, this.ctx.currentTime, 0.02);
  }

  private burst(opts: { dur: number; freq: number; q: number; gain: number; type?: BiquadFilterType; pitchDrop?: number; tone?: number; delay?: number }): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.noise || this.muted || this.voices > 24) return;
    const t = ctx.currentTime + (opts.delay ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter();
    f.type = opts.type ?? "bandpass";
    f.frequency.setValueAtTime(opts.freq, t);
    if (opts.pitchDrop) f.frequency.exponentialRampToValueAtTime(Math.max(40, opts.freq * opts.pitchDrop), t + opts.dur);
    f.Q.value = opts.q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(opts.gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + opts.dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random() * 0.3, opts.dur + 0.02);
    this.voices++;
    src.onended = () => { this.voices--; };
    if (opts.tone) {
      const o = ctx.createOscillator();
      const og = ctx.createGain();
      o.type = "triangle";
      o.frequency.setValueAtTime(opts.tone, t);
      o.frequency.exponentialRampToValueAtTime(opts.tone * 0.4, t + opts.dur);
      og.gain.setValueAtTime(opts.gain * 0.5, t);
      og.gain.exponentialRampToValueAtTime(0.001, t + opts.dur);
      o.connect(og).connect(this.master);
      o.start(t);
      o.stop(t + opts.dur + 0.02);
    }
  }

  /** n shots fired this frame with the given weapon mode. */
  gunfire(n: number, mode: WeaponMode, heavy: boolean): void {
    if (n <= 0) return;
    const loud = Math.min(1, 0.25 + Math.log2(1 + n) * 0.18);
    // Up to three slightly offset cracks per frame for a dense rattle.
    const cracks = Math.min(3, n);
    for (let i = 0; i < cracks; i++) {
      const d = i * 0.012;
      if (mode === "SPLASH") this.burst({ dur: 0.16, freq: 900, q: 0.8, gain: loud * 0.8, type: "lowpass", pitchDrop: 0.3, tone: 140, delay: d });
      else if (mode === "PIERCE2") this.burst({ dur: 0.09, freq: 2400, q: 1.4, gain: loud * 0.7, pitchDrop: 0.5, tone: heavy ? 220 : 320, delay: d });
      else this.burst({ dur: 0.06, freq: heavy ? 1500 : 2000, q: 1.1, gain: loud * 0.6, pitchDrop: 0.6, tone: heavy ? 180 : 0, delay: d });
    }
  }

  explosion(big = false): void { this.burst({ dur: big ? 0.6 : 0.35, freq: 600, q: 0.7, gain: big ? 1 : 0.5, type: "lowpass", pitchDrop: 0.15, tone: 70 }); }
  kill(n: number): void { if (n > 0) this.burst({ dur: 0.12, freq: 380, q: 3, gain: Math.min(0.5, 0.15 + n * 0.05), pitchDrop: 0.5 }); }
  hurt(): void { this.burst({ dur: 0.1, freq: 260, q: 2, gain: 0.35, type: "lowpass" }); }

  gate(positive: boolean): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || this.muted) return;
    const notes = positive ? [523, 659, 784, 1047] : [392, 311, 233];
    notes.forEach((f, i) => {
      const t = ctx.currentTime + i * 0.06;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = positive ? "square" : "sawtooth";
      o.frequency.value = f;
      g.gain.setValueAtTime(0.12, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      o.connect(g).connect(this.master!);
      o.start(t);
      o.stop(t + 0.2);
    });
  }

  roar(): void { this.burst({ dur: 1.1, freq: 220, q: 4, gain: 0.8, type: "bandpass", pitchDrop: 0.4, tone: 60 }); }
}

export const audio = new GameAudio();
