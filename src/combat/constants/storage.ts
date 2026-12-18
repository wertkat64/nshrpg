export const COMBAT_STORAGE_KEY = 'nshrpg.combat.v2';
export const LEGACY_COMBAT_STORAGE_KEY = 'nshrpg.combat.v1';
export const COMBAT_STORAGE_SCHEMA_VERSION = 2;

export const MAX_COMBAT_LOG_ENTRIES = 500;
export const MAX_TOKENS_PER_ENTRY = 12;
export const MAX_UNDO_SNAPSHOTS = 25;
export const MAX_COMBAT_TEXT_LENGTH = 140;

export const MAX_COMBAT_STAT_VALUE = 100_000;
export const MAX_COMBAT_VEL_VALUE = 100;
export const MAX_COMBAT_INT_USES = 20;
export const MAX_COMBAT_ROUND = 999;

export type CombatStorageErrorCode = 'STORAGE_UNAVAILABLE' | 'STORAGE_WRITE_FAILED';
