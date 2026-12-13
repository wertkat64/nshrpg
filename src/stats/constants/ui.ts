import type { RankCode, StatKey, ValidationIssueCode } from '../../rules';

/** Ranks shown in the progression scale, in ascending order. */
export const RANK_SCALE_CODES: readonly RankCode[] = ['D', 'C', 'B', 'A', 'S'];

export const TEST_IDS = {
  statRow: (key: StatKey) => `stat-row-${key}`,
  statDec: (key: StatKey) => `stat-dec-${key}`,
  statSlider: (key: StatKey) => `stat-slider-${key}`,
  statInc: (key: StatKey) => `stat-inc-${key}`,
  statValue: (key: StatKey) => `stat-value-${key}`,
  totalPoints: 'total-points',
  totalStatus: 'total-status',
  rankBadge: 'rank-badge',
  promotionNotice: 'promotion-notice',
  rankScale: 'rank-scale',
  rankTier: (code: RankCode) => `rank-tier-${code}`,
  resetButton: 'reset-stats-btn',
  validationPanel: 'validation-panel',
  validationValid: 'validation-valid',
  validationErrors: 'validation-errors',
  validationIssue: (code: ValidationIssueCode) => `validation-issue-${code}`,
  rankRuleSummary: 'rank-rule-summary',
  derivedVit: 'derived-vit',
  derivedCh: 'derived-ch',
  derivedSpeed: 'derived-speed',
  derivedRes: 'derived-res',
  derivedRef: 'derived-ref',
  derivedPer: 'derived-per',
  specialIntItems: 'special-int-items',
  specialFueSlots: 'special-fue-slots',
  specialSmSeals: 'special-sm-seals',
} as const;
