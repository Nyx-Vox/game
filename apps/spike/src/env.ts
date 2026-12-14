/**
 * Environment dresser (quality directive §9): replaces the procedural placeholders with licensed Poly Haven
 * (CC0) textures and props when they are installed (apps/spike/public/assets/env, git-ignored).
 * Static, thin-instanced (one draw call per prop part), kept outside the 8 m corridor. High/Ultra use the
 * 2K source textures; Low/Medium use 1K textures and 512 px prop builds.
 */
import {
  Color3, LoadAssetContainerAsync, Material, Matrix, Mesh, MeshBuilder, PBRMaterial, Quaternion, Scene, StandardMaterial, Texture, Vector3,
} from "@babylonjs/core";
import "@babylonjs/loaders/glTF";
import { rng, facadeTexture, type WorldHandles } from "./world";

interface EnvManifest {
  textures: Record<string, { diff: [string, string]; nor: [string, string] }>;
  models: Record<string, { lo: string; hi: string }>;
}
const BASE = `${import.meta.env.BASE_URL}assets/env/`;

async function loadEnvManifest(): Promise<EnvManifest | null> {
  try {
    const r = await fetch(`${BASE}manifest.json`);
    return r.ok ? ((await r.json()) as EnvManifest) : null;
  } catch {
    return null;
  }
}

/** Multiply a mesh's UVs (for meshes whose size differs from the texture tile). */
function uvScale(mesh: Mesh, su: number, sv: number): void {
  const uv = mesh.getVerticesData("uv");
  if (!uv) return;
  for (let i = 0; i < uv.length; i += 2) { uv[i]! *= su; uv[i + 1]! *= sv; }
  mesh.setVerticesData("uv", uv);
}

/** A row: position, yaw, optional roll (tipped-over debris) and uniform scale. */
interface Place { x: number; y?: number; z: number; ry?: number; rz?: number; s?: number }

function rowsToBuffer(rows: Place[]): Float32Array {
  const buf = new Float32Array(16 * rows.length);
  const m = new Matrix();
  rows.forEach((r, i) => {
    const s = r.s ?? 1;
    Matrix.ComposeToRef(new Vector3(s, s, s), Quaternion.FromEulerAngles(0, r.ry ?? 0, r.rz ?? 0), new Vector3(r.x, r.y ?? 0, r.z), m);
    m.copyToArray(buf, i * 16);
  });
  return buf;
}

/**
 * The CC0 scans are warm brown on average (asphalt ~rgb 89,80,70; concrete ~118,107,89). StandardMaterial
 * clamps lighting x diffuseColor to 1, so a surface can never be lighter than its texture: lift with the
 * texture level and neutralise with a per-channel diffuse colour <= 1 (ADR-0010 look pass: pale grey street).
 */
// Colours are kept low enough that sunlight (hemi 1.0 + sun 1.6) does not hit the clamp, so the tint survives
// and sun/shadow contrast is preserved; the texture level restores brightness.
const NEUTRAL_ASPHALT = { level: 2.1, color: new Color3(0.3, 0.34, 0.4) };
const NEUTRAL_CONCRETE = { level: 2.05, color: new Color3(0.3, 0.33, 0.38) };
function grade(mat: StandardMaterial, g: { level: number; color: Color3 }, k = 1): void {
  if (mat.diffuseTexture) mat.diffuseTexture.level = g.level * k;
  mat.diffuseColor = g.color.clone();
}

export class EnvDresser {
  readonly casters: Mesh[] = [];
  readonly report: Record<string, string> = {};
  private texCache = new Map<string, Texture>();
  constructor(private scene: Scene, private hi: boolean) {}

  private tex(url: string, su = 1, sv = 1): Texture {
    const key = `${url}|${su}|${sv}`;
    let t = this.texCache.get(key);
    if (!t) {
      t = new Texture(BASE + url, this.scene, false, true, Texture.TRILINEAR_SAMPLINGMODE);
      t.uScale = su;
      t.vScale = sv;
      t.anisotropicFilteringLevel = this.hi ? 8 : 4;
      this.texCache.set(key, t);
    }
    return t;
  }

  /** Apply a tiling texture set (diffuse + normal) to a material. */
  private surface(mat: StandardMaterial, set: { diff: [string, string]; nor: [string, string] }, su: number, sv: number, spec = 0.04): void {
    const i = this.hi ? 1 : 0;
    mat.diffuseTexture = this.tex(set.diff[i], su, sv);
    mat.bumpTexture = this.tex(set.nor[i], su, sv);
    mat.diffuseColor = Color3.White();
    mat.specularColor = new Color3(spec, spec, spec);
    mat.specularPower = 24;
  }

