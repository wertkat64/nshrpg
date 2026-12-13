import {
  CHAKRA_BLOCK_FULL_RECOVERY_THRESHOLD,
  CHAKRA_BLOCK_HALF_DIVISOR,
  DEFAULT_TERRAIN_DURATION_ROUNDS,
  LIMB_SEAL_PENALTY_ONE_ARM_MULTIPLIER,
  LIMB_SEAL_PENALTY_TWO_ARMS_MULTIPLIER,
  SAIGO_LOW_CH_FORCED_COST,
  SAIGO_LOW_CH_THRESHOLD,
  SAIGO_ZERO_CH_MAX_VIT_BURN_RATIO,
} from '../constants/rules';
import { MAX_COMBAT_LOG_ENTRIES, MAX_UNDO_SNAPSHOTS } from '../constants/storage';
import { createDefaultCombatTools } from '../constants/tools';
import type {
  ActiveStatusEffect,
  CombatantState,
  CombatLogEntry,
  CombatResolutionMode,
  CombatSessionState,
  CombatSetupDraft,
  CombatSetupSlot,
  CombatStateWithUndo,
  CooldownSpec,
  TeamId,
  TeamRoundState,
  TerrainType,
  TrackedCooldown,
} from '../types';
import { formatCooldownSpecShort } from './cooldowns';
import {
  computeEffectiveVel,
  computeTeamActionsMax,
  computeTurnOrder,
  countActiveByTeam,
} from './turnOrder';

let idSequence = 0;

function nextId(prefix: string): string {
  idSequence += 1;
  return `${prefix}-${Date.now()}-${idSequence}`;
}

export type CombatAction =
  | { readonly type: 'START_COMBAT'; readonly setup: CombatSetupDraft }
  | { readonly type: 'FINISH_PREP_ROUND' }
  | {
      readonly type: 'LOG_SKILL_ACTION';
      readonly actorId: string;
      readonly targetId: string | null;
      readonly skillKey: string;
      readonly skillName: string;
      readonly variantLabel: string;
      readonly baseChakraCost: number;
      readonly requiresSeals: boolean;
      readonly isOneHandedSealSkill?: boolean;
      readonly actionsCost: number;
      readonly isNca: boolean;
      readonly isExemptNca?: boolean;
      readonly isIntangible: boolean;
      readonly isCompanionAction?: boolean;
      readonly isActiveChakraSkill?: boolean;
      readonly perOrRefRequired?: number;
      readonly cooldownSpec: CooldownSpec;
      readonly resolution: CombatResolutionMode;
      readonly damageDealtOrTaken?: number;
      readonly evadedTiles?: number;
      readonly affectsOpponent: boolean;
      readonly notes?: string;
    }
  | {
      readonly type: 'LOG_TOOL_USE';
      readonly actorId: string;
      readonly toolId: string;
      readonly targetId: string | null;
      readonly resolution?: CombatResolutionMode;
      readonly damageDealtOrTaken?: number;
      readonly affectsOpponent?: boolean;
      readonly notes?: string;
    }
  | {
      readonly type: 'END_SUSTAINED_COOLDOWN';
      readonly combatantId: string;
      readonly cooldownId: string;
    }
  | {
      readonly type: 'APPLY_DAMAGE_OR_HEAL';
      readonly targetId: string;
      readonly mode: 'DAMAGE' | 'HEAL';
      readonly amount: number;
      readonly isUnhealable?: boolean;
      readonly sourceName?: string;
      readonly notes?: string;
    }
  | {
      readonly type: 'REVIVE_COMBATANT';
      readonly targetId: string;
      readonly revivedVit: number;
    }
  | { readonly type: 'PASS_TURN' }
  | {
      readonly type: 'JOIN_MID_COMBAT';
      readonly slot: CombatSetupSlot;
    }
  | {
      readonly type: 'UPDATE_COMBATANT_FIELD';
      readonly combatantId: string;
      readonly patch: Partial<
        Pick<
          CombatantState,
          | 'position'
          | 'disabledArms'
          | 'disabledLegs'
          | 'barrierVit'
          | 'passiveDefense'
          | 'blockedChakra'
          | 'extraChRemaining'
          | 'movementTilesRemaining'
          | 'activeChakraSkillName'
          | 'status'
          | 'hasActiveCompanion'
          | 'companionVit'
          | 'turnPriorityPassive'
          | 'turnPrioritySkill'
          | 'ccImmuneUntilOwnTurnEnd'
        >
      >;
    }
  | {
      readonly type: 'UPSERT_STATUS';
      readonly combatantId: string;
      readonly status: ActiveStatusEffect;
    }
  | {
      readonly type: 'REMOVE_STATUS';
      readonly combatantId: string;
      readonly statusId: string;
    }
  | {
      readonly type: 'TICK_STATUS';
      readonly combatantId: string;
      readonly statusId: string;
    }
  | {
      readonly type: 'SET_TERRAIN';
      readonly terrain: TerrainType;
      readonly durationRounds?: number;
    }
  | { readonly type: 'UNDO' }
  | { readonly type: 'RESET_TO_SETUP' };

