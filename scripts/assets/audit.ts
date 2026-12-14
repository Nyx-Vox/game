/**
 * Asset quality audit (quality directive §2): for every character, compare the source FBX textures, the
 * FBX2glTF conversion, and the optimized crowd GLB. Prints a markdown table.
 * Usage: tsx scripts/assets/audit.ts <source-characters-dir> <converted-glb-dir> <optimized-models-dir>
 */
import { readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { NodeIO, type Document } from "@gltf-transform/core";
import sharp from "sharp";

const [srcDir, convDir, optDir] = process.argv.slice(2);
if (!srcDir || !convDir || !optDir) throw new Error("usage: audit.ts <src> <converted> <optimized>");
const io = new NodeIO();

function tris(doc: Document): number {
  let t = 0;
  for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) t += (p.getIndices()?.getCount() ?? 0) / 3;
  return Math.round(t);
}
async function texInfo(doc: Document): Promise<string> {
  const out: string[] = [];
  for (const mat of doc.getRoot().listMaterials()) {
    const slots: Array<[string, ReturnType<typeof mat.getBaseColorTexture>]> = [
      ["base", mat.getBaseColorTexture()], ["normal", mat.getNormalTexture()], ["mr", mat.getMetallicRoughnessTexture()],
      ["ao", mat.getOcclusionTexture()], ["emis", mat.getEmissiveTexture()],
    ];
    for (const [k, t] of slots) {
      if (!t) continue;
      const img = t.getImage();
      const meta = img ? await sharp(Buffer.from(img)).metadata() : null;
      out.push(`${k} ${meta?.width}px ${t.getMimeType().replace("image/", "")}`);
    }
  }
  return [...new Set(out)].join(", ") || "none";
}
const slug = (n: string) => n.toLowerCase().replace(/\.fbx$/, "").replace(/[ _]+/g, "-");

console.log("| Character | Source FBX textures | Converted GLB (tris; textures) | Optimized crowd GLB (tris; textures) |");
console.log("|---|---|---|---|");
for (const f of readdirSync(srcDir).filter((x) => x.endsWith(".fbx")).sort()) {
  const s = slug(f);
  const fbm = join(srcDir, f.replace(/\.fbx$/, ".fbm"));
  const srcTex: string[] = [];
  if (existsSync(fbm)) {
    for (const t of readdirSync(fbm).sort()) {
      const m = await sharp(join(fbm, t)).metadata();
      srcTex.push(`${t.replace(/\.png$/, "")} ${m.width}px`);
    }
  }
  const conv = join(convDir, `char-${s}.glb`);
  const opt = join(optDir, `${s}.glb`);
  const cd = existsSync(conv) ? await io.read(conv) : null;
  const od = existsSync(opt) ? await io.read(opt) : null;
  console.log(`| ${f.replace(/\.fbx$/, "")} | ${srcTex.join("; ")} | ${cd ? `${tris(cd)}; ${await texInfo(cd)}` : "n/a"} | ${od ? `${tris(od)}; ${await texInfo(od)}` : "not used"} |`);
}
