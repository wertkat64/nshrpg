use std::collections::{HashMap, HashSet};

use crate::ability_sheet::constants::{
    ALL_TABS_FILTER_ID, HABBO_MAX_CHAT_CHARS, MAX_EXPRESSION_DEPTH, MAX_EXPRESSION_LENGTH,
};
use crate::ability_sheet::types::{
    AbilityBlock, AbilitySheetData, RenderedAbilityBlock, RenderedAbilityLine, RenderedQuickLine,
    WeaponBaseValues,
};
use crate::catalog::requirements::{
    PreparedSearchQuery, normalize_search_text, score_normalized_str, score_search_text,
};
use crate::combat::constants::MAX_COMBAT_INT_USES;
use crate::combat::types::{CombatSetupDraft, TeamId};
use crate::rules::{
    Character, CharacterDraft, CharacterProfile, CharacterTechnique, CustomTechnique, StatsMap,
    TechniqueCategory, TechniqueEffectType, TechniqueRank, calculate_character_stats,
};

fn infer_technique_category(block: &AbilityBlock) -> TechniqueCategory {
    let cls = block.classification.to_ascii_uppercase();
    let sec = block.section.to_ascii_uppercase();
    if cls.contains("PASIVA") || block.title.to_ascii_lowercase().contains("pasiva") {
        TechniqueCategory::Passive
    } else if cls.contains("GEN") || sec.contains("GENJUTSU") {
        TechniqueCategory::Genjutsu
    } else if cls.contains("KUSARI")
        || cls.contains("BUKI")
        || cls.contains("SHURIKEN")
        || cls.contains("ARMA")
        || sec.contains("KUSARI")
        || sec.contains("SHURIKEN")
        || sec.contains("ARMAS")
    {
        TechniqueCategory::Weapons
    } else if cls.contains("TAI") && !cls.contains("NIN") {
        TechniqueCategory::Taijutsu
    } else if cls.contains("NIN")
        || cls.contains("FUUIN")
        || sec.contains("SUITON")
        || sec.contains("FUUTON")
        || sec.contains("KATON")
        || sec.contains("DOTON")
        || sec.contains("RAITON")
        || sec.contains("FUUIN")
        || sec.contains("IRYOU")
        || sec.contains("SENSOR")
        || sec.contains("BUNSHIN")
        || sec.contains("KUCHIYOSE")
        || sec.contains("ANBU")
    {
        TechniqueCategory::Ninjutsu
    } else {
        TechniqueCategory::Other
    }
}

fn infer_technique_rank(rank: &str) -> TechniqueRank {
    let trimmed = rank.trim().to_ascii_uppercase();
    match trimmed.as_str() {
        "E" => TechniqueRank::E,
        "D" => TechniqueRank::D,
        "C" => TechniqueRank::C,
        "B" => TechniqueRank::B,
        "A" => TechniqueRank::A,
        "S" => TechniqueRank::S,
        _ if trimmed.starts_with("D/") => TechniqueRank::D,
        _ if trimmed.starts_with("C/") => TechniqueRank::C,
        _ if trimmed.starts_with("B/") => TechniqueRank::B,
        _ => TechniqueRank::Special,
    }
}

fn extract_sheet_formula_if_stat_only(template: &str) -> String {
    let Some(start) = template.find("{{") else {
        return String::new();
    };
    let rest = &template[start + 2..];
    let Some(end) = rest.find("}}") else {
        return String::new();
    };
    let expr = rest[..end].trim();
    let upper = expr.to_ascii_uppercase();
    if upper.contains("W_")
        || upper.contains("VIT")
        || upper.contains("CH")
        || upper.contains("ROUND")
        || upper.contains("_RAW")
    {
        return String::new();
    }
    expr.to_string()
}