function pushUndoSnapshot(
  envelope: CombatStateWithUndo,
  nextSession: CombatSessionState | null,
): CombatStateWithUndo {
  if (envelope.session === null) {
    return { session: nextSession, undoStack: envelope.undoStack };
  }
  const nextStack = [...envelope.undoStack, envelope.session].slice(-MAX_UNDO_SNAPSHOTS);
  return {
    session: nextSession,
    undoStack: nextStack,
  };
}

function appendLog(
  log: readonly CombatLogEntry[],
  entry: CombatLogEntry,
): readonly CombatLogEntry[] {
  const next = [...log, entry];
  return next.length > MAX_COMBAT_LOG_ENTRIES ? next.slice(-MAX_COMBAT_LOG_ENTRIES) : next;
}

function buildTeamRoundState(
  combatants: readonly CombatantState[],
  team: TeamId,
  actionsMax: number,
): TeamRoundState {
  const hasCompanion = combatants.some(
    (c) => c.team === team && c.status === 'active' && c.hasActiveCompanion,
  );
  return {
    actionsMax,
    actionsRemaining: actionsMax,
    companionBonusRemaining: hasCompanion ? 1 : 0,
    companionActionsUsedThisRound: 0,
    intangibleUsedThisRound: 0,
  };
}

function createCombatantFromSlot(
  slot: CombatSetupSlot,
  joinOrder: number,
  joinedAtRound: number,
  startedSoloVsMultiple: boolean,
  terrain: TerrainType,
): CombatantState {
  const base: CombatantState = {
    id: slot.id,
    team: slot.team,
    joinOrder,
    joinedAtRound,
    sourceCharacterId: slot.sourceCharacterId,
    name: slot.name.trim() || `Shinobi ${joinOrder + 1}`,
    rankCode: slot.rankCode || 'GENIN',
    stats: slot.stats,
    sheetTechniques: slot.sheetTechniques,
    maxVit: Math.max(1, Math.round(slot.maxVit)),
    currentVit: Math.max(1, Math.round(slot.maxVit)),
    totalDamageTaken: 0,
    unhealableDamageTaken: 0,
    barrierVit: 0,
    passiveDefense: 0,
    maxCh: Math.max(0, Math.round(slot.maxCh)),
    currentCh: Math.max(0, Math.round(slot.maxCh)),
    totalChSpent: 0,
    extraChMax: Math.max(0, Math.round(slot.extraChMax)),
    extraChRemaining: Math.max(0, Math.round(slot.extraChMax)),
    extraChSpent: 0,
    blockedChakra: 0,
    chakraBoosterUsed: false,
    activeChakraSkillName: null,
    baseVel: Math.max(0, Math.round(slot.baseVel)),
    evasionVelLost: 0,
    movementTilesRemaining: Math.max(0, Math.round(slot.baseVel)),
    resPercent: Math.max(0, Math.min(100, Math.round(slot.resPercent))),
    basePer: Math.max(0, Math.round(slot.basePer)),
    baseRef: Math.max(0, Math.round(slot.baseRef)),
    oneHandedSeals: slot.oneHandedSeals,
    turnPriorityPassive: slot.turnPriorityPassive,
    turnPrioritySkill: slot.turnPrioritySkill,
    position: 'GROUND',
    disabledArms: 0,
    disabledLegs: 0,
    hasActiveCompanion: slot.hasActiveCompanion,
    companionName: slot.companionName,
    companionVit: Math.max(0, Math.round(slot.companionMaxVit)),
    companionMaxVit: Math.max(0, Math.round(slot.companionMaxVit)),
    status: 'active',
    hasRevivedInCombat: false,
    ccImmuneUntilOwnTurnEnd: false,
    startedSoloVsMultiple,
    hadAllyJoinMidCombat: false,
    zeroOneChUsedThisRound: 0,
    ncaUsedThisTurn: false,
    highPerRef56UsedThisRound: 0,
    highPerRef4UsedThisRound: 0,
    equipmentSlotsMax: Math.max(1, Math.round(slot.equipmentSlotsMax)),
    intToolUsesMax: Math.max(0, Math.round(slot.intToolUsesMax)),
    intToolUsesRemaining: Math.max(0, Math.round(slot.intToolUsesMax)),
    tools: createDefaultCombatTools(),
    cooldowns: [],
    statuses: [],
  };

  return {
    ...base,
    movementTilesRemaining: computeEffectiveVel(base, terrain),
  };
}

