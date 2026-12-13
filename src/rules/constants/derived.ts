/** All derived formulas operate on integer half-points (value * 2). */

// VIT = VIT_BASE + fueHalf * VIT_PER_FUE_HALF  (1575 .. 2250)
export const VIT_BASE = 1500;
export const VIT_PER_FUE_HALF = 75;

// CH = estaminaHalf * 50 + smHalf * 25  (== ESTAMINA * 100 + SM * 50)
export const CH_PER_ESTAMINA_HALF = 50;
export const CH_PER_SM_HALF = 25;

// Speed = SPEED_BASE + floor(agiHalf / 2)  (5 .. 10)
export const SPEED_BASE = 5;

/** Threshold tables: first entry whose minHalf <= statHalf wins (ordered descending). */
export interface ThresholdEntry<T> {
  readonly minHalf: number;
  readonly value: T;
}

export const RES_THRESHOLDS: readonly ThresholdEntry<0 | 10 | 20 | 25>[] = [
  { minHalf: 10, value: 25 }, // 5.0
  { minHalf: 9, value: 20 }, // 4.5
  { minHalf: 6, value: 10 }, // 3.0 .. 4.0
  { minHalf: 0, value: 0 }, // < 3.0
];

export const REF_THRESHOLDS: readonly ThresholdEntry<1 | 2 | 3>[] = [
  { minHalf: 9, value: 3 }, // >= 4.5
  { minHalf: 6, value: 2 }, // 3.0 .. 4.0
  { minHalf: 0, value: 1 }, // < 3.0
];

export const PER_THRESHOLDS: readonly ThresholdEntry<1 | 2 | 3>[] = [
  { minHalf: 9, value: 3 }, // >= 4.5
  { minHalf: 6, value: 2 }, // 3.0 .. 4.0
  { minHalf: 0, value: 1 }, // < 3.0
];

export const SPECIAL_EFFECTS = {
  /** Equipment slots = BASE + floor(FUE). */
  EQUIPMENT_SLOTS_BASE: 1,
  /** One-handed seals unlock at SM === 5.0. */
  ONE_HANDED_SEALS_SM_HALF: 10,
} as const;
