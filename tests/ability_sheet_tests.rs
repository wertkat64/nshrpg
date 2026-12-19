use nshrpg::ability_sheet::{
    ALL_TABS_FILTER_ID, AbilityBlock, AbilityLine, AbilitySheetData, AbilityTab, ActiveSheetConfig,
    HABBO_MAX_CHAT_CHARS, QuickHeaderLine, WeaponBaseValues, clear_ability_sheet_data_in,
    ensure_character_in_combat_setup, filter_abilities, find_matching_sheet_character,
    load_ability_sheet_data_from, load_active_sheet_config_from, parse_ability_sheet_json,
    render_all_abilities, render_quick_header_lines, resolve_sheet_stats,
    save_ability_sheet_data_to, save_active_sheet_config_to, sheet_character_draft,
    split_line_for_habbo,
};
use nshrpg::combat::create_default_setup_draft;
use nshrpg::rules::{Character, CharacterProfile, StatKey, StatsMap};
use nshrpg::storage_util::{MemoryStorage, StorageLike};

fn make_character(id: &str, name: &str, nin: f64) -> Character {
    let mut stats = StatsMap::initial();
    stats.set(StatKey::NIN, nin);
    stats.set(StatKey::ESTAMINA, 4.0);
    Character {
        id: id.to_string(),
        profile: CharacterProfile {
            name: name.to_string(),
            village: "Konohagakure".to_string(),
            ninja_rank: "Jounin".to_string(),
            specialty: "Suiton".to_string(),
            ..CharacterProfile::default()
        },
        stats,
        techniques: Vec::new(),
        created_at: "2026-01-01T00:00:00.000Z".to_string(),
        updated_at: "2026-01-01T00:00:00.000Z".to_string(),
    }
}

