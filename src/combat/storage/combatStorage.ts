import type { CharacterTechnique, StatsMap } from '../../rules';
import { TERRAIN_TYPES } from '../constants/rules';
import {
  COMBAT_STORAGE_KEY,
  COMBAT_STORAGE_SCHEMA_VERSION,
  MAX_COMBAT_LOG_ENTRIES,
  MAX_COMBAT_PERCENT_VALUE,
  MAX_COMBAT_PER_REF_VALUE,
  MAX_COMBAT_STAT_VALUE,
  MAX_COMBAT_TEXT_LENGTH,
  MAX_COMBAT_VEL_VALUE,
  MAX_COMPLETED_ROUNDS,
  MAX_COOLDOWNS_PER_COMBATANT,
  MAX_STATUSES_PER_COMBATANT,
  MAX_TOOLS_PER_COMBATANT,
  type CombatStorageErrorCode,
} from '../constants/storage';
import { createDefaultCombatTools } from '../constants/tools';
import type {
  ActiveStatusEffect,
  CombatantState,
  CombatLogEntry,
  CombatPhase,
  CombatPosition,
  CombatResolutionMode,
  CombatRoundRecord,
  CombatSessionState,
  CombatSetupDraft,
  CombatSetupSlot,
  CooldownKind,
  CooldownSpec,
  StatusCategory,
  StoredCombatEnvelope,
  TeamId,
  TeamRoundState,
  TerrainType,
  TrackedCooldown,
  CombatToolItem,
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

const TERRAIN_SET: ReadonlySet<string> = new Set<string>(TERRAIN_TYPES);
const TEAM_SET: ReadonlySet<string> = new Set<string>(['attacker', 'defender']);
const PHASE_SET: ReadonlySet<string> = new Set<string>(['setup', 'prep', 'active', 'finished']);
const POSITION_SET: ReadonlySet<string> = new Set<string>(['GROUND', 'ELEVATED', 'FLYING']);
const COOLDOWN_KIND_SET: ReadonlySet<string> = new Set<string>([
  'NONE',
  'PER_ROUND',
  'INTERVAL_ROUNDS',
  'POST_EFFECT_ROUNDS',
  'PER_COMBAT',
]);
const STATUS_CATEGORY_SET: ReadonlySet<string> = new Set<string>([
  'CROWD_CONTROL',
  'INDIRECT_DAMAGE',
  'ALTERED_STATE',
  'BUFF',
]);
const LOG_KIND_SET: ReadonlySet<string> = new Set<string>([
  'SKILL',
  'TOOL',
  'DAMAGE',
  'HEAL',
  'PASS_TURN',
  'ROUND_START',
  'STATUS',
]);
const RESOLUTION_SET: ReadonlySet<string> = new Set<string>([
  'NORMAL',
  'ANTICIPATED',
  'NULLIFIED',
  'REFLECTED',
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
    resPercent: 0,
    basePer: 3,
    baseRef: 3,
    equipmentSlotsMax: 2,
    intToolUsesMax: 3,
    oneHandedSeals: false,
    turnPriorityPassive: false,
    turnPrioritySkill: false,
    hasActiveCompanion: false,
    companionName: '',
    companionMaxVit: 0,
  };
}

export function createDefaultSetupDraft(): CombatSetupDraft {
  return {
    slots: [
      createDefaultSetupSlot('attacker', 0),
      createDefaultSetupSlot('defender', 0),
    ],
    startWithPrepRound: false,
    firstTurnInitiatorSlotId: null,
    initialTerrain: 'NONE',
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
    resPercent: clampInt(raw.resPercent, 0, MAX_COMBAT_PERCENT_VALUE, 0),
    basePer: clampInt(raw.basePer, 0, MAX_COMBAT_PER_REF_VALUE, 3),
    baseRef: clampInt(raw.baseRef, 0, MAX_COMBAT_PER_REF_VALUE, 3),
    equipmentSlotsMax: clampInt(raw.equipmentSlotsMax, 1, 20, 2),
    intToolUsesMax: clampInt(raw.intToolUsesMax, 0, 20, 3),
    oneHandedSeals: clampBool(raw.oneHandedSeals, false),
    turnPriorityPassive: clampBool(raw.turnPriorityPassive, false),
    turnPrioritySkill: clampBool(raw.turnPrioritySkill, false),
    hasActiveCompanion: clampBool(raw.hasActiveCompanion, false),
    companionName: clampString(raw.companionName, ''),
    companionMaxVit: clampInt(raw.companionMaxVit, 0, MAX_COMBAT_STAT_VALUE, 0),
  };
}

function sanitizeSetupDraft(raw: unknown): CombatSetupDraft {
  if (!isPlainRecord(raw)) {
    return createDefaultSetupDraft();
  }
  const rawSlots = Array.isArray(raw.slots) ? raw.slots.slice(0, 4) : [];
  const slots = rawSlots
    .map((s, idx) => sanitizeSetupSlot(s, idx))
    .filter((s): s is CombatSetupSlot => s !== null);

  return {
    slots: slots.length >= 2 ? slots : createDefaultSetupDraft().slots,
    startWithPrepRound: clampBool(raw.startWithPrepRound, false),
    firstTurnInitiatorSlotId:
      typeof raw.firstTurnInitiatorSlotId === 'string'
        ? clampString(raw.firstTurnInitiatorSlotId)
        : null,
    initialTerrain: TERRAIN_SET.has(String(raw.initialTerrain))
      ? (raw.initialTerrain as TerrainType)
      : 'NONE',
  };
}

function sanitizeCooldownSpec(raw: unknown): CooldownSpec {
  if (!isPlainRecord(raw)) {
    return { kind: 'PER_ROUND', intervalRounds: 1, maxUsesPerCombat: null };
  }
  const kind: CooldownKind = COOLDOWN_KIND_SET.has(String(raw.kind))
    ? (raw.kind as CooldownKind)
    : 'PER_ROUND';
  return {
    kind,
    intervalRounds: clampInt(raw.intervalRounds, 0, 20, 1),
    maxUsesPerCombat:
      typeof raw.maxUsesPerCombat === 'number' && Number.isFinite(raw.maxUsesPerCombat)
        ? clampInt(raw.maxUsesPerCombat, 1, 99, 1)
        : null,
  };
}

function sanitizeTrackedCooldown(raw: unknown, idx: number): TrackedCooldown | null {
  if (!isPlainRecord(raw)) {
    return null;
  }
  return {
    id: clampString(raw.id, `cd-${idx}`),
    skillKey: clampString(raw.skillKey, `skill-${idx}`),
    skillName: clampString(raw.skillName, 'Skill'),
    variantLabel: clampString(raw.variantLabel, ''),
    spec: sanitizeCooldownSpec(raw.spec),
    usedAtRound: clampInt(raw.usedAtRound, 0, 999, 1),
    endedAtRound:
      typeof raw.endedAtRound === 'number' && Number.isFinite(raw.endedAtRound)
        ? clampInt(raw.endedAtRound, 0, 999, 1)
        : null,
    usesCount: clampInt(raw.usesCount, 1, 999, 1),
  };
}

function sanitizeToolItem(raw: unknown, idx: number): CombatToolItem | null {
  if (!isPlainRecord(raw)) {
    return null;
  }
  const sizeRaw = clampInt(raw.sizeSlots, 0, 2, 0);
  const sizeSlots = (sizeRaw === 0 || sizeRaw === 1 || sizeRaw === 2 ? sizeRaw : 0) as
    | 0
    | 1
    | 2;
  return {
    id: clampString(raw.id, `tool-${idx}`),
    name: clampString(raw.name, 'Tool'),
    sizeSlots,
    equipped: clampBool(raw.equipped, true),
    chakraCost: clampInt(raw.chakraCost, 0, MAX_COMBAT_STAT_VALUE, 0),
    consumesAction: clampBool(raw.consumesAction, true),
    consumesIntPool: clampBool(raw.consumesIntPool, false),
    usesRemaining:
      typeof raw.usesRemaining === 'number' && Number.isFinite(raw.usesRemaining)
        ? clampInt(raw.usesRemaining, 0, 999, 0)
        : null,
    maxUses:
      typeof raw.maxUses === 'number' && Number.isFinite(raw.maxUses)
        ? clampInt(raw.maxUses, 1, 999, 1)
        : null,
    isChakraBooster: clampBool(raw.isChakraBooster, false),
  };
}

function sanitizeStatusEffect(raw: unknown, idx: number): ActiveStatusEffect | null {
  if (!isPlainRecord(raw)) {
    return null;
  }
  const category: StatusCategory = STATUS_CATEGORY_SET.has(String(raw.category))
    ? (raw.category as StatusCategory)
    : 'ALTERED_STATE';
  return {
    id: clampString(raw.id, `status-${idx}`),
    name: clampString(raw.name, 'Status'),
    category,
    remainingActions:
      typeof raw.remainingActions === 'number' && Number.isFinite(raw.remainingActions)
        ? clampInt(raw.remainingActions, 0, 99, 2)
        : null,
    tickDamage: clampInt(raw.tickDamage, 0, MAX_COMBAT_STAT_VALUE, 0),
    velModifier: clampInt(raw.velModifier, -50, 50, 0),
    perModifier: clampInt(raw.perModifier, -50, 50, 0),
    refModifier: clampInt(raw.refModifier, -50, 50, 0),
  };
}

function sanitizeCombatant(raw: unknown, idx: number): CombatantState | null {
  if (!isPlainRecord(raw)) {
    return null;
  }
  const team: TeamId = TEAM_SET.has(String(raw.team)) ? (raw.team as TeamId) : 'attacker';
  const maxVit = clampInt(raw.maxVit, 1, MAX_COMBAT_STAT_VALUE, 1000);
  const maxCh = clampInt(raw.maxCh, 0, MAX_COMBAT_STAT_VALUE, 500);
  const extraChMax = clampInt(raw.extraChMax, 0, MAX_COMBAT_STAT_VALUE, 0);
  const disabledArmsRaw = clampInt(raw.disabledArms, 0, 2, 0);
  const disabledLegsRaw = clampInt(raw.disabledLegs, 0, 2, 0);

  const tools = Array.isArray(raw.tools)
    ? raw.tools
        .slice(0, MAX_TOOLS_PER_COMBATANT)
        .map((t, i) => sanitizeToolItem(t, i))
        .filter((t): t is CombatToolItem => t !== null)
    : createDefaultCombatTools();

  const cooldowns = Array.isArray(raw.cooldowns)
    ? raw.cooldowns
        .slice(0, MAX_COOLDOWNS_PER_COMBATANT)
        .map((c, i) => sanitizeTrackedCooldown(c, i))
        .filter((c): c is TrackedCooldown => c !== null)
    : [];

  const statuses = Array.isArray(raw.statuses)
    ? raw.statuses
        .slice(0, MAX_STATUSES_PER_COMBATANT)
        .map((s, i) => sanitizeStatusEffect(s, i))
        .filter((s): s is ActiveStatusEffect => s !== null)
    : [];

  const statusVal =
    raw.status === 'active' || raw.status === 'defeated' || raw.status === 'fled'
      ? raw.status
      : 'active';

  return {
    id: clampString(raw.id, `combatant-${idx}`),
    team,
    joinOrder: clampInt(raw.joinOrder, 0, 99, idx),
    joinedAtRound: clampInt(raw.joinedAtRound, 1, 999, 1),
    sourceCharacterId:
      typeof raw.sourceCharacterId === 'string'
        ? clampString(raw.sourceCharacterId)
        : null,
    name: clampString(raw.name, `Shinobi ${idx + 1}`),
    rankCode: clampString(raw.rankCode, 'GENIN'),
    stats: isPlainRecord(raw.stats) ? (raw.stats as unknown as StatsMap) : null,
    sheetTechniques: Array.isArray(raw.sheetTechniques)
      ? (raw.sheetTechniques.slice(0, 100) as CharacterTechnique[])
      : [],
    maxVit,
    currentVit: clampInt(raw.currentVit, 0, maxVit, maxVit),
    totalDamageTaken: clampInt(raw.totalDamageTaken, 0, MAX_COMBAT_STAT_VALUE * 10, 0),
    unhealableDamageTaken: clampInt(
      raw.unhealableDamageTaken,
      0,
      MAX_COMBAT_STAT_VALUE * 10,
      0,
    ),
    barrierVit: clampInt(raw.barrierVit, 0, MAX_COMBAT_STAT_VALUE, 0),
    passiveDefense: clampInt(raw.passiveDefense, 0, MAX_COMBAT_STAT_VALUE, 0),
    maxCh,
    currentCh: clampInt(raw.currentCh, 0, maxCh, maxCh),
    totalChSpent: clampInt(raw.totalChSpent, 0, MAX_COMBAT_STAT_VALUE * 10, 0),
    extraChMax,
    extraChRemaining: clampInt(raw.extraChRemaining, 0, extraChMax, extraChMax),
    extraChSpent: clampInt(raw.extraChSpent, 0, MAX_COMBAT_STAT_VALUE * 10, 0),
    blockedChakra: clampInt(raw.blockedChakra, 0, MAX_COMBAT_STAT_VALUE, 0),
    chakraBoosterUsed: clampBool(raw.chakraBoosterUsed, false),
    activeChakraSkillName:
      typeof raw.activeChakraSkillName === 'string'
        ? clampString(raw.activeChakraSkillName)
        : null,
    baseVel: clampInt(raw.baseVel, 0, MAX_COMBAT_VEL_VALUE, 6),
    evasionVelLost: clampInt(raw.evasionVelLost, 0, MAX_COMBAT_VEL_VALUE, 0),
    movementTilesRemaining: clampInt(raw.movementTilesRemaining, 0, MAX_COMBAT_VEL_VALUE, 6),
    resPercent: clampInt(raw.resPercent, 0, MAX_COMBAT_PERCENT_VALUE, 0),
    basePer: clampInt(raw.basePer, 0, MAX_COMBAT_PER_REF_VALUE, 3),
    baseRef: clampInt(raw.baseRef, 0, MAX_COMBAT_PER_REF_VALUE, 3),
    oneHandedSeals: clampBool(raw.oneHandedSeals, false),
    turnPriorityPassive: clampBool(raw.turnPriorityPassive, false),
    turnPrioritySkill: clampBool(raw.turnPrioritySkill, false),
    position: POSITION_SET.has(String(raw.position))
      ? (raw.position as CombatPosition)
      : 'GROUND',
    disabledArms: disabledArmsRaw as 0 | 1 | 2,
    disabledLegs: disabledLegsRaw as 0 | 1 | 2,
    hasActiveCompanion: clampBool(raw.hasActiveCompanion, false),
    companionName: clampString(raw.companionName, ''),
    companionVit: clampInt(raw.companionVit, 0, MAX_COMBAT_STAT_VALUE, 0),
    companionMaxVit: clampInt(raw.companionMaxVit, 0, MAX_COMBAT_STAT_VALUE, 0),
    status: statusVal,
    hasRevivedInCombat: clampBool(raw.hasRevivedInCombat, false),
    ccImmuneUntilOwnTurnEnd: clampBool(raw.ccImmuneUntilOwnTurnEnd, false),
    startedSoloVsMultiple: clampBool(raw.startedSoloVsMultiple, false),
    hadAllyJoinMidCombat: clampBool(raw.hadAllyJoinMidCombat, false),
    zeroOneChUsedThisRound: clampInt(raw.zeroOneChUsedThisRound, 0, 20, 0),
    ncaUsedThisTurn: clampBool(raw.ncaUsedThisTurn, false),
    highPerRef56UsedThisRound: clampInt(raw.highPerRef56UsedThisRound, 0, 20, 0),
    highPerRef4UsedThisRound: clampInt(raw.highPerRef4UsedThisRound, 0, 20, 0),
    equipmentSlotsMax: clampInt(raw.equipmentSlotsMax, 1, 20, 2),
    intToolUsesMax: clampInt(raw.intToolUsesMax, 0, 20, 3),
    intToolUsesRemaining: clampInt(raw.intToolUsesRemaining, 0, 20, 3),
    tools,
    cooldowns,
    statuses,
  };
}

function sanitizeTeamRoundState(raw: unknown): TeamRoundState {
  if (!isPlainRecord(raw)) {
    return {
      actionsMax: 3,
      actionsRemaining: 3,
      companionBonusRemaining: 0,
      companionActionsUsedThisRound: 0,
      intangibleUsedThisRound: 0,
    };
  }
  const actionsMax = clampInt(raw.actionsMax, 1, 10, 3);
  const compBonus = clampInt(raw.companionBonusRemaining, 0, 1, 0) as 0 | 1;
  return {
    actionsMax,
    actionsRemaining: clampInt(raw.actionsRemaining, 0, actionsMax, actionsMax),
    companionBonusRemaining: compBonus,
    companionActionsUsedThisRound: clampInt(raw.companionActionsUsedThisRound, 0, 10, 0),
    intangibleUsedThisRound: clampInt(raw.intangibleUsedThisRound, 0, 10, 0),
  };
}

function sanitizeLogEntry(raw: unknown, idx: number): CombatLogEntry | null {
  if (!isPlainRecord(raw)) {
    return null;
  }
  const kind = LOG_KIND_SET.has(String(raw.kind))
    ? (raw.kind as CombatLogEntry['kind'])
    : 'SKILL';
  const resolution: CombatResolutionMode = RESOLUTION_SET.has(String(raw.resolution))
    ? (raw.resolution as CombatResolutionMode)
    : 'NORMAL';
  return {
    id: clampString(raw.id, `log-${idx}`),
    round: clampInt(raw.round, 0, 999, 1),
    actorId: clampString(raw.actorId, ''),
    actorName: clampString(raw.actorName, ''),
    targetId: typeof raw.targetId === 'string' ? clampString(raw.targetId) : null,
    kind,
    skillName: clampString(raw.skillName, ''),
    variantLabel: clampString(raw.variantLabel, ''),
    resolution,
    actionsSpent: clampInt(raw.actionsSpent, 0, 10, 0),
    baseChakraCost: clampInt(raw.baseChakraCost, 0, MAX_COMBAT_STAT_VALUE, 0),
    actualChakraCost: clampInt(raw.actualChakraCost, 0, MAX_COMBAT_STAT_VALUE, 0),
    extraChakraSpent: clampInt(raw.extraChakraSpent, 0, MAX_COMBAT_STAT_VALUE, 0),
    damageDealtOrTaken: clampInt(raw.damageDealtOrTaken, 0, MAX_COMBAT_STAT_VALUE, 0),
    saigoBurnDamage: clampInt(raw.saigoBurnDamage, 0, MAX_COMBAT_STAT_VALUE, 0),
    cooldownLabel: clampString(raw.cooldownLabel, ''),
    notes: clampString(raw.notes, ''),
    affectsOpponent: clampBool(raw.affectsOpponent, false),
  };
}

function sanitizeSession(raw: unknown): CombatSessionState | null {
  if (raw === null || raw === undefined) {
    return null;
  }
  if (!isPlainRecord(raw)) {
    return null;
  }
  const combatants = Array.isArray(raw.combatants)
    ? raw.combatants
        .slice(0, 4)
        .map((c, idx) => sanitizeCombatant(c, idx))
        .filter((c): c is CombatantState => c !== null)
    : [];

  if (combatants.length < 2) {
    return null;
  }

  const phase: CombatPhase = PHASE_SET.has(String(raw.phase))
    ? (raw.phase as CombatPhase)
    : 'active';

  const turnOrder = Array.isArray(raw.turnOrder)
    ? raw.turnOrder
        .filter((id): id is string => typeof id === 'string')
        .map((id) => clampString(id))
    : combatants.map((c) => c.id);

  const completedRounds: CombatRoundRecord[] = Array.isArray(raw.completedRounds)
    ? raw.completedRounds
        .slice(0, MAX_COMPLETED_ROUNDS)
        .filter(isPlainRecord)
        .map((r, i) => ({
          round: clampInt(r.round, 1, 999, i + 1),
          countedForCooldown: clampBool(r.countedForCooldown, true),
        }))
    : [];

  const log = Array.isArray(raw.log)
    ? raw.log
        .slice(-MAX_COMBAT_LOG_ENTRIES)
        .map((e, i) => sanitizeLogEntry(e, i))
        .filter((e): e is CombatLogEntry => e !== null)
    : [];

  const teamsRaw = isPlainRecord(raw.teams) ? raw.teams : {};

  return {
    phase,
    round: clampInt(raw.round, 0, 999, 1),
    firstTurnInitiatorId:
      typeof raw.firstTurnInitiatorId === 'string'
        ? clampString(raw.firstTurnInitiatorId)
        : null,
    turnOrder,
    activeTurnIndex: clampInt(
      raw.activeTurnIndex,
      0,
      Math.max(0, turnOrder.length - 1),
      0,
    ),
    roundHadOpponentInteraction: clampBool(raw.roundHadOpponentInteraction, false),
    consecutiveInactiveRounds: clampInt(raw.consecutiveInactiveRounds, 0, 99, 0),
    completedRounds,
    terrain: TERRAIN_SET.has(String(raw.terrain))
      ? (raw.terrain as TerrainType)
      : 'NONE',
    terrainRemainingRounds: clampInt(raw.terrainRemainingRounds, 0, 20, 0),
    teams: {
      attacker: sanitizeTeamRoundState(teamsRaw.attacker),
      defender: sanitizeTeamRoundState(teamsRaw.defender),
    },
    combatants,
    log,
  };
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
    return {
      session: null,
      setupDraft: createDefaultSetupDraft(),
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
