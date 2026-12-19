use std::collections::HashSet;
use unicode_normalization::UnicodeNormalization;

use crate::rules::constants::{
    DEFAULT_TECHNIQUE_CATEGORY, DEFAULT_TECHNIQUE_EFFECT_TYPE, DEFAULT_TECHNIQUE_RANK,
    HALF_POINT_MULTIPLIER, MARKDOWN_EMPTY_PLACEHOLDERS, MARKDOWN_STATS_HEADINGS,
    MARKDOWN_TECHNIQUES_HEADINGS, MAX_MARKDOWN_LENGTH, MAX_TECHNIQUES_PER_CHARACTER,
    MIN_STAT_VALUE, STAT_KEYS,
};
use crate::rules::formula::evaluate_technique_formula;
use crate::rules::half_points::{
    clamp_half_points, format_stat_value, from_half_points, is_valid_stat_value,
};
use crate::rules::types::{
    CatalogTechniqueRef, CatalogTechniqueSummary, CharacterDraft, CharacterProfile,
    CharacterTechnique, CustomTechnique, FormulaEvaluationResult, MarkdownCatalogResolver,
    MarkdownError, MarkdownLabels, MarkdownParseResult, MarkdownWarning, StatKey, StatsMap,
    TechniqueCategory, TechniqueEffectType, TechniqueRank,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum SectionKind {
    Profile,
    Stats,
    Techniques,
    Other,
}

#[derive(Debug, Clone, Copy)]
enum ProfileField {
    Name,
    Village,
    NinjaRank,
    Specialty,
}

#[derive(Debug, Clone, Copy)]
enum TechniqueField {
    CatalogId,
    Category,
    Rank,
    ChakraCost,
    EffectType,
    Formula,
    Description,
}

struct MutableTechnique {
    id: String,
    heading_line: usize,
    name: String,
    catalog_id: String,
    catalog_id_line: Option<usize>,
    category: TechniqueCategory,
    rank: TechniqueRank,
    chakra_cost: String,
    effect_type: TechniqueEffectType,
    formula: String,
    has_explicit_formula: bool,
    has_explicit_description: bool,
    description_lines: Vec<String>,
    in_description: bool,
}

pub fn normalize_key(raw: &str) -> String {
    let stripped: String = raw
        .nfd()
        .filter(|c| !('\u{0300}'..='\u{036f}').contains(c))
        .collect();
    stripped
        .to_lowercase()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn lookup_profile_field(key: &str) -> Option<ProfileField> {
    match key {
        "nombre" | "personaje" | "name" | "character" => Some(ProfileField::Name),
        "aldea" | "afiliacion" | "villa" | "village" | "affiliation" => Some(ProfileField::Village),
        "rango ninja" | "rango" | "ninja rank" | "rank" => Some(ProfileField::NinjaRank),
        "clan / especialidad"
        | "clan/especialidad"
        | "clan"
        | "especialidad"
        | "clan / specialty"
        | "clan/specialty"
        | "specialty"
        | "speciality" => Some(ProfileField::Specialty),
        _ => None,
    }
}

fn lookup_stat_key(key: &str) -> Option<StatKey> {
    match key {
        "nin" | "ninjutsu" => Some(StatKey::NIN),
        "tai" | "taijutsu" => Some(StatKey::TAI),
        "gen" | "genjutsu" => Some(StatKey::GEN),
        "int" | "inteligencia" | "intelligence" => Some(StatKey::INT),
        "fue" | "fuerza" | "str" | "strength" => Some(StatKey::FUE),
        "agi" | "agilidad" | "agility" => Some(StatKey::AGI),
        "sm" | "sellos de mano" | "hs" | "hand seals" => Some(StatKey::SM),
        "estamina" | "sta" | "stamina" => Some(StatKey::ESTAMINA),
        _ => None,
    }
}

fn lookup_technique_field(key: &str) -> Option<TechniqueField> {
    match key {
        "id de catalogo" | "catalogo" | "catalog id" | "catalog" => Some(TechniqueField::CatalogId),
        "categoria" | "category" => Some(TechniqueField::Category),
        "rango" | "rank" => Some(TechniqueField::Rank),
        "chakra" | "coste" | "costo" | "ch" | "chakra cost" | "cost" => {
            Some(TechniqueField::ChakraCost)
        }
        "tipo" | "tipo de efecto" | "type" | "effect type" => Some(TechniqueField::EffectType),
        "formula" | "calculo" | "calculation" => Some(TechniqueField::Formula),
        "descripcion" | "efecto" | "description" | "effect" => Some(TechniqueField::Description),
        _ => None,
    }
}

fn lookup_category_alias(key: &str) -> Option<TechniqueCategory> {
    match key {
        "ninjutsu" => Some(TechniqueCategory::Ninjutsu),
        "taijutsu" => Some(TechniqueCategory::Taijutsu),
        "genjutsu" => Some(TechniqueCategory::Genjutsu),
        "armas" | "arma" | "bukijutsu" | "kenjutsu" | "weapons" | "weapon" => {
            Some(TechniqueCategory::Weapons)
        }
        "pasiva" | "passive" => Some(TechniqueCategory::Passive),
        "otra" | "otro" | "other" => Some(TechniqueCategory::Other),
        _ => None,
    }
}

fn lookup_rank_alias(key: &str) -> Option<TechniqueRank> {
    match key {
        "e" => Some(TechniqueRank::E),
        "d" => Some(TechniqueRank::D),
        "c" => Some(TechniqueRank::C),
        "b" => Some(TechniqueRank::B),
        "a" => Some(TechniqueRank::A),
        "s" => Some(TechniqueRank::S),
        "esp" | "especial" | "spec" | "special" => Some(TechniqueRank::Special),
        _ => None,
    }
}

fn lookup_effect_type_alias(key: &str) -> Option<TechniqueEffectType> {
    match key {
        "dano" | "ataque" | "ofensiva" | "ofensivo" | "damage" | "attack" | "offensive" => {
            Some(TechniqueEffectType::Damage)
        }
        "defensa" | "escudo" | "defensiva" | "defensivo" | "defense" | "defence" | "shield"
        | "defensive" => Some(TechniqueEffectType::Defense),
        "utilidad / pasiva"
        | "utilidad/pasiva"
        | "utilidad"
        | "pasiva"
        | "apoyo"
        | "soporte"
        | "utility / passive"
        | "utility/passive"
        | "utility"
        | "passive"
        | "support" => Some(TechniqueEffectType::Utility),
        _ => None,
    }
}

fn normalize_ninja_rank(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    match normalize_key(trimmed).as_str() {
        "independiente" | "independent" => "Independent".to_string(),
        _ => trimmed.to_string(),
    }
}

fn collapse_newlines(raw: &str) -> String {
    raw.split(['\r', '\n'])
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
        .trim()
        .to_string()
}

fn strip_bullet(trimmed: &str) -> &str {
    for prefix in ["- ", "* ", "• "] {
        if let Some(rest) = trimmed.strip_prefix(prefix) {
            return rest.trim_start();
        }
    }
    trimmed
}

fn parse_key_value_line(raw_line: &str) -> Option<(String, String)> {
    let trimmed = raw_line.trim();
    if trimmed.is_empty() {
        return None;
    }
    let body = strip_bullet(trimmed);

    // **Key:** Value
    if let Some(rest) = body.strip_prefix("**")
        && let Some(idx) = rest.find(":**")
    {
        let key = rest[..idx].trim();
        let val = rest[idx + 3..].trim();
        if !key.contains('*') && !key.is_empty() {
            return Some((key.to_string(), val.to_string()));
        }
    }

    // **Key**: Value
    if let Some(rest) = body.strip_prefix("**")
        && let Some(idx) = rest.find("**:")
    {
        let key = rest[..idx].trim();
        let val = rest[idx + 3..].trim();
        if !key.contains('*') && !key.is_empty() {
            return Some((key.to_string(), val.to_string()));
        }
    }

    // Plain Key: Value
    if let Some(idx) = body.find(':') {
        let key = body[..idx].replace("**", "").trim().to_string();
        let val = body[idx + 1..].trim().to_string();
        if !key.is_empty() {
            return Some((key, val));
        }
    }

    None
}

fn is_table_separator(cell: &str) -> bool {
    !cell.is_empty() && cell.chars().all(|c| c == ':' || c == '-' || c.is_whitespace())
}

fn parse_stat_table_row(raw_line: &str) -> Option<(String, String)> {
    let trimmed = raw_line.trim();
    if !trimmed.starts_with('|') || !trimmed.ends_with('|') || trimmed.len() < 3 {
        return None;
    }
    let cells: Vec<String> = trimmed[1..trimmed.len() - 1]
        .split('|')
        .map(|cell| cell.replace("**", "").trim().to_string())
        .collect();
    if cells.len() < 2 {
        return None;
    }
    if is_table_separator(&cells[0]) && is_table_separator(&cells[1]) {
        return None;
    }
    Some((cells[0].clone(), cells[1].clone()))
}

fn is_numeric_stat_pattern(raw: &str) -> bool {
    let s = raw
        .strip_prefix('+')
        .or_else(|| raw.strip_prefix('-'))
        .unwrap_or(raw);
    if s.is_empty() {
        return false;
    }
    let mut dots = 0;
    let mut digits = 0;
    for ch in s.chars() {
        if ch.is_ascii_digit() {
            digits += 1;
        } else if ch == '.' || ch == ',' {
            dots += 1;
            if dots > 1 {
                return false;
            }
        } else {
            return false;
        }
    }
    digits > 0 && !s.ends_with('.') && !s.ends_with(',')
}

fn parse_stat_numeric_value(
    stat_key: StatKey,
    raw_value: &str,
    line: usize,
    warnings: &mut Vec<MarkdownWarning>,
) -> f64 {
    let cleaned = raw_value.replace("**", "").trim().to_string();
    if !is_numeric_stat_pattern(&cleaned) {
        warnings.push(MarkdownWarning::StatInvalidValue {
            line,
            stat_key,
            raw_value: cleaned,
        });
        return MIN_STAT_VALUE;
    }

    let numeric: f64 = match cleaned.replace(',', ".").parse::<f64>() {
        Ok(v) if v.is_finite() => v,
        _ => {
            warnings.push(MarkdownWarning::StatNonNumeric { line, stat_key });
            return MIN_STAT_VALUE;
        }
    };

    if !is_valid_stat_value(numeric) {
        let snapped = from_half_points(clamp_half_points(
            (numeric * (HALF_POINT_MULTIPLIER as f64)).round() as i32,
        ));
        warnings.push(MarkdownWarning::StatOutOfRange {
            line,
            stat_key,
            raw_value: cleaned,
            adjusted_value: format_stat_value(snapped),
        });
        return snapped;
    }

    numeric
}

fn normalize_optional_value(raw: &str) -> String {
    let trimmed = raw.trim();
    if MARKDOWN_EMPTY_PLACEHOLDERS.contains(&normalize_key(trimmed).as_str()) {
        return String::new();
    }
    trimmed.to_string()
}

fn finalize_technique(
    builder: MutableTechnique,
    catalog_resolver: Option<&dyn MarkdownCatalogResolver>,
    warnings: &mut Vec<MarkdownWarning>,
) -> CharacterTechnique {
    if !builder.catalog_id.is_empty() {
        let resolved = catalog_resolver.and_then(|r| r.get_by_id(&builder.catalog_id));
        if catalog_resolver.is_some() && resolved.is_none() {
            warnings.push(MarkdownWarning::UnknownCatalogTechnique {
                line: builder.catalog_id_line.unwrap_or(builder.heading_line),
                catalog_id: builder.catalog_id.clone(),
                technique_name: builder.name.clone(),
            });
        }
        return CharacterTechnique::Catalog(CatalogTechniqueRef {
            id: builder.id,
            catalog_id: builder.catalog_id,
            cached_name: resolved.map(|r| r.name).unwrap_or(builder.name),
        });
    }

    if let Some(resolver) = catalog_resolver
        && !builder.has_explicit_formula
        && !builder.has_explicit_description
        && let Some(matched) = resolver.find_by_exact_name(&normalize_key(&builder.name))
    {
        return CharacterTechnique::Catalog(CatalogTechniqueRef {
            id: builder.id,
            catalog_id: matched.id,
            cached_name: matched.name,
        });
    }

    let mut lines = builder.description_lines;
    while lines.first().is_some_and(|l| l.is_empty()) {
        lines.remove(0);
    }
    while lines.last().is_some_and(|l| l.is_empty()) {
        lines.pop();
    }

    CharacterTechnique::Custom(CustomTechnique {
        id: builder.id,
        name: builder.name,
        category: builder.category,
        rank: builder.rank,
        chakra_cost: builder.chakra_cost,
        effect_type: builder.effect_type,
        formula: builder.formula,
        description: lines.join("\n"),
    })
}

/// Parses bilingual (Spanish & English) NSHRPG Markdown into canonical English domain codes.
pub fn parse_character_markdown(
    markdown: &str,
    catalog_resolver: Option<&dyn MarkdownCatalogResolver>,
) -> MarkdownParseResult {
    let normalized_input = markdown.replace("\r\n", "\n").replace('\r', "\n");

    if normalized_input.trim().is_empty() {
        return MarkdownParseResult {
            ok: false,
            draft: CharacterDraft::empty(),
            errors: vec![MarkdownError::EmptyInput],
            warnings: Vec::new(),
            recognized_stats_count: 0,
            recognized_techniques_count: 0,
        };
    }

    if normalized_input.chars().count() > MAX_MARKDOWN_LENGTH {
        return MarkdownParseResult {
            ok: false,
            draft: CharacterDraft::empty(),
            errors: vec![MarkdownError::InputTooLarge {
                max_length: MAX_MARKDOWN_LENGTH,
            }],
            warnings: Vec::new(),
            recognized_stats_count: 0,
            recognized_techniques_count: 0,
        };
    }

    let mut profile = CharacterProfile::default();
    let mut stats = StatsMap::initial();
    let mut seen_stats: HashSet<StatKey> = HashSet::new();
    let mut warnings: Vec<MarkdownWarning> = Vec::new();
    let mut tech_builders: Vec<MutableTechnique> = Vec::new();

    let mut section = SectionKind::Profile;
    let mut current_tech: Option<MutableTechnique> = None;
    let mut techniques_overflow_warned = false;

    for (line_idx, line) in normalized_input.split('\n').enumerate() {
        let line_number = line_idx + 1;
        let trimmed = line.trim();

        // Top-level character title (# Name)
        if let Some(rest) = trimmed.strip_prefix("# ")
            && !trimmed.starts_with("## ")
        {
            if let Some(tech) = current_tech.take() {
                tech_builders.push(tech);
            }
            let heading_name = rest.trim();
            if !heading_name.is_empty() && profile.name.is_empty() {
                profile.name = heading_name.to_string();
            }
            continue;
        }

        // Section heading (## ...)
        if let Some(rest) = trimmed.strip_prefix("## ")
            && !trimmed.starts_with("### ")
        {
            if let Some(tech) = current_tech.take() {
                tech_builders.push(tech);
            }
            let heading_text = normalize_key(rest);
            if MARKDOWN_STATS_HEADINGS.contains(&heading_text.as_str()) {
                section = SectionKind::Stats;
            } else if MARKDOWN_TECHNIQUES_HEADINGS.contains(&heading_text.as_str()) {
                section = SectionKind::Techniques;
            } else {
                section = SectionKind::Other;
            }
            continue;
        }

        // Technique heading (### ...)
        if let Some(rest) = trimmed.strip_prefix("### ") {
            if section == SectionKind::Techniques {
                if let Some(tech) = current_tech.take() {
                    tech_builders.push(tech);
                }
                if tech_builders.len() >= MAX_TECHNIQUES_PER_CHARACTER {
                    if !techniques_overflow_warned {
                        warnings.push(MarkdownWarning::TechniquesLimitExceeded {
                            line: line_number,
                            max_techniques: MAX_TECHNIQUES_PER_CHARACTER,
                        });
                        techniques_overflow_warned = true;
                    }
                    continue;
                }
                current_tech = Some(MutableTechnique {
                    id: format!("md-tech-{}", tech_builders.len() + 1),
                    heading_line: line_number,
                    name: rest.trim().to_string(),
                    catalog_id: String::new(),
                    catalog_id_line: None,
                    category: DEFAULT_TECHNIQUE_CATEGORY,
                    rank: DEFAULT_TECHNIQUE_RANK,
                    chakra_cost: String::new(),
                    effect_type: DEFAULT_TECHNIQUE_EFFECT_TYPE,
                    formula: String::new(),
                    has_explicit_formula: false,
                    has_explicit_description: false,
                    description_lines: Vec::new(),
                    in_description: false,
                });
            }
            continue;
        }

        match section {
            SectionKind::Profile => {
                if let Some((k, v)) = parse_key_value_line(line)
                    && let Some(field) = lookup_profile_field(&normalize_key(&k))
                {
                    match field {
                        ProfileField::Name => profile.name = v,
                        ProfileField::Village => profile.village = v,
                        ProfileField::NinjaRank => profile.ninja_rank = normalize_ninja_rank(&v),
                        ProfileField::Specialty => profile.specialty = v,
                    }
                }
            }
            SectionKind::Stats => {
                let parsed = parse_stat_table_row(line).or_else(|| parse_key_value_line(line));
                if let Some((k, v)) = parsed
                    && let Some(stat_key) = lookup_stat_key(&normalize_key(&k))
                {
                    let parsed_val =
                        parse_stat_numeric_value(stat_key, &v, line_number, &mut warnings);
                    if seen_stats.contains(&stat_key) {
                        warnings.push(MarkdownWarning::StatDuplicate {
                            line: line_number,
                            stat_key,
                            value: format_stat_value(parsed_val),
                        });
                    }
                    seen_stats.insert(stat_key);
                    stats.set(stat_key, parsed_val);
                }
            }
            SectionKind::Techniques => {
                if let Some(tech) = current_tech.as_mut() {
                    let kv = parse_key_value_line(line);
                    let field_key = kv
                        .as_ref()
                        .and_then(|(k, _)| lookup_technique_field(&normalize_key(k)));

                    if let (Some((_, val)), Some(field)) = (kv, field_key) {
                        tech.in_description = false;
                        match field {
                            TechniqueField::CatalogId => {
                                tech.catalog_id = normalize_optional_value(&val);
                                tech.catalog_id_line = Some(line_number);
                            }
                            TechniqueField::Category => {
                                let raw_cat = val.trim();
                                if !raw_cat.is_empty() {
                                    if let Some(mapped) =
                                        lookup_category_alias(&normalize_key(raw_cat))
                                    {
                                        tech.category = mapped;
                                    } else {
                                        tech.category = DEFAULT_TECHNIQUE_CATEGORY;
                                        warnings.push(MarkdownWarning::UnknownTechniqueCategory {
                                            line: line_number,
                                            raw_value: raw_cat.to_string(),
                                            technique_name: tech.name.clone(),
                                            fallback: DEFAULT_TECHNIQUE_CATEGORY,
                                        });
                                    }
                                }
                            }
                            TechniqueField::Rank => {
                                let raw_rank = val.trim();
                                if !raw_rank.is_empty() {
                                    if let Some(mapped) =
                                        lookup_rank_alias(&normalize_key(raw_rank))
                                    {
                                        tech.rank = mapped;
                                    } else {
                                        tech.rank = DEFAULT_TECHNIQUE_RANK;
                                        warnings.push(MarkdownWarning::UnknownTechniqueRank {
                                            line: line_number,
                                            raw_value: raw_rank.to_string(),
                                            technique_name: tech.name.clone(),
                                            fallback: DEFAULT_TECHNIQUE_RANK,
                                        });
                                    }
                                }
                            }
                            TechniqueField::ChakraCost => {
                                tech.chakra_cost = normalize_optional_value(&val);
                            }
                            TechniqueField::EffectType => {
                                let raw_type = val.trim();
                                if !raw_type.is_empty() {
                                    if let Some(mapped) =
                                        lookup_effect_type_alias(&normalize_key(raw_type))
                                    {
                                        tech.effect_type = mapped;
                                    } else {
                                        tech.effect_type = DEFAULT_TECHNIQUE_EFFECT_TYPE;
                                        warnings.push(
                                            MarkdownWarning::UnknownTechniqueEffectType {
                                                line: line_number,
                                                raw_value: raw_type.to_string(),
                                                technique_name: tech.name.clone(),
                                                fallback: DEFAULT_TECHNIQUE_EFFECT_TYPE,
                                            },
                                        );
                                    }
                                }
                            }
                            TechniqueField::Formula => {
                                tech.formula = normalize_optional_value(&val);
                                if !tech.formula.is_empty() {
                                    tech.has_explicit_formula = true;
                                }
                            }
                            TechniqueField::Description => {
                                tech.in_description = true;
                                if !val.is_empty() {
                                    tech.has_explicit_description = true;
                                    tech.description_lines.push(val);
                                }
                            }
                        }
                        continue;
                    }

                    if tech.in_description {
                        if !trimmed.is_empty() {
                            tech.has_explicit_description = true;
                        }
                        tech.description_lines.push(if trimmed.is_empty() {
                            String::new()
                        } else {
                            line.trim_end().to_string()
                        });
                    }
                }
            }
            SectionKind::Other => {}
        }
    }

    if let Some(tech) = current_tech.take() {
        tech_builders.push(tech);
    }

    let techniques: Vec<CharacterTechnique> = tech_builders
        .into_iter()
        .map(|b| finalize_technique(b, catalog_resolver, &mut warnings))
        .collect();

    let recognized_metadata_count = [
        &profile.name,
        &profile.village,
        &profile.ninja_rank,
        &profile.specialty,
    ]
    .iter()
    .filter(|v| !v.trim().is_empty())
    .count();

    let recognized_stats_count = seen_stats.len();
    let recognized_techniques_count = techniques.len();

    if recognized_metadata_count == 0
        && recognized_stats_count == 0
        && recognized_techniques_count == 0
    {
        return MarkdownParseResult {
            ok: false,
            draft: CharacterDraft {
                id: None,
                profile,
                stats,
                techniques: Vec::new(),
            },
            errors: vec![MarkdownError::UnrecognizedFormat],
            warnings: Vec::new(),
            recognized_stats_count: 0,
            recognized_techniques_count: 0,
        };
    }

    let missing_stats: Vec<StatKey> = STAT_KEYS
        .iter()
        .copied()
        .filter(|k| !seen_stats.contains(k))
        .collect();
    if !missing_stats.is_empty() {
        warnings.push(MarkdownWarning::StatsMissing {
            stat_keys: missing_stats,
        });
    }

    for tech in &techniques {
        if let CharacterTechnique::Custom(custom) = tech
            && !custom.formula.is_empty()
            && let FormulaEvaluationResult::Error { error_code, token } =
                evaluate_technique_formula(&custom.formula, stats)
        {
            warnings.push(MarkdownWarning::InvalidTechniqueFormula {
                technique_name: custom.name.clone(),
                error_code,
                token,
            });
        }
    }

    MarkdownParseResult {
        ok: true,
        draft: CharacterDraft {
            id: None,
            profile,
            stats,
            techniques,
        },
        errors: Vec::new(),
        warnings,
        recognized_stats_count,
        recognized_techniques_count,
    }
}

pub type CatalogSummaryLookup<'a> = &'a dyn Fn(&str) -> Option<CatalogTechniqueSummary>;

pub fn character_to_markdown(
    draft: &CharacterDraft,
    labels: &MarkdownLabels,
    catalog_lookup: Option<CatalogSummaryLookup<'_>>,
) -> String {
    let mut lines: Vec<String> = Vec::new();

    let clean_name = {
        let s = collapse_newlines(&draft.profile.name);
        if s.is_empty() {
            labels.default_character_name.clone()
        } else {
            s
        }
    };
    let clean_village = collapse_newlines(&draft.profile.village);
    let clean_rank = collapse_newlines(&draft.profile.ninja_rank);
    let clean_specialty = collapse_newlines(&draft.profile.specialty);

    lines.push(format!("# {clean_name}"));

    if !clean_village.is_empty() || !clean_rank.is_empty() || !clean_specialty.is_empty() {
        lines.push(String::new());
        if !clean_village.is_empty() {
            lines.push(format!("- **{}:** {clean_village}", labels.profile_village));
        }
        if !clean_rank.is_empty() {
            lines.push(format!("- **{}:** {clean_rank}", labels.profile_ninja_rank));
        }
        if !clean_specialty.is_empty() {
            lines.push(format!(
                "- **{}:** {clean_specialty}",
                labels.profile_specialty
            ));
        }
    }

    lines.push(String::new());
    lines.push(format!("## {}", labels.section_stats));
    lines.push(String::new());
    for key in STAT_KEYS {
        lines.push(format!(
            "- **{}:** {}",
            key.as_str(),
            format_stat_value(draft.stats.get(key))
        ));
    }

    if !draft.techniques.is_empty() {
        lines.push(String::new());
        lines.push(format!("## {}", labels.section_techniques));

        for tech in &draft.techniques {
            match tech {
                CharacterTechnique::Catalog(cat_ref) => {
                    let resolved = catalog_lookup.and_then(|f| f(&cat_ref.catalog_id));
                    let raw_name = resolved
                        .as_ref()
                        .map(|r| r.name.as_str())
                        .unwrap_or(&cat_ref.cached_name);
                    let tech_name = {
                        let s = collapse_newlines(raw_name);
                        if s.is_empty() {
                            cat_ref.catalog_id.clone()
                        } else {
                            s
                        }
                    };
                    lines.push(String::new());
                    lines.push(format!("### {tech_name}"));
                    lines.push(format!(
                        "- **{}:** {}",
                        labels.field_catalog_id, cat_ref.catalog_id
                    ));
                    if let Some(summary) = resolved {
                        let resolved_chakra = collapse_newlines(&summary.chakra_cost);
                        let resolved_formula = collapse_newlines(&summary.primary_formula);
                        if let Some(cat_lbl) = labels.category_labels.get(&summary.category) {
                            lines.push(format!("- **{}:** {cat_lbl}", labels.field_category));
                        }
                        if let Some(rank_lbl) = labels.rank_labels.get(&summary.rank) {
                            lines.push(format!("- **{}:** {rank_lbl}", labels.field_rank));
                        }
                        if !resolved_chakra.is_empty() {
                            lines.push(format!(
                                "- **{}:** {resolved_chakra}",
                                labels.field_chakra
                            ));
                        }
                        if let Some(eff_lbl) = labels.effect_type_labels.get(&summary.effect_type) {
                            lines.push(format!("- **{}:** {eff_lbl}", labels.field_effect_type));
                        }
                        if !resolved_formula.is_empty() {
                            lines.push(format!(
                                "- **{}:** {resolved_formula}",
                                labels.field_formula
                            ));
                        }
                    }
                }
                CharacterTechnique::Custom(custom) => {
                    let tech_name = {
                        let s = collapse_newlines(&custom.name);
                        if s.is_empty() {
                            labels.default_technique_name.clone()
                        } else {
                            s
                        }
                    };
                    let tech_chakra = collapse_newlines(&custom.chakra_cost);
                    let tech_formula = collapse_newlines(&custom.formula);
                    let tech_desc = custom
                        .description
                        .replace("\r\n", "\n")
                        .replace('\r', "\n")
                        .trim()
                        .to_string();

                    lines.push(String::new());
                    lines.push(format!("### {tech_name}"));
                    if let Some(cat_lbl) = labels.category_labels.get(&custom.category) {
                        lines.push(format!("- **{}:** {cat_lbl}", labels.field_category));
                    }
                    if let Some(rank_lbl) = labels.rank_labels.get(&custom.rank) {
                        lines.push(format!("- **{}:** {rank_lbl}", labels.field_rank));
                    }
                    if !tech_chakra.is_empty() {
                        lines.push(format!("- **{}:** {tech_chakra}", labels.field_chakra));
                    }
                    if let Some(eff_lbl) = labels.effect_type_labels.get(&custom.effect_type) {
                        lines.push(format!("- **{}:** {eff_lbl}", labels.field_effect_type));
                    }
                    if !tech_formula.is_empty() {
                        lines.push(format!("- **{}:** {tech_formula}", labels.field_formula));
                    }
                    if !tech_desc.is_empty() {
                        lines.push(format!("- **{}:** {tech_desc}", labels.field_description));
                    }
                }
            }
        }
    }

    lines.join("\n")
}
