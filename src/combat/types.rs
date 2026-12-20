use std::collections::HashMap;
use serde::{Deserialize, Serialize};
use crate::rules::{CharacterTechnique, StatsMap};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TeamId {
    Attacker,
    Defender,
}

impl TeamId {
    pub fn as_str(&self) -> &'static str {
        match self {
            TeamId::Attacker => "attacker",
            TeamId::Defender => "defender",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CombatantStatus {
    Active,
    Defeated,
    Fled,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CombatTokenKind {
    Skill,
    Passive,
    Tool,
    Essential,
    Custom,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum DurationKind {
    None,
    Actions,
    RoundsPt,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DurationSpec {
    pub kind: DurationKind,
    pub value: i32,
}

impl Default for DurationSpec {
    fn default() -> Self {
        Self {
            kind: DurationKind::None,
            value: 0,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum CooldownKind {
    None,
    IntervalRounds,
    PostEffectRounds,
    PerCombat,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum CooldownPresetKey {
    None,
    Every2Rounds,
    Every3Rounds,
    Every4Rounds,
    OncePerCombat,
    TwicePerCombat,
    PostEffect2Rounds,
    PostEffect3Rounds,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CooldownSpec {
    pub kind: CooldownKind,
    pub interval_rounds: i32,
    pub max_uses_per_combat: Option<i32>,
}

impl Default for CooldownSpec {
    fn default() -> Self {
        Self {
            kind: CooldownKind::None,
            interval_rounds: 0,
            max_uses_per_combat: None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CombatantRosterEntry {
    pub id: String,
    pub team: TeamId,
    pub join_order: usize,
    pub source_character_id: Option<String>,
    pub name: String,
    pub rank_code: String,
    pub stats: Option<StatsMap>,
    pub sheet_techniques: Vec<CharacterTechnique>,
    pub max_vit: i32,
    pub max_ch: i32,
    pub extra_ch_max: i32,
    pub base_vel: i32,
    pub int_tool_uses_max: i32,
    pub started_solo_vs_multiple: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CombatLogToken {
    pub id: String,
    pub skill_key: String,
    pub label: String,
    pub kind: CombatTokenKind,
    pub ch_cost: i32,
    #[serde(default)]
    pub has_ch_cost: bool,
    pub cooldown_spec: CooldownSpec,
    #[serde(default)]
    pub duration_spec: DurationSpec,
    pub ended_at_round: Option<i32>,
    pub consumes_action: bool,
    #[serde(default)]
    pub consumes_nca: bool,
    #[serde(default)]
    pub is_anticipation: bool,
    pub consumes_int_tool: bool,
    pub is_flee_action: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CombatLogEntry {
    pub id: String,
    pub round: i32,
    pub combatant_id: String,
    pub skill_key: String,
    pub skill_name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tokens: Option<Vec<CombatLogToken>>,
    pub ch_cost: i32,
    pub extra_ch_cost: i32,
    #[serde(default)]
    pub has_ch_cost: bool,
    pub damage_taken: i32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub heal_amount: Option<i32>,
    pub cooldown_spec: CooldownSpec,
    #[serde(default)]
    pub duration_spec: DurationSpec,
    pub ended_at_round: Option<i32>,
    pub consumes_action: bool,
    #[serde(default)]
    pub consumes_nca: bool,
    #[serde(default)]
    pub is_anticipation: bool,
    pub consumes_int_tool: bool,
    pub is_flee_action: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CombatSessionState {
    pub round: i32,
    pub first_turn_initiator_id: Option<String>,
    pub round_turn_order: Vec<String>,
    pub active_turn_index: usize,
    pub roster: Vec<CombatantRosterEntry>,
    pub entries: Vec<CombatLogEntry>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DerivedActiveCooldown {
    pub entry_id: String,
    pub token_id: Option<String>,
    pub skill_key: String,
    pub skill_name: String,
    pub spec: CooldownSpec,
    pub used_at_round: i32,
    pub ended_at_round: Option<i32>,
    pub uses_count: i32,
    pub is_sustained_active: bool,
    pub is_exhausted: bool,
    pub available_at_round: Option<i32>,
    pub rounds_remaining: i32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DerivedActiveEffect {
    pub entry_id: String,
    pub token_id: Option<String>,
    pub combatant_id: String,
    pub combatant_name: String,
    pub combatant_team: TeamId,
    pub skill_key: String,
    pub skill_name: String,
    pub duration_spec: DurationSpec,
    pub cooldown_spec: CooldownSpec,
    pub started_at_round: i32,
    pub remaining: i32,
    pub expires_at_round: Option<i32>,
    pub expires_this_turn: bool,
    pub has_post_effect_cd: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DerivedTrackedUse {
    pub key: String,
    pub label: String,
    pub kind: CombatTokenKind,
    pub uses_count: i32,
    pub last_used_round: i32,
    pub max_uses_per_combat: Option<i32>,
    pub is_exhausted: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub struct DerivedCombatantState {
    pub roster: CombatantRosterEntry,
    pub current_vit: i32,
    pub total_damage_taken: i32,
    pub total_healing_received: i32,
    pub current_ch: i32,
    pub total_ch_spent: i32,
    pub extra_ch_remaining: i32,
    pub extra_ch_spent: i32,
    pub status: CombatantStatus,
    pub zero_one_ch_max: i32,
    pub zero_one_ch_used: i32,
    pub zero_one_ch_remaining: i32,
    pub nca_max: i32,
    pub nca_used: i32,
    pub nca_remaining: i32,
    pub int_tool_uses_used: i32,
    pub int_tool_uses_remaining: i32,
    pub active_cooldowns: Vec<DerivedActiveCooldown>,
    pub active_effects: Vec<DerivedActiveEffect>,
    pub tracked_uses: Vec<DerivedTrackedUse>,
    pub is_saigo_low_ch: bool,
    pub is_saigo_zero_ch: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DerivedTeamRoundState {
    pub actions_max: i32,
    pub actions_used: i32,
    pub actions_remaining: i32,
}

#[derive(Debug, Clone, PartialEq)]
pub struct DerivedCombatSnapshot {
    pub combatants: Vec<DerivedCombatantState>,
    pub combatants_by_id: HashMap<String, DerivedCombatantState>,
    pub attacker_team: DerivedTeamRoundState,
    pub defender_team: DerivedTeamRoundState,
    pub active_turn_combatant_id: String,
    pub active_effects: Vec<DerivedActiveEffect>,
    pub is_atemporal: bool,
}

impl DerivedCombatSnapshot {
    pub fn team(&self, team: TeamId) -> DerivedTeamRoundState {
        match team {
            TeamId::Attacker => self.attacker_team,
            TeamId::Defender => self.defender_team,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CombatSetupSlot {
    pub id: String,
    pub team: TeamId,
    pub source_character_id: Option<String>,
    pub name: String,
    pub rank_code: String,
    pub stats: Option<StatsMap>,
    pub sheet_techniques: Vec<CharacterTechnique>,
    pub max_vit: i32,
    pub max_ch: i32,
    pub extra_ch_max: i32,
    pub base_vel: i32,
    pub int_tool_uses_max: i32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CombatSetupDraft {
    pub slots: Vec<CombatSetupSlot>,
    pub first_turn_initiator_slot_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Default)]
pub struct CombatStateWithUndo {
    pub session: Option<CombatSessionState>,
    pub undo_stack: Vec<CombatSessionState>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredCombatEnvelope {
    pub version: u32,
    pub updated_at: String,
    pub session: Option<CombatSessionState>,
    pub setup_draft: CombatSetupDraft,
}
