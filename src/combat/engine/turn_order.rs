use std::cmp::Ordering;

use crate::combat::constants::{
    ATEMPORAL_CH_RATIO_THRESHOLD, BASE_ZERO_ONE_CH_LIMIT, GROUP_COMBAT_TEAM_ACTIONS,
    ROUND_ONE_TEAM_ACTIONS, SOLO_COMBAT_TEAM_ACTIONS, SOLO_VS_MULTIPLE_BONUS_ZERO_ONE_CH,
};
use crate::combat::types::{CombatantRosterEntry, CombatantStatus, DerivedCombatantState, TeamId};

pub fn count_active_by_team(combatants: &[DerivedCombatantState], team: TeamId) -> usize {
    combatants
        .iter()
        .filter(|c| c.roster.team == team && c.status == CombatantStatus::Active)
        .count()
}

fn sort_roster_turn_order(
    entries: &mut [&CombatantRosterEntry],
    round: i32,
    first_turn_initiator_id: Option<&str>,
) {
    entries.sort_by(|a, b| {
        if round == 1
            && let Some(init_id) = first_turn_initiator_id
        {
            if a.id == init_id && b.id != init_id {
                return Ordering::Less;
            }
            if b.id == init_id && a.id != init_id {
                return Ordering::Greater;
            }
        }

        let vel_cmp = b.base_vel.cmp(&a.base_vel);
        if vel_cmp != Ordering::Equal {
            return vel_cmp;
        }

        if a.team != b.team {
            return if a.team == TeamId::Attacker {
                Ordering::Less
            } else {
                Ordering::Greater
            };
        }

        a.join_order.cmp(&b.join_order)
    });
}

pub fn compute_turn_order_from_roster(
    roster: &[CombatantRosterEntry],
    round: i32,
    first_turn_initiator_id: Option<&str>,
) -> Vec<String> {
    let mut eligible: Vec<&CombatantRosterEntry> = roster.iter().collect();
    sort_roster_turn_order(&mut eligible, round, first_turn_initiator_id);
    eligible.into_iter().map(|c| c.id.clone()).collect()
}

pub fn compute_turn_order_from_derived(
    combatants: &[DerivedCombatantState],
    round: i32,
    first_turn_initiator_id: Option<&str>,
) -> Vec<String> {
    let mut eligible: Vec<&CombatantRosterEntry> = combatants
        .iter()
        .filter(|c| c.status == CombatantStatus::Active)
        .map(|c| &c.roster)
        .collect();
    sort_roster_turn_order(&mut eligible, round, first_turn_initiator_id);
    eligible.into_iter().map(|c| c.id.clone()).collect()
}

pub fn compute_team_actions_max(
    active_attackers_at_round_start: usize,
    active_defenders_at_round_start: usize,
    round: i32,
) -> i32 {
    if round <= 1 {
        return ROUND_ONE_TEAM_ACTIONS;
    }
    if active_attackers_at_round_start >= 2 || active_defenders_at_round_start >= 2 {
        GROUP_COMBAT_TEAM_ACTIONS
    } else {
        SOLO_COMBAT_TEAM_ACTIONS
    }
}

pub fn compute_zero_one_ch_max(
    combatant: &CombatantRosterEntry,
    opposing_active_at_round_start: usize,
) -> i32 {
    if combatant.started_solo_vs_multiple && opposing_active_at_round_start >= 2 {
        BASE_ZERO_ONE_CH_LIMIT + SOLO_VS_MULTIPLE_BONUS_ZERO_ONE_CH
    } else {
        BASE_ZERO_ONE_CH_LIMIT
    }
}

pub fn is_atemporal_combat(combatants: &[DerivedCombatantState]) -> bool {
    let active_attackers = count_active_by_team(combatants, TeamId::Attacker);
    let active_defenders = count_active_by_team(combatants, TeamId::Defender);
    if active_attackers == 0 || active_attackers != active_defenders {
        return false;
    }
    combatants.iter().any(|c| {
        c.status == CombatantStatus::Active
            && c.roster.max_ch > 0
            && (c.current_ch as f64) < (c.roster.max_ch as f64) * ATEMPORAL_CH_RATIO_THRESHOLD
    })
}
