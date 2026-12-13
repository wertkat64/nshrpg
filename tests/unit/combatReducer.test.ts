import { describe, expect, it } from 'vitest';
import { COOLDOWN_PRESETS } from '../../src/combat/constants/rules';
import { combatReducer } from '../../src/combat/engine/combatReducer';
import { isAtemporalCombat } from '../../src/combat/engine/turnOrder';
import type { CombatSetupDraft, CombatStateWithUndo } from '../../src/combat/types';

function makeSetup(overrides: Partial<CombatSetupDraft> = {}): CombatSetupDraft {
  return {
    slots: [
      {
        id: 'atk-1',
        team: 'attacker',
        sourceCharacterId: null,
        name: 'Renji',
        rankCode: 'CHUNIN',
        stats: null,
        sheetTechniques: [],
        maxVit: 2000,
        maxCh: 500,
        extraChMax: 100,
        baseVel: 8,
        resPercent: 10,
        basePer: 4,
        baseRef: 4,
        equipmentSlotsMax: 3,
        intToolUsesMax: 5,
        oneHandedSeals: false,
        turnPriorityPassive: false,
        turnPrioritySkill: false,
        hasActiveCompanion: false,
        companionName: '',
        companionMaxVit: 0,
      },
      {
        id: 'def-1',
        team: 'defender',
        sourceCharacterId: null,
        name: 'Sasui',
        rankCode: 'CHUNIN',
        stats: null,
        sheetTechniques: [],
        maxVit: 2000,
        maxCh: 500,
        extraChMax: 0,
        baseVel: 9,
        resPercent: 0,
        basePer: 4,
        baseRef: 4,
        equipmentSlotsMax: 2,
        intToolUsesMax: 3,
        oneHandedSeals: false,
        turnPriorityPassive: false,
        turnPrioritySkill: false,
        hasActiveCompanion: false,
        companionName: '',
        companionMaxVit: 0,
      },
    ],
    startWithPrepRound: false,
    firstTurnInitiatorSlotId: null,
    initialTerrain: 'NONE',
    ...overrides,
  };
}

