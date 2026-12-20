use std::collections::{HashMap, HashSet};
use unicode_normalization::UnicodeNormalization;

use crate::catalog::types::{
    CatalogIndex, CatalogNormalizedNames, CatalogRequirement, CatalogTechnique, IndexedSearchField,
    IndexedSearchToken,
};
use crate::rules::{CatalogTechniqueSummary, MarkdownCatalogResolver, StatKey, StatsMap};

const MAX_STACK_DP_LEN: usize = 63;
const MAX_STACK_PAIR_LEN: usize = 96;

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

#[derive(Debug, Clone)]
pub struct PreparedQueryToken {
    pub raw: String,
    pub folded: String,
    pub char_len: usize,
    pub folded_len: usize,
    pub max_dist: usize,
    pub folded_mask: u64,
    pub is_ascii: bool,
}

#[derive(Debug, Clone)]
pub struct PreparedSearchQuery {
    pub norm: String,
    pub folded: String,
    pub tokens: Vec<PreparedQueryToken>,
}

impl PreparedSearchQuery {
    pub fn new(raw: &str) -> Self {
        Self::from_normalized(&normalize_search_text(raw))
    }

    pub fn from_normalized(norm: &str) -> Self {
        let mut tokens = Vec::new();
        let mut folded_full = String::with_capacity(norm.len());
        for raw_tok in norm.split_whitespace() {
            let folded = romaji_fold(raw_tok);
            if !folded_full.is_empty() {
                folded_full.push(' ');
            }
            folded_full.push_str(&folded);
            let is_ascii = raw_tok.is_ascii() && folded.is_ascii();
            let char_len = if is_ascii {
                raw_tok.len()
            } else {
                raw_tok.chars().count()
            };
            let folded_len = if is_ascii {
                folded.len()
            } else {
                folded.chars().count()
            };
            let max_dist = if folded_len >= 6 {
                2
            } else if folded_len >= 4 {
                1
            } else {
                0
            };
            let folded_mask = if is_ascii {
                ascii_char_mask(folded.as_bytes())
            } else {
                0
            };
            tokens.push(PreparedQueryToken {
                raw: raw_tok.to_string(),
                folded,
                char_len,
                folded_len,
                max_dist,
                folded_mask,
                is_ascii,
            });
        }
        Self {
            norm: norm.to_string(),
            folded: folded_full,
            tokens,
        }
    }

    pub fn is_empty(&self) -> bool {
        self.norm.is_empty()
    }

    pub fn is_multi_word(&self) -> bool {
        self.tokens.len() >= 2
    }
}

#[inline]
fn ascii_char_mask(bytes: &[u8]) -> u64 {
    let mut mask = 0u64;
    for &b in bytes {
        if b.is_ascii_lowercase() {
            mask |= 1u64 << (b - b'a');
        } else if b.is_ascii_digit() {
            mask |= 1u64 << (26 + (b - b'0'));
        }
    }
    mask
}

#[inline]
fn mask_edit_lower_bound(a_mask: u64, b_mask: u64) -> usize {
    let missing = (a_mask & !b_mask).count_ones() as usize;
    let extra = (b_mask & !a_mask).count_ones() as usize;
    missing.max(extra)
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
    romaji_fold_into(word, &mut out);
    out
}

fn romaji_fold_into(word: &str, out: &mut String) {
    if word.is_ascii() {
        let bytes = word.as_bytes();
        let mut i = 0usize;
        let mut prev = 0u8;
        while i < bytes.len() {
            let c = bytes[i];
            if c == b'o' && i + 1 < bytes.len() && bytes[i + 1] == b'u' {
                i += 2;
                if prev != b'o' {
                    out.push('o');
                    prev = b'o';
                }
                continue;
            }
            i += 1;
            if prev == c {
                continue;
            }
            out.push(c as char);
            prev = c;
        }
        return;
    }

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
}

