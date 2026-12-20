use std::collections::HashSet;
use serde_json::Value;

use crate::combat::constants::{
    COMBAT_STORAGE_KEY, COMBAT_STORAGE_SCHEMA_VERSION, CombatStorageErrorCode,
    LEGACY_COMBAT_STORAGE_KEY, MAX_COMBAT_INT_USES, MAX_COMBAT_LOG_ENTRIES, MAX_COMBAT_ROUND,
    MAX_COMBAT_STAT_VALUE, MAX_COMBAT_TEXT_LENGTH, MAX_COMBAT_VEL_VALUE, MAX_COMBATANTS_PER_TEAM,
    MAX_EFFECT_DURATION_VALUE, MAX_TOKENS_PER_ENTRY,
};
use crate::combat::types::{
    CombatLogEntry, CombatLogToken, CombatSessionState, CombatSetupDraft, CombatSetupSlot,
    CombatTokenKind, CombatantRosterEntry, CooldownKind, CooldownSpec, DurationKind, DurationSpec,
    StoredCombatEnvelope, TeamId,
};
use crate::rules::{CharacterTechnique, StatsMap};
use crate::storage_util::{BrowserStorage, StorageLike};
use crate::time_util::now_iso_string;

#[derive(Debug, Clone, PartialEq)]
pub struct CombatStorageLoadResult {
    pub session: Option<CombatSessionState>,
    pub setup_draft: CombatSetupDraft,
    pub recovered_from_corruption: bool,
    pub error_code: Option<CombatStorageErrorCode>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CombatStorageSaveResult {
    pub ok: bool,
    pub error_code: Option<CombatStorageErrorCode>,
}

fn truncate_chars(s: &str, max_len: usize) -> String {
    s.chars().take(max_len).collect()
}

fn clamp_str(val: Option<&Value>, fallback: &str) -> String {
    match val.and_then(|v| v.as_str()) {
        Some(s) => truncate_chars(s, MAX_COMBAT_TEXT_LENGTH),
        None => fallback.to_string(),
    }
}

fn clamp_int(val: Option<&Value>, min: i32, max: i32, fallback: i32) -> i32 {
    match val.and_then(|v| v.as_f64()) {
        Some(n) if n.is_finite() => (n.round() as i32).clamp(min, max),
        _ => fallback,
    }
}

fn clamp_bool(val: Option<&Value>, fallback: bool) -> bool {
    val.and_then(|v| v.as_bool()).unwrap_or(fallback)
}

fn parse_team(val: Option<&Value>) -> TeamId {
    match val.and_then(|v| v.as_str()) {
        Some("defender") => TeamId::Defender,
        _ => TeamId::Attacker,
    }
}

fn parse_token_kind(val: Option<&Value>) -> CombatTokenKind {
    match val.and_then(|v| v.as_str()) {
        Some("skill") => CombatTokenKind::Skill,
        Some("passive") => CombatTokenKind::Passive,
        Some("tool") => CombatTokenKind::Tool,
        Some("essential") => CombatTokenKind::Essential,
        _ => CombatTokenKind::Custom,
    }
}

pub fn create_default_setup_slot(team: TeamId, index: usize, name: &str) -> CombatSetupSlot {
    let default_name = if name.is_empty() {
        match team {
            TeamId::Attacker => format!("Attacker {}", index + 1),
            TeamId::Defender => format!("Defender {}", index + 1),
        }
    } else {
        name.to_string()
    };
    CombatSetupSlot {
        id: format!("slot-{}-{}", team.as_str(), index + 1),
        team,
        source_character_id: None,
        name: default_name,
        rank_code: "GENIN".to_string(),
        stats: None,
        sheet_techniques: Vec::new(),
        max_vit: 1200,
        max_ch: 500,
        extra_ch_max: 0,
        base_vel: 6,
        int_tool_uses_max: 3,
    }
}

pub fn create_default_setup_draft() -> CombatSetupDraft {
    CombatSetupDraft {
        slots: vec![
            create_default_setup_slot(TeamId::Attacker, 0, ""),
            create_default_setup_slot(TeamId::Defender, 0, ""),
        ],
        first_turn_initiator_slot_id: None,
    }
}

fn sanitize_stats_opt(val: Option<&Value>) -> Option<StatsMap> {
    let v = val?;
    if !v.is_object() {
        return None;
    }
    serde_json::from_value::<StatsMap>(v.clone()).ok()
}

fn sanitize_sheet_techniques(val: Option<&Value>) -> Vec<CharacterTechnique> {
    let Some(arr) = val.and_then(|v| v.as_array()) else {
        return Vec::new();
    };
    arr.iter()
        .take(100)
        .filter_map(|v| serde_json::from_value::<CharacterTechnique>(v.clone()).ok())
        .collect()
}

fn sanitize_setup_slot(raw: &Value, index: usize) -> Option<CombatSetupSlot> {
    let obj = raw.as_object()?;
    let team = parse_team(obj.get("team"));
    let fallback_id = format!("slot-{}-{}", team.as_str(), index + 1);
    let mut id = clamp_str(obj.get("id"), &fallback_id);
    if id.is_empty() {
        id = fallback_id;
    }
    Some(CombatSetupSlot {
        id,
        team,
        source_character_id: obj
            .get("sourceCharacterId")
            .and_then(|v| v.as_str())
            .map(|s| truncate_chars(s, MAX_COMBAT_TEXT_LENGTH)),
        name: clamp_str(obj.get("name"), "Shinobi"),
        rank_code: clamp_str(obj.get("rankCode"), "GENIN"),
        stats: sanitize_stats_opt(obj.get("stats")),
        sheet_techniques: sanitize_sheet_techniques(obj.get("sheetTechniques")),
        max_vit: clamp_int(obj.get("maxVit"), 1, MAX_COMBAT_STAT_VALUE, 1200),
        max_ch: clamp_int(obj.get("maxCh"), 0, MAX_COMBAT_STAT_VALUE, 500),
        extra_ch_max: clamp_int(obj.get("extraChMax"), 0, MAX_COMBAT_STAT_VALUE, 0),
        base_vel: clamp_int(obj.get("baseVel"), 0, MAX_COMBAT_VEL_VALUE, 6),
        int_tool_uses_max: clamp_int(obj.get("intToolUsesMax"), 0, MAX_COMBAT_INT_USES, 3),
    })
}

fn sanitize_setup_draft(raw: Option<&Value>) -> CombatSetupDraft {
    let Some(obj) = raw.and_then(|v| v.as_object()) else {
        return create_default_setup_draft();
    };
    let parsed_slots: Vec<CombatSetupSlot> = obj
        .get("slots")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .take(4)
                .enumerate()
                .filter_map(|(i, v)| sanitize_setup_slot(v, i))
                .collect()
        })
        .unwrap_or_default();

    let attackers: Vec<CombatSetupSlot> = parsed_slots
        .iter()
        .filter(|s| s.team == TeamId::Attacker)
        .take(MAX_COMBATANTS_PER_TEAM)
        .cloned()
        .collect();
    let defenders: Vec<CombatSetupSlot> = parsed_slots
        .iter()
        .filter(|s| s.team == TeamId::Defender)
        .take(MAX_COMBATANTS_PER_TEAM)
        .cloned()
        .collect();

    let slots = if !attackers.is_empty() && !defenders.is_empty() {
        let mut combined = attackers;
        combined.extend(defenders);
        combined
    } else {
        create_default_setup_draft().slots
    };

    let initiator = obj
        .get("firstTurnInitiatorSlotId")
        .and_then(|v| v.as_str())
        .map(|s| truncate_chars(s, MAX_COMBAT_TEXT_LENGTH))
        .filter(|id| slots.iter().any(|s| s.id == *id));

    CombatSetupDraft {
        slots,
        first_turn_initiator_slot_id: initiator,
    }
}

