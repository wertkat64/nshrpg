use std::collections::HashMap;
use serde::{Deserialize, Serialize};
use crate::rules::constants::INITIAL_STAT_VALUE;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[allow(clippy::upper_case_acronyms)]
pub enum StatKey {
    NIN,
    TAI,
    GEN,
    INT,
    FUE,
    AGI,
    SM,
    ESTAMINA,
}

impl StatKey {
    pub fn as_str(&self) -> &'static str {
        match self {
            StatKey::NIN => "NIN",
            StatKey::TAI => "TAI",
            StatKey::GEN => "GEN",
            StatKey::INT => "INT",
            StatKey::FUE => "FUE",
            StatKey::AGI => "AGI",
            StatKey::SM => "SM",
            StatKey::ESTAMINA => "ESTAMINA",
        }
    }

    pub fn from_str_upper(s: &str) -> Option<Self> {
        match s {
            "NIN" => Some(StatKey::NIN),
            "TAI" => Some(StatKey::TAI),
            "GEN" => Some(StatKey::GEN),
            "INT" => Some(StatKey::INT),
            "FUE" => Some(StatKey::FUE),
            "AGI" => Some(StatKey::AGI),
            "SM" => Some(StatKey::SM),
            "ESTAMINA" => Some(StatKey::ESTAMINA),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[allow(non_snake_case)]
pub struct StatsMap {
    pub NIN: f64,
    pub TAI: f64,
    pub GEN: f64,
    pub INT: f64,
    pub FUE: f64,
    pub AGI: f64,
    pub SM: f64,
    pub ESTAMINA: f64,
}

impl Default for StatsMap {
    fn default() -> Self {
        Self::initial()
    }
}

impl StatsMap {
    pub fn initial() -> Self {
        Self {
            NIN: INITIAL_STAT_VALUE,
            TAI: INITIAL_STAT_VALUE,
            GEN: INITIAL_STAT_VALUE,
            INT: INITIAL_STAT_VALUE,
            FUE: INITIAL_STAT_VALUE,
            AGI: INITIAL_STAT_VALUE,
            SM: INITIAL_STAT_VALUE,
            ESTAMINA: INITIAL_STAT_VALUE,
        }
    }

    pub fn get(&self, key: StatKey) -> f64 {
        match key {
            StatKey::NIN => self.NIN,
            StatKey::TAI => self.TAI,
            StatKey::GEN => self.GEN,
            StatKey::INT => self.INT,
            StatKey::FUE => self.FUE,
            StatKey::AGI => self.AGI,
            StatKey::SM => self.SM,
            StatKey::ESTAMINA => self.ESTAMINA,
        }
    }

    pub fn set(&mut self, key: StatKey, value: f64) {
        match key {
            StatKey::NIN => self.NIN = value,
            StatKey::TAI => self.TAI = value,
            StatKey::GEN => self.GEN = value,
            StatKey::INT => self.INT = value,
            StatKey::FUE => self.FUE = value,
            StatKey::AGI => self.AGI = value,
            StatKey::SM => self.SM = value,
            StatKey::ESTAMINA => self.ESTAMINA = value,
        }
    }

    pub fn with(&self, key: StatKey, value: f64) -> Self {
        let mut copy = *self;
        copy.set(key, value);
        copy
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
#[allow(non_snake_case)]
pub struct StatsHalfMap {
    pub NIN: i32,
    pub TAI: i32,
    pub GEN: i32,
    pub INT: i32,
    pub FUE: i32,
    pub AGI: i32,
    pub SM: i32,
    pub ESTAMINA: i32,
}

impl StatsHalfMap {
    pub fn get(&self, key: StatKey) -> i32 {
        match key {
            StatKey::NIN => self.NIN,
            StatKey::TAI => self.TAI,
            StatKey::GEN => self.GEN,
            StatKey::INT => self.INT,
            StatKey::FUE => self.FUE,
            StatKey::AGI => self.AGI,
            StatKey::SM => self.SM,
            StatKey::ESTAMINA => self.ESTAMINA,
        }
    }

    pub fn set(&mut self, key: StatKey, value: i32) {
        match key {
            StatKey::NIN => self.NIN = value,
            StatKey::TAI => self.TAI = value,
            StatKey::GEN => self.GEN = value,
            StatKey::INT => self.INT = value,
            StatKey::FUE => self.FUE = value,
            StatKey::AGI => self.AGI = value,
            StatKey::SM => self.SM = value,
            StatKey::ESTAMINA => self.ESTAMINA = value,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum RankCode {
    #[serde(rename = "INCOMPLETE")]
    Incomplete,
    D,
    C,
    B,
    A,
    S,
    #[serde(rename = "OVER_LIMIT")]
    OverLimit,
}

impl RankCode {
    pub fn as_str(&self) -> &'static str {
        match self {
            RankCode::Incomplete => "INCOMPLETE",
            RankCode::D => "D",
            RankCode::C => "C",
            RankCode::B => "B",
            RankCode::A => "A",
            RankCode::S => "S",
            RankCode::OverLimit => "OVER_LIMIT",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RankRuleSummaryCode {
    Incomplete,
    UnderRankB,
    RankBLow,
    RankBHigh,
    RankA,
    RankS,
    OverLimit,
}

#[derive(Debug, Clone, PartialEq)]
pub struct RankInfo {
    pub code: RankCode,
    pub min_half: i32,
    pub max_half: i32,
    pub min_display: f64,
    pub max_display: f64,
    pub promotion_at: Option<i32>,
    pub promotion_marker: Option<&'static str>,
    pub rule_summary_code: RankRuleSummaryCode,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ValidationIssue {
    StatInvalid {
        stat_key: StatKey,
    },
    TotalBelowMin {
        total: String,
        points_to_min: String,
    },
    TotalAboveMax {
        total: String,
        points_over_max: String,
    },
    CapUnderRankB {
        stat_keys: Vec<StatKey>,
    },
    CapRankBLow {
        stat_keys: Vec<StatKey>,
        at45: usize,
        at50: usize,
    },
    CapRankBHigh {
        stat_keys: Vec<StatKey>,
        at45: usize,
        at50: usize,
    },
    CapRankA {
        stat_keys: Vec<StatKey>,
        at45: usize,
        at50: usize,
    },
}

impl ValidationIssue {
    pub fn code_str(&self) -> &'static str {
        match self {
            ValidationIssue::StatInvalid { .. } => "STAT_INVALID",
            ValidationIssue::TotalBelowMin { .. } => "TOTAL_BELOW_MIN",
            ValidationIssue::TotalAboveMax { .. } => "TOTAL_ABOVE_MAX",
            ValidationIssue::CapUnderRankB { .. } => "CAP_UNDER_RANK_B",
            ValidationIssue::CapRankBLow { .. } => "CAP_RANK_B_LOW",
            ValidationIssue::CapRankBHigh { .. } => "CAP_RANK_B_HIGH",
            ValidationIssue::CapRankA { .. } => "CAP_RANK_A",
        }
    }

    pub fn stat_keys(&self) -> Vec<StatKey> {
        match self {
            ValidationIssue::StatInvalid { stat_key } => vec![*stat_key],
            ValidationIssue::CapUnderRankB { stat_keys }
            | ValidationIssue::CapRankBLow { stat_keys, .. }
            | ValidationIssue::CapRankBHigh { stat_keys, .. }
            | ValidationIssue::CapRankA { stat_keys, .. } => stat_keys.clone(),
            _ => Vec::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HighStatCounts {
    pub at45: usize,
    pub at50: usize,
    pub stats_at_45: Vec<StatKey>,
    pub stats_at_50: Vec<StatKey>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DerivedAttributes {
    pub vit: i32,
    pub ch: i32,
    pub speed: i32,
    pub res_percent: u8,
    pub ref_val: u8,
    pub per_val: u8,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SpecialEffects {
    pub supplementary_items: i32,
    pub equipment_slots: i32,
    pub one_handed_seals: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub struct CalculationResult {
    pub stats: StatsMap,
    pub total: f64,
    pub total_half: i32,
    pub points_to_min: f64,
    pub points_over_max: f64,
    pub rank: RankInfo,
    pub high_stat_counts: HighStatCounts,
    pub is_valid: bool,
    pub issues: Vec<ValidationIssue>,
    pub derived: DerivedAttributes,
    pub special_effects: SpecialEffects,
}

// --- Character & Technique types ---

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "UPPERCASE")]
pub enum TechniqueCategory {
    Ninjutsu,
    Taijutsu,
    Genjutsu,
    Weapons,
    Passive,
    Other,
}

impl TechniqueCategory {
    pub fn as_str(&self) -> &'static str {
        match self {
            TechniqueCategory::Ninjutsu => "NINJUTSU",
            TechniqueCategory::Taijutsu => "TAIJUTSU",
            TechniqueCategory::Genjutsu => "GENJUTSU",
            TechniqueCategory::Weapons => "WEAPONS",
            TechniqueCategory::Passive => "PASSIVE",
            TechniqueCategory::Other => "OTHER",
        }
    }

    pub fn from_canonical(s: &str) -> Option<Self> {
        match s {
            "NINJUTSU" => Some(Self::Ninjutsu),
            "TAIJUTSU" => Some(Self::Taijutsu),
            "GENJUTSU" => Some(Self::Genjutsu),
            "WEAPONS" => Some(Self::Weapons),
            "PASSIVE" => Some(Self::Passive),
            "OTHER" => Some(Self::Other),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "UPPERCASE")]
pub enum TechniqueRank {
    E,
    D,
    C,
    B,
    A,
    S,
    Special,
}

impl TechniqueRank {
    pub fn as_str(&self) -> &'static str {
        match self {
            TechniqueRank::E => "E",
            TechniqueRank::D => "D",
            TechniqueRank::C => "C",
            TechniqueRank::B => "B",
            TechniqueRank::A => "A",
            TechniqueRank::S => "S",
            TechniqueRank::Special => "SPECIAL",
        }
    }

    pub fn from_canonical(s: &str) -> Option<Self> {
        match s {
            "E" => Some(Self::E),
            "D" => Some(Self::D),
            "C" => Some(Self::C),
            "B" => Some(Self::B),
            "A" => Some(Self::A),
            "S" => Some(Self::S),
            "SPECIAL" => Some(Self::Special),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "UPPERCASE")]
pub enum TechniqueEffectType {
    Damage,
    Defense,
    Utility,
}

impl TechniqueEffectType {
    pub fn as_str(&self) -> &'static str {
        match self {
            TechniqueEffectType::Damage => "DAMAGE",
            TechniqueEffectType::Defense => "DEFENSE",
            TechniqueEffectType::Utility => "UTILITY",
        }
    }

    pub fn from_canonical(s: &str) -> Option<Self> {
        match s {
            "DAMAGE" => Some(Self::Damage),
            "DEFENSE" => Some(Self::Defense),
            "UTILITY" => Some(Self::Utility),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CharacterProfile {
    pub name: String,
    pub village: String,
    pub ninja_rank: String,
    pub specialty: String,
    #[serde(default)]
    pub vit_bonus: i32,
    #[serde(default)]
    pub ch_bonus: i32,
    #[serde(default)]
    pub int_uses_bonus: i32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomTechnique {
    pub id: String,
    pub name: String,
    pub category: TechniqueCategory,
    pub rank: TechniqueRank,
    pub chakra_cost: String,
    pub effect_type: TechniqueEffectType,
    pub formula: String,
    pub description: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogTechniqueRef {
    pub id: String,
    pub catalog_id: String,
    pub cached_name: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum CharacterTechnique {
    Custom(CustomTechnique),
    Catalog(CatalogTechniqueRef),
}

impl CharacterTechnique {
    pub fn id(&self) -> &str {
        match self {
            CharacterTechnique::Custom(t) => &t.id,
            CharacterTechnique::Catalog(r) => &r.id,
        }
    }

    pub fn is_catalog(&self) -> bool {
        matches!(self, CharacterTechnique::Catalog(_))
    }

    pub fn as_catalog(&self) -> Option<&CatalogTechniqueRef> {
        match self {
            CharacterTechnique::Catalog(r) => Some(r),
            CharacterTechnique::Custom(_) => None,
        }
    }

    pub fn as_custom(&self) -> Option<&CustomTechnique> {
        match self {
            CharacterTechnique::Custom(t) => Some(t),
            CharacterTechnique::Catalog(_) => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CatalogTechniqueSummary {
    pub id: String,
    pub name: String,
    pub category: TechniqueCategory,
    pub rank: TechniqueRank,
    pub chakra_cost: String,
    pub effect_type: TechniqueEffectType,
    pub primary_formula: String,
}

pub trait MarkdownCatalogResolver {
    fn get_by_id(&self, id: &str) -> Option<CatalogTechniqueSummary>;
    fn find_by_exact_name(&self, _normalized_name: &str) -> Option<CatalogTechniqueSummary> {
        None
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CharacterDraft {
    pub id: Option<String>,
    pub profile: CharacterProfile,
    pub stats: StatsMap,
    pub techniques: Vec<CharacterTechnique>,
}

impl Default for CharacterDraft {
    fn default() -> Self {
        Self::empty()
    }
}

impl CharacterDraft {
    pub fn empty() -> Self {
        Self {
            id: None,
            profile: CharacterProfile::default(),
            stats: StatsMap::initial(),
            techniques: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Character {
    pub id: String,
    pub profile: CharacterProfile,
    pub stats: StatsMap,
    pub techniques: Vec<CharacterTechnique>,
    pub created_at: String,
    pub updated_at: String,
}

impl Character {
    pub fn to_draft(&self) -> CharacterDraft {
        CharacterDraft {
            id: Some(self.id.clone()),
            profile: self.profile.clone(),
            stats: self.stats,
            techniques: self.techniques.clone(),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FormulaErrorCode {
    FormulaTooLong,
    MaxDepthExceeded,
    InvalidCharacter,
    InvalidNumber,
    UnknownStat,
    UnmatchedParen,
    SyntaxError,
    DivisionByZero,
    NonFiniteResult,
}

#[derive(Debug, Clone, PartialEq)]
pub enum FormulaEvaluationResult {
    Empty,
    Ok {
        value: f64,
        formatted_value: String,
    },
    Error {
        error_code: FormulaErrorCode,
        token: Option<String>,
    },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MarkdownError {
    EmptyInput,
    InputTooLarge { max_length: usize },
    UnrecognizedFormat,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MarkdownWarning {
    StatInvalidValue {
        line: usize,
        stat_key: StatKey,
        raw_value: String,
    },
    StatNonNumeric {
        line: usize,
        stat_key: StatKey,
    },
    StatOutOfRange {
        line: usize,
        stat_key: StatKey,
        raw_value: String,
        adjusted_value: String,
    },
    StatDuplicate {
        line: usize,
        stat_key: StatKey,
        value: String,
    },
    StatsMissing {
        stat_keys: Vec<StatKey>,
    },
    TechniquesLimitExceeded {
        line: usize,
        max_techniques: usize,
    },
    UnknownTechniqueCategory {
        line: usize,
        raw_value: String,
        technique_name: String,
        fallback: TechniqueCategory,
    },
    UnknownTechniqueRank {
        line: usize,
        raw_value: String,
        technique_name: String,
        fallback: TechniqueRank,
    },
    UnknownTechniqueEffectType {
        line: usize,
        raw_value: String,
        technique_name: String,
        fallback: TechniqueEffectType,
    },
    InvalidTechniqueFormula {
        technique_name: String,
        error_code: FormulaErrorCode,
        token: Option<String>,
    },
    UnknownCatalogTechnique {
        line: usize,
        catalog_id: String,
        technique_name: String,
    },
}

#[derive(Debug, Clone, PartialEq)]
pub struct MarkdownParseResult {
    pub ok: bool,
    pub draft: CharacterDraft,
    pub errors: Vec<MarkdownError>,
    pub warnings: Vec<MarkdownWarning>,
    pub recognized_stats_count: usize,
    pub recognized_techniques_count: usize,
}

#[derive(Debug, Clone)]
pub struct MarkdownLabels {
    pub default_character_name: String,
    pub default_technique_name: String,
    pub profile_village: String,
    pub profile_ninja_rank: String,
    pub profile_specialty: String,
    pub section_stats: String,
    pub section_techniques: String,
    pub field_catalog_id: String,
    pub field_category: String,
    pub field_rank: String,
    pub field_chakra: String,
    pub field_effect_type: String,
    pub field_formula: String,
    pub field_description: String,
    pub category_labels: HashMap<TechniqueCategory, String>,
    pub rank_labels: HashMap<TechniqueRank, String>,
    pub effect_type_labels: HashMap<TechniqueEffectType, String>,
}
