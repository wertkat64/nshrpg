import type { CharacterTechnique, StatsMap } from '../../rules';
import { MAX_COMBATANTS_PER_TEAM } from '../constants/rules';
import {
  COMBAT_STORAGE_KEY,
  COMBAT_STORAGE_SCHEMA_VERSION,
  LEGACY_COMBAT_STORAGE_KEY,
  MAX_COMBAT_INT_USES,
  MAX_COMBAT_LOG_ENTRIES,
  MAX_COMBAT_ROUND,
  MAX_COMBAT_STAT_VALUE,
  MAX_COMBAT_TEXT_LENGTH,
  MAX_COMBAT_VEL_VALUE,
  MAX_TOKENS_PER_ENTRY,
  type CombatStorageErrorCode,
} from '../constants/storage';
import type {
  CombatLogEntry,
  CombatLogToken,
  CombatSessionState,
  CombatSetupDraft,
  CombatSetupSlot,
  CombatTokenKind,
  CombatantRosterEntry,
  CooldownKind,
  CooldownSpec,
  StoredCombatEnvelope,
  TeamId,
} from '../types';

export interface CombatStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface CombatStorageLoadResult {
  readonly session: CombatSessionState | null;
  readonly setupDraft: CombatSetupDraft;
  readonly recoveredFromCorruption: boolean;
  readonly errorCode: CombatStorageErrorCode | null;
}

export interface CombatStorageSaveResult {
  readonly ok: boolean;
  readonly errorCode: CombatStorageErrorCode | null;
}

const TEAM_SET: ReadonlySet<string> = new Set<string>(['attacker', 'defender']);
const COOLDOWN_KIND_SET: ReadonlySet<string> = new Set<string>([
  'NONE',
  'INTERVAL_ROUNDS',
  'POST_EFFECT_ROUNDS',
  'PER_COMBAT',
]);
const TOKEN_KIND_SET: ReadonlySet<string> = new Set<string>([
  'skill',
  'passive',
  'tool',
  'essential',
  'custom',
]);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function clampString(value: unknown, fallback = ''): string {
  if (typeof value !== 'string') {
    return fallback;
  }
  return value.slice(0, MAX_COMBAT_TEXT_LENGTH);
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, Math.round(value)));
}

