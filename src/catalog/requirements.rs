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
    let mut out = String::with_capacity(text.len());
    let mut prev_space = true;
    for ch in text.nfd() {
        if ('\u{0300}'..='\u{036f}').contains(&ch) {
            continue;
        }
        if ch.is_alphanumeric() {
            for lc in ch.to_lowercase() {
                out.push(lc);
            }
            prev_space = false;
        } else if !prev_space {
            out.push(' ');
            prev_space = true;
        }
    }
    if out.ends_with(' ') {
        out.pop();
    }
    out
}

/// Fold common Japanese romaji spelling variants (long vowels `ou` -> `o`, consecutive duplicate
/// letters like `uu` -> `u`, `kk` -> `k`, `nn` -> `n`) so queries like `doryuheki` or `suikodan`
/// match `doryuuheki` and `suikoudan`.
pub fn romaji_fold(word: &str) -> String {
    let mut out = String::with_capacity(word.len());
    let mut chars = word.chars().peekable();
    let mut prev: Option<char> = None;
    while let Some(c) = chars.next() {
        if c == 'o' && chars.peek() == Some(&'u') {
            chars.next();
            if prev != Some('o') {
                out.push('o');
                prev = Some('o');
            }
            continue;
        }
        if prev == Some(c) {
            continue;
        }
        out.push(c);
        prev = Some(c);
    }
    out
}

fn damerau_levenshtein_bounded(a: &[char], b: &[char], max_dist: usize) -> Option<usize> {
    let m = a.len();
    let n = b.len();
    if m.abs_diff(n) > max_dist {
        return None;
    }
    if m == 0 {
        return (n <= max_dist).then_some(n);
    }
    if n == 0 {
        return (m <= max_dist).then_some(m);
    }

    let width = n + 1;
    let mut prev2 = vec![0usize; width];
    let mut prev1: Vec<usize> = (0..width).collect();
    let mut curr = vec![0usize; width];

    for i in 1..=m {
        curr[0] = i;
        let mut row_min = curr[0];
        for j in 1..=n {
            let cost = usize::from(a[i - 1] != b[j - 1]);
            let mut val = (prev1[j] + 1)
                .min(curr[j - 1] + 1)
                .min(prev1[j - 1] + cost);
            if i > 1 && j > 1 && a[i - 1] == b[j - 2] && a[i - 2] == b[j - 1] {
                val = val.min(prev2[j - 2] + 1);
            }
            curr[j] = val;
            if val < row_min {
                row_min = val;
            }
        }
        if row_min > max_dist {
            return None;
        }
        std::mem::swap(&mut prev2, &mut prev1);
        std::mem::swap(&mut prev1, &mut curr);
    }

    let dist = prev1[n];
    (dist <= max_dist).then_some(dist)
}

fn bigram_dice_similarity(a: &str, b: &str) -> f64 {
    let ac: Vec<char> = a.chars().collect();
    let bc: Vec<char> = b.chars().collect();
    if ac.len() < 2 || bc.len() < 2 {
        return 0.0;
    }
    let a_pairs = ac.len() - 1;
    let b_pairs = bc.len() - 1;
    let mut used = vec![false; b_pairs];
    let mut matches = 0usize;
    for i in 0..a_pairs {
        for j in 0..b_pairs {
            if !used[j] && ac[i] == bc[j] && ac[i + 1] == bc[j + 1] {
                used[j] = true;
                matches += 1;
                break;
            }
        }
    }
    (2.0 * matches as f64) / ((a_pairs + b_pairs) as f64)
}

fn score_single_token(qt: &str, fq: &str, h_tokens: &[&str], h_folded: &[String]) -> (f64, Option<usize>) {
    let qt_len = qt.chars().count();
    let fq_chars: Vec<char> = fq.chars().collect();
    let fq_len = fq_chars.len();
    let max_dist = if fq_len >= 6 {
        2
    } else if fq_len >= 4 {
        1
    } else {
        0
    };

    let mut best = 0.0f64;
    let mut best_pos: Option<usize> = None;

    for (idx, (&ht, fh)) in h_tokens.iter().zip(h_folded.iter()).enumerate() {
        let mut s = 0.0f64;
        if ht == qt {
            s = 1.0;
        } else if ht.starts_with(qt) {
            s = 0.90;
        } else if fh == fq {
            s = 0.88;
        } else if fh.starts_with(fq) {
            s = 0.82;
        } else if qt_len >= 3 && (ht.contains(qt) || fh.contains(fq)) {
            s = 0.72;
        } else if max_dist > 0 {
            let fh_chars: Vec<char> = fh.chars().collect();
            if let Some(d) = damerau_levenshtein_bounded(&fq_chars, &fh_chars, max_dist) {
                s = if d == 1 { 0.62 } else { 0.48 };
            } else if fq_len >= 5
                && fh_chars.len() > fq_len
                && damerau_levenshtein_bounded(&fq_chars, &fh_chars[..fq_len], 1).is_some()
            {
                s = 0.52;
            }
        }

        if s > best {
            best = s;
            best_pos = Some(idx);
            if best >= 1.0 {
                break;
            }
        }
    }

    // Compound-word check (e.g. "kagebunshin" -> "kage bunshin", "dorokui" -> "doro kui")
    if best < 0.80 && qt_len >= 5 && h_tokens.len() >= 2 {
        for i in 0..(h_tokens.len() - 1) {
            let pair = format!("{}{}", h_tokens[i], h_tokens[i + 1]);
            let fpair = romaji_fold(&pair);
            let s = if pair == qt {
                0.86
            } else if pair.starts_with(qt) {
                0.80
            } else if fpair == fq {
                0.82
            } else if fpair.starts_with(fq) || fpair.contains(fq) {
                0.74
            } else {
                0.0
            };
            if s > best {
                best = s;
                best_pos = Some(i);
            }
        }
    }

    (best, best_pos)
}

