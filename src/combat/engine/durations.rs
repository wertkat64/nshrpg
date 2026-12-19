use std::sync::OnceLock;
use regex::Regex;

use crate::combat::constants::MAX_EFFECT_DURATION_VALUE;
use crate::combat::types::{CombatLogEntry, DurationKind, DurationSpec};
use crate::i18n::AppLocale;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DurationEvaluation {
    pub is_active: bool,
    pub remaining: i32,
    pub expires_at_round: Option<i32>,
    pub expires_this_turn: bool,
    pub effective_ended_at_round: Option<i32>,
}

fn parse_spanish_count(token: &str) -> Option<i32> {
    let norm = token.trim().to_lowercase();
    if let Ok(n) = norm.parse::<i32>() {
        return (n > 0).then_some(n.min(MAX_EFFECT_DURATION_VALUE));
    }
    match norm.as_str() {
        "un" | "una" | "uno" => Some(1),
        "dos" => Some(2),
        "tres" => Some(3),
        "cuatro" => Some(4),
        "cinco" => Some(5),
        "seis" => Some(6),
        "siete" => Some(7),
        "ocho" => Some(8),
        "nueve" => Some(9),
        "diez" => Some(10),
        _ => None,
    }
}

pub fn sanitize_duration_spec(spec: DurationSpec) -> DurationSpec {
    match spec.kind {
        DurationKind::None => DurationSpec::default(),
        DurationKind::Actions | DurationKind::RoundsPt => {
            if spec.value <= 0 {
                DurationSpec::default()
            } else {
                DurationSpec {
                    kind: spec.kind,
                    value: spec.value.clamp(1, MAX_EFFECT_DURATION_VALUE),
                }
            }
        }
    }
}

pub fn format_duration_spec_short(spec: DurationSpec, locale: AppLocale) -> String {
    match spec.kind {
        DurationKind::None => "—".to_string(),
        DurationKind::Actions => match locale {
            AppLocale::En => format!("{} act", spec.value),
            AppLocale::Es => format!("{} acc", spec.value),
        },
        DurationKind::RoundsPt => format!("{} PT", spec.value),
    }
}

pub fn extract_catalog_duration_specs(description: &str) -> Vec<DurationSpec> {
    let normalized = description.split_whitespace().collect::<Vec<_>>().join(" ");
    if normalized.is_empty() {
        return Vec::new();
    }

    static SECOND_PT_RE: OnceLock<Regex> = OnceLock::new();
    static THIRD_PT_RE: OnceLock<Regex> = OnceLock::new();
    static FOURTH_PT_RE: OnceLock<Regex> = OnceLock::new();
    static NEXT_PT_RE: OnceLock<Regex> = OnceLock::new();
    static ROUNDS_DURATION_RE: OnceLock<Regex> = OnceLock::new();
    static ACTIONS_DURATION_RE: OnceLock<Regex> = OnceLock::new();

    let second_pt_re = SECOND_PT_RE.get_or_init(|| {
        Regex::new(
            r"(?i)(?:pr[oó]ximo\s+segundo|segundo\s+pr[oó]ximo|2[dº°]o?\s+pr[oó]ximo|segundo)\s+(?:turno\s+propio|paso\s+turno|\bpt\b)",
        )
        .unwrap()
    });
    let third_pt_re = THIRD_PT_RE.get_or_init(|| {
        Regex::new(
            r"(?i)(?:pr[oó]ximo\s+tercer|tercer\s+pr[oó]ximo|3(?:er|[º°])?\s+pr[oó]ximo|tercer)\s+(?:turno\s+propio|paso\s+turno|\bpt\b)",
        )
        .unwrap()
    });
    let fourth_pt_re = FOURTH_PT_RE.get_or_init(|| {
        Regex::new(
            r"(?i)(?:pr[oó]ximo\s+cuarto|cuarto\s+pr[oó]ximo|4[tº°]o?\s+pr[oó]ximo|cuarto)\s+(?:turno\s+propio|paso\s+turno|\bpt\b)",
        )
        .unwrap()
    });
    let next_pt_re = NEXT_PT_RE.get_or_init(|| {
        Regex::new(
            r"(?i)(?:hasta\s+(?:el\s+|la\s+)?(?:finalizaci[oó]n\s+del\s+|finalizar\s+(?:el\s+|su\s+)?|final\s+del\s+|que\s+finalice\s+(?:el\s+|su\s+)?|que\s+finalizar\s+(?:el\s+|su\s+)?|comienzo\s+de\s+su\s+|inicio\s+(?:del\s+|de\s+su\s+)?|iniciar\s+(?:el\s+|su\s+)?)?(?:siguiente\s+pr[oó]ximo|pr[oó]ximo|siguiente))\s+(?:turno\s+propio|paso\s+turno|\bpt\b)",
        )
        .unwrap()
    });
    let rounds_duration_re = ROUNDS_DURATION_RE.get_or_init(|| {
        Regex::new(
            r"(?i)(?:duraci[oó]n\s+(?:de\s+)?|dura\s+|durante\s+|por\s+)(\d+|un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)\s+rondas?\b",
        )
        .unwrap()
    });
    let actions_duration_re = ACTIONS_DURATION_RE.get_or_init(|| {
        Regex::new(
            r"(?i)(?:duraci[oó]n\s+(?:de\s+)?|dura\s+|durante\s+|por\s+)(\d+|un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)\s+acciones?\b",
        )
        .unwrap()
    });

    // Collect (match_start, match_end, spec) so ordinal PT phrases (2/3/4 PT) don't also match next_pt_re
    let mut ordinal_spans: Vec<(usize, usize)> = Vec::new();
    let mut hits: Vec<(usize, DurationSpec)> = Vec::new();

    for (re, val) in [(fourth_pt_re, 4), (third_pt_re, 3), (second_pt_re, 2)] {
        for m in re.find_iter(&normalized) {
            ordinal_spans.push((m.start(), m.end()));
            hits.push((
                m.start(),
                DurationSpec {
                    kind: DurationKind::RoundsPt,
                    value: val,
                },
            ));
        }
    }

    for m in next_pt_re.find_iter(&normalized) {
        let overlaps_ordinal = ordinal_spans
            .iter()
            .any(|&(s, e)| m.start() < e && m.end() > s);
        if !overlaps_ordinal {
            hits.push((
                m.start(),
                DurationSpec {
                    kind: DurationKind::RoundsPt,
                    value: 1,
                },
            ));
        }
    }

    for cap in rounds_duration_re.captures_iter(&normalized) {
        if let (Some(full), Some(count)) = (
            cap.get(0),
            cap.get(1).and_then(|m| parse_spanish_count(m.as_str())),
        ) {
            hits.push((
                full.start(),
                DurationSpec {
                    kind: DurationKind::RoundsPt,
                    value: count,
                },
            ));
        }
    }

    for cap in actions_duration_re.captures_iter(&normalized) {
        if let (Some(full), Some(count)) = (
            cap.get(0),
            cap.get(1).and_then(|m| parse_spanish_count(m.as_str())),
        ) {
            hits.push((
                full.start(),
                DurationSpec {
                    kind: DurationKind::Actions,
                    value: count,
                },
            ));
        }
    }

    hits.sort_by_key(|(pos, _)| *pos);

    let mut specs = Vec::new();
    for (_, spec) in hits {
        if !specs.contains(&spec) {
            specs.push(spec);
        }
    }
    specs
}

