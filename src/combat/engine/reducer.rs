use std::collections::HashMap;

use crate::combat::constants::{
    MAX_COMBAT_INT_USES, MAX_COMBAT_LOG_ENTRIES, MAX_COMBAT_STAT_VALUE, MAX_COMBAT_TEXT_LENGTH,
    MAX_COMBATANTS_PER_TEAM, MAX_TOKENS_PER_ENTRY, MAX_UNDO_SNAPSHOTS,
};
use crate::combat::engine::derive_state::derive_combat_snapshot;
use crate::combat::engine::durations::sanitize_duration_spec;
use crate::combat::engine::turn_order::{
    compute_turn_order_from_derived, compute_turn_order_from_roster,
};
use crate::combat::types::{
    CombatLogEntry, CombatLogToken, CombatSessionState, CombatSetupDraft, CombatStateWithUndo,
    CombatantRosterEntry, CombatantStatus, CooldownKind, CooldownSpec, DurationKind, DurationSpec,
    TeamId,
};
use crate::time_util::generate_id;

#[derive(Debug, Clone)]
pub struct CombatLogEntryDraft {
    pub round: Option<i32>,
    pub combatant_id: String,
    pub skill_key: String,
    pub skill_name: String,
    pub tokens: Option<Vec<CombatLogToken>>,
    pub ch_cost: i32,
    pub extra_ch_cost: i32,
    pub has_ch_cost: bool,
    pub damage_taken: i32,
    pub heal_amount: Option<i32>,
    pub cooldown_spec: CooldownSpec,
    pub duration_spec: DurationSpec,
    pub consumes_action: bool,
    pub consumes_nca: bool,
    pub is_anticipation: bool,
    pub consumes_int_tool: bool,
    pub is_flee_action: bool,
}

#[derive(Debug, Clone)]
pub enum CombatAction {
    StartCombat {
        setup: CombatSetupDraft,
    },
    AddLogEntry {
        entry: CombatLogEntryDraft,
    },
    UpdateLogEntry {
        entry_id: String,
        entry: CombatLogEntryDraft,
    },
    DeleteLogEntry {
        entry_id: String,
    },
    ReorderLogEntry {
        entry_id: String,
        target_round: i32,
        target_index_in_round: usize,
    },
    EndSustainedCooldown {
        entry_id: String,
        token_id: Option<String>,
    },
    UpdateCombatantIntUsesMax {
        combatant_id: String,
        int_tool_uses_max: i32,
    },
    PassTurn,
    Undo,
    ResetToSetup,
}

fn push_undo(
    undo_stack: &[CombatSessionState],
    snapshot: CombatSessionState,
) -> Vec<CombatSessionState> {
    let mut next = undo_stack.to_vec();
    next.push(snapshot);
    if next.len() > MAX_UNDO_SNAPSHOTS {
        next.drain(0..(next.len() - MAX_UNDO_SNAPSHOTS));
    }
    next
}

fn clamp_non_neg(value: i32, max: i32) -> i32 {
    value.clamp(0, max)
}

fn truncate_chars(s: &str, max_len: usize) -> String {
    s.chars().take(max_len).collect()
}

fn sanitize_tokens(
    raw_tokens: Option<&[CombatLogToken]>,
    existing_tokens: Option<&[CombatLogToken]>,
) -> Option<Vec<CombatLogToken>> {
    let raw_list = raw_tokens?;
    if raw_list.is_empty() {
        return None;
    }

    let mut existing_by_id: HashMap<&str, &CombatLogToken> = HashMap::new();
    if let Some(ex) = existing_tokens {
        for tok in ex {
            existing_by_id.insert(tok.id.as_str(), tok);
        }
    }

    let mut sanitized = Vec::new();
    for raw in raw_list.iter().take(MAX_TOKENS_PER_ENTRY) {
        let label = truncate_chars(raw.label.trim(), MAX_COMBAT_TEXT_LENGTH);
        if label.is_empty() {
            continue;
        }
        let id_trimmed = truncate_chars(raw.id.trim(), 64);
        let id = if id_trimmed.is_empty() {
            generate_id("tok")
        } else {
            id_trimmed
        };
        let skill_key = if raw.skill_key.trim().is_empty() {
            truncate_chars(
                &label
                    .to_lowercase()
                    .split_whitespace()
                    .collect::<Vec<_>>()
                    .join(" "),
                MAX_COMBAT_TEXT_LENGTH,
            )
        } else {
            truncate_chars(raw.skill_key.trim(), MAX_COMBAT_TEXT_LENGTH)
        };
        let prev_ended = existing_by_id
            .get(id.as_str())
            .and_then(|t| t.ended_at_round)
            .or(raw.ended_at_round);

        let duration_spec = sanitize_duration_spec(raw.duration_spec);
        let can_end_manually = raw.cooldown_spec.kind == CooldownKind::PostEffectRounds
            || duration_spec.kind != DurationKind::None;

        let ch_cost = clamp_non_neg(raw.ch_cost, MAX_COMBAT_STAT_VALUE * 10);
        sanitized.push(CombatLogToken {
            id,
            skill_key,
            label,
            kind: raw.kind,
            ch_cost,
            has_ch_cost: raw.has_ch_cost || ch_cost > 0,
            cooldown_spec: raw.cooldown_spec,
            duration_spec,
            ended_at_round: if can_end_manually { prev_ended } else { None },
            consumes_action: raw.consumes_action,
            consumes_nca: raw.consumes_nca,
            is_anticipation: raw.is_anticipation && raw.consumes_action,
            consumes_int_tool: raw.consumes_int_tool,
            is_flee_action: raw.is_flee_action,
        });
    }

    if sanitized.is_empty() {
        None
    } else {
        Some(sanitized)
    }
}

