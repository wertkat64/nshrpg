import { STAT_KEYS, type StatsHalfMap } from '../../src/rules';

/**
 * Builds a half-point stats map with exactly `at45` stats at 4.5, `at50` stats at 5.0,
 * and remaining stats in [0.5, 4.0] summing to `totalHalf`.
 */
export function buildStatsHalf(at45: number, at50: number, totalHalf: number): StatsHalfMap {
  const result = {} as StatsHalfMap;
  const rest = STAT_KEYS.slice(at45 + at50);
  STAT_KEYS.slice(0, at45).forEach((k) => (result[k] = 9));
  STAT_KEYS.slice(at45, at45 + at50).forEach((k) => (result[k] = 10));
  let remaining = totalHalf - at45 * 9 - at50 * 10 - rest.length;
  for (const k of rest) {
    const extra = Math.min(7, Math.max(0, remaining));
    result[k] = 1 + extra;
    remaining -= extra;
  }
  if (remaining !== 0) {
    throw new Error(`Infeasible build: at45=${at45} at50=${at50} totalHalf=${totalHalf}`);
  }
  return result;
}

export function sumHalf(statsHalf: StatsHalfMap): number {
  return STAT_KEYS.reduce((s, k) => s + statsHalf[k], 0);
}
