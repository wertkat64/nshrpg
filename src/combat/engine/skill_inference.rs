use std::collections::HashSet;
use std::sync::OnceLock;
use regex::Regex;

use crate::catalog::requirements::{
    normalize_search_text, score_search_partial, score_search_text,
};
use crate::catalog::types::{CatalogIndex, CatalogTechnique};
use crate::combat::constants::{
    DEFAULT_TOOL_KIT_PRESETS, FLEE_COMMAND_ID, MIN_SKILL_SUGGESTION_QUERY_CHARS,
    REACTION_COMMAND_ID_FRAGMENTS, SAIGO_LOW_CH_FORCED_COST, ToolKitPreset,
};
use crate::combat::engine::cooldowns::{
    extract_catalog_cooldown_presets, format_cooldown_spec_short, preset_key_to_spec,
    spec_to_preset_key,
};
use crate::combat::engine::durations::{
    extract_catalog_duration_specs, format_duration_spec_short,
};
use crate::combat::types::{
    CombatTokenKind, CooldownPresetKey, DerivedCombatantState, DurationKind, DurationSpec,
};
use crate::i18n::AppLocale;
use crate::rules::{
    CharacterTechnique, FormulaEvaluationResult, StatsMap, TechniqueCategory, TechniqueEffectType,
    evaluate_technique_formula,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EssentialActionKey {
    TakeDamage,
    Heal,
    Evade,
    Defend,
    Release,
    Attack,
    Flee,
}

impl EssentialActionKey {
    pub fn as_str(&self) -> &'static str {
        match self {
            EssentialActionKey::TakeDamage => "take-damage",
            EssentialActionKey::Heal => "heal",
            EssentialActionKey::Evade => "evade",
            EssentialActionKey::Defend => "defend",
            EssentialActionKey::Release => "release",
            EssentialActionKey::Attack => "attack",
            EssentialActionKey::Flee => "flee",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct InferredSkillDefaults {
    pub skill_key: String,
    pub skill_name: String,
    pub token_kind: CombatTokenKind,
    pub ch_cost: i32,
    pub has_ch_cost: bool,
    pub cooldown_preset_key: CooldownPresetKey,
    pub duration_spec: DurationSpec,
    pub duration_options: Vec<DurationSpec>,
    pub consumes_action: bool,
    pub consumes_nca: bool,
    pub is_anticipation: bool,
    pub consumes_int_tool: bool,
    pub is_flee_action: bool,
    pub is_healing_skill: bool,
    pub suggested_heal_amount: Option<i32>,
}

#[derive(Debug, Clone, Copy)]
pub struct EssentialActionPreset {
    pub key: EssentialActionKey,
    pub skill_key: &'static str,
    pub label_es: &'static str,
    pub label_en: &'static str,
    pub ch_cost: i32,
    pub has_ch_cost: bool,
    pub cooldown_preset_key: CooldownPresetKey,
    pub consumes_action: bool,
    pub consumes_int_tool: bool,
    pub is_flee_action: bool,
}

pub const ESSENTIAL_ACTIONS: &[EssentialActionPreset] = &[
    EssentialActionPreset {
        key: EssentialActionKey::TakeDamage,
        skill_key: "essential:take-damage",
        label_es: "Recibe daño",
        label_en: "Take Damage",
        ch_cost: 0,
        has_ch_cost: false,
        cooldown_preset_key: CooldownPresetKey::None,
        consumes_action: false,
        consumes_int_tool: false,
        is_flee_action: false,
    },
    EssentialActionPreset {
        key: EssentialActionKey::Heal,
        skill_key: "essential:heal",
        label_es: "Curación",
        label_en: "Heal",
        ch_cost: 0,
        has_ch_cost: false,
        cooldown_preset_key: CooldownPresetKey::None,
        consumes_action: false,
        consumes_int_tool: false,
        is_flee_action: false,
    },
    EssentialActionPreset {
        key: EssentialActionKey::Evade,
        skill_key: "essential:evade",
        label_es: "Evadir",
        label_en: "Evade",
        ch_cost: 0,
        has_ch_cost: true,
        cooldown_preset_key: CooldownPresetKey::None,
        consumes_action: false,
        consumes_int_tool: false,
        is_flee_action: false,
    },
    EssentialActionPreset {
        key: EssentialActionKey::Defend,
        skill_key: "essential:defend",
        label_es: "Defender / Bloqueo",
        label_en: "Defend / Block",
        ch_cost: 0,
        has_ch_cost: true,
        cooldown_preset_key: CooldownPresetKey::None,
        consumes_action: false,
        consumes_int_tool: false,
        is_flee_action: false,
    },
    EssentialActionPreset {
        key: EssentialActionKey::Release,
        skill_key: "essential:release",
        label_es: "Liberar",
        label_en: "Release",
        ch_cost: 0,
        has_ch_cost: true,
        cooldown_preset_key: CooldownPresetKey::None,
        consumes_action: true,
        consumes_int_tool: false,
        is_flee_action: false,
    },
    EssentialActionPreset {
        key: EssentialActionKey::Attack,
        skill_key: "essential:attack",
        label_es: "Atacar",
        label_en: "Basic Attack",
        ch_cost: 0,
        has_ch_cost: true,
        cooldown_preset_key: CooldownPresetKey::None,
        consumes_action: true,
        consumes_int_tool: false,
        is_flee_action: false,
    },
    EssentialActionPreset {
        key: EssentialActionKey::Flee,
        skill_key: "essential:flee",
        label_es: "Huir",
        label_en: "Flee",
        ch_cost: 0,
        has_ch_cost: false,
        cooldown_preset_key: CooldownPresetKey::None,
        consumes_action: false,
        consumes_int_tool: false,
        is_flee_action: true,
    },
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SkillSuggestionSource {
    Sheet,
    Essential,
    Tool,
    Glossary,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SkillSuggestion {
    pub key: String,
    pub source: SkillSuggestionSource,
    pub label: String,
    pub sublabel: String,
    pub defaults: InferredSkillDefaults,
}

fn defense_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"(?i)defens|evasi|anulaci|reflexi|deflexi").unwrap())
}

fn anticipation_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"(?i)anticip").unwrap())
}

