import type { RankCode, RankRuleSummaryCode } from '../types';

/** Totals in integer half-points (value * 2). */
export const MIN_TOTAL_HALF = 30; // 15.0 — Rank D minimum
export const MAX_TOTAL_HALF = 71; // 35.5 — Rank S maximum
export const MIN_TOTAL_VALUE = MIN_TOTAL_HALF / 2;
export const MAX_TOTAL_VALUE = MAX_TOTAL_HALF / 2;

/** Stat half-point values that count toward rank caps. */
export const STAT_CAP_45_HALF = 9; // 4.5
export const STAT_CAP_50_HALF = 10; // 5.0

export const CAP_THRESHOLDS = {
  RANK_B_MIN_HALF: 40, // 20.0
  RANK_B_HIGH_MIN_HALF: 48, // 24.0
  RANK_A_MIN_HALF: 52, // 26.0
  RANK_S_MIN_HALF: 62, // 31.0
} as const;

/** A cap option is satisfied when at45 <= max45 AND at50 <= max50. A tier is valid if ANY option holds. */
export interface CapOption {
  readonly max45: number;
  readonly max50: number;
}

export const CAP_OPTIONS = {
  UNDER_RANK_B: [{ max45: 0, max50: 0 }],
  RANK_B_LOW: [
    { max45: 2, max50: 0 },
    { max45: 0, max50: 1 },
  ],
  RANK_B_HIGH: [{ max45: 2, max50: 1 }],
  RANK_A: [
    { max45: 4, max50: 1 },
    { max45: 2, max50: 2 },
  ],
} as const satisfies Record<string, readonly CapOption[]>;

export interface RankDefinition {
  readonly code: RankCode;
  readonly minHalf: number;
  readonly maxHalf: number;
  readonly promotionAt: number | null;
  readonly promotionMarker: string | null;
  readonly ruleSummaryCode: RankRuleSummaryCode;
}

/** Highest possible total for 8 stats at 5.0 (40.0). */
export const MAX_POSSIBLE_TOTAL_HALF = 80;

/** Contiguous, gap-free rank table ordered by minHalf. */
export const RANK_DEFINITIONS: readonly RankDefinition[] = [
  {
    code: 'INCOMPLETE',
    minHalf: 0,
    maxHalf: MIN_TOTAL_HALF - 1,
    promotionAt: null,
    promotionMarker: null,
    ruleSummaryCode: 'INCOMPLETE',
  },
  {
    code: 'D',
    minHalf: MIN_TOTAL_HALF,
    maxHalf: 31,
    promotionAt: null,
    promotionMarker: null,
    ruleSummaryCode: 'UNDER_RANK_B',
  },
  {
    code: 'C',
    minHalf: 32,
    maxHalf: CAP_THRESHOLDS.RANK_B_MIN_HALF - 1,
    promotionAt: null,
    promotionMarker: null,
    ruleSummaryCode: 'UNDER_RANK_B',
  },
  {
    code: 'B',
    minHalf: CAP_THRESHOLDS.RANK_B_MIN_HALF,
    maxHalf: CAP_THRESHOLDS.RANK_A_MIN_HALF - 1,
    promotionAt: 20,
    promotionMarker: '20*',
    ruleSummaryCode: 'RANK_B_LOW',
  },
  {
    code: 'A',
    minHalf: CAP_THRESHOLDS.RANK_A_MIN_HALF,
    maxHalf: CAP_THRESHOLDS.RANK_S_MIN_HALF - 1,
    promotionAt: 26,
    promotionMarker: '26*',
    ruleSummaryCode: 'RANK_A',
  },
  {
    code: 'S',
    minHalf: CAP_THRESHOLDS.RANK_S_MIN_HALF,
    maxHalf: MAX_TOTAL_HALF,
    promotionAt: 31,
    promotionMarker: '31*',
    ruleSummaryCode: 'RANK_S',
  },
  {
    code: 'OVER_LIMIT',
    minHalf: MAX_TOTAL_HALF + 1,
    maxHalf: MAX_POSSIBLE_TOTAL_HALF,
    promotionAt: null,
    promotionMarker: null,
    ruleSummaryCode: 'OVER_LIMIT',
  },
];
