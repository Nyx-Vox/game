# ADR-0003: Crowd rendering via baked vertex animation + thin instances

Status: Proposed, pending physical-device numbers · 2026-12-13

## Context
05/10 require 120 regulars + 24 soldiers + a boss within ~120 draw calls on low-tier phones, with identical sim counts on every tier. One skeleton per character would cost a draw call and CPU skinning per character.

## Decision
Each character type is one skinned mesh whose bone animation is baked into a texture (Babylon `VertexAnimationBaker` + `BakedVertexAnimationManager`) and drawn as thin instances with a per-instance animation-range attribute. Result: one draw call per character type (10 total for 8 enemies, soldiers, boss), regardless of count.

## Evidence so far
Stress scene (24 soldiers, 119-120 regulars, boss): 17-18 draw calls, ~56k triangles at low detail, 0.3-0.4 ms sim per tick. On a CPU-only SwiftShader renderer it still ran ~43 FPS. Real phones still needed (G1 exit criterion).

## Risks
Real GLB characters need a shared skeleton per family and baked clips; texture size grows with bones x frames. Per-instance tinting (hit flashes) needs an extra instanced attribute.
