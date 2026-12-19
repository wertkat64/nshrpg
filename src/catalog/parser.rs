use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;
use regex::Regex;
use unicode_normalization::UnicodeNormalization;

use crate::catalog::constants::{
    MAX_CATALOG_ID_SLUG_LENGTH, NON_STAT_FORMULA_VARIABLES, branch_segment_display_name,
    village_display_name,
};
use crate::catalog::types::{
    CatalogAvailability, CatalogFormula, CatalogParseWarning, CatalogParseWarningCode,
    CatalogRequirement, CatalogTechnique,
};
use crate::rules::{StatKey, TechniqueCategory, TechniqueEffectType, TechniqueRank};

#[derive(Debug, Clone)]
pub struct DocumentParseResult {
    pub techniques: Vec<CatalogTechnique>,
    pub warnings: Vec<CatalogParseWarning>,
}

struct RawTechniqueBlock {
    header_lines: Vec<String>,
    title_lines: Vec<String>,
    tags_line: Option<String>,
    body_text: String,
}

#[derive(Debug, Clone)]
struct TableSegment {
    line_idx: usize,
    start_col: usize,
    end_col: usize,
    text: String,
}

struct HeaderCluster {
    min_col: usize,
    max_col: usize,
    parts: Vec<TableSegment>,
}

struct ParsedHeaderFields {
    rank: TechniqueRank,
    rank_raw: String,
    requires_seals: Option<bool>,
    chakra_cost: String,
    chakra_cost_number: Option<i32>,
    base_damage: Option<i32>,
    weapon_size: Option<String>,
    range: String,
    types: Vec<String>,
    tags: Vec<String>,
    requirements_raw: String,
    requirements: Vec<CatalogRequirement>,
    exp_cost: Option<i32>,
}

fn normalize_ascii(raw: &str) -> String {
    let stripped: String = raw
        .nfd()
        .filter(|c| !('\u{0300}'..='\u{036f}').contains(c))
        .collect();
    stripped.to_lowercase().trim().to_string()
}

pub fn slugify_catalog_segment(raw: &str) -> String {
    let norm = normalize_ascii(raw);
    let mut slug = String::new();
    let mut prev_dash = true;
    for ch in norm.chars() {
        if ch.is_ascii_alphanumeric() {
            slug.push(ch);
            prev_dash = false;
        } else if !prev_dash {
            slug.push('-');
            prev_dash = true;
        }
    }
    let trimmed = slug.trim_matches('-');
    if trimmed.is_empty() {
        "item".to_string()
    } else {
        trimmed.to_string()
    }
}

pub fn normalize_pdf_text(raw_text: &str) -> String {
    let unified = raw_text
        .replace("\r\n", "\n")
        .replace('\r', "\n")
        .replace(['\u{200B}', '\u{200C}', '\u{200D}', '\u{FEFF}'], "")
        .replace('\u{00A0}', " ")
        .replace('\u{000C}', "\n\u{000C}\n");

    unified
        .split('\n')
        .map(|line| line.trim_end_matches([' ', '\t']))
        .collect::<Vec<_>>()
        .join("\n")
}

fn count_leading_spaces(line: &str) -> usize {
    line.chars().take_while(|&c| c == ' ').count()
}

fn has_internal_column_gap(line: &str) -> bool {
    static RE: OnceLock<Regex> = OnceLock::new();
    let re = RE.get_or_init(|| Regex::new(r"\s{3,}").unwrap());
    re.is_match(line.trim())
}

fn is_predominantly_uppercase(text: &str) -> bool {
    let mut upper = 0usize;
    let mut lower = 0usize;
    for ch in text.chars() {
        if ch.is_uppercase() {
            upper += 1;
        } else if ch.is_lowercase() {
            lower += 1;
        }
    }
    let total = upper + lower;
    if total == 0 {
        return false;
    }
    (upper as f64) / (total as f64) >= 0.6
}

fn filename_to_title(source_file: &str) -> String {
    let basename = source_file.rsplit('/').next().unwrap_or(source_file);
    static RE: OnceLock<Regex> = OnceLock::new();
    let re = RE.get_or_init(|| Regex::new(r"(?i)(?:\.docx)?\.pdf$").unwrap());
    let cleaned = re.replace(basename, "").trim().to_string();
    if cleaned.is_empty() {
        "Untitled Technique".to_string()
    } else {
        cleaned
    }
}

fn split_title_parts(full_name: &str) -> (String, Option<String>) {
    static RE: OnceLock<Regex> = OnceLock::new();
    let re = RE.get_or_init(|| Regex::new(r"^(.+?)\s+[-–]\s+(.+)$").unwrap());
    if let Some(cap) = re.captures(full_name) {
        let left = cap.get(1).map(|m| m.as_str().trim()).unwrap_or("");
        let right = cap.get(2).map(|m| m.as_str().trim()).unwrap_or("");
        if !left.is_empty() && !right.is_empty() {
            return (left.to_string(), Some(right.to_string()));
        }
    }
    (full_name.trim().to_string(), None)
}

fn is_rank_anchor_line(lines: &[&str], idx: usize) -> bool {
    static ANCHOR_RE: OnceLock<Regex> = OnceLock::new();
    static PROSE_RE: OnceLock<Regex> = OnceLock::new();
    let anchor_re = ANCHOR_RE.get_or_init(|| {
        Regex::new(r"(?i)^\s*Rango\s+(E|D|C|B|A|S\+|S|C/B/A|B/A|Especial|Único|Unico)(?:\s{2,}(.+)|\s*)$").unwrap()
    });
    let prose_re = PROSE_RE.get_or_init(|| {
        Regex::new(r"(?i)(?:Ofensivo|Defensivo|Ataque|Defensa|Suplementario|Requiere|No requiere|Requisitos|Daño Base|Tamaño|\b\d+\s*CH\b)").unwrap()
    });

    let line = lines[idx];
    let Some(cap) = anchor_re.captures(line) else {
        return false;
    };
    if cap
        .get(2)
        .is_some_and(|m| !m.as_str().trim().is_empty())
    {
        return true;
    }

    let neighbor_has_structure = |neighbor: &str| -> bool {
        if neighbor == "\u{000C}" || neighbor.trim().is_empty() {
            return false;
        }
        has_internal_column_gap(neighbor) || prose_re.is_match(neighbor)
    };
    let prev = if idx > 0 { lines[idx - 1] } else { "" };
    let next = if idx + 1 < lines.len() {
        lines[idx + 1]
    } else {
        ""
    };
    neighbor_has_structure(prev) || neighbor_has_structure(next)
}

