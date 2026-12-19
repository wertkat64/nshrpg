use crate::combat::types::{
    CooldownKind, CooldownPresetKey, CooldownSpec, DurationKind, DurationSpec, TeamId,
};

pub const TEAM_IDS: [TeamId; 2] = [TeamId::Attacker, TeamId::Defender];
pub const MAX_COMBATANTS_PER_TEAM: usize = 2;

pub const ROUND_ONE_TEAM_ACTIONS: i32 = 3;
pub const SOLO_COMBAT_TEAM_ACTIONS: i32 = 3;
pub const GROUP_COMBAT_TEAM_ACTIONS: i32 = 5;

pub const BASE_ZERO_ONE_CH_LIMIT: i32 = 2;
pub const SOLO_VS_MULTIPLE_BONUS_ZERO_ONE_CH: i32 = 2;
pub const MAX_NCA_PER_ROUND: i32 = 1;

pub const ATEMPORAL_CH_RATIO_THRESHOLD: f64 = 0.25;

pub const SAIGO_LOW_CH_THRESHOLD: i32 = 20;
pub const SAIGO_LOW_CH_FORCED_COST: i32 = 1;

pub const MAX_EFFECT_DURATION_VALUE: i32 = 20;
pub const MIN_SKILL_SUGGESTION_QUERY_CHARS: usize = 3;

pub const DURATION_QUICK_PRESETS: &[DurationSpec] = &[
    DurationSpec {
        kind: DurationKind::None,
        value: 0,
    },
    DurationSpec {
        kind: DurationKind::RoundsPt,
        value: 1,
    },
    DurationSpec {
        kind: DurationKind::RoundsPt,
        value: 2,
    },
    DurationSpec {
        kind: DurationKind::RoundsPt,
        value: 3,
    },
    DurationSpec {
        kind: DurationKind::Actions,
        value: 1,
    },
    DurationSpec {
        kind: DurationKind::Actions,
        value: 2,
    },
    DurationSpec {
        kind: DurationKind::Actions,
        value: 3,
    },
    DurationSpec {
        kind: DurationKind::Actions,
        value: 5,
    },
];

pub const COOLDOWN_PRESET_KEYS: [CooldownPresetKey; 8] = [
    CooldownPresetKey::None,
    CooldownPresetKey::Every2Rounds,
    CooldownPresetKey::Every3Rounds,
    CooldownPresetKey::Every4Rounds,
    CooldownPresetKey::OncePerCombat,
    CooldownPresetKey::TwicePerCombat,
    CooldownPresetKey::PostEffect2Rounds,
    CooldownPresetKey::PostEffect3Rounds,
];

pub fn cooldown_preset(key: CooldownPresetKey) -> CooldownSpec {
    match key {
        CooldownPresetKey::None => CooldownSpec {
            kind: CooldownKind::None,
            interval_rounds: 0,
            max_uses_per_combat: None,
        },
        CooldownPresetKey::Every2Rounds => CooldownSpec {
            kind: CooldownKind::IntervalRounds,
            interval_rounds: 2,
            max_uses_per_combat: None,
        },
        CooldownPresetKey::Every3Rounds => CooldownSpec {
            kind: CooldownKind::IntervalRounds,
            interval_rounds: 3,
            max_uses_per_combat: None,
        },
        CooldownPresetKey::Every4Rounds => CooldownSpec {
            kind: CooldownKind::IntervalRounds,
            interval_rounds: 4,
            max_uses_per_combat: None,
        },
        CooldownPresetKey::OncePerCombat => CooldownSpec {
            kind: CooldownKind::PerCombat,
            interval_rounds: 0,
            max_uses_per_combat: Some(1),
        },
        CooldownPresetKey::TwicePerCombat => CooldownSpec {
            kind: CooldownKind::PerCombat,
            interval_rounds: 0,
            max_uses_per_combat: Some(2),
        },
        CooldownPresetKey::PostEffect2Rounds => CooldownSpec {
            kind: CooldownKind::PostEffectRounds,
            interval_rounds: 2,
            max_uses_per_combat: None,
        },
        CooldownPresetKey::PostEffect3Rounds => CooldownSpec {
            kind: CooldownKind::PostEffectRounds,
            interval_rounds: 3,
            max_uses_per_combat: None,
        },
    }
}

