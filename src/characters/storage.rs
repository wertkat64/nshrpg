use std::collections::HashSet;
use serde::Serialize;
use serde_json::Value;
use unicode_normalization::UnicodeNormalization;

use crate::characters::constants::{
    CHARACTER_STORAGE_KEY, CHARACTER_STORAGE_SCHEMA_VERSION, DEFAULT_EXPORT_FILENAME_SLUG,
    MAX_CATALOG_ID_LENGTH, MAX_DESCRIPTION_LENGTH, MAX_STORED_CHARACTERS, MAX_TEXT_FIELD_LENGTH,
    SUPPORTED_STORAGE_SCHEMA_VERSIONS, StorageErrorCode,
};
use crate::rules::{
    CatalogTechniqueRef, Character, CharacterDraft, CharacterProfile, CharacterTechnique,
    CustomTechnique, DEFAULT_TECHNIQUE_CATEGORY, DEFAULT_TECHNIQUE_EFFECT_TYPE,
    DEFAULT_TECHNIQUE_RANK, HALF_POINT_MULTIPLIER, MAX_FORMULA_LENGTH,
    MAX_TECHNIQUES_PER_CHARACTER, MIN_STAT_VALUE, STAT_KEYS, StatsMap, TechniqueCategory,
    TechniqueEffectType, TechniqueRank, clamp_half_points, from_half_points,
};
use crate::storage_util::{BrowserStorage, StorageLike};
use crate::time_util::{generate_id, is_valid_iso_timestamp, now_iso_string};