/// Build a `CharacterDraft` from any loaded `AbilitySheetData` JSON so importing a personal
/// ability sheet can automatically register the character profile, stats, and techniques.
pub fn sheet_character_draft(sheet: &AbilitySheetData) -> CharacterDraft {
    let mut seen_names: HashSet<String> = HashSet::new();
    let mut techniques: Vec<CharacterTechnique> = Vec::new();

    for block in &sheet.abilities {
        if block.section.eq_ignore_ascii_case("COMANDOS")
            || block.section.eq_ignore_ascii_case("ARMAS")
        {
            continue;
        }
        let norm_title = normalize_search_text(&block.title);
        if norm_title.is_empty() || !seen_names.insert(norm_title) {
            continue;
        }
        let primary = block.lines.first();
        let chakra_cost = primary
            .map(|l| l.ch.trim_matches(['[', ']']).trim().to_string())
            .unwrap_or_default();
        let first_tpl = primary.map(|l| l.template.as_str()).unwrap_or("");
        let effect_type = if block.tab_id == "defensive" || first_tpl.contains("Defiendo") {
            TechniqueEffectType::Defense
        } else if block.tab_id == "offensive" || first_tpl.contains("(-") {
            TechniqueEffectType::Damage
        } else {
            TechniqueEffectType::Utility
        };

        let mut desc_parts: Vec<String> = Vec::new();
        for ln in &block.lines {
            if !ln.cd.is_empty() && !desc_parts.contains(&ln.cd) {
                desc_parts.push(ln.cd.clone());
            }
        }
        for note in &block.notes {
            desc_parts.push(note.clone());
        }

        techniques.push(CharacterTechnique::Custom(CustomTechnique {
            id: format!("sheet-tech-{}", block.id),
            name: block.title.clone(),
            category: infer_technique_category(block),
            rank: infer_technique_rank(&block.rank),
            chakra_cost,
            effect_type,
            formula: extract_sheet_formula_if_stat_only(first_tpl),
            description: desc_parts.join("\n"),
        }));
    }

    CharacterDraft {
        id: None,
        profile: CharacterProfile {
            name: sheet.profile_name.trim().to_string(),
            village: sheet.village.trim().to_string(),
            ninja_rank: sheet.ninja_rank.trim().to_string(),
            specialty: sheet.specialty.trim().to_string(),
            vit_bonus: sheet.vit_bonus,
            ch_bonus: sheet.ch_bonus,
            int_uses_bonus: 0,
        },
        stats: sheet.default_stats,
        techniques,
    }
}

/// Find an existing character matching the personal ability sheet preset (by linked ID or name).
pub fn find_matching_sheet_character<'a>(
    sheet: &AbilitySheetData,
    characters: &'a [Character],
    profile_character_id: Option<&str>,
) -> Option<&'a Character> {
    if let Some(char_id) = profile_character_id
        && let Some(found) = characters.iter().find(|c| c.id == char_id)
    {
        return Some(found);
    }
    let target_norm = normalize_search_text(&sheet.profile_name);
    characters
        .iter()
        .find(|c| normalize_search_text(&c.profile.name) == target_norm)
}

/// Register the activated personal character into `CombatSetupDraft` if not already present.
/// Prefers the first unlinked attacker slot, then any unlinked slot, leaving existing fighters intact.
pub fn ensure_character_in_combat_setup(
    setup_draft: &mut CombatSetupDraft,
    character: &Character,
    sheet: &AbilitySheetData,
) -> bool {
    let char_name_norm = normalize_search_text(&character.profile.name);
    let already_present = setup_draft.slots.iter().any(|slot| {
        slot.source_character_id.as_deref() == Some(character.id.as_str())
            || normalize_search_text(&slot.name) == char_name_norm
    });
    if already_present {
        return false;
    }

    let target_idx = setup_draft
        .slots
        .iter()
        .position(|s| s.team == TeamId::Attacker && s.source_character_id.is_none())
        .or_else(|| {
            setup_draft
                .slots
                .iter()
                .position(|s| s.source_character_id.is_none())
        });

    let Some(idx) = target_idx else {
        return false;
    };

    let calc = calculate_character_stats(character.stats);
    let is_sheet_profile =
        normalize_search_text(&character.profile.name) == normalize_search_text(&sheet.profile_name);
    let vit_bonus = if character.profile.vit_bonus != 0 {
        character.profile.vit_bonus
    } else if is_sheet_profile {
        sheet.vit_bonus
    } else {
        0
    };
    let ch_bonus = if character.profile.ch_bonus != 0 {
        character.profile.ch_bonus
    } else if is_sheet_profile {
        sheet.ch_bonus
    } else {
        0
    };

    if let Some(slot) = setup_draft.slots.get_mut(idx) {
        slot.source_character_id = Some(character.id.clone());
        slot.name = character.profile.name.clone();
        slot.rank_code = calc.rank.code.as_str().to_string();
        slot.stats = Some(character.stats);
        slot.sheet_techniques = character.techniques.clone();
        slot.max_vit = (calc.derived.vit + vit_bonus).max(1);
        slot.max_ch = (calc.derived.ch + ch_bonus).max(0);
        slot.base_vel = calc.derived.speed;
        slot.int_tool_uses_max = (calc.special_effects.supplementary_items
            + character.profile.int_uses_bonus)
            .clamp(0, MAX_COMBAT_INT_USES);
        return true;
    }
    false
}