fn non_header_body_start_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"^(?:Efectos?:|Aclaraciones?:|Elemento\s+[a-záéíóúñ]|Uso\s+\d+|Características?:|Afinidad\b)").unwrap()
    })
}

fn is_tags_candidate_line(line: &str) -> bool {
    let trimmed = line.trim();
    if trimmed.is_empty() || trimmed == "\u{000C}" {
        return false;
    }
    if trimmed.chars().count() > 65 {
        return false;
    }
    if count_leading_spaces(line) < 4 {
        return false;
    }
    static BULLET_RE: OnceLock<Regex> = OnceLock::new();
    let bullet_re = BULLET_RE.get_or_init(|| Regex::new(r"^[-●•*]\s").unwrap());
    if bullet_re.is_match(trimmed) {
        return false;
    }
    if non_header_body_start_re().is_match(trimmed) {
        return false;
    }
    if trimmed.ends_with('!') || trimmed.ends_with('?') {
        return false;
    }
    if let Some(without_dot) = trimmed.strip_suffix('.') {
        static PROSE_VERB_RE: OnceLock<Regex> = OnceLock::new();
        let verb_re = PROSE_VERB_RE.get_or_init(|| {
            Regex::new(r"(?i)\b(?:es|son|fue|tiene|posee|permite|puede|cuando|para|como|donde|mediante)\b").unwrap()
        });
        if without_dot.contains('.') || verb_re.is_match(without_dot) {
            return false;
        }
    }
    if has_internal_column_gap(line) {
        return false;
    }
    !is_predominantly_uppercase(trimmed)
}

fn is_title_candidate_line(line: &str) -> bool {
    let trimmed = line.trim();
    if trimmed.is_empty() || trimmed == "\u{000C}" {
        return false;
    }
    let char_len = trimmed.chars().count();
    if char_len > 110 {
        return false;
    }
    static BULLET_RE: OnceLock<Regex> = OnceLock::new();
    static REQ_RE: OnceLock<Regex> = OnceLock::new();
    static ETC_RE: OnceLock<Regex> = OnceLock::new();
    let bullet_re = BULLET_RE.get_or_init(|| Regex::new(r"^[-●•*]\s").unwrap());
    let req_re = REQ_RE.get_or_init(|| Regex::new(r"(?i)^Requisitos?:").unwrap());
    let etc_re = ETC_RE.get_or_init(|| Regex::new(r"(?i)\b(?:etc|vs)\.$").unwrap());

    if bullet_re.is_match(trimmed) || req_re.is_match(trimmed) || has_internal_column_gap(line) {
        return false;
    }
    let upper = is_predominantly_uppercase(trimmed);
    if !upper && non_header_body_start_re().is_match(trimmed) {
        return false;
    }
    if !upper
        && (trimmed.ends_with('.') || trimmed.ends_with('!') || trimmed.ends_with('?'))
        && !etc_re.is_match(trimmed)
    {
        return false;
    }
    upper || (count_leading_spaces(line) >= 4 && char_len <= 90)
}

fn clean_body_text(raw_lines: &[&str]) -> String {
    let joined = raw_lines
        .iter()
        .copied()
        .filter(|&line| line != "\u{000C}")
        .collect::<Vec<_>>()
        .join("\n");
    static MULTI_NL: OnceLock<Regex> = OnceLock::new();
    let re = MULTI_NL.get_or_init(|| Regex::new(r"\n{3,}").unwrap());
    re.replace_all(&joined, "\n\n").trim().to_string()
}

