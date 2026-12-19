use crate::rules::types::{
    RankCode, RankRuleSummaryCode, StatKey, TechniqueCategory, TechniqueEffectType, TechniqueRank,
};

// --- Stats ---
pub const HALF_POINT_MULTIPLIER: i32 = 2;
pub const MIN_STAT_HALF: i32 = 1; // 0.5
pub const MAX_STAT_HALF: i32 = 10; // 5.0
pub const STEP_STAT_HALF: i32 = 1; // 0.5

pub const MIN_STAT_VALUE: f64 = 0.5;
pub const MAX_STAT_VALUE: f64 = 5.0;
pub const STEP_STAT_VALUE: f64 = 0.5;
pub const INITIAL_STAT_VALUE: f64 = MIN_STAT_VALUE;

pub const STAT_KEYS: [StatKey; 8] = [
    StatKey::NIN,
    StatKey::TAI,
    StatKey::GEN,
    StatKey::INT,
    StatKey::FUE,
    StatKey::AGI,
    StatKey::SM,
    StatKey::ESTAMINA,
];

// --- Ranks ---
pub const MIN_TOTAL_HALF: i32 = 30; // 15.0 — Rank D minimum
pub const MAX_TOTAL_HALF: i32 = 71; // 35.5 — Rank S maximum
pub const MIN_TOTAL_VALUE: f64 = 15.0;
pub const MAX_TOTAL_VALUE: f64 = 35.5;
pub const MAX_POSSIBLE_TOTAL_HALF: i32 = 80;

pub const STAT_CAP_45_HALF: i32 = 9; // 4.5
pub const STAT_CAP_50_HALF: i32 = 10; // 5.0

pub const RANK_B_MIN_HALF: i32 = 40; // 20.0
pub const RANK_B_HIGH_MIN_HALF: i32 = 48; // 24.0
pub const RANK_A_MIN_HALF: i32 = 52; // 26.0
pub const RANK_S_MIN_HALF: i32 = 62; // 31.0

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CapOption {
    pub max45: usize,
    pub max50: usize,
}

