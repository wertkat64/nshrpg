use serde::{Deserialize, Serialize};

use crate::rules::StatsMap;

#[derive(Debug, Clone, Copy, PartialEq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WeaponBaseValues {
    pub shuriken: f64,
    pub kunai: f64,
    pub senbon: f64,
    pub fuuma_shuriken: f64,
    pub weapon: f64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickHeaderLine {
    pub id: String,
    pub label: String,
    pub template: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AbilityTab {
    pub id: String,
    pub label: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AbilityLine {
    pub id: String,
    pub is_primary: bool,
    #[serde(default)]
    pub ch: String,
    #[serde(default)]
    pub cd: String,
    pub template: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AbilityBlock {
    pub id: String,
    pub tab_id: String,
    pub section: String,
    pub title: String,
    #[serde(default)]
    pub sm: String,
    #[serde(default)]
    pub classification: String,
    #[serde(default)]
    pub rank: String,
    #[serde(default)]
    pub notes: Vec<String>,
    pub lines: Vec<AbilityLine>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AbilitySheetData {
    pub version: u32,
    pub profile_name: String,
    #[serde(default)]
    pub village: String,
    #[serde(default)]
    pub ninja_rank: String,
    #[serde(default)]
    pub specialty: String,
    #[serde(default)]
    pub vit_bonus: i32,
    #[serde(default)]
    pub ch_bonus: i32,
    #[serde(default)]
    pub armor_res_bonus: u8,
    pub default_stats: StatsMap,
    #[serde(default)]
    pub default_weapons: WeaponBaseValues,
    #[serde(default)]
    pub quick_header_lines: Vec<QuickHeaderLine>,
    pub tabs: Vec<AbilityTab>,
    pub abilities: Vec<AbilityBlock>,
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveSheetConfig {
    pub enabled: bool,
    pub panel_open: bool,
    pub profile_character_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RenderedQuickLine {
    pub id: String,
    pub label: String,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RenderedAbilityLine {
    pub id: String,
    pub is_primary: bool,
    pub ch: String,
    pub cd: String,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RenderedAbilityBlock {
    pub id: String,
    pub tab_id: String,
    pub tab_label: String,
    pub section: String,
    pub title: String,
    pub sm: String,
    pub classification: String,
    pub rank: String,
    pub notes: Vec<String>,
    pub lines: Vec<RenderedAbilityLine>,
    pub search_haystack: String,
}
