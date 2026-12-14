/**
 * Procedural World A environment: evacuation street, sidewalks, lit buildings,
 * wrecks and an elevated bridge stretch (03 §1). All geometry is static, merged
 * or thin-instanced, frozen, and kept outside the 8 m playable corridor.
 * Placeholder until licensed environment kits arrive (05 §2).
 */
import { Color3, DynamicTexture, Mesh, MeshBuilder, Scene, StandardMaterial, Texture } from "@babylonjs/core";
import type { LevelConfig } from "@breakline/sim";

type Rand = () => number;
export function rng(seed: number): Rand {
  let s = seed >>> 0 || 1;
  return () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 0xffffffff);
}

function matOf(scene: Scene, name: string, hex: string, spec = 0.05): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.diffuseColor = Color3.FromHexString(hex);
  m.specularColor = new Color3(spec, spec, spec);
  return m;
}

/** Thin-instance a template mesh from [sx, sy, sz, x, y, z, rotY] rows. */
function scatter(mesh: Mesh, rows: number[][]): void {
  const buf = new Float32Array(16 * rows.length);
  rows.forEach(([sx, sy, sz, x, y, z, ry = 0], i) => {
    const c = Math.cos(ry);
    const s = Math.sin(ry);
    buf.set([c * sx!, 0, -s * sx!, 0, 0, sy!, 0, 0, s * sz!, 0, c * sz!, 0, x!, y!, z!, 1], i * 16);
  });
  mesh.thinInstanceSetBuffer("matrix", buf, 16, true);
  mesh.isPickable = false;
  mesh.freezeWorldMatrix();
}

export function facadeTexture(scene: Scene, name: string, base: string, lit: number, rand: Rand, wall?: CanvasImageSource): DynamicTexture {
  const tex = new DynamicTexture(name, { width: 256, height: 512 }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 256, 512);
  if (wall) {
    // Licensed wall texture under a colour wash, so each facade variant keeps its own tint.
    ctx.globalAlpha = 1;
    ctx.drawImage(wall, 0, 0, 256, 256);
    ctx.drawImage(wall, 0, 256, 256, 256);
    ctx.globalAlpha = 0.45;
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 256, 512);
    ctx.globalAlpha = 1;
  }
  for (let y = 16; y < 500; y += 40) {
    for (let x = 14; x < 240; x += 38) {
      // Daylight glass (ADR-0010 look pass): sky reflection fading down, a pale frame and sill; some panes
      // have blinds drawn (lighter) so the grid never reads as lit-at-night windows.
      const blinds = rand() < lit;
      const gl = ctx.createLinearGradient(0, y, 0, y + 26);
      gl.addColorStop(0, blinds ? "#c9c4b6" : "#9fb9cc");
      gl.addColorStop(1, blinds ? "#a7a294" : "#4f6576");
      ctx.fillStyle = "#e4e0d6";
      ctx.fillRect(x - 2, y - 2, 28, 31);
      ctx.fillStyle = gl;
      ctx.fillRect(x, y, 24, 26);
      ctx.fillStyle = "rgba(255,255,255,0.35)";
      ctx.fillRect(x, y, 24, 2);
      ctx.fillStyle = "rgba(0,0,0,0.18)";
      ctx.fillRect(x - 2, y + 28, 28, 3);
    }
  }
  // Grime band at street level.
  const g = ctx.createLinearGradient(0, 420, 0, 512);
  g.addColorStop(0, "rgba(0,0,0,0)");
  g.addColorStop(1, "rgba(0,0,0,0.22)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 420, 256, 92);
  tex.update();
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  return tex;
}

function asphaltTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture("asphalt", { width: 256, height: 256 }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const rand = rng(77);
  ctx.fillStyle = "#6b7074";
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2200; i++) {
    const v = 85 + Math.floor(rand() * 40);
    ctx.fillStyle = `rgba(${v},${v + 3},${v + 6},0.5)`;
    ctx.fillRect(rand() * 256, rand() * 256, 2, 2);
  }
  ctx.strokeStyle = "rgba(20,22,24,0.55)";
  ctx.lineWidth = 2;
  for (let i = 0; i < 5; i++) {
    ctx.beginPath();
    let x = rand() * 256;
    let y = rand() * 256;
    ctx.moveTo(x, y);
    for (let k = 0; k < 6; k++) { x += (rand() - 0.5) * 50; y += rand() * 40; ctx.lineTo(x, y); }
    ctx.stroke();
  }
  tex.update();
  tex.uScale = 2;
  tex.vScale = 2;
  return tex;
}

/** Handles the environment dresser (env.ts) upgrades once licensed textures and props have loaded. */
export interface WorldHandles {
  roadMat: StandardMaterial; groundMat: StandardMaterial; curb: Mesh; concrete: StandardMaterial;
  facades: Array<{ mat: StandardMaterial; base: string; lit: number }>;
  placeholders: Mesh[];
  cars: number[][]; barriers: number[][]; lamps: number[][];
  start: number; end: number; total: number; bridgeA: number; bridgeB: number; seed: number;
}

