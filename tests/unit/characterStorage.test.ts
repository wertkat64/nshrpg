import { describe, expect, it } from 'vitest';
import {
  deleteCharacter,
  loadCharacters,
  slugifyFilename,
  upsertCharacter,
  type StorageLike,
} from '../../src/characters/storage/characterStorage';
import { CHARACTER_STORAGE_KEY } from '../../src/characters/constants/storage';
import {
  INITIAL_STATS,
  isCatalogTechniqueRef,
  type CharacterDraft,
} from '../../src/rules';

class MemoryStorage implements StorageLike {
  private readonly store = new Map<string, string>();

  getItem(key: string): string | null {
    return this.store.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.store.set(key, value);
  }

  removeItem(key: string): void {
    this.store.delete(key);
  }
}

function makeDraft(name: string, id: string | null = null): CharacterDraft {
  return {
    id,
    profile: {
      name,
      village: 'Konohagakure',
      ninjaRank: 'Chūnin',
      specialty: 'Katon',
    },
    stats: { ...INITIAL_STATS, NIN: 4.5, TAI: 3.5 },
    techniques: [
      {
        kind: 'custom',
        id: 'tech-1',
        name: 'Katon',
        category: 'NINJUTSU',
        rank: 'C',
        chakraCost: '100',
        effectType: 'DAMAGE',
        formula: 'NIN * 1.10',
        description: 'Fireball attack',
      },
    ],
  };
}

