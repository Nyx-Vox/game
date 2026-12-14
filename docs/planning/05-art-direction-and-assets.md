# 05 — Art Direction and Asset Production

**BREAKLINE · v0.1.0 · Proposed**  
Defines artistic quality and asset pipeline. Technical budgets are hypotheses pending prototype measurements (07/10). No assets have been bought, generated or licensed by preparing this document.

> **ADR-0010 amendment (14 Dec 2026, founder directive).** Founder visual reference pack (14 Dec): bright cool daylight, pale concrete street, blue uniform with olive gear, grey civilian zombies with red hit flash, short cream-gold tracers, giant boss, blue +N gates. Original art only. Camera is fixed portrait (squad in the lower fifth, horde in the upper two-thirds). Soldiers: standing fire at rest, side-step while firing. Target 8/10 graphics and shooting; successful builds, FPS and tests are not evidence of visual quality.

## 1. Visual identity

Realistic-stylized post-apocalyptic action, clean readable silhouettes and polished lighting, not photorealistic gore. Aim for convincing materials, natural poses, strong animation and clear combat feedback like a premium mobile game. Avoid generic neon UI, exaggerated toy proportions, excessive lens flare or clutter. Color palette: slate/steel (#263442, #526272), concrete (#B2ADA0), hazard amber (#EAA63C), rescue teal (#42B8AD), enemy crimson accents (#B84C50). Do not encode meaning by color alone: +/× positive, −/÷ risk signs with distinct shapes and white contrasting text. Gate lane material must remain transparent enough to show threats. Black/white text contrast measured in 06/10. Public logo, name, badges and typographic system subject to original design and clearance.

Camera framing: character squad occupies lower third; enemies approach from upper two-thirds; distant environment communicates motion. Keep foreground floor neutral; traffic markings and guide lines orient the player. Avoid heavy fog hiding attack telegraphs. Boss may dominate upper third but cannot obscure gates, HUD or squad. Use physical-based material maps where justified; bake indirect illumination where possible, one key directional light, soft ambient fill, low-tier blob shadows. Do not assume WebGPU available. No graphic dismemberment, blood spray or real-world national/military markings; fictional emblems.

## 2. Production inventory and acceptance

| Asset group | Count / variants | Delivery |
|---|---|---|
| Squad | 1 base rig, 3 original visual variants | GLB, shared skeleton and atlas, idle/run/fire/hit/death |
| Regular enemies | E1–E8; shared humanoid rigs where suitable | GLB, distinct silhouette and movement, idle/run/attack/hit/death |
| Bosses | B1–B5, five distinct silhouettes | GLB, walk, telegraph, strike, hit, defeat; shared animation where suitable |
| Weapons | W01–W15 | GLB held model + optimized store icon, consistent weapon sockets |
| Gates | Six templates using shared mesh and dynamic sign text | Reusable mesh/material, triggered/idle effects |
| Hazards | Barricade, debris variants | Collision metadata from 03, visual outline matches damage band |
| Worlds | A/B/C modular kit: 5–8 tile variants each; ≥8 reusable props/world | GLB per tile/prop group, collision-free decorations |
| Effects | Muzzle flashes, tracers, hit sparks, dust, smoke, telegraph, victory | Pooled particles/decals; low-tier replacements |
| Audio | 6 reusable firing layers, 8 enemy cues, 5 boss alerts, UI, gates, 3 ambience loops, menu music | compressed web audio + source; individual volume normalization |
| UI | Icons for 15 weapons, 30 level tiles, status icons, tutorial glyphs | SVG/PNG/WebP, accessible labels, original art |

Prioritize one playable vertical slice L01 (A, W01, E1/E2, G1) plus L06 boss B1. Only then order rest. Use licensed commercial third-party base meshes when efficient, transform through original palette and visual design within license. Budget estimate: $0–$300 proof of concept (free/licensed or small asset pack) and $300–$2,000+ production assets depending on quality, customization and rights; approval per purchase, not guaranteed quotes. Custom characters/animation can substantially exceed this. Never import game files from reference game, scrape art, use preview images as runtime assets or distribute restricted source files.

## 3. Character and animation specification

Player soldier: compact fictional protective uniform, dark neutral clothing, subtle bright shoulder patch to distinguish from enemies; clean silhouette. Maintain standardized humanoid skeleton (pelvis root, spine, head, upper/lower limbs, weapon-hand socket `weapon_r`, optional left hand IK target). Forward convention agreed in importer; ground root Y=0, unit meters, pivot at feet. Bake motion in place; authoritative movement comes from simulation. Soldier loops idle 1–2s, run 0.6–1.0s, firing upper-body overlay or alternate run-fire cycle, hit ≤0.25s, defeat ≤1s; no animation event governs damage. Weapon muzzle socket consistent, attachment offsets per asset. Tracers originate visually at muzzle and end near target from sim event.

Regular enemies differ by proportions and locomotion: walker upright sluggish; runner lean; brute broad; armored heavy plating; crawler low silhouette; spitter distinct raised head/telegraph; berserker energetic motion; mutant bulky abnormal fictional anatomy. Colors subdued with contrast from player. Bosses: B1 massive blocker, B2 toxic-themed spitter (no graphic detail), B3 plated, B4 summoner, B5 towering hybrid; readable telegraph animation before strike. Boss defeat fade/dissolve or collapse without gore. Animation transitions no abrupt T-pose; reset pooling state. Distant characters use cheaper animation update frequency or baked VAT/instanced technique after compatibility tests; preserve visible enemy count, silhouettes and deterministic interactions. No per-frame allocation of skeletons.

## 4. Geometry and texture budgets

Initial hard targets below for low tier, adjust through measured 10. Triangle counts refer to visible LODs, not source art. Total low-tier frame ≤180k visible triangles and ≤120 draw calls p95; high-tier ≤450k triangles and ≤220 draw calls p95, subject to device evidence. For crowd stress 120 regulars + 24 soldiers + boss + environment, low-tier approximate allocation 120×650+24×1000+boss 6000+environment 45k+weapon/effects 20k =173k. Use shared materials/atlas; verify animated instances compatibility rather than assuming thin instances support all skinned models. If budget fails, reduce LOD geometry/decoration, batch and bake animation; do not reduce simulation enemies by device tier.

| Asset | Source / high LOD target tris | Low LOD target tris | Texture |
|---|---:|---:|---|
| Soldier | 5k–10k | ≤1000 | shared 1024 atlas (high 2048) |
| Regular enemy | 3k–8k | ≤650 | shared 1024 atlases per compatible family |
| Boss | 10k–20k | ≤6000 | 1024/2048, no separate unnecessary maps |
| Held weapon | 1k–3k | ≤300 | shared atlas; higher store icon separate |
| World tiles/props | ≤10k per visible module | combined visible ≤45k | tiled 512/1024 textures |

Use glTF 2.0 GLB with validated mesh compression (meshopt or Draco, choose measured option) and GPU texture compression KTX2/Basis where decoder supported; fallback texture format tested. Limit material count, alpha blending, dynamic lights and shadows. Reuse static geometry, cull beyond camera, pool effects. Low: no post-process except approved tone mapping, blob shadows, ≤32 active pooled flash/tracer effects where combined tracer still communicates fire. Medium: limited shadows, ≤64 effects, moderate render scale. High: dynamic shadow map and subtle effects, no motion blur default. Adaptive rendering changes not affect gameplay. Use reduced-motion mode: disable shake, flashes scaled down, no rapid strobe; visual warning still visible.

## 5. Audio and feedback

Browser audio unlocked after explicit Play gesture; muted until user interaction. Music/FX independent settings saved locally. Mix target consistent perceived loudness; peak clamp, limit concurrent voices to 16 low/24 medium/32 high. Firing events aggregate by frame or squad size to avoid hundreds of overlapping samples. Gate cue positive/risk distinct; boss telegraph audible but never audio-only; defeat/victory short, no pressure or false urgency. Audio pauses on tab hidden and explicit pause. No licensed soundtrack without worldwide web distribution and game sync rights. Audio fallback to alternate compatible codecs when required, never block game if audio decoding fails.

## 6. Asset acquisition, validation and delivery

1. Create mood board using legally viewable references; record source, no runtime distribution.
2. Inventory procurement candidates with cost, exact license terms, creator, purchase date, allowable derivatives, redistribution constraints, attribution, proof location. Reviewer flags AI-generated provenance or uncertain rights; reject if rights cannot be established.
3. Work in Blender with normalized units, applied transforms, UVs, LODs, animation clip names and sockets. Preserve editable sources privately; export runtime derivatives only.
4. Run automated glTF validation and manifest checks: triangle counts, materials, texture sizes, file size, clip/socket names, bounds, duplicate paths, SHA-256. Review alpha, normals, skinning, animation and shader fallback in Babylon scene.
5. Generate versioned asset bundle manifest `bundleId, version, fileKey, bytes, sha256, type, lod, licenseRecordId`. Immutable filenames with content hashes; store in R2 dedicated public runtime bucket/custom domain, not private originals. CI rejects source files or absent licenses. Preview-only placeholder flags prohibited in production.
6. Load shared essentials first, current world then optional audio/cosmetics; next level prefetch idle and only within network/data budget. Show actual byte progress, recover from corrupt/missing file, no silent blank scene. Browser cache uses immutable assets, versioned manifest, old version kept for active runs. 10 owns limits.

Suggested directory: `art/source-private/` outside public repo, `assets/manifests/`, `assets/licenses/` (proof may be private), `assets/runtime/world-a/`, `characters/`, `weapons/`, `fx/`, `audio/`. Runtime public objects cannot guarantee asset secrecy; choose licenses permitting web delivery. Do not include keys or raw receipts with personal data in manifest.

## 7. Review deliverables and gates

Art direction board with palette, silhouettes, HUD mockups, world thumbnails; L01 scene screenshots and short actual gameplay recording at low and medium; asset manifest + license report; budget profiler trace on physical devices; boss telegraph tests; full catalog thumbnails; world consistency review. A/B screenshot baseline across WebGL2/WebGPU if available. Acceptance: all assets original/licensed; no reference-game marks; loading within 10 budgets; every enemy readable, every gate visible ≥1.5s, attack telegraphs accessible; no obvious clipping/T-pose, wrong weapon sockets or missing textures; no graphics tier changes sim; low-tier FPS passes. Founder signs look before bulk production. Babylon optimization reference: https://doc.babylonjs.com/features/featuresDeepDive/scene/optimize_your_scene/ .
