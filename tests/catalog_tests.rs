use std::path::PathBuf;

use nshrpg::catalog::parser::parse_catalog_document;
use nshrpg::catalog::{
    CatalogDataset, CatalogIndex, build_catalog_index, evaluate_catalog_requirements,
};
use nshrpg::rules::{StatKey, StatsMap, TechniqueCategory, TechniqueRank};

fn fixture_path(name: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("tests/fixtures/catalog")
        .join(name)
}

#[test]
fn real_public_techniques_json_deserializes_and_indexes_cleanly() {
    let json_path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("public/techniques.json");
    let raw = std::fs::read_to_string(&json_path).expect("read public/techniques.json");
    let dataset: CatalogDataset =
        serde_json::from_str(&raw).expect("deserialize public/techniques.json into CatalogDataset");

    assert_eq!(dataset.schema_version, 1);
    assert!(
        dataset.techniques.len() > 100,
        "Expected large official catalog, got {}",
        dataset.techniques.len()
    );

    let index: CatalogIndex = build_catalog_index(dataset.techniques);
    assert!(!index.villages.is_empty());
    assert!(!index.all_branches.is_empty());
    assert_eq!(index.by_id.len(), index.techniques.len());

    // Evaluate requirements across the whole catalog without panicking
    let mut low_stats = StatsMap::initial();
    let mut high_stats = StatsMap::initial();
    for k in nshrpg::rules::STAT_KEYS {
        low_stats.set(k, 0.5);
        high_stats.set(k, 5.0);
    }

    let mut saw_met = false;
    let mut saw_unmet = false;
    for tech in &index.techniques {
        let low_eval = evaluate_catalog_requirements(&tech.requirements, low_stats);
        let high_eval = evaluate_catalog_requirements(&tech.requirements, high_stats);
        if low_eval.has_requirements && !low_eval.all_met {
            saw_unmet = true;
        }
        if high_eval.has_requirements && high_eval.all_met {
            saw_met = true;
        }
    }
    assert!(saw_met, "Expected at least one technique met at 5.0 stats");
    assert!(saw_unmet, "Expected at least one technique unmet at 0.5 stats");
}

#[test]
fn catalog_parser_parses_all_five_committed_fixtures() {
    // 1. single-suiton.txt
    let suiton_raw =
        std::fs::read_to_string(fixture_path("single-suiton.txt")).expect("read single-suiton");
    let suiton = parse_catalog_document(&suiton_raw, "Suiton/single-suiton.txt");
    assert_eq!(suiton.techniques.len(), 1);
    assert_eq!(suiton.techniques[0].category, TechniqueCategory::Ninjutsu);
    assert!(!suiton.techniques[0].name.is_empty());

    // 2. multi-clan-yuki.txt
    let yuki_raw =
        std::fs::read_to_string(fixture_path("multi-clan-yuki.txt")).expect("read multi-clan-yuki");
    let yuki = parse_catalog_document(&yuki_raw, "Kirigakure/Clan Yuki.txt");
    assert!(
        yuki.techniques.len() >= 2,
        "Expected multiple techniques in Clan Yuki fixture, got {}",
        yuki.techniques.len()
    );

    // 3. kenjutsu-rank-e.txt
    let ken_raw =
        std::fs::read_to_string(fixture_path("kenjutsu-rank-e.txt")).expect("read kenjutsu-rank-e");
    let ken = parse_catalog_document(&ken_raw, "Kenjutsu/kenjutsu-rank-e.txt");
    assert!(!ken.techniques.is_empty());
    assert!(ken.techniques.iter().any(|t| t.rank == TechniqueRank::E));

    // 4. kuchiyose-panda.txt
    let panda_raw =
        std::fs::read_to_string(fixture_path("kuchiyose-panda.txt")).expect("read kuchiyose-panda");
    let panda = parse_catalog_document(&panda_raw, "Kuchiyose/kuchiyose-panda.txt");
    assert!(!panda.techniques.is_empty());

    // 5. weapon-boushuriken.txt
    let weapon_raw = std::fs::read_to_string(fixture_path("weapon-boushuriken.txt"))
        .expect("read weapon-boushuriken");
    let weapon = parse_catalog_document(&weapon_raw, "Herramientas/weapon-boushuriken.txt");
    assert!(!weapon.techniques.is_empty());

    // Verify parsed requirements evaluation works on parsed fixtures
    let mut stats = StatsMap::initial();
    stats.set(StatKey::NIN, 5.0);
    let _eval = evaluate_catalog_requirements(&suiton.techniques[0].requirements, stats);
}