function clampBool(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function getDefaultStorage(): CombatStorageLike | null {
  try {
    if (typeof globalThis.localStorage !== 'undefined') {
      return globalThis.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function createDefaultSetupSlot(
  team: TeamId,
  index: number,
  name = '',
): CombatSetupSlot {
  return {
    id: `slot-${team}-${index + 1}`,
    team,
    sourceCharacterId: null,
    name: name || (team === 'attacker' ? `Attacker ${index + 1}` : `Defender ${index + 1}`),
    rankCode: 'GENIN',
    stats: null,
    sheetTechniques: [],
    maxVit: 1200,
    maxCh: 500,
    extraChMax: 0,
    baseVel: 6,
    intToolUsesMax: 3,
  };
}

export function createDefaultSetupDraft(): CombatSetupDraft {
  return {
    slots: [
      createDefaultSetupSlot('attacker', 0),
      createDefaultSetupSlot('defender', 0),
    ],
    firstTurnInitiatorSlotId: null,
  };
}

function sanitizeSetupSlot(raw: unknown, index: number): CombatSetupSlot | null {
  if (!isPlainRecord(raw)) {
    return null;
  }
  const team: TeamId = TEAM_SET.has(String(raw.team)) ? (raw.team as TeamId) : 'attacker';
  const id = clampString(raw.id, `slot-${team}-${index + 1}`) || `slot-${team}-${index + 1}`;
  return {
    id,
    team,
    sourceCharacterId:
      typeof raw.sourceCharacterId === 'string'
        ? clampString(raw.sourceCharacterId)
        : null,
    name: clampString(raw.name, 'Shinobi'),
    rankCode: clampString(raw.rankCode, 'GENIN'),
    stats: isPlainRecord(raw.stats) ? (raw.stats as unknown as StatsMap) : null,
    sheetTechniques: Array.isArray(raw.sheetTechniques)
      ? (raw.sheetTechniques.slice(0, 100) as CharacterTechnique[])
      : [],
    maxVit: clampInt(raw.maxVit, 1, MAX_COMBAT_STAT_VALUE, 1200),
    maxCh: clampInt(raw.maxCh, 0, MAX_COMBAT_STAT_VALUE, 500),
    extraChMax: clampInt(raw.extraChMax, 0, MAX_COMBAT_STAT_VALUE, 0),
    baseVel: clampInt(raw.baseVel, 0, MAX_COMBAT_VEL_VALUE, 6),
    intToolUsesMax: clampInt(raw.intToolUsesMax, 0, MAX_COMBAT_INT_USES, 3),
  };
}

function sanitizeSetupDraft(raw: unknown): CombatSetupDraft {
  if (!isPlainRecord(raw)) {
    return createDefaultSetupDraft();
  }
  const rawSlots = Array.isArray(raw.slots) ? raw.slots.slice(0, 4) : [];
  const parsedSlots = rawSlots
    .map((s, idx) => sanitizeSetupSlot(s, idx))
    .filter((s): s is CombatSetupSlot => s !== null);

  const attackers = parsedSlots.filter((s) => s.team === 'attacker').slice(0, MAX_COMBATANTS_PER_TEAM);
  const defenders = parsedSlots.filter((s) => s.team === 'defender').slice(0, MAX_COMBATANTS_PER_TEAM);
  const slots =
    attackers.length >= 1 && defenders.length >= 1
      ? [...attackers, ...defenders]
      : [...createDefaultSetupDraft().slots];

  const initiatorRaw =
    typeof raw.firstTurnInitiatorSlotId === 'string'
      ? clampString(raw.firstTurnInitiatorSlotId)
      : null;

  return {
    slots,
    firstTurnInitiatorSlotId:
      initiatorRaw && slots.some((s) => s.id === initiatorRaw) ? initiatorRaw : null,
  };
}

function sanitizeCooldownSpec(raw: unknown): CooldownSpec {
  if (!isPlainRecord(raw)) {
    return { kind: 'NONE', intervalRounds: 0, maxUsesPerCombat: null };
  }
  const kind: CooldownKind = COOLDOWN_KIND_SET.has(String(raw.kind))
    ? (raw.kind as CooldownKind)
    : 'NONE';
  if (kind === 'NONE') {
    return { kind: 'NONE', intervalRounds: 0, maxUsesPerCombat: null };
  }
  if (kind === 'PER_COMBAT') {
    return {
      kind: 'PER_COMBAT',
      intervalRounds: 0,
      maxUsesPerCombat:
        typeof raw.maxUsesPerCombat === 'number' && Number.isFinite(raw.maxUsesPerCombat)
          ? clampInt(raw.maxUsesPerCombat, 1, 99, 1)
          : 1,
    };
  }
  return {
    kind,
    intervalRounds: clampInt(raw.intervalRounds, 1, 20, 2),
    maxUsesPerCombat: null,
  };
}

function sanitizeRosterEntry(raw: unknown, idx: number): CombatantRosterEntry | null {
  if (!isPlainRecord(raw)) {
    return null;
  }
  const team: TeamId = TEAM_SET.has(String(raw.team)) ? (raw.team as TeamId) : 'attacker';
  const id = clampString(raw.id, `combatant-${idx}`) || `combatant-${idx}`;
  return {
    id,
    team,
    joinOrder: clampInt(raw.joinOrder, 0, 99, idx),
    sourceCharacterId:
      typeof raw.sourceCharacterId === 'string'
        ? clampString(raw.sourceCharacterId)
        : null,
    name: clampString(raw.name, `Shinobi ${idx + 1}`) || `Shinobi ${idx + 1}`,
    rankCode: clampString(raw.rankCode, 'GENIN'),
    stats: isPlainRecord(raw.stats) ? (raw.stats as unknown as StatsMap) : null,
    sheetTechniques: Array.isArray(raw.sheetTechniques)
      ? (raw.sheetTechniques.slice(0, 100) as CharacterTechnique[])
      : [],
    maxVit: clampInt(raw.maxVit, 1, MAX_COMBAT_STAT_VALUE, 1200),
    maxCh: clampInt(raw.maxCh, 0, MAX_COMBAT_STAT_VALUE, 500),
    extraChMax: clampInt(raw.extraChMax, 0, MAX_COMBAT_STAT_VALUE, 0),
    baseVel: clampInt(raw.baseVel, 0, MAX_COMBAT_VEL_VALUE, 6),
    intToolUsesMax: clampInt(raw.intToolUsesMax, 0, MAX_COMBAT_INT_USES, 3),
    startedSoloVsMultiple: clampBool(raw.startedSoloVsMultiple, false),
  };
}

function sanitizeLogToken(
  raw: unknown,
  idx: number,
  maxRound: number,
): CombatLogToken | null {
  if (!isPlainRecord(raw)) {
    return null;
  }
  const label = clampString(raw.label, '').trim();
  if (!label) {
    return null;
  }
  const skillKey =
    clampString(raw.skillKey, '').trim() || label.toLowerCase().replace(/\s+/g, ' ');
  const kind: CombatTokenKind = TOKEN_KIND_SET.has(String(raw.kind))
    ? (raw.kind as CombatTokenKind)
    : 'custom';
  const cooldownSpec = sanitizeCooldownSpec(raw.cooldownSpec);

  return {
    id: clampString(raw.id, `tok-${idx}`) || `tok-${idx}`,
    skillKey,
    label,
    kind,
    chCost: clampInt(raw.chCost, 0, MAX_COMBAT_STAT_VALUE * 10, 0),
    cooldownSpec,
    endedAtRound:
      cooldownSpec.kind === 'POST_EFFECT_ROUNDS' &&
      typeof raw.endedAtRound === 'number' &&
      Number.isFinite(raw.endedAtRound)
        ? clampInt(raw.endedAtRound, 1, maxRound, 1)
        : null,
    consumesAction: clampBool(raw.consumesAction, true),
    consumesNca: clampBool(raw.consumesNca, false),
    consumesIntTool: clampBool(raw.consumesIntTool, false),
    isFleeAction: clampBool(raw.isFleeAction, false),
  };
}

function sanitizeLogEntry(
  raw: unknown,
  idx: number,
  validCombatantIds: ReadonlySet<string>,
  maxRound: number,
): CombatLogEntry | null {
  if (!isPlainRecord(raw)) {
    return null;
  }
  const combatantId = clampString(raw.combatantId, '');
  if (!combatantId || !validCombatantIds.has(combatantId)) {
    return null;
  }
  const parsedTokens = Array.isArray(raw.tokens)
    ? raw.tokens
        .slice(0, MAX_TOKENS_PER_ENTRY)
        .map((t, tIdx) => sanitizeLogToken(t, tIdx, maxRound))
        .filter((t): t is CombatLogToken => t !== null)
    : [];
  const tokens = parsedTokens.length > 0 ? parsedTokens : undefined;

  const skillName =
    clampString(raw.skillName, '').trim() ||
    (tokens ? tokens.map((t) => t.label).join(' + ').slice(0, MAX_COMBAT_TEXT_LENGTH) : '');
  if (!skillName) {
    return null;
  }
  const skillKey =
    clampString(raw.skillKey, '').trim() ||
    tokens?.[0]?.skillKey ||
    skillName.toLowerCase().replace(/\s+/g, ' ');
  const cooldownSpec = sanitizeCooldownSpec(raw.cooldownSpec);

  const healAmount = clampInt(raw.healAmount, 0, MAX_COMBAT_STAT_VALUE * 10, 0);

  return {
    id: clampString(raw.id, `log-${idx}`) || `log-${idx}`,
    round: clampInt(raw.round, 1, maxRound, 1),
    combatantId,
    skillKey,
    skillName,
    ...(tokens ? { tokens } : {}),
    chCost: clampInt(raw.chCost, 0, MAX_COMBAT_STAT_VALUE * 10, 0),
    extraChCost: clampInt(raw.extraChCost, 0, MAX_COMBAT_STAT_VALUE * 10, 0),
    damageTaken: clampInt(raw.damageTaken, 0, MAX_COMBAT_STAT_VALUE * 10, 0),
    ...(healAmount > 0 ? { healAmount } : {}),
    cooldownSpec,
    endedAtRound:
      cooldownSpec.kind === 'POST_EFFECT_ROUNDS' &&
      typeof raw.endedAtRound === 'number' &&
      Number.isFinite(raw.endedAtRound)
        ? clampInt(raw.endedAtRound, 1, maxRound, 1)
        : null,
    consumesAction: clampBool(raw.consumesAction, true),
    consumesNca: clampBool(raw.consumesNca, false),
    consumesIntTool: clampBool(raw.consumesIntTool, false),
    isFleeAction: clampBool(raw.isFleeAction, false),
  };
}

function sanitizeSession(raw: unknown): CombatSessionState | null {
  if (raw === null || raw === undefined || !isPlainRecord(raw)) {
    return null;
  }

  const parsedRoster = Array.isArray(raw.roster)
    ? raw.roster
        .slice(0, 4)
        .map((c, idx) => sanitizeRosterEntry(c, idx))
        .filter((c): c is CombatantRosterEntry => c !== null)
    : [];

  const attackers = parsedRoster.filter((r) => r.team === 'attacker').slice(0, MAX_COMBATANTS_PER_TEAM);
  const defenders = parsedRoster.filter((r) => r.team === 'defender').slice(0, MAX_COMBATANTS_PER_TEAM);
  if (attackers.length < 1 || defenders.length < 1) {
    return null;
  }

  const roster = [...attackers, ...defenders];
  const validIds = new Set(roster.map((r) => r.id));
  const round = clampInt(raw.round, 1, MAX_COMBAT_ROUND, 1);

  const rawOrder = Array.isArray(raw.roundTurnOrder)
    ? raw.roundTurnOrder
        .filter((id): id is string => typeof id === 'string')
        .map((id) => clampString(id))
        .filter((id) => validIds.has(id))
    : [];
  const roundTurnOrder = rawOrder.length > 0 ? rawOrder : roster.map((r) => r.id);

  const entries = Array.isArray(raw.entries)
    ? raw.entries
        .slice(-MAX_COMBAT_LOG_ENTRIES)
        .map((e, i) => sanitizeLogEntry(e, i, validIds, round))
        .filter((e): e is CombatLogEntry => e !== null)
    : [];

  const initiatorRaw =
    typeof raw.firstTurnInitiatorId === 'string'
      ? clampString(raw.firstTurnInitiatorId)
      : null;

  return {
    round,
    firstTurnInitiatorId:
      initiatorRaw && validIds.has(initiatorRaw) ? initiatorRaw : null,
    roundTurnOrder,
    activeTurnIndex: clampInt(
      raw.activeTurnIndex,
      0,
      Math.max(0, roundTurnOrder.length - 1),
      0,
    ),
    roster,
    entries,
  };
}

function tryMigrateLegacyV1(storage: CombatStorageLike): CombatSetupDraft | null {
  try {
    const legacyText = storage.getItem(LEGACY_COMBAT_STORAGE_KEY);
    if (!legacyText || legacyText.trim() === '') {
      return null;
    }
    const parsed: unknown = JSON.parse(legacyText);
    storage.removeItem(LEGACY_COMBAT_STORAGE_KEY);
    if (!isPlainRecord(parsed)) {
      return null;
    }
    return sanitizeSetupDraft(parsed.setupDraft);
  } catch {
    try {
      storage.removeItem(LEGACY_COMBAT_STORAGE_KEY);
    } catch {
      // Ignore cleanup failures on restricted storage.
    }
    return null;
  }
}

export function loadCombatSession(
  storage: CombatStorageLike | null = getDefaultStorage(),
): CombatStorageLoadResult {
  if (!storage) {
    return {
      session: null,
      setupDraft: createDefaultSetupDraft(),
      recoveredFromCorruption: false,
      errorCode: 'STORAGE_UNAVAILABLE',
    };
  }

  let rawText: string | null = null;
  try {
    rawText = storage.getItem(COMBAT_STORAGE_KEY);
  } catch {
    return {
      session: null,
      setupDraft: createDefaultSetupDraft(),
      recoveredFromCorruption: false,
      errorCode: 'STORAGE_UNAVAILABLE',
    };
  }

  if (rawText === null || rawText.trim() === '') {
    const migratedSetup = tryMigrateLegacyV1(storage);
    return {
      session: null,
      setupDraft: migratedSetup ?? createDefaultSetupDraft(),
      recoveredFromCorruption: false,
      errorCode: null,
    };
  }

  try {
    const parsed: unknown = JSON.parse(rawText);
    if (!isPlainRecord(parsed) || parsed.version !== COMBAT_STORAGE_SCHEMA_VERSION) {
      return {
        session: null,
        setupDraft: createDefaultSetupDraft(),
        recoveredFromCorruption: true,
        errorCode: null,
      };
    }

    const session = sanitizeSession(parsed.session);
    const setupDraft = sanitizeSetupDraft(parsed.setupDraft);

    return {
      session,
      setupDraft,
      recoveredFromCorruption: false,
      errorCode: null,
    };
  } catch {
    return {
      session: null,
      setupDraft: createDefaultSetupDraft(),
      recoveredFromCorruption: true,
      errorCode: null,
    };
  }
}

export function saveCombatSession(
  session: CombatSessionState | null,
  setupDraft: CombatSetupDraft,
  storage: CombatStorageLike | null = getDefaultStorage(),
): CombatStorageSaveResult {
  if (!storage) {
    return { ok: false, errorCode: 'STORAGE_UNAVAILABLE' };
  }
  const envelope: StoredCombatEnvelope = {
    version: COMBAT_STORAGE_SCHEMA_VERSION,
    updatedAt: new Date().toISOString(),
    session,
    setupDraft,
  };
  try {
    storage.setItem(COMBAT_STORAGE_KEY, JSON.stringify(envelope));
    return { ok: true, errorCode: null };
  } catch {
    return { ok: false, errorCode: 'STORAGE_WRITE_FAILED' };
  }
}

export function clearCombatSession(
  storage: CombatStorageLike | null = getDefaultStorage(),
): CombatStorageSaveResult {
  if (!storage) {
    return { ok: false, errorCode: 'STORAGE_UNAVAILABLE' };
  }
  try {
    storage.removeItem(COMBAT_STORAGE_KEY);
    return { ok: true, errorCode: null };
  } catch {
    return { ok: false, errorCode: 'STORAGE_WRITE_FAILED' };
  }
}
