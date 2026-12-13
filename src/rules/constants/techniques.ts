import type {
  TechniqueCategory,
  TechniqueEffectType,
  TechniqueRank,
} from '../characterTypes';

/** Official NSHRPG multiplier converting 0.5–5.0 STAT scale to 50–500 combat scale. */
export const STAT_FORMULA_MULTIPLIER = 100;

export const MAX_FORMULA_LENGTH = 200;
export const MAX_FORMULA_DEPTH = 16;
export const MAX_TECHNIQUES_PER_CHARACTER = 100;

export const TECHNIQUE_CATEGORIES: readonly TechniqueCategory[] = [
  'NINJUTSU',
  'TAIJUTSU',
  'GENJUTSU',
  'WEAPONS',
  'PASSIVE',
  'OTHER',
];

export const TECHNIQUE_RANKS: readonly TechniqueRank[] = [
  'E',
  'D',
  'C',
  'B',
  'A',
  'S',
  'SPECIAL',
];

export const TECHNIQUE_EFFECT_TYPES: readonly TechniqueEffectType[] = [
  'DAMAGE',
  'DEFENSE',
  'UTILITY',
];

export const DEFAULT_TECHNIQUE_CATEGORY: TechniqueCategory = 'OTHER';
export const DEFAULT_TECHNIQUE_RANK: TechniqueRank = 'D';
export const DEFAULT_TECHNIQUE_EFFECT_TYPE: TechniqueEffectType = 'UTILITY';