  /** Load a prop GLB, bake it to world space, and thin-instance every part at the given places. */
  private async prop(file: string, rows: Place[], cast = true): Promise<void> {
    if (rows.length === 0) return;
    const c = await LoadAssetContainerAsync(BASE + file, this.scene, { pluginOptions: { gltf: { useSRGBBuffers: false } } }); // see assets.ts
    c.addAllToScene();
    const buf = rowsToBuffer(rows);
    for (const m of c.meshes) {
      if (!(m instanceof Mesh) || m.getTotalVertices() === 0) continue;
      m.computeWorldMatrix(true);
      const world = m.getWorldMatrix().clone();
      m.setParent(null);
      m.position.setAll(0);
      m.rotationQuaternion = Quaternion.Identity();
      m.scaling.setAll(1);
      m.bakeTransformIntoVertices(world); // flips winding when the glTF handedness mirror is negative
      m.material = this.toStandard(m.material);
      m.thinInstanceSetBuffer("matrix", buf.slice(), 16, true);
      m.isPickable = false;
      m.alwaysSelectAsActiveMesh = false;
      m.thinInstanceRefreshBoundingInfo(false);
      m.freezeWorldMatrix();
      if (cast) this.casters.push(m);
    }
    for (const n of c.transformNodes) n.dispose();
    for (const m of c.meshes) if (m.getTotalVertices() === 0) m.dispose();
    for (const g of c.animationGroups) g.dispose();
    this.report[file] = `${rows.length} placed`;
  }

  private toStandard(src: Material | null): StandardMaterial {
    const m = new StandardMaterial(`${src?.name ?? "prop"}-std`, this.scene);
    m.specularColor = new Color3(0.08, 0.08, 0.08);
    if (src instanceof PBRMaterial) {
      if (src.albedoTexture) m.diffuseTexture = src.albedoTexture;
      else m.diffuseColor = src.albedoColor.clone();
      if (src.bumpTexture) {
        m.bumpTexture = src.bumpTexture;
        m.invertNormalMapX = src.invertNormalMapX;
        m.invertNormalMapY = src.invertNormalMapY;
      }
      if (src.needAlphaTesting()) {
        m.transparencyMode = Material.MATERIAL_ALPHATEST;
        if (m.diffuseTexture) m.diffuseTexture.hasAlpha = true;
      }
      if (src.emissiveTexture) { m.emissiveTexture = src.emissiveTexture; m.emissiveColor = Color3.White(); }
      src.dispose(false, false);
    }
    return m;
  }

