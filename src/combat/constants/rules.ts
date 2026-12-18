import type { CooldownPresetKey, CooldownSpec } from '../types';

export const TEAM_IDS = ['attacker', 'defender'] as const;
export const MAX_COMBATANTS_PER_TEAM = 2;

export const ROUND_ONE_TEAM_ACTIONS = 3;
export const SOLO_COMBAT_TEAM_ACTIONS = 3;
export const GROUP_COMBAT_TEAM_ACTIONS = 5;

export const BASE_ZERO_ONE_CH_LIMIT = 2;
export const SOLO_VS_MULTIPLE_BONUS_ZERO_ONE_CH = 2;
export const MAX_NCA_PER_ROUND = 1;

export const ATEMPORAL_CH_RATIO_THRESHOLD = 0.25;

export const SAIGO_LOW_CH_THRESHOLD = 20;
export const SAIGO_LOW_CH_FORCED_COST = 1;

export const COOLDOWN_PRESETS = {
  NONE: { kind: 'NONE', intervalRounds: 0, maxUsesPerCombat: null },
  EVERY_2_ROUNDS: { kind: 'INTERVAL_ROUNDS', intervalRounds: 2, maxUsesPerCombat: null },
  EVERY_3_ROUNDS: { kind: 'INTERVAL_ROUNDS', intervalRounds: 3, maxUsesPerCombat: null },
  EVERY_4_ROUNDS: { kind: 'INTERVAL_ROUNDS', intervalRounds: 4, maxUsesPerCombat: null },
  ONCE_PER_COMBAT: { kind: 'PER_COMBAT', intervalRounds: 0, maxUsesPerCombat: 1 },
  TWICE_PER_COMBAT: { kind: 'PER_COMBAT', intervalRounds: 0, maxUsesPerCombat: 2 },
  POST_EFFECT_2_ROUNDS: { kind: 'POST_EFFECT_ROUNDS', intervalRounds: 2, maxUsesPerCombat: null },
  POST_EFFECT_3_ROUNDS: { kind: 'POST_EFFECT_ROUNDS', intervalRounds: 3, maxUsesPerCombat: null },
} as const satisfies Record<CooldownPresetKey, CooldownSpec>;

export const COOLDOWN_PRESET_KEYS: readonly CooldownPresetKey[] = [
  'NONE',
  'EVERY_2_ROUNDS',
  'EVERY_3_ROUNDS',
  'EVERY_4_ROUNDS',
  'ONCE_PER_COMBAT',
  'TWICE_PER_COMBAT',
  'POST_EFFECT_2_ROUNDS',
  'POST_EFFECT_3_ROUNDS',
] as const;

export const REACTION_COMMAND_ID_FRAGMENTS: readonly string[] = [
  'evadir',
  'bloquear',
  'equipar',
  'desequipar',
  'intercambiar',
  'saltar',
  'huir',
  'paso-turno',
] as const;

export const FLEE_COMMAND_ID = 'general/comandos/huir';
