import type { CatalogTechniqueSummary } from '../rules/characterTypes.ts';
import type { StatKey, StatsMap } from '../rules/types.ts';
import type {
  CatalogIndex,
  CatalogRequirement,
  CatalogTechnique,
} from './types.ts';

export interface RequirementStatStatus {
  readonly stat: StatKey;
  readonly required: number;
  readonly actual: number;
  readonly met: boolean;
}

export interface RequirementEvaluation {
  readonly allMet: boolean;
  readonly hasRequirements: boolean;
  readonly items: readonly RequirementStatStatus[];
}

/** Normalizes text for accent- and macron-insensitive search and exact-name lookups. */
export function normalizeSearchText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

/** Builds a normalized searchable string covering all catalog technique metadata fields. */
export function buildTechniqueSearchText(tech: CatalogTechnique): string {
  const parts: string[] = [
    tech.name,
    tech.romajiName,
    tech.spanishName ?? '',
    tech.village,
    tech.branch,
    ...tech.tags,
    ...tech.types,
    tech.requirementsRaw,
  ];
  return normalizeSearchText(parts.join(' '));
}

/** Evaluates whether a character's STATs meet each parsed catalog requirement (non-blocking). */
export function evaluateCatalogRequirements(
  requirements: readonly CatalogRequirement[],
  stats: StatsMap,
): RequirementEvaluation {
  const items: RequirementStatStatus[] = requirements.map((req) => {
    const actual = stats[req.stat] ?? 0;
    const met = actual + 1e-9 >= req.value;
    return {
      stat: req.stat,
      required: req.value,
      actual,
      met,
    };
  });

  return {
    allMet: items.every((item) => item.met),
    hasRequirements: items.length > 0,
    items,
  };
}

/** Projects a CatalogTechnique into the minimal summary shape consumed by src/rules/markdown.ts. */
export function toCatalogTechniqueSummary(tech: CatalogTechnique): CatalogTechniqueSummary {
  const primaryFormula = tech.formulas.find((f) => f.evaluable)?.expression ?? '';
  return {
    id: tech.id,
    name: tech.name,
    category: tech.category,
    rank: tech.rank,
    chakraCost: tech.chakraCost,
    effectType: tech.effectType,
    primaryFormula,
  };
}

/** Builds a memoizable lookup and filter index from a CatalogTechnique array. */
export function buildCatalogIndex(techniques: readonly CatalogTechnique[]): CatalogIndex {
  const byId = new Map<string, CatalogTechnique>();
  const byNormalizedName = new Map<string, CatalogTechnique>();
  const searchTextById = new Map<string, string>();
  const villageSet = new Set<string>();
  const allBranchSet = new Set<string>();
  const branchSetsByVillage = new Map<string, Set<string>>();

  for (const tech of techniques) {
    byId.set(tech.id, tech);

    const normName = normalizeSearchText(tech.name);
    if (normName !== '' && !byNormalizedName.has(normName)) {
      byNormalizedName.set(normName, tech);
    }
    const normRomaji = normalizeSearchText(tech.romajiName);
    if (normRomaji !== '' && !byNormalizedName.has(normRomaji)) {
      byNormalizedName.set(normRomaji, tech);
    }

    searchTextById.set(tech.id, buildTechniqueSearchText(tech));
    villageSet.add(tech.village);
    allBranchSet.add(tech.branch);

    let vBranches = branchSetsByVillage.get(tech.village);
    if (!vBranches) {
      vBranches = new Set<string>();
      branchSetsByVillage.set(tech.village, vBranches);
    }
    vBranches.add(tech.branch);
  }

  const villages = [...villageSet].sort((a, b) => a.localeCompare(b, 'en'));
  const allBranches = [...allBranchSet].sort((a, b) => a.localeCompare(b, 'en'));
  const branchesByVillage = new Map<string, readonly string[]>();
  for (const [village, set] of branchSetsByVillage.entries()) {
    branchesByVillage.set(
      village,
      [...set].sort((a, b) => a.localeCompare(b, 'en')),
    );
  }

  return {
    techniques,
    byId,
    byNormalizedName,
    searchTextById,
    villages,
    allBranches,
    branchesByVillage,
  };
}
