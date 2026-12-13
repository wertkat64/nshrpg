import { describe, expect, it } from 'vitest';
import {
  computeEffectiveVel,
  computeTeamActionsMax,
  computeTurnOrder,
  computeZeroOneChMax,
  isAtemporalCombat,
} from '../../src/combat/engine/turnOrder';
import type { CombatantState } from '../../src/combat/types';

function makeCombatant(overrides: Partial<CombatantState> = {}): CombatantState {
  return {
    id: 'c1',
    team: 'attacker',
    joinOrder: 0,
    joinedAtRound: 1,
    sourceCharacterId: null,
    name: 'Shinobi',
    rankCode: 'GENIN',
    stats: null,
    sheetTechniques: [],
    maxVit: 1000,
    currentVit: 1000,
    totalDamageTaken: 0,
    unhealableDamageTaken: 0,
    barrierVit: 0,
    passiveDefense: 0,
    maxCh: 500,
    currentCh: 500,
    totalChSpent: 0,
    extraChMax: 0,
    extraChRemaining: 0,
    extraChSpent: 0,
    blockedChakra: 0,
    chakraBoosterUsed: false,
    activeChakraSkillName: null,
    baseVel: 6,
    evasionVelLost: 0,
    movementTilesRemaining: 6,
    resPercent: 0,
    basePer: 3,
    baseRef: 3,
    oneHandedSeals: false,
    turnPriorityPassive: false,
    turnPrioritySkill: false,
    position: 'GROUND',
    disabledArms: 0,
    disabledLegs: 0,
    hasActiveCompanion: false,
    companionName: '',
    companionVit: 0,
    companionMaxVit: 0,
    status: 'active',
    hasRevivedInCombat: false,
    ccImmuneUntilOwnTurnEnd: false,
    startedSoloVsMultiple: false,
    hadAllyJoinMidCombat: false,
    zeroOneChUsedThisRound: 0,
    ncaUsedThisTurn: false,
    highPerRef56UsedThisRound: 0,
    highPerRef4UsedThisRound: 0,
    equipmentSlotsMax: 2,
    intToolUsesMax: 3,
    intToolUsesRemaining: 3,
    tools: [],
    cooldowns: [],
    statuses: [],
    ...overrides,
  };
}