fn sanitize_duration_spec_json(raw: Option<&Value>) -> DurationSpec {
    let Some(obj) = raw.and_then(|v| v.as_object()) else {
        return DurationSpec::default();
    };
    let kind = match obj.get("kind").and_then(|v| v.as_str()) {
        Some("ACTIONS") => DurationKind::Actions,
        Some("ROUNDS_PT") => DurationKind::RoundsPt,
        _ => DurationKind::None,
    };
    match kind {
        DurationKind::None => DurationSpec::default(),
        DurationKind::Actions | DurationKind::RoundsPt => DurationSpec {
            kind,
            value: clamp_int(obj.get("value"), 1, MAX_EFFECT_DURATION_VALUE, 1),
        },
    }
}

fn sanitize_cooldown_spec(raw: Option<&Value>) -> CooldownSpec {
    let Some(obj) = raw.and_then(|v| v.as_object()) else {
        return CooldownSpec::default();
    };
    let kind = match obj.get("kind").and_then(|v| v.as_str()) {
        Some("INTERVAL_ROUNDS") => CooldownKind::IntervalRounds,
        Some("POST_EFFECT_ROUNDS") => CooldownKind::PostEffectRounds,
        Some("PER_COMBAT") => CooldownKind::PerCombat,
        _ => CooldownKind::None,
    };
    match kind {
        CooldownKind::None => CooldownSpec::default(),
        CooldownKind::PerCombat => CooldownSpec {
            kind,
            interval_rounds: 0,
            max_uses_per_combat: Some(clamp_int(obj.get("maxUsesPerCombat"), 1, 99, 1)),
        },
        CooldownKind::IntervalRounds | CooldownKind::PostEffectRounds => CooldownSpec {
            kind,
            interval_rounds: clamp_int(obj.get("intervalRounds"), 1, 20, 2),
            max_uses_per_combat: None,
        },
    }
}

