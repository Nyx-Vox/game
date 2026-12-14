/**
 * Environment assets (quality directive §9) from Poly Haven downloads (CC0).
 *   textures: <src>/tex/<set>/textures/<set>_{diff,nor_gl}_2k.{jpg,exr}
 *             -> env/tex/<set>/diff_2k.jpg (source file, copied: no second lossy pass)
 *                env/tex/<set>/diff_1k.jpg (one resize), nor_{2k,1k}.png (EXR -> 8-bit PNG via ffmpeg, lossless)
 *   models:   <src>/env/<name>/<name>.gltf -> env/models/<name>_hi.glb (2K source JPEGs embedded untouched, <= 6k tris)
 *                                            env/models/<name>_lo.glb (512 px textures, <= 1.5k tris)
 *             Poly Haven props are hero-dense (9-60k tris); a street repeats them dozens of times, so they are
 *             simplified (meshoptimizer) to crowd-scene budgets.
 * Writes env/manifest.json with sha256 and license records. Output is git-ignored (large binaries).
 * Usage: tsx scripts/assets/build-env.ts <polyhaven-extract-dir>   (needs ffmpeg on PATH)
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { prune, simplify, textureCompress, weld } from "@gltf-transform/functions";
import { MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";

const src = process.argv[2];
if (!src) throw new Error("usage: build-env.ts <polyhaven-extract-dir>");
const out = "apps/spike/public/assets/env";
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const files: Array<{ file: string; sha256: string; bytes: number; license: string; source: string }> = [];
const record = (file: string, source: string) => {
  const b = readFileSync(join(out, file));
  files.push({ file, sha256: createHash("sha256").update(b).digest("hex"), bytes: b.length, license: "CC0 1.0 (Poly Haven)", source });
};

const textures: Record<string, { diff: [string, string]; nor: [string, string] }> = {};
for (const set of readdirSync(join(src, "tex")).sort()) {
  const name = set.replace(/_2k$/, "");
  const dir = join(src, "tex", set, "textures");
  const d = join(out, "tex", name);
  mkdirSync(d, { recursive: true });
  copyFileSync(join(dir, `${name}_diff_2k.jpg`), join(d, "diff_2k.jpg"));
  await sharp(join(dir, `${name}_diff_2k.jpg`)).resize(1024, 1024).jpeg({ quality: 90 }).toFile(join(d, "diff_1k.jpg"));
  const exr = join(dir, `${name}_nor_gl_2k.exr`);
  if (existsSync(exr)) {
    execFileSync("ffmpeg", ["-v", "error", "-y", "-i", exr, "-frames:v", "1", "-pix_fmt", "rgb24", join(d, "nor_2k.png")]);
    await sharp(join(d, "nor_2k.png")).resize(1024, 1024).png({ compressionLevel: 9 }).toFile(join(d, "nor_1k.png"));
  }
  for (const f of readdirSync(d)) record(`tex/${name}/${f}`, `Poly Haven texture: ${name}`);
  textures[name] = { diff: [`tex/${name}/diff_1k.jpg`, `tex/${name}/diff_2k.jpg`], nor: [`tex/${name}/nor_1k.png`, `tex/${name}/nor_2k.png`] };
  console.log("texture", name);
}

const tris = (doc: Awaited<ReturnType<typeof io.read>>) => {
  let t = 0;
  for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) t += (p.getIndices()?.getCount() ?? 0) / 3;
  return t;
};
async function reduce(doc: Awaited<ReturnType<typeof io.read>>, budget: number): Promise<void> {
  await MeshoptSimplifier.ready;
  await doc.transform(weld());
  const ratio = Math.min(1, budget / tris(doc));
  if (ratio < 1) await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.01 }));
}
const models: Record<string, { lo: string; hi: string; tris: [number, number] }> = {};
mkdirSync(join(out, "models"), { recursive: true });
for (const m of readdirSync(join(src, "env")).sort()) {
  const name = m.replace(/_2k$/, "");
  const gltf = readdirSync(join(src, "env", m)).find((f) => f.endsWith(".gltf"));
  if (!gltf) continue;
  const hi = await io.read(join(src, "env", m, gltf));
  await reduce(hi, 6000);
  await hi.transform(prune());
  await io.write(join(out, "models", `${name}_hi.glb`), hi);
  const lo = await io.read(join(src, "env", m, gltf));
  await reduce(lo, 1500);
  await lo.transform(textureCompress({ encoder: sharp, targetFormat: "jpeg", resize: [512, 512], quality: 85 }), prune());
  await io.write(join(out, "models", `${name}_lo.glb`), lo);
  record(`models/${name}_hi.glb`, `Poly Haven model: ${name}`);
  record(`models/${name}_lo.glb`, `Poly Haven model: ${name}`);
  models[name] = { lo: `models/${name}_lo.glb`, hi: `models/${name}_hi.glb`, tris: [Math.round(tris(lo)), Math.round(tris(hi))] };
  console.log("model", name, models[name].tris);
}
writeFileSync(join(out, "manifest.json"), JSON.stringify({ version: 1, textures, models, files }, null, 1));
console.log("total MB", (files.reduce((a, f) => a + f.bytes, 0) / 1e6).toFixed(1));