/// Resolve the active `StatsMap` for the personal ability sheet.
/// Uses the explicitly linked character if found, otherwise a saved character matching the
/// preset profile name, and finally falls back to the Excel preset baseline stats.
pub fn resolve_sheet_stats(
    sheet: &AbilitySheetData,
    characters: &[Character],
    profile_character_id: Option<&str>,
) -> (StatsMap, String, bool) {
    if let Some(char_id) = profile_character_id
        && let Some(found) = characters.iter().find(|c| c.id == char_id)
    {
        return (found.stats, found.profile.name.clone(), true);
    }

    let target_norm = normalize_search_text(&sheet.profile_name);
    if let Some(found) = characters
        .iter()
        .find(|c| normalize_search_text(&c.profile.name) == target_norm)
    {
        return (found.stats, found.profile.name.clone(), true);
    }

    (sheet.default_stats, sheet.profile_name.clone(), false)
}

#[derive(Debug, Clone, PartialEq)]
enum ExprToken {
    Number(f64),
    Ident(String),
    Plus,
    Minus,
    Star,
    Slash,
    LParen,
    RParen,
}

fn tokenize_expr(input: &str) -> Result<Vec<ExprToken>, ()> {
    if input.len() > MAX_EXPRESSION_LENGTH {
        return Err(());
    }
    let bytes = input.as_bytes();
    let mut i = 0;
    let mut tokens = Vec::new();
    while i < bytes.len() {
        let ch = bytes[i] as char;
        if ch.is_ascii_whitespace() {
            i += 1;
            continue;
        }
        match ch {
            '+' => {
                tokens.push(ExprToken::Plus);
                i += 1;
            }
            '-' => {
                tokens.push(ExprToken::Minus);
                i += 1;
            }
            '*' => {
                tokens.push(ExprToken::Star);
                i += 1;
            }
            '/' => {
                tokens.push(ExprToken::Slash);
                i += 1;
            }
            '(' => {
                tokens.push(ExprToken::LParen);
                i += 1;
            }
            ')' => {
                tokens.push(ExprToken::RParen);
                i += 1;
            }
            c if c.is_ascii_digit() || c == '.' => {
                let start = i;
                let mut seen_dot = false;
                while i < bytes.len() {
                    let cur = bytes[i] as char;
                    if cur.is_ascii_digit() {
                        i += 1;
                    } else if cur == '.' && !seen_dot {
                        seen_dot = true;
                        i += 1;
                    } else {
                        break;
                    }
                }
                let raw = &input[start..i];
                let num = raw.parse::<f64>().map_err(|_| ())?;
                if !num.is_finite() {
                    return Err(());
                }
                tokens.push(ExprToken::Number(num));
            }
            c if c.is_ascii_alphabetic() || c == '_' => {
                let start = i;
                while i < bytes.len() {
                    let cur = bytes[i] as char;
                    if cur.is_ascii_alphanumeric() || cur == '_' {
                        i += 1;
                    } else {
                        break;
                    }
                }
                tokens.push(ExprToken::Ident(input[start..i].to_string()));
            }
            _ => return Err(()),
        }
    }
    Ok(tokens)
}