fn sanitize_roster_entry(raw: &Value, idx: usize) -> Option<CombatantRosterEntry> {
    let obj = raw.as_object()?;
    let team = parse_team(obj.get("team"));
    let fallback_id = format!("combatant-{idx}");
    let mut id = clamp_str(obj.get("id"), &fallback_id);
    if id.is_empty() {
        id = fallback_id;
    }
    let fallback_name = format!("Shinobi {}", idx + 1);
    let mut name = clamp_str(obj.get("name"), &fallback_name);
    if name.is_empty() {
        name = fallback_name;
    }
    Some(CombatantRosterEntry {
        id,
        team,
        join_order: clamp_int(obj.get("joinOrder"), 0, 99, idx as i32) as usize,
        source_character_id: obj
            .get("sourceCharacterId")
            .and_then(|v| v.as_str())
            .map(|s| truncate_chars(s, MAX_COMBAT_TEXT_LENGTH)),
        name,
        rank_code: clamp_str(obj.get("rankCode"), "GENIN"),
        stats: sanitize_stats_opt(obj.get("stats")),
        sheet_techniques: sanitize_sheet_techniques(obj.get("sheetTechniques")),
        max_vit: clamp_int(obj.get("maxVit"), 1, MAX_COMBAT_STAT_VALUE, 1200),
        max_ch: clamp_int(obj.get("maxCh"), 0, MAX_COMBAT_STAT_VALUE, 500),
        extra_ch_max: clamp_int(obj.get("extraChMax"), 0, MAX_COMBAT_STAT_VALUE, 0),
        base_vel: clamp_int(obj.get("baseVel"), 0, MAX_COMBAT_VEL_VALUE, 6),
        int_tool_uses_max: clamp_int(obj.get("intToolUsesMax"), 0, MAX_COMBAT_INT_USES, 3),
        started_solo_vs_multiple: clamp_bool(obj.get("startedSoloVsMultiple"), false),
    })
}

fn sanitize_log_token(raw: &Value, idx: usize, max_round: i32) -> Option<CombatLogToken> {
    let obj = raw.as_object()?;
    let label = clamp_str(obj.get("label"), "").trim().to_string();
    if label.is_empty() {
        return None;
    }
    let raw_key = clamp_str(obj.get("skillKey"), "").trim().to_string();
    let skill_key = if raw_key.is_empty() {
        label
            .to_lowercase()
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
    } else {
        raw_key
    };
    let kind = parse_token_kind(obj.get("kind"));
    let cooldown_spec = sanitize_cooldown_spec(obj.get("cooldownSpec"));
    let duration_spec = sanitize_duration_spec_json(obj.get("durationSpec"));
    let can_end_manually = cooldown_spec.kind == CooldownKind::PostEffectRounds
        || duration_spec.kind != DurationKind::None;
    let ended_at_round = if can_end_manually {
        obj.get("endedAtRound")
            .and_then(|v| v.as_f64())
            .filter(|n| n.is_finite())
            .map(|n| (n.round() as i32).clamp(1, max_round))
    } else {
        None
    };

    let fallback_id = format!("tok-{idx}");
    let mut id = clamp_str(obj.get("id"), &fallback_id);
    if id.is_empty() {
        id = fallback_id;
    }

    let consumes_action = clamp_bool(obj.get("consumesAction"), true);
    let is_anticipation = clamp_bool(obj.get("isAnticipation"), false) && consumes_action;
    let ch_cost = clamp_int(obj.get("chCost"), 0, MAX_COMBAT_STAT_VALUE * 10, 0);
    let has_ch_cost = clamp_bool(obj.get("hasChCost"), ch_cost > 0) || ch_cost > 0;

    Some(CombatLogToken {
        id,
        skill_key,
        label,
        kind,
        ch_cost,
        has_ch_cost,
        cooldown_spec,
        duration_spec,
        ended_at_round,
        consumes_action,
        consumes_nca: clamp_bool(obj.get("consumesNca"), false),
        is_anticipation,
        consumes_int_tool: clamp_bool(obj.get("consumesIntTool"), false),
        is_flee_action: clamp_bool(obj.get("isFleeAction"), false),
    })
}

