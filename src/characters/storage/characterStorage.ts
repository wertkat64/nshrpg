import {
  clampHalfPoints,
  DEFAULT_TECHNIQUE_CATEGORY,
  DEFAULT_TECHNIQUE_EFFECT_TYPE,
  DEFAULT_TECHNIQUE_RANK,
  fromHalfPoints,
  HALF_POINT_MULTIPLIER,
  MAX_FORMULA_LENGTH,
  MAX_TECHNIQUES_PER_CHARACTER,
  MIN_STAT_VALUE,
  STAT_KEYS,
  TECHNIQUE_CATEGORIES,
  TECHNIQUE_EFFECT_TYPES,
  TECHNIQUE_RANKS,
  type Character,
  type CharacterDraft,
  type CharacterProfile,
  type CharacterTechnique,
  type CustomTechnique,
  type StatsMap,
  type TechniqueCategory,
  type TechniqueEffectType,
  type TechniqueRank,
} from '../../rules';
import {
  CHARACTER_STORAGE_KEY,
  CHARACTER_STORAGE_SCHEMA_VERSION,
  DEFAULT_EXPORT_FILENAME_SLUG,
  MAX_CATALOG_ID_LENGTH,
  MAX_DESCRIPTION_LENGTH,
  MAX_STORED_CHARACTERS,
  MAX_TEXT_FIELD_LENGTH,
  SUPPORTED_STORAGE_SCHEMA_VERSIONS,
  type StorageErrorCode,
} from '../constants/storage';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface StorageLoadResult {
  readonly characters: readonly Character[];
  readonly recoveredFromCorruption: boolean;
  readonly errorCode: StorageErrorCode | null;
}

export interface StorageUpsertResult {
  readonly ok: boolean;
  readonly characters: readonly Character[];
  readonly character: Character | null;
  readonly errorCode: StorageErrorCode | null;
}

export interface StorageDeleteResult {
  readonly ok: boolean;
  readonly characters: readonly Character[];
  readonly errorCode: StorageErrorCode | null;
}

interface StorageEnvelope {
  readonly version: number;
  readonly characters: readonly Character[];
}

const CATEGORY_SET: ReadonlySet<string> = new Set<string>(TECHNIQUE_CATEGORIES);
const RANK_SET: ReadonlySet<string> = new Set<string>(TECHNIQUE_RANKS);
const EFFECT_TYPE_SET: ReadonlySet<string> = new Set<string>(TECHNIQUE_EFFECT_TYPES);

const LEGACY_CATEGORY_MAP: Readonly<Record<string, TechniqueCategory>> = {
  Ninjutsu: 'NINJUTSU',
  Taijutsu: 'TAIJUTSU',
  Genjutsu: 'GENJUTSU',
  Armas: 'WEAPONS',
  Pasiva: 'PASSIVE',
  Otra: 'OTHER',
};

const LEGACY_RANK_MAP: Readonly<Record<string, TechniqueRank>> = {
  Especial: 'SPECIAL',
};

const LEGACY_EFFECT_TYPE_MAP: Readonly<Record<string, TechniqueEffectType>> = {
  Daño: 'DAMAGE',
  Defensa: 'DEFENSE',
  'Utilidad / Pasiva': 'UTILITY',
};

const LEGACY_NINJA_RANK_MAP: Readonly<Record<string, string>> = {
  Independiente: 'Independent',
};

let fallbackIdCounter = 0;

function generateId(prefix: string): string {
  try {
    const uuid = globalThis.crypto?.randomUUID?.();
    if (typeof uuid === 'string' && uuid.length > 0) {
      return uuid;
    }
  } catch {
    // Fallback below when crypto.randomUUID is unavailable.
  }
  fallbackIdCounter += 1;
  return `${prefix}-${Date.now()}-${fallbackIdCounter}-${Math.random().toString(36).slice(2, 8)}`;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizeString(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLength);
}

function sanitizeMultilineString(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\r\n?/g, '\n').trim().slice(0, maxLength);
}

function sanitizeIsoTimestamp(value: unknown, fallbackIso: string): string {
  if (typeof value !== 'string' || value.trim() === '') return fallbackIso;
  const parsedMs = Date.parse(value);
  return Number.isFinite(parsedMs) ? new Date(parsedMs).toISOString() : fallbackIso;
}

