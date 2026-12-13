import { describe, expect, it } from 'vitest';
import { calculateClashAndDamage } from '../../src/combat/engine/damage';
import type { DamageCalculationInput } from '../../src/combat/types';

function makeInput(overrides: Partial<DamageCalculationInput> = {}): DamageCalculationInput {
  return {
    rawAttackDamage: 1000,
    attackNature: 'TANGIBLE',
    attackElement: 'NONE',
    attackPerOrRefRequired: 3,
    isAoE: false,
    isPiercing: false,
    reduceDefensePercent: 0,
    ignoreDefensePercent: 0,
    defenseMode: 'NONE',
    rawDefenseValue: 0,
    defenseElement: 'NONE',
    persistentFieldDefense: 0,
    defenderPerOrRef: 3,
    angleCoverage: 'COVERED',
    terrain: 'NONE',
    targetIsGrounded: true,
    targetBarrierVit: 0,
    targetPassiveDefense: 0,
    targetResPercent: 0,
    targetCurrentVitBeforeHit: 2000,
    targetMaxVit: 2000,
    targetHasCounterSkill: false,
    counterAttackDamage: 0,
    ...overrides,
  };
}

describe('combatDamage', () => {
  it('applies -20% elemental clash penalty across the 5-element cycle (Rule 6.4.1)', () => {
    // Katon attack vs Suiton defense -> Katon weak (-20%)
    const res1 = calculateClashAndDamage(
      makeInput({
        rawAttackDamage: 1000,
        attackElement: 'KATON',
        defenseMode: 'BLOCK_DEFENSE',
        rawDefenseValue: 500,
        defenseElement: 'SUITON',
      }),
    );
    expect(res1.attackAfterElementAndTerrain).toBe(800);
    expect(res1.finalHpDamage).toBe(300);

    // Suiton attack vs Katon defense -> Katon defense weak (-20%)
    const res2 = calculateClashAndDamage(
      makeInput({
        rawAttackDamage: 1000,
        attackElement: 'SUITON',
        defenseMode: 'BLOCK_DEFENSE',
        rawDefenseValue: 500,
        defenseElement: 'KATON',
      }),
    );
    expect(res2.defenseAfterElement).toBe(400);
    expect(res2.effectiveDefenseValue).toBe(400);
    expect(res2.finalHpDamage).toBe(600);
  });

  it('applies terrain modifiers (Fire +10% Katon / -10% Suiton, Wet +10% Raiton/Suiton)', () => {
    const fireKaton = calculateClashAndDamage(
      makeInput({ rawAttackDamage: 1000, attackElement: 'KATON', terrain: 'FIRE' }),
    );
    expect(fireKaton.attackAfterElementAndTerrain).toBe(1100);

    const wetRaiton = calculateClashAndDamage(
      makeInput({ rawAttackDamage: 1000, attackElement: 'RAITON', terrain: 'SUBMERGED' }),
    );
    expect(wetRaiton.attackAfterElementAndTerrain).toBe(1100);
  });

  it('applies PER/REF evasion deficit 25%/50%/75% (Rule 8.3)', () => {
    expect(
      calculateClashAndDamage(
        makeInput({ defenseMode: 'EVASION', attackPerOrRefRequired: 5, defenderPerOrRef: 5 }),
      ).finalHpDamage,
    ).toBe(0);
    expect(
      calculateClashAndDamage(
        makeInput({ defenseMode: 'EVASION', attackPerOrRefRequired: 5, defenderPerOrRef: 4 }),
      ).finalHpDamage,
    ).toBe(250);
    expect(
      calculateClashAndDamage(
        makeInput({ defenseMode: 'EVASION', attackPerOrRefRequired: 5, defenderPerOrRef: 3 }),
      ).finalHpDamage,
    ).toBe(500);
    expect(
      calculateClashAndDamage(
        makeInput({ defenseMode: 'EVASION', attackPerOrRefRequired: 6, defenderPerOrRef: 2 }),
      ).finalHpDamage,
    ).toBe(750);
  });

  it('applies covered vs uncovered angle + PER/REF defense reductions (Rules 8.3 & 9.7)', () => {
    // Uncovered with 0 deficit -> -50% defense
    const uncovered = calculateClashAndDamage(
      makeInput({
        rawAttackDamage: 1000,
        defenseMode: 'BLOCK_DEFENSE',
        rawDefenseValue: 800,
        angleCoverage: 'UNCOVERED',
        attackPerOrRefRequired: 3,
        defenderPerOrRef: 3,
      }),
    );
    expect(uncovered.effectiveDefenseValue).toBe(400);
    expect(uncovered.finalHpDamage).toBe(600);
  });

  it('handles Pierce (9.4.1) against unreduced base defense and Ignore Defense floor (9.4)', () => {
    // Pierce: 1000 > 900 -> defense completely pierced (0)
    const pierced = calculateClashAndDamage(
      makeInput({
        rawAttackDamage: 1000,
        isPiercing: true,
        defenseMode: 'BLOCK_DEFENSE',
        rawDefenseValue: 900,
      }),
    );
    expect(pierced.effectiveDefenseValue).toBe(0);
    expect(pierced.finalHpDamage).toBe(1000);

    // Ignore 30% defense: max blockable is 700 on a 1000 attack
    const ignored = calculateClashAndDamage(
      makeInput({
        rawAttackDamage: 1000,
        ignoreDefensePercent: 30,
        defenseMode: 'BLOCK_DEFENSE',
        rawDefenseValue: 900,
      }),
    );
    expect(ignored.effectiveDefenseValue).toBe(700);
    expect(ignored.finalHpDamage).toBe(300);
  });

  it('applies Barrier -> Passive Defense -> RES% in exact Rule 9.1 order and skips for Intangible/Mental', () => {
    const tangible = calculateClashAndDamage(
      makeInput({
        rawAttackDamage: 1000,
        attackNature: 'TANGIBLE',
        targetBarrierVit: 200,
        targetPassiveDefense: 100,
        targetResPercent: 20,
      }),
    );
    // 1000 - 200 barrier = 800 - 100 passive = 700; 700 * 0.8 = 560
    expect(tangible.barrierAbsorbed).toBe(200);
    expect(tangible.passiveDefenseAbsorbed).toBe(100);
    expect(tangible.resAbsorbed).toBe(140);
    expect(tangible.finalHpDamage).toBe(560);

    const mental = calculateClashAndDamage(
      makeInput({
        rawAttackDamage: 1000,
        attackNature: 'MENTAL',
        targetBarrierVit: 200,
        targetPassiveDefense: 100,
        targetResPercent: 20,
      }),
    );
    // Mental bypasses Passive Defense and RES% (barrier still absorbs if degradable)
    expect(mental.passiveDefenseAbsorbed).toBe(0);
    expect(mental.resAbsorbed).toBe(0);
    expect(mental.finalHpDamage).toBe(800);
  });

  it('handles Counterattack (7.8) and checks CC 50%/25% + Amputation 75%/50% thresholds (11.5.3)', () => {
    const counterWin = calculateClashAndDamage(
      makeInput({
        rawAttackDamage: 700,
        defenseMode: 'COUNTERATTACK',
        targetHasCounterSkill: true,
        counterAttackDamage: 950,
      }),
    );
    expect(counterWin.counterTriggered).toBe(true);
    expect(counterWin.counterSurplusDamageToAttacker).toBe(250);
    expect(counterWin.finalHpDamage).toBe(0);

    const ampCheck = calculateClashAndDamage(
      makeInput({
        rawAttackDamage: 600,
        targetCurrentVitBeforeHit: 900,
        targetMaxVit: 2000, // 45% <= 50% (leg & arm eligible)
      }),
    );
    expect(ampCheck.isCcThreshold50Met).toBe(true);
    expect(ampCheck.isCcThreshold25Met).toBe(true);
    expect(ampCheck.canAmputateArmBeforeHit).toBe(true);
    expect(ampCheck.canAmputateLegBeforeHit).toBe(true);
  });
});
