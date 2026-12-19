use serde::Serialize;
use serde_json::Value;

use crate::ability_sheet::constants::{
    ABILITY_SHEET_DATA_STORAGE_KEY, ABILITY_SHEET_STORAGE_KEY, ABILITY_SHEET_STORAGE_VERSION,
    MAX_ABILITY_SHEET_JSON_BYTES, MAX_PROFILE_ID_LENGTH,
};
use crate::ability_sheet::types::{AbilitySheetData, ActiveSheetConfig};
use crate::storage_util::{BrowserStorage, StorageLike};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct StorageEnvelope<'a> {
    version: u32,
    config: &'a ActiveSheetConfig,
}

fn sanitize_profile_id(raw: Option<&Value>) -> Option<String> {
    raw.and_then(|v| v.as_str())
        .map(|s| s.trim().chars().take(MAX_PROFILE_ID_LENGTH).collect::<String>())
        .filter(|s| !s.is_empty())
}

pub fn load_active_sheet_config_from(storage: Option<&dyn StorageLike>) -> ActiveSheetConfig {
    let Some(target) = storage else {
        return ActiveSheetConfig::default();
    };
    let Ok(Some(raw)) = target.get_item(ABILITY_SHEET_STORAGE_KEY) else {
        return ActiveSheetConfig::default();
    };
    if raw.trim().is_empty() {
        return ActiveSheetConfig::default();
    }
    let Ok(parsed) = serde_json::from_str::<Value>(&raw) else {
        return ActiveSheetConfig::default();
    };
    let Some(obj) = parsed.as_object() else {
        return ActiveSheetConfig::default();
    };
    let version_ok = obj
        .get("version")
        .and_then(|v| v.as_u64())
        .is_some_and(|v| v as u32 == ABILITY_SHEET_STORAGE_VERSION);
    if !version_ok {
        return ActiveSheetConfig::default();
    }
    let Some(cfg) = obj.get("config").and_then(|v| v.as_object()) else {
        return ActiveSheetConfig::default();
    };

    let enabled = cfg
        .get("enabled")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let panel_open = enabled
        && cfg
            .get("panelOpen")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
    let profile_character_id = sanitize_profile_id(cfg.get("profileCharacterId"));

    ActiveSheetConfig {
        enabled,
        panel_open,
        profile_character_id,
    }
}

pub fn save_active_sheet_config_to(
    config: &ActiveSheetConfig,
    storage: Option<&mut dyn StorageLike>,
) -> bool {
    let Some(target) = storage else {
        return false;
    };
    let clean = ActiveSheetConfig {
        enabled: config.enabled,
        panel_open: config.enabled && config.panel_open,
        profile_character_id: config
            .profile_character_id
            .as_deref()
            .map(|s| s.trim().chars().take(MAX_PROFILE_ID_LENGTH).collect::<String>())
            .filter(|s| !s.is_empty()),
    };
    let envelope = StorageEnvelope {
        version: ABILITY_SHEET_STORAGE_VERSION,
        config: &clean,
    };
    let Ok(json) = serde_json::to_string(&envelope) else {
        return false;
    };
    target.set_item(ABILITY_SHEET_STORAGE_KEY, &json).is_ok()
}

pub fn load_active_sheet_config() -> ActiveSheetConfig {
    if !BrowserStorage::is_available() {
        return ActiveSheetConfig::default();
    }
    let storage = BrowserStorage;
    load_active_sheet_config_from(Some(&storage))
}

pub fn save_active_sheet_config(config: &ActiveSheetConfig) -> bool {
    if !BrowserStorage::is_available() {
        return false;
    }
    let mut storage = BrowserStorage;
    save_active_sheet_config_to(config, Some(&mut storage))
}

/// Validate and parse a user-supplied personal ability sheet JSON payload.
pub fn parse_ability_sheet_json(raw: &str) -> Result<AbilitySheetData, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("empty".to_string());
    }
    if trimmed.len() > MAX_ABILITY_SHEET_JSON_BYTES {
        return Err("too_large".to_string());
    }
    let parsed: AbilitySheetData =
        serde_json::from_str(trimmed).map_err(|err| format!("json: {err}"))?;
    if parsed.version != ABILITY_SHEET_STORAGE_VERSION {
        return Err(format!("unsupported version {}", parsed.version));
    }
    if parsed.profile_name.trim().is_empty() {
        return Err("missing profileName".to_string());
    }
    if parsed.tabs.is_empty() || parsed.abilities.is_empty() {
        return Err("missing tabs or abilities".to_string());
    }
    Ok(parsed)
}

pub fn load_ability_sheet_data_from(storage: Option<&dyn StorageLike>) -> Option<AbilitySheetData> {
    let target = storage?;
    let raw = target.get_item(ABILITY_SHEET_DATA_STORAGE_KEY).ok()??;
    parse_ability_sheet_json(&raw).ok()
}

pub fn save_ability_sheet_data_to(
    sheet: &AbilitySheetData,
    storage: Option<&mut dyn StorageLike>,
) -> bool {
    let Some(target) = storage else {
        return false;
    };
    let Ok(json) = serde_json::to_string(sheet) else {
        return false;
    };
    target
        .set_item(ABILITY_SHEET_DATA_STORAGE_KEY, &json)
        .is_ok()
}

pub fn clear_ability_sheet_data_in(storage: Option<&mut dyn StorageLike>) -> bool {
    let Some(target) = storage else {
        return false;
    };
    target.remove_item(ABILITY_SHEET_DATA_STORAGE_KEY).is_ok()
}

pub fn load_ability_sheet_data() -> Option<AbilitySheetData> {
    if !BrowserStorage::is_available() {
        return None;
    }
    let storage = BrowserStorage;
    load_ability_sheet_data_from(Some(&storage))
}

pub fn save_ability_sheet_data(sheet: &AbilitySheetData) -> bool {
    if !BrowserStorage::is_available() {
        return false;
    }
    let mut storage = BrowserStorage;
    save_ability_sheet_data_to(sheet, Some(&mut storage))
}

pub fn clear_ability_sheet_data() -> bool {
    if !BrowserStorage::is_available() {
        return false;
    }
    let mut storage = BrowserStorage;
    clear_ability_sheet_data_in(Some(&mut storage))
}
