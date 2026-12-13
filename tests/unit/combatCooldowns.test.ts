import { describe, expect, it } from 'vitest';
import {
  evaluateCooldownStatus,
  extractCatalogCooldownPresets,
} from '../../src/combat/engine/cooldowns';
import type { CombatRoundRecord, TrackedCooldown } from '../../src/combat/types';

function makeCd(overrides: Partial<TrackedCooldown> = {}): TrackedCooldown {
  return {
    id: 'cd-1',
    skillKey: 'test-skill',
    skillName: 'Test Skill',
    variantLabel: '',
    spec: { kind: 'INTERVAL_ROUNDS', intervalRounds: 2, maxUsesPerCombat: null },
    usedAtRound: 1,
    endedAtRound: 1,
    usesCount: 1,
    ...overrides,
  };
}

describe('combatCooldowns', () => {
  it('evaluates 1 use every 2 rounds (R1 -> on CD R1 & R2 -> available R3)', () => {
    const cd = makeCd({
      spec: { kind: 'INTERVAL_ROUNDS', intervalRounds: 2, maxUsesPerCombat: null },
      usedAtRound: 1,
    });

    expect(evaluateCooldownStatus(cd, 1, [])).toMatchObject({
      isAvailable: false,
      roundsRemaining: 2,
      availableAtRound: 3,
    });

    const r1Done: CombatRoundRecord[] = [{ round: 1, countedForCooldown: true }];
    expect(evaluateCooldownStatus(cd, 2, r1Done)).toMatchObject({
      isAvailable: false,
      roundsRemaining: 1,
      availableAtRound: 3,
    });

    const r2Done: CombatRoundRecord[] = [
      { round: 1, countedForCooldown: true },
      { round: 2, countedForCooldown: true },
    ];
    expect(evaluateCooldownStatus(cd, 3, r2Done)).toMatchObject({
      isAvailable: true,
      roundsRemaining: 0,
      availableAtRound: 3,
    });
  });

  it('evaluates 1 use every 3 and 4 rounds (R1 -> R4 and R5)', () => {
    const cd3 = makeCd({
      spec: { kind: 'INTERVAL_ROUNDS', intervalRounds: 3, maxUsesPerCombat: null },
      usedAtRound: 1,
    });
    const r2Done: CombatRoundRecord[] = [
      { round: 1, countedForCooldown: true },
      { round: 2, countedForCooldown: true },
    ];
    expect(evaluateCooldownStatus(cd3, 3, r2Done)).toMatchObject({
      isAvailable: false,
      roundsRemaining: 1,
      availableAtRound: 4,
    });
    const r3Done: CombatRoundRecord[] = [
      ...r2Done,
      { round: 3, countedForCooldown: true },
    ];
    expect(evaluateCooldownStatus(cd3, 4, r3Done).isAvailable).toBe(true);

    const cd4 = makeCd({
      spec: { kind: 'INTERVAL_ROUNDS', intervalRounds: 4, maxUsesPerCombat: null },
      usedAtRound: 1,
    });
    expect(evaluateCooldownStatus(cd4, 4, r3Done)).toMatchObject({
      isAvailable: false,
      roundsRemaining: 1,
      availableAtRound: 5,
    });
  });

  it('freezes cooldown progression on non-qualifying rounds (Rule 3.1.3)', () => {
    const cd = makeCd({
      spec: { kind: 'INTERVAL_ROUNDS', intervalRounds: 2, maxUsesPerCombat: null },
      usedAtRound: 1,
    });
    const roundsWithInactive: CombatRoundRecord[] = [
      { round: 1, countedForCooldown: true },
      { round: 2, countedForCooldown: false },
    ];

    // Still only 1 qualifying round elapsed -> unavailable in R3, shifts to R4
    expect(evaluateCooldownStatus(cd, 3, roundsWithInactive)).toMatchObject({
      isAvailable: false,
      roundsRemaining: 1,
      availableAtRound: 4,
    });
  });

  it('handles POST_EFFECT_ROUNDS sustained state and post-end countdown', () => {
    const sustained = makeCd({
      spec: { kind: 'POST_EFFECT_ROUNDS', intervalRounds: 2, maxUsesPerCombat: null },
      usedAtRound: 1,
      endedAtRound: null,
    });
    expect(evaluateCooldownStatus(sustained, 3, [])).toMatchObject({
      isAvailable: false,
      isSustainedActive: true,
      availableAtRound: null,
    });

    const ended = { ...sustained, endedAtRound: 3 };
    const r3Done: CombatRoundRecord[] = [{ round: 3, countedForCooldown: true }];
    expect(evaluateCooldownStatus(ended, 4, r3Done)).toMatchObject({
      isAvailable: false,
      isSustainedActive: false,
      roundsRemaining: 1,
      availableAtRound: 5,
    });
  });

  it('handles PER_COMBAT exhausted state', () => {
    const cd = makeCd({
      spec: { kind: 'PER_COMBAT', intervalRounds: 0, maxUsesPerCombat: 1 },
      usesCount: 1,
    });
    expect(evaluateCooldownStatus(cd, 4, [])).toMatchObject({
      isAvailable: false,
      isExhausted: true,
      availableAtRound: null,
    });
  });

  it('extracts cooldown presets from real multi-line Spanish catalog descriptions', () => {
    const desc1 = `
      - Un uso cada 3 rondas.
      - Un uso por combate.
    `;
    const presets1 = extractCatalogCooldownPresets(desc1);
    expect(presets1.map((p) => p.label)).toEqual(['3R', '1xC']);

    const desc2 = '    -   Un uso cada 2 rondas una vez finaliza\n      sus efectos.';
    const presets2 = extractCatalogCooldownPresets(desc2);
    expect(presets2).toEqual([
      {
        label: '2R+',
        spec: { kind: 'POST_EFFECT_ROUNDS', intervalRounds: 2, maxUsesPerCombat: null },
      },
    ]);

    const desc3 = 'Dos usos por combate. Tres veces por ronda.';
    const presets3 = extractCatalogCooldownPresets(desc3);
    expect(presets3.map((p) => p.label)).toEqual(['2xC', '0R']);
  });
});
