use nshrpg::combat::constants::{COMBAT_STORAGE_KEY, LEGACY_COMBAT_STORAGE_KEY};
use nshrpg::combat::engine::{
    CombatAction, CombatLogEntryDraft, ESSENTIAL_ACTIONS, EssentialActionKey, combat_reducer,
    compute_turn_order_from_roster, derive_combat_snapshot, evaluate_cooldown_status,
    extract_catalog_cooldown_presets, extract_catalog_duration_spec,
    extract_catalog_duration_specs, infer_from_essential_action, search_skill_suggestions,
};
use nshrpg::combat::storage::{
    create_default_setup_draft, load_combat_session_from, save_combat_session_to,
};
use nshrpg::combat::types::{
    CombatLogToken, CombatSessionState, CombatStateWithUndo, CombatTokenKind, CombatantRosterEntry,
    CooldownKind, CooldownSpec, DurationKind, DurationSpec, TeamId,
};
use nshrpg::i18n::AppLocale;
use nshrpg::storage_util::{MemoryStorage, StorageLike};

fn make_roster() -> Vec<CombatantRosterEntry> {
    vec![
        CombatantRosterEntry {
            id: "a1".to_string(),
            team: TeamId::Attacker,
            join_order: 0,
            source_character_id: None,
            name: "Naruto".to_string(),
            rank_code: "B".to_string(),
            stats: None,
            sheet_techniques: Vec::new(),
            max_vit: 2000,
            max_ch: 800,
            extra_ch_max: 200,
            base_vel: 8,
            int_tool_uses_max: 4,
            started_solo_vs_multiple: false,
        },
        CombatantRosterEntry {
            id: "d1".to_string(),
            team: TeamId::Defender,
            join_order: 1,
            source_character_id: None,
            name: "Sasuke".to_string(),
            rank_code: "B".to_string(),
            stats: None,
            sheet_techniques: Vec::new(),
            max_vit: 1800,
            max_ch: 700,
            extra_ch_max: 0,
            base_vel: 10,
            int_tool_uses_max: 5,
            started_solo_vs_multiple: false,
        },
    ]
}

fn make_session() -> CombatSessionState {
    let roster = make_roster();
    let order = compute_turn_order_from_roster(&roster, 1, None);
    CombatSessionState {
        round: 1,
        first_turn_initiator_id: None,
        round_turn_order: order,
        active_turn_index: 0,
        roster,
        entries: Vec::new(),
    }
}

#[test]
fn turn_order_sorts_by_speed_and_honors_initiator() {
    let roster = make_roster();
    // Sasuke (10) goes before Naruto (8)
    let order = compute_turn_order_from_roster(&roster, 1, None);
    assert_eq!(order, vec!["d1", "a1"]);

    // Initiator override puts Naruto first
    let forced = compute_turn_order_from_roster(&roster, 1, Some("a1"));
    assert_eq!(forced, vec!["a1", "d1"]);
}

#[test]
fn cooldown_extraction_handles_spanish_patterns_without_false_positives() {
    let presets = extract_catalog_cooldown_presets(
        "Causa 300 de daño. Puede usarse cada 2 rondas. Una vez por combate otorga escudo.",
    );
    assert!(
        presets
            .iter()
            .any(|p| p.spec.kind == CooldownKind::IntervalRounds && p.spec.interval_rounds == 2)
    );
    assert!(
        presets
            .iter()
            .any(|p| p.spec.kind == CooldownKind::PerCombat && p.spec.max_uses_per_combat == Some(1))
    );

    // Post-effect phrasing ("cada 2 rondas al finalizar") must classify as PostEffectRounds, not IntervalRounds
    let post_effect = extract_catalog_cooldown_presets(
        "Mantiene el escudo activo. Solo reutilizable cada 2 rondas al finalizar el efecto.",
    );
    assert!(
        post_effect
            .iter()
            .any(|p| p.spec.kind == CooldownKind::PostEffectRounds && p.spec.interval_rounds == 2),
        "Expected PostEffectRounds cooldown: {post_effect:?}"
    );
    assert!(
        !post_effect
            .iter()
            .any(|p| p.spec.kind == CooldownKind::IntervalRounds && p.spec.interval_rounds == 2),
        "Post-effect phrase should not duplicate as IntervalRounds: {post_effect:?}"
    );
}

