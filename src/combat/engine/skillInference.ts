import { normalizeSearchText, type CatalogIndex, type CatalogTechnique } from '../../catalog';
import {
  evaluateTechniqueFormula,
  isCatalogTechniqueRef,
  type CharacterTechnique,
  type StatsMap,
} from '../../rules';
import {
  FLEE_COMMAND_ID,
  REACTION_COMMAND_ID_FRAGMENTS,
  SAIGO_LOW_CH_FORCED_COST,
} from '../constants/rules';
import { DEFAULT_TOOL_KIT_PRESETS, type ToolKitPreset } from '../constants/tools';
import type {
  CombatTokenKind,
  CooldownPresetKey,
  DerivedCombatantState,
} from '../types';
import {
  extractCatalogCooldownPresets,
  formatCooldownSpecShort,
  presetKeyToSpec,
  specToPresetKey,
} from './cooldowns';

export type EssentialActionKey =
  | 'take-damage'
  | 'heal'
  | 'evade'
  | 'defend'
  | 'release'
  | 'attack'
  | 'flee';

export interface InferredSkillDefaults {
  readonly skillKey: string;
  readonly skillName: string;
  readonly tokenKind: CombatTokenKind;
  readonly chCost: number;
  readonly cooldownPresetKey: CooldownPresetKey;
  readonly consumesAction: boolean;
  readonly consumesNca: boolean;
  readonly consumesIntTool: boolean;
  readonly isFleeAction: boolean;
  readonly isHealingSkill?: boolean;
  readonly suggestedHealAmount?: number;
}

export interface EssentialActionPreset {
  readonly key: EssentialActionKey;
  readonly skillKey: string;
  readonly labelEs: string;
  readonly labelEn: string;
  readonly chCost: number;
  readonly cooldownPresetKey: CooldownPresetKey;
  readonly consumesAction: boolean;
  readonly consumesIntTool: boolean;
  readonly isFleeAction: boolean;
}

export const ESSENTIAL_ACTIONS: readonly EssentialActionPreset[] = [
  {
    key: 'take-damage',
    skillKey: 'essential:take-damage',
    labelEs: 'Recibe daño',
    labelEn: 'Take Damage',
    chCost: 0,
    cooldownPresetKey: 'NONE',
    consumesAction: false,
    consumesIntTool: false,
    isFleeAction: false,
  },
  {
    key: 'heal',
    skillKey: 'essential:heal',
    labelEs: 'Curación',
    labelEn: 'Heal',
    chCost: 0,
    cooldownPresetKey: 'NONE',
    consumesAction: false,
    consumesIntTool: false,
    isFleeAction: false,
  },
  {
    key: 'evade',
    skillKey: 'essential:evade',
    labelEs: 'Evadir',
    labelEn: 'Evade',
    chCost: 0,
    cooldownPresetKey: 'NONE',
    consumesAction: false,
    consumesIntTool: false,
    isFleeAction: false,
  },
  {
    key: 'defend',
    skillKey: 'essential:defend',
    labelEs: 'Defender / Bloqueo',
    labelEn: 'Defend / Block',
    chCost: 0,
    cooldownPresetKey: 'NONE',
    consumesAction: false,
    consumesIntTool: false,
    isFleeAction: false,
  },
  {
    key: 'release',
    skillKey: 'essential:release',
    labelEs: 'Liberar',
    labelEn: 'Release',
    chCost: 0,
    cooldownPresetKey: 'NONE',
    consumesAction: true,
    consumesIntTool: false,
    isFleeAction: false,
  },
  {
    key: 'attack',
    skillKey: 'essential:attack',
    labelEs: 'Atacar',
    labelEn: 'Basic Attack',
    chCost: 0,
    cooldownPresetKey: 'NONE',
    consumesAction: true,
    consumesIntTool: false,
    isFleeAction: false,
  },
  {
    key: 'flee',
    skillKey: 'essential:flee',
    labelEs: 'Huir',
    labelEn: 'Flee',
    chCost: 0,
    cooldownPresetKey: 'NONE',
    consumesAction: false,
    consumesIntTool: false,
    isFleeAction: true,
  },
] as const;

