import { INITIAL_STATS } from './constants/stats';
import type { StatKey, StatsMap } from './types';

export type TechniqueCategory =
  | 'NINJUTSU'
  | 'TAIJUTSU'
  | 'GENJUTSU'
  | 'WEAPONS'
  | 'PASSIVE'
  | 'OTHER';

export type TechniqueRank = 'E' | 'D' | 'C' | 'B' | 'A' | 'S' | 'SPECIAL';

export type TechniqueEffectType = 'DAMAGE' | 'DEFENSE' | 'UTILITY';

export interface CharacterProfile {
  readonly name: string;
  readonly village: string;
  readonly ninjaRank: string;
  readonly specialty: string;
}

export interface CustomTechnique {
  readonly kind: 'custom';
  readonly id: string;
  readonly name: string;
  readonly category: TechniqueCategory;
  readonly rank: TechniqueRank;
  readonly chakraCost: string;
  readonly effectType: TechniqueEffectType;
  readonly formula: string;
  readonly description: string;
}

export type Technique = CustomTechnique;

export interface CatalogTechniqueRef {
  readonly kind: 'catalog';
  readonly id: string;
  readonly catalogId: string;
  readonly cachedName: string;
}

export type CharacterTechnique = CustomTechnique | CatalogTechniqueRef;

export function isCatalogTechniqueRef(
  technique: CharacterTechnique,
): technique is CatalogTechniqueRef {
  return technique.kind === 'catalog';
}

/** Minimal catalog projection consumed by src/rules/markdown.ts without coupling rules -> catalog. */
export interface CatalogTechniqueSummary {
  readonly id: string;
  readonly name: string;
  readonly category: TechniqueCategory;
  readonly rank: TechniqueRank;
  readonly chakraCost: string;
  readonly effectType: TechniqueEffectType;
  readonly primaryFormula: string;
}

export interface MarkdownCatalogResolver {
  readonly getById: (id: string) => CatalogTechniqueSummary | undefined;
  readonly findByExactName?: (normalizedName: string) => CatalogTechniqueSummary | undefined;
}

export interface CharacterDraft {
  readonly id: string | null;
  readonly profile: CharacterProfile;
  readonly stats: StatsMap;
  readonly techniques: readonly CharacterTechnique[];
}

export interface Character {
  readonly id: string;
  readonly profile: CharacterProfile;
  readonly stats: StatsMap;
  readonly techniques: readonly CharacterTechnique[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export type FormulaErrorCode =
  | 'FORMULA_TOO_LONG'
  | 'MAX_DEPTH_EXCEEDED'
  | 'INVALID_CHARACTER'
  | 'INVALID_NUMBER'
  | 'UNKNOWN_STAT'
  | 'UNMATCHED_PAREN'
  | 'SYNTAX_ERROR'
  | 'DIVISION_BY_ZERO'
  | 'NON_FINITE_RESULT';

export type FormulaEvaluationResult =
  | {
      readonly status: 'empty';
      readonly value: null;
      readonly formattedValue: null;
      readonly errorCode: null;
      readonly token: null;
    }
  | {
      readonly status: 'ok';
      readonly value: number;
      readonly formattedValue: string;
      readonly errorCode: null;
      readonly token: null;
    }
  | {
      readonly status: 'error';
      readonly value: null;
      readonly formattedValue: null;
      readonly errorCode: FormulaErrorCode;
      readonly token: string | null;
    };

export type MarkdownError =
  | { readonly code: 'EMPTY_INPUT' }
  | { readonly code: 'INPUT_TOO_LARGE'; readonly params: { readonly maxLength: number } }
  | { readonly code: 'UNRECOGNIZED_FORMAT' };

export type MarkdownWarning =
  | {
      readonly code: 'STAT_INVALID_VALUE';
      readonly line: number;
      readonly params: { readonly statKey: StatKey; readonly rawValue: string };
    }
  | {
      readonly code: 'STAT_NON_NUMERIC';
      readonly line: number;
      readonly params: { readonly statKey: StatKey };
    }
  | {
      readonly code: 'STAT_OUT_OF_RANGE';
      readonly line: number;
      readonly params: {
        readonly statKey: StatKey;
        readonly rawValue: string;
        readonly adjustedValue: string;
      };
    }
  | {
      readonly code: 'STAT_DUPLICATE';
      readonly line: number;
      readonly params: { readonly statKey: StatKey; readonly value: string };
    }
  | {
      readonly code: 'STATS_MISSING';
      readonly params: { readonly statKeys: readonly StatKey[] };
    }
  | {
      readonly code: 'TECHNIQUES_LIMIT_EXCEEDED';
      readonly line: number;
      readonly params: { readonly maxTechniques: number };
    }
  | {
      readonly code: 'UNKNOWN_TECHNIQUE_CATEGORY';
      readonly line: number;
      readonly params: {
        readonly rawValue: string;
        readonly techniqueName: string;
        readonly fallback: TechniqueCategory;
      };
    }
  | {
      readonly code: 'UNKNOWN_TECHNIQUE_RANK';
      readonly line: number;
      readonly params: {
        readonly rawValue: string;
        readonly techniqueName: string;
        readonly fallback: TechniqueRank;
      };
    }
  | {
      readonly code: 'UNKNOWN_TECHNIQUE_EFFECT_TYPE';
      readonly line: number;
      readonly params: {
        readonly rawValue: string;
        readonly techniqueName: string;
        readonly fallback: TechniqueEffectType;
      };
    }
  | {
      readonly code: 'INVALID_TECHNIQUE_FORMULA';
      readonly params: {
        readonly techniqueName: string;
        readonly errorCode: FormulaErrorCode;
        readonly token: string | null;
      };
    }
  | {
      readonly code: 'UNKNOWN_CATALOG_TECHNIQUE';
      readonly line: number;
      readonly params: {
        readonly catalogId: string;
        readonly techniqueName: string;
      };
    };

export interface MarkdownParseResult {
  readonly ok: boolean;
  readonly draft: CharacterDraft;
  readonly errors: readonly MarkdownError[];
  readonly warnings: readonly MarkdownWarning[];
  readonly recognizedStatsCount: number;
  readonly recognizedTechniquesCount: number;
}

export interface MarkdownLabels {
  readonly defaultCharacterName: string;
  readonly defaultTechniqueName: string;
  readonly profileVillage: string;
  readonly profileNinjaRank: string;
  readonly profileSpecialty: string;
  readonly sectionStats: string;
  readonly sectionTechniques: string;
  readonly fieldCatalogId: string;
  readonly fieldCategory: string;
  readonly fieldRank: string;
  readonly fieldChakra: string;
  readonly fieldEffectType: string;
  readonly fieldFormula: string;
  readonly fieldDescription: string;
  readonly categoryLabels: Readonly<Record<TechniqueCategory, string>>;
  readonly rankLabels: Readonly<Record<TechniqueRank, string>>;
  readonly effectTypeLabels: Readonly<Record<TechniqueEffectType, string>>;
}

/** Creates a blank character draft initialized with baseline 0.5 STATs. */
export function createEmptyCharacterDraft(): CharacterDraft {
  return {
    id: null,
    profile: {
      name: '',
      village: '',
      ninjaRank: '',
      specialty: '',
    },
    stats: { ...INITIAL_STATS },
    techniques: [],
  };
}
