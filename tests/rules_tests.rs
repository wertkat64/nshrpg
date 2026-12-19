use std::path::PathBuf;

use nshrpg::i18n::{AppLocale, get_markdown_labels};
use nshrpg::rules::{
    CatalogTechniqueRef, CharacterDraft, CharacterProfile, CharacterTechnique, CustomTechnique,
    FormulaErrorCode, FormulaEvaluationResult, MarkdownError, MarkdownWarning,
    MAX_MARKDOWN_LENGTH, MIN_STAT_VALUE, RankCode, STAT_KEYS, StatKey, StatsMap,
    TechniqueCategory, TechniqueEffectType, TechniqueRank, ValidationIssue,
    calculate_character_stats, clamp_half_points, evaluate_technique_formula, format_stat_value,
    format_total_points, from_half_points, is_valid_stat_value, parse_character_markdown,
    resolve_rank, character_to_markdown, step_stat_value, to_half_points,
};

fn stats_with(entries: &[(StatKey, f64)]) -> StatsMap {
    let mut stats = StatsMap::initial();
    for &(k, v) in entries {
        stats.set(k, v);
    }
    stats
}

#[test]
fn half_points_conversion_clamping_and_formatting() {
    assert_eq!(to_half_points(0.5), 1);
    assert_eq!(to_half_points(2.5), 5);
    assert_eq!(to_half_points(5.0), 10);

    assert_eq!(from_half_points(1), 0.5);
    assert_eq!(from_half_points(7), 3.5);
    assert_eq!(from_half_points(10), 5.0);

    assert_eq!(clamp_half_points(-5), 1);
    assert_eq!(clamp_half_points(0), 1);
    assert_eq!(clamp_half_points(15), 10);

    assert!(is_valid_stat_value(0.5));
    assert!(is_valid_stat_value(3.5));
    assert!(is_valid_stat_value(5.0));
    assert!(!is_valid_stat_value(0.0));
    assert!(!is_valid_stat_value(0.25));
    assert!(!is_valid_stat_value(5.5));
    assert!(!is_valid_stat_value(f64::NAN));

    assert_eq!(step_stat_value(1.0, 1), 1.5);
    assert_eq!(step_stat_value(0.5, -1), 0.5);
    assert_eq!(step_stat_value(5.0, 1), 5.0);

    assert_eq!(format_stat_value(3.0), "3.0");
    assert_eq!(format_stat_value(3.5), "3.5");
    assert_eq!(format_total_points(10.0), "10");
    assert_eq!(format_total_points(10.5), "10.5");
}

