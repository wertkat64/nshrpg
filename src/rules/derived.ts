import {
  CH_PER_ESTAMINA_HALF,
  CH_PER_SM_HALF,
  PER_THRESHOLDS,
  REF_THRESHOLDS,
  RES_THRESHOLDS,
  SPECIAL_EFFECTS,
  SPEED_BASE,
  VIT_BASE,
  VIT_PER_FUE_HALF,
  type ThresholdEntry,
} from './constants/derived';
import { HALF_POINT_MULTIPLIER } from './constants/stats';
import type { DerivedAttributes, SpecialEffects, StatsHalfMap } from './types';

function lookupThreshold<T>(table: readonly ThresholdEntry<T>[], statHalf: number): T {
  const entry = table.find((t) => statHalf >= t.minHalf) ?? table[table.length - 1];
  if (!entry) throw new Error('Threshold table must not be empty');
  return entry.value;
}

/** Integer part of a stat expressed in half-points (e.g. 3.5 -> 3). */
function wholePoints(statHalf: number): number {
  return Math.floor(statHalf / HALF_POINT_MULTIPLIER);
}

export function calculateDerivedAttributes(statsHalf: StatsHalfMap): DerivedAttributes {
  return {
    vit: VIT_BASE + statsHalf.FUE * VIT_PER_FUE_HALF,
    ch: statsHalf.ESTAMINA * CH_PER_ESTAMINA_HALF + statsHalf.SM * CH_PER_SM_HALF,
    speed: SPEED_BASE + wholePoints(statsHalf.AGI),
    resPercent: lookupThreshold(RES_THRESHOLDS, statsHalf.FUE),
    ref: lookupThreshold(REF_THRESHOLDS, statsHalf.AGI),
    per: lookupThreshold(PER_THRESHOLDS, statsHalf.INT),
  };
}

export function calculateSpecialEffects(statsHalf: StatsHalfMap): SpecialEffects {
  return {
    supplementaryItems: wholePoints(statsHalf.INT),
    equipmentSlots: SPECIAL_EFFECTS.EQUIPMENT_SLOTS_BASE + wholePoints(statsHalf.FUE),
    oneHandedSeals: statsHalf.SM === SPECIAL_EFFECTS.ONE_HANDED_SEALS_SM_HALF,
  };
}