#[inline]
fn romaji_fold_ascii_pair(a: &[u8], b: &[u8], buf: &mut [u8; MAX_STACK_PAIR_LEN]) -> Option<usize> {
    let total = a.len() + b.len();
    if total > MAX_STACK_PAIR_LEN {
        return None;
    }
    let byte_at = |idx: usize| -> u8 {
        if idx < a.len() {
            a[idx]
        } else {
            b[idx - a.len()]
        }
    };
    let mut len = 0usize;
    let mut prev = 0u8;
    let mut i = 0usize;
    while i < total {
        let c = byte_at(i);
        if c == b'o' && i + 1 < total && byte_at(i + 1) == b'u' {
            i += 2;
            if prev != b'o' {
                buf[len] = b'o';
                len += 1;
                prev = b'o';
            }
            continue;
        }
        i += 1;
        if prev == c {
            continue;
        }
        buf[len] = c;
        len += 1;
        prev = c;
    }
    Some(len)
}

#[inline]
fn contains_bytes(haystack: &[u8], needle: &[u8]) -> bool {
    if needle.is_empty() {
        return true;
    }
    if needle.len() > haystack.len() {
        return false;
    }
    haystack.windows(needle.len()).any(|w| w == needle)
}

pub fn build_indexed_search_field(norm: String) -> IndexedSearchField {
    if norm.is_empty() {
        return IndexedSearchField::default();
    }
    let mut folded = String::with_capacity(norm.len());
    let mut tokens = Vec::new();
    let base_ptr = norm.as_ptr() as usize;

    for raw_tok in norm.split_whitespace() {
        let raw_start = (raw_tok.as_ptr() as usize - base_ptr) as u32;
        let raw_end = raw_start + raw_tok.len() as u32;
        if !folded.is_empty() {
            folded.push(' ');
        }
        let folded_start = folded.len() as u32;
        romaji_fold_into(raw_tok, &mut folded);
        let folded_end = folded.len() as u32;
        let f_slice = &folded[folded_start as usize..folded_end as usize];
        let is_ascii = raw_tok.is_ascii() && f_slice.is_ascii();
        let (raw_mask, folded_mask) = if is_ascii {
            (
                ascii_char_mask(raw_tok.as_bytes()),
                ascii_char_mask(f_slice.as_bytes()),
            )
        } else {
            (0, 0)
        };
        tokens.push(IndexedSearchToken {
            raw_start,
            raw_end,
            folded_start,
            folded_end,
            raw_mask,
            folded_mask,
            is_ascii,
        });
    }

    IndexedSearchField {
        raw: norm,
        folded,
        tokens,
    }
}

#[inline]
fn damerau_levenshtein_ascii_bounded(a: &[u8], b: &[u8], max_dist: usize) -> Option<usize> {
    let m = a.len();
    let n = b.len();
    if m.abs_diff(n) > max_dist || n > MAX_STACK_DP_LEN {
        return None;
    }
    if m == 0 {
        return (n <= max_dist).then_some(n);
    }
    if n == 0 {
        return (m <= max_dist).then_some(m);
    }

    let mut rows = [[0u8; MAX_STACK_DP_LEN + 1]; 3];
    let mut r_prev2 = 0usize;
    let mut r_prev1 = 1usize;
    let mut r_curr = 2usize;

    for (j, slot) in rows[r_prev1].iter_mut().enumerate().take(n + 1) {
        *slot = j as u8;
    }

    let max_d = max_dist as u8;
    for i in 1..=m {
        rows[r_curr][0] = i as u8;
        let mut row_min = i as u8;
        let ai = a[i - 1];
        for j in 1..=n {
            let bj = b[j - 1];
            let cost = u8::from(ai != bj);
            let mut val = (rows[r_prev1][j] + 1)
                .min(rows[r_curr][j - 1] + 1)
                .min(rows[r_prev1][j - 1] + cost);
            if i > 1 && j > 1 && ai == b[j - 2] && a[i - 2] == bj {
                val = val.min(rows[r_prev2][j - 2] + 1);
            }
            rows[r_curr][j] = val;
            if val < row_min {
                row_min = val;
            }
        }
        if row_min > max_d {
            return None;
        }
        let tmp = r_prev2;
        r_prev2 = r_prev1;
        r_prev1 = r_curr;
        r_curr = tmp;
    }

    let dist = rows[r_prev1][n] as usize;
    (dist <= max_dist).then_some(dist)
}

