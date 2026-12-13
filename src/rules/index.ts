export type {
  CalculationResult,
  DerivedAttributes,
  HighStatCounts,
  RankCode,
  RankInfo,
  RankRuleSummaryCode,
  SpecialEffects,
  StatKey,
  StatsHalfMap,
  StatsMap,
  ValidationIssue,
  ValidationIssueCode,
} from './types';

export type {
  CatalogTechniqueRef,
  CatalogTechniqueSummary,
  Character,
  CharacterDraft,
  CharacterProfile,
  CharacterTechnique,
  CustomTechnique,
  FormulaErrorCode,
  FormulaEvaluationResult,
  MarkdownCatalogResolver,
  MarkdownError,
  MarkdownLabels,
  MarkdownParseResult,
  MarkdownWarning,
  Technique,
  TechniqueCategory,
  TechniqueEffectType,
  TechniqueRank,
} from './characterTypes';

export { createEmptyCharacterDraft, isCatalogTechniqueRef } from './characterTypes';

export {
  HALF_POINT_MULTIPLIER,
  INITIAL_STATS,
  MAX_STAT_HALF,
  MAX_STAT_VALUE,
  MIN_STAT_HALF,
  MIN_STAT_VALUE,
  STAT_KEYS,
  STEP_STAT_HALF,
  STEP_STAT_VALUE,
} from './constants/stats';

export {
  MAX_TOTAL_HALF,
  MAX_TOTAL_VALUE,
  MIN_TOTAL_HALF,
  MIN_TOTAL_VALUE,
  RANK_DEFINITIONS,
} from './constants/ranks';

export {
  DEFAULT_TECHNIQUE_CATEGORY,
  DEFAULT_TECHNIQUE_EFFECT_TYPE,
  DEFAULT_TECHNIQUE_RANK,
  MAX_FORMULA_DEPTH,
  MAX_FORMULA_LENGTH,
  MAX_TECHNIQUES_PER_CHARACTER,
  STAT_FORMULA_MULTIPLIER,
  TECHNIQUE_CATEGORIES,
  TECHNIQUE_EFFECT_TYPES,
  TECHNIQUE_RANKS,
} from './constants/techniques';

export { MAX_MARKDOWN_LENGTH } from './constants/markdown';

export {
  clampHalfPoints,
  formatStatValue,
  formatTotalPoints,
  fromHalfPoints,
  isValidStatValue,
  stepStatValue,
  toHalfPoints,
} from './halfPoints';

export { countHighStats, resolveRank, validateRankRestrictions } from './rank';
export { calculateDerivedAttributes, calculateSpecialEffects } from './derived';
export { calculateCharacterStats } from './calculator';
export { evaluateTechniqueFormula, formatFormulaValue } from './formula';
export { characterToMarkdown, parseCharacterMarkdown } from './markdown';
