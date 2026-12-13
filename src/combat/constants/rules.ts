import type { CooldownSpec, ElementType, TerrainType } from '../types';

export const TEAM_IDS = ['attacker', 'defender'] as const;
export const MAX_COMBATANTS_PER_TEAM = 2;

export const ROUND_ONE_TEAM_ACTIONS = 3;
export const SOLO_COMBAT_TEAM_ACTIONS = 3;
export const GROUP_COMBAT_TEAM_ACTIONS = 5;

export const BASE_ZERO_ONE_CH_LIMIT = 2;
export const SOLO_VS_MULTIPLE_BONUS_ZERO_ONE_CH = 2;

export const INTANGIBLE_LIMIT_SOLO = 2;
export const INTANGIBLE_LIMIT_GROUP = 3;

export const HIGH_PER_REF_56_LIMIT = 1;
export const HIGH_PER_REF_4_LIMIT = 2;

export const COMPANION_BONUS_ACTIONS = 1;
export const COMPANION_MAX_ACTIONS_SOLO = 2;
export const COMPANION_MAX_ACTIONS_GROUP = 3;

export const ATEMPORAL_CH_RATIO_THRESHOLD = 0.25;

export const SAIGO_LOW_CH_THRESHOLD = 20;
export const SAIGO_LOW_CH_FORCED_COST = 1;
export const SAIGO_ZERO_CH_MAX_VIT_BURN_RATIO = 0.05;

export const CHAKRA_BLOCK_FULL_RECOVERY_THRESHOLD = 50;
export const CHAKRA_BLOCK_HALF_DIVISOR = 2;

export const MAX_INACTIVE_ROUNDS_BEFORE_DRAW = 3;

export const DEFAULT_TERRAIN_DURATION_ROUNDS = 2;
export const DEFAULT_STATUS_DURATION_ACTIONS = 2;

export const ELEMENT_TYPES: readonly ElementType[] = [
  'NONE',
  'KATON',
  'SUITON',
  'FUUTON',
  'RAITON',
  'DOTON',
] as const;

/**
 * Cycle (Rule 6.4): Katon > Fuuton > Raiton > Doton > Suiton > Katon.
 * Maps each element to the element it is weak against (-20% damage/defense).
 */
export const ELEMENT_WEAKNESS_MAP: Readonly<Record<Exclude<ElementType, 'NONE'>, ElementType>> = {
  KATON: 'SUITON',
  SUITON: 'DOTON',
  DOTON: 'RAITON',
  RAITON: 'FUUTON',
  FUUTON: 'KATON',
};

export const ELEMENTAL_CLASH_PENALTY_PCT = 20;

export interface TerrainRuleModifiers {
  readonly katonAttackPct: number;
  readonly suitonAttackPct: number;
  readonly fuutonAttackPct: number;
  readonly raitonIncomingPct: number;
  readonly dotonAttackPct: number;
  readonly groundedVelModifier: number;
  readonly movementCostMultiplier: number;
}

export const TERRAIN_TYPES: readonly TerrainType[] = [
  'NONE',
  'DESTROYED',
  'ELEVATED',
  'WET',
  'FLOODED',
  'SUBMERGED',
  'FIRE',
  'MUDDY',
  'TURBULENCE',
] as const;