fn offensive_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"(?i)ofensiv").unwrap())
}

fn passive_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"(?i)pasiv").unwrap())
}

fn nca_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"(?i)no consume acci[oó]n|sin consumir acci[oó]n|\[nca\]").unwrap()
    })
}

fn int_tool_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"(?i)\[usos?\s+int\]|herramienta suplementaria").unwrap())
}

fn supp_type_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"(?i)arma\s+suplementaria").unwrap())
}

fn heal_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"(?i)shousen|shosen|chiyudama|curaci[oó]n|curar|recupera.{0,24}(?:vit|vida|vitalidad)|sana").unwrap()
    })
}

fn compute_suggested_heal(formula: Option<&str>, stats: Option<StatsMap>) -> Option<i32> {
    let expr = formula?;
    let s = stats?;
    if let FormulaEvaluationResult::Ok { value, .. } = evaluate_technique_formula(expr, s)
        && value > 0.0
    {
        return Some(value.round() as i32);
    }
    None
}

fn apply_saigo_floor(base_ch: i32, consumes_action: bool, is_saigo_low_ch: bool) -> i32 {
    if is_saigo_low_ch && consumes_action && base_ch == 0 {
        SAIGO_LOW_CH_FORCED_COST
    } else {
        base_ch.max(0)
    }
}

fn matches_int_tool_preset(name: &str) -> bool {
    let norm = normalize_search_text(name);
    if norm.is_empty() {
        return false;
    }
    DEFAULT_TOOL_KIT_PRESETS.iter().any(|preset| {
        preset.consumes_int_tool
            && (normalize_search_text(preset.name) == norm
                || norm.contains(&preset.key.replace('-', " ")))
    })
}

pub fn get_essential_action_label(preset: &EssentialActionPreset, locale: AppLocale) -> &'static str {
    match locale {
        AppLocale::En => preset.label_en,
        AppLocale::Es => preset.label_es,
    }
}

