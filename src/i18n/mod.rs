pub mod constants;

use std::collections::HashMap;
use std::sync::OnceLock;
use leptos::prelude::*;

pub use constants::{AppLocale, LOCALE_STORAGE_KEY};

use crate::catalog::types::CatalogAvailability;
use crate::characters::constants::{MAX_STORED_CHARACTERS, StorageErrorCode};
use crate::rules::{
    CharacterDraft, CharacterProfile, CharacterTechnique, CustomTechnique, FormulaErrorCode,
    MAX_FORMULA_DEPTH, MAX_FORMULA_LENGTH, MarkdownError, MarkdownLabels, MarkdownWarning,
    RankCode, RankRuleSummaryCode, StatKey, StatsMap, TechniqueCategory, TechniqueEffectType,
    TechniqueRank, ValidationIssue, character_to_markdown,
};
use crate::storage_util::{BrowserStorage, StorageLike};

const ES_JSON_RAW: &str = include_str!("../../messages/es.json");
const EN_JSON_RAW: &str = include_str!("../../messages/en.json");

static ES_MESSAGES: OnceLock<HashMap<String, String>> = OnceLock::new();
static EN_MESSAGES: OnceLock<HashMap<String, String>> = OnceLock::new();

fn parse_catalog(raw: &str) -> HashMap<String, String> {
    let parsed: serde_json::Value =
        serde_json::from_str(raw).expect("valid embedded i18n JSON catalog");
    let mut map = HashMap::new();
    if let Some(obj) = parsed.as_object() {
        for (k, v) in obj {
            if k == "$schema" {
                continue;
            }
            if let Some(s) = v.as_str() {
                map.insert(k.clone(), s.to_string());
            }
        }
    }
    map
}

pub fn messages_for(locale: AppLocale) -> &'static HashMap<String, String> {
    match locale {
        AppLocale::Es => ES_MESSAGES.get_or_init(|| parse_catalog(ES_JSON_RAW)),
        AppLocale::En => EN_MESSAGES.get_or_init(|| parse_catalog(EN_JSON_RAW)),
    }
}

pub fn t(locale: AppLocale, key: &str) -> String {
    messages_for(locale)
        .get(key)
        .cloned()
        .unwrap_or_else(|| key.to_string())
}

pub fn t_args(locale: AppLocale, key: &str, args: &[(&str, String)]) -> String {
    let mut out = t(locale, key);
    for (name, value) in args {
        let placeholder = format!("{{{name}}}");
        out = out.replace(&placeholder, value);
    }
    out
}

pub fn read_stored_locale_from(storage: Option<&dyn StorageLike>) -> AppLocale {
    let Some(target) = storage else {
        return AppLocale::BASE;
    };
    match target.get_item(LOCALE_STORAGE_KEY) {
        Ok(Some(raw)) => AppLocale::from_code(&raw).unwrap_or(AppLocale::BASE),
        _ => AppLocale::BASE,
    }
}

pub fn write_stored_locale_to(locale: AppLocale, storage: Option<&mut dyn StorageLike>) -> bool {
    let Some(target) = storage else {
        return false;
    };
    target.set_item(LOCALE_STORAGE_KEY, locale.as_str()).is_ok()
}

pub fn read_stored_locale() -> AppLocale {
    if !BrowserStorage::is_available() {
        return AppLocale::BASE;
    }
    let storage = BrowserStorage;
    read_stored_locale_from(Some(&storage))
}

pub fn write_stored_locale(locale: AppLocale) -> bool {
    if !BrowserStorage::is_available() {
        return false;
    }
    let mut storage = BrowserStorage;
    write_stored_locale_to(locale, Some(&mut storage))
}

#[cfg(target_arch = "wasm32")]
pub fn sync_document_locale(locale: AppLocale) {
    if let Some(doc) = web_sys::window().and_then(|w| w.document()) {
        if let Some(el) = doc.document_element() {
            let _ = el.set_attribute("lang", locale.as_str());
        }
        doc.set_title(&t(locale, "app_document_title"));
    }
}

#[cfg(not(target_arch = "wasm32"))]
pub fn sync_document_locale(_locale: AppLocale) {}

