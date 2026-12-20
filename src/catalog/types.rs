use std::collections::HashMap;
use serde::{Deserialize, Serialize};

use crate::rules::{StatKey, TechniqueCategory, TechniqueEffectType, TechniqueRank};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "UPPERCASE")]
pub enum CatalogAvailability {
    General,
    Limited,
    Exclusive,
}

impl CatalogAvailability {
    pub fn as_str(&self) -> &'static str {
        match self {
            CatalogAvailability::General => "GENERAL",
            CatalogAvailability::Limited => "LIMITED",
            CatalogAvailability::Exclusive => "EXCLUSIVE",
        }
    }

    pub fn from_str_upper(s: &str) -> Option<Self> {
        match s {
            "GENERAL" => Some(Self::General),
            "LIMITED" => Some(Self::Limited),
            "EXCLUSIVE" => Some(Self::Exclusive),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CatalogRequirement {
    pub stat: StatKey,
    pub value: f64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CatalogFormula {
    pub label: Option<String>,
    pub expression: String,
    pub raw: String,
    pub evaluable: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogTechnique {
    pub id: String,
    pub name: String,
    pub romaji_name: String,
    pub spanish_name: Option<String>,
    pub village: String,
    pub branch: String,
    pub availability: CatalogAvailability,
    pub rank: TechniqueRank,
    pub rank_raw: String,
    pub category: TechniqueCategory,
    pub effect_type: TechniqueEffectType,
    pub tags: Vec<String>,
    pub types: Vec<String>,
    pub requires_seals: Option<bool>,
    pub range: String,
    pub chakra_cost: String,
    pub chakra_cost_number: Option<i32>,
    pub base_damage: Option<i32>,
    pub weapon_size: Option<String>,
    pub requirements: Vec<CatalogRequirement>,
    pub requirements_raw: String,
    pub exp_cost: Option<i32>,
    pub formulas: Vec<CatalogFormula>,
    pub description: String,
    pub source_file: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogDataset {
    pub schema_version: u32,
    pub total_files_processed: usize,
    pub techniques: Vec<CatalogTechnique>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum CatalogParseWarningCode {
    PdfEmptyText,
    NoTechniquesFound,
    TitleFallbackFilename,
    UnknownRankToken,
    EmptyDescription,
    MalformedRequirement,
    UnparseableFormula,
    DuplicateIdResolved,
}

impl CatalogParseWarningCode {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::PdfEmptyText => "PDF_EMPTY_TEXT",
            Self::NoTechniquesFound => "NO_TECHNIQUES_FOUND",
            Self::TitleFallbackFilename => "TITLE_FALLBACK_FILENAME",
            Self::UnknownRankToken => "UNKNOWN_RANK_TOKEN",
            Self::EmptyDescription => "EMPTY_DESCRIPTION",
            Self::MalformedRequirement => "MALFORMED_REQUIREMENT",
            Self::UnparseableFormula => "UNPARSEABLE_FORMULA",
            Self::DuplicateIdResolved => "DUPLICATE_ID_RESOLVED",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CatalogParseWarning {
    pub code: CatalogParseWarningCode,
    pub source_file: String,
    pub technique_name: Option<String>,
    pub detail: String,
}

#[derive(Debug, Clone, Copy, Default)]
pub struct IndexedSearchToken {
    pub raw_start: u32,
    pub raw_end: u32,
    pub folded_start: u32,
    pub folded_end: u32,
    pub raw_mask: u64,
    pub folded_mask: u64,
    pub is_ascii: bool,
}

#[derive(Debug, Clone, Default)]
pub struct IndexedSearchField {
    pub raw: String,
    pub folded: String,
    pub tokens: Vec<IndexedSearchToken>,
}

#[derive(Debug, Clone, Default)]
pub struct CatalogNormalizedNames {
    pub name: IndexedSearchField,
    pub romaji: IndexedSearchField,
    pub spanish: IndexedSearchField,
    pub search_text: IndexedSearchField,
}

#[derive(Debug, Clone)]
pub struct CatalogIndex {
    pub techniques: Vec<CatalogTechnique>,
    pub normalized_names: Vec<CatalogNormalizedNames>,
    pub by_id: HashMap<String, CatalogTechnique>,
    pub by_normalized_name: HashMap<String, CatalogTechnique>,
    pub search_text_by_id: HashMap<String, String>,
    pub villages: Vec<String>,
    pub all_branches: Vec<String>,
    pub branches_by_village: HashMap<String, Vec<String>>,
}
