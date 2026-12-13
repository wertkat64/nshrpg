import { describe, expect, it } from 'vitest';
import {
  evaluateCooldownStatus,
  extractCatalogCooldownPresets,
  formatCooldownSpecShort,
} from '../../src/combat/engine/cooldowns';
import type { CooldownSpec } from '../../src/combat/types';

describe('combatCooldowns', () => {
  it('evaluates INTERVAL_ROUNDS with direct round math (2R -> R3, 3R -> R4, 4R -> R5)', () => {
    const spec2: CooldownSpec = {
      kind: 'INTERVAL_ROUNDS',
      intervalRounds: 2,
      maxUsesPerCombat: null,
    };
    expect(
      evaluateCooldownStatus({ spec: spec2, usedAtRound: 1, endedAtRound: null, usesCount: 1 }, 1),
    ).toMatchObject({ isAvailable: false, roundsRemaining: 2, availableAtRound: 3 });
    expect(
      evaluateCooldownStatus({ spec: spec2, usedAtRound: 1, endedAtRound: null, usesCount: 1 }, 2),
    ).toMatchObject({ isAvailable: false, roundsRemaining: 1, availableAtRound: 3 });
    expect(
      evaluateCooldownStatus({ spec: spec2, usedAtRound: 1, endedAtRound: null, usesCount: 1 }, 3),
    ).toMatchObject({ isAvailable: true, roundsRemaining: 0, availableAtRound: 3 });

    const spec3: CooldownSpec = {
      kind: 'INTERVAL_ROUNDS',
      intervalRounds: 3,
      maxUsesPerCombat: null,
    };
    expect(
      evaluateCooldownStatus({ spec: spec3, usedAtRound: 1, endedAtRound: null, usesCount: 1 }, 3),
    ).toMatchObject({ isAvailable: false, roundsRemaining: 1, availableAtRound: 4 });
    expect(
      evaluateCooldownStatus({ spec: spec3, usedAtRound: 1, endedAtRound: null, usesCount: 1 }, 4).isAvailable,
    ).toBe(true);

    const spec4: CooldownSpec = {
      kind: 'INTERVAL_ROUNDS',
      intervalRounds: 4,
      maxUsesPerCombat: null,
    };
    expect(
      evaluateCooldownStatus({ spec: spec4, usedAtRound: 1, endedAtRound: null, usesCount: 1 }, 4),
    ).toMatchObject({ isAvailable: false, roundsRemaining: 1, availableAtRound: 5 });
    expect(
      evaluateCooldownStatus({ spec: spec4, usedAtRound: 1, endedAtRound: null, usesCount: 1 }, 5).isAvailable,
    ).toBe(true);
  });

  it('handles POST_EFFECT_ROUNDS sustained state and post-end countdown (R2 + 2R = R4)', () => {
    const spec: CooldownSpec = {
      kind: 'POST_EFFECT_ROUNDS',
      intervalRounds: 2,
      maxUsesPerCombat: null,
    };

    expect(
      evaluateCooldownStatus({ spec, usedAtRound: 1, endedAtRound: null, usesCount: 1 }, 2),
    ).toMatchObject({
      isAvailable: false,
      isSustainedActive: true,
      availableAtRound: null,
    });

    expect(
      evaluateCooldownStatus({ spec, usedAtRound: 1, endedAtRound: 2, usesCount: 1 }, 3),
    ).toMatchObject({
      isAvailable: false,
      isSustainedActive: false,
      roundsRemaining: 1,
      availableAtRound: 4,
    });

    expect(
      evaluateCooldownStatus({ spec, usedAtRound: 1, endedAtRound: 2, usesCount: 1 }, 4),
    ).toMatchObject({
      isAvailable: true,
      isSustainedActive: false,
      roundsRemaining: 0,
      availableAtRound: 4,
    });
  });

  it('handles PER_COMBAT 1xC and 2xC exhaustion and same-round lock', () => {
    const spec1: CooldownSpec = { kind: 'PER_COMBAT', intervalRounds: 0, maxUsesPerCombat: 1 };
    expect(
      evaluateCooldownStatus({ spec: spec1, usedAtRound: 1, endedAtRound: null, usesCount: 1 }, 4),
    ).toMatchObject({ isAvailable: false, isExhausted: true, availableAtRound: null });

    const spec2: CooldownSpec = { kind: 'PER_COMBAT', intervalRounds: 0, maxUsesPerCombat: 2 };
    expect(
      evaluateCooldownStatus({ spec: spec2, usedAtRound: 1, endedAtRound: null, usesCount: 1 }, 1),
    ).toMatchObject({ isAvailable: false, isExhausted: false, availableAtRound: 2 });
    expect(
      evaluateCooldownStatus({ spec: spec2, usedAtRound: 1, endedAtRound: null, usesCount: 1 }, 2).isAvailable,
    ).toBe(true);
    expect(
      evaluateCooldownStatus({ spec: spec2, usedAtRound: 2, endedAtRound: null, usesCount: 2 }, 3),
    ).toMatchObject({ isAvailable: false, isExhausted: true });
  });

  it('formats short cooldown labels and extracts presets from Spanish catalog text', () => {
    expect(formatCooldownSpecShort({ kind: 'NONE', intervalRounds: 0, maxUsesPerCombat: null })).toBe('—');
    expect(formatCooldownSpecShort({ kind: 'INTERVAL_ROUNDS', intervalRounds: 3, maxUsesPerCombat: null })).toBe('3R');
    expect(formatCooldownSpecShort({ kind: 'POST_EFFECT_ROUNDS', intervalRounds: 2, maxUsesPerCombat: null })).toBe('2R+');
    expect(formatCooldownSpecShort({ kind: 'PER_COMBAT', intervalRounds: 0, maxUsesPerCombat: 2 })).toBe('2xC');

    const desc1 = `
      - Un uso cada 3 rondas.
      - Un uso por combate.
    `;
    expect(extractCatalogCooldownPresets(desc1).map((p) => p.label)).toEqual(['3R', '1xC']);

    const desc2 = '    -   Un uso cada 2 rondas una vez finaliza\n      sus efectos.';
    expect(extractCatalogCooldownPresets(desc2)).toEqual([
      {
        label: '2R+',
        spec: { kind: 'POST_EFFECT_ROUNDS', intervalRounds: 2, maxUsesPerCombat: null },
      },
    ]);
  });
});
