/**
 * Optimizes converted Mixamo GLBs for the crowd renderer:
 *   characters: weld, simplify to the role's triangle budget, base colour only (resized JPEG),
 *               no embedded animations, unused data pruned;
 *   animations: node-only GLBs, resampled.
 * Writes apps/spike/public/assets/{models,anims}/ and manifest.json (with sha256 license records).
 * Usage: tsx scripts/assets/build-assets.ts <converted-glb-dir>
 *   (convert first: FBX2glTF --binary --input X.fbx --output <dir>/char-<slug> | anim-<slug>)
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { NodeIO, type Document } from "@gltf-transform/core";
import { dedup, prune, resample, simplify, textureCompress, weld } from "@gltf-transform/functions";
import { MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";
import { ROLES } from "./roles";

const src = process.argv[2];
if (!src) throw new Error("usage: build-assets.ts <converted-glb-dir>");
const out = "apps/spike/public/assets";
mkdirSync(join(out, "models"), { recursive: true });
mkdirSync(join(out, "anims"), { recursive: true });
const io = new NodeIO();

function triCount(doc: Document): number {
  let t = 0;
  for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) t += (p.getIndices()?.getCount() ?? p.getAttribute("POSITION")!.getCount()) / 3;
  return t;
}

async function buildCharacter(model: string, tris: number, tex: number): Promise<{ file: string; tris: number }> {
  const doc = await io.read(join(src, `char-${model}.glb`));
  const root = doc.getRoot();
  for (const a of root.listAnimations()) a.dispose();
  for (const mat of root.listMaterials()) {
    // Base colour only: the crowd shader is unlit-cheap; normal/ORM maps cost too much on phones.
    for (const t of [mat.getNormalTexture(), mat.getOcclusionTexture(), mat.getMetallicRoughnessTexture(), mat.getEmissiveTexture()]) if (t) t.dispose();
    mat.setNormalTexture(null).setOcclusionTexture(null).setMetallicRoughnessTexture(null).setEmissiveTexture(null);
    mat.setMetallicFactor(0).setRoughnessFactor(1);
    if (mat.getAlphaMode() === "BLEND") mat.setAlphaMode("MASK").setAlphaCutoff(0.5);
  }
  for (const m of root.listMeshes()) for (const p of m.listPrimitives()) for (const s of ["TEXCOORD_1", "COLOR_0", "TANGENT"]) p.setAttribute(s, null);
  await doc.transform(dedup(), weld());
  await MeshoptSimplifier.ready;
  const before = triCount(doc);
  const ratio = Math.min(1, tris / before);
  if (ratio < 1) await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.02, lockBorder: false }));
  await doc.transform(
    textureCompress({ encoder: sharp, targetFormat: "jpeg", resize: [tex, tex], quality: 82 }),
    // Textures with alpha (hair, cut-outs) stay PNG, resized; their materials use alpha test, not blending.
    textureCompress({ encoder: sharp, targetFormat: "png", formats: /png/, resize: [tex, tex] }),
    prune(),
  );
  const file = `models/${model}.glb`;
  await io.write(join(out, file), doc);
  return { file, tris: Math.round(triCount(doc)) };
}

async function buildAnim(name: string): Promise<string> {
  const doc = await io.read(join(src, `anim-${name}.glb`));
  const root = doc.getRoot();
  for (const m of root.listMeshes()) m.dispose();
  for (const a of root.listAnimations()) for (const c of a.listChannels()) if (c.getTargetPath() === "scale") c.dispose();
  await doc.transform(resample(), prune({ keepLeaves: true }));
  const file = `anims/${name}.glb`;
  await io.write(join(out, file), doc);
  return file;
}

const sha = (f: string) => createHash("sha256").update(readFileSync(join(out, f))).digest("hex");
const size = (f: string) => readFileSync(join(out, f)).length;
const files: Array<{ file: string; sha256: string; bytes: number; license: string; source: string }> = [];
const anims = new Map<string, string>();
const manifest: Record<string, unknown> = {};
for (const [role, spec] of Object.entries(ROLES)) {
  const { file, tris } = await buildCharacter(spec.model, spec.tris, spec.tex);
  files.push({ file, sha256: sha(file), bytes: size(file), license: "Mixamo (Adobe) terms: royalty-free in games, no raw redistribution", source: spec.source });
  const clips: Record<string, string> = {};
  for (const [clip, anim] of Object.entries(spec.clips)) {
    if (!anims.has(anim)) {
      const f = await buildAnim(anim);
      anims.set(anim, f);
      files.push({ file: f, sha256: sha(f), bytes: size(f), license: "Mixamo (Adobe) terms: royalty-free in games, no raw redistribution", source: `Mixamo animation: ${anim}` });
    }
    clips[clip] = anims.get(anim)!;
  }
  manifest[role] = { model: file, height: spec.height, clips, tris };
  console.log(role, file, tris, "tris", Object.keys(clips).join(","));
}
writeFileSync(join(out, "manifest.json"), JSON.stringify({ version: 1, roles: manifest, files }, null, 1));
console.log("total MB", (files.reduce((a, f) => a + f.bytes, 0) / 1e6).toFixed(2));
