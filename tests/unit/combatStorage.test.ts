import { describe, expect, it } from 'vitest';
import { COMBAT_STORAGE_KEY, MAX_COMBAT_LOG_ENTRIES } from '../../src/combat/constants/storage';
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
  it('saves and loads a combat session round-trip', () => {
    const storage = createMemoryStorage();
    const draft = createDefaultSetupDraft();
    const started = combatReducer(
      { session: null, undoStack: [] },
      { type: 'START_COMBAT', setup: draft },
    );

    const saveRes = saveCombatSession(started.session, draft, storage);
    expect(saveRes.ok).toBe(true);

    const loaded = loadCombatSession(storage);
    expect(loaded.recoveredFromCorruption).toBe(false);
    expect(loaded.errorCode).toBeNull();
    expect(loaded.session).not.toBeNull();
    expect(loaded.session!.combatants).toHaveLength(2);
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

  it('clamps oversized arrays and clears storage cleanly', () => {
    const storage = createMemoryStorage();
    const draft = createDefaultSetupDraft();
    const started = combatReducer(
      { session: null, undoStack: [] },
      { type: 'START_COMBAT', setup: draft },
    );

    const oversizedLog = Array.from({ length: MAX_COMBAT_LOG_ENTRIES + 50 }, (_, i) => ({
      id: `log-${i}`,
      round: 1,
      actorId: 'slot-attacker-1',
      actorName: 'A',
      targetId: null,
      kind: 'SKILL' as const,
      skillName: 'X'.repeat(300),
      variantLabel: '',
      resolution: 'NORMAL' as const,
      actionsSpent: 1,
      baseChakraCost: 0,
      actualChakraCost: 0,
      extraChakraSpent: 0,
      damageDealtOrTaken: 0,
      saigoBurnDamage: 0,
      cooldownLabel: '',
      notes: '',
      affectsOpponent: false,
    }));

    saveCombatSession({ ...started.session!, log: oversizedLog }, draft, storage);
    const loaded = loadCombatSession(storage);
    expect(loaded.session!.log).toHaveLength(MAX_COMBAT_LOG_ENTRIES);
    expect(loaded.session!.log[0]!.skillName.length).toBeLessThanOrEqual(140);

    const cleared = clearCombatSession(storage);
    expect(cleared.ok).toBe(true);
    expect(loadCombatSession(storage).session).toBeNull();
  });
});