#[test]
fn combat_reducer_and_derived_snapshot_track_resources_nca_healing_cooldowns_and_undo() {
    let session = make_session();
    let mut state = CombatStateWithUndo {
        session: Some(session),
        undo_stack: Vec::new(),
    };

    let chidori_cd = CooldownSpec {
        kind: CooldownKind::IntervalRounds,
        interval_rounds: 2,
        max_uses_per_combat: None,
    };

    // Sasuke (d1) casts Chidori costing 150 CH, cooldown every 2 rounds, NCA
    let draft = CombatLogEntryDraft {
        round: None,
        combatant_id: "d1".to_string(),
        skill_key: "catalog:chidori-1".to_string(),
        skill_name: "Chidori".to_string(),
        tokens: Some(vec![CombatLogToken {
            id: "tok-1".to_string(),
            skill_key: "catalog:chidori-1".to_string(),
            label: "Chidori".to_string(),
            kind: CombatTokenKind::Skill,
            ch_cost: 150,
            has_ch_cost: true,
            cooldown_spec: chidori_cd,
            duration_spec: DurationSpec::default(),
            ended_at_round: None,
            consumes_action: true,
            consumes_nca: true,
            is_anticipation: false,
            consumes_int_tool: false,
            is_flee_action: false,
        }]),
        ch_cost: 150,
        extra_ch_cost: 0,
        has_ch_cost: true,
        damage_taken: 0,
        heal_amount: None,
        cooldown_spec: chidori_cd,
        duration_spec: DurationSpec::default(),
        consumes_action: true,
        consumes_nca: true,
        is_anticipation: false,
        consumes_int_tool: false,
        is_flee_action: false,
    };

    state = combat_reducer(state, CombatAction::AddLogEntry { entry: draft });
    assert_eq!(state.undo_stack.len(), 1);

    // Naruto (a1) takes 300 damage
    let dmg_draft = CombatLogEntryDraft {
        round: None,
        combatant_id: "a1".to_string(),
        skill_key: "essential:take-damage".to_string(),
        skill_name: "Recibe daño".to_string(),
        tokens: None,
        ch_cost: 0,
        extra_ch_cost: 0,
        has_ch_cost: false,
        damage_taken: 300,
        heal_amount: None,
        cooldown_spec: CooldownSpec::default(),
        duration_spec: DurationSpec::default(),
        consumes_action: false,
        consumes_nca: false,
        is_anticipation: false,
        consumes_int_tool: false,
        is_flee_action: false,
    };
    state = combat_reducer(state, CombatAction::AddLogEntry { entry: dmg_draft });

    let snap = derive_combat_snapshot(state.session.as_ref().unwrap());
    let naruto = snap.combatants.iter().find(|c| c.roster.id == "a1").unwrap();
    let sasuke = snap.combatants.iter().find(|c| c.roster.id == "d1").unwrap();
    assert_eq!(naruto.current_vit, 1700);
    assert_eq!(sasuke.current_ch, 550);
    assert_eq!(sasuke.nca_used, 1);
    assert_eq!(sasuke.nca_remaining, 0);

    // Cooldown should block Chidori on round 2, allow on round 3
    let cd_r2 = evaluate_cooldown_status(chidori_cd, 1, None, 1, 2);
    assert!(!cd_r2.is_available);
    let cd_r3 = evaluate_cooldown_status(chidori_cd, 1, None, 1, 3);
    assert!(cd_r3.is_available);

    // Naruto heals +500 VIT (clamped to max 2000) using extra CH and an INT tool
    let heal_draft = CombatLogEntryDraft {
        round: None,
        combatant_id: "a1".to_string(),
        skill_key: "essential:heal".to_string(),
        skill_name: "Heal".to_string(),
        tokens: None,
        ch_cost: 0,
        extra_ch_cost: 100,
        has_ch_cost: true,
        damage_taken: 0,
        heal_amount: Some(500),
        cooldown_spec: CooldownSpec::default(),
        duration_spec: DurationSpec::default(),
        consumes_action: false,
        consumes_nca: false,
        is_anticipation: false,
        consumes_int_tool: true,
        is_flee_action: false,
    };
    state = combat_reducer(state, CombatAction::AddLogEntry { entry: heal_draft });
    let snap2 = derive_combat_snapshot(state.session.as_ref().unwrap());
    let naruto2 = snap2.combatants.iter().find(|c| c.roster.id == "a1").unwrap();
    assert_eq!(naruto2.current_vit, 2000);
    assert_eq!(naruto2.extra_ch_remaining, 100);
    assert_eq!(naruto2.int_tool_uses_remaining, 3);

    // Undo restores Naruto back to 1700 VIT and 200 extra CH
    state = combat_reducer(state, CombatAction::Undo);
    let snap3 = derive_combat_snapshot(state.session.as_ref().unwrap());
    let naruto3 = snap3.combatants.iter().find(|c| c.roster.id == "a1").unwrap();
    assert_eq!(naruto3.current_vit, 1700);
    assert_eq!(naruto3.extra_ch_remaining, 200);

    // Essential action inference works in ES/EN (with Saigo low-CH override!)
    let attack_preset = ESSENTIAL_ACTIONS
        .iter()
        .find(|p| p.key == EssentialActionKey::Attack)
        .unwrap();
    let inferred = infer_from_essential_action(attack_preset, AppLocale::Es, true);
    assert!(!inferred.skill_name.is_empty());
    assert!(inferred.ch_cost > 0);
}