fn sample_sheet() -> AbilitySheetData {
    let mut stats = StatsMap::initial();
    stats.set(StatKey::NIN, 5.0);
    stats.set(StatKey::TAI, 0.5);
    stats.set(StatKey::GEN, 4.5);
    stats.set(StatKey::FUE, 5.0);
    stats.set(StatKey::INT, 5.0);
    stats.set(StatKey::AGI, 4.5);
    stats.set(StatKey::ESTAMINA, 5.0);
    stats.set(StatKey::SM, 5.0);

    AbilitySheetData {
        version: 1,
        profile_name: "Shinobi Prueba".to_string(),
        village: "Konohagakure".to_string(),
        ninja_rank: "Jounin".to_string(),
        specialty: "Suiton · Genjutsu · Fuuinjutsu".to_string(),
        vit_bonus: 250,
        ch_bonus: 25,
        armor_res_bonus: 5,
        default_stats: stats,
        default_weapons: WeaponBaseValues {
            shuriken: 290.0,
            kunai: 300.0,
            senbon: 285.0,
            fuuma_shuriken: 360.0,
            weapon: 375.0,
        },
        quick_header_lines: vec![
            QuickHeaderLine {
                id: "hdr-equip".to_string(),
                label: "Equipo".to_string(),
                template: "*Armas *Armadura Ligera".to_string(),
            },
            QuickHeaderLine {
                id: "hdr-stats".to_string(),
                label: "Stats combate".to_string(),
                template:
                    "[{{VIT}} VIT, {{CH}} CH, {{VEL}} VEL, {{RES_WITH_ARMOR}} RES, {{PER}} PER, {{REF}} REF]"
                        .to_string(),
            },
        ],
        tabs: vec![
            AbilityTab {
                id: "offensive".to_string(),
                label: "Ofensivos".to_string(),
            },
            AbilityTab {
                id: "defensive".to_string(),
                label: "Defensivos".to_string(),
            },
            AbilityTab {
                id: "special".to_string(),
                label: "Especiales".to_string(),
            },
        ],
        abilities: vec![
            AbilityBlock {
                id: "offensive-cadenas-prueba".to_string(),
                tab_id: "offensive".to_string(),
                section: "FUUINJUTSU".to_string(),
                title: "Cadenas de Sellado".to_string(),
                sm: "NRS".to_string(),
                classification: "FUUIN".to_string(),
                rank: "A".to_string(),
                notes: vec!["Ignora reducciones de masa hasta rango A.".to_string()],
                lines: vec![
                    AbilityLine {
                        id: "offensive-cadenas-prueba-l1".to_string(),
                        is_primary: true,
                        ch: "[50 CH]".to_string(),
                        cd: "[1 uso cada 3R]".to_string(),
                        template: "*Cadenas de Sellado [50 CH] [Alc. 7, A1. Persec.] [Requiere DEF. Todos los Ángulos] (3A Paralizado. Ignora reducciones de masa hasta Rango A. 3 REF)".to_string(),
                    },
                ],
            },
            AbilityBlock {
                id: "offensive-ilusion-mental".to_string(),
                tab_id: "offensive".to_string(),
                section: "GENJUTSU".to_string(),
                title: "Ilusión Mental".to_string(),
                sm: "NRS".to_string(),
                classification: "GEN Visual".to_string(),
                rank: "B".to_string(),
                notes: vec!["Si Autolesión: recupero 50% CH.".to_string()],
                lines: vec![AbilityLine {
                    id: "offensive-ilusion-mental-l1".to_string(),
                    is_primary: true,
                    ch: "[35 CH]".to_string(),
                    cd: "[1 uso cada 2R]".to_string(),
                    template:
                        "*Ilusión Mental [35 CH] [Alc. 4] (-{{GEN * 1.4}} daño mental. 3 PER)"
                            .to_string(),
                }],
            },
            AbilityBlock {
                id: "defensive-autolesion".to_string(),
                tab_id: "defensive".to_string(),
                section: "COMANDOS".to_string(),
                title: "Autolesión".to_string(),
                sm: "NRS".to_string(),
                classification: "-".to_string(),
                rank: "D".to_string(),
                notes: Vec::new(),
                lines: vec![AbilityLine {
                    id: "defensive-autolesion-l1".to_string(),
                    is_primary: true,
                    ch: "[0 CH]".to_string(),
                    cd: String::new(),
                    template:
                        "*Autolesión [B] [0 CH] [Pro.] (Anulo Genjutsu y pierdo {{round(VIT * 0.25)}} VIT)"
                            .to_string(),
                }],
            },
            AbilityBlock {
                id: "special-tecnica-estrella".to_string(),
                tab_id: "special".to_string(),
                section: "ESPECIAL".to_string(),
                title: "Esfera Espiral".to_string(),
                sm: "NRS".to_string(),
                classification: "NIN".to_string(),
                rank: "S".to_string(),
                notes: vec!["Si cae el objetivo, queda desintegrado.".to_string()],
                lines: vec![
                    AbilityLine {
                        id: "special-tecnica-estrella-l1".to_string(),
                        is_primary: true,
                        ch: "[55 CH]".to_string(),
                        cd: "[1 uso cada 4R]".to_string(),
                        template:
                            "*Esfera Espiral [55 CH] [Alc. 1 o Alc. 6] (-{{round(NIN * 2.15)}} y HEM 15% por 4A. 4 REF)"
                                .to_string(),
                    },
                    AbilityLine {
                        id: "special-tecnica-estrella-l2".to_string(),
                        is_primary: false,
                        ch: String::new(),
                        cd: String::new(),
                        template: "(3A Desorientado y 4 casillas atrás. Derribado)".to_string(),
                    },
                ],
            },
        ],
    }
}