function sanitizeStats(rawStats: unknown): StatsMap {
  const record = isPlainRecord(rawStats) ? rawStats : {};
  const result = {} as Record<string, number>;

  for (const key of STAT_KEYS) {
    const candidate = record[key];
    if (typeof candidate === 'number' && Number.isFinite(candidate)) {
      const clampedHalf = clampHalfPoints(Math.round(candidate * HALF_POINT_MULTIPLIER));
      result[key] = fromHalfPoints(clampedHalf);
    } else {
      result[key] = MIN_STAT_VALUE;
    }
  }

  return result as StatsMap;
}

function sanitizeProfile(rawProfile: unknown): CharacterProfile {
  const record = isPlainRecord(rawProfile) ? rawProfile : {};
  const rawNinjaRank = sanitizeString(record.ninjaRank, MAX_TEXT_FIELD_LENGTH);
  const ninjaRank = Object.hasOwn(LEGACY_NINJA_RANK_MAP, rawNinjaRank)
    ? LEGACY_NINJA_RANK_MAP[rawNinjaRank]!
    : rawNinjaRank;

  return {
    name: sanitizeString(record.name, MAX_TEXT_FIELD_LENGTH),
    village: sanitizeString(record.village, MAX_TEXT_FIELD_LENGTH),
    ninjaRank,
    specialty: sanitizeString(record.specialty, MAX_TEXT_FIELD_LENGTH),
  };
}

function migrateEnumValue<T extends string>(
  rawValue: unknown,
  canonicalSet: ReadonlySet<string>,
  legacyMap: Readonly<Record<string, T>>,
  fallback: T,
): T {
  if (typeof rawValue !== 'string') return fallback;
  if (canonicalSet.has(rawValue)) return rawValue as T;
  if (Object.hasOwn(legacyMap, rawValue)) return legacyMap[rawValue]!;
  return fallback;
}

const CATALOG_ID_PATTERN = /^[a-z0-9][a-z0-9/-]*$/;

function sanitizeTechniqueId(rawId: unknown, usedIds: Set<string>): string {
  let techId = sanitizeString(rawId, MAX_TEXT_FIELD_LENGTH);
  if (techId === '' || usedIds.has(techId)) {
    techId = generateId('tech');
  }
  usedIds.add(techId);
  return techId;
}

function sanitizeCustomTechnique(
  rawTech: Record<string, unknown>,
  usedIds: Set<string>,
): CustomTechnique {
  const techId = sanitizeTechniqueId(rawTech.id, usedIds);

  const category = migrateEnumValue(
    rawTech.category,
    CATEGORY_SET,
    LEGACY_CATEGORY_MAP,
    DEFAULT_TECHNIQUE_CATEGORY,
  );
  const rank = migrateEnumValue(
    rawTech.rank,
    RANK_SET,
    LEGACY_RANK_MAP,
    DEFAULT_TECHNIQUE_RANK,
  );
  const effectType = migrateEnumValue(
    rawTech.effectType,
    EFFECT_TYPE_SET,
    LEGACY_EFFECT_TYPE_MAP,
    DEFAULT_TECHNIQUE_EFFECT_TYPE,
  );

  return {
    kind: 'custom',
    id: techId,
    name: sanitizeString(rawTech.name, MAX_TEXT_FIELD_LENGTH),
    category,
    rank,
    chakraCost: sanitizeString(rawTech.chakraCost, MAX_TEXT_FIELD_LENGTH),
    effectType,
    formula: sanitizeString(rawTech.formula, MAX_FORMULA_LENGTH),
    description: sanitizeMultilineString(rawTech.description, MAX_DESCRIPTION_LENGTH),
  };
}