#[derive(Clone, Copy)]
pub struct I18nContext {
    pub locale: RwSignal<AppLocale>,
}

impl I18nContext {
    pub fn get(&self) -> AppLocale {
        self.locale.get()
    }

    pub fn get_untracked(&self) -> AppLocale {
        self.locale.get_untracked()
    }

    pub fn set_locale(&self, next: AppLocale) {
        write_stored_locale(next);
        sync_document_locale(next);
        self.locale.set(next);
    }
}

pub fn provide_i18n() -> I18nContext {
    let initial = read_stored_locale();
    sync_document_locale(initial);
    let ctx = I18nContext {
        locale: RwSignal::new(initial),
    };
    provide_context(ctx);
    ctx
}

pub fn use_i18n() -> I18nContext {
    expect_context::<I18nContext>()
}

// --- Domain Translators ---

pub fn translate_stat_label(locale: AppLocale, key: StatKey) -> String {
    let k = match key {
        StatKey::NIN => "stat_label_nin",
        StatKey::TAI => "stat_label_tai",
        StatKey::GEN => "stat_label_gen",
        StatKey::INT => "stat_label_int",
        StatKey::FUE => "stat_label_fue",
        StatKey::AGI => "stat_label_agi",
        StatKey::SM => "stat_label_sm",
        StatKey::ESTAMINA => "stat_label_estamina",
    };
    t(locale, k)
}

pub fn translate_stat_description(locale: AppLocale, key: StatKey) -> String {
    let k = match key {
        StatKey::NIN => "stat_desc_nin",
        StatKey::TAI => "stat_desc_tai",
        StatKey::GEN => "stat_desc_gen",
        StatKey::INT => "stat_desc_int",
        StatKey::FUE => "stat_desc_fue",
        StatKey::AGI => "stat_desc_agi",
        StatKey::SM => "stat_desc_sm",
        StatKey::ESTAMINA => "stat_desc_estamina",
    };
    t(locale, k)
}

pub fn translate_rank_label(locale: AppLocale, code: RankCode) -> String {
    let k = match code {
        RankCode::Incomplete => "rank_label_incomplete",
        RankCode::D => "rank_label_d",
        RankCode::C => "rank_label_c",
        RankCode::B => "rank_label_b",
        RankCode::A => "rank_label_a",
        RankCode::S => "rank_label_s",
        RankCode::OverLimit => "rank_label_over_limit",
    };
    t(locale, k)
}

pub fn translate_rank_rule_summary(locale: AppLocale, code: RankRuleSummaryCode) -> String {
    let k = match code {
        RankRuleSummaryCode::Incomplete => "rank_rule_incomplete",
        RankRuleSummaryCode::UnderRankB => "rank_rule_under_rank_b",
        RankRuleSummaryCode::RankBLow => "rank_rule_rank_b_low",
        RankRuleSummaryCode::RankBHigh => "rank_rule_rank_b_high",
        RankRuleSummaryCode::RankA => "rank_rule_rank_a",
        RankRuleSummaryCode::RankS => "rank_rule_rank_s",
        RankRuleSummaryCode::OverLimit => "rank_rule_over_limit",
    };
    t(locale, k)
}

pub fn translate_validation_issue(locale: AppLocale, issue: &ValidationIssue) -> String {
    match issue {
        ValidationIssue::StatInvalid { stat_key } => t_args(
            locale,
            "validation_stat_invalid",
            &[("statKey", stat_key.as_str().to_string())],
        ),
        ValidationIssue::TotalBelowMin {
            total,
            points_to_min,
        } => t_args(
            locale,
            "validation_total_below_min",
            &[
                ("total", total.clone()),
                ("pointsToMin", points_to_min.clone()),
            ],
        ),
        ValidationIssue::TotalAboveMax {
            total,
            points_over_max,
        } => t_args(
            locale,
            "validation_total_above_max",
            &[
                ("total", total.clone()),
                ("pointsOverMax", points_over_max.clone()),
            ],
        ),
        ValidationIssue::CapUnderRankB { .. } => t(locale, "validation_cap_under_rank_b"),
        ValidationIssue::CapRankBLow { at45, at50, .. } => t_args(
            locale,
            "validation_cap_rank_b_low",
            &[("at45", at45.to_string()), ("at50", at50.to_string())],
        ),
        ValidationIssue::CapRankBHigh { at45, at50, .. } => t_args(
            locale,
            "validation_cap_rank_b_high",
            &[("at45", at45.to_string()), ("at50", at50.to_string())],
        ),
        ValidationIssue::CapRankA { at45, at50, .. } => t_args(
            locale,
            "validation_cap_rank_a",
            &[("at45", at45.to_string()), ("at50", at50.to_string())],
        ),
    }
}