pub fn infer_from_essential_action(
    preset: &EssentialActionPreset,
    locale: AppLocale,
    is_saigo_low_ch: bool,
) -> InferredSkillDefaults {
    let ch_cost = apply_saigo_floor(preset.ch_cost, preset.consumes_action, is_saigo_low_ch);
    InferredSkillDefaults {
        skill_key: preset.skill_key.to_string(),
        skill_name: get_essential_action_label(preset, locale).to_string(),
        token_kind: CombatTokenKind::Essential,
        ch_cost,
        has_ch_cost: preset.has_ch_cost || ch_cost > 0,
        cooldown_preset_key: preset.cooldown_preset_key,
        duration_spec: DurationSpec::default(),
        duration_options: Vec::new(),
        consumes_action: preset.consumes_action,
        consumes_nca: false,
        is_anticipation: false,
        consumes_int_tool: preset.consumes_int_tool,
        is_flee_action: preset.is_flee_action,
        is_healing_skill: preset.key == EssentialActionKey::Heal,
        suggested_heal_amount: None,
    }
}

pub fn infer_from_tool_preset(
    preset: &ToolKitPreset,
    is_saigo_low_ch: bool,
) -> InferredSkillDefaults {
    let ch_cost = apply_saigo_floor(preset.chakra_cost, preset.consumes_action, is_saigo_low_ch);
    InferredSkillDefaults {
        skill_key: format!("tool-{}", preset.key),
        skill_name: preset.name.to_string(),
        token_kind: CombatTokenKind::Tool,
        ch_cost,
        has_ch_cost: true,
        cooldown_preset_key: CooldownPresetKey::None,
        duration_spec: DurationSpec::default(),
        duration_options: Vec::new(),
        consumes_action: preset.consumes_action,
        consumes_nca: preset.consumes_nca,
        is_anticipation: false,
        consumes_int_tool: preset.consumes_int_tool,
        is_flee_action: false,
        is_healing_skill: false,
        suggested_heal_amount: None,
    }
}

pub fn infer_from_catalog_technique(
    tech: &CatalogTechnique,
    is_saigo_low_ch: bool,
    stats: Option<StatsMap>,
) -> InferredSkillDefaults {
    let presets = extract_catalog_cooldown_presets(&tech.description);
    let cooldown_preset_key = presets
        .first()
        .map(|p| spec_to_preset_key(p.spec))
        .unwrap_or(CooldownPresetKey::None);
    let duration_options = extract_catalog_duration_specs(&tech.description);
    let duration_spec = duration_options.first().copied().unwrap_or_default();

    let is_passive = tech.category == TechniqueCategory::Passive
        || tech.types.iter().any(|t| passive_re().is_match(t));

    let is_defensive_or_reaction = tech.effect_type == TechniqueEffectType::Defense
        || tech.types.iter().any(|t| defense_re().is_match(t))
        || REACTION_COMMAND_ID_FRAGMENTS
            .iter()
            .any(|frag| tech.id.contains(frag));

    let is_explicit_nca = nca_re().is_match(&tech.description);

    let consumes_action = !(is_passive || is_defensive_or_reaction || is_explicit_nca);
    let consumes_nca = !consumes_action && !is_passive && !is_defensive_or_reaction && is_explicit_nca;
    let is_anticipation = consumes_action
        && tech.types.iter().any(|t| anticipation_re().is_match(t))
        && !tech.types.iter().any(|t| offensive_re().is_match(t));
    let consumes_int_tool = matches_int_tool_preset(&tech.name)
        || tech.types.iter().any(|t| supp_type_re().is_match(t))
        || int_tool_re().is_match(&tech.description);
    let is_flee_action = tech.id == FLEE_COMMAND_ID;
    let base_ch = tech.chakra_cost_number.unwrap_or(0);
    let token_kind = if is_passive {
        CombatTokenKind::Passive
    } else if consumes_int_tool {
        CombatTokenKind::Tool
    } else {
        CombatTokenKind::Skill
    };

    let combined = format!("{} {}", tech.name, tech.description);
    let is_healing_skill =
        tech.effect_type != TechniqueEffectType::Damage && heal_re().is_match(&combined);
    let first_evaluable = tech
        .formulas
        .iter()
        .find(|f| f.evaluable)
        .map(|f| f.expression.as_str());
    let suggested_heal_amount = if is_healing_skill {
        compute_suggested_heal(first_evaluable, stats)
    } else {
        None
    };

    let ch_cost = apply_saigo_floor(base_ch, consumes_action, is_saigo_low_ch);
    let has_ch_cost = if is_passive {
        ch_cost > 0
    } else {
        tech.chakra_cost_number.is_some() || ch_cost > 0
    };

    InferredSkillDefaults {
        skill_key: tech.id.clone(),
        skill_name: tech.name.clone(),
        token_kind,
        ch_cost,
        has_ch_cost,
        cooldown_preset_key,
        duration_spec,
        duration_options,
        consumes_action,
        consumes_nca,
        is_anticipation,
        consumes_int_tool,
        is_flee_action,
        is_healing_skill,
        suggested_heal_amount,
    }
}