struct ExprParser<'a> {
    tokens: &'a [ExprToken],
    pos: usize,
    vars: &'a HashMap<&'static str, f64>,
}

impl<'a> ExprParser<'a> {
    fn peek(&self) -> Option<&ExprToken> {
        self.tokens.get(self.pos)
    }

    fn parse_add_sub(&mut self, depth: usize) -> Result<f64, ()> {
        if depth > MAX_EXPRESSION_DEPTH {
            return Err(());
        }
        let mut left = self.parse_mul_div(depth + 1)?;
        while let Some(tok) = self.peek() {
            match tok {
                ExprToken::Plus => {
                    self.pos += 1;
                    let right = self.parse_mul_div(depth + 1)?;
                    left += right;
                }
                ExprToken::Minus => {
                    self.pos += 1;
                    let right = self.parse_mul_div(depth + 1)?;
                    left -= right;
                }
                _ => break,
            }
        }
        Ok(left)
    }

    fn parse_mul_div(&mut self, depth: usize) -> Result<f64, ()> {
        if depth > MAX_EXPRESSION_DEPTH {
            return Err(());
        }
        let mut left = self.parse_unary(depth + 1)?;
        while let Some(tok) = self.peek() {
            match tok {
                ExprToken::Star => {
                    self.pos += 1;
                    let right = self.parse_unary(depth + 1)?;
                    left *= right;
                }
                ExprToken::Slash => {
                    self.pos += 1;
                    let right = self.parse_unary(depth + 1)?;
                    if right.abs() < f64::EPSILON {
                        return Err(());
                    }
                    left /= right;
                }
                _ => break,
            }
        }
        Ok(left)
    }

    fn parse_unary(&mut self, depth: usize) -> Result<f64, ()> {
        if depth > MAX_EXPRESSION_DEPTH {
            return Err(());
        }
        match self.peek() {
            Some(ExprToken::Minus) => {
                self.pos += 1;
                Ok(-self.parse_unary(depth + 1)?)
            }
            Some(ExprToken::Plus) => {
                self.pos += 1;
                self.parse_unary(depth + 1)
            }
            _ => self.parse_primary(depth + 1),
        }
    }

    fn parse_primary(&mut self, depth: usize) -> Result<f64, ()> {
        if depth > MAX_EXPRESSION_DEPTH {
            return Err(());
        }
        match self.peek().cloned() {
            Some(ExprToken::Number(n)) => {
                self.pos += 1;
                Ok(n)
            }
            Some(ExprToken::Ident(name)) => {
                self.pos += 1;
                if name.eq_ignore_ascii_case("round")
                    && matches!(self.peek(), Some(ExprToken::LParen))
                {
                    self.pos += 1;
                    let val = self.parse_add_sub(depth + 1)?;
                    if !matches!(self.peek(), Some(ExprToken::RParen)) {
                        return Err(());
                    }
                    self.pos += 1;
                    // f64::round uses round-half-away-from-zero, matching Excel ROUND(x, 0).
                    return Ok(val.round());
                }
                let upper = name.to_ascii_uppercase();
                self.vars.get(upper.as_str()).copied().ok_or(())
            }
            Some(ExprToken::LParen) => {
                self.pos += 1;
                let val = self.parse_add_sub(depth + 1)?;
                if !matches!(self.peek(), Some(ExprToken::RParen)) {
                    return Err(());
                }
                self.pos += 1;
                Ok(val)
            }
            _ => Err(()),
        }
    }
}