describe('characterStorage validated localStorage boundary', () => {
  it('returns empty list cleanly when storage has no data', () => {
    const storage = new MemoryStorage();
    const res = loadCharacters(storage);
    expect(res).toEqual({
      characters: [],
      recoveredFromCorruption: false,
      errorCode: null,
    });
  });

  it('supports create, update (preserving createdAt), sort by updatedAt desc, and delete', async () => {
    const storage = new MemoryStorage();

    const first = upsertCharacter(makeDraft('Naruto Uzumaki'), storage);
    expect(first.ok).toBe(true);
    expect(first.character).not.toBeNull();
    const narutoId = first.character!.id;
    const narutoCreatedAt = first.character!.createdAt;

    await new Promise((r) => setTimeout(r, 5));

    const second = upsertCharacter(makeDraft('Sasuke Uchiha'), storage);
    expect(second.ok).toBe(true);
    expect(second.characters.map((c) => c.profile.name)).toEqual([
      'Sasuke Uchiha',
      'Naruto Uzumaki',
    ]);

    await new Promise((r) => setTimeout(r, 5));

    const updatedNaruto = upsertCharacter(
      {
        ...makeDraft('Naruto Hokage', narutoId),
      },
      storage,
    );
    expect(updatedNaruto.ok).toBe(true);
    expect(updatedNaruto.character!.createdAt).toBe(narutoCreatedAt);
    expect(updatedNaruto.characters.map((c) => c.profile.name)).toEqual([
      'Naruto Hokage',
      'Sasuke Uchiha',
    ]);

    const deleted = deleteCharacter(narutoId, storage);
    expect(deleted.ok).toBe(true);
    expect(deleted.characters.map((c) => c.profile.name)).toEqual(['Sasuke Uchiha']);
  });

  it('rejects empty character name with MISSING_NAME without mutating storage', () => {
    const storage = new MemoryStorage();
    const res = upsertCharacter(makeDraft('   '), storage);
    expect(res.ok).toBe(false);
    expect(res.errorCode).toBe('MISSING_NAME');
    expect(res.character).toBeNull();
    expect(loadCharacters(storage).characters).toEqual([]);
  });

  it('recovers safely from malformed JSON, wrong schema version, and non-array payloads', () => {
    const storage = new MemoryStorage();

    storage.setItem(CHARACTER_STORAGE_KEY, '{not-valid-json');
    expect(loadCharacters(storage)).toEqual({
      characters: [],
      recoveredFromCorruption: true,
      errorCode: null,
    });

    storage.setItem(CHARACTER_STORAGE_KEY, JSON.stringify({ version: 99, characters: [] }));
    expect(loadCharacters(storage).recoveredFromCorruption).toBe(true);

    storage.setItem(CHARACTER_STORAGE_KEY, JSON.stringify({ version: 1, characters: 'oops' }));
    expect(loadCharacters(storage).recoveredFromCorruption).toBe(true);
  });

  it('retains valid characters while dropping corrupted entries and sanitizing invalid fields', () => {
    const storage = new MemoryStorage();
    storage.setItem(
      CHARACTER_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        characters: [
          {
            id: 'valid-1',
            profile: { name: 'Shikamaru', village: 'Konoha', ninjaRank: 'Jōnin', specialty: 'Shadows' },
            stats: { NIN: 9.9, TAI: 'bad', GEN: 2.3 },
            techniques: [
              {
                id: 't1',
                name: 'Kagemane',
                category: 'INVALID_CAT',
                rank: 'INVALID_RANK',
                chakraCost: 123,
                effectType: 'INVALID_TYPE',
                formula: 'INT * 0.5',
                description: 'Immobilizes target',
              },
            ],
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-02T00:00:00.000Z',
          },
          { id: '', profile: { name: 'Missing ID' } },
          'not-an-object',
          {
            id: 'valid-1', // duplicate ID
            profile: { name: 'Duplicate' },
          },
        ],
      }),
    );

    const res = loadCharacters(storage);
    expect(res.recoveredFromCorruption).toBe(true);
    expect(res.errorCode).toBeNull();
    expect(res.characters).toHaveLength(1);

    const char = res.characters[0]!;
    expect(char.stats.NIN).toBe(5.0);
    expect(char.stats.TAI).toBe(0.5);
    expect(char.stats.GEN).toBe(2.5);
    expect(char.techniques[0]).toMatchObject({
      category: 'OTHER',
      rank: 'D',
      effectType: 'UTILITY',
      chakraCost: '',
    });
  });

  it('silently migrates legacy Spanish enum values and Independiente rank without flagging corruption', () => {
    const storage = new MemoryStorage();
    storage.setItem(
      CHARACTER_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        characters: [
          {
            id: 'legacy-1',
            profile: {
              name: 'Zabuza',
              village: 'Kirigakure',
              ninjaRank: 'Independiente',
              specialty: 'Silent Killing',
            },
            stats: INITIAL_STATS,
            techniques: [
              {
                id: 'lt-1',
                name: 'Kubikiribōchō',
                category: 'Armas',
                rank: 'Especial',
                chakraCost: '0',
                effectType: 'Daño',
                formula: 'FUE * 1.0',
                description: 'Heavy sword strike',
              },
              {
                id: 'lt-2',
                name: 'Water Cloak',
                category: 'Pasiva',
                rank: 'B',
                chakraCost: '50',
                effectType: 'Defensa',
                formula: 'NIN * 0.8',
                description: '',
              },
              {
                id: 'lt-3',
                name: 'Hidden Mist',
                category: 'Otra',
                rank: 'C',
                chakraCost: '100',
                effectType: 'Utilidad / Pasiva',
                formula: '',
                description: '',
              },
            ],
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-02T00:00:00.000Z',
          },
        ],
      }),
    );

    const res = loadCharacters(storage);
    expect(res.errorCode).toBeNull();
    expect(res.recoveredFromCorruption).toBe(false);
    expect(res.characters).toHaveLength(1);

    const char = res.characters[0]!;
    expect(char.profile.ninjaRank).toBe('Independent');
    expect(
      char.techniques.map((t) =>
        isCatalogTechniqueRef(t) ? [t.kind] : [t.category, t.rank, t.effectType],
      ),
    ).toEqual([
      ['WEAPONS', 'SPECIAL', 'DAMAGE'],
      ['PASSIVE', 'B', 'DEFENSE'],
      ['OTHER', 'C', 'UTILITY'],
    ]);
  });

  it('handles storage exceptions (QuotaExceededError / SecurityError / null storage) with StorageErrorCode', () => {
    expect(loadCharacters(null).errorCode).toBe('UNAVAILABLE');
    expect(upsertCharacter(makeDraft('Test'), null)).toMatchObject({
      ok: false,
      errorCode: 'UNAVAILABLE',
    });
    expect(deleteCharacter('id-1', null)).toMatchObject({
      ok: false,
      errorCode: 'UNAVAILABLE',
    });

    const quotaStorage: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {},
    };
    const writeFail = upsertCharacter(makeDraft('Test'), quotaStorage);
    expect(writeFail.ok).toBe(false);
    expect(writeFail.errorCode).toBe('WRITE_ERROR');

    const securityStorage: StorageLike = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('SecurityError');
      },
      removeItem: () => {},
    };
    const readFail = loadCharacters(securityStorage);
    expect(readFail.characters).toEqual([]);
    expect(readFail.errorCode).toBe('READ_ERROR');
  });

  it('slugifies filenames safely with English fallback', () => {
    expect(slugifyFilename('Sasuke Uchiha · Rinnegan!')).toBe('sasuke-uchiha-rinnegan');
    expect(slugifyFilename('Kūchiyose / Ñandú')).toBe('kuchiyose-nandu');
    expect(slugifyFilename('   ---   ')).toBe('nshrpg-character');
  });

  it('migrates v1 payloads to kind: custom, persists v2 catalog refs, sanitizes invalid catalogIds, and upgrades envelope to v2 on write', () => {
    const storage = new MemoryStorage();
    storage.setItem(
      CHARACTER_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        characters: [
          {
            id: 'v1-char',
            profile: { name: 'Haku', village: 'Kirigakure', ninjaRank: 'Genin', specialty: 'Yuki' },
            stats: INITIAL_STATS,
            techniques: [
              {
                id: 'v1-t1',
                name: 'Custom Senbon',
                category: 'WEAPONS',
                rank: 'D',
                chakraCost: '10',
                effectType: 'DAMAGE',
                formula: 'AGI * 0.5',
                description: 'Legacy v1 custom technique',
              },
            ],
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
          },
        ],
      }),
    );

    const migrated = loadCharacters(storage);
    expect(migrated.recoveredFromCorruption).toBe(false);
    expect(migrated.characters[0]!.techniques[0]).toMatchObject({
      kind: 'custom',
      id: 'v1-t1',
      name: 'Custom Senbon',
    });

    // Save a draft with mixed custom + catalog techniques (and duplicate catalogId)
    const saved = upsertCharacter(
      {
        id: 'v1-char',
        profile: migrated.characters[0]!.profile,
        stats: INITIAL_STATS,
        techniques: [
          ...migrated.characters[0]!.techniques,
          {
            kind: 'catalog',
            id: 'cat-ref-1',
            catalogId: 'kirigakure/clan-yuki/yuki-senbon',
            cachedName: 'YUKI SENBON - MIL AGUJAS DE NIEVE',
          },
          {
            kind: 'catalog',
            id: 'cat-ref-dup',
            catalogId: 'kirigakure/clan-yuki/yuki-senbon',
            cachedName: 'Duplicate should be deduped',
          },
        ],
      },
      storage,
    );
    expect(saved.ok).toBe(true);
    expect(saved.character!.techniques).toHaveLength(2);
    const envelope = JSON.parse(storage.getItem(CHARACTER_STORAGE_KEY)!);
    expect(envelope.version).toBe(2);

    // Corrupted catalogId and unknown kind drop safely and flag recoveredFromCorruption
    storage.setItem(
      CHARACTER_STORAGE_KEY,
      JSON.stringify({
        version: 2,
        characters: [
          {
            id: 'v2-bad',
            profile: { name: 'Tester', village: '', ninjaRank: '', specialty: '' },
            stats: INITIAL_STATS,
            techniques: [
              { kind: 'catalog', id: 'bad-1', catalogId: '../escape/path', cachedName: 'Bad' },
              { kind: 'unknown_kind', id: 'bad-2', name: 'Bad kind' },
              {
                kind: 'catalog',
                id: 'good-1',
                catalogId: 'general/armas/boushuriken',
                cachedName: 'BOUSHURIKEN',
              },
            ],
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
          },
        ],
      }),
    );

    const validated = loadCharacters(storage);
    expect(validated.recoveredFromCorruption).toBe(true);
    expect(validated.characters[0]!.techniques).toEqual([
      {
        kind: 'catalog',
        id: 'good-1',
        catalogId: 'general/armas/boushuriken',
        cachedName: 'BOUSHURIKEN',
      },
    ]);
  });
});
