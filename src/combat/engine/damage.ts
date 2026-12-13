import {
  AMPUTATION_ARM_MAX_VIT_RATIO,
  AMPUTATION_LEG_MAX_VIT_RATIO,
  CC_DEFENSE_BYPASS_FULL_THRESHOLD,
  CC_DEFENSE_BYPASS_HALF_THRESHOLD,
  COVERED_ANGLE_DEF_REDUCTION_PCT,
  ELEMENTAL_CLASH_PENALTY_PCT,
  ELEMENT_WEAKNESS_MAP,
  PER_REF_EVASION_DAMAGE_PCT,
  TERRAIN_MODIFIERS,
  UNCOVERED_ANGLE_DEF_REDUCTION_PCT,
} from '../constants/rules';
import type {
  DamageCalculationBreakdown,
  DamageCalculationInput,
  ElementType,
  TerrainType,
} from '../types';

function isElementWeakAgainst(element: ElementType, opposing: ElementType): boolean {
  if (element === 'NONE' || opposing === 'NONE') {
    return false;
  }
  return ELEMENT_WEAKNESS_MAP[element] === opposing;
}

function getTerrainAttackPercent(attackElement: ElementType, terrain: TerrainType): number {
  const mod = TERRAIN_MODIFIERS[terrain];
  switch (attackElement) {
    case 'KATON':
      return mod.katonAttackPct;
    case 'SUITON':
      return mod.suitonAttackPct;
    case 'FUUTON':
      return mod.fuutonAttackPct;
    case 'DOTON':
      return mod.dotonAttackPct;
    case 'RAITON':
      return mod.raitonIncomingPct;
    case 'NONE':
      return 0;
  }
}

/**
 * Pure NSHRPG Section 6 / 8 / 9 / 11 / 12 clash & damage pipeline.
 */
