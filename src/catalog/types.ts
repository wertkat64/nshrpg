import type {
  TechniqueCategory,
  TechniqueEffectType,
  TechniqueRank,
} from '../rules/characterTypes.ts';
import type { StatKey } from '../rules/types.ts';

export type CatalogAvailability = 'GENERAL' | 'LIMITED' | 'EXCLUSIVE';

export interface CatalogRequirement {
  readonly stat: StatKey;
  readonly value: number;
}

export interface CatalogFormula {
  readonly label: string | null;
  readonly expression: string;
  readonly raw: string;
  readonly evaluable: boolean;
}

/**
 * Official NSHRPG technique parsed from Google Docs PDFs.
 * Game-content string fields (name, types, range, requirementsRaw, description)
 * intentionally remain in their original Spanish.
 */
export interface CatalogTechnique {
  readonly id: string;
  readonly name: string;
  readonly romajiName: string;
  readonly spanishName: string | null;
  readonly village: string;
  readonly branch: string;
  readonly availability: CatalogAvailability;
  readonly rank: TechniqueRank;
  readonly rankRaw: string;
  readonly category: TechniqueCategory;
  readonly effectType: TechniqueEffectType;
  readonly tags: readonly string[];
  readonly types: readonly string[];
  readonly requiresSeals: boolean | null;
  readonly range: string;
  readonly chakraCost: string;
  readonly chakraCostNumber: number | null;
  readonly baseDamage: number | null;
  readonly weaponSize: string | null;
  readonly requirements: readonly CatalogRequirement[];
  readonly requirementsRaw: string;
  readonly expCost: number | null;
  readonly formulas: readonly CatalogFormula[];
  readonly description: string;
  readonly sourceFile: string;
}

/** Committed dataset shape. Intentionally omits wall-clock timestamps to guarantee idempotent output. */
export interface CatalogDataset {
  readonly schemaVersion: 1;
  readonly totalFilesProcessed: number;
  readonly techniques: readonly CatalogTechnique[];
}

export type CatalogParseWarningCode =
  | 'PDF_EMPTY_TEXT'
  | 'NO_TECHNIQUES_FOUND'
  | 'TITLE_FALLBACK_FILENAME'
  | 'UNKNOWN_RANK_TOKEN'
  | 'EMPTY_DESCRIPTION'
  | 'MALFORMED_REQUIREMENT'
  | 'UNPARSEABLE_FORMULA'
  | 'DUPLICATE_ID_RESOLVED';

export interface CatalogParseWarning {
  readonly code: CatalogParseWarningCode;
  readonly sourceFile: string;
  readonly techniqueName: string | null;
  readonly detail: string;
}

export interface CatalogIndex {
  readonly techniques: readonly CatalogTechnique[];
  readonly byId: ReadonlyMap<string, CatalogTechnique>;
  readonly byNormalizedName: ReadonlyMap<string, CatalogTechnique>;
  readonly searchTextById: ReadonlyMap<string, string>;
  readonly villages: readonly string[];
  readonly allBranches: readonly string[];
  readonly branchesByVillage: ReadonlyMap<string, readonly string[]>;
}