pub fn infer_from_sheet_technique(
    tech: &CharacterTechnique,
    catalog_index: Option<&CatalogIndex>,
    is_saigo_low_ch: bool,
    stats: Option<StatsMap>,
) -> InferredSkillDefaults {
    match tech {
        CharacterTechnique::Catalog(cat_ref) => {
            if let Some(catalog_tech) = catalog_index.and_then(|idx| idx.by_id.get(&cat_ref.catalog_id))
            {
                return infer_from_catalog_technique(catalog_tech, is_saigo_low_ch, stats);
            }
            let consumes_int_tool = matches_int_tool_preset(&cat_ref.cached_name);
            let is_healing_skill = heal_re().is_match(&cat_ref.cached_name);
            let skill_name = if cat_ref.cached_name.is_empty() {
                cat_ref.catalog_id.clone()
            } else {
                cat_ref.cached_name.clone()
            };
            let ch_cost = apply_saigo_floor(0, true, is_saigo_low_ch);
            InferredSkillDefaults {
                skill_key: cat_ref.catalog_id.clone(),
                skill_name,
                token_kind: if consumes_int_tool {
                    CombatTokenKind::Tool
                } else {
                    CombatTokenKind::Skill
                },
                ch_cost,
                has_ch_cost: ch_cost > 0,
                cooldown_preset_key: CooldownPresetKey::None,
                duration_spec: DurationSpec::default(),
                duration_options: Vec::new(),
                consumes_action: true,
                consumes_nca: false,
                is_anticipation: false,
                consumes_int_tool,
                is_flee_action: cat_ref.catalog_id == FLEE_COMMAND_ID,
                is_healing_skill,
                suggested_heal_amount: None,
            }
        }
        CharacterTechnique::Custom(custom) => {
            let presets = extract_catalog_cooldown_presets(&custom.description);
            let cooldown_preset_key = presets
                .first()
                .map(|p| spec_to_preset_key(p.spec))
                .unwrap_or(CooldownPresetKey::None);
            let duration_options = extract_catalog_duration_specs(&custom.description);
            let duration_spec = duration_options.first().copied().unwrap_or_default();

            let is_passive = custom.category == TechniqueCategory::Passive;
            let is_defense = custom.effect_type == TechniqueEffectType::Defense;
            let is_explicit_nca = nca_re().is_match(&custom.description);
            let consumes_action = !(is_passive || is_defense || is_explicit_nca);
            let consumes_nca = !consumes_action && !is_passive && !is_defense && is_explicit_nca;
            let consumes_int_tool = matches_int_tool_preset(&custom.name)
                || int_tool_re().is_match(&custom.description);
            let parsed_ch = parse_sheet_chakra_cost(&custom.chakra_cost);
            let base_ch = parsed_ch.unwrap_or(0);
            let ch_cost = apply_saigo_floor(base_ch, consumes_action, is_saigo_low_ch);
            let has_ch_cost = if is_passive {
                ch_cost > 0
            } else {
                parsed_ch.is_some() || ch_cost > 0
            };
            let token_kind = if is_passive {
                CombatTokenKind::Passive
            } else if consumes_int_tool {
                CombatTokenKind::Tool
            } else {
                CombatTokenKind::Skill
            };
            let combined = format!("{} {}", custom.name, custom.description);
            let is_healing_skill =
                custom.effect_type != TechniqueEffectType::Damage && heal_re().is_match(&combined);
            let suggested_heal_amount = if is_healing_skill {
                compute_suggested_heal(Some(&custom.formula), stats)
            } else {
                None
            };

            InferredSkillDefaults {
                skill_key: format!("sheet-{}", custom.id),
                skill_name: custom.name.clone(),
                token_kind,
                ch_cost,
                has_ch_cost,
                cooldown_preset_key,
                duration_spec,
                duration_options,
                consumes_action,
                consumes_nca,
                is_anticipation: false,
                consumes_int_tool,
                is_flee_action: false,
                is_healing_skill,
                suggested_heal_amount,
            }
        }
    }
}

