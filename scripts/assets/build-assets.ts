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
 * Usage: tsx scripts/assets/build-assets.ts <converted-glb-dir> [role ...]   (roles given: rebuild only those, keep the rest)
 *   (convert first: FBX2glTF --binary --input X.fbx --output <dir>/char-<slug> | anim-<slug>)
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { NodeIO, type Document } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, prune, resample, simplify, textureCompress, weld } from "@gltf-transform/functions";
import { MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";
import { ROLES, type Recolor } from "./roles";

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

/**
 * Original look (ADR-0010 look pass): recolour the base colour texture before any resizing. "olive-gear" turns
 * low-saturation mid-grey gear (vest, pouches, gloves, straps) olive drab and leaves the blue cloth, skin and
 * near-black parts alone, so the squad reads blue-and-olive from the high camera.
 */
async function recolor(png: Uint8Array, kind: Recolor): Promise<Uint8Array> {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i]! / 255, g = data[i + 1]! / 255, b = data[i + 2]! / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    const s = mx > 0 ? (mx - mn) / mx : 0;
    if (kind === "olive-gear") {
      if (!(s < 0.2 && mx > 0.1 && mx < 0.62)) continue;
      const w = Math.sqrt(Math.max(0, 1 - Math.abs(mx - 0.36) / 0.3));
      const lum = 0.3 * r + 0.59 * g + 0.11 * b;
      const k = 0.5 + lum * 1.9;
      const o = [0.46 * k, 0.47 * k, 0.3 * k];
      for (let c = 0; c < 3; c++) data[i + c] = Math.round(255 * Math.min(1, (data[i + c]! / 255) * (1 - w) + o[c]! * w));
    }
  }
  return new Uint8Array(await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer());
}

async function buildCharacter(model: string, tris: number, tex: number, variant: Variant = "lo", recolorKind?: Recolor): Promise<{ file: string; tris: number }> {
  const v = VARIANT[variant];
  const doc = await io.read(join(src, `char-${model}.glb`));
  const root = doc.getRoot();
  if (recolorKind) {
    for (const mat of root.listMaterials()) {
      const t = mat.getBaseColorTexture();
      const img = t?.getImage();
      if (t && img) t.setImage(await recolor(img, recolorKind)).setMimeType("image/png");
    }
  }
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
const only = process.argv.slice(3);
const prev = only.length && existsSync(join(out, "manifest.json")) ? JSON.parse(readFileSync(join(out, "manifest.json"), "utf8")) as { roles: Record<string, unknown>; files: typeof files } : null;
const manifest: Record<string, unknown> = prev ? { ...prev.roles } : {};
if (prev) files.push(...prev.files.filter((f) => !only.some((r) => f.source === ROLES[r]!.source)));
for (const [role, spec] of Object.entries(ROLES)) {
  if (only.length && !only.includes(role)) continue;
  const { file, tris } = await buildCharacter(spec.model, spec.tris, spec.tex, "lo", spec.recolor);
  files.push({ file, sha256: sha(file), bytes: size(file), license: "Mixamo (Adobe) terms: royalty-free in games, no raw redistribution", source: spec.source });
  const clips: Record<string, string> = {};
  for (const [clip, anim] of Object.entries(spec.clips)) {
    if (!anims.has(anim) && prev && existsSync(join(out, `anims/${anim}.glb`))) anims.set(anim, `anims/${anim}.glb`);
    if (!anims.has(anim)) {
      const f = await buildAnim(anim);
      anims.set(anim, f);
      files.push({ file: f, sha256: sha(f), bytes: size(f), license: "Mixamo (Adobe) terms: royalty-free in games, no raw redistribution", source: `Mixamo animation: ${anim}` });
    }
    clips[clip] = anims.get(anim)!;
  }
  const variants: Record<string, { model: string; tris: number }> = {};
  for (const [variant, budget, texSize] of [["md", Math.max(spec.tris, 7000), 1024], ["hi", 16000, 0]] as const) {
    const b = await buildCharacter(spec.model, budget, texSize, variant, spec.recolor);
    files.push({ file: b.file, sha256: sha(b.file), bytes: size(b.file), license: "Mixamo (Adobe) terms: royalty-free in games, no raw redistribution", source: spec.source });
    variants[variant] = { model: b.file, tris: b.tris };
  }
  manifest[role] = { model: file, height: spec.height, clips, tris, variants };
  console.log(role, file, tris, "tris", Object.keys(clips).join(","));
}
writeFileSync(join(out, "manifest.json"), JSON.stringify({ version: 1, roles: manifest, files }, null, 1));
console.log("total MB", (files.reduce((a, f) => a + f.bytes, 0) / 1e6).toFixed(2));