pub fn build_eval_variables(
    stats: StatsMap,
    weapons: WeaponBaseValues,
    vit_bonus: i32,
    ch_bonus: i32,
    armor_res_bonus: u8,
) -> HashMap<&'static str, f64> {
    let calc = calculate_character_stats(stats);
    let mut vars = HashMap::with_capacity(24);
    vars.insert("NIN", stats.NIN * 100.0);
    vars.insert("TAI", stats.TAI * 100.0);
    vars.insert("GEN", stats.GEN * 100.0);
    vars.insert("FUE", stats.FUE * 100.0);
    vars.insert("INT", stats.INT * 100.0);
    vars.insert("AGI", stats.AGI * 100.0);
    vars.insert("EST", stats.ESTAMINA * 100.0);
    vars.insert("SM", stats.SM * 100.0);
    vars.insert("AGI_RAW", stats.AGI);
    vars.insert("EST_RAW", stats.ESTAMINA);
    vars.insert("VIT", (calc.derived.vit + vit_bonus) as f64);
    vars.insert("CH", (calc.derived.ch + ch_bonus) as f64);
    vars.insert("VEL", calc.derived.speed as f64);
    vars.insert("RES", calc.derived.res_percent as f64);
    vars.insert(
        "RES_WITH_ARMOR",
        calc.derived.res_percent.saturating_add(armor_res_bonus) as f64,
    );
    vars.insert("PER", calc.derived.per_val as f64);
    vars.insert("REF", calc.derived.ref_val as f64);
    vars.insert("W_SHURIKEN", weapons.shuriken);
    vars.insert("W_KUNAI", weapons.kunai);
    vars.insert("W_SENBON", weapons.senbon);
    vars.insert("W_FUUMA", weapons.fuuma_shuriken);
    vars.insert("W_ARMA", weapons.weapon);
    vars
}

pub fn evaluate_sheet_expression(expr: &str, vars: &HashMap<&'static str, f64>) -> Option<i64> {
    let tokens = tokenize_expr(expr).ok()?;
    if tokens.is_empty() {
        return None;
    }
    let mut parser = ExprParser {
        tokens: &tokens,
        pos: 0,
        vars,
    };
    let val = parser.parse_add_sub(0).ok()?;
    if parser.pos != tokens.len() || !val.is_finite() {
        return None;
    }
    Some(val.round() as i64)
}

pub fn render_macro_template(template: &str, vars: &HashMap<&'static str, f64>) -> String {
    let mut out = String::with_capacity(template.len());
    let mut rest = template;
    while let Some(start) = rest.find("{{") {
        out.push_str(&rest[..start]);
        let after_start = &rest[start + 2..];
        let Some(end) = after_start.find("}}") else {
            out.push_str(&rest[start..]);
            return out;
        };
        let expr = after_start[..end].trim();
        if let Some(num) = evaluate_sheet_expression(expr, vars) {
            out.push_str(&num.to_string());
        } else {
            out.push_str("{{");
            out.push_str(expr);
            out.push_str("}}");
        }
        rest = &after_start[end + 2..];
    }
    out.push_str(rest);
    out
}

pub fn render_quick_header_lines(
    sheet: &AbilitySheetData,
    stats: StatsMap,
) -> Vec<RenderedQuickLine> {
    let vars = build_eval_variables(
        stats,
        sheet.default_weapons,
        sheet.vit_bonus,
        sheet.ch_bonus,
        sheet.armor_res_bonus,
    );
    sheet
        .quick_header_lines
        .iter()
        .map(|ln| RenderedQuickLine {
            id: ln.id.clone(),
            label: ln.label.clone(),
            text: render_macro_template(&ln.template, &vars),
        })
        .collect()
}

fn paren_depth(s: &str) -> i32 {
    let mut depth = 0i32;
    for ch in s.chars() {
        match ch {
            '(' => depth += 1,
            ')' => depth -= 1,
            _ => {}
        }
    }
    depth
}

fn bracket_depth(s: &str) -> i32 {
    let mut depth = 0i32;
    for ch in s.chars() {
        match ch {
            '[' => depth += 1,
            ']' => depth -= 1,
            _ => {}
        }
    }
    depth
}