fn sanitize_log_entry(
    raw: &Value,
    idx: usize,
    valid_ids: &HashSet<String>,
    max_round: i32,
) -> Option<CombatLogEntry> {
    let obj = raw.as_object()?;
    let combatant_id = clamp_str(obj.get("combatantId"), "");
    if combatant_id.is_empty() || !valid_ids.contains(&combatant_id) {
        return None;
    }

    let parsed_tokens: Vec<CombatLogToken> = obj
        .get("tokens")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .take(MAX_TOKENS_PER_ENTRY)
                .enumerate()
                .filter_map(|(i, t)| sanitize_log_token(t, i, max_round))
                .collect()
        })
        .unwrap_or_default();
    let tokens = if parsed_tokens.is_empty() {
        None
    } else {
        Some(parsed_tokens)
    };

    let raw_name = clamp_str(obj.get("skillName"), "").trim().to_string();
    let skill_name = if !raw_name.is_empty() {
        raw_name
    } else if let Some(toks) = &tokens {
        truncate_chars(
            &toks
                .iter()
                .map(|t| t.label.as_str())
                .collect::<Vec<_>>()
                .join(" + "),
            MAX_COMBAT_TEXT_LENGTH,
        )
    } else {
        return None;
    };

    let raw_key = clamp_str(obj.get("skillKey"), "").trim().to_string();
    let skill_key = if !raw_key.is_empty() {
        raw_key
    } else if let Some(first) = tokens.as_ref().and_then(|t| t.first()) {
        first.skill_key.clone()
    } else {
        skill_name
            .to_lowercase()
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
    };

    let cooldown_spec = sanitize_cooldown_spec(obj.get("cooldownSpec"));
    let duration_spec = sanitize_duration_spec_json(obj.get("durationSpec"));
    let can_end_manually = cooldown_spec.kind == CooldownKind::PostEffectRounds
        || duration_spec.kind != DurationKind::None;
    let heal_val = clamp_int(obj.get("healAmount"), 0, MAX_COMBAT_STAT_VALUE * 10, 0);
    let heal_amount = if heal_val > 0 { Some(heal_val) } else { None };
    let ended_at_round = if can_end_manually {
        obj.get("endedAtRound")
            .and_then(|v| v.as_f64())
            .filter(|n| n.is_finite())
            .map(|n| (n.round() as i32).clamp(1, max_round))
    } else {
        None
    };

    let fallback_id = format!("log-{idx}");
    let mut id = clamp_str(obj.get("id"), &fallback_id);
    if id.is_empty() {
        id = fallback_id;
    }

    let consumes_action = clamp_bool(obj.get("consumesAction"), true);
    let is_anticipation = clamp_bool(obj.get("isAnticipation"), false) && consumes_action;
    let ch_cost = clamp_int(obj.get("chCost"), 0, MAX_COMBAT_STAT_VALUE * 10, 0);
    let extra_ch_cost = clamp_int(obj.get("extraChCost"), 0, MAX_COMBAT_STAT_VALUE * 10, 0);
    let has_ch_cost =
        clamp_bool(obj.get("hasChCost"), (ch_cost + extra_ch_cost) > 0) || (ch_cost + extra_ch_cost) > 0;

    Some(CombatLogEntry {
        id,
        round: clamp_int(obj.get("round"), 1, max_round, 1),
        combatant_id,
        skill_key,
        skill_name,
        tokens,
        ch_cost,
        extra_ch_cost,
        has_ch_cost,
        damage_taken: clamp_int(obj.get("damageTaken"), 0, MAX_COMBAT_STAT_VALUE * 10, 0),
        heal_amount,
        cooldown_spec,
        duration_spec,
        ended_at_round,
        consumes_action,
        consumes_nca: clamp_bool(obj.get("consumesNca"), false),
        is_anticipation,
        consumes_int_tool: clamp_bool(obj.get("consumesIntTool"), false),
        is_flee_action: clamp_bool(obj.get("isFleeAction"), false),
    })
}

