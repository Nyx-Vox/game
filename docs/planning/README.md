# BREAKLINE — Developer planning pack

**Version:** 0.1.0 · 13 December 2026 · Proposed, not approved

BREAKLINE is a temporary internal codename, not a trademark-cleared public brand. This folder contains twelve coordinated Markdown documents for an original browser-based 3D zombie crowd shooter. Read this index first. All proposed figures, gameplay balance and device targets need founder approval and implementation validation.

## Documents

| ID | Document |
|---|---|
| 01 | [Game Concept Document (GCD)](01-game-concept.md) |
| 02 | [Game Design Document (GDD)](02-game-design.md) |
| 03 | [Level and World Design Document (LDD)](03-level-and-world-design.md) |
| 04 | [Game Economy and Monetisation](04-economy-and-monetisation.md) |
| 05 | [Art Direction and Asset Production](05-art-direction-and-assets.md) |
| 06 | [UI/UX and Player Journey](06-ui-ux-and-player-journey.md) |
| 07 | [Technical Design Document (TDD)](07-technical-design.md) |
| 08 | [Backend, Database and Administration](08-backend-database-admin.md) |
| 09 | [Security, Anti-Cheat and Compliance](09-security-anticheat-compliance.md) |
| 10 | [Performance, Testing and Quality Assurance](10-performance-testing-qa.md) |
| 11 | [Development Roadmap and Engineering Execution](11-development-roadmap-execution.md) |
| 12 | [Launch, Marketing and Live Operations](12-launch-marketing-live-operations.md) |

## Instruction for Claude Code

Read all twelve documents before implementation. Treat this as a proposed product and engineering baseline; do not interpret it as approval to write to GitHub, provision services, deploy, migrate databases, buy assets, or activate payments. First produce a concise G0 review identifying contradictions, risks, unanswered technical choices, and a task plan for WP-001 (document 11). Request the founder’s explicit scope approval for the local feasibility spike. After approval, execute the authorized local tasks continuously, report real evidence, and stop at protected gates. Do not create commerce or persistent backend systems before visual/gameplay feasibility has been established.

## Core design decisions

- Browser-native, single-player, original 3D art, portrait-first; WebGL2 baseline with optional WebGPU. Babylon.js and TypeScript; Next.js, Neon/Prisma, Vercel and R2 are proposed supporting stack.
- 30 campaign levels, three worlds, 15 weapons, eight regular enemy types, five bosses; 24-soldier and 120-regular-enemy caps. 30Hz deterministic simulation with server replay validation.
- Free guest L01–L03, authenticated saved progression, earned coins, optional direct permanent weapon purchases; fixed-loadout daily challenge. No loot boxes, trading, synchronous multiplayer, subscription or ads in MVP.
- Paystack candidate with conditional Apple Pay. No live payment or region launch until merchant, legal, privacy and age review and explicit founder approval.
- $100/month initial infrastructure planning target; cost worksheet $50–$135 illustrative range, not a quotation. Physical device benchmarks and replay CPU tests determine feasibility.

## Open founder decisions

1. Approve or amend scope, gameplay values, codename and public naming process.
2. Approve local-only G1 spike and device access; choose repository, domain, and procurement budget later.
3. Select identity provider, exact supported dependencies, hosting/DB regions and job runner after spike evidence.
4. Confirm final brand, entity, legal territories, age policy, pricing/currencies and merchant approval before any commercial launch.
5. Approve asset look and licensing, actual QA targets and release scope at the corresponding gates.

## Package validation

All 12 files present; approximately 21,208 whitespace-delimited words (including tables and technical identifiers). Structural checks confirmed 30 unique ordered levels, 15 unique ordered weapon IDs, eight regular enemy IDs, five bosses, five boss encounters, and 6,540 aggregate first-win coins. No game code, artwork, live payments, or infrastructure was implemented; no runtime test, gameplay balance simulation, merchant approval or device benchmark was performed. These checks validate document consistency only, not implementation feasibility.

Primary authorities: 02 mechanics; 03 content; 04 economy; 05 art; 06 UX; 07 technical; 08 persistence; 09 security; 10 QA; 11 gates; 12 operations. Resolve cross-document disagreements through an ADR and founder approval, not silent assumption. Official technical and payment sources are included in relevant documents.