#[test]
fn combat_storage_persists_v2_and_migrates_legacy_v1() {
    let mut mem = MemoryStorage::new();
    let session = make_session();
    let draft = create_default_setup_draft();

    let saved = save_combat_session_to(Some(&session), &draft, Some(&mut mem));
    assert!(saved.ok);
    assert!(mem.data.contains_key(COMBAT_STORAGE_KEY));

    let loaded = load_combat_session_from(Some(&mut mem));
    assert!(!loaded.recovered_from_corruption);
    assert_eq!(loaded.session.as_ref().unwrap().round, 1);
    assert_eq!(loaded.session.as_ref().unwrap().roster.len(), 2);

    // Legacy v1 key migration
    let mut legacy_mem = MemoryStorage::new();
    let legacy_json = r#"{
        "version": 1,
        "updatedAt": "2026-01-01T00:00:00Z",
        "session": null,
        "setupDraft": {
            "slots": [
                { "id": "slot-attacker-1", "team": "attacker", "name": "Old Attacker", "maxVit": 1500, "maxCh": 600, "baseVel": 10 },
                { "id": "slot-defender-1", "team": "defender", "name": "Old Defender", "maxVit": 1400, "maxCh": 500, "baseVel": 9 }
            ]
        }
    }"#;
    legacy_mem
        .set_item(LEGACY_COMBAT_STORAGE_KEY, legacy_json)
        .unwrap();
    let migrated = load_combat_session_from(Some(&mut legacy_mem));
    assert!(!migrated.recovered_from_corruption);
    assert_eq!(migrated.setup_draft.slots.len(), 2);
    assert_eq!(migrated.setup_draft.slots[0].name, "Old Attacker");
}

fn simple_action_draft(
    combatant_id: &str,
    name: &str,
    consumes_action: bool,
    consumes_nca: bool,
    is_anticipation: bool,
) -> CombatLogEntryDraft {
    CombatLogEntryDraft {
        round: None,
        combatant_id: combatant_id.to_string(),
        skill_key: name.to_lowercase(),
        skill_name: name.to_string(),
        tokens: None,
        ch_cost: 0,
        extra_ch_cost: 0,
        has_ch_cost: false,
        damage_taken: 0,
        heal_amount: None,
        cooldown_spec: CooldownSpec::default(),
        duration_spec: DurationSpec::default(),
        consumes_action,
        consumes_nca,
        is_anticipation,
        consumes_int_tool: false,
        is_flee_action: false,
    }
}

#[test]
fn duration_extraction_recognizes_spanish_pt_rounds_and_actions_patterns() {
    assert_eq!(
        extract_catalog_duration_spec(
            "El clon permanece en el campo hasta finalizar el próximo turno propio del usuario."
        ),
        DurationSpec {
            kind: DurationKind::RoundsPt,
            value: 1,
        }
    );
    assert_eq!(
        extract_catalog_duration_spec(
            "Deja terreno incendiado hasta finalizar el próximo segundo turno propio del usuario."
        ),
        DurationSpec {
            kind: DurationKind::RoundsPt,
            value: 2,
        }
    );
    assert_eq!(
        extract_catalog_duration_spec(
            "Se mantiene hasta la finalización del tercer turno propio."
        ),
        DurationSpec {
            kind: DurationKind::RoundsPt,
            value: 3,
        }
    );
    assert_eq!(
        extract_catalog_duration_spec(
            "Provoca una quemadura durante 5 acciones generales."
        ),
        DurationSpec {
            kind: DurationKind::Actions,
            value: 5,
        }
    );
    assert_eq!(
        extract_catalog_duration_spec("Permanece oculta durante 2 rondas."),
        DurationSpec {
            kind: DurationKind::RoundsPt,
            value: 2,
        }
    );
    assert_eq!(
        extract_catalog_duration_spec("Ataque directo sin duración adicional."),
        DurationSpec::default()
    );

    // Dual-mode technique (e.g. Fuyū Nōryoku): detects BOTH "5 acciones" (primary) and "1 PT" (alternate)
    let fuyu_specs = extract_catalog_duration_specs(
        "El usuario adquiere posición elevada durante 5 acciones. Una vez por combate la duración de la habilidad será hasta finalizar el próximo turno propio del usuario.",
    );
    assert_eq!(
        fuyu_specs,
        vec![
            DurationSpec {
                kind: DurationKind::Actions,
                value: 5,
            },
            DurationSpec {
                kind: DurationKind::RoundsPt,
                value: 1,
            },
        ]
    );
}

