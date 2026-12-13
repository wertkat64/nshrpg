import {
  CAP_OPTIONS,
  CAP_THRESHOLDS,
  MAX_TOTAL_HALF,
  MIN_TOTAL_HALF,
  RANK_DEFINITIONS,
  STAT_CAP_45_HALF,
  STAT_CAP_50_HALF,
  type CapOption,
  type RankDefinition,
} from './constants/ranks';
import { STAT_KEYS } from './constants/stats';
import { formatTotalPoints, fromHalfPoints } from './halfPoints';
import type {
  HighStatCounts,
  RankInfo,
  RankRuleSummaryCode,
  StatsHalfMap,
  ValidationIssue,
} from './types';

function findRankDefinition(totalHalf: number): RankDefinition {
  const first = RANK_DEFINITIONS[0];
  const last = RANK_DEFINITIONS[RANK_DEFINITIONS.length - 1];
  if (!first || !last) throw new Error('RANK_DEFINITIONS must not be empty');
  if (totalHalf < first.minHalf) return first;
  if (totalHalf > last.maxHalf) return last;
  return RANK_DEFINITIONS.find((r) => totalHalf >= r.minHalf && totalHalf <= r.maxHalf) ?? last;
}

export function resolveRank(totalHalf: number): RankInfo {
  const def = findRankDefinition(totalHalf);
  const ruleSummaryCode: RankRuleSummaryCode =
    def.code === 'B' && totalHalf >= CAP_THRESHOLDS.RANK_B_HIGH_MIN_HALF
      ? 'RANK_B_HIGH'
      : def.ruleSummaryCode;
  return {
    code: def.code,
    minHalf: def.minHalf,
    maxHalf: def.maxHalf,
    minDisplay: fromHalfPoints(def.minHalf),
    maxDisplay: fromHalfPoints(def.maxHalf),
    promotionAt: def.promotionAt,
    promotionMarker: def.promotionMarker,
    ruleSummaryCode,
  };
}

export function countHighStats(statsHalf: StatsHalfMap): HighStatCounts {
  const statsAt45 = STAT_KEYS.filter((k) => statsHalf[k] === STAT_CAP_45_HALF);
  const statsAt50 = STAT_KEYS.filter((k) => statsHalf[k] === STAT_CAP_50_HALF);
  return { at45: statsAt45.length, at50: statsAt50.length, statsAt45, statsAt50 };
}

function satisfiesAny(options: readonly CapOption[], at45: number, at50: number): boolean {
  return options.some((o) => at45 <= o.max45 && at50 <= o.max50);
}

type CapTier =
  | { readonly code: 'CAP_UNDER_RANK_B'; readonly options: readonly CapOption[] }
  | {
      readonly code: 'CAP_RANK_B_LOW' | 'CAP_RANK_B_HIGH' | 'CAP_RANK_A';
      readonly options: readonly CapOption[];
    };

function capTierFor(totalHalf: number): CapTier | null {
  if (totalHalf < CAP_THRESHOLDS.RANK_B_MIN_HALF) {
    return { code: 'CAP_UNDER_RANK_B', options: CAP_OPTIONS.UNDER_RANK_B };
  }
  if (totalHalf < CAP_THRESHOLDS.RANK_B_HIGH_MIN_HALF) {
    return { code: 'CAP_RANK_B_LOW', options: CAP_OPTIONS.RANK_B_LOW };
  }
  if (totalHalf < CAP_THRESHOLDS.RANK_A_MIN_HALF) {
    return { code: 'CAP_RANK_B_HIGH', options: CAP_OPTIONS.RANK_B_HIGH };
  }
  if (totalHalf < CAP_THRESHOLDS.RANK_S_MIN_HALF) {
    return { code: 'CAP_RANK_A', options: CAP_OPTIONS.RANK_A };
  }
  return null; // Rank S and above: free assignment up to 5.0
}

/**
 * Validates total bounds and per-rank 4.5 / 5.0 caps.
 * Expects every stat to already be a valid half-point integer in [1, 10].
 */
export function validateRankRestrictions(
  statsHalf: StatsHalfMap,
  totalHalf: number,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const total = fromHalfPoints(totalHalf);

  if (totalHalf < MIN_TOTAL_HALF) {
    const pointsToMin = fromHalfPoints(MIN_TOTAL_HALF - totalHalf);
    issues.push({
      code: 'TOTAL_BELOW_MIN',
      severity: 'error',
      params: {
        total: formatTotalPoints(total),
        pointsToMin: formatTotalPoints(pointsToMin),
      },
    });
  }

  if (totalHalf > MAX_TOTAL_HALF) {
    const pointsOverMax = fromHalfPoints(totalHalf - MAX_TOTAL_HALF);
    issues.push({
      code: 'TOTAL_ABOVE_MAX',
      severity: 'error',
      params: {
        total: formatTotalPoints(total),
        pointsOverMax: formatTotalPoints(pointsOverMax),
      },
    });
  }

  const tier = capTierFor(totalHalf);
  if (tier) {
    const { at45, at50, statsAt45, statsAt50 } = countHighStats(statsHalf);
    if (!satisfiesAny(tier.options, at45, at50)) {
      const statKeys = [...statsAt45, ...statsAt50];
      if (tier.code === 'CAP_UNDER_RANK_B') {
        issues.push({
          code: 'CAP_UNDER_RANK_B',
          severity: 'error',
          statKeys,
        });
      } else {
        issues.push({
          code: tier.code,
          severity: 'error',
          statKeys,
          params: { at45, at50 },
        });
      }
    }
  }

  return issues;
}
