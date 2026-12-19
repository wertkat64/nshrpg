use crate::catalog::types::CatalogAvailability;

pub const CATALOG_DATASET_SCHEMA_VERSION: u32 = 1;
pub const CATALOG_PAGE_SIZE: usize = 40;
pub const MAX_CATALOG_ID_SLUG_LENGTH: usize = 128;

pub const CATALOG_RAW_DIR_RELATIVE: &str = "imports/raw";
pub const CATALOG_OUTPUT_JSON_RELATIVE: &str = "public/techniques.json";
pub const CATALOG_WARNINGS_MD_RELATIVE: &str = "imports/catalog-warnings.md";

pub const CATALOG_AVAILABILITIES: [CatalogAvailability; 3] = [
    CatalogAvailability::General,
    CatalogAvailability::Limited,
    CatalogAvailability::Exclusive,
];

pub const NON_STAT_FORMULA_VARIABLES: &[&str] = &["ARMA", "MARIONETA", "CHI", "PESO", "REF"];

pub fn village_display_name(raw_upper: &str) -> String {
    match raw_upper {
        "AMEGAKURE" => "Amegakure".to_string(),
        "GENERAL" => "General".to_string(),
        "INDEPENDIENTE" => "Independiente".to_string(),
        "IWAGAKURE" => "Iwagakure".to_string(),
        "KIRIGAKURE" => "Kirigakure".to_string(),
        "KONOHAGAKURE" => "Konohagakure".to_string(),
        "KUMOGAKURE" => "Kumogakure".to_string(),
        "KUSAGAKURE" => "Kusagakure".to_string(),
        "OTOGAKURE" => "Otogakure".to_string(),
        "SUNAGAKURE" => "Sunagakure".to_string(),
        "TAKIGAKURE" => "Takigakure".to_string(),
        "YUKIGAKURE" => "Yukigakure".to_string(),
        other => {
            let mut chars = other.chars();
            match chars.next() {
                None => String::new(),
                Some(first) => {
                    format!("{}{}", first, chars.as_str().to_lowercase())
                }
            }
        }
    }
}

pub fn branch_segment_display_name(norm_key: &str) -> Option<&'static str> {
    match norm_key {
        "anbu" => Some("ANBU"),
        "armas" | "armas limitadas" | "armas objetos limitados" => Some("Armas"),
        "bakuha butai" => Some("Bakuha Butai"),
        "bukijutsu" => Some("Bukijutsu"),
        "bunshinjutsu" => Some("Bunshinjutsu"),
        "choujuu giga" => Some("Chōjū Giga"),
        "clan aburame" => Some("Clan Aburame"),
        "clan akimichi" => Some("Clan Akimichi"),
        "clan funato" => Some("Clan Funato"),
        "clan hoshigaki" => Some("Clan Hoshigaki"),
        "clan houzuki" => Some("Clan Hōzuki"),
        "clan hyuuga" => Some("Clan Hyūga"),
        "clan kaguya" => Some("Clan Kaguya"),
        "clan kamizuru" => Some("Clan Kamizuru"),
        "clan kurama" => Some("Clan Kurama"),
        "clan nara" => Some("Clan Nara"),
        "clan sarutobi" => Some("Clan Sarutobi"),
        "clan senju" => Some("Clan Senju"),
        "clan tsuchigumo" => Some("Clan Tsuchigumo"),
        "clan uchiha" => Some("Clan Uchiha"),
        "clan uzumaki" => Some("Clan Uzumaki"),
        "clan yamanaka" => Some("Clan Yamanaka"),
        "clan yuki" => Some("Clan Yuki"),
        "comandos" => Some("Comandos"),
        "contenido exclusivo" => Some("Contenido Exclusivo"),
        "contenido limitado exclusivo" | "contenido limitado y exclusivo" => {
            Some("Contenido Limitado / Exclusivo")
        }
        "contenido superior" => Some("Contenido Superior"),
        "doton ninjutsu" => Some("Doton"),
        "esp chikaku" => Some("Especialidad Chikaku"),
        "especialidad gouken ryuu" => Some("Especialidad Gōken Ryū"),
        "especialidad kasa" => Some("Especialidad Kasa"),
        "especialidad kaze" => Some("Especialidad Kaze"),
        "especialidad kugutsu" => Some("Especialidad Kugutsu"),
        "especialidad shibari nuno" => Some("Especialidad Shibari Nuno"),
        "fuuton ninjutsu" => Some("Fūton"),
        "fuuinjutsu" => Some("Fūinjutsu"),
        "generales"
        | "generales de iwagakure"
        | "generales de kirigakure"
        | "generales de konohagakure"
        | "generales de kumogakure"
        | "generales de sunagakure"
        | "generales de yukigakure" => Some("Generales"),
        "genjutsu" => Some("Genjutsu"),
        "hana ninpou" => Some("Hana Ninpō"),
        "hanta" => Some("Hantā"),
        "iryou ninjutsu" => Some("Iryō Ninjutsu"),
        "k g shouton" => Some("Kekkei Genkai Shōton"),
        "k genkai futton" => Some("Kekkei Genkai Futton"),
        "k genkai jiton" => Some("Kekkei Genkai Jiton"),
        "k genkai ranton" => Some("Kekkei Genkai Ranton"),
        "k genkai youton" => Some("Kekkei Genkai Yōton"),
        "katon ninjutsu" => Some("Katon"),
        "kekkei genkai jiton satetsu" => Some("Kekkei Genkai Jiton (Satetsu)"),
        "kekkei genkai jiton suna" => Some("Kekkei Genkai Jiton (Suna)"),
        "kekkei genkai youton cal" => Some("Kekkei Genkai Yōton (Cal)"),
        "kibaku nendo" => Some("Kibaku Nendo"),
        "kinjutsu" => Some("Kinjutsu"),
        "koumori seichuu" => Some("Kōmori Seichū"),
        "kuchiyoses" => Some("Kuchiyose"),
        "kumo ryuu" => Some("Kumo Ryū"),
        "limitadas exclusivas" => Some("Limitadas / Exclusivas"),
        "ninjutsu elemental" => Some("Ninjutsu Elemental"),
        "ninjutsu kaifuu" => Some("Ninjutsu Kaifū"),
        "ninjutsu limitado exclusivo" => Some("Ninjutsu Limitado / Exclusivo"),
        "nintaijutsu ryuu" => Some("Nintaijutsu Ryū"),
        "raiton ninjutsu" => Some("Raiton"),
        "senninka" => Some("Senninka"),
        "sensor" => Some("Sensor"),
        "shinobigatana" => Some("Shinobigatana"),
        "suiton ninjutsu" => Some("Suiton"),
        "taijutsu" => Some("Taijutsu"),
        "taijutsu senmon" => Some("Taijutsu Senmon"),
        _ => None,
    }
}
