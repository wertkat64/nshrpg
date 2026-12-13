import { MAX_COMBATANTS_PER_TEAM } from '../constants/rules';
import {
  MAX_COMBAT_LOG_ENTRIES,
  MAX_COMBAT_STAT_VALUE,
  MAX_COMBAT_TEXT_LENGTH,
  MAX_UNDO_SNAPSHOTS,
} from '../constants/storage';
import type {
  CombatLogEntry,
  CombatSessionState,
  CombatSetupDraft,
  CombatStateWithUndo,
  CombatantRosterEntry,
  CooldownSpec,
} from '../types';
import { deriveCombatSnapshot } from './deriveCombatState';
import { computeTurnOrder } from './turnOrder';

let idSequence = 0;

function nextId(prefix: string): string {
  idSequence += 1;
  return `${prefix}-${Date.now()}-${idSequence}`;
}

export interface CombatLogEntryDraft {
  readonly round?: number;
  readonly combatantId: string;
  readonly skillKey: string;
  readonly skillName: string;
  readonly chCost: number;
  readonly extraChCost: number;
  readonly damageTaken: number;
  readonly cooldownSpec: CooldownSpec;
  readonly consumesAction: boolean;
  readonly consumesIntTool: boolean;
  readonly isFleeAction: boolean;
}

export type CombatAction =
  | { readonly type: 'START_COMBAT'; readonly setup: CombatSetupDraft }
  | { readonly type: 'ADD_LOG_ENTRY'; readonly entry: CombatLogEntryDraft }
  | {
      readonly type: 'UPDATE_LOG_ENTRY';
      readonly entryId: string;
      readonly entry: CombatLogEntryDraft;
    }
  | { readonly type: 'DELETE_LOG_ENTRY'; readonly entryId: string }
  | { readonly type: 'END_SUSTAINED_COOLDOWN'; readonly entryId: string }
  | { readonly type: 'PASS_TURN' }
  | { readonly type: 'UNDO' }
  | { readonly type: 'RESET_TO_SETUP' };

function pushUndo(
  undoStack: readonly CombatSessionState[],
  snapshot: CombatSessionState,
): readonly CombatSessionState[] {
  const next = [...undoStack, snapshot];
  return next.length > MAX_UNDO_SNAPSHOTS
    ? next.slice(next.length - MAX_UNDO_SNAPSHOTS)
    : next;
}

function clampNonNegInt(value: number, max = MAX_COMBAT_STAT_VALUE * 10): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(max, Math.round(value)));
}

function sanitizeDraftToEntry(
  id: string,
  draft: CombatLogEntryDraft,
  maxRound: number,
  endedAtRound: number | null,
): CombatLogEntry | null {
  const skillName = draft.skillName.trim().slice(0, MAX_COMBAT_TEXT_LENGTH);
  if (!skillName) {
    return null;
  }
  const skillKey = (
    draft.skillKey.trim() || skillName.toLowerCase().replace(/\s+/g, ' ')
  ).slice(0, MAX_COMBAT_TEXT_LENGTH);
  const rawRound = draft.round ?? maxRound;
  const round = Math.max(
    1,
    Math.min(maxRound, Number.isFinite(rawRound) ? Math.round(rawRound) : maxRound),
  );

  return {
    id,
    round,
    combatantId: draft.combatantId,
    skillKey,
    skillName,
    chCost: clampNonNegInt(draft.chCost),
    extraChCost: clampNonNegInt(draft.extraChCost),
    damageTaken: clampNonNegInt(draft.damageTaken),
    cooldownSpec: draft.cooldownSpec,
    endedAtRound:
      draft.cooldownSpec.kind === 'POST_EFFECT_ROUNDS' ? endedAtRound : null,
    consumesAction: Boolean(draft.consumesAction),
    consumesIntTool: Boolean(draft.consumesIntTool),
    isFleeAction: Boolean(draft.isFleeAction),
  };
}

function buildRoster(setup: CombatSetupDraft): CombatantRosterEntry[] | null {
  const attackers = setup.slots
    .filter((s) => s.team === 'attacker')
    .slice(0, MAX_COMBATANTS_PER_TEAM);
  const defenders = setup.slots
    .filter((s) => s.team === 'defender')
    .slice(0, MAX_COMBATANTS_PER_TEAM);

  if (attackers.length === 0 || defenders.length === 0) {
    return null;
  }

  const orderedSlots = [...attackers, ...defenders];
  return orderedSlots.map((slot, index) => {
    const teamSize = slot.team === 'attacker' ? attackers.length : defenders.length;
    const enemySize = slot.team === 'attacker' ? defenders.length : attackers.length;
    return {
      id: slot.id,
      team: slot.team,
      joinOrder: index,
      sourceCharacterId: slot.sourceCharacterId,
      name: slot.name.trim().slice(0, MAX_COMBAT_TEXT_LENGTH) || `Shinobi ${index + 1}`,
      rankCode: slot.rankCode.trim().slice(0, 32) || 'GENIN',
      stats: slot.stats ? { ...slot.stats } : null,
      sheetTechniques: slot.sheetTechniques.map((t) => ({ ...t })),
      maxVit: Math.max(1, clampNonNegInt(slot.maxVit, MAX_COMBAT_STAT_VALUE)),
      maxCh: clampNonNegInt(slot.maxCh, MAX_COMBAT_STAT_VALUE),
      extraChMax: clampNonNegInt(slot.extraChMax, MAX_COMBAT_STAT_VALUE),
      baseVel: clampNonNegInt(slot.baseVel, 100),
      intToolUsesMax: clampNonNegInt(slot.intToolUsesMax, 20),
      startedSoloVsMultiple: teamSize === 1 && enemySize >= 2,
    };
  });
}