fn split_document_into_blocks(normalized_text: &str) -> (String, Vec<RawTechniqueBlock>) {
    static DOWN_RE: OnceLock<Regex> = OnceLock::new();
    static UP_RE: OnceLock<Regex> = OnceLock::new();
    let down_re = DOWN_RE.get_or_init(|| {
        Regex::new(r"(?i)^(?:Contraataque|Anticipación|Anticipacion|Suplementario|Combo|sobre el objetivo|EXP|Pequeñ|Median|Grand|CH|Requisitos|Ofensivo|Defensivo|Ataque|Defensa|No requiere|Requiere|Alcance|Área|Area|Daño Base|Tamaño|Arma\s+\S+|\d+(?:[.,]\d+)?\s*(?:NIN|TAI|GEN|INT|FUE|AGI|SM|ESTAMINA|EST)\b|\d+(?:[.,]\d{3})?\s*EXP\b)").unwrap()
    });
    let up_re = UP_RE.get_or_init(|| {
        Regex::new(r"(?i)(?:Daño\s+Base:|Tamaño:|Requisitos?:|Requiere:|Ofensivo|Defensivo|Suplementario|Contraataque|Anticipaci[oó]n|Anulaci[oó]n|Combo|Alcance|Área|Area|No\s+requiere|Requiere\s+sellos|Arma\s+(?:Ofensiva|Defensiva|de\s+Filo|Arrojadiza))").unwrap()
    });

    let lines: Vec<&str> = normalized_text.split('\n').collect();
    let mut anchor_indices = Vec::new();
    for i in 0..lines.len() {
        if is_rank_anchor_line(&lines, i) {
            anchor_indices.push(i);
        }
    }

    if anchor_indices.is_empty() {
        return (normalized_text.to_string(), Vec::new());
    }

    struct Pending {
        header_start: usize,
        header_end: usize,
        block_start: usize,
        title_lines: Vec<String>,
        tags_line: Option<String>,
    }

    let mut pending: Vec<Pending> = Vec::new();

    for (a, &anchor_idx) in anchor_indices.iter().enumerate() {
        let prev_header_end: isize = if a > 0 {
            pending[a - 1].header_end as isize
        } else {
            -1
        };
        let next_anchor_idx = if a + 1 < anchor_indices.len() {
            anchor_indices[a + 1]
        } else {
            lines.len()
        };

        let mut header_end = anchor_idx;
        let max_down = next_anchor_idx.min(anchor_idx + 5);
        for (i, line) in lines.iter().enumerate().take(max_down).skip(anchor_idx + 1) {
            let trimmed = line.trim();
            if trimmed.is_empty() || trimmed == "\u{000C}" {
                break;
            }
            if non_header_body_start_re().is_match(trimmed) {
                break;
            }
            let ends_sentence =
                trimmed.ends_with('.') || trimmed.ends_with('!') || trimmed.ends_with('?');
            let is_continuation = has_internal_column_gap(line)
                || (count_leading_spaces(line) >= 4
                    && trimmed.chars().count() <= 80
                    && !ends_sentence)
                || down_re.is_match(trimmed);
            if !is_continuation {
                break;
            }
            header_end = i;
        }

        let mut header_start = anchor_idx;
        let min_up = (prev_header_end + 1).max(anchor_idx as isize - 4) as usize;
        for i in (min_up..anchor_idx).rev() {
            let line = lines[i];
            let trimmed = line.trim();
            if trimmed.is_empty() || trimmed == "\u{000C}" {
                break;
            }
            if !(has_internal_column_gap(line) || up_re.is_match(trimmed)) {
                break;
            }
            header_start = i;
        }

        let mut cursor = header_start as isize - 1;
        let mut blank_skip = 0;
        while cursor > prev_header_end && lines[cursor as usize].trim().is_empty() && blank_skip < 3
        {
            cursor -= 1;
            blank_skip += 1;
        }

        let mut tags_line = None;
        if cursor > prev_header_end
            && lines[cursor as usize] != "\u{000C}"
            && is_tags_candidate_line(lines[cursor as usize])
        {
            tags_line = Some(lines[cursor as usize].trim().to_string());
            cursor -= 1;
            blank_skip = 0;
            while cursor > prev_header_end
                && lines[cursor as usize].trim().is_empty()
                && blank_skip < 3
            {
                cursor -= 1;
                blank_skip += 1;
            }
        }

        let mut title_lines = Vec::new();
        if cursor > prev_header_end
            && lines[cursor as usize] != "\u{000C}"
            && is_title_candidate_line(lines[cursor as usize])
        {
            title_lines.insert(0, lines[cursor as usize].trim().to_string());
            cursor -= 1;
            if cursor > prev_header_end
                && lines[cursor as usize] != "\u{000C}"
                && !lines[cursor as usize].trim().is_empty()
                && is_title_candidate_line(lines[cursor as usize])
            {
                title_lines.insert(0, lines[cursor as usize].trim().to_string());
                cursor -= 1;
            }
        }

        let block_start = if !title_lines.is_empty() {
            (cursor + 1) as usize
        } else if tags_line.is_some() {
            ((prev_header_end + 1).max(header_start as isize - 1)) as usize
        } else {
            header_start
        };

        pending.push(Pending {
            header_start,
            header_end,
            block_start,
            title_lines,
            tags_line,
        });
    }

    let intro_text = clean_body_text(&lines[0..pending[0].block_start]);
    let blocks: Vec<RawTechniqueBlock> = pending
        .iter()
        .enumerate()
        .map(|(idx, item)| {
            let body_start = item.header_end + 1;
            let body_end = if idx + 1 < pending.len() {
                pending[idx + 1].block_start
            } else {
                lines.len()
            };
            RawTechniqueBlock {
                header_lines: lines[item.header_start..=item.header_end]
                    .iter()
                    .map(|s| (*s).to_string())
                    .collect(),
                title_lines: item.title_lines.clone(),
                tags_line: item.tags_line.clone(),
                body_text: if body_start <= body_end {
                    clean_body_text(&lines[body_start..body_end])
                } else {
                    String::new()
                },
            }
        })
        .collect();

    (intro_text, blocks)
}

fn merge_header_columns(header_lines: &[String]) -> Vec<String> {
    static TOKEN_RE: OnceLock<Regex> = OnceLock::new();
    let token_re = TOKEN_RE.get_or_init(|| Regex::new(r"\S+(?: \S+)*").unwrap());

    let mut segments = Vec::new();
    for (line_idx, line) in header_lines.iter().enumerate() {
        for m in token_re.find_iter(line) {
            let start_col = line[..m.start()].chars().count();
            let text_len = m.as_str().chars().count();
            segments.push(TableSegment {
                line_idx,
                start_col,
                end_col: start_col + text_len,
                text: m.as_str().to_string(),
            });
        }
    }

    let mut clusters: Vec<HeaderCluster> = Vec::new();
    for seg in segments {
        let mut best_idx: Option<usize> = None;
        let mut best_score: isize = -1;

        for (idx, cluster) in clusters.iter().enumerate() {
            if seg.start_col <= cluster.max_col + 2
                && seg.end_col + 2 >= cluster.min_col
            {
                let overlap = seg.end_col.min(cluster.max_col) as isize
                    - seg.start_col.max(cluster.min_col) as isize;
                let score = overlap + 10;
                if score > best_score {
                    best_score = score;
                    best_idx = Some(idx);
                }
            }
        }

        if let Some(idx) = best_idx {
            let c = &mut clusters[idx];
            c.min_col = c.min_col.min(seg.start_col);
            c.max_col = c.max_col.max(seg.end_col);
            c.parts.push(seg);
        } else {
            clusters.push(HeaderCluster {
                min_col: seg.start_col,
                max_col: seg.end_col,
                parts: vec![seg],
            });
        }
    }

    clusters.sort_by_key(|c| c.min_col);
    clusters
        .into_iter()
        .map(|mut c| {
            c.parts.sort_by_key(|p| (p.line_idx, p.start_col));
            c.parts
                .iter()
                .map(|p| p.text.as_str())
                .collect::<Vec<_>>()
                .join(" ")
                .split_whitespace()
                .collect::<Vec<_>>()
                .join(" ")
        })
        .collect()
}

fn map_rank_token(
    token: &str,
    source_file: &str,
    technique_name: &str,
    warnings: &mut Vec<CatalogParseWarning>,
) -> (TechniqueRank, String) {
    let cleaned = token.trim();
    let upper = cleaned.to_uppercase();
    match upper.as_str() {
        "E" => (TechniqueRank::E, "E".to_string()),
        "D" => (TechniqueRank::D, "D".to_string()),
        "C" => (TechniqueRank::C, "C".to_string()),
        "B" => (TechniqueRank::B, "B".to_string()),
        "A" => (TechniqueRank::A, "A".to_string()),
        "S" => (TechniqueRank::S, "S".to_string()),
        "S+" | "C/B/A" | "B/A" => (TechniqueRank::Special, upper),
        _ => {
            let norm = normalize_ascii(cleaned);
            if norm == "especial" || norm == "unico" {
                (TechniqueRank::Special, cleaned.to_string())
            } else {
                warnings.push(CatalogParseWarning {
                    code: CatalogParseWarningCode::UnknownRankToken,
                    source_file: source_file.to_string(),
                    technique_name: Some(technique_name.to_string()),
                    detail: format!("Unrecognized rank token \"{cleaned}\", mapped to SPECIAL."),
                });
                (TechniqueRank::Special, cleaned.to_string())
            }
        }
    }
}