fn damerau_levenshtein_unicode_bounded(a: &str, b: &str, max_dist: usize) -> Option<usize> {
    let mut a_buf = ['\0'; MAX_STACK_DP_LEN];
    let mut b_buf = ['\0'; MAX_STACK_DP_LEN];
    let mut m = 0usize;
    for ch in a.chars() {
        if m >= MAX_STACK_DP_LEN {
            return None;
        }
        a_buf[m] = ch;
        m += 1;
    }
    let mut n = 0usize;
    for ch in b.chars() {
        if n >= MAX_STACK_DP_LEN {
            return None;
        }
        b_buf[n] = ch;
        n += 1;
    }
    if m.abs_diff(n) > max_dist {
        return None;
    }
    if m == 0 {
        return (n <= max_dist).then_some(n);
    }
    if n == 0 {
        return (m <= max_dist).then_some(m);
    }

    let mut rows = [[0u8; MAX_STACK_DP_LEN + 1]; 3];
    let mut r_prev2 = 0usize;
    let mut r_prev1 = 1usize;
    let mut r_curr = 2usize;

    for (j, slot) in rows[r_prev1].iter_mut().enumerate().take(n + 1) {
        *slot = j as u8;
    }

    let max_d = max_dist as u8;
    for i in 1..=m {
        rows[r_curr][0] = i as u8;
        let mut row_min = i as u8;
        let ai = a_buf[i - 1];
        for j in 1..=n {
            let bj = b_buf[j - 1];
            let cost = u8::from(ai != bj);
            let mut val = (rows[r_prev1][j] + 1)
                .min(rows[r_curr][j - 1] + 1)
                .min(rows[r_prev1][j - 1] + cost);
            if i > 1 && j > 1 && ai == b_buf[j - 2] && a_buf[i - 2] == bj {
                val = val.min(rows[r_prev2][j - 2] + 1);
            }
            rows[r_curr][j] = val;
            if val < row_min {
                row_min = val;
            }
        }
        if row_min > max_d {
            return None;
        }
        let tmp = r_prev2;
        r_prev2 = r_prev1;
        r_prev1 = r_curr;
        r_curr = tmp;
    }

    let dist = rows[r_prev1][n] as usize;
    (dist <= max_dist).then_some(dist)
}

#[inline]
fn bigram_dice_ascii(a: &[u8], b: &[u8]) -> f64 {
    if a.len() < 2 || b.len() < 2 {
        return 0.0;
    }
    let a_pairs = a.len() - 1;
    let b_pairs = (b.len() - 1).min(MAX_STACK_DP_LEN);
    let mut used = [false; MAX_STACK_DP_LEN];
    let mut matches = 0usize;
    for i in 0..a_pairs {
        let a0 = a[i];
        let a1 = a[i + 1];
        for (j, is_used) in used.iter_mut().enumerate().take(b_pairs) {
            if !*is_used && a0 == b[j] && a1 == b[j + 1] {
                *is_used = true;
                matches += 1;
                break;
            }
        }
    }
    (2.0 * matches as f64) / ((a_pairs + b_pairs) as f64)
}

fn bigram_dice_similarity(a: &str, b: &str) -> f64 {
    if a.is_ascii() && b.is_ascii() {
        return bigram_dice_ascii(a.as_bytes(), b.as_bytes());
    }
    let mut ac = ['\0'; MAX_STACK_DP_LEN];
    let mut bc = ['\0'; MAX_STACK_DP_LEN];
    let mut alen = 0usize;
    for ch in a.chars().take(MAX_STACK_DP_LEN) {
        ac[alen] = ch;
        alen += 1;
    }
    let mut blen = 0usize;
    for ch in b.chars().take(MAX_STACK_DP_LEN) {
        bc[blen] = ch;
        blen += 1;
    }
    if alen < 2 || blen < 2 {
        return 0.0;
    }
    let a_pairs = alen - 1;
    let b_pairs = blen - 1;
    let mut used = [false; MAX_STACK_DP_LEN];
    let mut matches = 0usize;
    for i in 0..a_pairs {
        for (j, is_used) in used.iter_mut().enumerate().take(b_pairs) {
            if !*is_used && ac[i] == bc[j] && ac[i + 1] == bc[j + 1] {
                *is_used = true;
                matches += 1;
                break;
            }
        }
    }
    (2.0 * matches as f64) / ((a_pairs + b_pairs) as f64)
}

