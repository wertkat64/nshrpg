import { describe, expect, it } from 'vitest';
import { COOLDOWN_PRESETS } from '../../src/combat/constants/rules';
import { combatReducer } from '../../src/combat/engine/combatReducer';
import { deriveCombatSnapshot } from '../../src/combat/engine/deriveCombatState';
import type { CombatSetupDraft, CombatStateWithUndo } from '../../src/combat/types';

function makeSetup(overrides: Partial<CombatSetupDraft> = {}): CombatSetupDraft {
  return {
    slots: [
      {
        id: 'atk-1',
        team: 'attacker',
        sourceCharacterId: null,
        name: 'Ark',
        rankCode: 'CHUNIN',
        stats: null,
        sheetTechniques: [],
        maxVit: 1825,
        maxCh: 700,
        extraChMax: 100,
        baseVel: 8,
        intToolUsesMax: 3,
      },
      {
        id: 'def-1',
        team: 'defender',
        sourceCharacterId: null,
        name: 'Sasui',
        rankCode: 'CHUNIN',
        stats: null,
        sheetTechniques: [],
        maxVit: 2500,
        maxCh: 775,
        extraChMax: 0,
        baseVel: 9,
        intToolUsesMax: 3,
      },
    ],
    firstTurnInitiatorSlotId: null,
    ...overrides,
  };
}

describe('combatReducer', () => {
  it('starts directly in Round 1 Turn 1 sorted by VEL or Round 1 initiator', () => {
    const defaultStart = combatReducer(
      { session: null, undoStack: [] },
      { type: 'START_COMBAT', setup: makeSetup() },
    );
    expect(defaultStart.session?.round).toBe(1);
    expect(defaultStart.session?.roundTurnOrder).toEqual(['def-1', 'atk-1']);
    expect(defaultStart.session?.activeTurnIndex).toBe(0);

    const initiatorStart = combatReducer(
      { session: null, undoStack: [] },
      { type: 'START_COMBAT', setup: makeSetup({ firstTurnInitiatorSlotId: 'atk-1' }) },
    );
    expect(initiatorStart.session?.roundTurnOrder).toEqual(['atk-1', 'def-1']);
  });

  it('adds, updates, deletes log entries and supports UNDO across all mutations', () => {
    let state: CombatStateWithUndo = combatReducer(
      { session: null, undoStack: [] },
      { type: 'START_COMBAT', setup: makeSetup() },
    );

    state = combatReducer(state, {
      type: 'ADD_LOG_ENTRY',
      entry: {
        combatantId: 'def-1',
        skillKey: 'kemono-fuinjutsu',
        skillName: 'Kemono Fūinjutsu',
        chCost: 55,
        extraChCost: 0,
        damageTaken: 438,
        cooldownSpec: COOLDOWN_PRESETS.EVERY_3_ROUNDS,
        consumesAction: false,
        consumesIntTool: false,
        isFleeAction: false,
      },
    });

    const entryId = state.session!.entries[0]!.id;
    let snap = deriveCombatSnapshot(state.session!);
    expect(snap.combatantsById['def-1']!.currentVit).toBe(2062);
    expect(snap.combatantsById['def-1']!.currentCh).toBe(720);
    expect(snap.teams.defender.actionsRemaining).toBe(3);

    // Inline update changes damageTaken from 438 -> 200
    state = combatReducer(state, {
      type: 'UPDATE_LOG_ENTRY',
      entryId,
      entry: {
        combatantId: 'def-1',
        skillKey: 'kemono-fuinjutsu',
        skillName: 'Kemono Fūinjutsu',
        chCost: 55,
        extraChCost: 0,
        damageTaken: 200,
        cooldownSpec: COOLDOWN_PRESETS.EVERY_3_ROUNDS,
        consumesAction: false,
        consumesIntTool: false,
        isFleeAction: false,
      },
    });
    snap = deriveCombatSnapshot(state.session!);
    expect(snap.combatantsById['def-1']!.currentVit).toBe(2300);

    // Delete restores VIT & CH
    state = combatReducer(state, { type: 'DELETE_LOG_ENTRY', entryId });
    snap = deriveCombatSnapshot(state.session!);
    expect(snap.combatantsById['def-1']!.currentVit).toBe(2500);
    expect(snap.combatantsById['def-1']!.currentCh).toBe(775);

    // Undo restores the edited entry
    state = combatReducer(state, { type: 'UNDO' });
    snap = deriveCombatSnapshot(state.session!);
    expect(snap.combatantsById['def-1']!.currentVit).toBe(2300);
  });

  it('ends sustained POST_EFFECT_ROUNDS cooldowns and advances turns skipping defeated fighters', () => {
    let state: CombatStateWithUndo = combatReducer(
      { session: null, undoStack: [] },
      { type: 'START_COMBAT', setup: makeSetup({ firstTurnInitiatorSlotId: 'atk-1' }) },
    );

    state = combatReducer(state, {
      type: 'ADD_LOG_ENTRY',
      entry: {
        combatantId: 'atk-1',
        skillKey: 'sustained-armor',
        skillName: 'Armadura Elemental',
        chCost: 40,
        extraChCost: 0,
        damageTaken: 0,
        cooldownSpec: COOLDOWN_PRESETS.POST_EFFECT_2_ROUNDS,
        consumesAction: true,
        consumesIntTool: false,
        isFleeAction: false,
      },
    });
    const entryId = state.session!.entries[0]!.id;

    // Pass turn -> moves to def-1 (still Round 1)
    state = combatReducer(state, { type: 'PASS_TURN' });
    expect(state.session?.round).toBe(1);
    expect(deriveCombatSnapshot(state.session!).activeTurnCombatantId).toBe('def-1');

    // Pass turn -> advances to Round 2 (VEL order: def-1 then atk-1)
    state = combatReducer(state, { type: 'PASS_TURN' });
    expect(state.session?.round).toBe(2);
    expect(state.session?.roundTurnOrder).toEqual(['def-1', 'atk-1']);

    // End sustained cooldown in Round 2 -> available at Round 2 + 2 = Round 4
    state = combatReducer(state, { type: 'END_SUSTAINED_COOLDOWN', entryId });
    const snapR2 = deriveCombatSnapshot(state.session!);
    expect(snapR2.combatantsById['atk-1']!.activeCooldowns[0]).toMatchObject({
      isSustainedActive: false,
      endedAtRound: 2,
      availableAtRound: 4,
    });

    // Defeat atk-1 and verify PASS_TURN skips atk-1 in Round 3
    state = combatReducer(state, {
      type: 'ADD_LOG_ENTRY',
      entry: {
        combatantId: 'atk-1',
        skillKey: 'essential:take-damage',
        skillName: 'Recibe daño',
        chCost: 0,
        extraChCost: 0,
        damageTaken: 2000,
        cooldownSpec: COOLDOWN_PRESETS.NONE,
        consumesAction: false,
        consumesIntTool: false,
        isFleeAction: false,
      },
    });
    state = combatReducer(state, { type: 'PASS_TURN' }); // Round 2 -> Round 3
    expect(state.session?.round).toBe(3);
    expect(state.session?.roundTurnOrder).toEqual(['def-1']);
  });
});