function sanitizeTechniques(rawList: unknown): {
  readonly techniques: readonly CharacterTechnique[];
  readonly hadInvalidEntries: boolean;
} {
  if (!Array.isArray(rawList)) {
    return { techniques: [], hadInvalidEntries: rawList !== undefined };
  }
  const usedIds = new Set<string>();
  const usedCatalogIds = new Set<string>();
  const sanitized: CharacterTechnique[] = [];
  let hadInvalidEntries = false;

  for (const item of rawList) {
    if (sanitized.length >= MAX_TECHNIQUES_PER_CHARACTER) break;
    if (!isPlainRecord(item)) {
      hadInvalidEntries = true;
      continue;
    }

    if (item.kind === 'catalog') {
      const rawCatalogId = typeof item.catalogId === 'string' ? item.catalogId.trim() : '';
      if (
        rawCatalogId === '' ||
        rawCatalogId.length > MAX_CATALOG_ID_LENGTH ||
        !CATALOG_ID_PATTERN.test(rawCatalogId)
      ) {
        hadInvalidEntries = true;
        continue;
      }
      if (usedCatalogIds.has(rawCatalogId)) {
        continue;
      }
      usedCatalogIds.add(rawCatalogId);
      const techId = sanitizeTechniqueId(item.id, usedIds);
      sanitized.push({
        kind: 'catalog',
        id: techId,
        catalogId: rawCatalogId,
        cachedName: sanitizeString(item.cachedName, MAX_TEXT_FIELD_LENGTH),
      });
      continue;
    }

    if (item.kind === undefined || item.kind === 'custom') {
      sanitized.push(sanitizeCustomTechnique(item, usedIds));
      continue;
    }

    hadInvalidEntries = true;
  }

  return { techniques: sanitized, hadInvalidEntries };
}

function sanitizeStoredCharacter(rawChar: unknown): {
  readonly character: Character | null;
  readonly hadInvalidEntries: boolean;
} {
  if (!isPlainRecord(rawChar)) return { character: null, hadInvalidEntries: true };
  const id = sanitizeString(rawChar.id, MAX_TEXT_FIELD_LENGTH);
  if (id === '') return { character: null, hadInvalidEntries: true };

  const epochIso = new Date(0).toISOString();
  const createdAt = sanitizeIsoTimestamp(rawChar.createdAt, epochIso);
  const updatedAt = sanitizeIsoTimestamp(rawChar.updatedAt, createdAt);
  const { techniques, hadInvalidEntries } = sanitizeTechniques(rawChar.techniques);

  return {
    character: {
      id,
      profile: sanitizeProfile(rawChar.profile),
      stats: sanitizeStats(rawChar.stats),
      techniques,
      createdAt,
      updatedAt,
    },
    hadInvalidEntries,
  };
}