  async dress(w: WorldHandles): Promise<boolean> {
    const man = await loadEnvManifest();
    if (!man) return false;
    const T = man.textures;
    const M = man.models;
    const hi = this.hi;
    const pick = (name: string) => (M[name] ? (hi ? M[name].hi : M[name].lo) : null);
    const rand = rng(w.seed ^ 0x5eed);
    const onBridge = (z: number) => z > w.bridgeA - 4 && z < w.bridgeB + 4;

    // Surfaces: asphalt road (4 m tiles), concrete sidewalks and lots, concrete bridge.
    if (T.asphalt_01) { this.surface(w.roadMat, T.asphalt_01, 2, w.total / 4, 0.05); grade(w.roadMat, NEUTRAL_ASPHALT); } // pale, neutral daylight road
    if (T.concrete_floor_01) {
      this.surface(w.groundMat, T.concrete_floor_01, 30, 30);
      this.surface(w.concrete, T.concrete_floor_01, 2, 8);
      // Sidewalks: rebuild the instanced curb strips as real meshes so the texture tiles at 1.5 m.
      const walk = new StandardMaterial("sidewalk", this.scene);
      this.surface(walk, T.concrete_floor_01, 1, 1, 0.03);
      grade(walk, NEUTRAL_CONCRETE);
      grade(w.groundMat, NEUTRAL_CONCRETE, 0.5); // lots behind the blocks read as shade, not glare, from the high camera
      grade(w.concrete, NEUTRAL_CONCRETE);
      w.curb.setEnabled(false);
      const segs: Array<[number, number]> = w.bridgeA < w.end ? [[w.start, w.bridgeA - 4], [w.bridgeB + 4, w.end]] : [[w.start, w.end]];
      for (const side of [-1, 1]) {
        for (const [a, b] of segs) {
          const L = b - a;
          const box = MeshBuilder.CreateBox("sidewalkSeg", { width: 3, height: 0.18, depth: L }, this.scene);
          uvScale(box, 2, L / 1.5);
          box.position.set(side * 5.5, 0.09, (a + b) / 2);
          box.material = walk;
          box.receiveShadows = true;
          box.freezeWorldMatrix();
        }
      }
    }
    // Facades: masonry and plaster under each variant's colour wash, windows on top.
    const walls = [T.stone_wall_04, T.concrete_floor_01, T.stone_wall_04, T.rock_wall_07];
    await Promise.all(w.facades.map(async (f, i) => {
      const set = walls[i];
      if (!set) return;
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.src = BASE + set.diff[0];
      await img.decode().catch(() => undefined);
      if (!img.complete || img.naturalWidth === 0) return;
      const old = f.mat.diffuseTexture;
      const t = facadeTexture(this.scene, `facadeTex${i}-dressed`, f.base, f.lit, rng(w.seed + i), img);
      f.mat.diffuseTexture = t;
      f.mat.emissiveTexture = null;
      old?.dispose();
    }));

    // Props replace the placeholder boxes.
    for (const m of w.placeholders) m.setEnabled(false);
    const lamp = pick("street_lamp_01");
    if (lamp) await this.prop(lamp, w.lamps.map((r) => ({ x: r[3]!, z: r[5]!, ry: r[3]! < 0 ? Math.PI / 2 : -Math.PI / 2, s: 1.35 })));
    const cars = pick("covered_car");
    if (cars) await this.prop(cars, w.cars.map((r) => ({ x: r[3]!, y: 0.3, z: r[5]!, ry: r[6] ?? 0 })));
    const b1 = pick("concrete_road_barrier");
    const b2 = pick("concrete_road_barrier_02");
    const barrierRows = w.barriers.map((r) => ({ x: r[3]!, z: r[5]!, ry: Math.PI / 2 + (r[6] ?? 0) * 0.5 }));
    if (b1) await this.prop(b1, barrierRows.filter((_, i) => i % 2 === 0 || !b2));
    if (b2) await this.prop(b2, barrierRows.filter((_, i) => i % 2 === 1));
    // Debris along the building line: bins (some knocked over) and fuel cans.
    const bins: Place[] = [];
    const cans: Place[] = [];
    for (let z = w.start + 6; z < w.end; z += 5 + rand() * 9) {
      if (onBridge(z)) continue;
      const side = rand() < 0.5 ? -1 : 1;
      const x = side * (6.4 + rand() * 0.6);
      if (rand() < 0.55) bins.push({ x, z, ry: rand() * 6.28, ...(rand() < 0.35 ? { rz: Math.PI / 2, y: 0.3 } : {}) });
      else cans.push({ x, z, ry: rand() * 6.28, ...(rand() < 0.5 ? { rz: Math.PI / 2, y: 0.09 } : {}) });
    }
    const bin = pick("metal_trash_can");
    if (bin) await this.prop(bin, bins);
    const can1 = pick("metal_jerrycan");
    const can2 = pick("metal_jerrycan_green");
    if (can1) await this.prop(can1, cans.filter((_, i) => i % 2 === 0), false);
    if (can2) await this.prop(can2, cans.filter((_, i) => i % 2 === 1), false);

    // Rusted fence panels and burnt-out box trucks (procedural shapes, licensed rust textures).
    if (T.rusty_metal_04) {
      const fm = new StandardMaterial("fenceMat", this.scene);
      this.surface(fm, T.rusty_metal_04, 1, 1, 0.15);
      const panel = MeshBuilder.CreateBox("fence", { width: 0.06, height: 1.9, depth: 2.6 }, this.scene);
      panel.material = fm;
      const fences: Place[] = [];
      for (let z = w.start + 20; z < w.end; z += 30 + rand() * 30) {
        if (onBridge(z) || onBridge(z + 8)) continue;
        const side = rand() < 0.5 ? -1 : 1;
        for (let k = 0; k < 3; k++) fences.push({ x: side * 7.15, y: 0.95, z: z + k * 2.65, ry: (rand() - 0.5) * 0.06 });
      }
      panel.thinInstanceSetBuffer("matrix", rowsToBuffer(fences), 16, true);
      panel.freezeWorldMatrix();
      this.casters.push(panel);
    }
    {
      // Abandoned box trucks (procedural): painted cargo box with rust streaks, dark cab with glass, wheels.
      const tm = new StandardMaterial("truckMat", this.scene);
      tm.diffuseColor = Color3.FromHexString("#8a877f"); // sunlit faces clip: keep the paint mid-grey
      tm.specularColor = new Color3(0.08, 0.08, 0.08);
      const cabM = new StandardMaterial("truckCabMat", this.scene);
      cabM.diffuseColor = Color3.FromHexString("#5b6a74");
      cabM.specularColor = new Color3(0.2, 0.2, 0.2);
      const glassM = new StandardMaterial("truckGlassMat", this.scene);
      glassM.diffuseColor = Color3.FromHexString("#22303a");
      glassM.specularColor = new Color3(0.6, 0.6, 0.6);
      const tyreM = new StandardMaterial("truckTyreMat", this.scene);
      tyreM.diffuseColor = Color3.FromHexString("#1d1e20");
      tyreM.specularColor = Color3.Black();
      const cargo = MeshBuilder.CreateBox("truckCargo", { width: 2.3, height: 2.4, depth: 5.2 }, this.scene);
      const cab = MeshBuilder.CreateBox("truckCab", { width: 2.2, height: 1.9, depth: 1.8 }, this.scene);
      const glass = MeshBuilder.CreateBox("truckGlass", { width: 2.0, height: 0.7, depth: 0.06 }, this.scene);
      const tyre = MeshBuilder.CreateCylinder("truckTyre", { diameter: 0.95, height: 0.32, tessellation: 14 }, this.scene);
      uvScale(cargo, 2, 2);
      cargo.material = tm;
      cab.material = cabM;
      glass.material = glassM;
      tyre.material = tyreM;
      const trucks: Place[] = [];
      const cabs: Place[] = [];
      const glasses: Place[] = [];
      const tyres: Place[] = [];
      for (let z = w.start + 45; z < w.end; z += 70 + rand() * 40) {
        if (onBridge(z) || onBridge(z + 8)) continue;
        const side = rand() < 0.5 ? -1 : 1;
        const ry = (rand() - 0.5) * 0.3;
        const x = side * 6.2;
        const sn = Math.sin(ry), cs = Math.cos(ry);
        const at = (dz: number, dx = 0) => ({ x: x + sn * dz + cs * dx, z: z + cs * dz - sn * dx });
        trucks.push({ x, y: 1.75, z, ry });
        cabs.push({ ...at(-3.6), y: 1.4, ry });
        glasses.push({ ...at(-4.52), y: 1.85, ry });
        for (const [dz, dx] of [[-3.5, -1.0], [-3.5, 1.0], [1.6, -1.0], [1.6, 1.0]] as const) tyres.push({ ...at(dz, dx), y: 0.47, ry, rz: Math.PI / 2 });
      }
      cargo.thinInstanceSetBuffer("matrix", rowsToBuffer(trucks), 16, true);
      cab.thinInstanceSetBuffer("matrix", rowsToBuffer(cabs), 16, true);
      glass.thinInstanceSetBuffer("matrix", rowsToBuffer(glasses), 16, true);
      tyre.thinInstanceSetBuffer("matrix", rowsToBuffer(tyres), 16, true);
      for (const m of [cargo, cab, glass, tyre]) { m.freezeWorldMatrix(); this.casters.push(m); }
    }

    // Distant skyline: low-detail towers beyond the street blocks, softened by fog.
    const sky = new StandardMaterial("skylineMat", this.scene);
    sky.diffuseColor = Color3.FromHexString("#8796a4");
    sky.specularColor = Color3.Black();
    const tower = MeshBuilder.CreateBox("skyline", { size: 1 }, this.scene);
    tower.material = sky;
    const towers: number[] = [];
    const mtx = new Matrix();
    for (let z = w.start; z < w.end + 80; z += 14 + rand() * 16) {
      for (const side of [-1, 1]) {
        const h = 25 + rand() * 45;
        const wdt = 10 + rand() * 12;
        Matrix.ComposeToRef(new Vector3(wdt, h, wdt), Quaternion.Identity(), new Vector3(side * (38 + rand() * 30), h / 2 - 2, z), mtx);
        towers.push(...mtx.asArray());
      }
    }
    tower.thinInstanceSetBuffer("matrix", new Float32Array(towers), 16, true);
    tower.freezeWorldMatrix();
    return true;
  }
}