#[test]
fn sheet_json_parsing_validation_and_storage_roundtrip() {
    let sheet = sample_sheet();
    let json = serde_json::to_string(&sheet).unwrap();

    let parsed = parse_ability_sheet_json(&json).expect("valid JSON should parse");
    assert_eq!(parsed, sheet);

    // Reject invalid payloads cleanly
    assert!(parse_ability_sheet_json("").is_err());
    assert!(parse_ability_sheet_json("{bad json").is_err());
    assert!(parse_ability_sheet_json(r#"{"version": 99}"#).is_err());

    let mut invalid_empty = sheet.clone();
    invalid_empty.abilities.clear();
    assert!(parse_ability_sheet_json(&serde_json::to_string(&invalid_empty).unwrap()).is_err());

    // Persistence roundtrip + clear
    let mut mem = MemoryStorage::new();
    assert!(load_ability_sheet_data_from(Some(&mem)).is_none());
    assert!(save_ability_sheet_data_to(&sheet, Some(&mut mem)));
    assert_eq!(load_ability_sheet_data_from(Some(&mem)), Some(sheet));
    assert!(clear_ability_sheet_data_in(Some(&mut mem)));
    assert!(load_ability_sheet_data_from(Some(&mem)).is_none());
}

#[test]
fn rendered_bubbles_never_exceed_habbo_limit_and_evaluate_formulas() {
    let sheet = sample_sheet();

    let quick = render_quick_header_lines(&sheet, sheet.default_stats);
    assert_eq!(quick.len(), 2);
    assert_eq!(quick[0].text, "*Armas *Armadura Ligera");
    assert_eq!(
        quick[1].text,
        "[2500 VIT, 775 CH, 9 VEL, 30 RES, 3 PER, 3 REF]"
    );
    assert!(quick.iter().all(|q| q.text.chars().count() <= HABBO_MAX_CHAT_CHARS));

    let rendered = render_all_abilities(&sheet, sheet.default_stats);
    for block in &rendered {
        for ln in &block.lines {
            assert!(!ln.text.contains("{{") && !ln.text.contains("}}"));
            assert!(
                ln.text.chars().count() <= HABBO_MAX_CHAT_CHARS,
                "line {} exceeded Habbo limit: {}",
                ln.id,
                ln.text
            );
        }
    }

    let find_line = |block_id: &str, idx: usize| -> &str {
        rendered
            .iter()
            .find(|b| b.id == block_id)
            .unwrap()
            .lines[idx]
            .text
            .as_str()
    };

    assert_eq!(
        find_line("offensive-ilusion-mental", 0),
        "*Ilusión Mental [35 CH] [Alc. 4] (-630 daño mental. 3 PER)"
    );
    assert_eq!(
        find_line("defensive-autolesion", 0),
        "*Autolesión [B] [0 CH] [Pro.] (Anulo Genjutsu y pierdo 625 VIT)"
    );
    assert_eq!(
        find_line("special-tecnica-estrella", 0),
        "*Esfera Espiral [55 CH] [Alc. 1 o Alc. 6] (-1075 y HEM 15% por 4A. 4 REF)"
    );
    assert_eq!(
        find_line("offensive-cadenas-prueba", 0),
        "*Cadenas de Sellado [50 CH] [Alc. 7, A1. Persec.] [Requiere DEF. Todos los Ángulos] (3A Paralizado)"
    );
    assert_eq!(
        find_line("offensive-cadenas-prueba", 1),
        "(Ignora reducciones de masa hasta Rango A. 3 REF)"
    );

    // Dynamic recalculation when stats change
    let mut custom_stats = sheet.default_stats;
    custom_stats.set(StatKey::NIN, 4.0);
    custom_stats.set(StatKey::GEN, 5.0);
    let recalc = render_all_abilities(&sheet, custom_stats);
    assert_eq!(
        recalc.iter().find(|b| b.id == "offensive-ilusion-mental").unwrap().lines[0].text,
        "*Ilusión Mental [35 CH] [Alc. 4] (-700 daño mental. 3 PER)"
    );
    assert_eq!(
        recalc.iter().find(|b| b.id == "special-tecnica-estrella").unwrap().lines[0].text,
        "*Esfera Espiral [55 CH] [Alc. 1 o Alc. 6] (-860 y HEM 15% por 4A. 4 REF)"
    );
}

#[test]
fn habbo_splitter_preserves_brackets_abbreviations_and_parentheses() {
    let sample = "*Cadenas de Sellado [50 CH] [Alc. 7, A1. Persec.] [Requiere DEF. Todos los Ángulos] (3A Paralizado. Ignora reducciones de masa hasta Rango A. 3 REF)";
    let parts = split_line_for_habbo(sample, HABBO_MAX_CHAT_CHARS);
    assert_eq!(parts.len(), 2);
    assert_eq!(
        parts[0],
        "*Cadenas de Sellado [50 CH] [Alc. 7, A1. Persec.] [Requiere DEF. Todos los Ángulos] (3A Paralizado)"
    );
    assert_eq!(
        parts[1],
        "(Ignora reducciones de masa hasta Rango A. 3 REF)"
    );
    assert!(parts.iter().all(|p| p.chars().count() <= HABBO_MAX_CHAT_CHARS));

    // Must not split right after "Alc."
    let alc_sample = "(Puedo repetir la hab. si es reaccionada mediante DEF. interna o evasión y te encuentras en mi Alc. 3. Puedo desplazarme para la repetición)";
    let alc_parts = split_line_for_habbo(alc_sample, HABBO_MAX_CHAT_CHARS);
    assert_eq!(alc_parts.len(), 2);
    assert!(!alc_parts[0].ends_with("Alc.)"));
    assert!(alc_parts[1].contains("Alc. 3."));
}

#[test]
fn search_filters_across_accents_multi_terms_and_cross_tab_fallback() {
    let sheet = sample_sheet();
    let rendered = render_all_abilities(&sheet, sheet.default_stats);

    // Accent-insensitive search
    let (hits, fallback) = filter_abilities(&rendered, "ilusion mental", ALL_TABS_FILTER_ID);
    assert!(!fallback);
    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0].id, "offensive-ilusion-mental");

    // Cross-tab fallback when current tab has 0 hits
    let (hits, fallback) = filter_abilities(&rendered, "espiral", "offensive");
    assert!(fallback);
    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0].id, "special-tecnica-estrella");
}