#[test]
fn rank_resolution_boundaries_caps_and_derived_attributes() {
    assert_eq!(resolve_rank(to_half_points(14.5)).code, RankCode::Incomplete);
    assert_eq!(resolve_rank(to_half_points(15.0)).code, RankCode::D);
    assert_eq!(resolve_rank(to_half_points(15.5)).code, RankCode::D);
    assert_eq!(resolve_rank(to_half_points(16.0)).code, RankCode::C);
    assert_eq!(resolve_rank(to_half_points(19.5)).code, RankCode::C);
    assert_eq!(resolve_rank(to_half_points(20.0)).code, RankCode::B);
    assert_eq!(resolve_rank(to_half_points(25.5)).code, RankCode::B);
    assert_eq!(resolve_rank(to_half_points(26.0)).code, RankCode::A);
    assert_eq!(resolve_rank(to_half_points(30.5)).code, RankCode::A);
    assert_eq!(resolve_rank(to_half_points(31.0)).code, RankCode::S);
    assert_eq!(resolve_rank(to_half_points(35.5)).code, RankCode::S);
    assert_eq!(resolve_rank(to_half_points(36.0)).code, RankCode::OverLimit);

    // Under Rank B cap violation (stat >= 4.5 while in Rank D at total 15.5)
    let over_cap = stats_with(&[
        (StatKey::NIN, 4.5),
        (StatKey::TAI, 2.0),
        (StatKey::GEN, 1.5),
        (StatKey::INT, 1.5),
        (StatKey::FUE, 1.5),
        (StatKey::AGI, 1.5),
        (StatKey::SM, 1.5),
        (StatKey::ESTAMINA, 1.5),
    ]);
    let calc = calculate_character_stats(over_cap);
    assert!(!calc.is_valid);
    assert_eq!(calc.rank.code, RankCode::D);
    assert!(
        calc.issues
            .iter()
            .any(|v| matches!(v, ValidationIssue::CapUnderRankB { stat_keys } if stat_keys.contains(&StatKey::NIN)))
    );

    // Valid Rank S character with SM = 5.0 grants one-handed seals
    let s_rank = stats_with(&[
        (StatKey::NIN, 5.0),
        (StatKey::TAI, 4.0),
        (StatKey::GEN, 4.0),
        (StatKey::INT, 4.5),
        (StatKey::FUE, 4.0),
        (StatKey::AGI, 4.5),
        (StatKey::SM, 5.0),
        (StatKey::ESTAMINA, 4.0),
    ]);
    let s_calc = calculate_character_stats(s_rank);
    assert!(s_calc.is_valid, "Expected valid S rank, got {:?}", s_calc.issues);
    assert_eq!(s_calc.rank.code, RankCode::S);
    assert!(s_calc.special_effects.one_handed_seals);
    assert_eq!(s_calc.special_effects.supplementary_items, 4);
    assert!(s_calc.derived.vit > 0);
    assert!(s_calc.derived.ch > 0);
    assert!(s_calc.derived.speed > 0);

    // Over max limit (> 35.0 points)
    let mut maxed = StatsMap::initial();
    for key in STAT_KEYS {
        maxed.set(key, 5.0);
    }
    let maxed_calc = calculate_character_stats(maxed);
    assert!(!maxed_calc.is_valid);
    assert_eq!(maxed_calc.rank.code, RankCode::OverLimit);
    assert!(
        maxed_calc
            .issues
            .iter()
            .any(|i| matches!(i, ValidationIssue::TotalAboveMax { .. }))
    );
}

#[test]
fn formula_evaluator_handles_stats_commas_and_errors() {
    let stats = stats_with(&[
        (StatKey::NIN, 4.0),
        (StatKey::TAI, 2.5),
        (StatKey::FUE, 3.0),
        (StatKey::ESTAMINA, 3.5),
        (StatKey::SM, 2.0),
    ]);

    // NSHRPG multiplies each STAT by 100 in formulas (NIN=4.0 -> 400, FUE=3.0 -> 300)
    match evaluate_technique_formula("NIN + FUE", stats) {
        FormulaEvaluationResult::Ok {
            value,
            formatted_value,
        } => {
            assert_eq!(value, 700.0);
            assert_eq!(formatted_value, "700");
        }
        other => panic!("Expected Ok, got {other:?}"),
    }

    // Decimal comma + ESTAMINA + SM
    match evaluate_technique_formula("1,5 * TAI + SM", stats) {
        FormulaEvaluationResult::Ok { value, .. } => {
            assert_eq!(value, 1.5 * 250.0 + 200.0);
        }
        other => panic!("Expected Ok, got {other:?}"),
    }

    assert_eq!(
        evaluate_technique_formula("", stats),
        FormulaEvaluationResult::Empty
    );

    match evaluate_technique_formula("NIN / 0", stats) {
        FormulaEvaluationResult::Error { error_code, .. } => {
            assert_eq!(error_code, FormulaErrorCode::DivisionByZero);
        }
        other => panic!("Expected DivisionByZero, got {other:?}"),
    }

    match evaluate_technique_formula("UNKNOWN_STAT * 10", stats) {
        FormulaEvaluationResult::Error { error_code, .. } => {
            assert_eq!(error_code, FormulaErrorCode::UnknownStat);
        }
        other => panic!("Expected UnknownStat, got {other:?}"),
    }

    let deep = format!("{}1{}", "(".repeat(25), ")".repeat(25));
    match evaluate_technique_formula(&deep, stats) {
        FormulaEvaluationResult::Error { error_code, .. } => {
            assert_eq!(error_code, FormulaErrorCode::MaxDepthExceeded);
        }
        other => panic!("Expected MaxDepthExceeded, got {other:?}"),
    }
}