#[derive(Debug, Clone, PartialEq)]
pub struct StorageLoadResult {
    pub characters: Vec<Character>,
    pub recovered_from_corruption: bool,
    pub error_code: Option<StorageErrorCode>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct StorageUpsertResult {
    pub ok: bool,
    pub characters: Vec<Character>,
    pub character: Option<Character>,
    pub error_code: Option<StorageErrorCode>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct StorageDeleteResult {
    pub ok: bool,
    pub characters: Vec<Character>,
    pub error_code: Option<StorageErrorCode>,
}

#[derive(Serialize)]
struct StorageEnvelope<'a> {
    version: u32,
    characters: &'a [Character],
}

fn truncate_chars(s: &str, max_len: usize) -> String {
    s.chars().take(max_len).collect()
}

fn sanitize_string(val: Option<&Value>, max_len: usize) -> String {
    val.and_then(|v| v.as_str())
        .map(|s| truncate_chars(s.trim(), max_len))
        .unwrap_or_default()
}

fn sanitize_multiline_string(val: Option<&Value>, max_len: usize) -> String {
    val.and_then(|v| v.as_str())
        .map(|s| {
            let unified = s.replace("\r\n", "\n").replace('\r', "\n");
            truncate_chars(unified.trim(), max_len)
        })
        .unwrap_or_default()
}

fn sanitize_iso_timestamp(val: Option<&Value>, fallback: &str) -> String {
    match val.and_then(|v| v.as_str()) {
        Some(s) if is_valid_iso_timestamp(s) => s.trim().to_string(),
        _ => fallback.to_string(),
    }
}

fn sanitize_stats_value(raw: Option<&Value>) -> StatsMap {
    let mut stats = StatsMap::initial();
    let Some(obj) = raw.and_then(|v| v.as_object()) else {
        return stats;
    };
    for key in STAT_KEYS {
        let candidate = obj.get(key.as_str()).and_then(|v| v.as_f64());
        if let Some(val) = candidate
            && val.is_finite()
        {
            let clamped = clamp_half_points((val * (HALF_POINT_MULTIPLIER as f64)).round() as i32);
            stats.set(key, from_half_points(clamped));
        } else {
            stats.set(key, MIN_STAT_VALUE);
        }
    }
    stats
}

fn sanitize_stats_map(stats: StatsMap) -> StatsMap {
    let mut out = StatsMap::initial();
    for key in STAT_KEYS {
        let val = stats.get(key);
        if val.is_finite() {
            let clamped = clamp_half_points((val * (HALF_POINT_MULTIPLIER as f64)).round() as i32);
            out.set(key, from_half_points(clamped));
        } else {
            out.set(key, MIN_STAT_VALUE);
        }
    }
    out
}

fn migrate_ninja_rank(raw: &str) -> String {
    if raw == "Independiente" {
        "Independent".to_string()
    } else {
        raw.to_string()
    }
}

const MIN_DERIVED_BONUS: i32 = -5_000;
const MAX_DERIVED_BONUS: i32 = 50_000;
const MIN_INT_USES_BONUS: i32 = -20;
const MAX_INT_USES_BONUS: i32 = 20;

fn clamp_derived_bonus(val: i32) -> i32 {
    val.clamp(MIN_DERIVED_BONUS, MAX_DERIVED_BONUS)
}

fn clamp_int_uses_bonus(val: i32) -> i32 {
    val.clamp(MIN_INT_USES_BONUS, MAX_INT_USES_BONUS)
}

fn sanitize_bonus_value(val: Option<&Value>) -> i32 {
    val.and_then(|v| v.as_i64())
        .map(|n| clamp_derived_bonus(n.clamp(MIN_DERIVED_BONUS as i64, MAX_DERIVED_BONUS as i64) as i32))
        .unwrap_or(0)
}

fn sanitize_int_uses_bonus_value(val: Option<&Value>) -> i32 {
    val.and_then(|v| v.as_i64())
        .map(|n| clamp_int_uses_bonus(n.clamp(MIN_INT_USES_BONUS as i64, MAX_INT_USES_BONUS as i64) as i32))
        .unwrap_or(0)
}

fn sanitize_profile_value(raw: Option<&Value>) -> CharacterProfile {
    let obj = raw.and_then(|v| v.as_object());
    let raw_rank = sanitize_string(obj.and_then(|o| o.get("ninjaRank")), MAX_TEXT_FIELD_LENGTH);
    CharacterProfile {
        name: sanitize_string(obj.and_then(|o| o.get("name")), MAX_TEXT_FIELD_LENGTH),
        village: sanitize_string(obj.and_then(|o| o.get("village")), MAX_TEXT_FIELD_LENGTH),
        ninja_rank: migrate_ninja_rank(&raw_rank),
        specialty: sanitize_string(obj.and_then(|o| o.get("specialty")), MAX_TEXT_FIELD_LENGTH),
        vit_bonus: sanitize_bonus_value(obj.and_then(|o| o.get("vitBonus"))),
        ch_bonus: sanitize_bonus_value(obj.and_then(|o| o.get("chBonus"))),
        int_uses_bonus: sanitize_int_uses_bonus_value(obj.and_then(|o| o.get("intUsesBonus"))),
    }
}

fn sanitize_profile(profile: &CharacterProfile) -> CharacterProfile {
    let raw_rank = truncate_chars(profile.ninja_rank.trim(), MAX_TEXT_FIELD_LENGTH);
    CharacterProfile {
        name: truncate_chars(profile.name.trim(), MAX_TEXT_FIELD_LENGTH),
        village: truncate_chars(profile.village.trim(), MAX_TEXT_FIELD_LENGTH),
        ninja_rank: migrate_ninja_rank(&raw_rank),
        specialty: truncate_chars(profile.specialty.trim(), MAX_TEXT_FIELD_LENGTH),
        vit_bonus: clamp_derived_bonus(profile.vit_bonus),
        ch_bonus: clamp_derived_bonus(profile.ch_bonus),
        int_uses_bonus: clamp_int_uses_bonus(profile.int_uses_bonus),
    }
}

fn migrate_category(raw: Option<&Value>) -> TechniqueCategory {
    let Some(s) = raw.and_then(|v| v.as_str()) else {
        return DEFAULT_TECHNIQUE_CATEGORY;
    };
    if let Some(canonical) = TechniqueCategory::from_canonical(s) {
        return canonical;
    }
    match s {
        "Ninjutsu" => TechniqueCategory::Ninjutsu,
        "Taijutsu" => TechniqueCategory::Taijutsu,
        "Genjutsu" => TechniqueCategory::Genjutsu,
        "Armas" => TechniqueCategory::Weapons,
        "Pasiva" => TechniqueCategory::Passive,
        "Otra" => TechniqueCategory::Other,
        _ => DEFAULT_TECHNIQUE_CATEGORY,
    }
}

fn migrate_rank(raw: Option<&Value>) -> TechniqueRank {
    let Some(s) = raw.and_then(|v| v.as_str()) else {
        return DEFAULT_TECHNIQUE_RANK;
    };
    if let Some(canonical) = TechniqueRank::from_canonical(s) {
        return canonical;
    }
    match s {
        "Especial" => TechniqueRank::Special,
        _ => DEFAULT_TECHNIQUE_RANK,
    }
}

fn migrate_effect_type(raw: Option<&Value>) -> TechniqueEffectType {
    let Some(s) = raw.and_then(|v| v.as_str()) else {
        return DEFAULT_TECHNIQUE_EFFECT_TYPE;
    };
    if let Some(canonical) = TechniqueEffectType::from_canonical(s) {
        return canonical;
    }
    match s {
        "Daño" => TechniqueEffectType::Damage,
        "Defensa" => TechniqueEffectType::Defense,
        "Utilidad / Pasiva" => TechniqueEffectType::Utility,
        _ => DEFAULT_TECHNIQUE_EFFECT_TYPE,
    }
}

fn is_valid_catalog_id(id: &str) -> bool {
    if id.is_empty() || id.len() > MAX_CATALOG_ID_LENGTH {
        return false;
    }
    let mut chars = id.chars();
    let Some(first) = chars.next() else {
        return false;
    };
    if !(first.is_ascii_lowercase() || first.is_ascii_digit()) {
        return false;
    }
    chars.all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '/' || c == '-')
}