export function calculateClashAndDamage(
  input: DamageCalculationInput,
): DamageCalculationBreakdown {
  const rawAttack = Math.max(0, Math.round(input.rawAttackDamage));
  const rawDefense = Math.max(0, Math.round(input.rawDefenseValue));
  const fieldDefense = Math.max(0, Math.round(input.persistentFieldDefense));
  const perRefDeficit = Math.max(0, input.attackPerOrRefRequired - input.defenderPerOrRef);

  const attackWeak = isElementWeakAgainst(input.attackElement, input.defenseElement);
  const defenseWeak = isElementWeakAgainst(input.defenseElement, input.attackElement);
  const terrainPct = getTerrainAttackPercent(input.attackElement, input.terrain);

  const attackMultiplier = Math.max(
    0,
    1 + terrainPct / 100 - (attackWeak ? ELEMENTAL_CLASH_PENALTY_PCT / 100 : 0),
  );
  const attackAfterElementAndTerrain = Math.round(rawAttack * attackMultiplier);
  const defenseAfterElement = Math.round(
    rawDefense * (defenseWeak ? 1 - ELEMENTAL_CLASH_PENALTY_PCT / 100 : 1),
  );

  let effectiveDefenseValue = 0;
  let evasionHitRatio = 1;
  let counterTriggered = false;
  let counterSurplusDamageToAttacker = 0;
  let damageAfterActiveDefense = attackAfterElementAndTerrain;

  if (input.defenseMode === 'COUNTERATTACK' && input.targetHasCounterSkill) {
    const counterDmg = Math.max(0, Math.round(input.counterAttackDamage));
    if (counterDmg >= attackAfterElementAndTerrain) {
      counterTriggered = true;
      counterSurplusDamageToAttacker = counterDmg - attackAfterElementAndTerrain;
      damageAfterActiveDefense = 0;
    } else {
      damageAfterActiveDefense = Math.max(0, attackAfterElementAndTerrain - counterDmg);
    }
  } else if (input.defenseMode === 'EVASION') {
    const idx = Math.min(PER_REF_EVASION_DAMAGE_PCT.length - 1, perRefDeficit);
    evasionHitRatio = PER_REF_EVASION_DAMAGE_PCT[idx]! / 100;
    damageAfterActiveDefense = Math.round(attackAfterElementAndTerrain * evasionHitRatio);
  } else if (input.defenseMode === 'BLOCK_DEFENSE') {
    const isPierced = input.isPiercing && attackAfterElementAndTerrain > rawDefense;
    if (isPierced) {
      effectiveDefenseValue = 0;
    } else {
      const angleReductionPct =
        input.angleCoverage === 'UNCOVERED'
          ? UNCOVERED_ANGLE_DEF_REDUCTION_PCT[
              Math.min(UNCOVERED_ANGLE_DEF_REDUCTION_PCT.length - 1, perRefDeficit)
            ]!
          : COVERED_ANGLE_DEF_REDUCTION_PCT[
              Math.min(COVERED_ANGLE_DEF_REDUCTION_PCT.length - 1, perRefDeficit)
            ]!;

      const elemReductionPct = defenseWeak ? ELEMENTAL_CLASH_PENALTY_PCT : 0;
      const skillReductionPct = Math.max(0, Math.min(100, input.reduceDefensePercent));
      const totalReductionPct = Math.min(
        100,
        elemReductionPct + angleReductionPct + skillReductionPct,
      );

      const reducedDefense = Math.round(rawDefense * (1 - totalReductionPct / 100));
      const ignoreRatio = Math.max(0, Math.min(100, input.ignoreDefensePercent)) / 100;
      const maxBlockableByReaction = Math.round(attackAfterElementAndTerrain * (1 - ignoreRatio));

      effectiveDefenseValue = Math.max(0, Math.min(reducedDefense, maxBlockableByReaction));
    }

    damageAfterActiveDefense = Math.max(
      0,
      attackAfterElementAndTerrain - fieldDefense - effectiveDefenseValue,
    );
  } else {
    damageAfterActiveDefense = Math.max(0, attackAfterElementAndTerrain - fieldDefense);
  }

  // Step 3: Degradable Barrier VIT (7.3.4)
  const barrierVit = Math.max(0, Math.round(input.targetBarrierVit));
  const barrierAbsorbed = Math.min(barrierVit, damageAfterActiveDefense);
  let remaining = damageAfterActiveDefense - barrierAbsorbed;

  // Step 4: Passive Defense (9.5) - skipped for INTANGIBLE, MENTAL, INTERNAL, INDIRECT
  const canUsePassiveDefense = input.attackNature === 'TANGIBLE';
  const passiveDefenseAbsorbed = canUsePassiveDefense
    ? Math.min(Math.max(0, Math.round(input.targetPassiveDefense)), remaining)
    : 0;
  remaining -= passiveDefenseAbsorbed;

  // Step 5: RES% (9.6) - skipped for INTANGIBLE, MENTAL, INDIRECT
  const canUseRes = input.attackNature === 'TANGIBLE' || input.attackNature === 'INTERNAL';
  const resPercentApplied = canUseRes
    ? Math.max(0, Math.min(100, input.targetResPercent))
    : 0;
  const resAbsorbed = Math.round(remaining * (resPercentApplied / 100));
  const finalHpDamage = Math.max(0, remaining - resAbsorbed);

  const isCcThreshold50Met =
    attackAfterElementAndTerrain > 0 &&
    finalHpDamage >= Math.round(attackAfterElementAndTerrain * CC_DEFENSE_BYPASS_FULL_THRESHOLD);
  const isCcThreshold25Met =
    attackAfterElementAndTerrain > 0 &&
    finalHpDamage >= Math.round(attackAfterElementAndTerrain * CC_DEFENSE_BYPASS_HALF_THRESHOLD);

  const canAmputateArmBeforeHit =
    input.targetMaxVit > 0 &&
    input.targetCurrentVitBeforeHit <= input.targetMaxVit * AMPUTATION_ARM_MAX_VIT_RATIO;
  const canAmputateLegBeforeHit =
    input.targetMaxVit > 0 &&
    input.targetCurrentVitBeforeHit <= input.targetMaxVit * AMPUTATION_LEG_MAX_VIT_RATIO;

  return {
    attackAfterElementAndTerrain,
    defenseAfterElement,
    effectiveDefenseValue,
    perRefDeficit,
    evasionHitRatio,
    counterTriggered,
    counterSurplusDamageToAttacker,
    damageAfterActiveDefense,
    barrierAbsorbed,
    passiveDefenseAbsorbed,
    resPercentApplied,
    resAbsorbed,
    finalHpDamage,
    isCcThreshold50Met,
    isCcThreshold25Met,
    canAmputateArmBeforeHit,
    canAmputateLegBeforeHit,
  };
}