fn parse_sheet_chakra_cost(raw: &str) -> Option<i32> {
    let trimmed = raw.trim().trim_matches(['[', ']']).trim();
    if trimmed.is_empty() {
        return None;
    }
    let first = trimmed.split_whitespace().next()?;
    let numeric = first
        .trim_end_matches(|c: char| c.eq_ignore_ascii_case(&'c') || c.eq_ignore_ascii_case(&'h'));
    numeric
        .parse::<f64>()
        .ok()
        .filter(|v| v.is_finite() && *v >= 0.0)
        .map(|v| v.round() as i32)
}

fn score_match(haystack: &str, query: &str) -> f64 {
    score_search_text(haystack, query)
}

fn source_priority(source: SkillSuggestionSource) -> f64 {
    match source {
        SkillSuggestionSource::Sheet => 40.0,
        SkillSuggestionSource::Essential => 30.0,
        SkillSuggestionSource::Tool => 20.0,
        SkillSuggestionSource::Glossary => 10.0,
    }
}

fn format_suggestion_sublabel(
    defaults: &InferredSkillDefaults,
    locale: AppLocale,
    prefix: Option<&str>,
) -> String {
    let mut parts: Vec<String> = Vec::new();
    if let Some(p) = prefix {
        parts.push(p.to_string());
    }
    if defaults.token_kind == CombatTokenKind::Passive {
        parts.push(match locale {
            AppLocale::En => "Passive".to_string(),
            AppLocale::Es => "Pasiva".to_string(),
        });
    } else if defaults.consumes_int_tool {
        parts.push("INT".to_string());
    }
    if defaults.consumes_nca {
        parts.push("NCA 1/R".to_string());
    } else if !defaults.consumes_action && defaults.token_kind != CombatTokenKind::Passive {
        parts.push(match locale {
            AppLocale::En => "Free".to_string(),
            AppLocale::Es => "Libre".to_string(),
        });
    }
    if defaults.is_healing_skill {
        if let Some(heal) = defaults.suggested_heal_amount {
            parts.push(format!("+{heal} VIT"));
        } else {
            parts.push("+VIT".to_string());
        }
    }
    if defaults.has_ch_cost || defaults.ch_cost > 0 {
        parts.push(format!("{} CH", defaults.ch_cost));
    }
    if defaults.duration_options.len() >= 2 {
        let joined = defaults
            .duration_options
            .iter()
            .map(|spec| format_duration_spec_short(*spec, locale))
            .collect::<Vec<_>>()
            .join(" / ");
        parts.push(joined);
    } else if defaults.duration_spec.kind != DurationKind::None {
        parts.push(format_duration_spec_short(defaults.duration_spec, locale));
    }
    if defaults.cooldown_preset_key != CooldownPresetKey::None {
        parts.push(format_cooldown_spec_short(preset_key_to_spec(
            defaults.cooldown_preset_key,
        )));
    }
    parts.join(" · ")
}

pub fn clean_skill_query(query: &str) -> &str {
    query
        .trim_start_matches(|c: char| c.is_whitespace() || matches!(c, '*' | '+' | '-' | '/'))
        .trim()
}

