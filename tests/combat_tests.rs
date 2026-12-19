use nshrpg::combat::constants::{COMBAT_STORAGE_KEY, LEGACY_COMBAT_STORAGE_KEY};
use nshrpg::combat::engine::{
    CombatAction, CombatLogEntryDraft, ESSENTIAL_ACTIONS, EssentialActionKey, combat_reducer,
    compute_turn_order_from_roster, derive_combat_snapshot, evaluate_cooldown_status,
    extract_catalog_cooldown_presets, infer_from_essential_action,
};
use nshrpg::combat::storage::{
    create_default_setup_draft, load_combat_session_from, save_combat_session_to,
};
use nshrpg::combat::types::{
    CombatLogToken, CombatSessionState, CombatStateWithUndo, CombatTokenKind, CombatantRosterEntry,
    CooldownKind, CooldownSpec, TeamId,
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
            cooldown_spec: chidori_cd,
            ended_at_round: None,
            consumes_action: true,
            consumes_nca: true,
            consumes_int_tool: false,
            is_flee_action: false,
        }]),
        ch_cost: 150,
        extra_ch_cost: 0,
        damage_taken: 0,
        heal_amount: None,
        cooldown_spec: chidori_cd,
        consumes_action: true,
        consumes_nca: true,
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
        damage_taken: 300,
        heal_amount: None,
        cooldown_spec: CooldownSpec::default(),
        consumes_action: false,
        consumes_nca: false,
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
        damage_taken: 0,
        heal_amount: Some(500),
        cooldown_spec: CooldownSpec::default(),
        consumes_action: false,
        consumes_nca: false,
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