pub fn translate_technique_category(locale: AppLocale, category: TechniqueCategory) -> String {
    let k = match category {
        TechniqueCategory::Ninjutsu => "technique_category_ninjutsu",
        TechniqueCategory::Taijutsu => "technique_category_taijutsu",
        TechniqueCategory::Genjutsu => "technique_category_genjutsu",
        TechniqueCategory::Weapons => "technique_category_weapons",
        TechniqueCategory::Passive => "technique_category_passive",
        TechniqueCategory::Other => "technique_category_other",
    };
    t(locale, k)
}

pub fn translate_technique_rank(locale: AppLocale, rank: TechniqueRank) -> String {
    let k = match rank {
        TechniqueRank::E => "technique_rank_e",
        TechniqueRank::D => "technique_rank_d",
        TechniqueRank::C => "technique_rank_c",
        TechniqueRank::B => "technique_rank_b",
        TechniqueRank::A => "technique_rank_a",
        TechniqueRank::S => "technique_rank_s",
        TechniqueRank::Special => "technique_rank_special",
    };
    t(locale, k)
}

pub fn translate_technique_effect_type(
    locale: AppLocale,
    effect_type: TechniqueEffectType,
) -> String {
    let k = match effect_type {
        TechniqueEffectType::Damage => "technique_effect_damage",
        TechniqueEffectType::Defense => "technique_effect_defense",
        TechniqueEffectType::Utility => "technique_effect_utility",
    };
    t(locale, k)
}

pub fn translate_formula_error(locale: AppLocale, code: FormulaErrorCode) -> String {
    match code {
        FormulaErrorCode::FormulaTooLong => t_args(
            locale,
            "formula_error_too_long",
            &[("maxLength", MAX_FORMULA_LENGTH.to_string())],
        ),
        FormulaErrorCode::MaxDepthExceeded => t_args(
            locale,
            "formula_error_max_depth",
            &[("maxDepth", MAX_FORMULA_DEPTH.to_string())],
        ),
        FormulaErrorCode::InvalidCharacter => t(locale, "formula_error_invalid_char"),
        FormulaErrorCode::InvalidNumber => t(locale, "formula_error_invalid_number"),
        FormulaErrorCode::UnknownStat => t(locale, "formula_error_unknown_stat"),
        FormulaErrorCode::UnmatchedParen => t(locale, "formula_error_unmatched_paren"),
        FormulaErrorCode::SyntaxError => t(locale, "formula_error_syntax"),
        FormulaErrorCode::DivisionByZero => t(locale, "formula_error_division_by_zero"),
        FormulaErrorCode::NonFiniteResult => t(locale, "formula_error_non_finite"),
    }
}

pub fn translate_markdown_error(locale: AppLocale, error: &MarkdownError) -> String {
    match error {
        MarkdownError::EmptyInput => t(locale, "md_error_empty_input"),
        MarkdownError::InputTooLarge { max_length } => t_args(
            locale,
            "md_error_input_too_large",
            &[("maxLength", max_length.to_string())],
        ),
        MarkdownError::UnrecognizedFormat => t(locale, "md_error_unrecognized_format"),
    }
}