export function buildWorld(scene: Scene, level: LevelConfig, receiveShadows: boolean): WorldHandles {
  // ADR-0010: a fixed defensive street. Nothing scrolls: the street spans from behind the squad to past the
  // far spawn end (zombies enter around 34-38 m), then continues into the haze. No bridge on the slice.
  const start = -22;
  const end = 95;
  const total = end - start;
  const mid = (start + end) / 2;
  const rand = rng(level.seed);
  const bridgeA = 1e6;
  const bridgeB = 1e6;
  const hasBridge = false;
  const onBridge = (z: number) => hasBridge && z > bridgeA - 4 && z < bridgeB + 4;

  // Road.
  const road = MeshBuilder.CreateGround("road", { width: 8, height: total, subdivisions: 1 }, scene);
  road.position.z = mid;
  const roadMat = matOf(scene, "roadMat", "#ffffff", 0.08);
  const asphalt = asphaltTexture(scene);
  asphalt.vScale = total / 8;
  roadMat.diffuseTexture = asphalt;
  road.material = roadMat;
  road.receiveShadows = receiveShadows;
  road.freezeWorldMatrix();

  // Ground beyond sidewalks (street level), dropped away under the bridge.
  const ground = matOf(scene, "groundMat", "#8f8b80");
  ground.specularColor = Color3.Black();
  for (const [a, b] of [[start, end]] as const) {
    const g = MeshBuilder.CreateGround("ground", { width: 90, height: b - a }, scene);
    g.position.set(0, -0.05, (a + b) / 2);
    g.material = ground;
    g.freezeWorldMatrix();
  }
  if (hasBridge) {
  const water = MeshBuilder.CreateGround("water", { width: 120, height: bridgeB - bridgeA + 8 }, scene);
  water.position.set(0, -9, (bridgeA + bridgeB) / 2);
  const wm = matOf(scene, "waterMat", "#2c4656", 0.6);
  wm.specularPower = 64;
  water.material = wm;
  water.freezeWorldMatrix();
  }

  // Sidewalk curbs (not on the bridge).
  const curb = MeshBuilder.CreateBox("curb", { size: 1 }, scene);
  curb.material = matOf(scene, "curbMat", "#a9a49a");
  const curbRows: number[][] = [];
  for (const side of [-1, 1]) curbRows.push([3, 0.18, total, side * 5.5, 0.09, mid]);
  scatter(curb, curbRows);

  // Lane markings: center dashes + solid edges.
  const paint = new StandardMaterial("paint", scene);
  paint.emissiveColor = new Color3(0.62, 0.62, 0.58);
  paint.diffuseColor = Color3.Black();
  paint.disableLighting = true;
  const dash = MeshBuilder.CreateBox("dash", { width: 0.12, height: 0.01, depth: 1.6 }, scene);
  dash.material = paint;
  const dashes: number[][] = [];
  for (let z = start; z < end; z += 4.5) dashes.push([1, 1, 1, 0, 0.012, z]);
  scatter(dash, dashes);
  const edge = MeshBuilder.CreateBox("edge", { width: 0.14, height: 0.012, depth: total }, scene);
  edge.material = paint;
  scatter(edge, [[1, 1, 1, -3.85, 0.012, mid], [1, 1, 1, 3.85, 0.012, mid]]);

  // Bridge: deck sides, railings, posts and piers.
  const concrete = matOf(scene, "concrete", "#9a978f");
  if (hasBridge) {
  const deck = MeshBuilder.CreateBox("deck", { size: 1 }, scene);
  deck.material = concrete;
  const bl = bridgeB - bridgeA + 8;
  const bz = (bridgeA + bridgeB) / 2;
  scatter(deck, [[11, 1.2, bl, 0, -0.62, bz], [0.5, 1.1, bl, -5.3, 0.55, bz], [0.5, 1.1, bl, 5.3, 0.55, bz]]);
  const pier = MeshBuilder.CreateCylinder("pier", { diameter: 1.6, height: 1, tessellation: 12 }, scene);
  pier.material = concrete;
  const piers: number[][] = [];
  for (let z = bridgeA; z <= bridgeB; z += 18) for (const x of [-3.5, 3.5]) piers.push([1, 9, 1, x, -5.2, z]);
  scatter(pier, piers);
  const rail = MeshBuilder.CreateBox("rail", { size: 1 }, scene);
  rail.material = matOf(scene, "railMat", "#eaa63c", 0.2);
  const rails: number[][] = [];
  for (const x of [-5.3, 5.3]) {
    rails.push([0.12, 0.12, bl, x, 1.3, bz]);
    for (let z = bridgeA - 4; z < bridgeB + 4; z += 2.5) rails.push([0.1, 0.8, 0.1, x, 0.9, z]);
  }
  scatter(rail, rails);
  }

  // Buildings along the street (not on the bridge): 4 facade variants, one draw call each.
  // Daylight palette: sandstone, pale plaster, warm grey and light brick (ADR-0010 look pass).
  const FACADE = ["#bdb4a3", "#d2cbbd", "#a9aaa4", "#c7a98f"];
  const facadeSpec = FACADE.map((c, i) => ({ base: c, lit: 0.2 + i * 0.05 }));
  const facades = FACADE.map((c, i) => {
    const m = new StandardMaterial(`facade${i}`, scene);
    m.diffuseTexture = facadeTexture(scene, `facadeTex${i}`, c, 0.2 + i * 0.05, rand);
    m.specularColor = Color3.Black();
    return m;
  });
  const bodies = facades.map((m, i) => {
    const b = MeshBuilder.CreateBox(`bld${i}`, { size: 1, wrap: true }, scene);
    b.material = m;
    return b;
  });
  // Dark tar roofs: top faces get the full sun + sky (about 2.6x), so a mid grey would clip to white.
  const roofMat = matOf(scene, "roof", "#2f3337");
  const roof = MeshBuilder.CreateBox("roof", { size: 1 }, scene);
  roof.material = roofMat;
  const rows: number[][][] = [[], [], [], []];
  const roofs: number[][] = [];
  for (const side of [-1, 1]) {
    let z = start;
    while (z < end) {
      const depth = 7 + rand() * 9;
      if (!onBridge(z) && !onBridge(z + depth)) {
        const w = 6 + rand() * 6;
        const h = 5 + rand() * 9; // low blocks: the high defensive camera sees rooftops, not towering walls
        const x = side * (7.5 + w / 2 + rand() * 1.5);
        const v = Math.floor(rand() * 4);
        rows[v]!.push([w, h, depth - 0.6, x, h / 2, z + depth / 2]);
        roofs.push([w + 0.4, 0.4, depth - 0.2, x, h + 0.2, z + depth / 2]);
      }
      z += depth;
    }
  }
  bodies.forEach((b, i) => scatter(b, rows[i]!));
  scatter(roof, roofs);

  // Street lamps (lamp heads glow via emissive).
  const pole = MeshBuilder.CreateCylinder("pole", { diameter: 0.14, height: 1, tessellation: 6 }, scene);
  pole.material = matOf(scene, "poleMat", "#2b3036", 0.3);
  const head = MeshBuilder.CreateBox("lampHead", { width: 0.9, height: 0.15, depth: 0.35 }, scene);
  const lm = new StandardMaterial("lampMat", scene);
  lm.emissiveColor = Color3.FromHexString("#ffe3a8");
  lm.disableLighting = true;
  head.material = lm;
  const poles: number[][] = [];
  const heads: number[][] = [];
  for (let z = start + 5; z < end; z += 16) {
    for (const side of [-1, 1]) {
      const x = side * (onBridge(z) ? 5.3 : 5.0);
      poles.push([1, 6, 1, x, 3, z]);
      heads.push([1, 1, 1, x - side * 0.45, 6, z]);
    }
  }
  scatter(pole, poles);
  scatter(head, heads);

  // Abandoned cars and barricades on sidewalks/shoulders (outside the corridor).
  const carBody = MeshBuilder.CreateBox("car", { size: 1 }, scene);
  carBody.material = matOf(scene, "carMat", "#6b2f2c", 0.4);
  const carTop = MeshBuilder.CreateBox("carTop", { size: 1 }, scene);
  carTop.material = matOf(scene, "carGlass", "#20282f", 0.8);
  const cars: number[][] = [];
  const tops: number[][] = [];
  for (let z = start + 12; z < end; z += 22 + rand() * 18) {
    if (onBridge(z)) continue;
    const side = rand() < 0.5 ? -1 : 1;
    const ry = (rand() - 0.5) * 0.8;
    const x = side * (5.6 + rand() * 0.8);
    cars.push([1.8, 0.8, 4.2, x, 0.55, z, ry]);
    tops.push([1.6, 0.6, 2.2, x, 1.2, z - 0.2, ry]);
  }
  scatter(carBody, cars);
  scatter(carTop, tops);
  const crate = MeshBuilder.CreateBox("barrier", { width: 1.8, height: 0.9, depth: 0.5 }, scene);
  crate.material = matOf(scene, "barrierMat", "#c7c2b4");
  const barriers: number[][] = [];
  for (let z = start + 3; z < end; z += 9 + rand() * 10) {
    const side = rand() < 0.5 ? -1 : 1;
    barriers.push([1, 1, 1, side * (onBridge(z) ? 4.6 : 4.9), 0.45, z, (rand() - 0.5) * 0.6]);
  }
  scatter(crate, barriers);
  return {
    roadMat, groundMat: ground, curb, concrete,
    facades: facades.map((mat, i) => ({ mat, ...facadeSpec[i]! })),
    placeholders: [pole, head, carBody, carTop, crate],
    cars, barriers, lamps: poles, start, end, total, bridgeA, bridgeB, seed: level.seed,
  };
}