fn is_abbreviation_dot(prefix_before_dot: &str) -> bool {
    let word: String = prefix_before_dot
        .chars()
        .rev()
        .take_while(|c| c.is_alphabetic() || c.is_ascii_digit())
        .collect::<String>()
        .chars()
        .rev()
        .collect::<String>()
        .to_lowercase();
    matches!(
        word.as_str(),
        "def"
            | "alc"
            | "pos"
            | "posc"
            | "prox"
            | "próx"
            | "hab"
            | "habs"
            | "max"
            | "máx"
            | "elem"
            | "fis"
            | "fís"
            | "inter"
            | "int"
            | "ext"
            | "superf"
            | "obj"
            | "objet"
            | "con"
            | "cón"
            | "pro"
            | "persec"
            | "ant"
            | "antic"
            | "deg"
            | "degra"
            | "desplaz"
            | "adic"
            | "inmov"
            | "aturd"
            | "desorien"
            | "ment"
            | "intan"
            | "intang"
            | "vit"
            | "quem"
            | "res"
            | "est"
            | "ult"
            | "últ"
            | "c"
            | "r"
    )
}

/// Split a rendered macro line into Habbo-safe chat bubbles (`<= max_chars` Unicode characters)
/// while preserving NSHRPG nomenclature (`*Skill [CH] [Alc.] [Ángulo]` and `(effect...)`).
pub fn split_line_for_habbo(text: &str, max_chars: usize) -> Vec<String> {
    let trimmed = text.trim();
    if trimmed.is_empty() || max_chars == 0 {
        return Vec::new();
    }
    if trimmed.chars().count() <= max_chars {
        return vec![trimmed.to_string()];
    }

    let mut bubbles: Vec<String> = Vec::new();
    let mut rest = trimmed.to_string();
    const MIN_MEANINGFUL_TAIL: usize = 14;

    while rest.chars().count() > max_chars {
        let char_indices: Vec<(usize, char)> = rest.char_indices().collect();
        let total_chars = char_indices.len();

        let byte_at = |n: usize| -> usize {
            if n >= total_chars {
                rest.len()
            } else {
                char_indices[n].0
            }
        };

        let make_split = |cut_byte: usize, next_byte: usize, clean_punct: bool| -> Option<(String, String)> {
            let raw_left = rest[..cut_byte].trim_end();
            let raw_right = rest[next_byte..].trim_start();
            if raw_left.is_empty() || raw_right.is_empty() {
                return None;
            }
            if bracket_depth(raw_left) != 0 {
                return None;
            }
            let open_parens = paren_depth(raw_left);
            let mut left = if clean_punct && open_parens > 0 {
                raw_left.trim_end_matches(['.', ',', ';']).trim_end().to_string()
            } else {
                raw_left.to_string()
            };
            if open_parens > 0 {
                left.push(')');
            }
            if left.chars().count() > max_chars {
                return None;
            }
            let right = if open_parens > 0 {
                format!("({raw_right}")
            } else {
                raw_right.to_string()
            };
            Some((left, right))
        };

        let mut chosen: Option<(String, String)> = None;
        let scan_limit = byte_at(max_chars);
        let prefix_slice = &rest[..scan_limit];

        // Priority 1: Real sentence boundary ". " (not inside [...] and not an abbreviation)
        // with a meaningful remaining tail.
        for (idx, _) in prefix_slice.rmatch_indices(". ") {
            if idx < 15 || is_abbreviation_dot(&rest[..idx]) {
                continue;
            }
            if let Some((l, r)) = make_split(idx + 1, idx + 2, true)
                && r.chars().count() >= MIN_MEANINGFUL_TAIL
            {
                chosen = Some((l, r));
                break;
            }
        }

        // Priority 2: Effect parenthesis boundary " (" on a primary macro line (*Skill [CH] [Alc.] ...).
        if chosen.is_none() && rest.starts_with('*') {
            for (idx, _) in prefix_slice.rmatch_indices(" (") {
                if idx < 20 {
                    continue;
                }
                if paren_depth(&rest[..idx]) == 0
                    && let Some((l, r)) = make_split(idx, idx + 1, false)
                    && r.chars().count() >= MIN_MEANINGFUL_TAIL
                {
                    chosen = Some((l, r));
                    break;
                }
            }
        }

        // Priority 3: Clause boundary (", " or "; ") outside [...] with meaningful remaining tail.
        if chosen.is_none() {
            for sep in ["; ", ", "] {
                for (idx, _) in prefix_slice.rmatch_indices(sep) {
                    if idx < 20 {
                        continue;
                    }
                    if let Some((l, r)) = make_split(idx + 1, idx + 2, true)
                        && r.chars().count() >= MIN_MEANINGFUL_TAIL
                    {
                        chosen = Some((l, r));
                        break;
                    }
                }
                if chosen.is_some() {
                    break;
                }
            }
        }

        // Priority 4: Any real sentence boundary even if tail is shorter than MIN_MEANINGFUL_TAIL.
        if chosen.is_none() {
            for (idx, _) in prefix_slice.rmatch_indices(". ") {
                if idx >= 15
                    && !is_abbreviation_dot(&rest[..idx])
                    && let Some(pair) = make_split(idx + 1, idx + 2, true)
                {
                    chosen = Some(pair);
                    break;
                }
            }
        }

        // Priority 4.5: Natural Spanish clause connectors (" para ", " aunque ", " y ", " o ", etc.)
        // before arbitrary word-space splitting, avoiding tiny orphan tails and torn abbreviations.
        if chosen.is_none() {
            const CONNECTORS: [&str; 11] = [
                " aunque ",
                " mientras ",
                " para ",
                " hasta ",
                " donde ",
                " dónde ",
                " si ",
                " y ",
                " o ",
                " en ",
                " la ",
            ];
            let mut best_connector: Option<(usize, String, String)> = None;
            for conn in CONNECTORS {
                for (idx, _) in prefix_slice.rmatch_indices(conn) {
                    if idx < 20 {
                        continue;
                    }
                    let before = rest[..idx].trim_end();
                    if before.ends_with('.') && is_abbreviation_dot(&before[..before.len() - 1]) {
                        continue;
                    }
                    if let Some((l, r)) = make_split(idx, idx + 1, false)
                        && r.chars().count() >= MIN_MEANINGFUL_TAIL
                    {
                        if best_connector.as_ref().is_none_or(|(best_idx, _, _)| idx > *best_idx) {
                            best_connector = Some((idx, l, r));
                        }
                        break;
                    }
                }
            }
            if let Some((_, l, r)) = best_connector {
                chosen = Some((l, r));
            }
        }

        // Priority 5: Latest word boundary (" ") outside [...] fitting within max_chars,
        // without tearing apart abbreviations like "Alc. 3" or "DEF. interna".
        if chosen.is_none() {
            for (idx, _) in prefix_slice.rmatch_indices(' ') {
                if idx == 0 {
                    continue;
                }
                let before = rest[..idx].trim_end();
                if before.ends_with('.') && is_abbreviation_dot(&before[..before.len() - 1]) {
                    continue;
                }
                if let Some(pair) = make_split(idx, idx + 1, false) {
                    chosen = Some(pair);
                    break;
                }
            }
        }

        // Priority 6: Any space boundary (even inside a very long bracketed tag) before hard cut.
        if chosen.is_none() {
            for (idx, _) in prefix_slice.rmatch_indices(' ') {
                if idx == 0 {
                    continue;
                }
                let raw_left = rest[..idx].trim_end();
                let raw_right = rest[idx + 1..].trim_start();
                if !raw_left.is_empty() && !raw_right.is_empty() && raw_left.chars().count() <= max_chars {
                    chosen = Some((raw_left.to_string(), raw_right.to_string()));
                    break;
                }
            }
        }

        // Priority 7: Hard split fallback if a single unbroken token exceeds max_chars.
        let (left, right) = chosen.unwrap_or_else(|| {
            let cut = byte_at(max_chars);
            (rest[..cut].to_string(), rest[cut..].trim_start().to_string())
        });

        bubbles.push(left);
        rest = right;
    }

    if !rest.is_empty() {
        bubbles.push(rest);
    }
    bubbles
}

