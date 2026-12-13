export const COMBAT_STORAGE_KEY = 'nshrpg.combat.v1';
export const COMBAT_STORAGE_SCHEMA_VERSION = 1;

export const MAX_COMBAT_LOG_ENTRIES = 500;
export const MAX_UNDO_SNAPSHOTS = 25;
export const MAX_TOOLS_PER_COMBATANT = 24;
export const MAX_STATUSES_PER_COMBATANT = 20;
export const MAX_COOLDOWNS_PER_COMBATANT = 100;
export const MAX_COMPLETED_ROUNDS = 200;
export const MAX_COMBAT_TEXT_LENGTH = 140;

export const MAX_COMBAT_STAT_VALUE = 100_000;
export const MAX_COMBAT_PERCENT_VALUE = 100;
export const MAX_COMBAT_VEL_VALUE = 100;
export const MAX_COMBAT_PER_REF_VALUE = 50;

export type CombatStorageErrorCode = 'STORAGE_UNAVAILABLE' | 'STORAGE_WRITE_FAILED';
