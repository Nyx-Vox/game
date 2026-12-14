/**
 * Asset map: which source character and which animation clips each game role uses.
 * Sources are Mixamo (Adobe) downloads converted from FBX with FBX2glTF. License: Mixamo terms,
 * royalty-free for use in games; raw files must not be redistributed, so built GLBs are not committed
 * to git (see .gitignore) and live only in local installs and game builds.
 */
export type ClipName = "run" | "attack" | "death" | "shoot";
export type Recolor = "olive-gear";
export interface RoleSpec {
  /** Character GLB name in the converted folder (without char- prefix). */
  model: string;
  /** Standing height in metres at instance scale 1 (the renderer may scale further). */
  height: number;
  /** Triangle budget after simplification. */
  tris: number;
  /** Base colour texture size. */
  tex: number;
  clips: Partial<Record<ClipName, string>>;
  /** Mixamo display name, for the license record. */
  source: string;
  /** Base colour recolour applied at build time (original look). */
  recolor?: Recolor;
}

export const ROLES: Record<string, RoleSpec> = {
  soldier: { model: "swat", height: 1.8, tris: 2600, tex: 512, source: "Mixamo: Swat", recolor: "olive-gear",
    clips: { run: "x-rifle-run", shoot: "x-firing-rifle", death: "x-death-from-the-front" } },
  E1: { model: "warzombie-f-pedroso", height: 1.8, tris: 1800, tex: 512, source: "Mixamo: Warzombie F Pedroso",
    clips: { run: "scary-zombie-walk", attack: "x-zombie-attack", death: "x-zombie-dying" } },
  E2: { model: "zombiegirl-w-kurniawan", height: 1.7, tris: 1800, tex: 512, source: "Mixamo: Zombiegirl W Kurniawan",
    clips: { run: "x-zombie-running", attack: "scary-zombie-attack", death: "scary-zombie-death" } },
  E3: { model: "mutant", height: 2.15, tris: 2400, tex: 512, source: "Mixamo: Mutant",
    clips: { run: "creature-mutant-walking", attack: "creature-mutant-punch", death: "creature-mutant-dying" } },
  E4: { model: "copzombie-l-actisdato", height: 1.85, tris: 1800, tex: 512, source: "Mixamo: Copzombie L Actisdato",
    clips: { run: "scary-zombie-walk", attack: "x-zombie-attack", death: "x-zombie-death" } },
  E5: { model: "parasite-l-starkie", height: 0.95, /* crawl posture: fit height is measured on the crawl frame */ tris: 1800, tex: 512, source: "Mixamo: Parasite L Starkie",
    clips: { run: "scary-running-crawl", attack: "x-zombie-crawl", death: "x-zombie-dying" } },
  E6: { model: "prisoner-b-styperek", height: 1.8, tris: 1800, tex: 512, source: "Mixamo: Prisoner B Styperek",
    clips: { run: "x-zombie-run", attack: "scary-zombie-scream", death: "x-zombie-death" } },
  E7: { model: "yaku-j-ignite", height: 1.8, tris: 1800, tex: 512, source: "Mixamo: Yaku J Ignite",
    clips: { run: "x-zombie-running", attack: "scary-zombie-attack", death: "scary-zombie-dying" } },
  E8: { model: "brute", height: 2.3, tris: 2600, tex: 512, source: "Mixamo: Brute",
    clips: { run: "creature-mutant-walking", attack: "creature-mutant-swiping", death: "creature-mutant-dying" } },
  boss: { model: "pumpkinhulk-l-shaw", height: 1.8, tris: 7000, tex: 1024, source: "Mixamo: Pumpkinhulk L Shaw",
    clips: { run: "creature-mutant-walking", attack: "x-mutant-swiping", death: "x-mutant-dying" } },
};