pub fn extract_catalog_duration_spec(description: &str) -> DurationSpec {
    extract_catalog_duration_specs(description)
        .into_iter()
        .next()
        .unwrap_or_default()
}

pub fn entry_counts_for_action_duration(entry: &CombatLogEntry) -> bool {
    entry.consumes_action && !entry.is_anticipation
}

#[allow(clippy::too_many_arguments)]
pub fn evaluate_duration_status(
    spec: DurationSpec,
    started_at_round: i32,
    entry_chronological_index: usize,
    combatant_id: &str,
    manual_ended_at_round: Option<i32>,
    canonical_entries: &[&CombatLogEntry],
    current_round: i32,
    round_turn_order: &[String],
    active_turn_index: usize,
) -> DurationEvaluation {
    let clean = sanitize_duration_spec(spec);
    if clean.kind == DurationKind::None {
        return DurationEvaluation {
            is_active: false,
            remaining: 0,
            expires_at_round: None,
            expires_this_turn: false,
            effective_ended_at_round: manual_ended_at_round,
        };
    }

    if let Some(ended) = manual_ended_at_round {
        return DurationEvaluation {
            is_active: false,
            remaining: 0,
            expires_at_round: if clean.kind == DurationKind::RoundsPt {
                Some(started_at_round + clean.value)
            } else {
                None
            },
            expires_this_turn: false,
            effective_ended_at_round: Some(ended),
        };
    }

    match clean.kind {
        DurationKind::None => unreachable!(),
        DurationKind::Actions => {
            let needed = clean.value;
            let mut elapsed = 0i32;
            let slice_start = entry_chronological_index.saturating_add(1);
            if slice_start < canonical_entries.len() {
                for entry in &canonical_entries[slice_start..] {
                    if entry_counts_for_action_duration(entry) {
                        elapsed += 1;
                        if elapsed >= needed {
                            return DurationEvaluation {
                                is_active: false,
                                remaining: 0,
                                expires_at_round: None,
                                expires_this_turn: false,
                                effective_ended_at_round: Some(entry.round),
                            };
                        }
                    }
                }
            }
            DurationEvaluation {
                is_active: true,
                remaining: (needed - elapsed).max(0),
                expires_at_round: None,
                expires_this_turn: false,
                effective_ended_at_round: None,
            }
        }
        DurationKind::RoundsPt => {
            let target_round = started_at_round + clean.value;
            if current_round < target_round {
                return DurationEvaluation {
                    is_active: true,
                    remaining: target_round - current_round,
                    expires_at_round: Some(target_round),
                    expires_this_turn: false,
                    effective_ended_at_round: None,
                };
            }
            if current_round > target_round {
                return DurationEvaluation {
                    is_active: false,
                    remaining: 0,
                    expires_at_round: Some(target_round),
                    expires_this_turn: false,
                    effective_ended_at_round: Some(target_round),
                };
            }
            // current_round == target_round: expires right after caster's PT in target_round.
            if let Some(caster_idx) = round_turn_order.iter().position(|id| id == combatant_id) {
                if active_turn_index > caster_idx {
                    return DurationEvaluation {
                        is_active: false,
                        remaining: 0,
                        expires_at_round: Some(target_round),
                        expires_this_turn: false,
                        effective_ended_at_round: Some(target_round),
                    };
                }
                return DurationEvaluation {
                    is_active: true,
                    remaining: 0,
                    expires_at_round: Some(target_round),
                    expires_this_turn: active_turn_index == caster_idx,
                    effective_ended_at_round: None,
                };
            }
            // Caster not in round_turn_order (e.g. defeated/fled); expires once target_round finishes.
            DurationEvaluation {
                is_active: true,
                remaining: 0,
                expires_at_round: Some(target_round),
                expires_this_turn: false,
                effective_ended_at_round: None,
            }
        }
    }
}