function sortByUpdatedDesc(characters: readonly Character[]): Character[] {
  return [...characters].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

function resolveStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function writeEnvelope(storage: StorageLike, characters: readonly Character[]): boolean {
  const envelope: StorageEnvelope = {
    version: CHARACTER_STORAGE_SCHEMA_VERSION,
    characters,
  };
  try {
    storage.setItem(CHARACTER_STORAGE_KEY, JSON.stringify(envelope));
    return true;
  } catch {
    return false;
  }
}

/** Loads and validates persisted characters from localStorage without mutating storage on read. */
export function loadCharacters(storage?: StorageLike | null): StorageLoadResult {
  const target = resolveStorage(storage);
  if (target === null) {
    return {
      characters: [],
      recoveredFromCorruption: false,
      errorCode: 'UNAVAILABLE',
    };
  }

  let raw: string | null;
  try {
    raw = target.getItem(CHARACTER_STORAGE_KEY);
  } catch {
    return {
      characters: [],
      recoveredFromCorruption: false,
      errorCode: 'READ_ERROR',
    };
  }

  if (raw === null || raw.trim() === '') {
    return {
      characters: [],
      recoveredFromCorruption: false,
      errorCode: null,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {
      characters: [],
      recoveredFromCorruption: true,
      errorCode: null,
    };
  }

  if (
    !isPlainRecord(parsed) ||
    typeof parsed.version !== 'number' ||
    !SUPPORTED_STORAGE_SCHEMA_VERSIONS.has(parsed.version) ||
    !Array.isArray(parsed.characters)
  ) {
    return {
      characters: [],
      recoveredFromCorruption: true,
      errorCode: null,
    };
  }

  const seenIds = new Set<string>();
  const validCharacters: Character[] = [];
  let hadInvalidEntries = false;

  for (const item of parsed.characters) {
    if (validCharacters.length >= MAX_STORED_CHARACTERS) {
      hadInvalidEntries = true;
      break;
    }
    const { character: sanitized, hadInvalidEntries: itemInvalid } = sanitizeStoredCharacter(item);
    if (itemInvalid) {
      hadInvalidEntries = true;
    }
    if (sanitized === null || seenIds.has(sanitized.id)) {
      hadInvalidEntries = true;
      continue;
    }
    seenIds.add(sanitized.id);
    validCharacters.push(sanitized);
  }

  return {
    characters: sortByUpdatedDesc(validCharacters),
    recoveredFromCorruption: hadInvalidEntries,
    errorCode: null,
  };
}

/** Creates or updates a character in validated localStorage, preserving createdAt on updates. */
export function upsertCharacter(
  draft: CharacterDraft,
  storage?: StorageLike | null,
): StorageUpsertResult {
  const target = resolveStorage(storage);
  const current = loadCharacters(target);

  if (target === null) {
    return {
      ok: false,
      characters: current.characters,
      character: null,
      errorCode: 'UNAVAILABLE',
    };
  }

  if (current.errorCode !== null) {
    return {
      ok: false,
      characters: current.characters,
      character: null,
      errorCode: current.errorCode,
    };
  }

  const cleanName = sanitizeString(draft.profile.name, MAX_TEXT_FIELD_LENGTH);
  if (cleanName === '') {
    return {
      ok: false,
      characters: current.characters,
      character: null,
      errorCode: 'MISSING_NAME',
    };
  }

  const requestedId = draft.id !== null ? sanitizeString(draft.id, MAX_TEXT_FIELD_LENGTH) : '';
  const existing = requestedId !== ''
    ? current.characters.find((c) => c.id === requestedId)
    : undefined;

  if (!existing && current.characters.length >= MAX_STORED_CHARACTERS) {
    return {
      ok: false,
      characters: current.characters,
      character: null,
      errorCode: 'LIMIT_REACHED',
    };
  }

  const nowIso = new Date().toISOString();
  const id = requestedId !== '' ? requestedId : generateId('char');
  const createdAt = existing ? existing.createdAt : nowIso;

  const sanitizedCharacter: Character = {
    id,
    profile: {
      ...sanitizeProfile(draft.profile),
      name: cleanName,
    },
    stats: sanitizeStats(draft.stats),
    techniques: sanitizeTechniques(draft.techniques).techniques,
    createdAt,
    updatedAt: nowIso,
  };

  const nextCharacters = sortByUpdatedDesc([
    sanitizedCharacter,
    ...current.characters.filter((c) => c.id !== id),
  ]);

  if (!writeEnvelope(target, nextCharacters)) {
    return {
      ok: false,
      characters: current.characters,
      character: null,
      errorCode: 'WRITE_ERROR',
    };
  }

  return {
    ok: true,
    characters: nextCharacters,
    character: sanitizedCharacter,
    errorCode: null,
  };
}

/** Deletes a character by ID from validated localStorage. */
export function deleteCharacter(
  id: string,
  storage?: StorageLike | null,
): StorageDeleteResult {
  const target = resolveStorage(storage);
  const current = loadCharacters(target);

  if (target === null) {
    return {
      ok: false,
      characters: current.characters,
      errorCode: 'UNAVAILABLE',
    };
  }

  if (current.errorCode !== null) {
    return {
      ok: false,
      characters: current.characters,
      errorCode: current.errorCode,
    };
  }

  const nextCharacters = current.characters.filter((c) => c.id !== id);
  if (!writeEnvelope(target, nextCharacters)) {
    return {
      ok: false,
      characters: current.characters,
      errorCode: 'DELETE_ERROR',
    };
  }

  return {
    ok: true,
    characters: nextCharacters,
    errorCode: null,
  };
}

/** Converts a character name into a safe lowercase ASCII filename slug without extension. */
export function slugifyFilename(name: string): string {
  const normalized = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
    .replace(/-+$/g, '');

  return normalized || DEFAULT_EXPORT_FILENAME_SLUG;
}
