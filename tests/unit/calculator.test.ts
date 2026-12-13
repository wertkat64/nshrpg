import { describe, expect, it } from 'vitest';
import { calculateCharacterStats, INITIAL_STATS, type StatsMap } from '../../src/rules';

function stats(overrides: Partial<StatsMap>): StatsMap {
  return { ...INITIAL_STATS, ...overrides };
}

describe('calculateCharacterStats: initial state', () => {
  it('starts incomplete at total 4 with baseline derived values', () => {
    const r = calculateCharacterStats(INITIAL_STATS);
    expect(r.total).toBe(4);
    expect(r.totalHalf).toBe(8);
    expect(r.pointsToMin).toBe(11);
    expect(r.pointsOverMax).toBe(0);
    expect(r.rank.code).toBe('INCOMPLETE');
    expect(r.isValid).toBe(false);
    expect(r.issues.map((i) => i.code)).toEqual(['TOTAL_BELOW_MIN']);
    expect(r.derived).toEqual({ vit: 1575, ch: 75, speed: 5, resPercent: 0, ref: 1, per: 1 });
    expect(r.specialEffects).toEqual({
      supplementaryItems: 0,
      equipmentSlots: 1,
      oneHandedSeals: false,
    });
  });
});

describe('calculateCharacterStats: valid builds per rank', () => {
  const builds: Array<[string, Partial<StatsMap>, number, string]> = [
    // D: 15
    ['D', { NIN: 2, TAI: 2, GEN: 2, INT: 2, FUE: 2, AGI: 2, SM: 1.5, ESTAMINA: 1.5 }, 15, 'D'],
    // C: 16 with one 4.0
    ['C', { NIN: 4, TAI: 2, GEN: 2, INT: 2, FUE: 2, AGI: 1.5, SM: 1.5, ESTAMINA: 1 }, 16, 'C'],
    // B low: 20 with one 5.0
    ['B low', { NIN: 5, TAI: 2, GEN: 2, INT: 2, FUE: 3, AGI: 2, SM: 2, ESTAMINA: 2 }, 20, 'B'],
    // B high: 24 with two 4.5 + one 5.0
    ['B high', { NIN: 4.5, TAI: 4.5, GEN: 5, INT: 2, FUE: 2, AGI: 2, SM: 2, ESTAMINA: 2 }, 24, 'B'],
    // A option 1: 26 with four 4.5 + one 5.0
    ['A opt 1', { NIN: 4.5, TAI: 4.5, GEN: 4.5, INT: 4.5, FUE: 5, AGI: 1, SM: 1, ESTAMINA: 1 }, 26, 'A'],
    // A option 2: 26 with two 4.5 + two 5.0
    ['A opt 2', { NIN: 4.5, TAI: 4.5, GEN: 5, INT: 5, FUE: 2, AGI: 2, SM: 1.5, ESTAMINA: 1.5 }, 26, 'A'],
    // S: 35.5 free
    ['S', { NIN: 5, TAI: 5, GEN: 5, INT: 5, FUE: 5, AGI: 5, SM: 5, ESTAMINA: 0.5 }, 35.5, 'S'],
  ];

  it.each(builds)('%s build is valid', (_name, overrides, total, rank) => {
    const r = calculateCharacterStats(stats(overrides));
    expect(r.total).toBe(total);
    expect(r.rank.code).toBe(rank);
    expect(r.issues).toEqual([]);
    expect(r.isValid).toBe(true);
  });

  it('S build computes high derived values and one-handed seals', () => {
    const r = calculateCharacterStats(
      stats({ NIN: 5, TAI: 5, GEN: 5, INT: 5, FUE: 5, AGI: 5, SM: 5, ESTAMINA: 0.5 }),
    );
    expect(r.derived).toEqual({ vit: 2250, ch: 300, speed: 10, resPercent: 25, ref: 3, per: 3 });
    expect(r.specialEffects).toEqual({
      supplementaryItems: 5,
      equipmentSlots: 6,
      oneHandedSeals: true,
    });
    expect(r.highStatCounts.at50).toBe(7);
  });

  it('reports over-limit totals', () => {
    const r = calculateCharacterStats(
      stats({ NIN: 5, TAI: 5, GEN: 5, INT: 5, FUE: 5, AGI: 5, SM: 5, ESTAMINA: 1 }),
    );
    expect(r.rank.code).toBe('OVER_LIMIT');
    expect(r.pointsOverMax).toBe(0.5);
    expect(r.issues.map((i) => i.code)).toEqual(['TOTAL_ABOVE_MAX']);
  });
});

describe('calculateCharacterStats: malformed input', () => {
  it.each([0, 5.5, 1.2, Number.NaN, Number.POSITIVE_INFINITY, -1])(
    'flags STAT_INVALID for %s without NaN outputs',
    (bad) => {
      const r = calculateCharacterStats(stats({ FUE: bad, AGI: bad }));
      expect(r.isValid).toBe(false);
      const invalid = r.issues.filter((i) => i.code === 'STAT_INVALID');
      expect(invalid).toEqual([
        {
          code: 'STAT_INVALID',
          severity: 'error',
          statKeys: ['FUE'],
          params: { statKey: 'FUE' },
        },
        {
          code: 'STAT_INVALID',
          severity: 'error',
          statKeys: ['AGI'],
          params: { statKey: 'AGI' },
        },
      ]);
      for (const v of Object.values(r.derived)) expect(Number.isNaN(v)).toBe(false);
      for (const v of Object.values(r.specialEffects)) expect(Number.isNaN(v)).toBe(false);
      expect(Number.isFinite(r.total)).toBe(true);
    },
  );

  it('clamps non-finite stats to 0.5 for derived calculation', () => {
    const r = calculateCharacterStats(stats({ FUE: Number.NaN }));
    expect(r.derived.vit).toBe(1575);
  });

  it('clamps out-of-range stats for derived calculation', () => {
    const r = calculateCharacterStats(stats({ FUE: 5.5 }));
    expect(r.derived.vit).toBe(2250);
  });
});
