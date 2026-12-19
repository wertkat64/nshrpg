pub const CHARACTER_STORAGE_KEY: &str = "nshrpg.characters.v1";
pub const CHARACTER_STORAGE_SCHEMA_VERSION: u32 = 2;
pub const SUPPORTED_STORAGE_SCHEMA_VERSIONS: [u32; 2] = [1, 2];

pub const MAX_STORED_CHARACTERS: usize = 100;
pub const MAX_TEXT_FIELD_LENGTH: usize = 120;
pub const MAX_CATALOG_ID_LENGTH: usize = 160;
pub const MAX_DESCRIPTION_LENGTH: usize = 2000;
pub const DEFAULT_EXPORT_FILENAME_SLUG: &str = "nshrpg-character";

pub const NINJA_RANK_PRESETS: [&str; 6] = [
    "Genin",
    "Chūnin",
    "Tokubetsu Jōnin",
    "Jōnin",
    "Kage",
    "Independent",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StorageErrorCode {
    Unavailable,
    ReadError,
    WriteError,
    DeleteError,
    MissingName,
    LimitReached,
}