fn normalize_usage_type_token(raw: &str) -> String {
    let cleaned = raw.trim();
    match normalize_ascii(cleaned).as_str() {
        "ofensivo" => "Ofensivo".to_string(),
        "defensivo" => "Defensivo".to_string(),
        "contraataque" => "Contraataque".to_string(),
        "anticipacion" => "Anticipación".to_string(),
        "suplementario" => "Suplementario".to_string(),
        "combo" => "Combo".to_string(),
        "ataque" => "Ataque".to_string(),
        "defensa" => "Defensa".to_string(),
        "pasivo" => "Pasivo".to_string(),
        "pasiva" => "Pasiva".to_string(),
        "objeto" => "Objeto".to_string(),
        "consumible" => "Consumible".to_string(),
        _ => cleaned.split_whitespace().collect::<Vec<_>>().join(" "),
    }
}

fn parse_requirements_cell(
    raw_cell_body: &str,
    source_file: &str,
    technique_name: &str,
    warnings: &mut Vec<CatalogParseWarning>,
) -> (String, Vec<CatalogRequirement>, Option<i32>) {
    let trimmed = raw_cell_body.trim();
    if trimmed.is_empty() || trimmed == "-" {
        return (String::new(), Vec::new(), None);
    }

    static EXP_RE: OnceLock<Regex> = OnceLock::new();
    static FWD_RE: OnceLock<Regex> = OnceLock::new();
    static REV_RE: OnceLock<Regex> = OnceLock::new();
    let exp_re = EXP_RE.get_or_init(|| Regex::new(r"(?i)(\d+(?:[.,]\d{3})?)\s*EXP\b").unwrap());
    let fwd_re = FWD_RE.get_or_init(|| {
        Regex::new(r"(?i)(\d+(?:[.,]\d+)?)\s*(NIN|TAI|GEN|INT|FUE|AGI|SM|ESTAMINA|EST)\b").unwrap()
    });
    let rev_re = REV_RE.get_or_init(|| {
        Regex::new(r"(?i)\b(NIN|TAI|GEN|INT|FUE|AGI|SM|ESTAMINA|EST)\s+(\d+(?:[.,]\d+)?)\b").unwrap()
    });

    let exp_cost = exp_re.captures(trimmed).and_then(|cap| {
        let digits = cap.get(1)?.as_str().replace(['.', ','], "");
        digits.parse::<i32>().ok()
    });

    let mut requirements = Vec::new();
    let mut seen_stats: HashSet<StatKey> = HashSet::new();

    let mut add_req =
        |requirements: &mut Vec<CatalogRequirement>, raw_val: &str, raw_stat: &str| {
            let upper = raw_stat.to_uppercase();
            let stat_opt = if upper == "EST" {
                Some(StatKey::ESTAMINA)
            } else {
                StatKey::from_str_upper(&upper)
            };
            let Some(stat) = stat_opt else { return };
            let parsed: f64 = raw_val.replace(',', ".").parse().unwrap_or(f64::NAN);
            if !parsed.is_finite() || !(0.5..=5.0).contains(&parsed) {
                warnings.push(CatalogParseWarning {
                    code: CatalogParseWarningCode::MalformedRequirement,
                    source_file: source_file.to_string(),
                    technique_name: Some(technique_name.to_string()),
                    detail: format!(
                        "Out-of-range STAT requirement \"{raw_val} {raw_stat}\" in \"{trimmed}\"."
                    ),
                });
                return;
            }
            if seen_stats.insert(stat) {
                requirements.push(CatalogRequirement {
                    stat,
                    value: parsed,
                });
            }
        };

    for cap in fwd_re.captures_iter(trimmed) {
        add_req(&mut requirements, &cap[1], &cap[2]);
    }
    if requirements.is_empty() {
        for cap in rev_re.captures_iter(trimmed) {
            add_req(&mut requirements, &cap[2], &cap[1]);
        }
    }

    (trimmed.to_string(), requirements, exp_cost)
}