export type SkillSuggestionSource = 'sheet' | 'essential' | 'tool' | 'glossary';

export interface SkillSuggestion {
  readonly key: string;
  readonly source: SkillSuggestionSource;
  readonly label: string;
  readonly sublabel: string;
  readonly defaults: InferredSkillDefaults;
}

const DEFENSE_TYPE_REGEX = /defens|evasi|anulaci|reflexi|deflexi/i;
const PASSIVE_TYPE_REGEX = /pasiv/i;
const NCA_DESC_REGEX = /no consume acci[oó]n|sin consumir acci[oó]n|\[nca\]/i;
const INT_TOOL_DESC_REGEX = /\[usos?\s+int\]|herramienta suplementaria/i;
const SUPPLEMENTARY_TYPE_REGEX = /arma\s+suplementaria/i;
const HEAL_TEXT_REGEX = /shousen|shosen|chiyudama|curaci[oó]n|curar|recupera.{0,24}(?:vit|vida|vitalidad)|sana/i;

function computeSuggestedHeal(
  formula: string | null | undefined,
  stats: StatsMap | null | undefined,
): number | undefined {
  if (!formula || !stats) return undefined;
  const res = evaluateTechniqueFormula(formula, stats);
  if (res.status === 'ok' && res.value !== null && res.value > 0) {
    return Math.round(res.value);
  }
  return undefined;
}

function applySaigoFloor(
  baseChCost: number,
  consumesAction: boolean,
  isSaigoLowCh: boolean,
): number {
  if (isSaigoLowCh && consumesAction && baseChCost === 0) {
    return SAIGO_LOW_CH_FORCED_COST;
  }
  return Math.max(0, Math.round(baseChCost));
}

function matchesIntToolPreset(name: string): boolean {
  const norm = normalizeSearchText(name);
  if (!norm) return false;
  return DEFAULT_TOOL_KIT_PRESETS.some(
    (preset) =>
      preset.consumesIntTool &&
      (normalizeSearchText(preset.name) === norm || norm.includes(preset.key.replace('-', ' '))),
  );
}

export function getEssentialActionLabel(
  preset: EssentialActionPreset,
  locale: 'es' | 'en',
): string {
  return locale === 'en' ? preset.labelEn : preset.labelEs;
}

export function inferFromEssentialAction(
  preset: EssentialActionPreset,
  locale: 'es' | 'en',
  isSaigoLowCh = false,
): InferredSkillDefaults {
  return {
    skillKey: preset.skillKey,
    skillName: getEssentialActionLabel(preset, locale),
    tokenKind: 'essential',
    chCost: applySaigoFloor(preset.chCost, preset.consumesAction, isSaigoLowCh),
    cooldownPresetKey: preset.cooldownPresetKey,
    consumesAction: preset.consumesAction,
    consumesNca: false,
    consumesIntTool: preset.consumesIntTool,
    isFleeAction: preset.isFleeAction,
    ...(preset.key === 'heal' ? { isHealingSkill: true } : {}),
  };
}

export function inferFromToolPreset(
  preset: ToolKitPreset,
  isSaigoLowCh = false,
): InferredSkillDefaults {
  return {
    skillKey: `tool-${preset.key}`,
    skillName: preset.name,
    tokenKind: 'tool',
    chCost: applySaigoFloor(preset.chakraCost, preset.consumesAction, isSaigoLowCh),
    cooldownPresetKey: 'NONE',
    consumesAction: preset.consumesAction,
    consumesNca: preset.consumesNca,
    consumesIntTool: preset.consumesIntTool,
    isFleeAction: false,
  };
}