#[test]
fn markdown_roundtrip_es_and_en_and_shino_fixture() {
    let draft = CharacterDraft {
        id: None,
        profile: CharacterProfile {
            name: "Kakashi Hatake".to_string(),
            village: "Konohagakure".to_string(),
            ninja_rank: "Jounin".to_string(),
            specialty: "Ninjutsu".to_string(),
            ..CharacterProfile::default()
        },
        stats: stats_with(&[
            (StatKey::NIN, 4.5),
            (StatKey::TAI, 4.0),
            (StatKey::GEN, 3.0),
            (StatKey::INT, 4.5),
            (StatKey::FUE, 3.0),
            (StatKey::AGI, 4.0),
            (StatKey::SM, 3.0),
            (StatKey::ESTAMINA, 3.0),
        ]),
        techniques: vec![
            CharacterTechnique::Custom(CustomTechnique {
                id: "tech-1".to_string(),
                name: "Raikiri".to_string(),
                category: TechniqueCategory::Ninjutsu,
                rank: TechniqueRank::S,
                chakra_cost: "200 CH".to_string(),
                effect_type: TechniqueEffectType::Damage,
                formula: "NIN * 1.5".to_string(),
                description: "Lightning blade strike".to_string(),
            }),
            CharacterTechnique::Catalog(CatalogTechniqueRef {
                id: "tech-2".to_string(),
                catalog_id: "konoha-suiton-1".to_string(),
                cached_name: "Suiton Test".to_string(),
            }),
        ],
    };

    for locale in [AppLocale::Es, AppLocale::En] {
        let labels = get_markdown_labels(locale);
        let md = character_to_markdown(&draft, &labels, None);
        let parsed = parse_character_markdown(&md, None);
        assert!(
            parsed.ok,
            "Failed parsing serialized {locale:?} markdown: {:?}",
            parsed.errors
        );
        let roundtrip = parsed.draft;
        assert_eq!(roundtrip.profile.name, "Kakashi Hatake");
        assert_eq!(roundtrip.profile.village, "Konohagakure");
        assert_eq!(roundtrip.profile.ninja_rank, "Jounin");
        assert_eq!(roundtrip.profile.specialty, "Ninjutsu");
        assert_eq!(roundtrip.stats, draft.stats);
        assert_eq!(roundtrip.techniques.len(), 2);
    }

    // Minimal shino.md fixture should import with missing-stat warnings defaulted to MIN_STAT_VALUE
    let shino_path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/shino.md");
    let shino_md = std::fs::read_to_string(&shino_path).expect("read shino.md");
    let parsed_shino = parse_character_markdown(&shino_md, None);
    assert!(parsed_shino.ok);
    assert_eq!(parsed_shino.draft.profile.name, "Shino Aburame");
    assert_eq!(parsed_shino.draft.stats.get(StatKey::INT), 4.0);
    assert_eq!(parsed_shino.draft.stats.get(StatKey::NIN), MIN_STAT_VALUE);
    assert!(
        parsed_shino
            .warnings
            .iter()
            .any(|w| matches!(w, MarkdownWarning::StatsMissing { stat_keys } if stat_keys.contains(&StatKey::NIN)))
    );

    // Oversized input rejected
    let huge = "a".repeat(MAX_MARKDOWN_LENGTH + 10);
    let parsed_huge = parse_character_markdown(&huge, None);
    assert!(!parsed_huge.ok);
    assert!(
        parsed_huge
            .errors
            .iter()
            .any(|e| matches!(e, MarkdownError::InputTooLarge { .. }))
    );
}