fn parse_header_table(
    header_lines: &[String],
    subtitle_tags: &[String],
    source_file: &str,
    technique_name: &str,
    warnings: &mut Vec<CatalogParseWarning>,
) -> ParsedHeaderFields {
    static RANK_RE: OnceLock<Regex> = OnceLock::new();
    static NO_SEALS_RE: OnceLock<Regex> = OnceLock::new();
    static SEALS_RE: OnceLock<Regex> = OnceLock::new();
    static BASE_DMG_RE: OnceLock<Regex> = OnceLock::new();
    static SIZE_RE: OnceLock<Regex> = OnceLock::new();
    static REQ_COLON_RE: OnceLock<Regex> = OnceLock::new();
    static REQ_SPACE_RE: OnceLock<Regex> = OnceLock::new();
    static STRICT_CH_RE: OnceLock<Regex> = OnceLock::new();
    static VAR_CH_RE: OnceLock<Regex> = OnceLock::new();
    static RANGE_RE: OnceLock<Regex> = OnceLock::new();
    static USAGE_RE: OnceLock<Regex> = OnceLock::new();

    let rank_re = RANK_RE.get_or_init(|| Regex::new(r"(?i)^Rango\s+(.+)$").unwrap());
    let no_seals_re = NO_SEALS_RE.get_or_init(|| Regex::new(r"(?i)^No\s+requiere\s+sellos$").unwrap());
    let seals_re = SEALS_RE.get_or_init(|| Regex::new(r"(?i)^Requiere\s+sellos$").unwrap());
    let base_dmg_re = BASE_DMG_RE.get_or_init(|| Regex::new(r"(?i)^Daño\s+Base:\s*(\d+)").unwrap());
    let size_re = SIZE_RE.get_or_init(|| Regex::new(r"(?i)^Tamaño:\s*(.+)$").unwrap());
    let req_colon_re =
        REQ_COLON_RE.get_or_init(|| Regex::new(r"(?i)^(?:Requisitos?|Requiere):\s*(.*)$").unwrap());
    let req_space_re = REQ_SPACE_RE.get_or_init(|| Regex::new(r"(?i)^Requisitos\s+(.*)$").unwrap());
    let strict_ch_re = STRICT_CH_RE.get_or_init(|| Regex::new(r"(?i)^(\d+)\s*CH$").unwrap());
    let var_ch_re = VAR_CH_RE.get_or_init(|| {
        Regex::new(r"(?i)^(?:Coste\s+Variable|Sin\s+coste|Variable|\d+\s*CH\b.*)$").unwrap()
    });
    let range_re = RANGE_RE.get_or_init(|| {
        Regex::new(r"(?i)^(?:Alcance|Área|Area|Propio|Contacto|Cónico|Conico|Línea|Linea|Campo|Objetivo|Radio|Frontal|Lineal)\b").unwrap()
    });
    let usage_re = USAGE_RE.get_or_init(|| {
        Regex::new(r"(?i)(?:Ofensivo|Defensivo|Contraataque|Anticipaci[oó]n|Suplementario|Combo|Ataque|Defensa|Pasiv[ao]|Arma\s+\S+|M[aá]scara|Objeto|Consumible)").unwrap()
    });

    let cells = merge_header_columns(header_lines);
    let mut rank = TechniqueRank::D;
    let mut rank_raw = "D".to_string();
    let mut requires_seals = None;
    let mut chakra_cost = String::new();
    let mut chakra_cost_number = None;
    let mut base_damage = None;
    let mut weapon_size = None;
    let mut range = String::new();
    let mut types: Vec<String> = Vec::new();
    let mut tags: Vec<String> = subtitle_tags.to_vec();
    let mut requirements_raw = String::new();
    let mut requirements = Vec::new();
    let mut exp_cost = None;

    for cell in cells {
        if let Some(cap) = rank_re.captures(&cell) {
            let (r, rr) = map_rank_token(&cap[1], source_file, technique_name, warnings);
            rank = r;
            rank_raw = rr;
            continue;
        }
        if no_seals_re.is_match(&cell) {
            requires_seals = Some(false);
            continue;
        }
        if seals_re.is_match(&cell) {
            requires_seals = Some(true);
            continue;
        }
        if let Some(cap) = base_dmg_re.captures(&cell) {
            base_damage = cap[1].parse::<i32>().ok();
            continue;
        }
        if let Some(cap) = size_re.captures(&cell) {
            let val = cap[1].trim();
            weapon_size = if val == "-" { None } else { Some(val.to_string()) };
            continue;
        }
        if let Some(cap) = req_colon_re.captures(&cell).or_else(|| req_space_re.captures(&cell)) {
            let (raw, reqs, exp) =
                parse_requirements_cell(&cap[1], source_file, technique_name, warnings);
            requirements_raw = raw;
            requirements = reqs;
            exp_cost = exp;
            continue;
        }
        if let Some(cap) = strict_ch_re.captures(&cell) {
            chakra_cost = format!("{} CH", &cap[1]);
            chakra_cost_number = cap[1].parse::<i32>().ok();
            continue;
        }
        if var_ch_re.is_match(&cell) {
            chakra_cost = cell;
            chakra_cost_number = None;
            continue;
        }
        if range_re.is_match(&cell) {
            if range.is_empty() {
                range = cell;
            } else {
                range = format!("{range} / {cell}");
            }
            continue;
        }
        if cell == "-" {
            continue;
        }
        if usage_re.is_match(&cell) {
            for part in cell.split('/') {
                let normalized = normalize_usage_type_token(part);
                if !normalized.is_empty() && !types.contains(&normalized) {
                    types.push(normalized);
                }
            }
            continue;
        }
        let clean = cell.trim().to_string();
        if !clean.is_empty() && !tags.contains(&clean) {
            tags.push(clean);
        }
    }

    ParsedHeaderFields {
        rank,
        rank_raw,
        requires_seals,
        chakra_cost,
        chakra_cost_number,
        base_damage,
        weapon_size,
        range,
        types,
        tags,
        requirements_raw,
        requirements,
        exp_cost,
    }
}

fn infer_category(header: &ParsedHeaderFields, branch: &str, source_file: &str) -> TechniqueCategory {
    let mut joined = header.tags.clone();
    joined.push(branch.to_string());
    joined.push(source_file.to_string());
    let norm_tags = normalize_ascii(&joined.join(" "));
    let norm_types: Vec<String> = header.types.iter().map(|t| normalize_ascii(t)).collect();

    static WEAPONS_RE: OnceLock<Regex> = OnceLock::new();
    static GEN_RE: OnceLock<Regex> = OnceLock::new();
    static TAI_RE: OnceLock<Regex> = OnceLock::new();
    static NIN_RE: OnceLock<Regex> = OnceLock::new();
    let weapons_re = WEAPONS_RE.get_or_init(|| {
        Regex::new(r"\b(?:armas|bukijutsu|kenjutsu|iaido|tachi|tantojutsu|kusarigamajutsu|shinobigatana)\b").unwrap()
    });
    let gen_re = GEN_RE.get_or_init(|| Regex::new(r"\bgenjutsu\b").unwrap());
    let tai_re = TAI_RE.get_or_init(|| {
        Regex::new(r"\b(?:taijutsu|jujutsu|koppojutsu|gyokko|shinden|gouken|nintaijutsu)\b").unwrap()
    });
    let nin_re = NIN_RE.get_or_init(|| {
        Regex::new(r"\b(?:ninjutsu|suiton|katon|fuuton|doton|raiton|hyouton|youton|futton|jiton|ranton|shouton|iryou|fuuinjutsu|bunshinjutsu|kinjutsu|kaifuu|kuchiyose|sensor|kekkei genkai|clan)\b").unwrap()
    });

    if header.base_damage.is_some()
        || norm_types.iter().any(|t| t.starts_with("arma"))
        || weapons_re.is_match(&norm_tags)
    {
        return TechniqueCategory::Weapons;
    }
    if gen_re.is_match(&norm_tags) {
        return TechniqueCategory::Genjutsu;
    }
    if tai_re.is_match(&norm_tags) {
        return TechniqueCategory::Taijutsu;
    }
    if !norm_types.is_empty()
        && norm_types
            .iter()
            .all(|t| t == "pasivo" || t == "pasiva")
    {
        return TechniqueCategory::Passive;
    }
    if nin_re.is_match(&norm_tags) {
        return TechniqueCategory::Ninjutsu;
    }
    TechniqueCategory::Other
}