pub fn translate_markdown_warning(locale: AppLocale, warning: &MarkdownWarning) -> String {
    match warning {
        MarkdownWarning::StatInvalidValue {
            stat_key,
            raw_value,
            ..
        } => {
            let rv = if raw_value.is_empty() {
                t(locale, "md_warn_stat_empty_value")
            } else {
                raw_value.clone()
            };
            t_args(
                locale,
                "md_warn_stat_invalid_value",
                &[("statKey", stat_key.as_str().to_string()), ("rawValue", rv)],
            )
        }
        MarkdownWarning::StatNonNumeric { stat_key, .. } => t_args(
            locale,
            "md_warn_stat_non_numeric",
            &[("statKey", stat_key.as_str().to_string())],
        ),
        MarkdownWarning::StatOutOfRange {
            stat_key,
            raw_value,
            adjusted_value,
            ..
        } => t_args(
            locale,
            "md_warn_stat_out_of_range",
            &[
                ("statKey", stat_key.as_str().to_string()),
                ("rawValue", raw_value.clone()),
                ("adjustedValue", adjusted_value.clone()),
            ],
        ),
        MarkdownWarning::StatDuplicate {
            stat_key, value, ..
        } => t_args(
            locale,
            "md_warn_stat_duplicate",
            &[
                ("statKey", stat_key.as_str().to_string()),
                ("value", value.clone()),
            ],
        ),
        MarkdownWarning::StatsMissing { stat_keys } => {
            let joined = stat_keys
                .iter()
                .map(|k| k.as_str())
                .collect::<Vec<_>>()
                .join(", ");
            t_args(locale, "md_warn_stats_missing", &[("statKeys", joined)])
        }
        MarkdownWarning::TechniquesLimitExceeded { max_techniques, .. } => t_args(
            locale,
            "md_warn_techniques_limit",
            &[("maxTechniques", max_techniques.to_string())],
        ),
        MarkdownWarning::UnknownTechniqueCategory {
            raw_value,
            technique_name,
            fallback,
            ..
        } => {
            let name = if technique_name.is_empty() {
                t(locale, "default_technique_name")
            } else {
                technique_name.clone()
            };
            t_args(
                locale,
                "md_warn_unknown_category",
                &[
                    ("rawValue", raw_value.clone()),
                    ("techniqueName", name),
                    ("fallback", translate_technique_category(locale, *fallback)),
                ],
            )
        }
        MarkdownWarning::UnknownTechniqueRank {
            raw_value,
            technique_name,
            fallback,
            ..
        } => {
            let name = if technique_name.is_empty() {
                t(locale, "default_technique_name")
            } else {
                technique_name.clone()
            };
            t_args(
                locale,
                "md_warn_unknown_rank",
                &[
                    ("rawValue", raw_value.clone()),
                    ("techniqueName", name),
                    ("fallback", translate_technique_rank(locale, *fallback)),
                ],
            )
        }
        MarkdownWarning::UnknownTechniqueEffectType {
            raw_value,
            technique_name,
            fallback,
            ..
        } => {
            let name = if technique_name.is_empty() {
                t(locale, "default_technique_name")
            } else {
                technique_name.clone()
            };
            t_args(
                locale,
                "md_warn_unknown_effect_type",
                &[
                    ("rawValue", raw_value.clone()),
                    ("techniqueName", name),
                    (
                        "fallback",
                        translate_technique_effect_type(locale, *fallback),
                    ),
                ],
            )
        }
        MarkdownWarning::InvalidTechniqueFormula {
            technique_name,
            error_code,
            ..
        } => {
            let name = if technique_name.is_empty() {
                t(locale, "default_technique_name")
            } else {
                technique_name.clone()
            };
            t_args(
                locale,
                "md_warn_invalid_formula",
                &[
                    ("techniqueName", name),
                    ("reason", translate_formula_error(locale, *error_code)),
                ],
            )
        }
        MarkdownWarning::UnknownCatalogTechnique {
            catalog_id,
            technique_name,
            ..
        } => {
            let name = if technique_name.is_empty() {
                t(locale, "default_technique_name")
            } else {
                technique_name.clone()
            };
            t_args(
                locale,
                "md_warn_unknown_catalog",
                &[("catalogId", catalog_id.clone()), ("techniqueName", name)],
            )
        }
    }
}

pub fn translate_catalog_availability(
    locale: AppLocale,
    availability: CatalogAvailability,
) -> String {
    let k = match availability {
        CatalogAvailability::General => "catalog_availability_general",
        CatalogAvailability::Limited => "catalog_availability_limited",
        CatalogAvailability::Exclusive => "catalog_availability_exclusive",
    };
    t(locale, k)
}