fn sanitize_draft_to_entry(
    id: String,
    draft: &CombatLogEntryDraft,
    max_round: i32,
    ended_at_round: Option<i32>,
    existing_tokens: Option<&[CombatLogToken]>,
) -> Option<CombatLogEntry> {
    let tokens = sanitize_tokens(draft.tokens.as_deref(), existing_tokens);
    let derived_name = tokens
        .as_ref()
        .map(|toks| {
            toks.iter()
                .map(|t| t.label.as_str())
                .collect::<Vec<_>>()
                .join(" + ")
        })
        .unwrap_or_default();
    let skill_name = if !draft.skill_name.trim().is_empty() {
        truncate_chars(draft.skill_name.trim(), MAX_COMBAT_TEXT_LENGTH)
    } else {
        truncate_chars(&derived_name, MAX_COMBAT_TEXT_LENGTH)
    };
    if skill_name.is_empty() {
        return None;
    }

    let skill_key = if !draft.skill_key.trim().is_empty() {
        truncate_chars(draft.skill_key.trim(), MAX_COMBAT_TEXT_LENGTH)
    } else if let Some(first) = tokens.as_ref().and_then(|t| t.first()) {
        truncate_chars(&first.skill_key, MAX_COMBAT_TEXT_LENGTH)
    } else {
        truncate_chars(
            &skill_name
                .to_lowercase()
                .split_whitespace()
                .collect::<Vec<_>>()
                .join(" "),
            MAX_COMBAT_TEXT_LENGTH,
        )
    };

    let round = draft.round.unwrap_or(max_round).clamp(1, max_round);
    let cooldown_spec = if draft.cooldown_spec.kind != CooldownKind::None {
        draft.cooldown_spec
    } else {
        tokens
            .as_ref()
            .and_then(|toks| {
                toks.iter()
                    .find(|t| t.cooldown_spec.kind != CooldownKind::None)
                    .map(|t| t.cooldown_spec)
            })
            .unwrap_or(draft.cooldown_spec)
    };

    let duration_spec = {
        let from_draft = sanitize_duration_spec(draft.duration_spec);
        if from_draft.kind != DurationKind::None {
            from_draft
        } else {
            tokens
                .as_ref()
                .and_then(|toks| {
                    toks.iter()
                        .find(|t| t.duration_spec.kind != DurationKind::None)
                        .map(|t| t.duration_spec)
                })
                .unwrap_or_default()
        }
    };
    let can_end_manually = cooldown_spec.kind == CooldownKind::PostEffectRounds
        || duration_spec.kind != DurationKind::None;

    let heal_amount = draft
        .heal_amount
        .filter(|&h| h > 0)
        .map(|h| clamp_non_neg(h, MAX_COMBAT_STAT_VALUE * 10));

    let ch_cost = clamp_non_neg(draft.ch_cost, MAX_COMBAT_STAT_VALUE * 10);
    let extra_ch_cost = clamp_non_neg(draft.extra_ch_cost, MAX_COMBAT_STAT_VALUE * 10);

    Some(CombatLogEntry {
        id,
        round,
        combatant_id: draft.combatant_id.clone(),
        skill_key,
        skill_name,
        tokens,
        ch_cost,
        extra_ch_cost,
        has_ch_cost: draft.has_ch_cost || (ch_cost + extra_ch_cost) > 0,
        damage_taken: clamp_non_neg(draft.damage_taken, MAX_COMBAT_STAT_VALUE * 10),
        heal_amount,
        cooldown_spec,
        duration_spec,
        ended_at_round: if can_end_manually {
            ended_at_round
        } else {
            None
        },
        consumes_action: draft.consumes_action,
        consumes_nca: draft.consumes_nca,
        is_anticipation: draft.is_anticipation && draft.consumes_action,
        consumes_int_tool: draft.consumes_int_tool,
        is_flee_action: draft.is_flee_action,
    })
}

