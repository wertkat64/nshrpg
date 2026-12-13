import { MAX_TOTAL_HALF, MIN_TOTAL_HALF } from './constants/ranks';
import { MIN_STAT_HALF, STAT_KEYS } from './constants/stats';
import { calculateDerivedAttributes, calculateSpecialEffects } from './derived';
import { clampHalfPoints, fromHalfPoints, isValidStatValue, toHalfPoints } from './halfPoints';
import { countHighStats, resolveRank, validateRankRestrictions } from './rank';
import type { CalculationResult, StatsHalfMap, StatsMap, ValidationIssue } from './types';

/**
 * Main domain entry point. Pure and synchronous.
 * Invalid stats emit STAT_INVALID and are clamped (non-finite -> 0.5) only to keep
 * derived values safe; the result is then marked invalid.
 */
export function calculateCharacterStats(stats: StatsMap): CalculationResult {
  const statIssues: ValidationIssue[] = [];
  const statsHalf = {} as StatsHalfMap;

  for (const key of STAT_KEYS) {
    const value = stats[key];
    if (isValidStatValue(value)) {
      statsHalf[key] = toHalfPoints(value);
    } else {
      statIssues.push({
        code: 'STAT_INVALID',
        severity: 'error',
        statKeys: [key],
        params: { statKey: key },
      });
      statsHalf[key] = Number.isFinite(value)
        ? clampHalfPoints(toHalfPoints(value))
        : MIN_STAT_HALF;
    }
  }

  const totalHalf = STAT_KEYS.reduce((sum, key) => sum + statsHalf[key], 0);
  const total = fromHalfPoints(totalHalf);
  const issues = [...statIssues, ...validateRankRestrictions(statsHalf, totalHalf)];

  return {
    stats: { ...stats },
    total,
    totalHalf,
    pointsToMin: fromHalfPoints(Math.max(0, MIN_TOTAL_HALF - totalHalf)),
    pointsOverMax: fromHalfPoints(Math.max(0, totalHalf - MAX_TOTAL_HALF)),
    rank: resolveRank(totalHalf),
    highStatCounts: countHighStats(statsHalf),
    isValid: issues.length === 0,
    issues,
    derived: calculateDerivedAttributes(statsHalf),
    specialEffects: calculateSpecialEffects(statsHalf),
  };
}