#[test]
fn action_duration_counts_only_non_anticipation_actions_and_triggers_post_effect_cd() {
    let mut state = CombatStateWithUndo {
        session: Some(make_session()),
        undo_stack: Vec::new(),
    };

    let post_cd = CooldownSpec {
        kind: CooldownKind::PostEffectRounds,
        interval_rounds: 2,
        max_uses_per_combat: None,
    };
    let burn_dur = DurationSpec {
        kind: DurationKind::Actions,
        value: 3,
    };

    // Sasuke (d1) applies a 3-action effect with 2R+ post-effect CD in R1
    let mut cast = simple_action_draft("d1", "Quemadura", true, false, false);
    cast.duration_spec = burn_dur;
    cast.cooldown_spec = post_cd;
    state = combat_reducer(state, CombatAction::AddLogEntry { entry: cast });

    // The casting entry itself does not decrement its own duration
    let snap0 = derive_combat_snapshot(state.session.as_ref().unwrap());
    assert_eq!(snap0.active_effects.len(), 1);
    assert_eq!(snap0.active_effects[0].remaining, 3);

    // Free defensive reaction -> ignored
    state = combat_reducer(
        state,
        CombatAction::AddLogEntry {
            entry: simple_action_draft("a1", "Evadir", false, false, false),
        },
    );
    // NCA action -> ignored
    state = combat_reducer(
        state,
        CombatAction::AddLogEntry {
            entry: simple_action_draft("a1", "Kibaku", false, true, false),
        },
    );
    // Anticipation -> spends 1 team action for attacker, but does NOT decrement duration
    state = combat_reducer(
        state,
        CombatAction::AddLogEntry {
            entry: simple_action_draft("a1", "Anticipación", true, false, true),
        },
    );

    let snap1 = derive_combat_snapshot(state.session.as_ref().unwrap());
    assert_eq!(snap1.attacker_team.actions_used, 1);
    assert_eq!(snap1.active_effects.len(), 1);
    assert_eq!(snap1.active_effects[0].remaining, 3);

    // 1st qualifying action (Naruto ACC) -> 2 remaining
    state = combat_reducer(
        state,
        CombatAction::AddLogEntry {
            entry: simple_action_draft("a1", "Kunai", true, false, false),
        },
    );
    let snap2 = derive_combat_snapshot(state.session.as_ref().unwrap());
    assert_eq!(snap2.active_effects[0].remaining, 2);

    // Advance to Round 2 (Sasuke PT -> Naruto PT -> R2)
    state = combat_reducer(state, CombatAction::PassTurn);
    state = combat_reducer(state, CombatAction::PassTurn);
    assert_eq!(state.session.as_ref().unwrap().round, 2);

    // 2nd qualifying action (Sasuke ACC in R2) -> 1 remaining
    state = combat_reducer(
        state,
        CombatAction::AddLogEntry {
            entry: simple_action_draft("d1", "Shuriken", true, false, false),
        },
    );
    let snap3 = derive_combat_snapshot(state.session.as_ref().unwrap());
    assert_eq!(snap3.active_effects[0].remaining, 1);

    // 3rd qualifying action (Naruto ACC in R2) -> effect expires in R2, triggering 2R+ CD -> available in R4
    state = combat_reducer(
        state,
        CombatAction::AddLogEntry {
            entry: simple_action_draft("a1", "Atacar", true, false, false),
        },
    );
    let snap4 = derive_combat_snapshot(state.session.as_ref().unwrap());
    assert!(snap4.active_effects.is_empty());
    let sasuke = snap4.combatants_by_id.get("d1").unwrap();
    assert_eq!(sasuke.active_cooldowns.len(), 1);
    assert!(!sasuke.active_cooldowns[0].is_sustained_active);
    assert_eq!(sasuke.active_cooldowns[0].ended_at_round, Some(2));
    assert_eq!(sasuke.active_cooldowns[0].available_at_round, Some(4));
}