fn sanitize_tech_id(raw_id: &str, used_ids: &mut HashSet<String>) -> String {
    let mut id = truncate_chars(raw_id.trim(), MAX_TEXT_FIELD_LENGTH);
    if id.is_empty() || used_ids.contains(&id) {
        id = generate_id("tech");
    }
    used_ids.insert(id.clone());
    id
}

fn sanitize_techniques_value(raw: Option<&Value>) -> (Vec<CharacterTechnique>, bool) {
    let Some(arr) = raw.and_then(|v| v.as_array()) else {
        return (Vec::new(), raw.is_some());
    };
    let mut used_ids = HashSet::new();
    let mut used_catalog_ids = HashSet::new();
    let mut sanitized = Vec::new();
    let mut had_invalid = false;

    for item in arr {
        if sanitized.len() >= MAX_TECHNIQUES_PER_CHARACTER {
            break;
        }
        let Some(obj) = item.as_object() else {
            had_invalid = true;
            continue;
        };

        let kind = obj.get("kind").and_then(|v| v.as_str());
        match kind {
            Some("catalog") => {
                let raw_cat_id = obj
                    .get("catalogId")
                    .and_then(|v| v.as_str())
                    .map(|s| s.trim())
                    .unwrap_or("");
                if !is_valid_catalog_id(raw_cat_id) {
                    had_invalid = true;
                    continue;
                }
                if !used_catalog_ids.insert(raw_cat_id.to_string()) {
                    continue;
                }
                let raw_id = obj.get("id").and_then(|v| v.as_str()).unwrap_or("");
                let id = sanitize_tech_id(raw_id, &mut used_ids);
                sanitized.push(CharacterTechnique::Catalog(CatalogTechniqueRef {
                    id,
                    catalog_id: raw_cat_id.to_string(),
                    cached_name: sanitize_string(obj.get("cachedName"), MAX_TEXT_FIELD_LENGTH),
                }));
            }
            None | Some("custom") => {
                let raw_id = obj.get("id").and_then(|v| v.as_str()).unwrap_or("");
                let id = sanitize_tech_id(raw_id, &mut used_ids);
                sanitized.push(CharacterTechnique::Custom(CustomTechnique {
                    id,
                    name: sanitize_string(obj.get("name"), MAX_TEXT_FIELD_LENGTH),
                    category: migrate_category(obj.get("category")),
                    rank: migrate_rank(obj.get("rank")),
                    chakra_cost: sanitize_string(obj.get("chakraCost"), MAX_TEXT_FIELD_LENGTH),
                    effect_type: migrate_effect_type(obj.get("effectType")),
                    formula: sanitize_string(obj.get("formula"), MAX_FORMULA_LENGTH),
                    description: sanitize_multiline_string(
                        obj.get("description"),
                        MAX_DESCRIPTION_LENGTH,
                    ),
                }));
            }
            _ => {
                had_invalid = true;
            }
        }
    }

    (sanitized, had_invalid)
}