export function inferFromCatalogTechnique(
  tech: CatalogTechnique,
  isSaigoLowCh = false,
  stats?: StatsMap | null,
): InferredSkillDefaults {
  const presets = extractCatalogCooldownPresets(tech.description);
  const cooldownPresetKey =
    presets.length > 0 ? specToPresetKey(presets[0]!.spec) : 'NONE';

  const isPassive =
    tech.category === 'PASSIVE' ||
    tech.types.some((t) => PASSIVE_TYPE_REGEX.test(t));

  const isDefensiveOrReaction =
    tech.effectType === 'DEFENSE' ||
    tech.types.some((t) => DEFENSE_TYPE_REGEX.test(t)) ||
    REACTION_COMMAND_ID_FRAGMENTS.some((frag) => tech.id.includes(frag));

  const isExplicitNca = NCA_DESC_REGEX.test(tech.description);

  // Passives and defenses/reactions do not consume actions OR the 1/round NCA quota.
  // Non-defensive NCA skills do not consume actions, but DO count toward the 1/round NCA quota.
  const consumesAction = !(isPassive || isDefensiveOrReaction || isExplicitNca);
  const consumesNca = !consumesAction && !isPassive && !isDefensiveOrReaction && isExplicitNca;
  const consumesIntTool =
    matchesIntToolPreset(tech.name) ||
    tech.types.some((t) => SUPPLEMENTARY_TYPE_REGEX.test(t)) ||
    INT_TOOL_DESC_REGEX.test(tech.description);
  const isFleeAction = tech.id === FLEE_COMMAND_ID;
  const baseChCost = tech.chakraCostNumber ?? 0;
  const tokenKind: CombatTokenKind = isPassive
    ? 'passive'
    : consumesIntTool
      ? 'tool'
      : 'skill';

  const isHealingSkill =
    tech.effectType !== 'DAMAGE' &&
    HEAL_TEXT_REGEX.test(`${tech.name} ${tech.description}`);
  const firstEvaluableFormula = tech.formulas.find((f) => f.evaluable)?.expression;
  const suggestedHealAmount = isHealingSkill
    ? computeSuggestedHeal(firstEvaluableFormula, stats)
    : undefined;

  return {
    skillKey: tech.id,
    skillName: tech.name,
    tokenKind,
    chCost: applySaigoFloor(baseChCost, consumesAction, isSaigoLowCh),
    cooldownPresetKey,
    consumesAction,
    consumesNca,
    consumesIntTool,
    isFleeAction,
    ...(isHealingSkill ? { isHealingSkill: true } : {}),
    ...(suggestedHealAmount !== undefined ? { suggestedHealAmount } : {}),
  };
}

export function inferFromSheetTechnique(
  tech: CharacterTechnique,
  catalogIndex: CatalogIndex | null,
  isSaigoLowCh = false,
  stats?: StatsMap | null,
): InferredSkillDefaults {
  if (isCatalogTechniqueRef(tech)) {
    const catalogTech = catalogIndex?.byId.get(tech.catalogId);
    if (catalogTech) {
      return inferFromCatalogTechnique(catalogTech, isSaigoLowCh, stats);
    }
    const consumesIntTool = matchesIntToolPreset(tech.cachedName);
    const isHealingSkill = HEAL_TEXT_REGEX.test(tech.cachedName);
    return {
      skillKey: tech.catalogId,
      skillName: tech.cachedName || tech.catalogId,
      tokenKind: consumesIntTool ? 'tool' : 'skill',
      chCost: applySaigoFloor(0, true, isSaigoLowCh),
      cooldownPresetKey: 'NONE',
      consumesAction: true,
      consumesNca: false,
      consumesIntTool,
      isFleeAction: tech.catalogId === FLEE_COMMAND_ID,
      ...(isHealingSkill ? { isHealingSkill: true } : {}),
    };
  }

  const presets = extractCatalogCooldownPresets(tech.description);
  const cooldownPresetKey =
    presets.length > 0 ? specToPresetKey(presets[0]!.spec) : 'NONE';

  const isPassive = tech.category === 'PASSIVE';
  const isDefense = tech.effectType === 'DEFENSE';
  const isExplicitNca = NCA_DESC_REGEX.test(tech.description);
  const consumesAction = !(isPassive || isDefense || isExplicitNca);
  const consumesNca = !consumesAction && !isPassive && !isDefense && isExplicitNca;
  const consumesIntTool =
    matchesIntToolPreset(tech.name) || INT_TOOL_DESC_REGEX.test(tech.description);
  const baseChCost = Math.max(0, Number(tech.chakraCost) || 0);
  const tokenKind: CombatTokenKind = isPassive
    ? 'passive'
    : consumesIntTool
      ? 'tool'
      : 'skill';
  const isHealingSkill =
    tech.effectType !== 'DAMAGE' &&
    HEAL_TEXT_REGEX.test(`${tech.name} ${tech.description}`);
  const suggestedHealAmount = isHealingSkill
    ? computeSuggestedHeal(tech.formula, stats)
    : undefined;

  return {
    skillKey: `sheet-${tech.id}`,
    skillName: tech.name,
    tokenKind,
    chCost: applySaigoFloor(baseChCost, consumesAction, isSaigoLowCh),
    cooldownPresetKey,
    consumesAction,
    consumesNca,
    consumesIntTool,
    isFleeAction: false,
    ...(isHealingSkill ? { isHealingSkill: true } : {}),
    ...(suggestedHealAmount !== undefined ? { suggestedHealAmount } : {}),
  };
}

