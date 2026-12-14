/** Dev model viewer (?viewer=<role|all>): each role playing run / attack / shoot / death side by side. */
import { ArcRotateCamera, Color3, Color4, DirectionalLight, Engine, HemisphericLight, MeshBuilder, Scene, StandardMaterial, Vector3 } from "@babylonjs/core";
import { loadManifest, loadRole } from "./assets";
import { Crowd } from "./crowd";

export async function runViewer(canvas: HTMLCanvasElement, which: string): Promise<Record<string, unknown>> {
  const engine = new Engine(canvas, true, { preserveDrawingBuffer: true });
  const scene = new Scene(engine);
  scene.clearColor = new Color4(0.55, 0.6, 0.66, 1);
  const cam = new ArcRotateCamera("c", Number(new URLSearchParams(location.search).get("alpha") ?? -Math.PI / 2), 1.2, 9, new Vector3(0, 1, 0), scene);
  cam.attachControl(canvas, true);
  new HemisphericLight("h", new Vector3(0.2, 1, -0.3), scene).intensity = 0.7;
  const sun = new DirectionalLight("s", new Vector3(-0.4, -1, 0.6), scene);
  sun.intensity = 1.4;
  const g = MeshBuilder.CreateGround("g", { width: 40, height: 40 }, scene);
  const gm = new StandardMaterial("gm", scene);
  gm.diffuseColor = new Color3(0.3, 0.32, 0.34);
  g.material = gm;
  const manifest = await loadManifest();
  if (!manifest) throw new Error("no manifest");
  const roles = which === "all" ? Object.keys(manifest.roles) : [which];
  const info: Record<string, unknown> = {};
  const crowds: Crowd[] = [];
  let row = 0;
  for (const role of roles) {
    const src = await loadRole(scene, role, manifest.roles[role]!, { rifle: role === "soldier" });
    const crowd = new Crowd(scene, src, 1, 8);
    crowd.begin();
    let col = 0;
    for (const clip of ["run", "attack", "shoot", "death"] as const) {
      const r = src.clips[clip];
      if (!r) continue;
      crowd.push((col++ - 1.5) * 0.9, row * 2.4, Number(new URLSearchParams(location.search).get("yaw") ?? Math.PI), r, 0, 30);
    }
    crowd.end();
    crowds.push(crowd);
    info[role] = { clips: src.clips, parts: src.parts.length, tris: crowd.trianglesPerInstance };
    row++;
  }
  cam.target.set(0, 1, (row - 1) * 1.1);
  cam.radius = 6 + row * 1.5;
  engine.runRenderLoop(() => { for (const c of crowds) c.advance(engine.getDeltaTime() / 1000); scene.render(); });
  return info;
}