fn infer_effect_type(header: &ParsedHeaderFields, body_text: &str) -> TechniqueEffectType {
    let norm_types = header
        .types
        .iter()
        .map(|t| normalize_ascii(t))
        .collect::<Vec<_>>()
        .join(" ");

    static DMG_TYPE_RE: OnceLock<Regex> = OnceLock::new();
    static DMG_BODY_RE: OnceLock<Regex> = OnceLock::new();
    static DEF_TYPE_RE: OnceLock<Regex> = OnceLock::new();
    static DEF_BODY_RE: OnceLock<Regex> = OnceLock::new();
    let dmg_type_re = DMG_TYPE_RE.get_or_init(|| {
        Regex::new(r"\b(?:ofensiv[ao]?|ataque|combo|arma ofensiva|arma de filo|arma arrojadiza)\b").unwrap()
    });
    let dmg_body_re = DMG_BODY_RE.get_or_init(|| Regex::new(r"\bDaña\b").unwrap());
    let def_type_re = DEF_TYPE_RE
        .get_or_init(|| Regex::new(r"\b(?:defensiv[ao]?|defensa|arma defensiva)\b").unwrap());
    let def_body_re =
        DEF_BODY_RE.get_or_init(|| Regex::new(r"(?i)\bDefiende\b|defensa (?:interna|externa)").unwrap());

    if dmg_type_re.is_match(&norm_types) || dmg_body_re.is_match(body_text) {
        return TechniqueEffectType::Damage;
    }
    if def_type_re.is_match(&norm_types) || def_body_re.is_match(body_text) {
        return TechniqueEffectType::Defense;
    }
    TechniqueEffectType::Utility
}

fn has_unclosed_paren(line: &str) -> bool {
    let mut depth = 0i32;
    for ch in line.chars() {
        if ch == '(' {
            depth += 1;
        } else if ch == ')' {
            depth -= 1;
        }
    }
    depth > 0
}

fn has_division_by_zero(expr: &str) -> bool {
    let bytes = expr.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'/' {
            let mut j = i + 1;
            while j < bytes.len() && bytes[j].is_ascii_whitespace() {
                j += 1;
            }
            if j < bytes.len() && bytes[j] == b'0' {
                let next = bytes.get(j + 1).copied();
                if !matches!(next, Some(b'.') | Some(b'0'..=b'9')) {
                    return true;
                }
            }
        }
        i += 1;
    }
    false
}

fn is_valid_evaluable_expression(expr: &str) -> bool {
    if expr.is_empty()
        || !expr.chars().all(|c| {
            c.is_ascii_uppercase()
                || c.is_ascii_digit()
                || matches!(c, '.' | '+' | '-' | '*' | '/' | '(' | ')' | ' ')
        })
    {
        return false;
    }
    static IDENT_RE: OnceLock<Regex> = OnceLock::new();
    let ident_re = IDENT_RE.get_or_init(|| Regex::new(r"[A-Z]+").unwrap());
    let idents: Vec<&str> = ident_re.find_iter(expr).map(|m| m.as_str()).collect();
    if idents.is_empty() {
        return false;
    }
    if idents.iter().any(|id| StatKey::from_str_upper(id).is_none()) {
        return false;
    }

    let mut depth = 0i32;
    for ch in expr.chars() {
        if ch == '(' {
            depth += 1;
        } else if ch == ')' {
            depth -= 1;
            if depth < 0 {
                return false;
            }
        }
    }
    if depth != 0 {
        return false;
    }
    static EMPTY_PAREN_RE: OnceLock<Regex> = OnceLock::new();
    let empty_paren_re = EMPTY_PAREN_RE.get_or_init(|| Regex::new(r"\(\s*\)").unwrap());
    if empty_paren_re.is_match(expr) {
        return false;
    }
    if expr.starts_with('*')
        || expr.starts_with('/')
        || expr.ends_with('+')
        || expr.ends_with('-')
        || expr.ends_with('*')
        || expr.ends_with('/')
    {
        return false;
    }
    !has_division_by_zero(expr)
}

fn normalize_formula_expression(raw_match: &str) -> String {
    static COMMA_DEC_RE: OnceLock<Regex> = OnceLock::new();
    static EST_RE: OnceLock<Regex> = OnceLock::new();
    static OP_RE: OnceLock<Regex> = OnceLock::new();
    static LP_RE: OnceLock<Regex> = OnceLock::new();
    static RP_RE: OnceLock<Regex> = OnceLock::new();

    let comma_re = COMMA_DEC_RE.get_or_init(|| Regex::new(r"(\d),(\d)").unwrap());
    let est_re = EST_RE.get_or_init(|| Regex::new(r"\bEST\b").unwrap());
    let op_re = OP_RE.get_or_init(|| Regex::new(r"\s*([+\-*/])\s*").unwrap());
    let lp_re = LP_RE.get_or_init(|| Regex::new(r"\(\s+").unwrap());
    let rp_re = RP_RE.get_or_init(|| Regex::new(r"\s+\)").unwrap());

    let s = raw_match.replace('×', "*");
    let s = comma_re.replace_all(&s, "$1.$2");
    let s = est_re.replace_all(&s, "ESTAMINA");
    let s = s.split_whitespace().collect::<Vec<_>>().join(" ");
    let s = op_re.replace_all(&s, " $1 ");
    let s = lp_re.replace_all(&s, "(");
    let mut normalized = rp_re.replace_all(&s, ")").trim().to_string();

    while normalized.starts_with('(') && normalized.ends_with(')') {
        let mut depth = 0i32;
        let mut wraps_whole = true;
        let len = normalized.len();
        for (idx, ch) in normalized.char_indices() {
            if ch == '(' {
                depth += 1;
            } else if ch == ')' {
                depth -= 1;
            }
            if depth == 0 && idx + ch.len_utf8() < len {
                wraps_whole = false;
                break;
            }
        }
        if wraps_whole {
            normalized = normalized[1..normalized.len() - 1].trim().to_string();
        } else {
            break;
        }
    }

    normalized
}

fn is_formula_variable(ident: &str) -> bool {
    StatKey::from_str_upper(ident).is_some()
        || ident == "EST"
        || NON_STAT_FORMULA_VARIABLES.contains(&ident)
}