fn sanitize_session(raw: Option<&Value>) -> Option<CombatSessionState> {
    let obj = raw?.as_object()?;
    let parsed_roster: Vec<CombatantRosterEntry> = obj
        .get("roster")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .take(4)
                .enumerate()
                .filter_map(|(i, v)| sanitize_roster_entry(v, i))
                .collect()
        })
        .unwrap_or_default();

    let attackers: Vec<CombatantRosterEntry> = parsed_roster
        .iter()
        .filter(|r| r.team == TeamId::Attacker)
        .take(MAX_COMBATANTS_PER_TEAM)
        .cloned()
        .collect();
    let defenders: Vec<CombatantRosterEntry> = parsed_roster
        .iter()
        .filter(|r| r.team == TeamId::Defender)
        .take(MAX_COMBATANTS_PER_TEAM)
        .cloned()
        .collect();

    if attackers.is_empty() || defenders.is_empty() {
        return None;
    }

    let mut roster = attackers;
    roster.extend(defenders);
    let valid_ids: HashSet<String> = roster.iter().map(|r| r.id.clone()).collect();
    let round = clamp_int(obj.get("round"), 1, MAX_COMBAT_ROUND, 1);

    let raw_order: Vec<String> = obj
        .get("roundTurnOrder")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str())
                .map(|s| truncate_chars(s, MAX_COMBAT_TEXT_LENGTH))
                .filter(|id| valid_ids.contains(id))
                .collect()
        })
        .unwrap_or_default();

    let round_turn_order = if raw_order.is_empty() {
        roster.iter().map(|r| r.id.clone()).collect()
    } else {
        raw_order
    };

    let entries: Vec<CombatLogEntry> = obj
        .get("entries")
        .and_then(|v| v.as_array())
        .map(|arr| {
            let start = arr.len().saturating_sub(MAX_COMBAT_LOG_ENTRIES);
            arr[start..]
                .iter()
                .enumerate()
                .filter_map(|(i, e)| sanitize_log_entry(e, i, &valid_ids, round))
                .collect()
        })
        .unwrap_or_default();

    let first_turn_initiator_id = obj
        .get("firstTurnInitiatorId")
        .and_then(|v| v.as_str())
        .map(|s| truncate_chars(s, MAX_COMBAT_TEXT_LENGTH))
        .filter(|id| valid_ids.contains(id));

    let max_idx = round_turn_order.len().saturating_sub(1) as i32;
    let active_turn_index = clamp_int(obj.get("activeTurnIndex"), 0, max_idx, 0) as usize;

    Some(CombatSessionState {
        round,
        first_turn_initiator_id,
        round_turn_order,
        active_turn_index,
        roster,
        entries,
    })
}

fn try_migrate_legacy_v1(storage: &mut dyn StorageLike) -> Option<CombatSetupDraft> {
    let legacy_text = storage.get_item(LEGACY_COMBAT_STORAGE_KEY).ok().flatten()?;
    if legacy_text.trim().is_empty() {
        return None;
    }
    let _ = storage.remove_item(LEGACY_COMBAT_STORAGE_KEY);
    let parsed: Value = serde_json::from_str(&legacy_text).ok()?;
    let obj = parsed.as_object()?;
    Some(sanitize_setup_draft(obj.get("setupDraft")))
}

