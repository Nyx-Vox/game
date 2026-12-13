# ADR-0004: Vite for the spike, Next.js deferred

Status: Accepted for spike · 2026-12-13

07 ADR-003 proposes Next.js App Router. The spike has no server, accounts or routing, so it uses Vite + TypeScript + Babylon.js 9.39.0 (pinned). The workspace already follows 07's layout (`packages/sim` with no DOM/engine imports), so the sim drops into a Next.js `apps/web` unchanged at G5. Babylon is imported from the package root for now: the built bundle is ~7.3 MB raw / ~1.6 MB gzip, inside 10's 8 MiB first-playable budget; switching to deep imports should shrink it before G3.