#[test]
fn pt_duration_expires_on_exact_caster_pt_and_handles_early_clone_destruction_cd() {
    // Turn order: d1 (Sasuke, VEL 10) first, a1 (Naruto, VEL 8) second
    let mut state = CombatStateWithUndo {
        session: Some(make_session()),
        undo_stack: Vec::new(),
    };

    let clone_cd = CooldownSpec {
        kind: CooldownKind::PostEffectRounds,
        interval_rounds: 3,
        max_uses_per_combat: None,
    };

    // 1. Sasuke casts Clone in R1: 1 PT + 3R+ post-effect CD
    let mut sasuke_clone = simple_action_draft("d1", "Kage Bunshin", true, false, false);
    sasuke_clone.duration_spec = DurationSpec {
        kind: DurationKind::RoundsPt,
        value: 1,
    };
    sasuke_clone.cooldown_spec = clone_cd;
    state = combat_reducer(state, CombatAction::AddLogEntry { entry: sasuke_clone });

    // 2. Sasuke also casts Burned Terrain in R1: 2 PT (no CD) -> ends at Sasuke's R3 PT
    let mut terrain = simple_action_draft("d1", "Terreno Incendiado", true, false, false);
    terrain.duration_spec = DurationSpec {
        kind: DurationKind::RoundsPt,
        value: 2,
    };
    state = combat_reducer(state, CombatAction::AddLogEntry { entry: terrain });

    // 3. Naruto (2nd in turn order) casts Clone in R1: 1 PT + 3R+ post-effect CD
    let mut naruto_clone = simple_action_draft("a1", "Clon Naruto", true, false, false);
    naruto_clone.duration_spec = DurationSpec {
        kind: DurationKind::RoundsPt,
        value: 1,
    };
    naruto_clone.cooldown_spec = clone_cd;
    state = combat_reducer(state, CombatAction::AddLogEntry { entry: naruto_clone });

    // Test early destruction of Naruto's clone in R1 -> CD starts in R1, available in R4!
    let naruto_entry_id = state.session.as_ref().unwrap().entries[2].id.clone();
    let mut early_kill_state = combat_reducer(
        state.clone(),
        CombatAction::EndSustainedCooldown {
            entry_id: naruto_entry_id,
            token_id: None,
        },
    );
    let snap_early = derive_combat_snapshot(early_kill_state.session.as_ref().unwrap());
    assert!(snap_early.combatants_by_id["a1"].active_effects.is_empty());
    let naruto_cd = &snap_early.combatants_by_id["a1"].active_cooldowns[0];
    assert!(!naruto_cd.is_sustained_active);
    assert_eq!(naruto_cd.ended_at_round, Some(1));
    assert_eq!(naruto_cd.available_at_round, Some(4));

    // Persistence round-trip preserves duration_spec and ended_at_round
    let mut mem = MemoryStorage::new();
    let save_res = save_combat_session_to(
        early_kill_state.session.as_ref(),
        &create_default_setup_draft(),
        Some(&mut mem),
    );
    assert!(save_res.ok);
    let loaded = load_combat_session_from(Some(&mut mem));
    let loaded_session = loaded.session.unwrap();
    assert_eq!(
        loaded_session.entries[0].duration_spec,
        DurationSpec {
            kind: DurationKind::RoundsPt,
            value: 1,
        }
    );
    assert_eq!(loaded_session.entries[2].ended_at_round, Some(1));
    early_kill_state = combat_reducer(early_kill_state, CombatAction::Undo);
    assert_eq!(
        early_kill_state.session.as_ref().unwrap().entries[2].ended_at_round,
        None
    );

    // Continue normal flow: pass Sasuke R1 PT -> Naruto R1 turn -> pass Naruto R1 PT -> Round 2 (Sasuke turn)
    state = combat_reducer(state, CombatAction::PassTurn);
    state = combat_reducer(state, CombatAction::PassTurn);
    assert_eq!(state.session.as_ref().unwrap().round, 2);

    // At start of R2 (Sasuke's turn): Sasuke's clone is STILL active with expires_this_turn = true
    let snap_r2_sasuke = derive_combat_snapshot(state.session.as_ref().unwrap());
    let s_clone_ef = snap_r2_sasuke.combatants_by_id["d1"]
        .active_effects
        .iter()
        .find(|e| e.skill_name == "Kage Bunshin")
        .unwrap();
    assert!(s_clone_ef.expires_this_turn);
    assert_eq!(s_clone_ef.expires_at_round, Some(2));

    // Sasuke passes turn in R2 (still R2, now Naruto's turn!):
    // - Sasuke's clone MUST expire immediately and enter 3R+ CD -> available in R5!
    // - Sasuke's terrain (2 PT) MUST still be active until R3 PT!
    // - Naruto's clone MUST be active with expires_this_turn = true!
    state = combat_reducer(state, CombatAction::PassTurn);
    assert_eq!(state.session.as_ref().unwrap().round, 2);
    let snap_r2_naruto = derive_combat_snapshot(state.session.as_ref().unwrap());
    assert!(
        !snap_r2_naruto.combatants_by_id["d1"]
            .active_effects
            .iter()
            .any(|e| e.skill_name == "Kage Bunshin")
    );
    let s_cd = &snap_r2_naruto.combatants_by_id["d1"].active_cooldowns[0];
    assert!(!s_cd.is_sustained_active);
    assert_eq!(s_cd.ended_at_round, Some(2));
    assert_eq!(s_cd.available_at_round, Some(5));

    assert!(
        snap_r2_naruto.combatants_by_id["d1"]
            .active_effects
            .iter()
            .any(|e| e.skill_name == "Terreno Incendiado" && e.expires_at_round == Some(3))
    );
    let n_clone_ef = &snap_r2_naruto.combatants_by_id["a1"].active_effects[0];
    assert!(n_clone_ef.expires_this_turn);
    assert_eq!(n_clone_ef.expires_at_round, Some(2));

    // Naruto passes turn in R2 -> advances to Round 3 (Sasuke turn):
    // - Naruto's clone expires and enters 3R+ CD -> available in R5!
    // - Sasuke's terrain now has expires_this_turn = true in R3!
    state = combat_reducer(state, CombatAction::PassTurn);
    assert_eq!(state.session.as_ref().unwrap().round, 3);
    let snap_r3_sasuke = derive_combat_snapshot(state.session.as_ref().unwrap());
    assert!(snap_r3_sasuke.combatants_by_id["a1"].active_effects.is_empty());
    assert_eq!(
        snap_r3_sasuke.combatants_by_id["a1"].active_cooldowns[0].available_at_round,
        Some(5)
    );
    let terrain_ef = &snap_r3_sasuke.combatants_by_id["d1"].active_effects[0];
    assert_eq!(terrain_ef.skill_name, "Terreno Incendiado");
    assert!(terrain_ef.expires_this_turn);

    // Sasuke passes turn in R3 -> Terrain expires!
    state = combat_reducer(state, CombatAction::PassTurn);
    let snap_r3_naruto = derive_combat_snapshot(state.session.as_ref().unwrap());
    assert!(snap_r3_naruto.active_effects.is_empty());
}