#[inline]
fn score_token_fuzzy(
    qt: &PreparedQueryToken,
    fh: &str,
    fh_mask: u64,
    fh_ascii: bool,
) -> f64 {
    if qt.max_dist == 0 {
        return 0.0;
    }
    if qt.is_ascii && fh_ascii {
        let qb = qt.folded.as_bytes();
        let hb = fh.as_bytes();
        if qb.len().abs_diff(hb.len()) <= qt.max_dist
            && mask_edit_lower_bound(qt.folded_mask, fh_mask) <= qt.max_dist
            && let Some(d) = damerau_levenshtein_ascii_bounded(qb, hb, qt.max_dist)
        {
            return if d == 1 { 0.62 } else { 0.48 };
        }
        if qt.folded_len >= 5 && hb.len() > qt.folded_len {
            let prefix = &hb[..qt.folded_len];
            let pmask = ascii_char_mask(prefix);
            if mask_edit_lower_bound(qt.folded_mask, pmask) <= 1
                && damerau_levenshtein_ascii_bounded(qb, prefix, 1).is_some()
            {
                return 0.52;
            }
        }
        return 0.0;
    }

    if let Some(d) = damerau_levenshtein_unicode_bounded(&qt.folded, fh, qt.max_dist) {
        return if d == 1 { 0.62 } else { 0.48 };
    }
    0.0
}

#[inline]
fn score_compound_pair_ascii(
    qt: &PreparedQueryToken,
    a: &[u8],
    b: &[u8],
) -> f64 {
    let total = a.len() + b.len();
    if total < qt.folded_len || total > MAX_STACK_PAIR_LEN {
        return 0.0;
    }
    let mut raw_buf = [0u8; MAX_STACK_PAIR_LEN];
    raw_buf[..a.len()].copy_from_slice(a);
    raw_buf[a.len()..total].copy_from_slice(b);
    let pair = &raw_buf[..total];
    let qb = qt.raw.as_bytes();
    if pair == qb {
        return 0.86;
    }
    if pair.starts_with(qb) {
        return 0.80;
    }
    let mut folded_buf = [0u8; MAX_STACK_PAIR_LEN];
    if let Some(flen) = romaji_fold_ascii_pair(a, b, &mut folded_buf) {
        let fpair = &folded_buf[..flen];
        let fqb = qt.folded.as_bytes();
        if fpair == fqb {
            return 0.82;
        }
        if fpair.starts_with(fqb) || contains_bytes(fpair, fqb) {
            return 0.74;
        }
    }
    0.0
}