function scoreMatch(haystack: string, query: string): number {
  if (!query) return 1;
  if (haystack === query) return 100;
  if (haystack.startsWith(query)) return 75;
  if (haystack.includes(query)) return 50;
  return 0;
}

const SOURCE_PRIORITY: Readonly<Record<SkillSuggestionSource, number>> = {
  sheet: 40,
  essential: 30,
  tool: 20,
  glossary: 10,
};

export interface SearchSkillSuggestionsParams {
  readonly query: string;
  readonly combatant: Pick<DerivedCombatantState, 'sheetTechniques' | 'isSaigoLowCh'> & {
    readonly stats?: StatsMap | null;
  };
  readonly catalogIndex: CatalogIndex | null;
  readonly locale: 'es' | 'en';
  readonly limit?: number;
}

function formatSuggestionSublabel(
  defaults: InferredSkillDefaults,
  locale: 'es' | 'en',
  prefix?: string,
): string {
  const parts: string[] = [];
  if (prefix) parts.push(prefix);
  if (defaults.tokenKind === 'passive') {
    parts.push(locale === 'en' ? 'Passive' : 'Pasiva');
  } else if (defaults.consumesIntTool) {
    parts.push('INT');
  }
  if (defaults.consumesNca) {
    parts.push('NCA 1/R');
  } else if (!defaults.consumesAction && defaults.tokenKind !== 'passive') {
    parts.push(locale === 'en' ? 'Free' : 'Libre');
  }
  if (defaults.isHealingSkill) {
    parts.push(
      defaults.suggestedHealAmount !== undefined
        ? `+${defaults.suggestedHealAmount} VIT`
        : locale === 'en'
          ? '+VIT'
          : '+VIT',
    );
  }
  if (defaults.chCost > 0 || parts.length === 0) {
    parts.push(`${defaults.chCost} CH`);
  }
  if (defaults.cooldownPresetKey !== 'NONE') {
    parts.push(formatCooldownSpecShort(presetKeyToSpec(defaults.cooldownPresetKey)));
  }
  return parts.join(' · ');
}

