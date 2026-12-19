use std::collections::HashSet;
use std::sync::OnceLock;
use regex::Regex;

use crate::combat::constants::cooldown_preset;
use crate::combat::types::{CooldownKind, CooldownPresetKey, CooldownSpec};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CooldownEvaluation {
    pub is_available: bool,
    pub is_sustained_active: bool,
    pub is_exhausted: bool,
    pub rounds_remaining: i32,
    pub available_at_round: Option<i32>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ExtractedCooldownPreset {
    pub label: String,
    pub spec: CooldownSpec,
}

fn parse_spanish_count(token: &str) -> Option<i32> {
    let norm = token.trim().to_lowercase();
    if let Ok(n) = norm.parse::<i32>() {
        return (n > 0).then_some(n);
    }
    match norm.as_str() {
        "un" | "una" | "uno" => Some(1),
        "dos" => Some(2),
        "tres" => Some(3),
        "cuatro" => Some(4),
        "cinco" => Some(5),
        "seis" => Some(6),
        _ => None,
    }
}

pub fn evaluate_cooldown_status(
    spec: CooldownSpec,
    used_at_round: i32,
    ended_at_round: Option<i32>,
    uses_count: i32,
    current_round: i32,
) -> CooldownEvaluation {
    match spec.kind {
        CooldownKind::None => CooldownEvaluation {
            is_available: true,
            is_sustained_active: false,
            is_exhausted: false,
            rounds_remaining: 0,
            available_at_round: Some(current_round),
        },
        CooldownKind::PerCombat => {
            let max_uses = spec.max_uses_per_combat.unwrap_or(1);
            if uses_count >= max_uses {
                return CooldownEvaluation {
                    is_available: false,
                    is_sustained_active: false,
                    is_exhausted: true,
                    rounds_remaining: 0,
                    available_at_round: None,
                };
            }
            if used_at_round >= current_round {
                return CooldownEvaluation {
                    is_available: false,
                    is_sustained_active: false,
                    is_exhausted: false,
                    rounds_remaining: 1,
                    available_at_round: Some(current_round + 1),
                };
            }
            CooldownEvaluation {
                is_available: true,
                is_sustained_active: false,
                is_exhausted: false,
                rounds_remaining: 0,
                available_at_round: Some(current_round),
            }
        }
        CooldownKind::IntervalRounds => {
            let interval = spec.interval_rounds.max(1);
            let available_at = used_at_round + interval;
            if current_round >= available_at {
                CooldownEvaluation {
                    is_available: true,
                    is_sustained_active: false,
                    is_exhausted: false,
                    rounds_remaining: 0,
                    available_at_round: Some(available_at),
                }
            } else {
                CooldownEvaluation {
                    is_available: false,
                    is_sustained_active: false,
                    is_exhausted: false,
                    rounds_remaining: available_at - current_round,
                    available_at_round: Some(available_at),
                }
            }
        }
        CooldownKind::PostEffectRounds => {
            let interval = spec.interval_rounds.max(1);
            let Some(ended) = ended_at_round else {
                return CooldownEvaluation {
                    is_available: false,
                    is_sustained_active: true,
                    is_exhausted: false,
                    rounds_remaining: interval,
                    available_at_round: None,
                };
            };
            let available_at = ended + interval;
            if current_round >= available_at {
                CooldownEvaluation {
                    is_available: true,
                    is_sustained_active: false,
                    is_exhausted: false,
                    rounds_remaining: 0,
                    available_at_round: Some(available_at),
                }
            } else {
                CooldownEvaluation {
                    is_available: false,
                    is_sustained_active: false,
                    is_exhausted: false,
                    rounds_remaining: available_at - current_round,
                    available_at_round: Some(available_at),
                }
            }
        }
    }
}

pub fn format_cooldown_spec_short(spec: CooldownSpec) -> String {
    match spec.kind {
        CooldownKind::None => "—".to_string(),
        CooldownKind::IntervalRounds => format!("{}R", spec.interval_rounds),
        CooldownKind::PostEffectRounds => format!("{}R+", spec.interval_rounds),
        CooldownKind::PerCombat => format!("{}xC", spec.max_uses_per_combat.unwrap_or(1)),
    }
}

pub fn spec_to_preset_key(spec: CooldownSpec) -> CooldownPresetKey {
    match spec.kind {
        CooldownKind::None => CooldownPresetKey::None,
        CooldownKind::IntervalRounds => match spec.interval_rounds {
            2 => CooldownPresetKey::Every2Rounds,
            3 => CooldownPresetKey::Every3Rounds,
            n if n >= 4 => CooldownPresetKey::Every4Rounds,
            _ => CooldownPresetKey::Every2Rounds,
        },
        CooldownKind::PostEffectRounds => {
            if spec.interval_rounds >= 3 {
                CooldownPresetKey::PostEffect3Rounds
            } else {
                CooldownPresetKey::PostEffect2Rounds
            }
        }
        CooldownKind::PerCombat => {
            if spec.max_uses_per_combat.unwrap_or(1) >= 2 {
                CooldownPresetKey::TwicePerCombat
            } else {
                CooldownPresetKey::OncePerCombat
            }
        }
    }
}

pub fn preset_key_to_spec(key: CooldownPresetKey) -> CooldownSpec {
    cooldown_preset(key)
}

pub fn extract_catalog_cooldown_presets(description: &str) -> Vec<ExtractedCooldownPreset> {
    let normalized = description.split_whitespace().collect::<Vec<_>>().join(" ");
    if normalized.is_empty() {
        return Vec::new();
    }

    static POST_EFFECT_RE: OnceLock<Regex> = OnceLock::new();
    static CADA_RONDAS_RE: OnceLock<Regex> = OnceLock::new();
    static POST_SUFFIX_RE: OnceLock<Regex> = OnceLock::new();
    static PER_COMBAT_RE: OnceLock<Regex> = OnceLock::new();
    static LONG_CD_RE: OnceLock<Regex> = OnceLock::new();

    let post_effect_re = POST_EFFECT_RE.get_or_init(|| {
        Regex::new(r"(?i)cada\s+(\d+|un|una|uno|dos|tres|cuatro|cinco|seis)\s+rondas?\b\s+(?:al finalizar|tras finalizar|una vez finalizan?|desde que finalizan?|despu[eé]s de finalizar|al desaparecer|tras desaparecer|al ser destruid[oa]|tras ser destruid[oa]|una vez destruid[oa]|al desactivar|tras desactivar|una vez terminad[oa])").unwrap()
    });
    let cada_rondas_re = CADA_RONDAS_RE.get_or_init(|| {
        Regex::new(r"(?i)cada\s+(\d+|un|una|uno|dos|tres|cuatro|cinco|seis)\s+rondas?\b").unwrap()
    });
    let post_suffix_re = POST_SUFFIX_RE.get_or_init(|| {
        Regex::new(r"(?i)^\s+(?:al finalizar|tras finalizar|una vez finalizan?|desde que finalizan?|despu[eé]s de finalizar|al desaparecer|tras desaparecer|al ser destruid[oa]|tras ser destruid[oa]|una vez destruid[oa]|al desactivar|tras desactivar|una vez terminad[oa])").unwrap()
    });
    let per_combat_re = PER_COMBAT_RE.get_or_init(|| {
        Regex::new(r"(?i)\b(\d+|un|una|uno|dos|tres|cuatro|cinco|seis)\s+(?:uso|usos|vez|veces)\s+(?:adicional(?:es)?\s+)?por\s+combate").unwrap()
    });
    let long_cd_re =
        LONG_CD_RE.get_or_init(|| Regex::new(r"(?i)\bcada\s+\d+\s+(?:horas?|d[ií]as?)\b").unwrap());

    let mut results = Vec::new();
    let mut seen = HashSet::new();

    let mut add_unique = |label: String, spec: CooldownSpec| {
        let key = format!(
            "{:?}:{}:{:?}",
            spec.kind, spec.interval_rounds, spec.max_uses_per_combat
        );
        if seen.insert(key) {
            results.push(ExtractedCooldownPreset { label, spec });
        }
    };

    for cap in post_effect_re.captures_iter(&normalized) {
        if let Some(count) = cap.get(1).and_then(|m| parse_spanish_count(m.as_str())) {
            add_unique(
                format!("{count}R+"),
                CooldownSpec {
                    kind: CooldownKind::PostEffectRounds,
                    interval_rounds: count,
                    max_uses_per_combat: None,
                },
            );
        }
    }

    for cap in cada_rondas_re.captures_iter(&normalized) {
        let full = cap.get(0).unwrap();
        let after = &normalized[full.end()..];
        if post_suffix_re.is_match(after) {
            continue;
        }
        if let Some(count) = cap.get(1).and_then(|m| parse_spanish_count(m.as_str()))
            && count >= 2
        {
            add_unique(
                format!("{count}R"),
                CooldownSpec {
                    kind: CooldownKind::IntervalRounds,
                    interval_rounds: count,
                    max_uses_per_combat: None,
                },
            );
        }
    }

    for cap in per_combat_re.captures_iter(&normalized) {
        if let Some(count) = cap.get(1).and_then(|m| parse_spanish_count(m.as_str())) {
            add_unique(
                format!("{count}xC"),
                CooldownSpec {
                    kind: CooldownKind::PerCombat,
                    interval_rounds: 0,
                    max_uses_per_combat: Some(count),
                },
            );
        }
    }

    if long_cd_re.is_match(&normalized) {
        add_unique(
            "1xC".to_string(),
            CooldownSpec {
                kind: CooldownKind::PerCombat,
                interval_rounds: 0,
                max_uses_per_combat: Some(1),
            },
        );
    }

    results
}