pub fn render_ability_block(
    block: &AbilityBlock,
    tab_label: &str,
    vars: &HashMap<&'static str, f64>,
) -> RenderedAbilityBlock {
    let mut lines: Vec<RenderedAbilityLine> = Vec::with_capacity(block.lines.len());
    for ln in &block.lines {
        let rendered_text = render_macro_template(&ln.template, vars);
        let chunks = split_line_for_habbo(&rendered_text, HABBO_MAX_CHAT_CHARS);
        for (chunk_idx, chunk_text) in chunks.into_iter().enumerate() {
            let is_first = chunk_idx == 0;
            let id = if is_first {
                ln.id.clone()
            } else {
                format!("{}-p{}", ln.id, chunk_idx + 1)
            };
            lines.push(RenderedAbilityLine {
                id,
                is_primary: ln.is_primary && is_first,
                ch: if is_first { ln.ch.clone() } else { String::new() },
                cd: if is_first { ln.cd.clone() } else { String::new() },
                text: chunk_text,
            });
        }
    }

    let mut haystack_parts: Vec<&str> = Vec::with_capacity(lines.len() * 2 + 8);
    haystack_parts.push(&block.title);
    haystack_parts.push(&block.section);
    haystack_parts.push(tab_label);
    haystack_parts.push(&block.classification);
    haystack_parts.push(&block.rank);
    haystack_parts.push(&block.sm);
    for note in &block.notes {
        haystack_parts.push(note);
    }
    for ln in &lines {
        haystack_parts.push(&ln.text);
        if !ln.cd.is_empty() {
            haystack_parts.push(&ln.cd);
        }
    }
    let search_haystack = normalize_search_text(&haystack_parts.join(" "));

    RenderedAbilityBlock {
        id: block.id.clone(),
        tab_id: block.tab_id.clone(),
        tab_label: tab_label.to_string(),
        section: block.section.clone(),
        title: block.title.clone(),
        sm: block.sm.clone(),
        classification: block.classification.clone(),
        rank: block.rank.clone(),
        notes: block.notes.clone(),
        lines,
        search_haystack,
    }
}

