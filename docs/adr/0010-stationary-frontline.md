# ADR-0010: Stationary frontline defence

Status: Accepted by founder directive (14 Dec 2026, "Fundamental Gameplay Architecture Correction and Visual Quality Overhaul"). Overrides the runner model in 02, 03 and ADR-0006/0008 where they conflict. SIM_VERSION 0.5.0. Values are provisional until human playtests.

## Context
The squad advanced up the road like a runner. The founder's design is a stationary frontline: the squad holds a fixed line and only moves left and right; zombies, gates, barricades and the boss come to it. The founder rated graphics 2/10 and shooting 3/10 and asked for one polished level first.

## Decision
1. **Fixed line.** The front row stands at z = 0 (`FRONT_Z`). Input moves the formation anchor on X only (600 cm/s, clamped to +-330 cm). Soldiers never travel forward.
2. **Timeline.** `progress` advances at 350 cm/s (`ASSAULT_RATE`) and schedules content by its authored z. Gates and barricades are physical objects at `itemZ = (z - progress) x 400 / 350`: they appear about 36 m out and roll toward the line at 4 m/s.
3. **Gates** apply once, to the whole squad, when they reach the line. The anchor picks the lane (x < 0 left, otherwise right). Example: 8 +10 = 18, x2 = 36, -6 = 30, /2 = 15. Squad cap 48.
4. **Barricades** are AABBs (`xMin..xMax`, depth 70 cm). Every soldier whose body (radius 22 cm) overlaps the footprint as it crosses the line is eliminated, and only those: 8 soldiers with 5 inside the footprint leaves 3; a dodged barricade costs nothing. Formation slots are frozen while a barricade crosses the squad and compacted after it has passed, so a hit never shuffles soldiers into or out of the footprint.
5. **Soldiers** are individuals: own slot, body radius and 100 HP. Formation grows wide first (up to 9 columns, 50 x 46 cm spacing). Recruits arrive from 3.2 m behind the line and walk into their slots.
6. **Zombies** spawn 34-38 m out across the full width and walk their own lanes (ADR-0008). A zombie latches onto one soldier on contact and bites only that soldier, on its own interval.
7. **Breach.** A zombie that gets 4 m behind the line is a breach (big types E3/E4/E8 count 2). 12 breach points lose the level (`LINE_BREACHED`); the dev panel can change or disable the limit.
8. **Final.** When the timeline ends the last-stand wave (capped at 160 zombies) or the boss arrives. The 90 s final clock only runs once nothing waits to enter. Win = final cleared. Losses: squad defeated, line breached, final timeout, 240 s hard cap.
9. **Fire.** Every soldier auto-fires on its weapon interval, also while strafing. With no target the round goes up the street harmlessly.
10. **Score/stars.** Score = 10 x kills + 500 x bosses + 20 x survivors + 25 x unused breach points. Stars: win; >= 8 survivors; breaches x 4 <= limit.

## Balance (v3 retune for the frontline)
`pnpm balance:tune3`: HP follows 100 + 6% per level; the horde size carries difficulty (density floor rising per level, never shrinking). A good bot must win, keep a target share of the squad and stay inside a breach budget (1 point at L01 rising to 5). Boss levels can lower the boss's HP separately (`boss` knob). Result: free path 30/30, one weapon behind 26/30, W01 only 6/30. L08-L10 sit at 60% HP with a large horde because the floor binds; human playtests decide.

## Performance
Zombies far beyond the squad skip the nearest-soldier search (their movement cannot depend on it), and nearest-soldier for zombies ahead of the line walks soldiers front to back with an exact early exit. Validator p95: stress 127 ms, L30 132 ms (budget 150 ms).

## Rendering (look pass)
Fixed portrait camera (y 22 m, 8 m behind the line, looking 12 m up the street, 34 degree FOV), daylight grade, blue +N / red -N gate banners, striped barricade blocks, red hit flash on zombies, short warm teardrop tracers, side-step clips built from the existing rifle clips (legs turned 90 degrees, torso held on the standing fire pose).

## Tests
GD-T08 covers acceptance tests 1-14: fixed line, approach, gate arithmetic and single application, partial barricade hit (8 -> 3) and dodge (0), targeted contact damage, fire rate per soldier, breach loss, fire while strafing, dev gates/barricades.