pub fn search_skill_suggestions(
    query: &str,
    combatant: &DerivedCombatantState,
    catalog_index: Option<&CatalogIndex>,
    locale: AppLocale,
    limit: usize,
) -> Vec<SkillSuggestion> {
    let cleaned = clean_skill_query(query);
    if cleaned.chars().count() < MIN_SKILL_SUGGESTION_QUERY_CHARS {
        return Vec::new();
    }
    let norm_query = normalize_search_text(cleaned);
    if norm_query.chars().count() < MIN_SKILL_SUGGESTION_QUERY_CHARS {
        return Vec::new();
    }

    enum Candidate<'a> {
        Sheet(&'a CharacterTechnique),
        Essential(&'a EssentialActionPreset),
        Tool(&'a ToolKitPreset),
        Glossary(&'a CatalogTechnique),
    }

    struct ScoredCandidate<'a> {
        score: f64,
        key: String,
        sort_label: &'a str,
        candidate: Candidate<'a>,
    }

    let mut candidates: Vec<ScoredCandidate<'_>> = Vec::new();
    let mut seen_keys: HashSet<String> = HashSet::new();

    // 1. Sheet techniques (lightweight scoring before inference)
    for tech in &combatant.roster.sheet_techniques {
        let (key, raw_name, catalog_extra) = match tech {
            CharacterTechnique::Catalog(r) => {
                let extra = catalog_index
                    .and_then(|idx| idx.search_text_by_id.get(&r.catalog_id))
                    .map(|s| s.as_str())
                    .unwrap_or("");
                let name = catalog_index
                    .and_then(|idx| idx.by_id.get(&r.catalog_id))
                    .map(|t| t.name.as_str())
                    .filter(|s| !s.is_empty())
                    .unwrap_or(if r.cached_name.is_empty() {
                        r.catalog_id.as_str()
                    } else {
                        r.cached_name.as_str()
                    });
                (r.catalog_id.clone(), name, extra)
            }
            CharacterTechnique::Custom(c) => (format!("sheet-{}", c.id), c.name.as_str(), ""),
        };
        if seen_keys.contains(&key) {
            continue;
        }
        let norm_name = normalize_search_text(raw_name);
        let match_score = score_match(&norm_name, &norm_query)
            .max(score_match(catalog_extra, &norm_query) * 0.8);
        if match_score > 0.0 {
            seen_keys.insert(key.clone());
            candidates.push(ScoredCandidate {
                score: source_priority(SkillSuggestionSource::Sheet) + match_score,
                key,
                sort_label: raw_name,
                candidate: Candidate::Sheet(tech),
            });
        }
    }

    // 2. Built-in essentials
    for preset in ESSENTIAL_ACTIONS {
        let match_score = score_match(&normalize_search_text(preset.label_es), &norm_query)
            .max(score_match(&normalize_search_text(preset.label_en), &norm_query));
        if match_score > 0.0 && seen_keys.insert(preset.skill_key.to_string()) {
            candidates.push(ScoredCandidate {
                score: source_priority(SkillSuggestionSource::Essential) + match_score,
                key: preset.skill_key.to_string(),
                sort_label: get_essential_action_label(preset, locale),
                candidate: Candidate::Essential(preset),
            });
        }
    }

    // 3. Tools
    for tool in DEFAULT_TOOL_KIT_PRESETS {
        let match_score = score_match(&normalize_search_text(tool.name), &norm_query);
        let tool_key = format!("tool-{}", tool.key);
        if match_score > 0.0 && seen_keys.insert(tool_key.clone()) {
            candidates.push(ScoredCandidate {
                score: source_priority(SkillSuggestionSource::Tool) + match_score,
                key: tool_key,
                sort_label: tool.name,
                candidate: Candidate::Tool(tool),
            });
        }
    }

    // 4. Official glossary catalog (pre-normalized names, deferred regex inference!)
    if let Some(idx) = catalog_index {
        for (i, tech) in idx.techniques.iter().enumerate() {
            if seen_keys.contains(&tech.id) {
                continue;
            }
            let name_score = if let Some(names) = idx.normalized_names.get(i) {
                score_match(&names.name, &norm_query)
                    .max(score_match(&names.romaji, &norm_query))
                    .max(score_match(&names.spanish, &norm_query))
            } else {
                score_match(&normalize_search_text(&tech.name), &norm_query)
            };
            let full_score = if name_score > 0.0 {
                name_score
            } else {
                let search_text = idx
                    .search_text_by_id
                    .get(&tech.id)
                    .map(|s| s.as_str())
                    .unwrap_or("");
                score_match(search_text, &norm_query) * 0.6
            };
            if full_score > 0.0 {
                seen_keys.insert(tech.id.clone());
                candidates.push(ScoredCandidate {
                    score: source_priority(SkillSuggestionSource::Glossary) + full_score,
                    key: tech.id.clone(),
                    sort_label: &tech.name,
                    candidate: Candidate::Glossary(tech),
                });
            }
        }
    }

    // 5. Partial multi-word fallback when full matches are scarce (e.g. "doton chekuidan" -> closest Doton techniques)
    if candidates.len() < 3 && norm_query.contains(' ') {
        for tech in &combatant.roster.sheet_techniques {
            let (key, raw_name) = match tech {
                CharacterTechnique::Catalog(r) => {
                    let name = catalog_index
                        .and_then(|idx| idx.by_id.get(&r.catalog_id))
                        .map(|t| t.name.as_str())
                        .filter(|s| !s.is_empty())
                        .unwrap_or(if r.cached_name.is_empty() {
                            r.catalog_id.as_str()
                        } else {
                            r.cached_name.as_str()
                        });
                    (r.catalog_id.clone(), name)
                }
                CharacterTechnique::Custom(c) => (format!("sheet-{}", c.id), c.name.as_str()),
            };
            if seen_keys.contains(&key) {
                continue;
            }
            let p_score = score_search_partial(&normalize_search_text(raw_name), &norm_query);
            if p_score > 0.0 {
                seen_keys.insert(key.clone());
                candidates.push(ScoredCandidate {
                    score: p_score + 5.0,
                    key,
                    sort_label: raw_name,
                    candidate: Candidate::Sheet(tech),
                });
            }
        }

        if let Some(idx) = catalog_index {
            for (i, tech) in idx.techniques.iter().enumerate() {
                if seen_keys.contains(&tech.id) {
                    continue;
                }
                let p_score = if let Some(names) = idx.normalized_names.get(i) {
                    score_search_partial(&names.name, &norm_query)
                        .max(score_search_partial(&names.romaji, &norm_query))
                        .max(score_search_partial(&names.spanish, &norm_query))
                } else {
                    score_search_partial(&normalize_search_text(&tech.name), &norm_query)
                };
                if p_score > 0.0 {
                    seen_keys.insert(tech.id.clone());
                    candidates.push(ScoredCandidate {
                        score: p_score,
                        key: tech.id.clone(),
                        sort_label: &tech.name,
                        candidate: Candidate::Glossary(tech),
                    });
                }
            }
        }
    }

    candidates.sort_by(|a, b| {
        b.score
            .partial_cmp(&a.score)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| a.sort_label.cmp(b.sort_label))
    });

    // Run full inference (cooldown/duration/heal regexes) ONLY on the final top `limit` winners!
    candidates
        .into_iter()
        .take(limit)
        .map(|item| match item.candidate {
            Candidate::Sheet(tech) => {
                let defaults = infer_from_sheet_technique(
                    tech,
                    catalog_index,
                    combatant.is_saigo_low_ch,
                    combatant.roster.stats,
                );
                let sublabel = format_suggestion_sublabel(&defaults, locale, None);
                let label = defaults.skill_name.clone();
                SkillSuggestion {
                    key: item.key,
                    source: SkillSuggestionSource::Sheet,
                    label,
                    sublabel,
                    defaults,
                }
            }
            Candidate::Essential(preset) => {
                let defaults =
                    infer_from_essential_action(preset, locale, combatant.is_saigo_low_ch);
                let sublabel = format_suggestion_sublabel(&defaults, locale, None);
                let label = defaults.skill_name.clone();
                SkillSuggestion {
                    key: item.key,
                    source: SkillSuggestionSource::Essential,
                    label,
                    sublabel,
                    defaults,
                }
            }
            Candidate::Tool(tool) => {
                let defaults = infer_from_tool_preset(tool, combatant.is_saigo_low_ch);
                let sublabel = format_suggestion_sublabel(&defaults, locale, None);
                let label = defaults.skill_name.clone();
                SkillSuggestion {
                    key: item.key,
                    source: SkillSuggestionSource::Tool,
                    label,
                    sublabel,
                    defaults,
                }
            }
            Candidate::Glossary(tech) => {
                let defaults = infer_from_catalog_technique(
                    tech,
                    combatant.is_saigo_low_ch,
                    combatant.roster.stats,
                );
                let sublabel = format_suggestion_sublabel(&defaults, locale, Some(&tech.branch));
                SkillSuggestion {
                    key: item.key,
                    source: SkillSuggestionSource::Glossary,
                    label: tech.name.clone(),
                    sublabel,
                    defaults,
                }
            }
        })
        .collect()
}
