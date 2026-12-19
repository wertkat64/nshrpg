pub const LOCALE_STORAGE_KEY: &str = "nshrpg.locale.v1";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum AppLocale {
    Es,
    En,
}

impl AppLocale {
    pub const BASE: AppLocale = AppLocale::Es;

    pub fn as_str(&self) -> &'static str {
        match self {
            AppLocale::Es => "es",
            AppLocale::En => "en",
        }
    }

    pub fn from_code(raw: &str) -> Option<Self> {
        match raw.trim() {
            "es" => Some(AppLocale::Es),
            "en" => Some(AppLocale::En),
            _ => None,
        }
    }
}