fn sanitize_draft_techniques(list: &[CharacterTechnique]) -> Vec<CharacterTechnique> {
    let mut used_ids = HashSet::new();
    let mut used_catalog_ids = HashSet::new();
    let mut out = Vec::new();

    for tech in list {
        if out.len() >= MAX_TECHNIQUES_PER_CHARACTER {
            break;
        }
        match tech {
            CharacterTechnique::Catalog(r) => {
                let cat_id = r.catalog_id.trim();
                if !is_valid_catalog_id(cat_id) || !used_catalog_ids.insert(cat_id.to_string()) {
                    continue;
                }
                let id = sanitize_tech_id(&r.id, &mut used_ids);
                out.push(CharacterTechnique::Catalog(CatalogTechniqueRef {
                    id,
                    catalog_id: cat_id.to_string(),
                    cached_name: truncate_chars(r.cached_name.trim(), MAX_TEXT_FIELD_LENGTH),
                }));
            }
            CharacterTechnique::Custom(c) => {
                let id = sanitize_tech_id(&c.id, &mut used_ids);
                let desc = c.description.replace("\r\n", "\n").replace('\r', "\n");
                out.push(CharacterTechnique::Custom(CustomTechnique {
                    id,
                    name: truncate_chars(c.name.trim(), MAX_TEXT_FIELD_LENGTH),
                    category: c.category,
                    rank: c.rank,
                    chakra_cost: truncate_chars(c.chakra_cost.trim(), MAX_TEXT_FIELD_LENGTH),
                    effect_type: c.effect_type,
                    formula: truncate_chars(c.formula.trim(), MAX_FORMULA_LENGTH),
                    description: truncate_chars(desc.trim(), MAX_DESCRIPTION_LENGTH),
                }));
            }
        }
    }

    out
}

fn sanitize_stored_character(raw: &Value) -> (Option<Character>, bool) {
    let Some(obj) = raw.as_object() else {
        return (None, true);
    };
    let id = sanitize_string(obj.get("id"), MAX_TEXT_FIELD_LENGTH);
    if id.is_empty() {
        return (None, true);
    }
    let epoch_iso = "1970-01-01T00:00:00.000Z";
    let created_at = sanitize_iso_timestamp(obj.get("createdAt"), epoch_iso);
    let updated_at = sanitize_iso_timestamp(obj.get("updatedAt"), &created_at);
    let (techniques, had_invalid) = sanitize_techniques_value(obj.get("techniques"));

    (
        Some(Character {
            id,
            profile: sanitize_profile_value(obj.get("profile")),
            stats: sanitize_stats_value(obj.get("stats")),
            techniques,
            created_at,
            updated_at,
        }),
        had_invalid,
    )
}

fn sort_by_updated_desc(chars: &mut [Character]) {
    chars.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
}

fn write_envelope(storage: &mut dyn StorageLike, characters: &[Character]) -> bool {
    let envelope = StorageEnvelope {
        version: CHARACTER_STORAGE_SCHEMA_VERSION,
        characters,
    };
    let Ok(json) = serde_json::to_string(&envelope) else {
        return false;
    };
    storage.set_item(CHARACTER_STORAGE_KEY, &json).is_ok()
}

