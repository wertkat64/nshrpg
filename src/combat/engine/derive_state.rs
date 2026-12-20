use std::collections::HashMap;

use crate::combat::constants::{MAX_NCA_PER_ROUND, SAIGO_LOW_CH_THRESHOLD};
use crate::combat::engine::cooldowns::evaluate_cooldown_status;
use crate::combat::engine::durations::{evaluate_duration_status, sanitize_duration_spec};
use crate::combat::engine::turn_order::{
    compute_team_actions_max, compute_zero_one_ch_max, is_atemporal_combat,
};
use crate::combat::types::{
    CombatLogEntry, CombatSessionState, CombatTokenKind, CombatantRosterEntry, CombatantStatus,
    CooldownKind, CooldownSpec, DerivedActiveCooldown, DerivedActiveEffect, DerivedCombatSnapshot,
    DerivedCombatantState, DerivedTeamRoundState, DerivedTrackedUse, DurationKind, DurationSpec,
    TeamId,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SkillCooldownWarningCode {
    SustainedActive,
    Exhausted,
    OnCooldown,
    AlreadyUsedThisRound,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SkillCooldownWarning {
    pub code: SkillCooldownWarningCode,
    pub cooldown: Option<DerivedActiveCooldown>,
}

fn normalize_skill_key(skill_key: &str, skill_name: &str) -> String {
    let raw = if !skill_key.trim().is_empty() {
        skill_key.trim()
    } else {
        skill_name.trim()
    };
    raw.to_lowercase()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn was_combatant_active_at_round_start(
    combatant: &CombatantRosterEntry,
    entries: &[CombatLogEntry],
    round: i32,
) -> bool {
    if combatant.max_vit <= 0 {
        return false;
    }
    let mut prior: Vec<&CombatLogEntry> = entries
        .iter()
        .filter(|e| e.combatant_id == combatant.id && e.round < round)
        .collect();
    prior.sort_by_key(|e| e.round);

    let mut vit = combatant.max_vit;
    for entry in prior {
        if entry.is_flee_action {
            return false;
        }
        let heal = entry.heal_amount.unwrap_or(0);
        vit = (vit - entry.damage_taken + heal).clamp(0, combatant.max_vit);
    }
    vit > 0
}

struct EffectiveSkillUse<'a> {
    entry_id: &'a str,
    token_id: Option<&'a str>,
    round: i32,
    skill_key: &'a str,
    label: &'a str,
    kind: CombatTokenKind,
    cooldown_spec: CooldownSpec,
    duration_spec: DurationSpec,
    ended_at_round: Option<i32>,
    consumes_int_tool: bool,
}

fn expand_entry_uses<'a>(entry: &'a CombatLogEntry) -> Vec<EffectiveSkillUse<'a>> {
    if let Some(tokens) = &entry.tokens
        && !tokens.is_empty()
    {
        return tokens
            .iter()
            .map(|tok| EffectiveSkillUse {
                entry_id: &entry.id,
                token_id: Some(&tok.id),
                round: entry.round,
                skill_key: &tok.skill_key,
                label: &tok.label,
                kind: tok.kind,
                cooldown_spec: tok.cooldown_spec,
                duration_spec: sanitize_duration_spec(tok.duration_spec),
                ended_at_round: tok.ended_at_round,
                consumes_int_tool: tok.consumes_int_tool,
            })
            .collect();
    }
    vec![EffectiveSkillUse {
        entry_id: &entry.id,
        token_id: None,
        round: entry.round,
        skill_key: &entry.skill_key,
        label: &entry.skill_name,
        kind: if entry.consumes_int_tool {
            CombatTokenKind::Tool
        } else {
            CombatTokenKind::Skill
        },
        cooldown_spec: entry.cooldown_spec,
        duration_spec: sanitize_duration_spec(entry.duration_spec),
        ended_at_round: entry.ended_at_round,
        consumes_int_tool: entry.consumes_int_tool,
    }]
}

