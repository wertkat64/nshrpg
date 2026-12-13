import { describe, expect, it } from 'vitest';
import { resolveRank, validateRankRestrictions, type RankCode } from '../../src/rules';
import { buildStatsHalf, sumHalf } from './helpers';

describe('resolveRank boundaries', () => {
  const cases: Array<[number, RankCode, string | null]> = [
    [4.0, 'INCOMPLETE', null],
    [14.5, 'INCOMPLETE', null],
    [15.0, 'D', null],
    [15.5, 'D', null],
    [16.0, 'C', null],
    [19.5, 'C', null],
    [20.0, 'B', '20*'],
    [23.5, 'B', '20*'],
    [24.0, 'B', '20*'],
    [25.5, 'B', '20*'],
    [26.0, 'A', '26*'],
    [30.5, 'A', '26*'],
    [31.0, 'S', '31*'],
    [35.5, 'S', '31*'],
    [36.0, 'OVER_LIMIT', null],
    [40.0, 'OVER_LIMIT', null],
  ];

  it.each(cases)('total %s -> %s (%s)', (total, code, promo) => {
    const rank = resolveRank(total * 2);
    expect(rank.code).toBe(code);
    expect(rank.promotionMarker).toBe(promo);
  });

  it('maps every reachable total to exactly one rank with no gaps', () => {
    for (let half = 8; half <= 80; half++) {
      const rank = resolveRank(half);
      expect(half).toBeGreaterThanOrEqual(rank.minHalf);
      expect(half).toBeLessThanOrEqual(rank.maxHalf);
    }
  });

  it('exposes display bounds, codes, and promotion thresholds', () => {
    const b = resolveRank(40);
    expect(b.code).toBe('B');
    expect(b.minDisplay).toBe(20);
    expect(b.maxDisplay).toBe(25.5);
    expect(b.promotionAt).toBe(20);
    expect(resolveRank(10).code).toBe('INCOMPLETE');
    expect(resolveRank(75).code).toBe('OVER_LIMIT');
  });

  it('returns tier-specific ruleSummaryCode for Rank B', () => {
    expect(resolveRank(47).ruleSummaryCode).toBe('RANK_B_LOW');
    expect(resolveRank(48).ruleSummaryCode).toBe('RANK_B_HIGH');
  });
});

function issueCodes(at45: number, at50: number, totalHalf: number): string[] {
  const statsHalf = buildStatsHalf(at45, at50, totalHalf);
  expect(sumHalf(statsHalf)).toBe(totalHalf);
  return validateRankRestrictions(statsHalf, totalHalf).map((i) => i.code);
}

describe('cap restrictions: total < 20', () => {
  it.each([20, 30, 32, 39])('all <= 4.0 is valid cap-wise at totalHalf %s', (t) => {
    expect(issueCodes(0, 0, t)).not.toContain('CAP_UNDER_RANK_B');
  });

  it.each([
    [1, 0, 32],
    [0, 1, 32],
    [1, 0, 30],
    [0, 1, 39],
  ])('(%s x 4.5, %s x 5.0) at totalHalf %s is invalid', (a, b, t) => {
    expect(issueCodes(a, b, t)).toEqual(['CAP_UNDER_RANK_B']);
  });

  it('emits both TOTAL_BELOW_MIN and CAP_UNDER_RANK_B under 15 with a high stat', () => {
    expect(issueCodes(1, 0, 20)).toEqual(['TOTAL_BELOW_MIN', 'CAP_UNDER_RANK_B']);
  });
});

describe('cap restrictions: Rank B 20 – 23.5', () => {
  it.each([
    [0, 0],
    [2, 0],
    [1, 0],
    [0, 1],
  ])('(%s, %s) valid', (a, b) => {
    expect(issueCodes(a, b, 40)).toEqual([]);
    expect(issueCodes(a, b, 47)).toEqual([]);
  });

  it.each([
    [3, 0],
    [0, 2],
    [1, 1],
    [2, 1],
  ])('(%s, %s) invalid', (a, b) => {
    expect(issueCodes(a, b, 44)).toEqual(['CAP_RANK_B_LOW']);
  });

  it('reports affected stat keys and structured counts', () => {
    const statsHalf = buildStatsHalf(1, 1, 40);
    const [issue] = validateRankRestrictions(statsHalf, 40);
    expect(issue).toEqual({
      code: 'CAP_RANK_B_LOW',
      severity: 'error',
      statKeys: ['NIN', 'TAI'],
      params: { at45: 1, at50: 1 },
    });
  });
});

describe('cap restrictions: Rank B 24 – 25.5', () => {
  it.each([
    [2, 1],
    [1, 1],
    [2, 0],
    [0, 1],
  ])('(%s, %s) valid', (a, b) => {
    expect(issueCodes(a, b, 48)).toEqual([]);
    expect(issueCodes(a, b, 51)).toEqual([]);
  });

  it.each([
    [3, 0],
    [0, 2],
    [3, 1],
  ])('(%s, %s) invalid', (a, b) => {
    expect(issueCodes(a, b, 50)).toEqual(['CAP_RANK_B_HIGH']);
  });
});

describe('cap restrictions: Rank A 26 – 30.5', () => {
  it.each([
    [4, 1],
    [4, 0],
    [2, 2],
    [0, 2],
    [3, 1],
  ])('(%s, %s) valid', (a, b) => {
    expect(issueCodes(a, b, 55)).toEqual([]);
  });

  it.each([
    [3, 2],
    [4, 2],
    [5, 0],
    [0, 3],
  ])('(%s, %s) invalid', (a, b) => {
    expect(issueCodes(a, b, 58)).toEqual(['CAP_RANK_A']);
  });
});

describe('cap restrictions: Rank S 31 – 35.5', () => {
  it.each([
    [0, 6, 62],
    [0, 6, 71],
    [6, 1, 65],
    [2, 4, 66],
  ])('(%s, %s) at totalHalf %s is free assignment', (a, b, t) => {
    expect(issueCodes(a, b, t)).toEqual([]);
  });
});

describe('total bounds', () => {
  it('emits TOTAL_ABOVE_MAX over 35.5 with structured params', () => {
    const issues = validateRankRestrictions(buildStatsHalf(0, 7, 72), 72);
    expect(issues).toEqual([
      {
        code: 'TOTAL_ABOVE_MAX',
        severity: 'error',
        params: { total: '36', pointsOverMax: '0.5' },
      },
    ]);
  });

  it('emits TOTAL_BELOW_MIN with structured params', () => {
    const issues = validateRankRestrictions(buildStatsHalf(0, 0, 8), 8);
    expect(issues).toEqual([
      {
        code: 'TOTAL_BELOW_MIN',
        severity: 'error',
        params: { total: '4', pointsToMin: '11' },
      },
    ]);
  });
});