pub fn translate_storage_error(locale: AppLocale, code: StorageErrorCode) -> String {
    match code {
        StorageErrorCode::Unavailable => t(locale, "storage_error_unavailable"),
        StorageErrorCode::ReadError => t(locale, "storage_error_read"),
        StorageErrorCode::WriteError => t(locale, "storage_error_write"),
        StorageErrorCode::DeleteError => t(locale, "storage_error_delete"),
        StorageErrorCode::MissingName => t(locale, "storage_error_missing_name"),
        StorageErrorCode::LimitReached => t_args(
            locale,
            "storage_error_limit_reached",
            &[("max", MAX_STORED_CHARACTERS.to_string())],
        ),
    }
}

pub fn translate_ninja_rank_display(locale: AppLocale, value: &str) -> String {
    if value == "Independent" {
        t(locale, "ninja_rank_independent")
    } else {
        value.to_string()
    }
}

pub fn get_markdown_labels(locale: AppLocale) -> MarkdownLabels {
    let mut category_labels = HashMap::new();
    for cat in crate::rules::TECHNIQUE_CATEGORIES {
        category_labels.insert(cat, translate_technique_category(locale, cat));
    }
    let mut rank_labels = HashMap::new();
    for rank in crate::rules::TECHNIQUE_RANKS {
        rank_labels.insert(rank, translate_technique_rank(locale, rank));
    }
    let mut effect_type_labels = HashMap::new();
    for eff in crate::rules::TECHNIQUE_EFFECT_TYPES {
        effect_type_labels.insert(eff, translate_technique_effect_type(locale, eff));
    }

    MarkdownLabels {
        default_character_name: t(locale, "default_character_name"),
        default_technique_name: t(locale, "default_technique_name"),
        profile_village: t(locale, "md_label_village"),
        profile_ninja_rank: t(locale, "md_label_ninja_rank"),
        profile_specialty: t(locale, "md_label_specialty"),
        section_stats: t(locale, "md_section_stats"),
        section_techniques: t(locale, "md_section_techniques"),
        field_catalog_id: t(locale, "md_field_catalog_id"),
        field_category: t(locale, "md_field_category"),
        field_rank: t(locale, "md_field_rank"),
        field_chakra: t(locale, "md_field_chakra"),
        field_effect_type: t(locale, "md_field_effect_type"),
        field_formula: t(locale, "md_field_formula"),
        field_description: t(locale, "md_field_description"),
        category_labels,
        rank_labels,
        effect_type_labels,
    }
}

pub fn get_localized_markdown_template(locale: AppLocale) -> String {
    let sample_draft = CharacterDraft {
        id: None,
        profile: CharacterProfile {
            name: t(locale, "md_template_character_name"),
            village: "Konohagakure".to_string(),
            ninja_rank: "Chūnin".to_string(),
            specialty: t(locale, "md_template_specialty"),
            ..CharacterProfile::default()
        },
        stats: StatsMap {
            NIN: 4.5,
            TAI: 3.5,
            GEN: 3.0,
            INT: 3.5,
            FUE: 3.0,
            AGI: 4.0,
            SM: 2.5,
            ESTAMINA: 2.0,
        },
        techniques: vec![
            CharacterTechnique::Custom(CustomTechnique {
                id: "template-tech-1".to_string(),
                name: t(locale, "md_template_tech1_name"),
                category: TechniqueCategory::Ninjutsu,
                rank: TechniqueRank::C,
                chakra_cost: "150".to_string(),
                effect_type: TechniqueEffectType::Damage,
                formula: "NIN * 1.10".to_string(),
                description: t(locale, "md_template_tech1_desc"),
            }),
            CharacterTechnique::Custom(CustomTechnique {
                id: "template-tech-2".to_string(),
                name: t(locale, "md_template_tech2_name"),
                category: TechniqueCategory::Taijutsu,
                rank: TechniqueRank::D,
                chakra_cost: "0".to_string(),
                effect_type: TechniqueEffectType::Damage,
                formula: "(TAI * 0.5) + (FUE * 0.6)".to_string(),
                description: t(locale, "md_template_tech2_desc"),
            }),
        ],
    };

    character_to_markdown(&sample_draft, &get_markdown_labels(locale), None)
}
