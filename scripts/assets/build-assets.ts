/**
 * Optimizes converted Mixamo GLBs for the crowd renderer:
 *   characters: weld, simplify to the role's triangle budget, base colour only (resized JPEG),
 *               no embedded animations, unused data pruned. Three quality variants (quality directive §2/§3):
 *                 lo  models/<m>.glb     role budget (~2-3k tris), 512 px base colour (phones, far LOD)
 *                 md  models/md/<m>.glb  up to 7k tris, 1024 px base colour + 1024 px normal map
 *                 hi  models/hi/<m>.glb  up to 16k tris, source-resolution base colour + normal map,
 *                                        lossless WebP (no second lossy pass over the sources)
 *   animations: node-only GLBs, resampled.
 * Writes apps/spike/public/assets/{models,anims}/ and manifest.json (with sha256 license records).
 * Usage: tsx scripts/assets/build-assets.ts <converted-glb-dir>
 *   (convert first: FBX2glTF --binary --input X.fbx --output <dir>/char-<slug> | anim-<slug>)
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { NodeIO, type Document } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, prune, resample, simplify, textureCompress, weld } from "@gltf-transform/functions";
import { MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";
import { ROLES } from "./roles";

const src = process.argv[2];
if (!src) throw new Error("usage: build-assets.ts <converted-glb-dir>");
const out = "apps/spike/public/assets";
mkdirSync(join(out, "models"), { recursive: true });
mkdirSync(join(out, "anims"), { recursive: true });
mkdirSync(join(out, "models/md"), { recursive: true });
mkdirSync(join(out, "models/hi"), { recursive: true });
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

function triCount(doc: Document): number {
  let t = 0;
  for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) t += (p.getIndices()?.getCount() ?? p.getAttribute("POSITION")!.getCount()) / 3;
  return t;
}

type Variant = "lo" | "md" | "hi";
const VARIANT = {
  lo: { dir: "models", normal: false },
  md: { dir: "models/md", normal: true },
  hi: { dir: "models/hi", normal: true },
} as const;

async function buildCharacter(model: string, tris: number, tex: number, variant: Variant = "lo"): Promise<{ file: string; tris: number }> {
  const v = VARIANT[variant];
  const doc = await io.read(join(src, `char-${model}.glb`));
  const root = doc.getRoot();
  for (const a of root.listAnimations()) a.dispose();
  for (const mat of root.listMaterials()) {
    // lo: base colour only (cheap on phones). md/hi keep the tangent-space normal map; occlusion,
    // metal/roughness and emissive maps are not in the Mixamo sources' PBR conversion anyway.
    const drop = [mat.getOcclusionTexture(), mat.getMetallicRoughnessTexture(), mat.getEmissiveTexture()];
    if (!v.normal) drop.push(mat.getNormalTexture());
    for (const t of drop) if (t) t.dispose();
    if (!v.normal) mat.setNormalTexture(null);
    mat.setOcclusionTexture(null).setMetallicRoughnessTexture(null).setEmissiveTexture(null);
    mat.setMetallicFactor(0).setRoughnessFactor(variant === "lo" ? 1 : 0.85);
    if (mat.getAlphaMode() === "BLEND") mat.setAlphaMode("MASK").setAlphaCutoff(0.5);
  }
  for (const m of root.listMeshes()) for (const p of m.listPrimitives()) for (const s of ["TEXCOORD_1", "COLOR_0", "TANGENT"]) p.setAttribute(s, null);
  await doc.transform(dedup(), weld());
  await MeshoptSimplifier.ready;
  const before = triCount(doc);
  const ratio = Math.min(1, tris / before);
  if (ratio < 1) await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio, error: variant === "hi" ? 0.005 : 0.02, lockBorder: false }));
  if (variant === "hi") {
    // Source resolution, lossless: the converted PNGs become lossless WebP (EXT_texture_webp).
    await doc.transform(textureCompress({ encoder: sharp, targetFormat: "webp", lossless: true }), prune());
  } else {
    await doc.transform(
      textureCompress({ encoder: sharp, targetFormat: "jpeg", resize: [tex, tex], quality: variant === "md" ? 88 : 82, slots: /^(?!normal)/ }),
      // Textures with alpha (hair, cut-outs) stay PNG, resized; their materials use alpha test, not blending.
      textureCompress({ encoder: sharp, targetFormat: "png", formats: /png/, resize: [tex, tex] }),
      prune(),
    );
  }
  const file = `${v.dir}/${model}.glb`;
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
  const variants: Record<string, { model: string; tris: number }> = {};
  for (const [variant, budget, texSize] of [["md", Math.max(spec.tris, 7000), 1024], ["hi", 16000, 0]] as const) {
    const b = await buildCharacter(spec.model, budget, texSize, variant);
    files.push({ file: b.file, sha256: sha(b.file), bytes: size(b.file), license: "Mixamo (Adobe) terms: royalty-free in games, no raw redistribution", source: spec.source });
    variants[variant] = { model: b.file, tris: b.tris };
  }
  manifest[role] = { model: file, height: spec.height, clips, tris, variants };
  console.log(role, file, tris, "tris", Object.keys(clips).join(","));
}
writeFileSync(join(out, "manifest.json"), JSON.stringify({ version: 1, roles: manifest, files }, null, 1));
console.log("total MB", (files.reduce((a, f) => a + f.bytes, 0) / 1e6).toFixed(2));
