import type { StatKey, StatsMap } from '../types';

export const HALF_POINT_MULTIPLIER = 2;
export const MIN_STAT_HALF = 1; // 0.5
export const MAX_STAT_HALF = 10; // 5.0
export const STEP_STAT_HALF = 1; // 0.5

export const MIN_STAT_VALUE = MIN_STAT_HALF / HALF_POINT_MULTIPLIER;
export const MAX_STAT_VALUE = MAX_STAT_HALF / HALF_POINT_MULTIPLIER;
export const STEP_STAT_VALUE = STEP_STAT_HALF / HALF_POINT_MULTIPLIER;

export const STAT_KEYS: readonly StatKey[] = [
  'NIN',
  'TAI',
  'GEN',
  'INT',
  'FUE',
  'AGI',
  'SM',
  'ESTAMINA',
];

export const INITIAL_STAT_VALUE = MIN_STAT_VALUE;

export const INITIAL_STATS: Readonly<StatsMap> = {
  NIN: INITIAL_STAT_VALUE,
  TAI: INITIAL_STAT_VALUE,
  GEN: INITIAL_STAT_VALUE,
  INT: INITIAL_STAT_VALUE,
  FUE: INITIAL_STAT_VALUE,
  AGI: INITIAL_STAT_VALUE,
  SM: INITIAL_STAT_VALUE,
  ESTAMINA: INITIAL_STAT_VALUE,
};
