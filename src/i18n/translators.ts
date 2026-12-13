import { MAX_STORED_CHARACTERS, type StorageErrorCode } from '../characters/constants/storage';
import type { CatalogAvailability } from '../catalog/types';
import type { DamageNature, ElementType, TerrainType } from '../combat/types';
import { m } from '../paraglide/messages';
import {
  MAX_FORMULA_DEPTH,
  MAX_FORMULA_LENGTH,
  type FormulaErrorCode,
  type MarkdownError,
  type MarkdownWarning,
  type RankCode,
  type RankRuleSummaryCode,
  type StatKey,
  type TechniqueCategory,
  type TechniqueEffectType,
  type TechniqueRank,
  type ValidationIssue,
} from '../rules';

export function translateStatLabel(key: StatKey): string {
  switch (key) {
    case 'NIN':
      return m.stat_label_nin();
    case 'TAI':
      return m.stat_label_tai();
    case 'GEN':
      return m.stat_label_gen();
    case 'INT':
      return m.stat_label_int();
    case 'FUE':
      return m.stat_label_fue();
    case 'AGI':
      return m.stat_label_agi();
    case 'SM':
      return m.stat_label_sm();
    case 'ESTAMINA':
      return m.stat_label_estamina();
  }
}

export function translateStatDescription(key: StatKey): string {
  switch (key) {
    case 'NIN':
      return m.stat_desc_nin();
    case 'TAI':
      return m.stat_desc_tai();
    case 'GEN':
      return m.stat_desc_gen();
    case 'INT':
      return m.stat_desc_int();
    case 'FUE':
      return m.stat_desc_fue();
    case 'AGI':
      return m.stat_desc_agi();
    case 'SM':
      return m.stat_desc_sm();
    case 'ESTAMINA':
      return m.stat_desc_estamina();
  }
}

export function translateRankLabel(code: RankCode): string {
  switch (code) {
    case 'INCOMPLETE':
      return m.rank_label_incomplete();
    case 'D':
      return m.rank_label_d();
    case 'C':
      return m.rank_label_c();
    case 'B':
      return m.rank_label_b();
    case 'A':
      return m.rank_label_a();
    case 'S':
      return m.rank_label_s();
    case 'OVER_LIMIT':
      return m.rank_label_over_limit();
  }
}

export function translateRankRuleSummary(code: RankRuleSummaryCode): string {
  switch (code) {
    case 'INCOMPLETE':
      return m.rank_rule_incomplete();
    case 'UNDER_RANK_B':
      return m.rank_rule_under_rank_b();
    case 'RANK_B_LOW':
      return m.rank_rule_rank_b_low();
    case 'RANK_B_HIGH':
      return m.rank_rule_rank_b_high();
    case 'RANK_A':
      return m.rank_rule_rank_a();
    case 'RANK_S':
      return m.rank_rule_rank_s();
    case 'OVER_LIMIT':
      return m.rank_rule_over_limit();
  }
}

export function translateValidationIssue(issue: ValidationIssue): string {
  switch (issue.code) {
    case 'STAT_INVALID':
      return m.validation_stat_invalid(issue.params);
    case 'TOTAL_BELOW_MIN':
      return m.validation_total_below_min(issue.params);
    case 'TOTAL_ABOVE_MAX':
      return m.validation_total_above_max(issue.params);
    case 'CAP_UNDER_RANK_B':
      return m.validation_cap_under_rank_b();
    case 'CAP_RANK_B_LOW':
      return m.validation_cap_rank_b_low(issue.params);
    case 'CAP_RANK_B_HIGH':
      return m.validation_cap_rank_b_high(issue.params);
    case 'CAP_RANK_A':
      return m.validation_cap_rank_a(issue.params);
  }
}

export function translateTechniqueCategory(category: TechniqueCategory): string {
  switch (category) {
    case 'NINJUTSU':
      return m.technique_category_ninjutsu();
    case 'TAIJUTSU':
      return m.technique_category_taijutsu();
    case 'GENJUTSU':
      return m.technique_category_genjutsu();
    case 'WEAPONS':
      return m.technique_category_weapons();
    case 'PASSIVE':
      return m.technique_category_passive();
    case 'OTHER':
      return m.technique_category_other();
  }
}

export function translateTechniqueRank(rank: TechniqueRank): string {
  switch (rank) {
    case 'E':
      return m.technique_rank_e();
    case 'D':
      return m.technique_rank_d();
    case 'C':
      return m.technique_rank_c();
    case 'B':
      return m.technique_rank_b();
    case 'A':
      return m.technique_rank_a();
    case 'S':
      return m.technique_rank_s();
    case 'SPECIAL':
      return m.technique_rank_special();
  }
}

export function translateTechniqueEffectType(effectType: TechniqueEffectType): string {
  switch (effectType) {
    case 'DAMAGE':
      return m.technique_effect_damage();
    case 'DEFENSE':
      return m.technique_effect_defense();
    case 'UTILITY':
      return m.technique_effect_utility();
  }
}

export function translateFormulaError(
  code: FormulaErrorCode,
  _token: string | null = null,
): string {
  switch (code) {
    case 'FORMULA_TOO_LONG':
      return m.formula_error_too_long({ maxLength: MAX_FORMULA_LENGTH });
    case 'MAX_DEPTH_EXCEEDED':
      return m.formula_error_max_depth({ maxDepth: MAX_FORMULA_DEPTH });
    case 'INVALID_CHARACTER':
      return m.formula_error_invalid_char();
    case 'INVALID_NUMBER':
      return m.formula_error_invalid_number();
    case 'UNKNOWN_STAT':
      return m.formula_error_unknown_stat();
    case 'UNMATCHED_PAREN':
      return m.formula_error_unmatched_paren();
    case 'SYNTAX_ERROR':
      return m.formula_error_syntax();
    case 'DIVISION_BY_ZERO':
      return m.formula_error_division_by_zero();
    case 'NON_FINITE_RESULT':
      return m.formula_error_non_finite();
  }
}