#[test]
fn skill_suggestions_wait_for_minimum_three_characters() {
    let session = make_session();
    let snap = derive_combat_snapshot(&session);
    let sasuke = snap.combatants_by_id.get("d1").unwrap();

    // Queries shorter than 3 chars (ignoring leading prefix symbols) must return empty immediately
    assert!(search_skill_suggestions("", sasuke, None, AppLocale::Es, 8).is_empty());
    assert!(search_skill_suggestions("d", sasuke, None, AppLocale::Es, 8).is_empty());
    assert!(search_skill_suggestions("de", sasuke, None, AppLocale::Es, 8).is_empty());
    assert!(search_skill_suggestions("*de", sasuke, None, AppLocale::Es, 8).is_empty());

    // At 3+ chars, matching suggestions appear
    let hits = search_skill_suggestions("*def", sasuke, None, AppLocale::Es, 8);
    assert!(!hits.is_empty());
    assert!(hits.iter().any(|h| h.label.contains("Defender")));
}

#[test]
fn skill_suggestions_find_real_catalog_doton_even_with_punctuation_variants_or_partial_name() {
    use std::path::PathBuf;
    use nshrpg::catalog::{CatalogDataset, build_catalog_index};

    let json_path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("public/techniques.json");
    let raw = std::fs::read_to_string(&json_path).expect("read public/techniques.json");
    let dataset: CatalogDataset = serde_json::from_str(&raw).expect("parse catalog");
    let idx = build_catalog_index(dataset.techniques);

    let session = make_session();
    let snap = derive_combat_snapshot(&session);
    let fighter = snap.combatants_by_id.get("a1").unwrap();

    // Punctuation-free query matches "DOTON: DORO KUI ..."
    let doro = search_skill_suggestions("doton doro kui", fighter, Some(&idx), AppLocale::Es, 8);
    assert!(
        doro.first().is_some_and(|s| s.label.to_uppercase().contains("DORO KUI")),
        "Expected DORO KUI first, got {:?}",
        doro.iter().map(|s| &s.label).collect::<Vec<_>>()
    );

    // Romaji variant matches "DOTON DORYUUHEKI - PARED DE TIERRA"
    let doryu = search_skill_suggestions("doton doryuheki", fighter, Some(&idx), AppLocale::Es, 8);
    assert!(
        doryu.first().is_some_and(|s| s.label.to_uppercase().contains("DORYUUHEKI")),
        "Expected DORYUUHEKI first, got {:?}",
        doryu.iter().map(|s| &s.label).collect::<Vec<_>>()
    );

    // Misremembered second word ("doton chekuidan") still surfaces Doton suggestions instead of empty
    let partial = search_skill_suggestions("doton chekuidan", fighter, Some(&idx), AppLocale::Es, 8);
    assert!(!partial.is_empty(), "Expected partial Doton fallback suggestions");
    assert!(
        partial.iter().all(|s| s.label.to_uppercase().contains("DOTON")),
        "Expected Doton suggestions, got {:?}",
        partial.iter().map(|s| &s.label).collect::<Vec<_>>()
    );
}

