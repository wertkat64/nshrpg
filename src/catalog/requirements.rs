use std::collections::{HashMap, HashSet};
use unicode_normalization::UnicodeNormalization;

use crate::catalog::types::{
    CatalogIndex, CatalogNormalizedNames, CatalogRequirement, CatalogTechnique,
};
use crate::rules::{CatalogTechniqueSummary, MarkdownCatalogResolver, StatKey, StatsMap};

#[derive(Debug, Clone, PartialEq)]
pub struct RequirementStatStatus {
    pub stat: StatKey,
    pub required: f64,
    pub actual: f64,
    pub met: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub struct RequirementEvaluation {
    pub all_met: bool,
    pub has_requirements: bool,
    pub items: Vec<RequirementStatStatus>,
}

pub fn normalize_search_text(text: &str) -> String {
    let stripped: String = text
        .nfd()
        .filter(|c| !('\u{0300}'..='\u{036f}').contains(c))
        .collect();
    stripped
        .to_lowercase()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

pub fn build_technique_search_text(tech: &CatalogTechnique) -> String {
    let mut parts: Vec<&str> = vec![
        &tech.name,
        &tech.romaji_name,
        tech.spanish_name.as_deref().unwrap_or(""),
        &tech.village,
        &tech.branch,
    ];
    for t in &tech.tags {
        parts.push(t);
    }
    for t in &tech.types {
        parts.push(t);
    }
    parts.push(&tech.requirements_raw);
    normalize_search_text(&parts.join(" "))
}

pub fn evaluate_catalog_requirements(
    requirements: &[CatalogRequirement],
    stats: StatsMap,
) -> RequirementEvaluation {
    let items: Vec<RequirementStatStatus> = requirements
        .iter()
        .map(|req| {
            let actual = stats.get(req.stat);
            let met = actual + 1e-9 >= req.value;
            RequirementStatStatus {
                stat: req.stat,
                required: req.value,
                actual,
                met,
            }
        })
        .collect();

    RequirementEvaluation {
        all_met: items.iter().all(|i| i.met),
        has_requirements: !items.is_empty(),
        items,
    }
}

pub fn to_catalog_technique_summary(tech: &CatalogTechnique) -> CatalogTechniqueSummary {
    let primary_formula = tech
        .formulas
        .iter()
        .find(|f| f.evaluable)
        .map(|f| f.expression.clone())
        .unwrap_or_default();
    CatalogTechniqueSummary {
        id: tech.id.clone(),
        name: tech.name.clone(),
        category: tech.category,
        rank: tech.rank,
        chakra_cost: tech.chakra_cost.clone(),
        effect_type: tech.effect_type,
        primary_formula,
    }
}

pub fn build_catalog_index(techniques: Vec<CatalogTechnique>) -> CatalogIndex {
    let mut normalized_names = Vec::with_capacity(techniques.len());
    let mut by_id = HashMap::with_capacity(techniques.len());
    let mut by_normalized_name = HashMap::with_capacity(techniques.len());
    let mut search_text_by_id = HashMap::with_capacity(techniques.len());
    let mut village_set: HashSet<String> = HashSet::new();
    let mut all_branch_set: HashSet<String> = HashSet::new();
    let mut branch_sets_by_village: HashMap<String, HashSet<String>> = HashMap::new();

    for tech in &techniques {
        by_id.insert(tech.id.clone(), tech.clone());

        let norm_name = normalize_search_text(&tech.name);
        if !norm_name.is_empty() && !by_normalized_name.contains_key(&norm_name) {
            by_normalized_name.insert(norm_name.clone(), tech.clone());
        }
        let norm_romaji = normalize_search_text(&tech.romaji_name);
        if !norm_romaji.is_empty() && !by_normalized_name.contains_key(&norm_romaji) {
            by_normalized_name.insert(norm_romaji.clone(), tech.clone());
        }
        let norm_spanish = tech
            .spanish_name
            .as_deref()
            .map(normalize_search_text)
            .unwrap_or_default();

        normalized_names.push(CatalogNormalizedNames {
            name: norm_name,
            romaji: norm_romaji,
            spanish: norm_spanish,
        });

        search_text_by_id.insert(tech.id.clone(), build_technique_search_text(tech));
        village_set.insert(tech.village.clone());
        all_branch_set.insert(tech.branch.clone());
        branch_sets_by_village
            .entry(tech.village.clone())
            .or_default()
            .insert(tech.branch.clone());
    }

    let mut villages: Vec<String> = village_set.into_iter().collect();
    villages.sort_by_key(|a| a.to_lowercase());
    let mut all_branches: Vec<String> = all_branch_set.into_iter().collect();
    all_branches.sort_by_key(|a| a.to_lowercase());

    let mut branches_by_village = HashMap::new();
    for (village, set) in branch_sets_by_village {
        let mut list: Vec<String> = set.into_iter().collect();
        list.sort_by_key(|a| a.to_lowercase());
        branches_by_village.insert(village, list);
    }

    CatalogIndex {
        techniques,
        normalized_names,
        by_id,
        by_normalized_name,
        search_text_by_id,
        villages,
        all_branches,
        branches_by_village,
    }
}

pub struct IndexMarkdownResolver<'a>(pub &'a CatalogIndex);

impl<'a> MarkdownCatalogResolver for IndexMarkdownResolver<'a> {
    fn get_by_id(&self, id: &str) -> Option<CatalogTechniqueSummary> {
        self.0.by_id.get(id).map(to_catalog_technique_summary)
    }

    fn find_by_exact_name(&self, normalized_name: &str) -> Option<CatalogTechniqueSummary> {
        self.0
            .by_normalized_name
            .get(normalized_name)
            .map(to_catalog_technique_summary)
    }
}
