/**
 * Dev model viewer.
 *   ?viewer=<role|all>            each role playing run / attack / shoot / death side by side
 *   ?viewer=<role>&variant=cmp    the lo / md / hi builds of one role side by side (asset audit), frozen
 *   &variant=lo|md|hi             pick the build; &clip=run shows one clip; &alpha=, &beta=, &yaw=, &frame=, &radius= frame the shot
 * Lighting and tone mapping match the game's daylight grade.
 */
import {
  ArcRotateCamera, Color3, Color4, DirectionalLight, Engine, HemisphericLight, ImageProcessingConfiguration, MeshBuilder, Scene, StandardMaterial, Vector3,
} from "@babylonjs/core";
import { loadManifest, loadRole, type Variant } from "./assets";
import { Crowd } from "./crowd";

export async function runViewer(canvas: HTMLCanvasElement, which: string): Promise<Record<string, unknown>> {
  const q = new URLSearchParams(location.search);
  const engine = new Engine(canvas, true, { preserveDrawingBuffer: true });
  engine.setHardwareScalingLevel(1 / Math.min(2, window.devicePixelRatio || 1));
  const scene = new Scene(engine);
  scene.clearColor = new Color4(0.77, 0.85, 0.92, 1);
  const ip = scene.imageProcessingConfiguration;
  ip.toneMappingEnabled = true;
  ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_KHR_PBR_NEUTRAL;
  ip.contrast = 1.08;
  const cam = new ArcRotateCamera("c", Number(q.get("alpha") ?? -Math.PI / 2), Number(q.get("beta") ?? 1.35), 9, new Vector3(0, 1, 0), scene);
  cam.minZ = 0.05;
  cam.attachControl(canvas, true);
  const hemi = new HemisphericLight("h", new Vector3(0.1, 1, -0.15), scene);
  hemi.intensity = 0.95;
  hemi.diffuse = Color3.FromHexString("#eef4ff");
  hemi.groundColor = Color3.FromHexString("#7d776e");
  const sun = new DirectionalLight("s", new Vector3(0.35, -1, 0.6), scene);
  sun.intensity = 1.55;
  sun.diffuse = Color3.FromHexString("#fff1dc");
  const g = MeshBuilder.CreateGround("g", { width: 40, height: 40 }, scene);
  const gm = new StandardMaterial("gm", scene);
  gm.diffuseColor = new Color3(0.36, 0.37, 0.38);
  gm.specularColor = Color3.Black();
  g.material = gm;
  const manifest = await loadManifest();
  if (!manifest) throw new Error("no manifest");
  const yaw = Number(q.get("yaw") ?? Math.PI);
  const frame = q.has("frame") ? Number(q.get("frame")) : null;
  const variantParam = q.get("variant") ?? "lo";
  const info: Record<string, unknown> = {};
  const crowds: Crowd[] = [];
  let row = 0;
  if (variantParam === "cmp") {
    const variants: Variant[] = ["lo", "md", "hi"];
    for (let i = 0; i < variants.length; i++) {
      const src = await loadRole(scene, which, manifest.roles[which]!, { rifle: which === "soldier", variant: variants[i]! });
      const crowd = new Crowd(scene, src, 1, 2);
      const r = src.clips.run!;
      const f = r[0] + (frame ?? 0);
      crowd.begin();
      crowd.push((i - 1) * 1.1, 0, yaw, [f, f], 0, 0);
      crowd.end();
      crowds.push(crowd);
      info[variants[i]!] = { model: src.label, tris: crowd.trianglesPerInstance };
    }
    row = 1;
    cam.target.set(0, 1.0, 0);
    cam.radius = Number(q.get("radius") ?? 4.2);
  } else {
    const roles = which === "all" ? Object.keys(manifest.roles) : [which];
    for (const role of roles) {
      const src = await loadRole(scene, role, manifest.roles[role]!, { rifle: role === "soldier", variant: variantParam as Variant });
      const crowd = new Crowd(scene, src, 1, 8);
      crowd.begin();
      let col = 0;
      const solo = q.get("clip");
      for (const clip of ["run", "attack", "shoot", "death", "strafeL", "strafeR"] as const) {
        if (solo && clip !== solo) continue;
        const r = src.clips[clip];
        if (!r) continue;
        const range: [number, number] = frame === null ? r : [r[0] + frame, r[0] + frame];
        crowd.push(solo ? 0 : (col++ - 1.5) * 0.9, row * 2.4, yaw, range, 0, frame === null ? 30 : 0);
      }
      crowd.end();
      crowds.push(crowd);
      info[role] = { clips: src.clips, parts: src.parts.length, tris: crowd.trianglesPerInstance, model: src.label };
      row++;
    }
    cam.target.set(0, 1, (row - 1) * 1.1);
    cam.radius = Number(q.get("radius") ?? 6 + row * 1.5);
  }
  (window as unknown as { __scene: Scene }).__scene = scene; // dev evidence scripts
  engine.runRenderLoop(() => { for (const c of crowds) c.advance(engine.getDeltaTime() / 1000); scene.render(); });
  return info;
}
