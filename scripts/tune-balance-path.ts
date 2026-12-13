import type { WeaponId } from "../packages/sim/src/index";
/** Free path: earned-coin purchases as they unlock (04 §3, with W15 repriced to 1,850 coins). */
export const FREE_PATH: Array<[number, WeaponId]> = [[1, "W01"], [3, "W03"], [5, "W05"], [11, "W08"], [15, "W10"], [21, "W13"], [27, "W15"]];
export const freeWeaponAt = (n: number): WeaponId => FREE_PATH.filter(([l]) => l <= n).pop()![1];