pub fn extract_formulas(body_text: &str) -> Vec<CatalogFormula> {
    if body_text.trim().is_empty() {
        return Vec::new();
    }

    static LABEL_RE: OnceLock<Regex> = OnceLock::new();
    static NON_COMBAT_RE: OnceLock<Regex> = OnceLock::new();
    static EXPR_RE: OnceLock<Regex> = OnceLock::new();
    static ACLAR_RE: OnceLock<Regex> = OnceLock::new();
    static IDENT_RE: OnceLock<Regex> = OnceLock::new();

    let label_re = LABEL_RE.get_or_init(|| {
        Regex::new(r"(?i)^(Uso\s+\d+(?:\s*\([^)]+\))?|Renkei\s+Ninjutsu|(?:Primera|Segunda|Tercera)\s+Fase|Fuerza|Agilidad|Modo\s+[^:]{1,30}|Nivel\s+\d+)\s*:").unwrap()
    });
    let non_combat_re = NON_COMBAT_RE.get_or_init(|| {
        Regex::new(r"(?i)^\s+(?:usos?|rondas?|acciones?|turnos?|casillas?|metros?|segundos?)\b").unwrap()
    });
    let expr_re = EXPR_RE.get_or_init(|| {
        Regex::new(r"(?:\(\s*(?:[A-Z]{2,8}|ESTAMINA)\s*[×*/+\-][^)]+\)|(?:[A-Z]{2,8}|ESTAMINA)\s*[×*/+\-]\s*(?:\d+(?:[.,]\d+)?|\([^)]+\)|[A-Z]{2,8}|ESTAMINA))(?:\s*[×*/+\-]\s*(?:\(\s*(?:[A-Z]{2,8}|ESTAMINA|\d+(?:[.,]\d+)?)(?:\s*[×*/+\-]\s*(?:[A-Z]{2,8}|ESTAMINA|\d+(?:[.,]\d+)?))*\s*\)|(?:[A-Z]{2,8}|ESTAMINA)\s*[×*/+\-]\s*\d+(?:[.,]\d+)?|[A-Z]{2,8}|ESTAMINA|\d+(?:[.,]\d+)?))*").unwrap()
    });
    let aclar_re = ACLAR_RE.get_or_init(|| Regex::new(r"(?i)^Aclaraciones?:").unwrap());
    let ident_re = IDENT_RE.get_or_init(|| Regex::new(r"\b[A-Z]+\b").unwrap());

    let raw_lines: Vec<&str> = body_text.split('\n').collect();
    let mut joined_lines = Vec::new();
    let mut i = 0;
    while i < raw_lines.len() {
        let mut current = raw_lines[i].trim().to_string();
        while i + 1 < raw_lines.len()
            && !current.is_empty()
            && (current.ends_with(['+', '-', '*', '/']) || has_unclosed_paren(&current))
        {
            let next = raw_lines[i + 1].trim();
            if next.is_empty() {
                break;
            }
            current = format!("{current} {next}");
            i += 1;
        }
        joined_lines.push(current);
        i += 1;
    }

    let mut formulas = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    let mut current_label: Option<String> = None;

    for line in &joined_lines {
        if line.is_empty() || aclar_re.is_match(line) {
            current_label = None;
            continue;
        }
        if let Some(cap) = label_re.captures(line) {
            current_label = Some(
                cap[1]
                    .split_whitespace()
                    .collect::<Vec<_>>()
                    .join(" "),
            );
        }

        for m in expr_re.find_iter(line) {
            let raw_expr = m.as_str().trim();
            let after = &line[m.end()..];
            if non_combat_re.is_match(after) {
                continue;
            }
            let has_var = ident_re
                .find_iter(raw_expr)
                .any(|im| is_formula_variable(im.as_str()));
            if !has_var {
                continue;
            }
            let expression = normalize_formula_expression(raw_expr);
            let evaluable = is_valid_evaluable_expression(&expression);
            let dedup_key = format!("{}::{expression}", current_label.as_deref().unwrap_or(""));
            if !seen.insert(dedup_key) {
                continue;
            }
            formulas.push(CatalogFormula {
                label: current_label.clone(),
                expression,
                raw: raw_expr.to_string(),
                evaluable,
            });
        }
    }

    formulas
}

pub fn resolve_village_and_branch(source_file: &str) -> (String, String) {
    let parts: Vec<&str> = source_file.split('/').filter(|p| !p.is_empty()).collect();
    let raw_village = parts.first().copied().unwrap_or("GENERAL").to_uppercase();
    let village = village_display_name(&raw_village);

    if parts.len() <= 2 {
        let file_stem = filename_to_title(source_file);
        let norm_key = normalize_ascii(&file_stem)
            .chars()
            .map(|c| if c.is_ascii_alphanumeric() { c } else { ' ' })
            .collect::<String>()
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ");
        let branch = branch_segment_display_name(&norm_key)
            .map(|s| s.to_string())
            .unwrap_or(file_stem);
        return (village, branch);
    }

    let mut normalized_segments: Vec<String> = Vec::new();
    for seg in &parts[1..parts.len() - 1] {
        let norm_key = normalize_ascii(seg)
            .chars()
            .map(|c| if c.is_ascii_alphanumeric() { c } else { ' ' })
            .collect::<String>()
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ");
        let mapped = branch_segment_display_name(&norm_key)
            .map(|s| s.to_string())
            .unwrap_or_else(|| seg.trim().to_string());
        if mapped == "Limitadas / Exclusivas" && !normalized_segments.is_empty() {
            continue;
        }
        normalized_segments.push(mapped);
    }

    (village, normalized_segments.join(" / "))
}

pub fn resolve_availability(
    source_file: &str,
    intro_text: &str,
    full_normalized_text: &str,
) -> CatalogAvailability {
    let upper_path = source_file.to_uppercase();
    if upper_path.contains("CONTENIDO EXCLUSIVO") || upper_path.contains("CONTENIDO SUPERIOR") {
        return CatalogAvailability::Exclusive;
    }
    if upper_path.contains("ARMAS LIMITADAS") || upper_path.contains("ARMAS _ OBJETOS LIMITADOS") {
        return CatalogAvailability::Limited;
    }

    static LIM_EX_PATH_RE: OnceLock<Regex> = OnceLock::new();
    static EX_WORD_RE: OnceLock<Regex> = OnceLock::new();
    static LIM_WORD_RE: OnceLock<Regex> = OnceLock::new();
    static INTRO_TIPO_RE: OnceLock<Regex> = OnceLock::new();

    let lim_ex_re =
        LIM_EX_PATH_RE.get_or_init(|| Regex::new(r"(?i)LIMITAD[AO]?S?\s*[_Y/]*\s*EXCLUSIV").unwrap());
    let ex_re = EX_WORD_RE.get_or_init(|| Regex::new(r"(?i)\bexclusiv[ao]s?\b").unwrap());
    let lim_re = LIM_WORD_RE.get_or_init(|| Regex::new(r"(?i)\blimitad[ao]s?\b").unwrap());
    let intro_re =
        INTRO_TIPO_RE.get_or_init(|| Regex::new(r"(?i)TIPO:\s*(Limitad[ao]|Exclusiv[ao])").unwrap());

    if lim_ex_re.is_match(&upper_path) || upper_path.contains("LIMITADAS _ EXCLUSIVAS") {
        let mentions_ex = ex_re.is_match(full_normalized_text);
        let mentions_lim = lim_re.is_match(full_normalized_text);
        return if mentions_ex && !mentions_lim {
            CatalogAvailability::Exclusive
        } else {
            CatalogAvailability::Limited
        };
    }

    if let Some(cap) = intro_re.captures(intro_text) {
        return if cap[1].to_lowercase().starts_with("exclusiv") {
            CatalogAvailability::Exclusive
        } else {
            CatalogAvailability::Limited
        };
    }

    CatalogAvailability::General
}