#[test]
fn forgiving_search_handles_punctuation_romaji_typos_and_partial_fallback() {
    use nshrpg::catalog::{normalize_search_text, score_search_partial, score_search_text};

    // Punctuation stripping: colons, commas, hyphens do not break matching
    let doro_kui = normalize_search_text("DOTON: DORO KUI - ELEMENTO TIERRA: TIERRA DEVORADORA");
    assert!(score_search_text(&doro_kui, &normalize_search_text("doton doro kui")) >= 80.0);

    let suikoudan = normalize_search_text("SUITON, SUIKOUDAN NO JUTSU - ELEMENTO AGUA, BALA TIBURÓN DE AGUA");
    assert!(score_search_text(&suikoudan, &normalize_search_text("suiton suikoudan")) >= 80.0);

    // Romaji long-vowel folding (suikodan -> suikoudan, doryuheki -> doryuuheki)
    assert!(score_search_text(&suikoudan, &normalize_search_text("suiton suikodan")) > 50.0);

    let doryuuheki = normalize_search_text("DOTON DORYUUHEKI - PARED DE TIERRA");
    assert!(score_search_text(&doryuuheki, &normalize_search_text("doton doryuheki")) > 50.0);

    // Non-contiguous multi-word matching
    assert!(score_search_text(&doryuuheki, &normalize_search_text("doton pared")) > 50.0);

    // Typo tolerance (1-2 edits on longer words)
    assert!(score_search_text(&doryuuheki, &normalize_search_text("doton doryueki")) > 40.0);

    // Compound words without space
    let kage_bunshin = normalize_search_text("DOTON, KAGE BUNSHIN - ELEMENTO TIERRA, CLON DE SOMBRA");
    assert!(score_search_text(&kage_bunshin, &normalize_search_text("kagebunshin")) > 40.0);

    // Partial multi-word fallback when one word is misremembered (e.g. "doton chekuidan")
    assert_eq!(
        score_search_text(&doro_kui, &normalize_search_text("doton chekuidan")),
        0.0
    );
    assert!(score_search_partial(&doro_kui, &normalize_search_text("doton chekuidan")) > 0.0);
    assert_eq!(
        score_search_partial(&suikoudan, &normalize_search_text("doton chekuidan")),
        0.0
    );
}

#[test]
fn indexed_catalog_search_is_fast_across_full_official_catalog() {
    use std::time::Instant;
    use nshrpg::catalog::{PreparedSearchQuery, score_catalog_names, score_catalog_names_partial};

    let json_path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("public/techniques.json");
    let raw = std::fs::read_to_string(&json_path).expect("read public/techniques.json");
    let dataset: CatalogDataset =
        serde_json::from_str(&raw).expect("deserialize public/techniques.json");
    let index = build_catalog_index(dataset.techniques);

    let queries = [
        "dot",
        "doton doro kui",
        "doton doryueki",
        "doton chekuidan",
        "kagebunshin",
        "zzzzxxxx",
    ];

    let start = Instant::now();
    for q in queries {
        let pq = PreparedSearchQuery::new(q);
        let mut hits = 0usize;
        for names in &index.normalized_names {
            if score_catalog_names(names, &pq, 0.6) > 0.0 {
                hits += 1;
            }
        }
        if hits < 3 && pq.is_multi_word() {
            for names in &index.normalized_names {
                if score_catalog_names_partial(names, &pq) > 0.0 {
                    hits += 1;
                }
            }
        }
        if q != "zzzzxxxx" {
            assert!(hits > 0, "Expected matches for query '{q}'");
        } else {
            assert_eq!(hits, 0, "Expected no matches for nonsense query");
        }
    }
    let elapsed = start.elapsed();
    let per_query_ms = elapsed.as_secs_f64() * 1000.0 / queries.len() as f64;
    eprintln!(
        "[bench] 6 full-catalog queries over {} techniques took {:.2}ms total ({:.2}ms/query)",
        index.techniques.len(),
        elapsed.as_secs_f64() * 1000.0,
        per_query_ms
    );
    assert!(
        per_query_ms < 50.0,
        "Expected <50ms/query even in debug builds, got {:.2}ms/query",
        per_query_ms
    );
}
