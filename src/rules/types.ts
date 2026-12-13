export type StatKey =
  | 'NIN'
  | 'TAI'
  | 'GEN'
  | 'INT'
  | 'FUE'
  | 'AGI'
  | 'SM'
  | 'ESTAMINA';

export type StatsMap = Record<StatKey, number>;
export type StatsHalfMap = Record<StatKey, number>;

export type RankCode = 'INCOMPLETE' | 'D' | 'C' | 'B' | 'A' | 'S' | 'OVER_LIMIT';

export type RankRuleSummaryCode =
  | 'INCOMPLETE'
  | 'UNDER_RANK_B'
  | 'RANK_B_LOW'
  | 'RANK_B_HIGH'
  | 'RANK_A'
  | 'RANK_S'
  | 'OVER_LIMIT';

export interface RankInfo {
  readonly code: RankCode;
  readonly minHalf: number;
  readonly maxHalf: number;
  readonly minDisplay: number;
  readonly maxDisplay: number;
  readonly promotionAt: number | null;
  readonly promotionMarker: string | null;
  readonly ruleSummaryCode: RankRuleSummaryCode;
}

export type ValidationIssueCode =
  | 'STAT_INVALID'
  | 'TOTAL_BELOW_MIN'
  | 'TOTAL_ABOVE_MAX'
  | 'CAP_UNDER_RANK_B'
  | 'CAP_RANK_B_LOW'
  | 'CAP_RANK_B_HIGH'
  | 'CAP_RANK_A';

export type ValidationIssue =
  | {
      readonly code: 'STAT_INVALID';
      readonly severity: 'error';
      readonly statKeys: readonly [StatKey];
      readonly params: { readonly statKey: StatKey };
    }
  | {
      readonly code: 'TOTAL_BELOW_MIN';
      readonly severity: 'error';
      readonly params: { readonly total: string; readonly pointsToMin: string };
    }
  | {
      readonly code: 'TOTAL_ABOVE_MAX';
      readonly severity: 'error';
      readonly params: { readonly total: string; readonly pointsOverMax: string };
    }
  | {
      readonly code: 'CAP_UNDER_RANK_B';
      readonly severity: 'error';
      readonly statKeys: readonly StatKey[];
    }
  | {
      readonly code: 'CAP_RANK_B_LOW' | 'CAP_RANK_B_HIGH' | 'CAP_RANK_A';
      readonly severity: 'error';
      readonly statKeys: readonly StatKey[];
      readonly params: { readonly at45: number; readonly at50: number };
    };

export interface HighStatCounts {
  readonly at45: number;
  readonly at50: number;
  readonly statsAt45: readonly StatKey[];
  readonly statsAt50: readonly StatKey[];
}

export interface DerivedAttributes {
  readonly vit: number;
  readonly ch: number;
  readonly speed: number;
  readonly resPercent: 0 | 10 | 20 | 25;
  readonly ref: 1 | 2 | 3;
  readonly per: 1 | 2 | 3;
}

export interface SpecialEffects {
  readonly supplementaryItems: number;
  readonly equipmentSlots: number;
  readonly oneHandedSeals: boolean;
}

export interface CalculationResult {
  readonly stats: StatsMap;
  readonly total: number;
  readonly totalHalf: number;
  readonly pointsToMin: number;
  readonly pointsOverMax: number;
  readonly rank: RankInfo;
  readonly highStatCounts: HighStatCounts;
  readonly isValid: boolean;
  readonly issues: readonly ValidationIssue[];
  readonly derived: DerivedAttributes;
  readonly specialEffects: SpecialEffects;
}