fn build_roster(setup: &CombatSetupDraft) -> Option<Vec<CombatantRosterEntry>> {
    let attackers: Vec<_> = setup
        .slots
        .iter()
        .filter(|s| s.team == TeamId::Attacker)
        .take(MAX_COMBATANTS_PER_TEAM)
        .collect();
    let defenders: Vec<_> = setup
        .slots
        .iter()
        .filter(|s| s.team == TeamId::Defender)
        .take(MAX_COMBATANTS_PER_TEAM)
        .collect();

    if attackers.is_empty() || defenders.is_empty() {
        return None;
    }

    let atk_len = attackers.len();
    let def_len = defenders.len();

    let mut ordered = Vec::with_capacity(atk_len + def_len);
    ordered.extend(attackers);
    ordered.extend(defenders);

    let roster = ordered
        .into_iter()
        .enumerate()
        .map(|(index, slot)| {
            let (team_size, enemy_size) = match slot.team {
                TeamId::Attacker => (atk_len, def_len),
                TeamId::Defender => (def_len, atk_len),
            };
            let trimmed_name = truncate_chars(slot.name.trim(), MAX_COMBAT_TEXT_LENGTH);
            let name = if trimmed_name.is_empty() {
                format!("Shinobi {}", index + 1)
            } else {
                trimmed_name
            };
            let trimmed_rank = truncate_chars(slot.rank_code.trim(), 32);
            let rank_code = if trimmed_rank.is_empty() {
                "GENIN".to_string()
            } else {
                trimmed_rank
            };
            CombatantRosterEntry {
                id: slot.id.clone(),
                team: slot.team,
                join_order: index,
                source_character_id: slot.source_character_id.clone(),
                name,
                rank_code,
                stats: slot.stats,
                sheet_techniques: slot.sheet_techniques.clone(),
                max_vit: slot.max_vit.clamp(1, MAX_COMBAT_STAT_VALUE),
                max_ch: slot.max_ch.clamp(0, MAX_COMBAT_STAT_VALUE),
                extra_ch_max: slot.extra_ch_max.clamp(0, MAX_COMBAT_STAT_VALUE),
                base_vel: slot.base_vel.clamp(0, 100),
                int_tool_uses_max: slot.int_tool_uses_max.clamp(0, 20),
                started_solo_vs_multiple: team_size == 1 && enemy_size >= 2,
            }
        })
        .collect();

    Some(roster)
}

