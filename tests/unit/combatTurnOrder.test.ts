import { describe, expect, it } from 'vitest';
import {
  computeTeamActionsMax,
  computeTurnOrder,
  computeZeroOneChMax,
  isAtemporalCombat,
} from '../../src/combat/engine/turnOrder';
import type { CombatantRosterEntry, DerivedCombatantState } from '../../src/combat/types';

function makeRosterEntry(overrides: Partial<CombatantRosterEntry> = {}): CombatantRosterEntry {
  return {
    id: 'c1',
    team: 'attacker',
    joinOrder: 0,
    sourceCharacterId: null,
    name: 'Shinobi',
    rankCode: 'GENIN',
    stats: null,
    sheetTechniques: [],
    maxVit: 1000,
    maxCh: 500,
    extraChMax: 0,
    baseVel: 6,
    intToolUsesMax: 3,
    startedSoloVsMultiple: false,
    ...overrides,
  };
}

function makeDerived(overrides: Partial<DerivedCombatantState> = {}): DerivedCombatantState {
  const base = makeRosterEntry(overrides);
  return {
    ...base,
    currentVit: base.maxVit,
    totalDamageTaken: 0,
    totalHealingReceived: 0,
    currentCh: base.maxCh,
    totalChSpent: 0,
    extraChRemaining: base.extraChMax,
    extraChSpent: 0,
    status: 'active',
    zeroOneChMax: 2,
    zeroOneChUsed: 0,
    zeroOneChRemaining: 2,
    ncaMax: 1,
    ncaUsed: 0,
    ncaRemaining: 1,
    intToolUsesUsed: 0,
    intToolUsesRemaining: base.intToolUsesMax,
    activeCooldowns: [],
    trackedUses: [],
    isSaigoLowCh: false,
    isSaigoZeroCh: false,
    ...overrides,
  };
}

describe('combatTurnOrder', () => {
  it('applies Rule 3.2 VEL -> team -> joinOrder hierarchy and filters inactive fighters', () => {
    const combatants: DerivedCombatantState[] = [
      makeDerived({ id: 'def-late', team: 'defender', baseVel: 8, joinOrder: 3 }),
      makeDerived({ id: 'atk-late', team: 'attacker', baseVel: 8, joinOrder: 2 }),
      makeDerived({ id: 'fast', team: 'defender', baseVel: 10, joinOrder: 4 }),
      makeDerived({ id: 'atk-early', team: 'attacker', baseVel: 8, joinOrder: 1 }),
      makeDerived({ id: 'defeated', team: 'attacker', baseVel: 12, status: 'defeated' }),
    ];

    expect(computeTurnOrder(combatants, 2, null)).toEqual([
      'fast',
      'atk-early',
      'atk-late',
      'def-late',
    ]);
  });

  it('applies Rule 1.1 Round 1 initiator override then reverts to strict VEL order in Round 2+', () => {
    const slowInitiator = makeRosterEntry({ id: 'slow-atk', team: 'attacker', baseVel: 5 });
    const fastDefender = makeRosterEntry({ id: 'fast-def', team: 'defender', baseVel: 9 });

    expect(computeTurnOrder([slowInitiator, fastDefender], 1, 'slow-atk')).toEqual([
      'slow-atk',
      'fast-def',
    ]);
    expect(computeTurnOrder([slowInitiator, fastDefender], 2, 'slow-atk')).toEqual([
      'fast-def',
      'slow-atk',
    ]);
  });

  it('enforces team action caps across Round 1, Round 2+ group, and 2v2->1v1 contraction', () => {
    expect(computeTeamActionsMax(2, 2, 1)).toBe(3);
    expect(computeTeamActionsMax(2, 2, 2)).toBe(5);
    expect(computeTeamActionsMax(2, 1, 2)).toBe(5);
    expect(computeTeamActionsMax(1, 1, 3)).toBe(3);
  });

  it('computes 0/1 CH quota for 1v1 vs solo-vs-multiple', () => {
    const solo = makeRosterEntry({
      id: 'a1',
      team: 'attacker',
      startedSoloVsMultiple: true,
    });
    expect(computeZeroOneChMax(solo, 2)).toBe(4);
    expect(computeZeroOneChMax(solo, 1)).toBe(2);
    expect(computeZeroOneChMax({ ...solo, startedSoloVsMultiple: false }, 2)).toBe(2);
  });

  it('triggers Combate Atemporal only when teams have equal active counts and <25% CH', () => {
    const a1 = makeDerived({ id: 'a1', team: 'attacker', maxCh: 1000, currentCh: 249 });
    const d1 = makeDerived({ id: 'd1', team: 'defender', maxCh: 1000, currentCh: 900 });
    const d2 = makeDerived({ id: 'd2', team: 'defender', maxCh: 1000, currentCh: 900 });

    expect(isAtemporalCombat([a1, d1])).toBe(true);
    expect(isAtemporalCombat([a1, d1, d2])).toBe(false);
  });
});