#[test]
fn profile_resolution_config_persistence_and_combat_auto_integration_work_cleanly() {
    let sheet = sample_sheet();
    let draft = sheet_character_draft(&sheet);
    assert_eq!(draft.profile.name, "Shinobi Prueba");
    assert_eq!(draft.profile.village, "Konohagakure");
    assert_eq!(draft.profile.ninja_rank, "Jounin");
    assert_eq!(draft.profile.vit_bonus, 250);
    assert_eq!(draft.profile.ch_bonus, 25);
    assert_eq!(draft.stats.NIN, 5.0);
    assert_eq!(draft.stats.GEN, 4.5);
    assert_eq!(draft.stats.AGI, 4.5);
    assert_eq!(draft.techniques.len(), 3); // Skips COMANDOS

    let hero = Character {
        id: "char-hero".to_string(),
        profile: draft.profile,
        stats: draft.stats,
        techniques: draft.techniques,
        created_at: "2026-01-01T00:00:00.000Z".to_string(),
        updated_at: "2026-01-01T00:00:00.000Z".to_string(),
    };
    let other = make_character("char-other", "Hatake Kakashi", 3.5);

    assert!(find_matching_sheet_character(&sheet, std::slice::from_ref(&other), None).is_none());
    let roster = [other.clone(), hero.clone()];
    assert_eq!(
        find_matching_sheet_character(&sheet, &roster, None).unwrap().id,
        hero.id
    );

    // Auto-resolve stats by matching profile name vs explicit override vs fallback
    let (stats, name, linked) = resolve_sheet_stats(&sheet, &roster, None);
    assert!(linked);
    assert_eq!(name, "Shinobi Prueba");
    assert_eq!(stats.NIN, 5.0);

    let (stats2, name2, linked2) = resolve_sheet_stats(&sheet, &roster, Some("char-other"));
    assert!(linked2);
    assert_eq!(name2, "Hatake Kakashi");
    assert_eq!(stats2.NIN, 3.5);

    let (stats3, name3, linked3) =
        resolve_sheet_stats(&sheet, std::slice::from_ref(&other), None);
    assert!(!linked3);
    assert_eq!(name3, "Shinobi Prueba");
    assert_eq!(stats3.NIN, 5.0);

    // Combat integration populates Attacker 1 with passive bonuses and is idempotent
    let mut setup = create_default_setup_draft();
    assert!(ensure_character_in_combat_setup(&mut setup, &hero, &sheet));
    assert_eq!(setup.slots[0].source_character_id.as_deref(), Some("char-hero"));
    assert_eq!(setup.slots[0].name, "Shinobi Prueba");
    assert_eq!(setup.slots[0].max_vit, 2500);
    assert_eq!(setup.slots[0].max_ch, 775);
    assert_eq!(setup.slots[0].base_vel, 9);
    assert_eq!(setup.slots[0].int_tool_uses_max, 5);
    assert!(!ensure_character_in_combat_setup(&mut setup, &hero, &sheet));

    // ActiveSheetConfig storage roundtrip & corruption recovery
    let mut mem = MemoryStorage::new();
    let active = ActiveSheetConfig {
        enabled: true,
        panel_open: true,
        profile_character_id: Some("char-hero".to_string()),
    };
    assert!(save_active_sheet_config_to(&active, Some(&mut mem)));
    assert_eq!(load_active_sheet_config_from(Some(&mem)), active);

    mem.set_item("nshrpg.ability_sheet.v1", "{bad json").unwrap();
    assert_eq!(
        load_active_sheet_config_from(Some(&mem)),
        ActiveSheetConfig::default()
    );
}