function computeActualChakraCost(
  actor: CombatantState,
  baseChakraCost: number,
  requiresSeals: boolean,
  isOneHandedSealSkill: boolean,
  resolution: CombatResolutionMode,
): { readonly actualCost: number; readonly saigoBurnDamage: number } {
  const totalRemainingCh = actor.currentCh + actor.extraChRemaining;

  // Rule 4.1: At 0 CH, every action deals 5% maxVit unhealable burn
  if (totalRemainingCh === 0) {
    return {
      actualCost: 0,
      saigoBurnDamage: Math.round(actor.maxVit * SAIGO_ZERO_CH_MAX_VIT_BURN_RATIO),
    };
  }

  // Rule 7.5.3: Anticipated skills spend 0 CH (still consume action & enter CD)
  if (resolution === 'ANTICIPATED') {
    return { actualCost: 0, saigoBurnDamage: 0 };
  }

  let cost = Math.max(0, Math.round(baseChakraCost));

  // Rule 4.1: Saigo no Kōbō (<= 20 CH): 0 CH skills cost 1 CH
  if (totalRemainingCh <= SAIGO_LOW_CH_THRESHOLD && cost === 0) {
    cost = SAIGO_LOW_CH_FORCED_COST;
  }

  // Rule 11.5.1: Disabled/amputated arm seal chakra penalty
  if (requiresSeals && !actor.oneHandedSeals && !isOneHandedSealSkill && cost > 0) {
    if (actor.disabledArms === 1) {
      cost = Math.round(cost * LIMB_SEAL_PENALTY_ONE_ARM_MULTIPLIER);
    } else if (actor.disabledArms === 2) {
      cost = Math.round(cost * LIMB_SEAL_PENALTY_TWO_ARMS_MULTIPLIER);
    }
  }

  return { actualCost: cost, saigoBurnDamage: 0 };
}

function spendChakraFromPools(
  actor: CombatantState,
  amount: number,
): {
  readonly currentCh: number;
  readonly extraChRemaining: number;
  readonly extraChSpent: number;
  readonly totalChSpent: number;
} {
  if (amount <= 0) {
    return {
      currentCh: actor.currentCh,
      extraChRemaining: actor.extraChRemaining,
      extraChSpent: actor.extraChSpent,
      totalChSpent: actor.totalChSpent,
    };
  }
  const fromExtra = Math.min(actor.extraChRemaining, amount);
  const remainder = amount - fromExtra;
  const fromBase = Math.min(actor.currentCh, remainder);
  return {
    currentCh: Math.max(0, actor.currentCh - fromBase),
    extraChRemaining: Math.max(0, actor.extraChRemaining - fromExtra),
    extraChSpent: actor.extraChSpent + fromExtra,
    totalChSpent: actor.totalChSpent + fromBase + fromExtra,
  };
}

function upsertTrackedCooldown(
  cooldowns: readonly TrackedCooldown[],
  skillKey: string,
  skillName: string,
  variantLabel: string,
  spec: CooldownSpec,
  round: number,
): readonly TrackedCooldown[] {
  if (spec.kind === 'NONE') {
    return cooldowns;
  }

  const normalizedKey = skillKey.trim().toLowerCase();
  const normalizedVariant = variantLabel.trim().toLowerCase();
  const existingIdx = cooldowns.findIndex(
    (cd) =>
      cd.skillKey.trim().toLowerCase() === normalizedKey &&
      cd.variantLabel.trim().toLowerCase() === normalizedVariant,
  );

  const endedAtRound = spec.kind === 'POST_EFFECT_ROUNDS' ? null : round;

  if (existingIdx >= 0) {
    const existing = cooldowns[existingIdx]!;
    const updated: TrackedCooldown = {
      ...existing,
      skillName,
      spec,
      usedAtRound: round,
      endedAtRound,
      usesCount: existing.usesCount + 1,
    };
    return cooldowns.map((cd, i) => (i === existingIdx ? updated : cd));
  }

  const created: TrackedCooldown = {
    id: nextId('cd'),
    skillKey: normalizedKey,
    skillName,
    variantLabel: variantLabel.trim(),
    spec,
    usedAtRound: round,
    endedAtRound,
    usesCount: 1,
  };
  return [...cooldowns, created];
}