#[allow(clippy::too_many_arguments)]
fn derive_cooldowns_for_combatant(
    combatant_id: &str,
    entries: &[&CombatLogEntry],
    canonical_entries: &[&CombatLogEntry],
    entry_index_by_id: &HashMap<&str, usize>,
    current_round: i32,
    round_turn_order: &[String],
    active_turn_index: usize,
) -> Vec<DerivedActiveCooldown> {
    let mut order: Vec<String> = Vec::new();
    let mut groups: HashMap<String, Vec<EffectiveSkillUse<'_>>> = HashMap::new();

    for entry in entries {
        for u in expand_entry_uses(entry) {
            if u.cooldown_spec.kind == CooldownKind::None {
                continue;
            }
            let key = normalize_skill_key(u.skill_key, u.label);
            if key.is_empty() {
                continue;
            }
            if !groups.contains_key(&key) {
                order.push(key.clone());
            }
            groups.entry(key).or_default().push(u);
        }
    }

    let mut active = Vec::new();
    for skill_key in order {
        let group = &groups[&skill_key];
        let mut latest = &group[0];
        for candidate in &group[1..] {
            if candidate.round >= latest.round {
                latest = candidate;
            }
        }
        let uses_count = group.len() as i32;
        let entry_idx = entry_index_by_id
            .get(latest.entry_id)
            .copied()
            .unwrap_or(0);
        let dur_eval = evaluate_duration_status(
            latest.duration_spec,
            latest.round,
            entry_idx,
            combatant_id,
            latest.ended_at_round,
            canonical_entries,
            current_round,
            round_turn_order,
            active_turn_index,
        );
        let effective_ended = dur_eval.effective_ended_at_round;
        let eval = evaluate_cooldown_status(
            latest.cooldown_spec,
            latest.round,
            effective_ended,
            uses_count,
            current_round,
        );
        if !eval.is_available {
            active.push(DerivedActiveCooldown {
                entry_id: latest.entry_id.to_string(),
                token_id: latest.token_id.map(|s| s.to_string()),
                skill_key,
                skill_name: latest.label.to_string(),
                spec: latest.cooldown_spec,
                used_at_round: latest.round,
                ended_at_round: effective_ended,
                uses_count,
                is_sustained_active: eval.is_sustained_active,
                is_exhausted: eval.is_exhausted,
                available_at_round: eval.available_at_round,
                rounds_remaining: eval.rounds_remaining,
            });
        }
    }
    active
}

#[allow(clippy::too_many_arguments)]
fn derive_active_effects_for_combatant(
    combatant: &CombatantRosterEntry,
    entries: &[&CombatLogEntry],
    canonical_entries: &[&CombatLogEntry],
    entry_index_by_id: &HashMap<&str, usize>,
    current_round: i32,
    round_turn_order: &[String],
    active_turn_index: usize,
) -> Vec<DerivedActiveEffect> {
    let mut effects = Vec::new();

    for entry in entries {
        let entry_idx = entry_index_by_id
            .get(entry.id.as_str())
            .copied()
            .unwrap_or(0);
        for u in expand_entry_uses(entry) {
            let has_post_cd = u.cooldown_spec.kind == CooldownKind::PostEffectRounds;
            let has_timed_duration = u.duration_spec.kind != DurationKind::None;
            if !has_timed_duration && !has_post_cd {
                continue;
            }
            if has_timed_duration {
                let dur_eval = evaluate_duration_status(
                    u.duration_spec,
                    u.round,
                    entry_idx,
                    &combatant.id,
                    u.ended_at_round,
                    canonical_entries,
                    current_round,
                    round_turn_order,
                    active_turn_index,
                );
                if dur_eval.is_active {
                    effects.push(DerivedActiveEffect {
                        entry_id: u.entry_id.to_string(),
                        token_id: u.token_id.map(|s| s.to_string()),
                        combatant_id: combatant.id.clone(),
                        combatant_name: combatant.name.clone(),
                        combatant_team: combatant.team,
                        skill_key: normalize_skill_key(u.skill_key, u.label),
                        skill_name: u.label.to_string(),
                        duration_spec: u.duration_spec,
                        cooldown_spec: u.cooldown_spec,
                        started_at_round: u.round,
                        remaining: dur_eval.remaining,
                        expires_at_round: dur_eval.expires_at_round,
                        expires_this_turn: dur_eval.expires_this_turn,
                        has_post_effect_cd: has_post_cd,
                    });
                }
            } else if has_post_cd && u.ended_at_round.is_none() {
                effects.push(DerivedActiveEffect {
                    entry_id: u.entry_id.to_string(),
                    token_id: u.token_id.map(|s| s.to_string()),
                    combatant_id: combatant.id.clone(),
                    combatant_name: combatant.name.clone(),
                    combatant_team: combatant.team,
                    skill_key: normalize_skill_key(u.skill_key, u.label),
                    skill_name: u.label.to_string(),
                    duration_spec: DurationSpec::default(),
                    cooldown_spec: u.cooldown_spec,
                    started_at_round: u.round,
                    remaining: 0,
                    expires_at_round: None,
                    expires_this_turn: false,
                    has_post_effect_cd: true,
                });
            }
        }
    }

    effects
}