export function combatReducer(
  state: CombatStateWithUndo,
  action: CombatAction,
): CombatStateWithUndo {
  switch (action.type) {
    case 'START_COMBAT': {
      const roster = buildRoster(action.setup);
      if (!roster) {
        return state;
      }
      const initiatorExists =
        action.setup.firstTurnInitiatorSlotId !== null &&
        roster.some((r) => r.id === action.setup.firstTurnInitiatorSlotId);
      const firstTurnInitiatorId = initiatorExists
        ? action.setup.firstTurnInitiatorSlotId
        : null;
      const roundTurnOrder = computeTurnOrder(roster, 1, firstTurnInitiatorId);
      return {
        session: {
          round: 1,
          firstTurnInitiatorId,
          roundTurnOrder,
          activeTurnIndex: 0,
          roster,
          entries: [],
        },
        undoStack: [],
      };
    }

    case 'ADD_LOG_ENTRY': {
      const session = state.session;
      if (!session) return state;
      if (!session.roster.some((r) => r.id === action.entry.combatantId)) {
        return state;
      }
      const entry = sanitizeDraftToEntry(
        nextId('log'),
        action.entry,
        session.round,
        null,
      );
      if (!entry) return state;

      const entries = [...session.entries, entry].slice(-MAX_COMBAT_LOG_ENTRIES);
      return {
        session: { ...session, entries },
        undoStack: pushUndo(state.undoStack, session),
      };
    }

    case 'UPDATE_LOG_ENTRY': {
      const session = state.session;
      if (!session) return state;
      if (!session.roster.some((r) => r.id === action.entry.combatantId)) {
        return state;
      }
      const existing = session.entries.find((e) => e.id === action.entryId);
      if (!existing) return state;

      const updated = sanitizeDraftToEntry(
        existing.id,
        action.entry,
        session.round,
        existing.endedAtRound,
      );
      if (!updated) return state;

      return {
        session: {
          ...session,
          entries: session.entries.map((e) => (e.id === existing.id ? updated : e)),
        },
        undoStack: pushUndo(state.undoStack, session),
      };
    }

    case 'DELETE_LOG_ENTRY': {
      const session = state.session;
      if (!session) return state;
      if (!session.entries.some((e) => e.id === action.entryId)) {
        return state;
      }
      return {
        session: {
          ...session,
          entries: session.entries.filter((e) => e.id !== action.entryId),
        },
        undoStack: pushUndo(state.undoStack, session),
      };
    }

    case 'END_SUSTAINED_COOLDOWN': {
      const session = state.session;
      if (!session) return state;
      const target = session.entries.find((e) => e.id === action.entryId);
      if (
        !target ||
        target.cooldownSpec.kind !== 'POST_EFFECT_ROUNDS' ||
        target.endedAtRound !== null
      ) {
        return state;
      }
      return {
        session: {
          ...session,
          entries: session.entries.map((e) =>
            e.id === target.id ? { ...e, endedAtRound: session.round } : e,
          ),
        },
        undoStack: pushUndo(state.undoStack, session),
      };
    }

    case 'PASS_TURN': {
      const session = state.session;
      if (!session) return state;
      const derived = deriveCombatSnapshot(session);

      let nextIndex = -1;
      for (let i = session.activeTurnIndex + 1; i < session.roundTurnOrder.length; i += 1) {
        const id = session.roundTurnOrder[i];
        if (id && derived.combatantsById[id]?.status === 'active') {
          nextIndex = i;
          break;
        }
      }

      if (nextIndex !== -1) {
        return {
          session: { ...session, activeTurnIndex: nextIndex },
          undoStack: pushUndo(state.undoStack, session),
        };
      }

      const nextRound = session.round + 1;
      const nextTurnOrder = computeTurnOrder(derived.combatants, nextRound, null);
      return {
        session: {
          ...session,
          round: nextRound,
          roundTurnOrder: nextTurnOrder,
          activeTurnIndex: 0,
        },
        undoStack: pushUndo(state.undoStack, session),
      };
    }

    case 'UNDO': {
      if (state.undoStack.length === 0) return state;
      const prev = state.undoStack[state.undoStack.length - 1]!;
      return {
        session: prev,
        undoStack: state.undoStack.slice(0, -1),
      };
    }

    case 'RESET_TO_SETUP':
      return { session: null, undoStack: [] };
  }
}