export function searchSkillSuggestions({
  query,
  combatant,
  catalogIndex,
  locale,
  limit = 15,
}: SearchSkillSuggestionsParams): SkillSuggestion[] {
  const cleanedQuery = query.replace(/^[\s*+\-/]+/, '');
  const normQuery = normalizeSearchText(cleanedQuery);
  const scored: Array<{ readonly score: number; readonly item: SkillSuggestion }> = [];
  const seenKeys = new Set<string>();

  // 1. Character sheet techniques
  for (const tech of combatant.sheetTechniques) {
    const defaults = inferFromSheetTechnique(
      tech,
      catalogIndex,
      combatant.isSaigoLowCh,
      combatant.stats,
    );
    if (seenKeys.has(defaults.skillKey)) continue;
    const normName = normalizeSearchText(defaults.skillName);
    const catalogExtra =
      isCatalogTechniqueRef(tech) && catalogIndex
        ? catalogIndex.searchTextById.get(tech.catalogId) ?? ''
        : '';
    const matchScore = normQuery
      ? Math.max(scoreMatch(normName, normQuery), scoreMatch(catalogExtra, normQuery) * 0.8)
      : 10;

    if (matchScore > 0) {
      seenKeys.add(defaults.skillKey);
      scored.push({
        score: SOURCE_PRIORITY.sheet + matchScore,
        item: {
          key: defaults.skillKey,
          source: 'sheet',
          label: defaults.skillName,
          sublabel: formatSuggestionSublabel(defaults, locale),
          defaults,
        },
      });
    }
  }

  // 2. Built-in essentials
  for (const preset of ESSENTIAL_ACTIONS) {
    const defaults = inferFromEssentialAction(preset, locale, combatant.isSaigoLowCh);
    const matchScore = normQuery
      ? Math.max(
          scoreMatch(normalizeSearchText(preset.labelEs), normQuery),
          scoreMatch(normalizeSearchText(preset.labelEn), normQuery),
        )
      : 5;

    if (matchScore > 0) {
      seenKeys.add(defaults.skillKey);
      scored.push({
        score: SOURCE_PRIORITY.essential + matchScore,
        item: {
          key: defaults.skillKey,
          source: 'essential',
          label: defaults.skillName,
          sublabel: formatSuggestionSublabel(defaults, locale),
          defaults,
        },
      });
    }
  }

  // 3. Tools (DEFAULT_TOOL_KIT_PRESETS)
  for (const tool of DEFAULT_TOOL_KIT_PRESETS) {
    const defaults = inferFromToolPreset(tool, combatant.isSaigoLowCh);
    const matchScore = normQuery
      ? scoreMatch(normalizeSearchText(tool.name), normQuery)
      : tool.consumesIntTool
        ? 4
        : 0;

    if (matchScore > 0) {
      seenKeys.add(defaults.skillKey);
      scored.push({
        score: SOURCE_PRIORITY.tool + matchScore,
        item: {
          key: defaults.skillKey,
          source: 'tool',
          label: defaults.skillName,
          sublabel: formatSuggestionSublabel(defaults, locale),
          defaults,
        },
      });
    }
  }

  // 4. Official glossary catalog (searched when query has >= 1 char)
  if (catalogIndex && normQuery.length > 0) {
    for (const tech of catalogIndex.techniques) {
      if (seenKeys.has(tech.id)) continue;
      const nameScore = Math.max(
        scoreMatch(normalizeSearchText(tech.name), normQuery),
        scoreMatch(normalizeSearchText(tech.romajiName), normQuery),
        scoreMatch(normalizeSearchText(tech.spanishName ?? ''), normQuery),
      );
      const searchText = catalogIndex.searchTextById.get(tech.id) ?? '';
      const fullScore =
        nameScore > 0 ? nameScore : scoreMatch(searchText, normQuery) * 0.6;

      if (fullScore > 0) {
        const defaults = inferFromCatalogTechnique(
          tech,
          combatant.isSaigoLowCh,
          combatant.stats,
        );
        seenKeys.add(tech.id);
        scored.push({
          score: SOURCE_PRIORITY.glossary + fullScore,
          item: {
            key: tech.id,
            source: 'glossary',
            label: tech.name,
            sublabel: formatSuggestionSublabel(defaults, locale, tech.branch),
            defaults,
          },
        });
      }
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.item.label.localeCompare(b.item.label);
  });

  return scored.slice(0, limit).map((entry) => entry.item);
}