pub fn load_combat_session_from(
    storage: Option<&mut dyn StorageLike>,
) -> CombatStorageLoadResult {
    let Some(target) = storage else {
        return CombatStorageLoadResult {
            session: None,
            setup_draft: create_default_setup_draft(),
            recovered_from_corruption: false,
            error_code: Some(CombatStorageErrorCode::StorageUnavailable),
        };
    };

    let raw_text = match target.get_item(COMBAT_STORAGE_KEY) {
        Ok(val) => val,
        Err(_) => {
            return CombatStorageLoadResult {
                session: None,
                setup_draft: create_default_setup_draft(),
                recovered_from_corruption: false,
                error_code: Some(CombatStorageErrorCode::StorageUnavailable),
            };
        }
    };

    let Some(raw) = raw_text.filter(|s| !s.trim().is_empty()) else {
        let migrated = try_migrate_legacy_v1(target);
        return CombatStorageLoadResult {
            session: None,
            setup_draft: migrated.unwrap_or_else(create_default_setup_draft),
            recovered_from_corruption: false,
            error_code: None,
        };
    };

    let parsed: Value = match serde_json::from_str(&raw) {
        Ok(v) => v,
        Err(_) => {
            return CombatStorageLoadResult {
                session: None,
                setup_draft: create_default_setup_draft(),
                recovered_from_corruption: true,
                error_code: None,
            };
        }
    };

    let Some(obj) = parsed.as_object() else {
        return CombatStorageLoadResult {
            session: None,
            setup_draft: create_default_setup_draft(),
            recovered_from_corruption: true,
            error_code: None,
        };
    };

    let version_ok = obj
        .get("version")
        .and_then(|v| v.as_u64())
        .is_some_and(|v| v as u32 == COMBAT_STORAGE_SCHEMA_VERSION);
    if !version_ok {
        return CombatStorageLoadResult {
            session: None,
            setup_draft: create_default_setup_draft(),
            recovered_from_corruption: true,
            error_code: None,
        };
    }

    CombatStorageLoadResult {
        session: sanitize_session(obj.get("session")),
        setup_draft: sanitize_setup_draft(obj.get("setupDraft")),
        recovered_from_corruption: false,
        error_code: None,
    }
}

pub fn save_combat_session_to(
    session: Option<&CombatSessionState>,
    setup_draft: &CombatSetupDraft,
    storage: Option<&mut dyn StorageLike>,
) -> CombatStorageSaveResult {
    let Some(target) = storage else {
        return CombatStorageSaveResult {
            ok: false,
            error_code: Some(CombatStorageErrorCode::StorageUnavailable),
        };
    };

    let envelope = StoredCombatEnvelope {
        version: COMBAT_STORAGE_SCHEMA_VERSION,
        updated_at: now_iso_string(),
        session: session.cloned(),
        setup_draft: setup_draft.clone(),
    };
    let Ok(json) = serde_json::to_string(&envelope) else {
        return CombatStorageSaveResult {
            ok: false,
            error_code: Some(CombatStorageErrorCode::StorageWriteFailed),
        };
    };
    if target.set_item(COMBAT_STORAGE_KEY, &json).is_ok() {
        CombatStorageSaveResult {
            ok: true,
            error_code: None,
        }
    } else {
        CombatStorageSaveResult {
            ok: false,
            error_code: Some(CombatStorageErrorCode::StorageWriteFailed),
        }
    }
}

pub fn clear_combat_session_in(
    storage: Option<&mut dyn StorageLike>,
) -> CombatStorageSaveResult {
    let Some(target) = storage else {
        return CombatStorageSaveResult {
            ok: false,
            error_code: Some(CombatStorageErrorCode::StorageUnavailable),
        };
    };
    if target.remove_item(COMBAT_STORAGE_KEY).is_ok() {
        CombatStorageSaveResult {
            ok: true,
            error_code: None,
        }
    } else {
        CombatStorageSaveResult {
            ok: false,
            error_code: Some(CombatStorageErrorCode::StorageWriteFailed),
        }
    }
}

pub fn load_combat_session() -> CombatStorageLoadResult {
    if !BrowserStorage::is_available() {
        return CombatStorageLoadResult {
            session: None,
            setup_draft: create_default_setup_draft(),
            recovered_from_corruption: false,
            error_code: Some(CombatStorageErrorCode::StorageUnavailable),
        };
    }
    let mut storage = BrowserStorage;
    load_combat_session_from(Some(&mut storage))
}

pub fn save_combat_session(
    session: Option<&CombatSessionState>,
    setup_draft: &CombatSetupDraft,
) -> CombatStorageSaveResult {
    if !BrowserStorage::is_available() {
        return CombatStorageSaveResult {
            ok: false,
            error_code: Some(CombatStorageErrorCode::StorageUnavailable),
        };
    }
    let mut storage = BrowserStorage;
    save_combat_session_to(session, setup_draft, Some(&mut storage))
}
