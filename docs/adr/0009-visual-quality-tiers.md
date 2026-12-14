# ADR-0009: Visual quality pass (tiers, daylight, effects, environment)

Status: Accepted by founder directive (14 Dec 2026, "Major Gameplay and Visual Quality Correction", items 2-11). Rendering only: no sim change. Amends ADR-0003 (crowd rendering) and ADR-0007 (character models).

## Decision
1. **Character builds.** `pnpm assets:build` writes three builds per character: lo (unchanged: ~2-3k tris, 512 px base colour), md (<=7k tris, 1024 px base colour + normal map), hi (<=16k tris, source-resolution lossless WebP + normal map). Sources are never re-compressed lossy twice. See docs/evidence/quality/asset-audit.md.
2. **Tiers.** Low (lo, 80% resolution, no shadows), Medium (lo, 1K shadows), High (md within 16 m of the squad, lo beyond; native resolution up to 2x DPR, MSAA, 2K shadows), Ultra (hi within 22 m, md beyond; MSAA, 4K shadows, SSAO). Near/far LOD uses two VAT crowds per type; soldiers and the boss use the near build.
3. **Daylight grade.** KHR PBR Neutral tone mapping, exposure 1.0, contrast 1.08, light vignette; sky fill 0.95 with a warm ground bounce, warm sun 1.55 from behind-left of the camera; shadow darkness 0.45; contact shadow discs under every character (all tiers). Glow layer removed.
4. **Shooting effects.** Per weapon mode, short additive tracer streaks (0.6-1.8 m, hot head fading to a warm tail, 75-210 m/s), a 50 ms star muzzle flash at the rifle tip that rides with the squad, small dark blood puffs and droplets on hits, compact blasts for splash weapons.
5. **Camera.** y 15 m, 10.5 m behind, looking 9.5 m ahead, 50° vertical FOV: wider road view, squad in the lower third. `?cam=y,z,look,fov` for tuning.
6. **Animation.** Zombies face their walking direction (smoothed). Walk/run cycles play at the zombie's ground speed when the clip has real root travel (> 0.8 m/s), else the per-type rate table. Loops up to 64 frames (no truncation pop).
7. **Environment.** `scripts/assets/build-env.ts` converts Poly Haven (CC0) downloads: tiling textures at 2K (source JPEG copied) and 1K, EXR normals to PNG; props simplified to <=1.5k (lo) / <=6k (hi) tris. `env.ts` dresses the street: asphalt road, concrete sidewalks, masonry/plaster facades under each variant's tint, street lamps, covered cars, concrete barriers, bins and fuel cans (some knocked over), rusted fence panels, rusted box trucks, a distant skyline. Procedural placeholders remain the fallback when the assets are not installed.
8. **Dev tools.** `?capture` (one sim step per frame), `?skip=N` (fast-forward), viewer `&variant=lo|md|hi|cmp&clip=run`.

## Consequences
- Downloads: lo characters ~12 MB, md ~40 MB, hi ~97 MB, environment ~200 MB at 2K. Before a public deploy, move md/hi and 2K textures to KTX2 (Basis).
- Mixamo sources carry no PBR data, so High/Ultra use normal-mapped Blinn-Phong rather than a metal/roughness material.
- Desktop 60 FPS at High must be confirmed on real hardware (cloud container has no GPU).