function deductTeamAction(
  teamState: TeamRoundState,
  actionsCost: number,
  isCompanionAction: boolean,
): TeamRoundState {
  if (actionsCost <= 0) {
    return teamState;
  }
  if (isCompanionAction) {
    const bonusUsed = Math.min(teamState.companionBonusRemaining, actionsCost);
    const standardCost = actionsCost - bonusUsed;
    return {
      ...teamState,
      companionBonusRemaining: (teamState.companionBonusRemaining - bonusUsed) as 0 | 1,
      actionsRemaining: Math.max(0, teamState.actionsRemaining - standardCost),
      companionActionsUsedThisRound: teamState.companionActionsUsedThisRound + actionsCost,
    };
  }
  return {
    ...teamState,
    actionsRemaining: Math.max(0, teamState.actionsRemaining - actionsCost),
  };
}

export function combatReducer(
  envelope: CombatStateWithUndo,
  action: CombatAction,
): CombatStateWithUndo {
  if (action.type === 'UNDO') {
    if (envelope.undoStack.length === 0) {
      return envelope;
    }
    const previous = envelope.undoStack[envelope.undoStack.length - 1]!;
    return {
      session: previous,
      undoStack: envelope.undoStack.slice(0, -1),
    };
  }

  if (action.type === 'RESET_TO_SETUP') {
    return {
      session: null,
      undoStack: [],
    };
  }

  if (action.type === 'START_COMBAT') {
    const { setup } = action;
    const attackerCount = setup.slots.filter((s) => s.team === 'attacker').length;
    const defenderCount = setup.slots.filter((s) => s.team === 'defender').length;
    if (attackerCount === 0 || defenderCount === 0) {
      return envelope;
    }

    const initialRound = setup.startWithPrepRound ? 0 : 1;
    const combatants = setup.slots.map((slot, index) => {
      const teamSize = slot.team === 'attacker' ? attackerCount : defenderCount;
      const opposingSize = slot.team === 'attacker' ? defenderCount : attackerCount;
      const startedSoloVsMultiple = teamSize === 1 && opposingSize >= 2;
      return createCombatantFromSlot(
        slot,
        index,
        1,
        startedSoloVsMultiple,
        setup.initialTerrain,
      );
    });

    const actionsMax = computeTeamActionsMax(combatants, initialRound);
    const turnOrder = computeTurnOrder(
      combatants,
      initialRound === 0 ? 1 : initialRound,
      setup.firstTurnInitiatorSlotId,
      setup.initialTerrain,
    );

    const session: CombatSessionState = {
      phase: setup.startWithPrepRound ? 'prep' : 'active',
      round: initialRound,
      firstTurnInitiatorId: setup.firstTurnInitiatorSlotId,
      turnOrder,
      activeTurnIndex: 0,
      roundHadOpponentInteraction: false,
      consecutiveInactiveRounds: 0,
      completedRounds: [],
      terrain: setup.initialTerrain,
      terrainRemainingRounds:
        setup.initialTerrain === 'NONE' ? 0 : DEFAULT_TERRAIN_DURATION_ROUNDS,
      teams: {
        attacker: buildTeamRoundState(combatants, 'attacker', actionsMax),
        defender: buildTeamRoundState(combatants, 'defender', actionsMax),
      },
      combatants,
      log: [],
    };

    return {
      session,
      undoStack: [],
    };
  }

  const state = envelope.session;
  if (state === null) {
    return envelope;
  }

  switch (action.type) {
    case 'FINISH_PREP_ROUND': {
      if (state.phase !== 'prep') {
        return envelope;
      }
      const nextRound = 1;
      const turnOrder = computeTurnOrder(
        state.combatants,
        nextRound,
        state.firstTurnInitiatorId,
        state.terrain,
      );
      const actionsMax = computeTeamActionsMax(state.combatants, nextRound);
      const nextSession: CombatSessionState = {
        ...state,
        phase: 'active',
        round: nextRound,
        turnOrder,
        activeTurnIndex: 0,
        teams: {
          attacker: buildTeamRoundState(state.combatants, 'attacker', actionsMax),
          defender: buildTeamRoundState(state.combatants, 'defender', actionsMax),
        },
        combatants: state.combatants.map((c) => ({
          ...c,
          movementTilesRemaining: computeEffectiveVel(c, state.terrain),
        })),
      };
      return pushUndoSnapshot(envelope, nextSession);
    }

    case 'LOG_SKILL_ACTION': {
      const actor = state.combatants.find((c) => c.id === action.actorId);
      if (!actor || actor.status !== 'active') {
        return envelope;
      }

      const { actualCost, saigoBurnDamage } = computeActualChakraCost(
        actor,
        action.baseChakraCost,
        action.requiresSeals,
        Boolean(action.isOneHandedSealSkill),
        action.resolution,
      );

      const chPools = spendChakraFromPools(actor, actualCost);
      const extraSpentDelta = chPools.extraChSpent - actor.extraChSpent;

      const nextVit = Math.max(0, actor.currentVit - saigoBurnDamage);
      const nextStatus = nextVit === 0 ? 'defeated' : actor.status;

      const updatedCooldowns = upsertTrackedCooldown(
        actor.cooldowns,
        action.skillKey,
        action.skillName,
        action.variantLabel,
        action.cooldownSpec,
        state.round,
      );

      const updatedActor: CombatantState = {
        ...actor,
        ...chPools,
        currentVit: nextVit,
        status: nextStatus,
        totalDamageTaken: actor.totalDamageTaken + saigoBurnDamage,
        unhealableDamageTaken: actor.unhealableDamageTaken + saigoBurnDamage,
        evasionVelLost: actor.evasionVelLost + Math.max(0, action.evadedTiles ?? 0),
        activeChakraSkillName: action.isActiveChakraSkill
          ? action.skillName
          : actor.activeChakraSkillName,
        zeroOneChUsedThisRound:
          action.baseChakraCost <= 1
            ? actor.zeroOneChUsedThisRound + 1
            : actor.zeroOneChUsedThisRound,
        ncaUsedThisTurn:
          action.isNca && !action.isExemptNca ? true : actor.ncaUsedThisTurn,
        highPerRef56UsedThisRound:
          (action.perOrRefRequired ?? 0) >= 5
            ? actor.highPerRef56UsedThisRound + 1
            : actor.highPerRef56UsedThisRound,
        highPerRef4UsedThisRound:
          action.perOrRefRequired === 4
            ? actor.highPerRef4UsedThisRound + 1
            : actor.highPerRef4UsedThisRound,
        cooldowns: updatedCooldowns,
      };

      const actorTeam = actor.team;
      const updatedTeam = deductTeamAction(
        state.teams[actorTeam],
        action.actionsCost,
        Boolean(action.isCompanionAction),
      );
      const finalTeam: TeamRoundState = action.isIntangible
        ? {
            ...updatedTeam,
            intangibleUsedThisRound: updatedTeam.intangibleUsedThisRound + 1,
          }
        : updatedTeam;

      const entry: CombatLogEntry = {
        id: nextId('log'),
        round: state.round,
        actorId: actor.id,
        actorName: actor.name,
        targetId: action.targetId,
        kind: 'SKILL',
        skillName: action.skillName,
        variantLabel: action.variantLabel,
        resolution: action.resolution,
        actionsSpent: action.actionsCost,
        baseChakraCost: action.baseChakraCost,
        actualChakraCost: actualCost,
        extraChakraSpent: extraSpentDelta,
        damageDealtOrTaken: action.damageDealtOrTaken ?? 0,
        saigoBurnDamage,
        cooldownLabel: formatCooldownSpecShort(action.cooldownSpec),
        notes: action.notes ?? '',
        affectsOpponent: action.affectsOpponent,
      };

      const nextSession: CombatSessionState = {
        ...state,
        roundHadOpponentInteraction:
          state.roundHadOpponentInteraction || action.affectsOpponent,
        teams: {
          ...state.teams,
          [actorTeam]: finalTeam,
        },
        combatants: state.combatants.map((c) => (c.id === actor.id ? updatedActor : c)),
        log: appendLog(state.log, entry),
      };

      return pushUndoSnapshot(envelope, nextSession);
    }

    case 'LOG_TOOL_USE': {
      const actor = state.combatants.find((c) => c.id === action.actorId);
      if (!actor || actor.status !== 'active') {
        return envelope;
      }
      const tool = actor.tools.find((t) => t.id === action.toolId);
      if (!tool) {
        return envelope;
      }
      if (tool.usesRemaining !== null && tool.usesRemaining <= 0) {
        return envelope;
      }
      if (tool.consumesIntPool && actor.intToolUsesRemaining <= 0) {
        return envelope;
      }
      if (tool.isChakraBooster && actor.chakraBoosterUsed) {
        return envelope;
      }

      const resolution = action.resolution ?? 'NORMAL';
      const { actualCost, saigoBurnDamage } = computeActualChakraCost(
        actor,
        tool.chakraCost,
        false,
        true,
        resolution,
      );
      const chPools = spendChakraFromPools(actor, actualCost);
      const extraSpentDelta = chPools.extraChSpent - actor.extraChSpent;

      const nextVit = Math.max(0, actor.currentVit - saigoBurnDamage);
      const nextTools = actor.tools.map((t) =>
        t.id === tool.id && t.usesRemaining !== null
          ? { ...t, usesRemaining: Math.max(0, t.usesRemaining - 1) }
          : t,
      );

      const updatedActor: CombatantState = {
        ...actor,
        ...chPools,
        currentVit: nextVit,
        status: nextVit === 0 ? 'defeated' : actor.status,
        totalDamageTaken: actor.totalDamageTaken + saigoBurnDamage,
        unhealableDamageTaken: actor.unhealableDamageTaken + saigoBurnDamage,
        intToolUsesRemaining: tool.consumesIntPool
          ? Math.max(0, actor.intToolUsesRemaining - 1)
          : actor.intToolUsesRemaining,
        chakraBoosterUsed: actor.chakraBoosterUsed || tool.isChakraBooster,
        zeroOneChUsedThisRound:
          tool.chakraCost <= 1 ? actor.zeroOneChUsedThisRound + 1 : actor.zeroOneChUsedThisRound,
        ncaUsedThisTurn: !tool.consumesAction ? true : actor.ncaUsedThisTurn,
        tools: nextTools,
      };

      const actionsCost = tool.consumesAction ? 1 : 0;
      const updatedTeam = deductTeamAction(state.teams[actor.team], actionsCost, false);

      const entry: CombatLogEntry = {
        id: nextId('log'),
        round: state.round,
        actorId: actor.id,
        actorName: actor.name,
        targetId: action.targetId,
        kind: 'TOOL',
        skillName: tool.name,
        variantLabel: tool.consumesIntPool ? 'INT' : '',
        resolution,
        actionsSpent: actionsCost,
        baseChakraCost: tool.chakraCost,
        actualChakraCost: actualCost,
        extraChakraSpent: extraSpentDelta,
        damageDealtOrTaken: action.damageDealtOrTaken ?? 0,
        saigoBurnDamage,
        cooldownLabel: '',
        notes: action.notes ?? '',
        affectsOpponent: action.affectsOpponent ?? true,
      };

      const nextSession: CombatSessionState = {
        ...state,
        roundHadOpponentInteraction:
          state.roundHadOpponentInteraction || (action.affectsOpponent ?? true),
        teams: {
          ...state.teams,
          [actor.team]: updatedTeam,
        },
        combatants: state.combatants.map((c) => (c.id === actor.id ? updatedActor : c)),
        log: appendLog(state.log, entry),
      };
      return pushUndoSnapshot(envelope, nextSession);
    }

    case 'END_SUSTAINED_COOLDOWN': {
      const nextSession: CombatSessionState = {
        ...state,
        combatants: state.combatants.map((c) => {
          if (c.id !== action.combatantId) {
            return c;
          }
          return {
            ...c,
            cooldowns: c.cooldowns.map((cd) =>
              cd.id === action.cooldownId && cd.spec.kind === 'POST_EFFECT_ROUNDS'
                ? { ...cd, endedAtRound: state.round }
                : cd,
            ),
          };
        }),
      };
      return pushUndoSnapshot(envelope, nextSession);
    }

    case 'APPLY_DAMAGE_OR_HEAL': {
      const target = state.combatants.find((c) => c.id === action.targetId);
      if (!target) {
        return envelope;
      }
      const amount = Math.max(0, Math.round(action.amount));
      let updatedTarget: CombatantState;

      if (action.mode === 'DAMAGE') {
        const barrierAbsorbed = Math.min(target.barrierVit, amount);
        const hpDamage = amount - barrierAbsorbed;
        const nextVit = Math.max(0, target.currentVit - hpDamage);
        updatedTarget = {
          ...target,
          barrierVit: Math.max(0, target.barrierVit - barrierAbsorbed),
          currentVit: nextVit,
          totalDamageTaken: target.totalDamageTaken + hpDamage,
          unhealableDamageTaken: action.isUnhealable
            ? target.unhealableDamageTaken + hpDamage
            : target.unhealableDamageTaken,
          status: nextVit === 0 ? 'defeated' : target.status,
        };
      } else {
        const healableMax = Math.max(0, target.maxVit - target.unhealableDamageTaken);
        const nextVit = Math.min(healableMax, target.currentVit + amount);
        updatedTarget = {
          ...target,
          currentVit: nextVit,
        };
      }

      const entry: CombatLogEntry = {
        id: nextId('log'),
        round: state.round,
        actorId: target.id,
        actorName: target.name,
        targetId: target.id,
        kind: action.mode === 'DAMAGE' ? 'DAMAGE' : 'HEAL',
        skillName: action.sourceName?.trim() || (action.mode === 'DAMAGE' ? 'Damage' : 'Heal'),
        variantLabel: '',
        resolution: 'NORMAL',
        actionsSpent: 0,
        baseChakraCost: 0,
        actualChakraCost: 0,
        extraChakraSpent: 0,
        damageDealtOrTaken: amount,
        saigoBurnDamage: 0,
        cooldownLabel: '',
        notes: action.notes ?? '',
        affectsOpponent: action.mode === 'DAMAGE',
      };

      const nextSession: CombatSessionState = {
        ...state,
        roundHadOpponentInteraction:
          state.roundHadOpponentInteraction || action.mode === 'DAMAGE',
        combatants: state.combatants.map((c) => (c.id === target.id ? updatedTarget : c)),
        log: appendLog(state.log, entry),
      };
      return pushUndoSnapshot(envelope, nextSession);
    }

    case 'REVIVE_COMBATANT': {
      const target = state.combatants.find((c) => c.id === action.targetId);
      if (!target || target.hasRevivedInCombat) {
        return envelope;
      }
      const revivedVit = Math.max(1, Math.round(action.revivedVit));
      const updatedTarget: CombatantState = {
        ...target,
        status: 'active',
        hasRevivedInCombat: true,
        maxVit: revivedVit,
        currentVit: revivedVit,
        totalDamageTaken: 0,
        unhealableDamageTaken: 0,
        statuses: [],
      };
      const nextSession: CombatSessionState = {
        ...state,
        combatants: state.combatants.map((c) => (c.id === target.id ? updatedTarget : c)),
      };
      return pushUndoSnapshot(envelope, nextSession);
    }

    case 'PASS_TURN': {
      if (state.phase !== 'active' || state.turnOrder.length === 0) {
        return envelope;
      }

      const currentActorId = state.turnOrder[state.activeTurnIndex] ?? null;
      const currentActor = state.combatants.find((c) => c.id === currentActorId) ?? null;

      const clearedCombatants = state.combatants.map((c) =>
        c.id === currentActorId
          ? { ...c, ncaUsedThisTurn: false, ccImmuneUntilOwnTurnEnd: false }
          : c,
      );

      const passLogEntry: CombatLogEntry | null = currentActor
        ? {
            id: nextId('log'),
            round: state.round,
            actorId: currentActor.id,
            actorName: currentActor.name,
            targetId: null,
            kind: 'PASS_TURN',
            skillName: 'PT',
            variantLabel: '',
            resolution: 'NORMAL',
            actionsSpent: 0,
            baseChakraCost: 0,
            actualChakraCost: 0,
            extraChakraSpent: 0,
            damageDealtOrTaken: 0,
            saigoBurnDamage: 0,
            cooldownLabel: '',
            notes: '',
            affectsOpponent: false,
          }
        : null;

      const nextLog = passLogEntry ? appendLog(state.log, passLogEntry) : state.log;
      let nextIndex = state.activeTurnIndex + 1;
      while (nextIndex < state.turnOrder.length) {
        const candidateId = state.turnOrder[nextIndex];
        const candidate = clearedCombatants.find((c) => c.id === candidateId);
        if (candidate && candidate.status === 'active') {
          break;
        }
        nextIndex += 1;
      }

      if (nextIndex < state.turnOrder.length) {
        const nextSession: CombatSessionState = {
          ...state,
          activeTurnIndex: nextIndex,
          combatants: clearedCombatants,
          log: nextLog,
        };
        return pushUndoSnapshot(envelope, nextSession);
      }

      // End of Round -> Advance to Round + 1
      const completedRounds = [
        ...state.completedRounds,
        { round: state.round, countedForCooldown: state.roundHadOpponentInteraction },
      ];
      const consecutiveInactiveRounds = state.roundHadOpponentInteraction
        ? 0
        : state.consecutiveInactiveRounds + 1;

      let nextTerrain = state.terrain;
      let nextTerrainRemaining = state.terrainRemainingRounds;
      if (nextTerrain !== 'NONE' && nextTerrainRemaining > 0) {
        nextTerrainRemaining -= 1;
        if (nextTerrainRemaining <= 0) {
          nextTerrain = 'NONE';
          nextTerrainRemaining = 0;
        }
      }

      const nextRound = state.round + 1;

      const nextRoundCombatants = clearedCombatants.map((c) => {
        if (c.status !== 'active') {
          return c;
        }
        // Rule 11.5.10: Blocked Chakra auto-recovery at end of round
        const recovered =
          c.blockedChakra <= CHAKRA_BLOCK_FULL_RECOVERY_THRESHOLD
            ? c.blockedChakra
            : Math.floor(c.blockedChakra / CHAKRA_BLOCK_HALF_DIVISOR);
        const nextBlocked = Math.max(0, c.blockedChakra - recovered);
        const nextCh = Math.min(c.maxCh, c.currentCh + recovered);

        return {
          ...c,
          currentCh: nextCh,
          blockedChakra: nextBlocked,
          zeroOneChUsedThisRound: 0,
          ncaUsedThisTurn: false,
          highPerRef56UsedThisRound: 0,
          highPerRef4UsedThisRound: 0,
          movementTilesRemaining: computeEffectiveVel(c, nextTerrain),
        };
      });

      const nextActionsMax = computeTeamActionsMax(nextRoundCombatants, nextRound);
      const nextTurnOrder = computeTurnOrder(
        nextRoundCombatants,
        nextRound,
        null,
        nextTerrain,
      );

      const nextSession: CombatSessionState = {
        ...state,
        round: nextRound,
        turnOrder: nextTurnOrder,
        activeTurnIndex: 0,
        roundHadOpponentInteraction: false,
        consecutiveInactiveRounds,
        completedRounds,
        terrain: nextTerrain,
        terrainRemainingRounds: nextTerrainRemaining,
        teams: {
          attacker: buildTeamRoundState(nextRoundCombatants, 'attacker', nextActionsMax),
          defender: buildTeamRoundState(nextRoundCombatants, 'defender', nextActionsMax),
        },
        combatants: nextRoundCombatants,
        log: nextLog,
      };

      return pushUndoSnapshot(envelope, nextSession);
    }

    case 'JOIN_MID_COMBAT': {
      const teamCount = countActiveByTeam(state.combatants, action.slot.team);
      if (teamCount >= 2) {
        return envelope;
      }
      const maxJoinOrder = state.combatants.reduce(
        (max, c) => Math.max(max, c.joinOrder),
        -1,
      );
      const newCombatant = createCombatantFromSlot(
        action.slot,
        maxJoinOrder + 1,
        state.round,
        false,
        state.terrain,
      );
      // Rule 2.5.3: Existing solo ally immediately loses +2 0/1 CH bonus
      const updatedExisting = state.combatants.map((c) =>
        c.team === action.slot.team ? { ...c, hadAllyJoinMidCombat: true } : c,
      );
      const nextSession: CombatSessionState = {
        ...state,
        combatants: [...updatedExisting, newCombatant],
      };
      return pushUndoSnapshot(envelope, nextSession);
    }

    case 'UPDATE_COMBATANT_FIELD': {
      const nextSession: CombatSessionState = {
        ...state,
        combatants: state.combatants.map((c) =>
          c.id === action.combatantId ? { ...c, ...action.patch } : c,
        ),
      };
      return pushUndoSnapshot(envelope, nextSession);
    }

    case 'UPSERT_STATUS': {
      const nextSession: CombatSessionState = {
        ...state,
        combatants: state.combatants.map((c) => {
          if (c.id !== action.combatantId) {
            return c;
          }
          const exists = c.statuses.some((s) => s.id === action.status.id);
          const nextStatuses = exists
            ? c.statuses.map((s) => (s.id === action.status.id ? action.status : s))
            : [...c.statuses, action.status];
          return { ...c, statuses: nextStatuses };
        }),
      };
      return pushUndoSnapshot(envelope, nextSession);
    }

    case 'REMOVE_STATUS': {
      const nextSession: CombatSessionState = {
        ...state,
        combatants: state.combatants.map((c) =>
          c.id === action.combatantId
            ? { ...c, statuses: c.statuses.filter((s) => s.id !== action.statusId) }
            : c,
        ),
      };
      return pushUndoSnapshot(envelope, nextSession);
    }

    case 'TICK_STATUS': {
      const target = state.combatants.find((c) => c.id === action.combatantId);
      const status = target?.statuses.find((s) => s.id === action.statusId);
      if (!target || !status) {
        return envelope;
      }
      const tickDmg = Math.max(0, status.tickDamage);
      const nextVit = Math.max(0, target.currentVit - tickDmg);
      const nextStatuses = target.statuses
        .map((s) =>
          s.id === status.id && s.remainingActions !== null
            ? { ...s, remainingActions: s.remainingActions - 1 }
            : s,
        )
        .filter((s) => s.remainingActions === null || s.remainingActions > 0);

      const updatedTarget: CombatantState = {
        ...target,
        currentVit: nextVit,
        status: nextVit === 0 ? 'defeated' : target.status,
        totalDamageTaken: target.totalDamageTaken + tickDmg,
        statuses: nextStatuses,
      };
      const nextSession: CombatSessionState = {
        ...state,
        combatants: state.combatants.map((c) => (c.id === target.id ? updatedTarget : c)),
      };
      return pushUndoSnapshot(envelope, nextSession);
    }

    case 'SET_TERRAIN': {
      const nextSession: CombatSessionState = {
        ...state,
        terrain: action.terrain,
        terrainRemainingRounds:
          action.terrain === 'NONE'
            ? 0
            : Math.max(1, action.durationRounds ?? DEFAULT_TERRAIN_DURATION_ROUNDS),
      };
      return pushUndoSnapshot(envelope, nextSession);
    }
  }
}