fn derive_tracked_uses_for_combatant(entries: &[&CombatLogEntry]) -> Vec<DerivedTrackedUse> {
    let mut order: Vec<String> = Vec::new();
    let mut groups: HashMap<String, Vec<EffectiveSkillUse<'_>>> = HashMap::new();

    for entry in entries {
        for u in expand_entry_uses(entry) {
            let should_track = u.kind == CombatTokenKind::Passive
                || u.kind == CombatTokenKind::Tool
                || u.consumes_int_tool
                || u.cooldown_spec.kind == CooldownKind::PerCombat;
            if !should_track {
                continue;
            }
            let key = normalize_skill_key(u.skill_key, u.label);
            if key.is_empty() {
                continue;
            }
            if !groups.contains_key(&key) {
                order.push(key.clone());
            }
            groups.entry(key).or_default().push(u);
        }
    }

    let mut tracked = Vec::new();
    for key in order {
        let group = &groups[&key];
        let mut latest = &group[0];
        let mut max_uses_per_combat: Option<i32> = None;
        for item in group {
            if item.round >= latest.round {
                latest = item;
            }
            if item.cooldown_spec.kind == CooldownKind::PerCombat {
                max_uses_per_combat = Some(item.cooldown_spec.max_uses_per_combat.unwrap_or(1));
            }
        }
        let uses_count = group.len() as i32;
        let is_exhausted = max_uses_per_combat.is_some_and(|max| uses_count >= max);
        tracked.push(DerivedTrackedUse {
            key,
            label: latest.label.to_string(),
            kind: latest.kind,
            uses_count,
            last_used_round: latest.round,
            max_uses_per_combat,
            is_exhausted,
        });
    }
    tracked
}

