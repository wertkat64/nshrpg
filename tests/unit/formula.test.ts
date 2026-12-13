import { describe, expect, it } from 'vitest';
import {
  evaluateTechniqueFormula,
  formatFormulaValue,
  INITIAL_STATS,
  MAX_FORMULA_DEPTH,
  MAX_FORMULA_LENGTH,
  type StatsMap,
} from '../../src/rules';

const SAMPLE_STATS: StatsMap = {
  NIN: 5.0,
  TAI: 5.0,
  GEN: 3.5,
  INT: 2.5,
  FUE: 4.0,
  AGI: 4.5,
  SM: 3.0,
  ESTAMINA: 1.5,
};

describe('evaluateTechniqueFormula (STAT × 100)', () => {
  it('evaluates official NSHRPG damage/defense formulas accurately', () => {
    const taijutsu = evaluateTechniqueFormula('(TAI * 0.5) + (FUE * 0.6)', SAMPLE_STATS);
    expect(taijutsu.status).toBe('ok');
    expect(taijutsu.value).toBe(490);
    expect(taijutsu.formattedValue).toBe('490');

    const katonDot = evaluateTechniqueFormula('NIN * 1.10', SAMPLE_STATS);
    expect(katonDot.status).toBe('ok');
    expect(katonDot.value).toBe(550);
    expect(katonDot.formattedValue).toBe('550');

    const katonComma = evaluateTechniqueFormula('NIN * 1,10', SAMPLE_STATS);
    expect(katonComma.status).toBe('ok');
    expect(katonComma.value).toBe(550);
    expect(katonComma.formattedValue).toBe('550');
  });

  it('supports all 8 STAT identifiers case-insensitively', () => {
    const cases: Array<[string, number]> = [
      ['nin', 500],
      ['TAI', 500],
      ['Gen', 350],
      ['iNt', 250],
      ['fue', 400],
      ['aGi', 450],
      ['sm', 300],
      ['estamina', 150],
    ];
    for (const [expr, expected] of cases) {
      const res = evaluateTechniqueFormula(expr, SAMPLE_STATS);
      expect(res.status).toBe('ok');
      expect(res.value).toBe(expected);
    }
  });

  it('respects operator precedence, parentheses, unary signs, and leading decimals', () => {
    expect(evaluateTechniqueFormula('100 + 50 * 2', INITIAL_STATS).value).toBe(200);
    expect(evaluateTechniqueFormula('(100 + 50) * 2', INITIAL_STATS).value).toBe(300);
    expect(evaluateTechniqueFormula('((TAI + FUE) * .5) - 100', SAMPLE_STATS).value).toBe(350);
    expect(evaluateTechniqueFormula('NIN * ,5', SAMPLE_STATS).value).toBe(250);
    expect(evaluateTechniqueFormula('-ESTAMINA + 200', SAMPLE_STATS).value).toBe(50);
    expect(evaluateTechniqueFormula('+SM + --100', SAMPLE_STATS).value).toBe(400);
    expect(evaluateTechniqueFormula('NIN - NIN', SAMPLE_STATS).formattedValue).toBe('0');
  });

  it('returns empty status for blank formulas', () => {
    for (const blank of ['', '   ', '\t\n']) {
      const res = evaluateTechniqueFormula(blank, SAMPLE_STATS);
      expect(res).toEqual({
        status: 'empty',
        value: null,
        formattedValue: null,
        errorCode: null,
        token: null,
      });
    }
  });

  it('rounds repeating decimals cleanly to at most 2 decimal places', () => {
    const res = evaluateTechniqueFormula('NIN / 3', SAMPLE_STATS);
    expect(res.status).toBe('ok');
    expect(res.value).toBe(166.67);
    expect(res.formattedValue).toBe('166.67');

    expect(formatFormulaValue(490)).toBe('490');
    expect(formatFormulaValue(550.0000000000001)).toBe('550');
    expect(formatFormulaValue(125.5)).toBe('125.5');
    expect(formatFormulaValue(33.3333)).toBe('33.33');
    expect(formatFormulaValue(-0)).toBe('0');
  });

  it('falls back invalid stats safely to 0.5 (50)', () => {
    const badStats = { ...INITIAL_STATS, NIN: Number.NaN };
    const res = evaluateTechniqueFormula('NIN * 2', badStats);
    expect(res.status).toBe('ok');
    expect(res.value).toBe(100);
  });

  it('rejects division by zero and unknown STAT / injection attempts with structured errorCode and token', () => {
    expect(evaluateTechniqueFormula('NIN / 0', SAMPLE_STATS)).toEqual({
      status: 'error',
      value: null,
      formattedValue: null,
      errorCode: 'DIVISION_BY_ZERO',
      token: null,
    });
    expect(evaluateTechniqueFormula('NIN / (2 - 2)', SAMPLE_STATS).errorCode).toBe(
      'DIVISION_BY_ZERO',
    );
    expect(evaluateTechniqueFormula('ATK * 2', SAMPLE_STATS)).toEqual({
      status: 'error',
      value: null,
      formattedValue: null,
      errorCode: 'UNKNOWN_STAT',
      token: 'ATK',
    });
    expect(evaluateTechniqueFormula('window', SAMPLE_STATS).errorCode).toBe('UNKNOWN_STAT');
    expect(evaluateTechniqueFormula('constructor', SAMPLE_STATS).errorCode).toBe('UNKNOWN_STAT');
    expect(evaluateTechniqueFormula('NIN; alert(1)', SAMPLE_STATS)).toEqual({
      status: 'error',
      value: null,
      formattedValue: null,
      errorCode: 'INVALID_CHARACTER',
      token: ';',
    });
    expect(evaluateTechniqueFormula('NIN + $100', SAMPLE_STATS)).toEqual({
      status: 'error',
      value: null,
      formattedValue: null,
      errorCode: 'INVALID_CHARACTER',
      token: '$',
    });
  });

  it('rejects malformed numbers, unmatched/empty parens, trailing tokens, and limits', () => {
    expect(evaluateTechniqueFormula('1.2.3', SAMPLE_STATS)).toEqual({
      status: 'error',
      value: null,
      formattedValue: null,
      errorCode: 'INVALID_NUMBER',
      token: '1.2.3',
    });
    expect(evaluateTechniqueFormula('1,2,3', SAMPLE_STATS).errorCode).toBe('INVALID_NUMBER');
    expect(evaluateTechniqueFormula('.', SAMPLE_STATS).errorCode).toBe('INVALID_NUMBER');

    expect(evaluateTechniqueFormula('(NIN + 1', SAMPLE_STATS).errorCode).toBe('UNMATCHED_PAREN');
    expect(evaluateTechniqueFormula('NIN + 1)', SAMPLE_STATS).errorCode).toBe('UNMATCHED_PAREN');

    expect(evaluateTechniqueFormula('()', SAMPLE_STATS).errorCode).toBe('SYNTAX_ERROR');
    expect(evaluateTechniqueFormula('NIN 5', SAMPLE_STATS).errorCode).toBe('SYNTAX_ERROR');
    expect(evaluateTechniqueFormula('NIN +', SAMPLE_STATS).errorCode).toBe('SYNTAX_ERROR');

    const overLen = 'NIN + '.repeat(40);
    expect(overLen.length).toBeGreaterThan(MAX_FORMULA_LENGTH);
    expect(evaluateTechniqueFormula(overLen, SAMPLE_STATS).errorCode).toBe('FORMULA_TOO_LONG');

    const okDepth = '('.repeat(MAX_FORMULA_DEPTH) + 'NIN' + ')'.repeat(MAX_FORMULA_DEPTH);
    expect(evaluateTechniqueFormula(okDepth, SAMPLE_STATS).status).toBe('ok');

    const tooDeep =
      '('.repeat(MAX_FORMULA_DEPTH + 1) + 'NIN' + ')'.repeat(MAX_FORMULA_DEPTH + 1);
    expect(evaluateTechniqueFormula(tooDeep, SAMPLE_STATS).errorCode).toBe('MAX_DEPTH_EXCEEDED');

    expect(evaluateTechniqueFormula('1e308 * 1e308', SAMPLE_STATS).status).toBe('error');
  });
});