fn build_base_catalog_id(village: &str, branch: &str, romaji_name: &str) -> String {
    let raw = format!(
        "{}/{}/{}",
        slugify_catalog_segment(village),
        slugify_catalog_segment(branch),
        slugify_catalog_segment(romaji_name)
    );
    if raw.len() <= MAX_CATALOG_ID_SLUG_LENGTH {
        raw
    } else {
        raw[..MAX_CATALOG_ID_SLUG_LENGTH]
            .trim_end_matches('-')
            .to_string()
    }
}

pub fn parse_catalog_document(raw_text: &str, source_file: &str) -> DocumentParseResult {
    let mut warnings = Vec::new();
    let normalized_text = normalize_pdf_text(raw_text);

    if normalized_text.trim().is_empty() {
        warnings.push(CatalogParseWarning {
            code: CatalogParseWarningCode::PdfEmptyText,
            source_file: source_file.to_string(),
            technique_name: None,
            detail: "pdftotext produced empty output.".to_string(),
        });
        return DocumentParseResult {
            techniques: Vec::new(),
            warnings,
        };
    }

    let (intro_text, blocks) = split_document_into_blocks(&normalized_text);
    if blocks.is_empty() {
        warnings.push(CatalogParseWarning {
            code: CatalogParseWarningCode::NoTechniquesFound,
            source_file: source_file.to_string(),
            technique_name: None,
            detail: "No valid Rango header tables found in document.".to_string(),
        });
        return DocumentParseResult {
            techniques: Vec::new(),
            warnings,
        };
    }

    let (village, branch) = resolve_village_and_branch(source_file);
    let availability = resolve_availability(source_file, &intro_text, &normalized_text);
    let mut techniques = Vec::with_capacity(blocks.len());

    for block in blocks {
        let mut full_name = block
            .title_lines
            .join(" ")
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ");
        if full_name.is_empty() {
            full_name = filename_to_title(source_file);
            warnings.push(CatalogParseWarning {
                code: CatalogParseWarningCode::TitleFallbackFilename,
                source_file: source_file.to_string(),
                technique_name: Some(full_name.clone()),
                detail: "Missing technique title above header table; fell back to filename."
                    .to_string(),
            });
        }

        let (romaji_name, spanish_name) = split_title_parts(&full_name);
        let subtitle_tags: Vec<String> = block
            .tags_line
            .as_deref()
            .map(|line| {
                line.trim_end_matches('.')
                    .split(',')
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty())
                    .collect()
            })
            .unwrap_or_default();

        let header = parse_header_table(
            &block.header_lines,
            &subtitle_tags,
            source_file,
            &full_name,
            &mut warnings,
        );

        if block.body_text.is_empty() {
            warnings.push(CatalogParseWarning {
                code: CatalogParseWarningCode::EmptyDescription,
                source_file: source_file.to_string(),
                technique_name: Some(full_name.clone()),
                detail: "Technique body text is empty.".to_string(),
            });
        }

        let category = infer_category(&header, &branch, source_file);
        let effect_type = infer_effect_type(&header, &block.body_text);
        let formulas = extract_formulas(&block.body_text);
        let id = build_base_catalog_id(&village, &branch, &romaji_name);

        techniques.push(CatalogTechnique {
            id,
            name: full_name,
            romaji_name,
            spanish_name,
            village: village.clone(),
            branch: branch.clone(),
            availability,
            rank: header.rank,
            rank_raw: header.rank_raw,
            category,
            effect_type,
            tags: header.tags,
            types: header.types,
            requires_seals: header.requires_seals,
            range: header.range,
            chakra_cost: header.chakra_cost,
            chakra_cost_number: header.chakra_cost_number,
            base_damage: header.base_damage,
            weapon_size: header.weapon_size,
            requirements: header.requirements,
            requirements_raw: header.requirements_raw,
            exp_cost: header.exp_cost,
            formulas,
            description: block.body_text,
            source_file: source_file.to_string(),
        });
    }

    DocumentParseResult {
        techniques,
        warnings,
    }
}

pub fn finalize_catalog_techniques(
    raw_techniques: Vec<CatalogTechnique>,
    warnings: &mut Vec<CatalogParseWarning>,
) -> Vec<CatalogTechnique> {
    let mut used_ids: HashMap<String, usize> = HashMap::new();
    let mut resolved = Vec::with_capacity(raw_techniques.len());

    for mut tech in raw_techniques {
        let count = used_ids.get(&tech.id).copied().unwrap_or(0);
        if count == 0 {
            used_ids.insert(tech.id.clone(), 1);
            resolved.push(tech);
        } else {
            let mut suffix = count + 1;
            let base_prefix = if tech.id.len() > MAX_CATALOG_ID_SLUG_LENGTH - 4 {
                &tech.id[..MAX_CATALOG_ID_SLUG_LENGTH - 4]
            } else {
                &tech.id
            };
            let mut candidate = format!("{base_prefix}-{suffix}");
            while used_ids.contains_key(&candidate) {
                suffix += 1;
                candidate = format!("{base_prefix}-{suffix}");
            }
            used_ids.insert(tech.id.clone(), suffix);
            used_ids.insert(candidate.clone(), 1);
            warnings.push(CatalogParseWarning {
                code: CatalogParseWarningCode::DuplicateIdResolved,
                source_file: tech.source_file.clone(),
                technique_name: Some(tech.name.clone()),
                detail: format!("Duplicate ID \"{}\" resolved to \"{candidate}\".", tech.id),
            });
            tech.id = candidate;
            resolved.push(tech);
        }
    }

    resolved.sort_by(|a, b| a.id.cmp(&b.id));
    resolved
}