pub fn combat_reducer(state: CombatStateWithUndo, action: CombatAction) -> CombatStateWithUndo {
    match action {
        CombatAction::StartCombat { setup } => {
            let Some(roster) = build_roster(&setup) else {
                return state;
            };
            let first_turn_initiator_id = setup
                .first_turn_initiator_slot_id
                .filter(|id| roster.iter().any(|r| r.id == *id));
            let round_turn_order =
                compute_turn_order_from_roster(&roster, 1, first_turn_initiator_id.as_deref());
            CombatStateWithUndo {
                session: Some(CombatSessionState {
                    round: 1,
                    first_turn_initiator_id,
                    round_turn_order,
                    active_turn_index: 0,
                    roster,
                    entries: Vec::new(),
                }),
                undo_stack: Vec::new(),
            }
        }

        CombatAction::AddLogEntry { entry: draft } => {
            let Some(session) = state.session.as_ref() else {
                return state;
            };
            if !session.roster.iter().any(|r| r.id == draft.combatant_id) {
                return state;
            }
            let Some(entry) =
                sanitize_draft_to_entry(generate_id("log"), &draft, session.round, None, None)
            else {
                return state;
            };
            let mut next_session = session.clone();
            next_session.entries.push(entry);
            if next_session.entries.len() > MAX_COMBAT_LOG_ENTRIES {
                let excess = next_session.entries.len() - MAX_COMBAT_LOG_ENTRIES;
                next_session.entries.drain(0..excess);
            }
            let next_undo = push_undo(&state.undo_stack, session.clone());
            CombatStateWithUndo {
                session: Some(next_session),
                undo_stack: next_undo,
            }
        }

        CombatAction::UpdateLogEntry {
            entry_id,
            entry: draft,
        } => {
            let Some(session) = state.session.as_ref() else {
                return state;
            };
            if !session.roster.iter().any(|r| r.id == draft.combatant_id) {
                return state;
            }
            let Some(existing) = session.entries.iter().find(|e| e.id == entry_id) else {
                return state;
            };
            let Some(updated) = sanitize_draft_to_entry(
                existing.id.clone(),
                &draft,
                session.round,
                existing.ended_at_round,
                existing.tokens.as_deref(),
            ) else {
                return state;
            };
            let mut next_session = session.clone();
            for item in &mut next_session.entries {
                if item.id == existing.id {
                    *item = updated.clone();
                }
            }
            let next_undo = push_undo(&state.undo_stack, session.clone());
            CombatStateWithUndo {
                session: Some(next_session),
                undo_stack: next_undo,
            }
        }

        CombatAction::DeleteLogEntry { entry_id } => {
            let Some(session) = state.session.as_ref() else {
                return state;
            };
            if !session.entries.iter().any(|e| e.id == entry_id) {
                return state;
            }
            let mut next_session = session.clone();
            next_session.entries.retain(|e| e.id != entry_id);
            let next_undo = push_undo(&state.undo_stack, session.clone());
            CombatStateWithUndo {
                session: Some(next_session),
                undo_stack: next_undo,
            }
        }

        CombatAction::ReorderLogEntry {
            entry_id,
            target_round,
            target_index_in_round,
        } => {
            let Some(session) = state.session.as_ref() else {
                return state;
            };
            let Some(source_idx) = session.entries.iter().position(|e| e.id == entry_id) else {
                return state;
            };
            let source_entry = &session.entries[source_idx];
            let clamped_round = target_round.clamp(1, session.round);

            let mut moved = source_entry.clone();
            moved.round = clamped_round;
            moved.ended_at_round = moved.ended_at_round.map(|end| end.max(clamped_round));
            if let Some(tokens) = &mut moved.tokens {
                for tok in tokens {
                    tok.ended_at_round = tok.ended_at_round.map(|end| end.max(clamped_round));
                }
            }

            let mut remaining: Vec<CombatLogEntry> = session
                .entries
                .iter()
                .filter(|e| e.id != entry_id)
                .cloned()
                .collect();

            let round_indices: Vec<usize> = remaining
                .iter()
                .enumerate()
                .filter_map(|(i, e)| (e.round == clamped_round).then_some(i))
                .collect();

            let clamped_pos = target_index_in_round.min(round_indices.len());
            let insert_idx = if round_indices.is_empty() {
                remaining.len()
            } else if clamped_pos >= round_indices.len() {
                round_indices[round_indices.len() - 1] + 1
            } else {
                round_indices[clamped_pos]
            };

            remaining.insert(insert_idx, moved);

            if source_entry.round == clamped_round {
                let prev_order: Vec<&str> = session
                    .entries
                    .iter()
                    .filter(|e| e.round == clamped_round)
                    .map(|e| e.id.as_str())
                    .collect();
                let next_order: Vec<&str> = remaining
                    .iter()
                    .filter(|e| e.round == clamped_round)
                    .map(|e| e.id.as_str())
                    .collect();
                if prev_order == next_order {
                    return state;
                }
            }

            let mut next_session = session.clone();
            next_session.entries = remaining;
            let next_undo = push_undo(&state.undo_stack, session.clone());
            CombatStateWithUndo {
                session: Some(next_session),
                undo_stack: next_undo,
            }
        }

        CombatAction::EndSustainedCooldown { entry_id, token_id } => {
            let Some(session) = state.session.as_ref() else {
                return state;
            };
            let Some(target) = session.entries.iter().find(|e| e.id == entry_id) else {
                return state;
            };

            let is_endable_token = |t: &CombatLogToken| {
                (t.cooldown_spec.kind == CooldownKind::PostEffectRounds
                    || t.duration_spec.kind != DurationKind::None)
                    && t.ended_at_round.is_none()
            };

            if let (Some(tok_id), Some(tokens)) = (token_id.as_deref(), target.tokens.as_ref())
                && !tokens.is_empty()
            {
                let valid = tokens.iter().any(|t| t.id == tok_id && is_endable_token(t));
                if !valid {
                    return state;
                }
                let next_tokens: Vec<CombatLogToken> = tokens
                    .iter()
                    .map(|t| {
                        let mut copy = t.clone();
                        if copy.id == tok_id {
                            copy.ended_at_round = Some(session.round);
                        }
                        copy
                    })
                    .collect();
                let all_ended = next_tokens.iter().all(|t| !is_endable_token(t));
                let mut next_session = session.clone();
                for e in &mut next_session.entries {
                    if e.id == target.id {
                        e.tokens = Some(next_tokens.clone());
                        if (e.cooldown_spec.kind == CooldownKind::PostEffectRounds
                            || e.duration_spec.kind != DurationKind::None)
                            && all_ended
                        {
                            e.ended_at_round = Some(session.round);
                        }
                    }
                }
                let next_undo = push_undo(&state.undo_stack, session.clone());
                return CombatStateWithUndo {
                    session: Some(next_session),
                    undo_stack: next_undo,
                };
            }

            let has_sustained_token = target
                .tokens
                .as_ref()
                .is_some_and(|toks| toks.iter().any(is_endable_token));
            let has_sustained_entry = (target.cooldown_spec.kind == CooldownKind::PostEffectRounds
                || target.duration_spec.kind != DurationKind::None)
                && target.ended_at_round.is_none();

            if !has_sustained_entry && !has_sustained_token {
                return state;
            }

            let mut next_session = session.clone();
            for e in &mut next_session.entries {
                if e.id == target.id {
                    if has_sustained_entry {
                        e.ended_at_round = Some(session.round);
                    }
                    if let Some(toks) = &mut e.tokens {
                        for t in toks {
                            if is_endable_token(t) {
                                t.ended_at_round = Some(session.round);
                            }
                        }
                    }
                }
            }
            let next_undo = push_undo(&state.undo_stack, session.clone());
            CombatStateWithUndo {
                session: Some(next_session),
                undo_stack: next_undo,
            }
        }

        CombatAction::UpdateCombatantIntUsesMax {
            combatant_id,
            int_tool_uses_max,
        } => {
            let Some(session) = state.session.as_ref() else {
                return state;
            };
            let clamped = int_tool_uses_max.clamp(0, MAX_COMBAT_INT_USES);
            let Some(existing) = session.roster.iter().find(|r| r.id == combatant_id) else {
                return state;
            };
            if existing.int_tool_uses_max == clamped {
                return state;
            }
            let mut next_session = session.clone();
            for r in &mut next_session.roster {
                if r.id == combatant_id {
                    r.int_tool_uses_max = clamped;
                }
            }
            let next_undo = push_undo(&state.undo_stack, session.clone());
            CombatStateWithUndo {
                session: Some(next_session),
                undo_stack: next_undo,
            }
        }

        CombatAction::PassTurn => {
            let Some(session) = state.session.as_ref() else {
                return state;
            };
            let derived = derive_combat_snapshot(session);

            let mut next_index = None;
            for i in (session.active_turn_index + 1)..session.round_turn_order.len() {
                if let Some(id) = session.round_turn_order.get(i)
                    && derived
                        .combatants_by_id
                        .get(id)
                        .is_some_and(|c| c.status == CombatantStatus::Active)
                {
                    next_index = Some(i);
                    break;
                }
            }

            let mut next_session = session.clone();
            if let Some(idx) = next_index {
                next_session.active_turn_index = idx;
            } else {
                let next_round = session.round + 1;
                next_session.round = next_round;
                next_session.round_turn_order =
                    compute_turn_order_from_derived(&derived.combatants, next_round, None);
                next_session.active_turn_index = 0;
            }
            let next_undo = push_undo(&state.undo_stack, session.clone());
            CombatStateWithUndo {
                session: Some(next_session),
                undo_stack: next_undo,
            }
        }

        CombatAction::Undo => {
            let mut next_undo = state.undo_stack;
            let Some(prev) = next_undo.pop() else {
                return CombatStateWithUndo {
                    session: state.session,
                    undo_stack: next_undo,
                };
            };
            CombatStateWithUndo {
                session: Some(prev),
                undo_stack: next_undo,
            }
        }

        CombatAction::ResetToSetup => CombatStateWithUndo {
            session: None,
            undo_stack: Vec::new(),
        },
    }
}