pub const REACTION_COMMAND_ID_FRAGMENTS: &[&str] = &[
    "evadir",
    "bloquear",
    "equipar",
    "desequipar",
    "intercambiar",
    "saltar",
    "huir",
    "paso-turno",
];

pub const FLEE_COMMAND_ID: &str = "general/comandos/huir";

// --- Tool kit presets ---
#[derive(Debug, Clone, Copy)]
pub struct ToolKitPreset {
    pub key: &'static str,
    pub name: &'static str,
    pub chakra_cost: i32,
    pub consumes_action: bool,
    pub consumes_nca: bool,
    pub consumes_int_tool: bool,
}

pub const DEFAULT_TOOL_KIT_PRESETS: &[ToolKitPreset] = &[
    ToolKitPreset {
        key: "kunai",
        name: "Kunai",
        chakra_cost: 0,
        consumes_action: true,
        consumes_nca: false,
        consumes_int_tool: false,
    },
    ToolKitPreset {
        key: "shuriken",
        name: "Shuriken",
        chakra_cost: 0,
        consumes_action: true,
        consumes_nca: false,
        consumes_int_tool: false,
    },
    ToolKitPreset {
        key: "senbon",
        name: "Senbon",
        chakra_cost: 0,
        consumes_action: true,
        consumes_nca: false,
        consumes_int_tool: false,
    },
    ToolKitPreset {
        key: "kibaku-fuuda",
        name: "Kibaku Fūda",
        chakra_cost: 1,
        consumes_action: false,
        consumes_nca: true,
        consumes_int_tool: true,
    },
    ToolKitPreset {
        key: "kemuridama",
        name: "Kemuridama",
        chakra_cost: 0,
        consumes_action: true,
        consumes_nca: false,
        consumes_int_tool: true,
    },
    ToolKitPreset {
        key: "hikaridama",
        name: "Hikaridama",
        chakra_cost: 0,
        consumes_action: true,
        consumes_nca: false,
        consumes_int_tool: true,
    },
    ToolKitPreset {
        key: "kemuri-senkodama",
        name: "Kemuri Senkōdama",
        chakra_cost: 0,
        consumes_action: true,
        consumes_nca: false,
        consumes_int_tool: true,
    },
    ToolKitPreset {
        key: "fuuma-shuriken",
        name: "Fūma Shuriken",
        chakra_cost: 0,
        consumes_action: true,
        consumes_nca: false,
        consumes_int_tool: false,
    },
];

// --- Combat storage ---
pub const COMBAT_STORAGE_KEY: &str = "nshrpg.combat.v2";
pub const LEGACY_COMBAT_STORAGE_KEY: &str = "nshrpg.combat.v1";
pub const COMBAT_STORAGE_SCHEMA_VERSION: u32 = 2;

pub const MAX_COMBAT_LOG_ENTRIES: usize = 500;
pub const MAX_TOKENS_PER_ENTRY: usize = 12;
pub const MAX_UNDO_SNAPSHOTS: usize = 25;
pub const MAX_COMBAT_TEXT_LENGTH: usize = 140;

pub const MAX_COMBAT_STAT_VALUE: i32 = 100_000;
pub const MAX_COMBAT_VEL_VALUE: i32 = 100;
pub const MAX_COMBAT_INT_USES: i32 = 20;
pub const MAX_COMBAT_ROUND: i32 = 999;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CombatStorageErrorCode {
    StorageUnavailable,
    StorageWriteFailed,
}
