import { describe, expect, it } from 'vitest';
import {
  calculateDerivedAttributes,
  calculateSpecialEffects,
  STAT_KEYS,
  type StatKey,
  type StatsHalfMap,
} from '../../src/rules';

function half(overrides: Partial<Record<StatKey, number>>): StatsHalfMap {
  const map = {} as StatsHalfMap;
  for (const k of STAT_KEYS) map[k] = (overrides[k] ?? 0.5) * 2;
  return map;
}

describe('calculateDerivedAttributes', () => {
  it.each([
    [0.5, 1575],
    [1, 1650],
    [3, 1950],
    [5, 2250],
  ])('VIT: FUE %s -> %s', (fue, vit) => {
    expect(calculateDerivedAttributes(half({ FUE: fue })).vit).toBe(vit);
  });

  it.each([
    [0.5, 0.5, 75],
    [3.5, 2.5, 475],
    [5, 5, 750],
  ])('CH: ESTAMINA %s, SM %s -> %s', (estamina, sm, ch) => {
    expect(calculateDerivedAttributes(half({ ESTAMINA: estamina, SM: sm })).ch).toBe(ch);
  });

  it.each([
    [0.5, 5],
    [1, 6],
    [1.5, 6],
    [4.5, 9],
    [5, 10],
  ])('Speed: AGI %s -> %s', (agi, speed) => {
    expect(calculateDerivedAttributes(half({ AGI: agi })).speed).toBe(speed);
  });

  it.each([
    [2.5, 0],
    [3, 10],
    [4, 10],
    [4.5, 20],
    [5, 25],
  ])('RES: FUE %s -> %s%%', (fue, res) => {
    expect(calculateDerivedAttributes(half({ FUE: fue })).resPercent).toBe(res);
  });

  it.each([
    [2.5, 1],
    [3, 2],
    [4, 2],
    [4.5, 3],
    [5, 3],
  ])('REF: AGI %s -> %s', (agi, ref) => {
    expect(calculateDerivedAttributes(half({ AGI: agi })).ref).toBe(ref);
  });

  it.each([
    [2.5, 1],
    [3, 2],
    [4, 2],
    [4.5, 3],
    [5, 3],
  ])('PER: INT %s -> %s', (int, per) => {
    expect(calculateDerivedAttributes(half({ INT: int })).per).toBe(per);
  });
});

describe('calculateSpecialEffects', () => {
  it.each([
    [0.5, 0],
    [3.5, 3],
    [5, 5],
  ])('INT %s -> %s supplementary items', (int, items) => {
    expect(calculateSpecialEffects(half({ INT: int })).supplementaryItems).toBe(items);
  });

  it.each([
    [0.5, 1],
    [2.5, 3],
    [5, 6],
  ])('FUE %s -> %s equipment slots', (fue, slots) => {
    expect(calculateSpecialEffects(half({ FUE: fue })).equipmentSlots).toBe(slots);
  });

  it.each([
    [4.5, false],
    [5, true],
  ])('SM %s -> one-handed seals %s', (sm, active) => {
    expect(calculateSpecialEffects(half({ SM: sm })).oneHandedSeals).toBe(active);
  });
});
