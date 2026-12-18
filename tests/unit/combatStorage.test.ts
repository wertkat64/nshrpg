import { describe, expect, it } from 'vitest';
import { COOLDOWN_PRESETS } from '../../src/combat/constants/rules';
import {
  COMBAT_STORAGE_KEY,
  LEGACY_COMBAT_STORAGE_KEY,
  MAX_COMBAT_LOG_ENTRIES,
} from '../../src/combat/constants/storage';
import { combatReducer } from '../../src/combat/engine/combatReducer';
import {
  clearCombatSession,
  createDefaultSetupDraft,
  loadCombatSession,
  saveCombatSession,
  type CombatStorageLike,
} from '../../src/combat/storage/combatStorage';

function createMemoryStorage(): CombatStorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

describe('combatStorage', () => {
  it('saves and loads a v2 combat session round-trip', () => {
    const storage = createMemoryStorage();
    const draft = createDefaultSetupDraft();
    let started = combatReducer(
      { session: null, undoStack: [] },
      { type: 'START_COMBAT', setup: draft },
    );
    started = combatReducer(started, {
      type: 'ADD_LOG_ENTRY',
      entry: {
        combatantId: 'slot-attacker-1',
        skillKey: 'toppa',
        skillName: 'Fūton: Toppa',
        chCost: 30,
        extraChCost: 0,
        damageTaken: 0,
        cooldownSpec: COOLDOWN_PRESETS.EVERY_3_ROUNDS,
        consumesAction: true,
        consumesIntTool: false,
        isFleeAction: false,
      },
    });

    const saveRes = saveCombatSession(started.session, draft, storage);
    expect(saveRes.ok).toBe(true);

    const loaded = loadCombatSession(storage);
    expect(loaded.recoveredFromCorruption).toBe(false);
    expect(loaded.errorCode).toBeNull();
    expect(loaded.session).not.toBeNull();
    expect(loaded.session!.roster).toHaveLength(2);
    expect(loaded.session!.entries).toHaveLength(1);
    expect(loaded.setupDraft.slots).toHaveLength(2);
  });

  it('recovers gracefully from corrupted JSON or unsupported schema version', () => {
    const storage = createMemoryStorage();
    storage.setItem(COMBAT_STORAGE_KEY, '{bad json!!!');
    const corrupted = loadCombatSession(storage);
    expect(corrupted.recoveredFromCorruption).toBe(true);
    expect(corrupted.session).toBeNull();

    storage.setItem(COMBAT_STORAGE_KEY, JSON.stringify({ version: 99, session: {} }));
    const wrongVersion = loadCombatSession(storage);
    expect(wrongVersion.recoveredFromCorruption).toBe(true);
    expect(wrongVersion.session).toBeNull();
  });

  it('migrates legacy v1 setupDraft slots cleanly and clears legacy key', () => {
    const storage = createMemoryStorage();
    storage.setItem(
      LEGACY_COMBAT_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        setupDraft: {
          slots: [
            {
              id: 'slot-attacker-1',
              team: 'attacker',
              name: 'Sasui',
              maxVit: 2500,
              maxCh: 775,
              extraChMax: 100,
              baseVel: 9,
              intToolUsesMax: 3,
            },
            {
              id: 'slot-defender-1',
              team: 'defender',
              name: 'Ark',
              maxVit: 1825,
              maxCh: 700,
              extraChMax: 0,
              baseVel: 8,
              intToolUsesMax: 3,
            },
          ],
          firstTurnInitiatorSlotId: 'slot-attacker-1',
          startWithPrepRound: true,
          initialTerrain: 'MUDDY',
        },
        session: { phase: 'active', round: 3 },
      }),
    );

    const loaded = loadCombatSession(storage);
    expect(loaded.recoveredFromCorruption).toBe(false);
    expect(loaded.session).toBeNull();
    expect(loaded.setupDraft.slots[0]!.name).toBe('Sasui');
    expect(loaded.setupDraft.slots[0]!.maxVit).toBe(2500);
    expect(loaded.setupDraft.firstTurnInitiatorSlotId).toBe('slot-attacker-1');
    expect(storage.getItem(LEGACY_COMBAT_STORAGE_KEY)).toBeNull();
  });

  it('clamps oversized arrays, filters orphan log entries, and clears storage cleanly', () => {
    const storage = createMemoryStorage();
    const draft = createDefaultSetupDraft();
    const started = combatReducer(
      { session: null, undoStack: [] },
      { type: 'START_COMBAT', setup: draft },
    );

    const oversizedEntries = Array.from({ length: MAX_COMBAT_LOG_ENTRIES + 50 }, (_, i) => ({
      id: `log-${i}`,
      round: 1,
      combatantId: i === MAX_COMBAT_LOG_ENTRIES + 49 ? 'unknown-id' : 'slot-attacker-1',
      skillKey: 'skill',
      skillName: 'X'.repeat(300),
      chCost: 0,
      extraChCost: 0,
      damageTaken: 0,
      cooldownSpec: COOLDOWN_PRESETS.NONE,
      endedAtRound: null,
      consumesAction: true,
      consumesIntTool: false,
      isFleeAction: false,
    }));

    saveCombatSession({ ...started.session!, entries: oversizedEntries }, draft, storage);
    const loaded = loadCombatSession(storage);
    expect(loaded.session!.entries).toHaveLength(MAX_COMBAT_LOG_ENTRIES - 1);
    expect(loaded.session!.entries[0]!.skillName.length).toBeLessThanOrEqual(140);

    const cleared = clearCombatSession(storage);
    expect(cleared.ok).toBe(true);
    expect(loadCombatSession(storage).session).toBeNull();
  });

  it('persists and sanitizes combo tokens cleanly in v2 storage', () => {
    const storage = createMemoryStorage();
    const draft = createDefaultSetupDraft();
    let started = combatReducer(
      { session: null, undoStack: [] },
      { type: 'START_COMBAT', setup: draft },
    );
    started = combatReducer(started, {
      type: 'ADD_LOG_ENTRY',
      entry: {
        combatantId: 'slot-attacker-1',
        skillKey: 'essential:defend',
        skillName: 'Defender / Bloqueo + Joubu',
        tokens: [
          {
            id: 't1',
            skillKey: 'essential:defend',
            label: 'Defender / Bloqueo',
            kind: 'essential',
            chCost: 0,
            cooldownSpec: COOLDOWN_PRESETS.NONE,
            endedAtRound: null,
            consumesAction: false,
            consumesIntTool: false,
            isFleeAction: false,
          },
          {
            id: 't2',
            skillKey: 'sheet-joubu',
            label: 'Joubu',
            kind: 'passive',
            chCost: 0,
            cooldownSpec: COOLDOWN_PRESETS.ONCE_PER_COMBAT,
            endedAtRound: null,
            consumesAction: false,
            consumesIntTool: false,
            isFleeAction: false,
          },
        ],
        chCost: 0,
        extraChCost: 0,
        damageTaken: 0,
        cooldownSpec: COOLDOWN_PRESETS.ONCE_PER_COMBAT,
        consumesAction: false,
        consumesIntTool: false,
        isFleeAction: false,
      },
    });

    saveCombatSession(started.session, draft, storage);
    const loaded = loadCombatSession(storage);
    expect(loaded.session!.entries[0]!.tokens).toHaveLength(2);
    expect(loaded.session!.entries[0]!.tokens![1]).toMatchObject({
      label: 'Joubu',
      kind: 'passive',
      cooldownSpec: COOLDOWN_PRESETS.ONCE_PER_COMBAT,
    });
  });
});