describe('combatTurnOrder', () => {
  it('applies Rule 3.2 full 5-level tie-breaker hierarchy', () => {
    const combatants: CombatantState[] = [
      makeCombatant({ id: 'def-late', team: 'defender', baseVel: 8, joinOrder: 3 }),
      makeCombatant({ id: 'atk-late', team: 'attacker', baseVel: 8, joinOrder: 2 }),
      makeCombatant({
        id: 'def-skill',
        team: 'defender',
        baseVel: 8,
        turnPrioritySkill: true,
        joinOrder: 4,
      }),
      makeCombatant({
        id: 'def-passive',
        team: 'defender',
        baseVel: 8,
        turnPriorityPassive: true,
        joinOrder: 5,
      }),
      makeCombatant({ id: 'fast', team: 'defender', baseVel: 10, joinOrder: 6 }),
      makeCombatant({ id: 'atk-early', team: 'attacker', baseVel: 8, joinOrder: 1 }),
    ];

    expect(computeTurnOrder(combatants, 2, null, 'NONE')).toEqual([
      'fast',
      'def-passive',
      'def-skill',
      'atk-early',
      'atk-late',
      'def-late',
    ]);
  });

  it('applies Rule 1.1 Round 1 initiator override then reverts to strict VEL order in Round 2+', () => {
    const slowInitiator = makeCombatant({ id: 'slow-atk', team: 'attacker', baseVel: 5 });
    const fastDefender = makeCombatant({ id: 'fast-def', team: 'defender', baseVel: 9 });

    expect(
      computeTurnOrder([slowInitiator, fastDefender], 1, 'slow-atk', 'NONE'),
    ).toEqual(['slow-atk', 'fast-def']);

    expect(
      computeTurnOrder([slowInitiator, fastDefender], 2, 'slow-atk', 'NONE'),
    ).toEqual(['fast-def', 'slow-atk']);
  });

  it('recomputes effective VEL with Evadir loss, Muddy terrain, and disabled legs', () => {
    const grounded = makeCombatant({
      baseVel: 9,
      evasionVelLost: 2,
      position: 'GROUND',
      disabledLegs: 1,
    });
    // (9 - 2 - 2 Muddy) = 5 -> floor(5 * 0.5) = 2
    expect(computeEffectiveVel(grounded, 'MUDDY')).toBe(2);

    const flying = makeCombatant({
      baseVel: 9,
      evasionVelLost: 1,
      position: 'FLYING',
      disabledLegs: 0,
    });
    // Muddy does not affect FLYING
    expect(computeEffectiveVel(flying, 'MUDDY')).toBe(8);

    const noLegs = makeCombatant({ baseVel: 9, disabledLegs: 2 });
    expect(computeEffectiveVel(noLegs, 'NONE')).toBe(0);
  });

  it('excludes mid-combat joiners in their join round (Rule 3.2.4)', () => {
    const initial = makeCombatant({ id: 'a1', joinedAtRound: 1, baseVel: 6 });
    const joiner = makeCombatant({ id: 'a2', joinedAtRound: 2, baseVel: 12 });

    expect(computeTurnOrder([initial, joiner], 2, null, 'NONE')).toEqual(['a1']);
    expect(computeTurnOrder([initial, joiner], 3, null, 'NONE')).toEqual(['a2', 'a1']);
  });

  it('enforces team action caps across Round 1, Round 2+ group, and 2v2->1v1 contraction', () => {
    const twoVTwo: CombatantState[] = [
      makeCombatant({ id: 'a1', team: 'attacker' }),
      makeCombatant({ id: 'a2', team: 'attacker' }),
      makeCombatant({ id: 'd1', team: 'defender' }),
      makeCombatant({ id: 'd2', team: 'defender' }),
    ];

    // Rule 2.2.1: Round 1 is always 3 even in 2v2
    expect(computeTeamActionsMax(twoVTwo, 1)).toBe(3);
    // Rule 2.2: Round 2+ group combat is 5
    expect(computeTeamActionsMax(twoVTwo, 2)).toBe(5);

    // Rule 2.2.2: Contraction to 1v1 drops back to 3 at next round
    const contracted: CombatantState[] = [
      makeCombatant({ id: 'a1', team: 'attacker', status: 'active' }),
      makeCombatant({ id: 'a2', team: 'attacker', status: 'defeated' }),
      makeCombatant({ id: 'd1', team: 'defender', status: 'active' }),
      makeCombatant({ id: 'd2', team: 'defender', status: 'fled' }),
    ];
    expect(computeTeamActionsMax(contracted, 3)).toBe(3);
  });

  it('computes 0/1 CH quota for 1v1, 2v2, solo vs multiple, and mid-combat ally join', () => {
    const solo = makeCombatant({
      id: 'a1',
      team: 'attacker',
      startedSoloVsMultiple: true,
      hadAllyJoinMidCombat: false,
    });
    const d1 = makeCombatant({ id: 'd1', team: 'defender' });
    const d2 = makeCombatant({ id: 'd2', team: 'defender' });

    expect(computeZeroOneChMax(solo, [solo, d1, d2])).toBe(4);

    // Rule 2.5.3: Ally joins mid-combat -> immediately drops to 2
    const soloAfterJoin = { ...solo, hadAllyJoinMidCombat: true };
    const a2 = makeCombatant({ id: 'a2', team: 'attacker', joinedAtRound: 2 });
    expect(computeZeroOneChMax(soloAfterJoin, [soloAfterJoin, a2, d1, d2])).toBe(2);
  });

  it('triggers Combate Atemporal only when teams have equal active counts and <25% CH', () => {
    const a1 = makeCombatant({ id: 'a1', team: 'attacker', maxCh: 1000, currentCh: 249 });
    const d1 = makeCombatant({ id: 'd1', team: 'defender', maxCh: 1000, currentCh: 900 });
    const d2 = makeCombatant({ id: 'd2', team: 'defender', maxCh: 1000, currentCh: 900 });

    // 1v1 -> Atemporal active
    expect(isAtemporalCombat([a1, d1])).toBe(true);
    // 1v2 -> Unequal headcount, forbidden by Rule 1.3.1
    expect(isAtemporalCombat([a1, d1, d2])).toBe(false);
  });
});
