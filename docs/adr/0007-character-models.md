# ADR-0007: Licensed character models in the crowd renderer

Status: Accepted (founder chose Mixamo + Poly Haven, 13 Dec 2026).

## Decision
- **Source:** Mixamo (Adobe) characters and animations, downloaded by the founder (FBX, T-pose; animations without skin, 30 fps). Mixamo terms allow royalty-free use in games but not redistribution of the raw assets, and this repository is public, so `art/` and the built GLBs (`apps/spike/public/assets/models|anims/`) are git-ignored. `manifest.json` (with sha256, size, license, source per file) is generated alongside them.
- **Pipeline:** `FBX2glTF --binary` (container), then `pnpm assets:build <dir>` (`scripts/assets/build-assets.ts`, role map in `scripts/assets/roles.ts`): weld, meshoptimizer simplify to 1.8k-3.4k triangles (boss 7k), base-colour texture only (512 px JPEG, PNG where alpha), animations resampled. About 7 MB total.
- **Runtime (`apps/spike/src/assets.ts`):** per role, load the character GLB, retarget each clip GLB by Mixamo bone name (rotations; hips height scaled; clips forced in place), and bake run / attack / shoot / death into one vertex-animation texture. Extra skins (e.g. a head skin) are rebound onto the main skeleton. Soldiers get a procedural rifle skinned to the right hand, oriented from the aiming pose, and a composite clip (legs from rifle run, spine-up from firing rifle) so they shoot while advancing; tracers start at the computed muzzle. Death clips play once on corpses. Any failure falls back to the procedural placeholder per role (menu: "Placeholder models", or `?models=off`). Dev viewer: `?viewer=all`.
- **Roles:** soldier Swat; E1 Warzombie, E2 Zombiegirl, E3 Mutant, E4 Copzombie, E5 Parasite (crawl), E6 Prisoner, E7 Yaku, E8 Brute; boss Pumpkinhulk at 3x.

## Consequences
- Medium tier, full horde: ~300k triangles, ~134 draw calls (multi-material characters draw once per material). Phone traces still owed; a low-tier LOD or texture atlas is the next lever if needed.
- A fresh clone has no models until the pipeline is run on the founder's downloads; the game still runs with placeholders.