fn score_single_token_indexed(
    qt: &PreparedQueryToken,
    field: &IndexedSearchField,
    allow_fuzzy: bool,
) -> (f64, Option<usize>) {
    let mut best = 0.0f64;
    let mut best_pos: Option<usize> = None;

    // Pass 1: fast exact / prefix / romaji-fold / substring checks (zero allocations)
    for (idx, tok) in field.tokens.iter().enumerate() {
        if qt.is_ascii && tok.is_ascii && (qt.folded_mask & !tok.raw_mask) != 0 {
            continue;
        }
        let ht = &field.raw[tok.raw_start as usize..tok.raw_end as usize];
        let fh = &field.folded[tok.folded_start as usize..tok.folded_end as usize];
        let s = if ht == qt.raw {
            1.0
        } else if ht.starts_with(&qt.raw) {
            0.90
        } else if fh == qt.folded {
            0.88
        } else if fh.starts_with(&qt.folded) {
            0.82
        } else if qt.char_len >= 3 && (ht.contains(&qt.raw) || fh.contains(&qt.folded)) {
            0.72
        } else {
            0.0
        };

        if s > best {
            best = s;
            best_pos = Some(idx);
            if best >= 1.0 {
                return (best, best_pos);
            }
        }
    }

    // Pass 2: bounded Damerau-Levenshtein (only when fast pass didn't match well)
    if allow_fuzzy && best < 0.72 && qt.max_dist > 0 {
        for (idx, tok) in field.tokens.iter().enumerate() {
            let fh = &field.folded[tok.folded_start as usize..tok.folded_end as usize];
            let s = score_token_fuzzy(qt, fh, tok.folded_mask, tok.is_ascii);
            if s > best {
                best = s;
                best_pos = Some(idx);
                if best >= 0.62 {
                    break;
                }
            }
        }
    }

    // Pass 3: compound-word check (e.g. "kagebunshin" -> "kage bunshin", zero allocations)
    if allow_fuzzy && best < 0.80 && qt.char_len >= 5 && field.tokens.len() >= 2 && qt.is_ascii {
        for i in 0..(field.tokens.len() - 1) {
            let t0 = field.tokens[i];
            let t1 = field.tokens[i + 1];
            if !t0.is_ascii || !t1.is_ascii {
                continue;
            }
            if (qt.folded_mask & !(t0.raw_mask | t1.raw_mask)) != 0 {
                continue;
            }
            let a = &field.raw.as_bytes()[t0.raw_start as usize..t0.raw_end as usize];
            let b = &field.raw.as_bytes()[t1.raw_start as usize..t1.raw_end as usize];
            let s = score_compound_pair_ascii(qt, a, b);
            if s > best {
                best = s;
                best_pos = Some(i);
            }
        }
    }

    (best, best_pos)
}