#[test]
fn combat_setup_allows_selecting_any_defender_as_round_one_starter() {
    let mut setup = create_default_setup_draft();
    // Defender ("slot-defender-1") has lower VEL (3) than Attacker ("slot-attacker-1", VEL 9),
    // but when selected as initiator, Defender starts Round 1 first.
    setup.slots[0].base_vel = 9;
    setup.slots[1].base_vel = 3;
    let defender_id = setup.slots[1].id.clone();
    let attacker_id = setup.slots[0].id.clone();
    setup.first_turn_initiator_slot_id = Some(defender_id.clone());

    let state = combat_reducer(
        CombatStateWithUndo::default(),
        CombatAction::StartCombat { setup },
    );
    let session = state.session.expect("session started");
    assert_eq!(session.round_turn_order, vec![defender_id.clone(), attacker_id]);
    let snap = derive_combat_snapshot(&session);
    assert_eq!(snap.active_turn_combatant_id, defender_id);
}

#[test]
fn explicit_zero_one_ch_and_int_uses_always_count_even_in_libre_or_nca_while_empty_ch_does_not() {
    let session = make_session();
    let mut state = CombatStateWithUndo {
        session: Some(session),
        undo_stack: Vec::new(),
    };

    // 1. Entry with empty CH (has_ch_cost: false, e.g. Recibe daño / custom without CH) -> 0/1 CH stays 2/2
    let empty_ch = CombatLogEntryDraft {
        round: None,
        combatant_id: "a1".to_string(),
        skill_key: "essential:take-damage".to_string(),
        skill_name: "Recibe daño".to_string(),
        tokens: None,
        ch_cost: 0,
        extra_ch_cost: 0,
        has_ch_cost: false,
        damage_taken: 100,
        heal_amount: None,
        cooldown_spec: CooldownSpec::default(),
        duration_spec: DurationSpec::default(),
        consumes_action: false,
        consumes_nca: false,
        is_anticipation: false,
        consumes_int_tool: false,
        is_flee_action: false,
    };
    state = combat_reducer(state, CombatAction::AddLogEntry { entry: empty_ch });
    let snap1 = derive_combat_snapshot(state.session.as_ref().unwrap());
    assert_eq!(snap1.combatants_by_id["a1"].zero_one_ch_used, 0);
    assert_eq!(snap1.combatants_by_id["a1"].zero_one_ch_remaining, 2);

    // 2. Explicit 0 CH in Libre mode (e.g. Defender / Bloqueo or manual "0" CH) -> MUST count as 1/2!
    let libre_zero_ch = CombatLogEntryDraft {
        round: None,
        combatant_id: "a1".to_string(),
        skill_key: "essential:defend".to_string(),
        skill_name: "Defender / Bloqueo".to_string(),
        tokens: None,
        ch_cost: 0,
        extra_ch_cost: 0,
        has_ch_cost: true,
        damage_taken: 0,
        heal_amount: None,
        cooldown_spec: CooldownSpec::default(),
        duration_spec: DurationSpec::default(),
        consumes_action: false,
        consumes_nca: false,
        is_anticipation: false,
        consumes_int_tool: false,
        is_flee_action: false,
    };
    state = combat_reducer(state, CombatAction::AddLogEntry { entry: libre_zero_ch });
    let snap2 = derive_combat_snapshot(state.session.as_ref().unwrap());
    assert_eq!(snap2.attacker_team.actions_used, 0);
    assert_eq!(snap2.combatants_by_id["a1"].zero_one_ch_used, 1);
    assert_eq!(snap2.combatants_by_id["a1"].zero_one_ch_remaining, 1);

    // 3. 1 CH + INT tool in Libre/NCA mode (e.g. Kibaku Fūda) -> MUST count BOTH 0/1 CH (2/2) AND INT (3/4)!
    let nca_one_ch_int = CombatLogEntryDraft {
        round: None,
        combatant_id: "a1".to_string(),
        skill_key: "tool-kibaku-fuuda".to_string(),
        skill_name: "Kibaku Fūda".to_string(),
        tokens: None,
        ch_cost: 1,
        extra_ch_cost: 0,
        has_ch_cost: true,
        damage_taken: 0,
        heal_amount: None,
        cooldown_spec: CooldownSpec::default(),
        duration_spec: DurationSpec::default(),
        consumes_action: false,
        consumes_nca: true,
        is_anticipation: false,
        consumes_int_tool: true,
        is_flee_action: false,
    };
    state = combat_reducer(state, CombatAction::AddLogEntry { entry: nca_one_ch_int });
    let snap3 = derive_combat_snapshot(state.session.as_ref().unwrap());
    assert_eq!(snap3.attacker_team.actions_used, 0);
    assert_eq!(snap3.combatants_by_id["a1"].zero_one_ch_used, 2);
    assert_eq!(snap3.combatants_by_id["a1"].zero_one_ch_remaining, 0);
    assert_eq!(snap3.combatants_by_id["a1"].int_tool_uses_used, 1);
    assert_eq!(snap3.combatants_by_id["a1"].int_tool_uses_remaining, 3);
    assert_eq!(snap3.combatants_by_id["a1"].nca_used, 1);

    // 4. Storage round-trip preserves explicit has_ch_cost: true on 0 CH entries
    let mut mem = MemoryStorage::new();
    let draft_setup = create_default_setup_draft();
    save_combat_session_to(state.session.as_ref(), &draft_setup, Some(&mut mem));
    let loaded = load_combat_session_from(Some(&mut mem));
    let loaded_sess = loaded.session.expect("loaded session");
    assert!(!loaded_sess.entries[0].has_ch_cost);
    assert!(loaded_sess.entries[1].has_ch_cost);
    assert!(loaded_sess.entries[2].has_ch_cost);
    let snap_loaded = derive_combat_snapshot(&loaded_sess);
    assert_eq!(snap_loaded.combatants_by_id["a1"].zero_one_ch_used, 2);
    assert_eq!(snap_loaded.combatants_by_id["a1"].int_tool_uses_used, 1);

    // 5. Mid-combat INT uses max adjustment updates remaining and supports Undo
    state = combat_reducer(
        state,
        CombatAction::UpdateCombatantIntUsesMax {
            combatant_id: "a1".to_string(),
            int_tool_uses_max: 6,
        },
    );
    let snap_inc = derive_combat_snapshot(state.session.as_ref().unwrap());
    assert_eq!(snap_inc.combatants_by_id["a1"].roster.int_tool_uses_max, 6);
    assert_eq!(snap_inc.combatants_by_id["a1"].int_tool_uses_remaining, 5);

    state = combat_reducer(state, CombatAction::Undo);
    let snap_undo = derive_combat_snapshot(state.session.as_ref().unwrap());
    assert_eq!(snap_undo.combatants_by_id["a1"].roster.int_tool_uses_max, 4);
    assert_eq!(snap_undo.combatants_by_id["a1"].int_tool_uses_remaining, 3);
}