pub fn derive_combat_snapshot(session: &CombatSessionState) -> DerivedCombatSnapshot {
    let mut canonical_entries: Vec<&CombatLogEntry> = session.entries.iter().collect();
    canonical_entries.sort_by_key(|e| e.round);

    let mut entry_index_by_id: HashMap<&str, usize> =
        HashMap::with_capacity(canonical_entries.len());
    for (idx, entry) in canonical_entries.iter().enumerate() {
        entry_index_by_id.insert(entry.id.as_str(), idx);
    }

    let mut entries_by_combatant: HashMap<&str, Vec<&CombatLogEntry>> = HashMap::new();
    for entry in &canonical_entries {
        entries_by_combatant
            .entry(entry.combatant_id.as_str())
            .or_default()
            .push(*entry);
    }

    let mut active_attackers_at_round_start = 0usize;
    let mut active_defenders_at_round_start = 0usize;
    let mut team_by_id: HashMap<&str, TeamId> = HashMap::new();

    for c in &session.roster {
        team_by_id.insert(c.id.as_str(), c.team);
        if was_combatant_active_at_round_start(c, &session.entries, session.round) {
            match c.team {
                TeamId::Attacker => active_attackers_at_round_start += 1,
                TeamId::Defender => active_defenders_at_round_start += 1,
            }
        }
    }

    let actions_max = compute_team_actions_max(
        active_attackers_at_round_start,
        active_defenders_at_round_start,
        session.round,
    );

    let mut atk_used = 0i32;
    let mut def_used = 0i32;
    for entry in &session.entries {
        if entry.round == session.round
            && entry.consumes_action
            && let Some(team) = team_by_id.get(entry.combatant_id.as_str())
        {
            match team {
                TeamId::Attacker => atk_used += 1,
                TeamId::Defender => def_used += 1,
            }
        }
    }

    let attacker_team = DerivedTeamRoundState {
        actions_max,
        actions_used: atk_used,
        actions_remaining: (actions_max - atk_used).max(0),
    };
    let defender_team = DerivedTeamRoundState {
        actions_max,
        actions_used: def_used,
        actions_remaining: (actions_max - def_used).max(0),
    };

    let mut combatants = Vec::with_capacity(session.roster.len());
    let mut combatants_by_id = HashMap::with_capacity(session.roster.len());
    let mut all_active_effects = Vec::new();

    for c in &session.roster {
        let own = entries_by_combatant
            .get(c.id.as_str())
            .map(|v| v.as_slice())
            .unwrap_or(&[]);
        let mut chronological: Vec<&CombatLogEntry> = own.to_vec();
        chronological.sort_by_key(|e| e.round);

        let mut current_vit = c.max_vit;
        let mut total_damage_taken = 0i32;
        let mut total_healing_received = 0i32;
        let mut total_ch_spent = 0i32;
        let mut extra_ch_spent = 0i32;
        let mut int_tool_uses_used = 0i32;
        let mut zero_one_ch_used = 0i32;
        let mut nca_used = 0i32;
        let mut has_fled = false;

        for entry in &chronological {
            let heal = entry.heal_amount.unwrap_or(0);
            total_damage_taken += entry.damage_taken;
            total_healing_received += heal;
            current_vit = (current_vit - entry.damage_taken + heal).clamp(0, c.max_vit);
            total_ch_spent += entry.ch_cost;
            extra_ch_spent += entry.extra_ch_cost;
            if entry.consumes_int_tool {
                let token_int_count = entry
                    .tokens
                    .as_ref()
                    .map(|toks| toks.iter().filter(|t| t.consumes_int_tool).count() as i32)
                    .unwrap_or(0);
                int_tool_uses_used += token_int_count.max(1);
            }
            if entry.is_flee_action {
                has_fled = true;
            }
            if entry.round == session.round && entry.consumes_nca {
                nca_used += 1;
            }
            let total_entry_ch = entry.ch_cost + entry.extra_ch_cost;
            let entry_counts_zero_one_ch =
                (entry.has_ch_cost || total_entry_ch > 0) && total_entry_ch <= 1;
            if entry.round == session.round && entry_counts_zero_one_ch {
                zero_one_ch_used += 1;
            }
        }

        let current_ch = (c.max_ch - total_ch_spent).max(0);
        let extra_ch_remaining = (c.extra_ch_max - extra_ch_spent).max(0);
        let total_remaining_ch = current_ch + extra_ch_remaining;

        let status = if current_vit == 0 {
            CombatantStatus::Defeated
        } else if has_fled {
            CombatantStatus::Fled
        } else {
            CombatantStatus::Active
        };

        let opposing_active = match c.team {
            TeamId::Attacker => active_defenders_at_round_start,
            TeamId::Defender => active_attackers_at_round_start,
        };
        let zero_one_ch_max = compute_zero_one_ch_max(c, opposing_active);
        let zero_one_ch_remaining = (zero_one_ch_max - zero_one_ch_used).max(0);
        let nca_max = MAX_NCA_PER_ROUND;
        let nca_remaining = (nca_max - nca_used).max(0);
        let int_tool_uses_remaining = (c.int_tool_uses_max - int_tool_uses_used).max(0);

        let active_cooldowns = derive_cooldowns_for_combatant(
            &c.id,
            own,
            &canonical_entries,
            &entry_index_by_id,
            session.round,
            &session.round_turn_order,
            session.active_turn_index,
        );
        let active_effects = derive_active_effects_for_combatant(
            c,
            own,
            &canonical_entries,
            &entry_index_by_id,
            session.round,
            &session.round_turn_order,
            session.active_turn_index,
        );
        all_active_effects.extend(active_effects.clone());
        let tracked_uses = derive_tracked_uses_for_combatant(own);

        let is_saigo_low_ch = total_remaining_ch > 0 && total_remaining_ch <= SAIGO_LOW_CH_THRESHOLD;
        let is_saigo_zero_ch = c.max_ch > 0 && total_remaining_ch == 0;

        let derived = DerivedCombatantState {
            roster: c.clone(),
            current_vit,
            total_damage_taken,
            total_healing_received,
            current_ch,
            total_ch_spent,
            extra_ch_remaining,
            extra_ch_spent,
            status,
            zero_one_ch_max,
            zero_one_ch_used,
            zero_one_ch_remaining,
            nca_max,
            nca_used,
            nca_remaining,
            int_tool_uses_used,
            int_tool_uses_remaining,
            active_cooldowns,
            active_effects,
            tracked_uses,
            is_saigo_low_ch,
            is_saigo_zero_ch,
        };
        combatants_by_id.insert(c.id.clone(), derived.clone());
        combatants.push(derived);
    }

    let cursor_id = session.round_turn_order.get(session.active_turn_index);
    let active_turn_combatant_id = cursor_id
        .and_then(|id| combatants_by_id.get(id))
        .filter(|c| c.status == CombatantStatus::Active)
        .map(|c| c.roster.id.clone())
        .or_else(|| {
            combatants
                .iter()
                .find(|c| c.status == CombatantStatus::Active)
                .map(|c| c.roster.id.clone())
        })
        .or_else(|| combatants.first().map(|c| c.roster.id.clone()))
        .unwrap_or_default();

    let is_atemporal = is_atemporal_combat(&combatants);

    all_active_effects.sort_by_key(|ef| {
        let idx = entry_index_by_id
            .get(ef.entry_id.as_str())
            .copied()
            .unwrap_or(0);
        (ef.started_at_round, idx)
    });

    DerivedCombatSnapshot {
        combatants,
        combatants_by_id,
        attacker_team,
        defender_team,
        active_turn_combatant_id,
        active_effects: all_active_effects,
        is_atemporal,
    }
}