pub fn load_characters_from(storage: Option<&dyn StorageLike>) -> StorageLoadResult {
    let Some(target) = storage else {
        return StorageLoadResult {
            characters: Vec::new(),
            recovered_from_corruption: false,
            error_code: Some(StorageErrorCode::Unavailable),
        };
    };

    let raw = match target.get_item(CHARACTER_STORAGE_KEY) {
        Ok(Some(s)) if !s.trim().is_empty() => s,
        Ok(_) => {
            return StorageLoadResult {
                characters: Vec::new(),
                recovered_from_corruption: false,
                error_code: None,
            };
        }
        Err(_) => {
            return StorageLoadResult {
                characters: Vec::new(),
                recovered_from_corruption: false,
                error_code: Some(StorageErrorCode::ReadError),
            };
        }
    };

    let parsed: Value = match serde_json::from_str(&raw) {
        Ok(v) => v,
        Err(_) => {
            return StorageLoadResult {
                characters: Vec::new(),
                recovered_from_corruption: true,
                error_code: None,
            };
        }
    };

    let Some(obj) = parsed.as_object() else {
        return StorageLoadResult {
            characters: Vec::new(),
            recovered_from_corruption: true,
            error_code: None,
        };
    };

    let version_ok = obj
        .get("version")
        .and_then(|v| v.as_u64())
        .is_some_and(|ver| SUPPORTED_STORAGE_SCHEMA_VERSIONS.contains(&(ver as u32)));

    let Some(raw_chars) = obj.get("characters").and_then(|v| v.as_array()) else {
        return StorageLoadResult {
            characters: Vec::new(),
            recovered_from_corruption: true,
            error_code: None,
        };
    };

    if !version_ok {
        return StorageLoadResult {
            characters: Vec::new(),
            recovered_from_corruption: true,
            error_code: None,
        };
    }

    let mut seen_ids = HashSet::new();
    let mut valid_chars = Vec::new();
    let mut had_invalid = false;

    for item in raw_chars {
        if valid_chars.len() >= MAX_STORED_CHARACTERS {
            had_invalid = true;
            break;
        }
        let (sanitized, item_invalid) = sanitize_stored_character(item);
        if item_invalid {
            had_invalid = true;
        }
        let Some(ch) = sanitized else {
            had_invalid = true;
            continue;
        };
        if !seen_ids.insert(ch.id.clone()) {
            had_invalid = true;
            continue;
        }
        valid_chars.push(ch);
    }

    sort_by_updated_desc(&mut valid_chars);

    StorageLoadResult {
        characters: valid_chars,
        recovered_from_corruption: had_invalid,
        error_code: None,
    }
}

pub fn upsert_character_in(
    draft: &CharacterDraft,
    storage: Option<&mut dyn StorageLike>,
) -> StorageUpsertResult {
    let Some(target) = storage else {
        return StorageUpsertResult {
            ok: false,
            characters: Vec::new(),
            character: None,
            error_code: Some(StorageErrorCode::Unavailable),
        };
    };

    let current = load_characters_from(Some(&*target));
    if let Some(err) = current.error_code {
        return StorageUpsertResult {
            ok: false,
            characters: current.characters,
            character: None,
            error_code: Some(err),
        };
    }

    let clean_name = truncate_chars(draft.profile.name.trim(), MAX_TEXT_FIELD_LENGTH);
    if clean_name.is_empty() {
        return StorageUpsertResult {
            ok: false,
            characters: current.characters,
            character: None,
            error_code: Some(StorageErrorCode::MissingName),
        };
    }

    let requested_id = draft
        .id
        .as_deref()
        .map(|s| truncate_chars(s.trim(), MAX_TEXT_FIELD_LENGTH))
        .unwrap_or_default();

    let existing = if !requested_id.is_empty() {
        current.characters.iter().find(|c| c.id == requested_id)
    } else {
        None
    };

    if existing.is_none() && current.characters.len() >= MAX_STORED_CHARACTERS {
        return StorageUpsertResult {
            ok: false,
            characters: current.characters,
            character: None,
            error_code: Some(StorageErrorCode::LimitReached),
        };
    }

    let now_iso = now_iso_string();
    let id = if !requested_id.is_empty() {
        requested_id
    } else {
        generate_id("char")
    };
    let created_at = existing
        .map(|c| c.created_at.clone())
        .unwrap_or_else(|| now_iso.clone());

    let mut clean_profile = sanitize_profile(&draft.profile);
    clean_profile.name = clean_name;

    let sanitized_char = Character {
        id: id.clone(),
        profile: clean_profile,
        stats: sanitize_stats_map(draft.stats),
        techniques: sanitize_draft_techniques(&draft.techniques),
        created_at,
        updated_at: now_iso,
    };

    let mut next_chars: Vec<Character> = Vec::with_capacity(current.characters.len() + 1);
    next_chars.push(sanitized_char.clone());
    for c in &current.characters {
        if c.id != id {
            next_chars.push(c.clone());
        }
    }
    sort_by_updated_desc(&mut next_chars);

    if !write_envelope(target, &next_chars) {
        return StorageUpsertResult {
            ok: false,
            characters: current.characters,
            character: None,
            error_code: Some(StorageErrorCode::WriteError),
        };
    }

    StorageUpsertResult {
        ok: true,
        characters: next_chars,
        character: Some(sanitized_char),
        error_code: None,
    }
}