export function translateMarkdownError(error: MarkdownError): string {
  switch (error.code) {
    case 'EMPTY_INPUT':
      return m.md_error_empty_input();
    case 'INPUT_TOO_LARGE':
      return m.md_error_input_too_large(error.params);
    case 'UNRECOGNIZED_FORMAT':
      return m.md_error_unrecognized_format();
  }
}

export function translateMarkdownWarning(warning: MarkdownWarning): string {
  switch (warning.code) {
    case 'STAT_INVALID_VALUE':
      return m.md_warn_stat_invalid_value({
        statKey: warning.params.statKey,
        rawValue: warning.params.rawValue || m.md_warn_stat_empty_value(),
      });
    case 'STAT_NON_NUMERIC':
      return m.md_warn_stat_non_numeric(warning.params);
    case 'STAT_OUT_OF_RANGE':
      return m.md_warn_stat_out_of_range(warning.params);
    case 'STAT_DUPLICATE':
      return m.md_warn_stat_duplicate(warning.params);
    case 'STATS_MISSING':
      return m.md_warn_stats_missing({
        statKeys: warning.params.statKeys.join(', '),
      });
    case 'TECHNIQUES_LIMIT_EXCEEDED':
      return m.md_warn_techniques_limit(warning.params);
    case 'UNKNOWN_TECHNIQUE_CATEGORY':
      return m.md_warn_unknown_category({
        rawValue: warning.params.rawValue,
        techniqueName: warning.params.techniqueName || m.default_technique_name(),
        fallback: translateTechniqueCategory(warning.params.fallback),
      });
    case 'UNKNOWN_TECHNIQUE_RANK':
      return m.md_warn_unknown_rank({
        rawValue: warning.params.rawValue,
        techniqueName: warning.params.techniqueName || m.default_technique_name(),
        fallback: translateTechniqueRank(warning.params.fallback),
      });
    case 'UNKNOWN_TECHNIQUE_EFFECT_TYPE':
      return m.md_warn_unknown_effect_type({
        rawValue: warning.params.rawValue,
        techniqueName: warning.params.techniqueName || m.default_technique_name(),
        fallback: translateTechniqueEffectType(warning.params.fallback),
      });
    case 'INVALID_TECHNIQUE_FORMULA':
      return m.md_warn_invalid_formula({
        techniqueName: warning.params.techniqueName || m.default_technique_name(),
        reason: translateFormulaError(warning.params.errorCode, warning.params.token),
      });
    case 'UNKNOWN_CATALOG_TECHNIQUE':
      return m.md_warn_unknown_catalog({
        catalogId: warning.params.catalogId,
        techniqueName: warning.params.techniqueName || m.default_technique_name(),
      });
  }
}

export function translateCatalogAvailability(availability: CatalogAvailability): string {
  switch (availability) {
    case 'GENERAL':
      return m.catalog_availability_general();
    case 'LIMITED':
      return m.catalog_availability_limited();
    case 'EXCLUSIVE':
      return m.catalog_availability_exclusive();
  }
}

export function translateStorageError(code: StorageErrorCode): string {
  switch (code) {
    case 'UNAVAILABLE':
      return m.storage_error_unavailable();
    case 'READ_ERROR':
      return m.storage_error_read();
    case 'WRITE_ERROR':
      return m.storage_error_write();
    case 'DELETE_ERROR':
      return m.storage_error_delete();
    case 'MISSING_NAME':
      return m.storage_error_missing_name();
    case 'LIMIT_REACHED':
      return m.storage_error_limit_reached({ max: MAX_STORED_CHARACTERS });
  }
}

export function translateNinjaRankDisplay(value: string): string {
  if (value === 'Independent') {
    return m.ninja_rank_independent();
  }
  return value;
}

export function translateTerrainType(terrain: TerrainType): string {
  switch (terrain) {
    case 'NONE':
      return m.combat_terrain_none();
    case 'DESTROYED':
      return m.combat_terrain_destroyed();
    case 'ELEVATED':
      return m.combat_terrain_elevated();
    case 'WET':
      return m.combat_terrain_wet();
    case 'FLOODED':
      return m.combat_terrain_flooded();
    case 'SUBMERGED':
      return m.combat_terrain_submerged();
    case 'FIRE':
      return m.combat_terrain_fire();
    case 'MUDDY':
      return m.combat_terrain_muddy();
    case 'TURBULENCE':
      return m.combat_terrain_turbulence();
  }
}

export function translateElementType(element: ElementType): string {
  switch (element) {
    case 'NONE':
      return m.combat_elem_none();
    case 'KATON':
      return m.combat_elem_katon();
    case 'SUITON':
      return m.combat_elem_suiton();
    case 'FUUTON':
      return m.combat_elem_fuuton();
    case 'RAITON':
      return m.combat_elem_raiton();
    case 'DOTON':
      return m.combat_elem_doton();
  }
}

export function translateDamageNature(nature: DamageNature): string {
  switch (nature) {
    case 'TANGIBLE':
      return m.combat_nature_tangible();
    case 'INTERNAL':
      return m.combat_nature_internal();
    case 'INTANGIBLE':
      return m.combat_nature_intangible();
    case 'MENTAL':
      return m.combat_nature_mental();
    case 'INDIRECT':
      return m.combat_nature_indirect();
  }
}