pub fn get_skill_cooldown_warning(
    derived_combatant: &DerivedCombatantState,
    skill_key: &str,
    skill_name: &str,
    entries: &[CombatLogEntry],
    current_round: i32,
) -> Option<SkillCooldownWarning> {
    let target_key = normalize_skill_key(skill_key, skill_name);
    if target_key.is_empty() {
        return None;
    }

    if let Some(cd) = derived_combatant
        .active_cooldowns
        .iter()
        .find(|cd| cd.skill_key == target_key)
    {
        let code = if cd.is_sustained_active {
            SkillCooldownWarningCode::SustainedActive
        } else if cd.is_exhausted {
            SkillCooldownWarningCode::Exhausted
        } else {
            SkillCooldownWarningCode::OnCooldown
        };
        return Some(SkillCooldownWarning {
            code,
            cooldown: Some(cd.clone()),
        });
    }

    let already_used = entries.iter().any(|entry| {
        if entry.combatant_id != derived_combatant.roster.id || entry.round != current_round {
            return false;
        }
        if let Some(tokens) = &entry.tokens
            && !tokens.is_empty()
        {
            return tokens.iter().any(|tok| {
                tok.consumes_action
                    && normalize_skill_key(&tok.skill_key, &tok.label) == target_key
            });
        }
        entry.consumes_action
            && normalize_skill_key(&entry.skill_key, &entry.skill_name) == target_key
    });

    if already_used {
        return Some(SkillCooldownWarning {
            code: SkillCooldownWarningCode::AlreadyUsedThisRound,
            cooldown: None,
        });
    }

    None
}