pub const CAP_UNDER_RANK_B: &[CapOption] = &[CapOption { max45: 0, max50: 0 }];
pub const CAP_RANK_B_LOW: &[CapOption] = &[
    CapOption { max45: 2, max50: 0 },
    CapOption { max45: 0, max50: 1 },
];
pub const CAP_RANK_B_HIGH: &[CapOption] = &[CapOption { max45: 2, max50: 1 }];
pub const CAP_RANK_A: &[CapOption] = &[
    CapOption { max45: 4, max50: 1 },
    CapOption { max45: 2, max50: 2 },
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RankDefinition {
    pub code: RankCode,
    pub min_half: i32,
    pub max_half: i32,
    pub promotion_at: Option<i32>,
    pub promotion_marker: Option<&'static str>,
    pub rule_summary_code: RankRuleSummaryCode,
}

pub const RANK_DEFINITIONS: &[RankDefinition] = &[
    RankDefinition {
        code: RankCode::Incomplete,
        min_half: 0,
        max_half: MIN_TOTAL_HALF - 1,
        promotion_at: None,
        promotion_marker: None,
        rule_summary_code: RankRuleSummaryCode::Incomplete,
    },
    RankDefinition {
        code: RankCode::D,
        min_half: MIN_TOTAL_HALF,
        max_half: 31,
        promotion_at: None,
        promotion_marker: None,
        rule_summary_code: RankRuleSummaryCode::UnderRankB,
    },
    RankDefinition {
        code: RankCode::C,
        min_half: 32,
        max_half: RANK_B_MIN_HALF - 1,
        promotion_at: None,
        promotion_marker: None,
        rule_summary_code: RankRuleSummaryCode::UnderRankB,
    },
    RankDefinition {
        code: RankCode::B,
        min_half: RANK_B_MIN_HALF,
        max_half: RANK_A_MIN_HALF - 1,
        promotion_at: Some(20),
        promotion_marker: Some("20*"),
        rule_summary_code: RankRuleSummaryCode::RankBLow,
    },
    RankDefinition {
        code: RankCode::A,
        min_half: RANK_A_MIN_HALF,
        max_half: RANK_S_MIN_HALF - 1,
        promotion_at: Some(26),
        promotion_marker: Some("26*"),
        rule_summary_code: RankRuleSummaryCode::RankA,
    },
    RankDefinition {
        code: RankCode::S,
        min_half: RANK_S_MIN_HALF,
        max_half: MAX_TOTAL_HALF,
        promotion_at: Some(31),
        promotion_marker: Some("31*"),
        rule_summary_code: RankRuleSummaryCode::RankS,
    },
    RankDefinition {
        code: RankCode::OverLimit,
        min_half: MAX_TOTAL_HALF + 1,
        max_half: MAX_POSSIBLE_TOTAL_HALF,
        promotion_at: None,
        promotion_marker: None,
        rule_summary_code: RankRuleSummaryCode::OverLimit,
    },
];

// --- Derived ---
pub const VIT_BASE: i32 = 1500;
pub const VIT_PER_FUE_HALF: i32 = 75;
pub const CH_PER_ESTAMINA_HALF: i32 = 50;
pub const CH_PER_SM_HALF: i32 = 25;
pub const SPEED_BASE: i32 = 5;

pub const EQUIPMENT_SLOTS_BASE: i32 = 1;
pub const ONE_HANDED_SEALS_SM_HALF: i32 = 10;

pub const RES_THRESHOLDS: &[(i32, u8)] = &[(10, 25), (9, 20), (6, 10), (0, 0)];
pub const REF_THRESHOLDS: &[(i32, u8)] = &[(9, 3), (6, 2), (0, 1)];
pub const PER_THRESHOLDS: &[(i32, u8)] = &[(9, 3), (6, 2), (0, 1)];

// --- Techniques ---
pub const STAT_FORMULA_MULTIPLIER: f64 = 100.0;
pub const MAX_FORMULA_LENGTH: usize = 200;
pub const MAX_FORMULA_DEPTH: usize = 16;
pub const MAX_TECHNIQUES_PER_CHARACTER: usize = 100;

pub const TECHNIQUE_CATEGORIES: [TechniqueCategory; 6] = [
    TechniqueCategory::Ninjutsu,
    TechniqueCategory::Taijutsu,
    TechniqueCategory::Genjutsu,
    TechniqueCategory::Weapons,
    TechniqueCategory::Passive,
    TechniqueCategory::Other,
];

pub const TECHNIQUE_RANKS: [TechniqueRank; 7] = [
    TechniqueRank::E,
    TechniqueRank::D,
    TechniqueRank::C,
    TechniqueRank::B,
    TechniqueRank::A,
    TechniqueRank::S,
    TechniqueRank::Special,
];

pub const TECHNIQUE_EFFECT_TYPES: [TechniqueEffectType; 3] = [
    TechniqueEffectType::Damage,
    TechniqueEffectType::Defense,
    TechniqueEffectType::Utility,
];

pub const DEFAULT_TECHNIQUE_CATEGORY: TechniqueCategory = TechniqueCategory::Other;
pub const DEFAULT_TECHNIQUE_RANK: TechniqueRank = TechniqueRank::D;
pub const DEFAULT_TECHNIQUE_EFFECT_TYPE: TechniqueEffectType = TechniqueEffectType::Utility;

// --- Markdown ---
pub const MAX_MARKDOWN_LENGTH: usize = 100_000;

pub const MARKDOWN_STATS_HEADINGS: &[&str] = &[
    "stats",
    "estadisticas",
    "atributos",
    "statistics",
    "attributes",
];

pub const MARKDOWN_TECHNIQUES_HEADINGS: &[&str] = &[
    "tecnicas",
    "habilidades",
    "jutsus",
    "techniques",
    "abilities",
    "skills",
    "jutsu",
];

pub const MARKDOWN_EMPTY_PLACEHOLDERS: &[&str] = &["-", "n/a", "ninguna", "ninguno", "none"];