pub fn render_all_abilities(
    sheet: &AbilitySheetData,
    stats: StatsMap,
) -> Vec<RenderedAbilityBlock> {
    let vars = build_eval_variables(
        stats,
        sheet.default_weapons,
        sheet.vit_bonus,
        sheet.ch_bonus,
        sheet.armor_res_bonus,
    );
    let tab_labels: HashMap<&str, &str> = sheet
        .tabs
        .iter()
        .map(|t| (t.id.as_str(), t.label.as_str()))
        .collect();

    sheet
        .abilities
        .iter()
        .map(|block| {
            let tab_label = tab_labels
                .get(block.tab_id.as_str())
                .copied()
                .unwrap_or(block.tab_id.as_str());
            render_ability_block(block, tab_label, &vars)
        })
        .collect()
}

pub fn matches_search_query(block: &RenderedAbilityBlock, normalized_terms: &[String]) -> bool {
    if normalized_terms.is_empty() {
        return true;
    }
    let joined = normalized_terms.join(" ");
    score_search_text(&block.search_haystack, &joined) > 0.0
}

pub fn tokenize_search_query(raw_query: &str) -> Vec<String> {
    normalize_search_text(raw_query)
        .split_whitespace()
        .map(str::to_string)
        .collect()
}

pub fn filter_abilities<'a>(
    all: &'a [RenderedAbilityBlock],
    raw_query: &str,
    active_tab_id: &str,
) -> (Vec<&'a RenderedAbilityBlock>, bool) {
    let pq = PreparedSearchQuery::new(raw_query);
    let query_matches: Vec<&RenderedAbilityBlock> = if pq.is_empty() {
        all.iter().collect()
    } else {
        all.iter()
            .filter(|b| score_normalized_str(&b.search_haystack, &pq, true) > 0.0)
            .collect()
    };

    if active_tab_id == ALL_TABS_FILTER_ID {
        return (query_matches, false);
    }

    let tab_matches: Vec<&RenderedAbilityBlock> = query_matches
        .iter()
        .copied()
        .filter(|b| b.tab_id == active_tab_id)
        .collect();

    // When the user actively searches and the current tab has 0 hits while other tabs have hits,
    // fall back to showing all matching results so they never miss a technique mid-combat.
    if !pq.is_empty() && tab_matches.is_empty() && !query_matches.is_empty() {
        return (query_matches, true);
    }

    (tab_matches, false)
}