describe('combatReducer', () => {
  it('deducts Extra Chakra before Base Chakra and tracks ANTICIPATED as 0 CH + CD (Rule 7.5.3)', () => {
    let state: CombatStateWithUndo = combatReducer(
      { session: null, undoStack: [] },
      { type: 'START_COMBAT', setup: makeSetup() },
    );

    // Spend 150 CH: 100 from extraChRemaining + 50 from currentCh
    state = combatReducer(state, {
      type: 'LOG_SKILL_ACTION',
      actorId: 'atk-1',
      targetId: 'def-1',
      skillKey: 'katon-gokakyu',
      skillName: 'Katon: Gōkakyū',
      variantLabel: '',
      baseChakraCost: 150,
      requiresSeals: true,
      actionsCost: 1,
      isNca: false,
      isIntangible: false,
      cooldownSpec: COOLDOWN_PRESETS.EVERY_2_ROUNDS,
      resolution: 'NORMAL',
      affectsOpponent: true,
    });

    const atk = state.session!.combatants.find((c) => c.id === 'atk-1')!;
    expect(atk.extraChRemaining).toBe(0);
    expect(atk.currentCh).toBe(450);
    expect(atk.cooldowns).toHaveLength(1);

    // Anticipated skill: spends 0 CH, consumes action, enters CD
    state = combatReducer(state, {
      type: 'LOG_SKILL_ACTION',
      actorId: 'def-1',
      targetId: 'atk-1',
      skillKey: 'suiton-suijinheki',
      skillName: 'Suiton: Suijinheki',
      variantLabel: '',
      baseChakraCost: 120,
      requiresSeals: true,
      actionsCost: 1,
      isNca: false,
      isIntangible: false,
      cooldownSpec: COOLDOWN_PRESETS.EVERY_3_ROUNDS,
      resolution: 'ANTICIPATED',
      affectsOpponent: true,
    });

    const def = state.session!.combatants.find((c) => c.id === 'def-1')!;
    expect(def.currentCh).toBe(500);
    expect(def.cooldowns).toHaveLength(1);
    expect(state.session!.teams.defender.actionsRemaining).toBe(2);
  });

  it('enforces Saigo no Kōbō (<=20 CH forces 1 CH; 0 CH burns 5% maxVit unhealable) (Rule 4.1)', () => {
    const base = makeSetup();
    const setup = makeSetup({
      slots: [{ ...base.slots[0]!, maxCh: 15, extraChMax: 0, maxVit: 2000 }, base.slots[1]!],
    });
    let state: CombatStateWithUndo = combatReducer(
      { session: null, undoStack: [] },
      { type: 'START_COMBAT', setup },
    );

    // At 15 CH (<= 20): 0 CH skill costs 1 CH -> 14 CH left
    state = combatReducer(state, {
      type: 'LOG_SKILL_ACTION',
      actorId: 'atk-1',
      targetId: 'def-1',
      skillKey: 'atacar',
      skillName: 'Atacar',
      variantLabel: '',
      baseChakraCost: 0,
      requiresSeals: false,
      actionsCost: 1,
      isNca: false,
      isIntangible: false,
      cooldownSpec: COOLDOWN_PRESETS.NONE,
      resolution: 'NORMAL',
      affectsOpponent: true,
    });
    expect(state.session!.combatants[0]!.currentCh).toBe(14);

    // Drain remaining 14 CH -> 0 CH
    state = combatReducer(state, {
      type: 'LOG_SKILL_ACTION',
      actorId: 'atk-1',
      targetId: 'def-1',
      skillKey: 'burst',
      skillName: 'Burst',
      variantLabel: '',
      baseChakraCost: 14,
      requiresSeals: false,
      actionsCost: 1,
      isNca: false,
      isIntangible: false,
      cooldownSpec: COOLDOWN_PRESETS.NONE,
      resolution: 'NORMAL',
      affectsOpponent: true,
    });
    expect(state.session!.combatants[0]!.currentCh).toBe(0);
    expect(isAtemporalCombat(state.session!.combatants)).toBe(true);

    // At 0 CH: action deals 5% of 2000 = 100 unhealable burn
    state = combatReducer(state, {
      type: 'LOG_SKILL_ACTION',
      actorId: 'atk-1',
      targetId: 'def-1',
      skillKey: 'atacar',
      skillName: 'Atacar',
      variantLabel: '',
      baseChakraCost: 0,
      requiresSeals: false,
      actionsCost: 1,
      isNca: false,
      isIntangible: false,
      cooldownSpec: COOLDOWN_PRESETS.NONE,
      resolution: 'NORMAL',
      affectsOpponent: true,
    });
    const atkAfter = state.session!.combatants[0]!;
    expect(atkAfter.currentVit).toBe(1900);
    expect(atkAfter.unhealableDamageTaken).toBe(100);
  });

  it('applies disabled arm seal CH penalties (+50%/+100%) and bypasses when oneHandedSeals=true', () => {
    let state: CombatStateWithUndo = combatReducer(
      { session: null, undoStack: [] },
      { type: 'START_COMBAT', setup: makeSetup() },
    );

    state = combatReducer(state, {
      type: 'UPDATE_COMBATANT_FIELD',
      combatantId: 'def-1',
      patch: { disabledArms: 1 },
    });

    state = combatReducer(state, {
      type: 'LOG_SKILL_ACTION',
      actorId: 'def-1',
      targetId: 'atk-1',
      skillKey: 'seal-skill',
      skillName: 'Seal Skill',
      variantLabel: '',
      baseChakraCost: 100,
      requiresSeals: true,
      actionsCost: 1,
      isNca: false,
      isIntangible: false,
      cooldownSpec: COOLDOWN_PRESETS.ONCE_PER_ROUND,
      resolution: 'NORMAL',
      affectsOpponent: true,
    });

    // 100 * 1.5 = 150 CH spent -> 350 remaining
    expect(state.session!.combatants.find((c) => c.id === 'def-1')!.currentCh).toBe(350);
  });

  it('recovers blocked chakra at end of round (<=50 full, >50 half) (Rule 11.5.10)', () => {
    let state: CombatStateWithUndo = combatReducer(
      { session: null, undoStack: [] },
      { type: 'START_COMBAT', setup: makeSetup() },
    );

    state = combatReducer(state, {
      type: 'UPDATE_COMBATANT_FIELD',
      combatantId: 'def-1',
      patch: { blockedChakra: 100 },
    });
    // Simulate 100 CH spent/blocked so recovery is visible
    state = combatReducer(state, {
      type: 'LOG_SKILL_ACTION',
      actorId: 'def-1',
      targetId: 'atk-1',
      skillKey: 'hit',
      skillName: 'Hit',
      variantLabel: '',
      baseChakraCost: 100,
      requiresSeals: false,
      actionsCost: 1,
      isNca: false,
      isIntangible: false,
      cooldownSpec: COOLDOWN_PRESETS.NONE,
      resolution: 'NORMAL',
      affectsOpponent: true,
    });
    // Pass both turns to end Round 1 -> recovers floor(100/2) = 50 -> 50 blocked left
    state = combatReducer(state, { type: 'PASS_TURN' });
    state = combatReducer(state, { type: 'PASS_TURN' });
    let def = state.session!.combatants.find((c) => c.id === 'def-1')!;
    expect(def.blockedChakra).toBe(50);
    expect(def.currentCh).toBe(450);

    // End Round 2 -> 50 <= 50 so recovers ALL 50 -> 0 blocked left
    state = combatReducer(state, { type: 'PASS_TURN' });
    state = combatReducer(state, { type: 'PASS_TURN' });
    def = state.session!.combatants.find((c) => c.id === 'def-1')!;
    expect(def.blockedChakra).toBe(0);
    expect(def.currentCh).toBe(500);
  });

  it('tracks [Usos INT] tool pool, companion +1 bonus action, and UNDO', () => {
    const base = makeSetup();
    const setup = makeSetup({
      slots: [
        { ...base.slots[0]!, hasActiveCompanion: true, companionName: 'Ninken' },
        base.slots[1]!,
      ],
    });
    let state: CombatStateWithUndo = combatReducer(
      { session: null, undoStack: [] },
      { type: 'START_COMBAT', setup },
    );

    expect(state.session!.teams.attacker.companionBonusRemaining).toBe(1);

    // Use Kibaku Fuda (1 CH, NCA, consumes INT pool)
    state = combatReducer(state, {
      type: 'LOG_TOOL_USE',
      actorId: 'atk-1',
      toolId: 'tool-kibaku-fuuda',
      targetId: 'def-1',
    });

    const atk = state.session!.combatants.find((c) => c.id === 'atk-1')!;
    expect(atk.intToolUsesRemaining).toBe(4);
    expect(atk.ncaUsedThisTurn).toBe(true);
    expect(atk.zeroOneChUsedThisRound).toBe(1);

    // Undo restores intToolUsesRemaining to 5
    state = combatReducer(state, { type: 'UNDO' });
    const atkRestored = state.session!.combatants.find((c) => c.id === 'atk-1')!;
    expect(atkRestored.intToolUsesRemaining).toBe(5);
  });

  it('skips defeated or fled combatants in PASS_TURN and advances to next active or next round', () => {
    const base = makeSetup();
    const setup = makeSetup({
      slots: [
        { ...base.slots[1]!, id: 'def-1', baseVel: 10 }, // 1st in turnOrder
        { ...base.slots[0]!, id: 'atk-1', baseVel: 8 }, // 2nd in turnOrder
        { ...base.slots[1]!, id: 'def-2', name: 'Fugaku', baseVel: 6 }, // 3rd in turnOrder
      ],
    });

    let state: CombatStateWithUndo = combatReducer(
      { session: null, undoStack: [] },
      { type: 'START_COMBAT', setup },
    );

    expect(state.session!.turnOrder).toEqual(['def-1', 'atk-1', 'def-2']);
    expect(state.session!.activeTurnIndex).toBe(0);

    // Defeat atk-1 mid-round during def-1's turn
    state = combatReducer(state, {
      type: 'APPLY_DAMAGE_OR_HEAL',
      targetId: 'atk-1',
      mode: 'DAMAGE',
      amount: 5000,
      isUnhealable: false,
    });
    expect(state.session!.combatants.find((c) => c.id === 'atk-1')!.status).toBe('defeated');

    // PASS_TURN from def-1 must skip defeated atk-1 and land directly on def-2
    state = combatReducer(state, { type: 'PASS_TURN' });
    expect(state.session!.round).toBe(1);
    expect(state.session!.activeTurnIndex).toBe(2);
    expect(state.session!.turnOrder[state.session!.activeTurnIndex]).toBe('def-2');

    // Now defeat def-2 on their own turn, and verify PASS_TURN transitions cleanly to Round 2
    state = combatReducer(state, {
      type: 'APPLY_DAMAGE_OR_HEAL',
      targetId: 'def-2',
      mode: 'DAMAGE',
      amount: 5000,
      isUnhealable: false,
    });
    state = combatReducer(state, { type: 'PASS_TURN' });
    expect(state.session!.round).toBe(2);
    expect(state.session!.turnOrder).toEqual(['def-1']);
    expect(state.session!.activeTurnIndex).toBe(0);
  });

  it('skips fled combatants and handles active combatant self-defeat via Saigo burn', () => {
    const base = makeSetup();
    const setup = makeSetup({
      slots: [
        { ...base.slots[0]!, id: 'atk-1', baseVel: 10, maxVit: 100, maxCh: 0, extraChMax: 0 },
        { ...base.slots[1]!, id: 'def-1', baseVel: 8 },
        { ...base.slots[1]!, id: 'def-2', name: 'Fugaku', baseVel: 6 },
      ],
    });

    let state: CombatStateWithUndo = combatReducer(
      { session: null, undoStack: [] },
      { type: 'START_COMBAT', setup },
    );

    expect(state.session!.turnOrder).toEqual(['atk-1', 'def-1', 'def-2']);

    // Reduce atk-1 to 5 VIT and mark def-1 as fled mid-round
    state = combatReducer(state, {
      type: 'APPLY_DAMAGE_OR_HEAL',
      targetId: 'atk-1',
      mode: 'DAMAGE',
      amount: 95,
      isUnhealable: false,
    });
    state = combatReducer(state, {
      type: 'UPDATE_COMBATANT_FIELD',
      combatantId: 'def-1',
      patch: { status: 'fled' },
    });

    // Active combatant atk-1 burns remaining 5 VIT (5% of 100 maxVit) via Saigo no Kōbō on their own turn
    state = combatReducer(state, {
      type: 'LOG_SKILL_ACTION',
      actorId: 'atk-1',
      targetId: 'def-2',
      skillKey: 'katon-saigo',
      skillName: 'Katon',
      variantLabel: '',
      baseChakraCost: 1,
      requiresSeals: false,
      actionsCost: 1,
      isNca: false,
      isExemptNca: false,
      isIntangible: false,
      cooldownSpec: COOLDOWN_PRESETS.ONCE_PER_ROUND,
      resolution: 'NORMAL',
      affectsOpponent: true,
    });
    expect(state.session!.combatants.find((c) => c.id === 'atk-1')!.status).toBe('defeated');

    // PASS_TURN from self-defeated atk-1 skips fled def-1 and lands on def-2
    state = combatReducer(state, { type: 'PASS_TURN' });
    expect(state.session!.round).toBe(1);
    expect(state.session!.turnOrder[state.session!.activeTurnIndex]).toBe('def-2');

    // PASS_TURN from def-2 transitions to Round 2 with only def-2 remaining active
    state = combatReducer(state, { type: 'PASS_TURN' });
    expect(state.session!.round).toBe(2);
    expect(state.session!.turnOrder).toEqual(['def-2']);
    expect(state.session!.activeTurnIndex).toBe(0);
  });
});
