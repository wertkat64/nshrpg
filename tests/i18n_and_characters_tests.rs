use std::collections::{BTreeMap, BTreeSet};
use std::path::PathBuf;

use nshrpg::characters::constants::CHARACTER_STORAGE_KEY;
use nshrpg::characters::storage::{
    delete_character_in, load_characters_from, slugify_filename, upsert_character_in,
};
use nshrpg::i18n::{
    AppLocale, get_localized_markdown_template, t, t_args, translate_rank_label,
};
use nshrpg::rules::{CharacterDraft, CharacterProfile, RankCode, StatKey, StatsMap};
use nshrpg::storage_util::{MemoryStorage, StorageLike};

fn extract_placeholders(template: &str) -> BTreeSet<String> {
    let mut out = BTreeSet::new();
    let bytes = template.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'{'
            && let Some(rel_end) = template[i + 1..].find('}')
        {
            let name = &template[i + 1..i + 1 + rel_end];
            if !name.is_empty() && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
                out.insert(name.to_string());
            }
            i = i + 1 + rel_end + 1;
            continue;
        }
        i += 1;
    }
    out
}

#[test]
fn i18n_message_catalogs_have_strict_key_and_placeholder_parity() {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("messages");
    let es_raw = std::fs::read_to_string(root.join("es.json")).expect("read messages/es.json");
    let en_raw = std::fs::read_to_string(root.join("en.json")).expect("read messages/en.json");

    let es: BTreeMap<String, serde_json::Value> = serde_json::from_str(&es_raw).unwrap();
    let en: BTreeMap<String, serde_json::Value> = serde_json::from_str(&en_raw).unwrap();

    let es_keys: BTreeSet<&String> = es.keys().filter(|k| !k.starts_with('$')).collect();
    let en_keys: BTreeSet<&String> = en.keys().filter(|k| !k.starts_with('$')).collect();

    let missing_in_en: Vec<&&String> = es_keys.difference(&en_keys).collect();
    let missing_in_es: Vec<&&String> = en_keys.difference(&es_keys).collect();
    assert!(
        missing_in_en.is_empty() && missing_in_es.is_empty(),
        "Key mismatch! missing_in_en={missing_in_en:?}, missing_in_es={missing_in_es:?}"
    );

    for key in es_keys {
        let es_str = es[key].as_str().expect("string value in es.json");
        let en_str = en[key].as_str().expect("string value in en.json");
        let es_ph = extract_placeholders(es_str);
        let en_ph = extract_placeholders(en_str);
        assert_eq!(
            es_ph, en_ph,
            "Placeholder mismatch for key '{key}': es={es_ph:?} vs en={en_ph:?}"
        );
    }

    // Smoke-test runtime lookup & interpolation
    assert!(!t(AppLocale::Es, "app_title").is_empty());
    assert!(!t(AppLocale::En, "app_title").is_empty());
    assert!(!translate_rank_label(AppLocale::En, RankCode::D).is_empty());
    assert!(!get_localized_markdown_template(AppLocale::Es).is_empty());
    assert!(!get_localized_markdown_template(AppLocale::En).is_empty());
    let interpolated = t_args(AppLocale::En, "notice_saved", &[("name", "Kakashi".to_string())]);
    assert!(interpolated.contains("Kakashi"), "got: {interpolated}");
}

#[test]
fn character_storage_crud_migration_corruption_recovery_and_slugify() {
    assert_eq!(slugify_filename("Shino Aburame"), "shino-aburame");
    assert_eq!(slugify_filename("Técnica de Águila!"), "tecnica-de-aguila");
    assert_eq!(slugify_filename("   ???  "), "nshrpg-character");

    let mut mem = MemoryStorage::new();
    let mut stats = StatsMap::initial();
    stats.set(StatKey::NIN, 3.0);

    let draft = CharacterDraft {
        id: None,
        profile: CharacterProfile {
            name: "Shikamaru Nara".to_string(),
            village: "Konohagakure".to_string(),
            ninja_rank: "Chunin".to_string(),
            specialty: "Tactics".to_string(),
            int_uses_bonus: 2,
            ..CharacterProfile::default()
        },
        stats,
        techniques: Vec::new(),
    };

    let created = upsert_character_in(&draft, Some(&mut mem));
    assert!(created.ok);
    let saved_char = created.character.expect("created character");
    assert_eq!(saved_char.profile.name, "Shikamaru Nara");

    let loaded = load_characters_from(Some(&mem));
    assert!(!loaded.recovered_from_corruption);
    assert_eq!(loaded.characters.len(), 1);
    assert_eq!(loaded.characters[0].id, saved_char.id);
    assert_eq!(loaded.characters[0].profile.int_uses_bonus, 2);

    let deleted = delete_character_in(&saved_char.id, Some(&mut mem));
    assert!(deleted.ok);
    assert!(deleted.characters.is_empty());

    // Legacy v1 Spanish enum migration ("Independiente" -> "Independent")
    let mut legacy = MemoryStorage::new();
    let v1_json = r#"{
        "version": 1,
        "characters": [{
            "id": "legacy-1",
            "createdAt": "2026-01-01T00:00:00Z",
            "updatedAt": "2026-01-01T00:00:00Z",
            "profile": {
                "name": "Zabuza",
                "village": "Kirigakure",
                "ninjaRank": "Independiente",
                "specialty": "Kenjutsu"
            },
            "stats": { "NIN": 4.0, "TAI": 4.0, "GEN": 1.0, "INT": 3.0, "FUE": 4.0, "AGI": 4.0, "SM": 3.5, "ESTAMINA": 3.0 },
            "techniques": []
        }]
    }"#;
    legacy.set_item(CHARACTER_STORAGE_KEY, v1_json).unwrap();
    let migrated = load_characters_from(Some(&legacy));
    assert!(!migrated.recovered_from_corruption);
    assert_eq!(migrated.characters.len(), 1);
    assert_eq!(migrated.characters[0].profile.ninja_rank, "Independent");

    // Corrupted JSON recovery
    let mut corrupt = MemoryStorage::new();
    corrupt.set_item(CHARACTER_STORAGE_KEY, "{not valid json").unwrap();
    let recovered = load_characters_from(Some(&corrupt));
    assert!(recovered.recovered_from_corruption);
    assert!(recovered.characters.is_empty());
}
