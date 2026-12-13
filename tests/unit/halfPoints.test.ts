import { describe, expect, it } from 'vitest';
import {
  clampHalfPoints,
  formatStatValue,
  formatTotalPoints,
  fromHalfPoints,
  isValidStatValue,
  stepStatValue,
  toHalfPoints,
} from '../../src/rules';

describe('isValidStatValue', () => {
  it.each([0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5])('accepts %s', (v) => {
    expect(isValidStatValue(v)).toBe(true);
  });

  it.each([0, -0.5, 0.25, 1.3, 5.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'rejects %s',
    (v) => {
      expect(isValidStatValue(v)).toBe(false);
    },
  );
});

describe('half-point conversion', () => {
  it('converts to and from half-points', () => {
    expect(toHalfPoints(0.5)).toBe(1);
    expect(toHalfPoints(5)).toBe(10);
    expect(fromHalfPoints(9)).toBe(4.5);
    expect(fromHalfPoints(71)).toBe(35.5);
  });

  it('clamps to [1, 10]', () => {
    expect(clampHalfPoints(0)).toBe(1);
    expect(clampHalfPoints(-3)).toBe(1);
    expect(clampHalfPoints(5)).toBe(5);
    expect(clampHalfPoints(11)).toBe(10);
  });
});

describe('stepStatValue', () => {
  it('steps by 0.5 in both directions', () => {
    expect(stepStatValue(2, 1)).toBe(2.5);
    expect(stepStatValue(2, -1)).toBe(1.5);
  });

  it('clamps at 0.5 and 5.0', () => {
    expect(stepStatValue(0.5, -1)).toBe(0.5);
    expect(stepStatValue(5, 1)).toBe(5);
  });

  it('has zero float drift across repeated steps', () => {
    let v = 0.5;
    for (let i = 0; i < 20; i++) v = stepStatValue(v, 1);
    expect(v).toBe(5);
    for (let i = 0; i < 7; i++) v = stepStatValue(v, -1);
    expect(v).toBe(1.5);
    for (let i = 0; i < 20; i++) v = stepStatValue(v, -1);
    expect(v).toBe(0.5);
  });

  it('recovers from non-finite input', () => {
    expect(stepStatValue(Number.NaN, 1)).toBe(1);
  });
});

describe('formatting', () => {
  it('formats stat values with one decimal', () => {
    expect(formatStatValue(0.5)).toBe('0.5');
    expect(formatStatValue(3)).toBe('3.0');
    expect(formatStatValue(4.5)).toBe('4.5');
    expect(formatStatValue(5)).toBe('5.0');
  });

  it('formats totals compactly', () => {
    expect(formatTotalPoints(4)).toBe('4');
    expect(formatTotalPoints(15)).toBe('15');
    expect(formatTotalPoints(15.5)).toBe('15.5');
    expect(formatTotalPoints(35.5)).toBe('35.5');
  });
});