/// Score a pre-normalized haystack against a pre-normalized query.
/// Returns `0.0` if any query token fails to match, or a relevance score in `(0.0, 100.0]`.
pub fn score_search_text(haystack_norm: &str, query_norm: &str) -> f64 {
    if query_norm.is_empty() {
        return 1.0;
    }
    if haystack_norm.is_empty() {
        return 0.0;
    }
    if haystack_norm == query_norm {
        return 100.0;
    }
    if haystack_norm.starts_with(query_norm) {
        return 90.0;
    }
    if haystack_norm.contains(query_norm) {
        return 78.0;
    }

    let q_tokens: Vec<&str> = query_norm.split_whitespace().collect();
    if q_tokens.is_empty() {
        return 1.0;
    }
    let h_tokens: Vec<&str> = haystack_norm.split_whitespace().collect();
    if h_tokens.is_empty() {
        return 0.0;
    }
    let h_folded: Vec<String> = h_tokens.iter().map(|t| romaji_fold(t)).collect();

    let mut sum = 0.0f64;
    let mut prev_pos: Option<usize> = None;
    let mut ordered = true;

    for qt in &q_tokens {
        let fq = romaji_fold(qt);
        let (tok_score, pos) = score_single_token(qt, &fq, &h_tokens, &h_folded);
        if tok_score <= 0.0 {
            return 0.0;
        }
        sum += tok_score;
        if let (Some(prev), Some(cur)) = (prev_pos, pos)
            && cur < prev
        {
            ordered = false;
        }
        prev_pos = pos;
    }

    let avg = sum / q_tokens.len() as f64;
    let order_bonus = if q_tokens.len() >= 2 && ordered {
        3.0
    } else {
        0.0
    };
    35.0 + 38.0 * avg + order_bonus
}

/// Partial fallback scorer for multi-word queries where at least one significant word matches
/// cleanly (e.g. `"doton chekuidan"` where `"doton"` matches and the second word was misremembered).
/// Always returns strictly below any full match (`<= 28.0`) so exact/full matches always win.
pub fn score_search_partial(haystack_norm: &str, query_norm: &str) -> f64 {
    if query_norm.is_empty() || haystack_norm.is_empty() {
        return 0.0;
    }
    let q_tokens: Vec<&str> = query_norm.split_whitespace().collect();
    if q_tokens.len() < 2 {
        return 0.0;
    }
    let h_tokens: Vec<&str> = haystack_norm.split_whitespace().collect();
    if h_tokens.is_empty() {
        return 0.0;
    }
    let h_folded: Vec<String> = h_tokens.iter().map(|t| romaji_fold(t)).collect();

    let mut matched_strong = 0usize;
    let mut score_sum = 0.0f64;
    let mut sim_bonus = 0.0f64;

    for qt in &q_tokens {
        let fq = romaji_fold(qt);
        let (tok_score, _) = score_single_token(qt, &fq, &h_tokens, &h_folded);
        if tok_score >= 0.70 && qt.chars().count() >= 3 {
            matched_strong += 1;
            score_sum += tok_score;
        } else if tok_score > 0.0 {
            score_sum += tok_score * 0.5;
        } else {
            // Rank partial hits by closest phonetic/bigram similarity on the unmatched word
            let best_sim = h_folded
                .iter()
                .map(|fh| bigram_dice_similarity(&fq, fh))
                .fold(0.0f64, f64::max);
            sim_bonus += best_sim;
        }
    }

    if matched_strong == 0 {
        return 0.0;
    }

    let ratio = score_sum / q_tokens.len() as f64;
    let sim_avg = sim_bonus / q_tokens.len() as f64;
    (12.0 + 10.0 * ratio + 6.0 * sim_avg).min(28.0)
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
        let norm = normalize_search_text(normalized_name);
        self.0
            .by_normalized_name
            .get(&norm)
            .map(to_catalog_technique_summary)
    }
}
