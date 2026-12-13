import {
  HALF_POINT_MULTIPLIER,
  MAX_STAT_HALF,
  MIN_STAT_HALF,
} from './constants/stats';

/** True iff value is a finite multiple of 0.5 within [0.5, 5.0]. */
export function isValidStatValue(value: number): boolean {
  if (typeof value !== 'number' || !Number.isFinite(value)) return false;
  const half = value * HALF_POINT_MULTIPLIER;
  return Number.isInteger(half) && half >= MIN_STAT_HALF && half <= MAX_STAT_HALF;
}

/** Expects a validated stat value. */
export function toHalfPoints(value: number): number {
  return Math.round(value * HALF_POINT_MULTIPLIER);
}

export function fromHalfPoints(halfPoints: number): number {
  return halfPoints / HALF_POINT_MULTIPLIER;
}

export function clampHalfPoints(halfPoints: number): number {
  return Math.min(MAX_STAT_HALF, Math.max(MIN_STAT_HALF, halfPoints));
}

/** Safe UI stepper: always returns a valid stat value with zero float drift. */
export function stepStatValue(current: number, deltaHalfSteps: -1 | 1): number {
  const currentHalf = Number.isFinite(current) ? toHalfPoints(current) : MIN_STAT_HALF;
  return fromHalfPoints(clampHalfPoints(currentHalf + deltaHalfSteps));
}

/** Always one decimal: "0.5", "3.0", "5.0". */
export function formatStatValue(value: number): string {
  return value.toFixed(1);
}

/** Compact: "15", "20", "15.5", "35.5". */
export function formatTotalPoints(total: number): string {
  return Number.isInteger(total) ? String(total) : total.toFixed(1);
}