/// Score a pre-indexed field against a prepared query with zero heap allocations.
pub fn score_indexed_field(
    field: &IndexedSearchField,
    query: &PreparedSearchQuery,
    allow_fuzzy: bool,
) -> f64 {
    if query.norm.is_empty() {
        return 1.0;
    }
    if field.raw.is_empty() {
        return 0.0;
    }
    if field.raw == query.norm {
        return 100.0;
    }
    if field.raw.starts_with(&query.norm) {
        return 90.0;
    }
    if field.raw.contains(&query.norm) {
        return 78.0;
    }
    if query.tokens.is_empty() {
        return 1.0;
    }
    if field.tokens.is_empty() {
        return 0.0;
    }

    let mut sum = 0.0f64;
    let mut prev_pos: Option<usize> = None;
    let mut ordered = true;

    for qt in &query.tokens {
        let (tok_score, pos) = score_single_token_indexed(qt, field, allow_fuzzy);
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

    let avg = sum / query.tokens.len() as f64;
    let order_bonus = if query.tokens.len() >= 2 && ordered {
        3.0
    } else {
        0.0
    };
    35.0 + 38.0 * avg + order_bonus
}

/// Partial fallback scorer for multi-word queries on a pre-indexed field with zero heap allocations.
pub fn score_indexed_field_partial(
    field: &IndexedSearchField,
    query: &PreparedSearchQuery,
) -> f64 {
    if !query.is_multi_word() || field.tokens.is_empty() {
        return 0.0;
    }

    let token_count = query.tokens.len().min(16);
    let mut token_scores = [0.0f64; 16];
    let mut matched_strong = 0usize;
    let mut score_sum = 0.0f64;

    for (idx, qt) in query.tokens.iter().take(token_count).enumerate() {
        let (tok_score, _) = score_single_token_indexed(qt, field, false);
        token_scores[idx] = tok_score;
        if tok_score >= 0.70 && qt.char_len >= 3 {
            matched_strong += 1;
            score_sum += tok_score;
        } else if tok_score > 0.0 {
            score_sum += tok_score * 0.5;
        }
    }

    if matched_strong == 0 {
        return 0.0;
    }

    let mut sim_bonus = 0.0f64;
    for (idx, qt) in query.tokens.iter().take(token_count).enumerate() {
        if token_scores[idx] > 0.0 {
            continue;
        }
        let mut best_sim = 0.0f64;
        for tok in &field.tokens {
            let fh = &field.folded[tok.folded_start as usize..tok.folded_end as usize];
            let sim = bigram_dice_similarity(&qt.folded, fh);
            if sim > best_sim {
                best_sim = sim;
            }
        }
        sim_bonus += best_sim;
    }

    let ratio = score_sum / token_count as f64;
    let sim_avg = sim_bonus / token_count as f64;
    (12.0 + 10.0 * ratio + 6.0 * sim_avg).min(28.0)
}

/// Score a pre-indexed catalog technique entry (names with fuzzy, metadata without fuzzy).
pub fn score_catalog_names(
    names: &CatalogNormalizedNames,
    query: &PreparedSearchQuery,
    metadata_weight: f64,
) -> f64 {
    let mut name_score = score_indexed_field(&names.name, query, true);
    if !names.romaji.raw.is_empty() {
        name_score = name_score.max(score_indexed_field(&names.romaji, query, true));
    }
    if !names.spanish.raw.is_empty() {
        name_score = name_score.max(score_indexed_field(&names.spanish, query, true));
    }
    if name_score > 0.0 {
        name_score
    } else {
        score_indexed_field(&names.search_text, query, false) * metadata_weight
    }
}

/// Partial multi-word fallback scorer on pre-indexed catalog technique names.
pub fn score_catalog_names_partial(
    names: &CatalogNormalizedNames,
    query: &PreparedSearchQuery,
) -> f64 {
    let mut score = score_indexed_field_partial(&names.name, query);
    if !names.romaji.raw.is_empty() {
        score = score.max(score_indexed_field_partial(&names.romaji, query));
    }
    if !names.spanish.raw.is_empty() {
        score = score.max(score_indexed_field_partial(&names.spanish, query));
    }
    score
}

/// Score a dynamically provided pre-normalized string against a prepared query.
pub fn score_normalized_str(
    haystack_norm: &str,
    query: &PreparedSearchQuery,
    allow_fuzzy: bool,
) -> f64 {
    if query.norm.is_empty() {
        return 1.0;
    }
    if haystack_norm.is_empty() {
        return 0.0;
    }
    if haystack_norm == query.norm {
        return 100.0;
    }
    if haystack_norm.starts_with(&query.norm) {
        return 90.0;
    }
    if haystack_norm.contains(&query.norm) {
        return 78.0;
    }
    if query.tokens.is_empty() {
        return 1.0;
    }
    let field = build_indexed_search_field(haystack_norm.to_string());
    score_indexed_field(&field, query, allow_fuzzy)
}

pub fn score_normalized_str_partial(haystack_norm: &str, query: &PreparedSearchQuery) -> f64 {
    if !query.is_multi_word() || haystack_norm.is_empty() {
        return 0.0;
    }
    let field = build_indexed_search_field(haystack_norm.to_string());
    score_indexed_field_partial(&field, query)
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
    let pq = PreparedSearchQuery::from_normalized(query_norm);
    score_normalized_str(haystack_norm, &pq, true)
}

/// Partial fallback scorer for multi-word queries where at least one significant word matches
/// cleanly (e.g. `"doton chekuidan"` where `"doton"` matches and the second word was misremembered).
/// Always returns strictly below any full match (`<= 28.0`) so exact/full matches always win.
pub fn score_search_partial(haystack_norm: &str, query_norm: &str) -> f64 {
    if query_norm.is_empty() || haystack_norm.is_empty() || !query_norm.contains(' ') {
        return 0.0;
    }
    let pq = PreparedSearchQuery::from_normalized(query_norm);
    score_normalized_str_partial(haystack_norm, &pq)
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
        let search_text = build_technique_search_text(tech);

        let romaji_field = if !norm_romaji.is_empty() && norm_romaji != norm_name {
            build_indexed_search_field(norm_romaji.clone())
        } else {
            IndexedSearchField::default()
        };
        let spanish_field = if !norm_spanish.is_empty()
            && norm_spanish != norm_name
            && norm_spanish != norm_romaji
        {
            build_indexed_search_field(norm_spanish)
        } else {
            IndexedSearchField::default()
        };

        normalized_names.push(CatalogNormalizedNames {
            name: build_indexed_search_field(norm_name),
            romaji: romaji_field,
            spanish: spanish_field,
            search_text: build_indexed_search_field(search_text.clone()),
        });

        search_text_by_id.insert(tech.id.clone(), search_text);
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