pub fn delete_character_in(
    id: &str,
    storage: Option<&mut dyn StorageLike>,
) -> StorageDeleteResult {
    let Some(target) = storage else {
        return StorageDeleteResult {
            ok: false,
            characters: Vec::new(),
            error_code: Some(StorageErrorCode::Unavailable),
        };
    };

    let current = load_characters_from(Some(&*target));
    if let Some(err) = current.error_code {
        return StorageDeleteResult {
            ok: false,
            characters: current.characters,
            error_code: Some(err),
        };
    }

    let next_chars: Vec<Character> = current
        .characters
        .iter()
        .filter(|c| c.id != id)
        .cloned()
        .collect();

    if !write_envelope(target, &next_chars) {
        return StorageDeleteResult {
            ok: false,
            characters: current.characters,
            error_code: Some(StorageErrorCode::DeleteError),
        };
    }

    StorageDeleteResult {
        ok: true,
        characters: next_chars,
        error_code: None,
    }
}

pub fn load_characters() -> StorageLoadResult {
    if !BrowserStorage::is_available() {
        return StorageLoadResult {
            characters: Vec::new(),
            recovered_from_corruption: false,
            error_code: Some(StorageErrorCode::Unavailable),
        };
    }
    let storage = BrowserStorage;
    load_characters_from(Some(&storage))
}

pub fn upsert_character(draft: &CharacterDraft) -> StorageUpsertResult {
    if !BrowserStorage::is_available() {
        return StorageUpsertResult {
            ok: false,
            characters: Vec::new(),
            character: None,
            error_code: Some(StorageErrorCode::Unavailable),
        };
    }
    let mut storage = BrowserStorage;
    upsert_character_in(draft, Some(&mut storage))
}

pub fn delete_character(id: &str) -> StorageDeleteResult {
    if !BrowserStorage::is_available() {
        return StorageDeleteResult {
            ok: false,
            characters: Vec::new(),
            error_code: Some(StorageErrorCode::Unavailable),
        };
    }
    let mut storage = BrowserStorage;
    delete_character_in(id, Some(&mut storage))
}

/// Converts a character name into a safe lowercase ASCII filename slug without extension.
pub fn slugify_filename(name: &str) -> String {
    let stripped: String = name
        .nfd()
        .filter(|c| !('\u{0300}'..='\u{036f}').contains(c))
        .collect();
    let lower = stripped.to_lowercase();
    let mut slug = String::new();
    let mut prev_dash = true;
    for ch in lower.chars() {
        if ch.is_ascii_alphanumeric() {
            slug.push(ch);
            prev_dash = false;
        } else if !prev_dash {
            slug.push('-');
            prev_dash = true;
        }
    }
    let trimmed = slug.trim_matches('-');
    let capped: String = trimmed.chars().take(64).collect();
    let final_slug = capped.trim_end_matches('-');
    if final_slug.is_empty() {
        DEFAULT_EXPORT_FILENAME_SLUG.to_string()
    } else {
        final_slug.to_string()
    }
}