export const TERRAIN_MODIFIERS: Readonly<Record<TerrainType, TerrainRuleModifiers>> = {
  NONE: {
    katonAttackPct: 0,
    suitonAttackPct: 0,
    fuutonAttackPct: 0,
    raitonIncomingPct: 0,
    dotonAttackPct: 0,
    groundedVelModifier: 0,
    movementCostMultiplier: 1,
  },
  DESTROYED: {
    katonAttackPct: 0,
    suitonAttackPct: 0,
    fuutonAttackPct: 0,
    raitonIncomingPct: 0,
    dotonAttackPct: 0,
    groundedVelModifier: 0,
    movementCostMultiplier: 2,
  },
  ELEVATED: {
    katonAttackPct: 0,
    suitonAttackPct: 0,
    fuutonAttackPct: 0,
    raitonIncomingPct: 0,
    dotonAttackPct: 0,
    groundedVelModifier: 0,
    movementCostMultiplier: 1,
  },
  WET: {
    katonAttackPct: 0,
    suitonAttackPct: 10,
    fuutonAttackPct: 0,
    raitonIncomingPct: 10,
    dotonAttackPct: 0,
    groundedVelModifier: 0,
    movementCostMultiplier: 1,
  },
  FLOODED: {
    katonAttackPct: 0,
    suitonAttackPct: 10,
    fuutonAttackPct: 0,
    raitonIncomingPct: 10,
    dotonAttackPct: 0,
    groundedVelModifier: 0,
    movementCostMultiplier: 1,
  },
  SUBMERGED: {
    katonAttackPct: -10,
    suitonAttackPct: 10,
    fuutonAttackPct: 0,
    raitonIncomingPct: 10,
    dotonAttackPct: 0,
    groundedVelModifier: -1,
    movementCostMultiplier: 1,
  },
  FIRE: {
    katonAttackPct: 10,
    suitonAttackPct: -10,
    fuutonAttackPct: 0,
    raitonIncomingPct: 0,
    dotonAttackPct: 0,
    groundedVelModifier: 0,
    movementCostMultiplier: 1,
  },
  MUDDY: {
    katonAttackPct: 0,
    suitonAttackPct: 0,
    fuutonAttackPct: 0,
    raitonIncomingPct: 0,
    dotonAttackPct: 10,
    groundedVelModifier: -2,
    movementCostMultiplier: 1,
  },
  TURBULENCE: {
    katonAttackPct: 5,
    suitonAttackPct: 0,
    fuutonAttackPct: 5,
    raitonIncomingPct: 0,
    dotonAttackPct: 0,
    groundedVelModifier: 0,
    movementCostMultiplier: 1,
  },
};

export const PER_REF_EVASION_DAMAGE_PCT = [0, 25, 50, 75] as const;
export const COVERED_ANGLE_DEF_REDUCTION_PCT = [0, 25, 50, 75] as const;
export const UNCOVERED_ANGLE_DEF_REDUCTION_PCT = [50, 75, 100] as const;

export const CC_DEFENSE_BYPASS_FULL_THRESHOLD = 0.5;
export const CC_DEFENSE_BYPASS_HALF_THRESHOLD = 0.25;

export const AMPUTATION_ARM_MAX_VIT_RATIO = 0.75;
export const AMPUTATION_LEG_MAX_VIT_RATIO = 0.5;

export const LIMB_SEAL_PENALTY_ONE_ARM_MULTIPLIER = 1.5;
export const LIMB_SEAL_PENALTY_TWO_ARMS_MULTIPLIER = 2.0;
export const LIMB_ONE_LEG_VEL_MULTIPLIER = 0.5;

export const COOLDOWN_PRESETS = {
  NONE: { kind: 'NONE', intervalRounds: 0, maxUsesPerCombat: null },
  ONCE_PER_ROUND: { kind: 'PER_ROUND', intervalRounds: 1, maxUsesPerCombat: null },
  EVERY_2_ROUNDS: { kind: 'INTERVAL_ROUNDS', intervalRounds: 2, maxUsesPerCombat: null },
  EVERY_3_ROUNDS: { kind: 'INTERVAL_ROUNDS', intervalRounds: 3, maxUsesPerCombat: null },
  EVERY_4_ROUNDS: { kind: 'INTERVAL_ROUNDS', intervalRounds: 4, maxUsesPerCombat: null },
  POST_EFFECT_2_ROUNDS: { kind: 'POST_EFFECT_ROUNDS', intervalRounds: 2, maxUsesPerCombat: null },
  POST_EFFECT_3_ROUNDS: { kind: 'POST_EFFECT_ROUNDS', intervalRounds: 3, maxUsesPerCombat: null },
  ONCE_PER_COMBAT: { kind: 'PER_COMBAT', intervalRounds: 0, maxUsesPerCombat: 1 },
  TWICE_PER_COMBAT: { kind: 'PER_COMBAT', intervalRounds: 0, maxUsesPerCombat: 2 },
} as const satisfies Record<string, CooldownSpec>;

export const EXEMPT_NCA_COMMAND_IDS: ReadonlySet<string> = new Set([
  'general/comandos/equipar-arma',
  'general/comandos/desequipar-arma',
  'general/comandos/intercambiar-arma',
  'general/comandos/saltar',
]);

export const EVASION_COMMAND_ID = 'general/comandos/evadir';
