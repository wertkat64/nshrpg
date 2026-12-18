import { MAX_COMBATANTS_PER_TEAM } from '../constants/rules';
import {
  MAX_COMBAT_LOG_ENTRIES,
  MAX_COMBAT_STAT_VALUE,
  MAX_COMBAT_TEXT_LENGTH,
  MAX_TOKENS_PER_ENTRY,
  MAX_UNDO_SNAPSHOTS,
} from '../constants/storage';
import type {
  CombatLogEntry,
  CombatLogToken,
  CombatSessionState,
  CombatSetupDraft,
  CombatStateWithUndo,
  CombatTokenKind,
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
  readonly tokens?: readonly CombatLogToken[];
  readonly chCost: number;
  readonly extraChCost: number;
  readonly damageTaken: number;
  readonly healAmount?: number;
  readonly cooldownSpec: CooldownSpec;
  readonly consumesAction: boolean;
  readonly consumesNca?: boolean;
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
  | {
      readonly type: 'REORDER_LOG_ENTRY';
      readonly entryId: string;
      readonly targetRound: number;
      readonly targetIndexInRound: number;
    }
  | {
      readonly type: 'END_SUSTAINED_COOLDOWN';
      readonly entryId: string;
      readonly tokenId?: string;
    }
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

const VALID_TOKEN_KINDS: ReadonlySet<CombatTokenKind> = new Set([
  'skill',
  'passive',
  'tool',
  'essential',
  'custom',
]);

function sanitizeTokens(
  rawTokens: readonly CombatLogToken[] | undefined,
  existingTokens: readonly CombatLogToken[] | undefined,
): readonly CombatLogToken[] | undefined {
  if (!rawTokens || rawTokens.length === 0) {
    return undefined;
  }
  const existingById = new Map<string, CombatLogToken>();
  if (existingTokens) {
    for (const token of existingTokens) {
      existingById.set(token.id, token);
    }
  }

  const sanitized: CombatLogToken[] = [];
  for (const raw of rawTokens.slice(0, MAX_TOKENS_PER_ENTRY)) {
    const label = raw.label.trim().slice(0, MAX_COMBAT_TEXT_LENGTH);
    if (!label) continue;
    const id = raw.id.trim().slice(0, 64) || nextId('tok');
    const skillKey = (
      raw.skillKey.trim() || label.toLowerCase().replace(/\s+/g, ' ')
    ).slice(0, MAX_COMBAT_TEXT_LENGTH);
    const kind: CombatTokenKind = VALID_TOKEN_KINDS.has(raw.kind) ? raw.kind : 'custom';
    const prevEnded = existingById.get(id)?.endedAtRound ?? raw.endedAtRound ?? null;
    sanitized.push({
      id,
      skillKey,
      label,
      kind,
      chCost: clampNonNegInt(raw.chCost),
      cooldownSpec: raw.cooldownSpec,
      endedAtRound:
        raw.cooldownSpec.kind === 'POST_EFFECT_ROUNDS' ? prevEnded : null,
      consumesAction: Boolean(raw.consumesAction),
      consumesNca: Boolean(raw.consumesNca),
      consumesIntTool: Boolean(raw.consumesIntTool),
      isFleeAction: Boolean(raw.isFleeAction),
    });
  }

  return sanitized.length > 0 ? sanitized : undefined;
}

function sanitizeDraftToEntry(
  id: string,
  draft: CombatLogEntryDraft,
  maxRound: number,
  endedAtRound: number | null,
  existingTokens?: readonly CombatLogToken[],
): CombatLogEntry | null {
  const tokens = sanitizeTokens(draft.tokens, existingTokens);
  const derivedName = tokens ? tokens.map((t) => t.label).join(' + ') : '';
  const skillName = (draft.skillName.trim() || derivedName).slice(0, MAX_COMBAT_TEXT_LENGTH);
  if (!skillName) {
    return null;
  }
  const primaryToken = tokens?.[0];
  const skillKey = (
    draft.skillKey.trim() ||
    primaryToken?.skillKey ||
    skillName.toLowerCase().replace(/\s+/g, ' ')
  ).slice(0, MAX_COMBAT_TEXT_LENGTH);
  const rawRound = draft.round ?? maxRound;
  const round = Math.max(
    1,
    Math.min(maxRound, Number.isFinite(rawRound) ? Math.round(rawRound) : maxRound),
  );
  const cooldownSpec =
    draft.cooldownSpec.kind !== 'NONE'
      ? draft.cooldownSpec
      : (tokens?.find((t) => t.cooldownSpec.kind !== 'NONE')?.cooldownSpec ??
        draft.cooldownSpec);

  return {
    id,
    round,
    combatantId: draft.combatantId,
    skillKey,
    skillName,
    ...(tokens ? { tokens } : {}),
    chCost: clampNonNegInt(draft.chCost),
    extraChCost: clampNonNegInt(draft.extraChCost),
    damageTaken: clampNonNegInt(draft.damageTaken),
    ...(draft.healAmount && draft.healAmount > 0
      ? { healAmount: clampNonNegInt(draft.healAmount) }
      : {}),
    cooldownSpec,
    endedAtRound:
      cooldownSpec.kind === 'POST_EFFECT_ROUNDS' ? endedAtRound : null,
    consumesAction: Boolean(draft.consumesAction),
    consumesNca: Boolean(draft.consumesNca),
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
        existing.tokens,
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

    case 'REORDER_LOG_ENTRY': {
      const session = state.session;
      if (!session) return state;
      const sourceIdx = session.entries.findIndex((e) => e.id === action.entryId);
      if (sourceIdx === -1) return state;

      const sourceEntry = session.entries[sourceIdx]!;
      const targetRound = Math.max(
        1,
        Math.min(
          session.round,
          Number.isFinite(action.targetRound)
            ? Math.round(action.targetRound)
            : sourceEntry.round,
        ),
      );

      const movedEntry: CombatLogEntry = {
        ...sourceEntry,
        round: targetRound,
        endedAtRound:
          sourceEntry.endedAtRound !== null
            ? Math.max(targetRound, sourceEntry.endedAtRound)
            : null,
        ...(sourceEntry.tokens
          ? {
              tokens: sourceEntry.tokens.map((tok) => ({
                ...tok,
                endedAtRound:
                  tok.endedAtRound !== null
                    ? Math.max(targetRound, tok.endedAtRound)
                    : null,
              })),
            }
          : {}),
      };

      const remaining = session.entries.filter((e) => e.id !== action.entryId);
      const roundIndices: number[] = [];
      for (let i = 0; i < remaining.length; i += 1) {
        if (remaining[i]!.round === targetRound) {
          roundIndices.push(i);
        }
      }

      const clampedPos = Math.max(
        0,
        Math.min(
          roundIndices.length,
          Number.isFinite(action.targetIndexInRound)
            ? Math.round(action.targetIndexInRound)
            : roundIndices.length,
        ),
      );

      let insertIdx: number;
      if (roundIndices.length === 0) {
        insertIdx = remaining.length;
      } else if (clampedPos >= roundIndices.length) {
        insertIdx = roundIndices[roundIndices.length - 1]! + 1;
      } else {
        insertIdx = roundIndices[clampedPos]!;
      }

      const nextEntries = [
        ...remaining.slice(0, insertIdx),
        movedEntry,
        ...remaining.slice(insertIdx),
      ];

      // Check if order within targetRound & round actually changed
      const sameRound = sourceEntry.round === targetRound;
      if (sameRound) {
        const prevRoundOrder = session.entries
          .filter((e) => e.round === targetRound)
          .map((e) => e.id);
        const nextRoundOrder = nextEntries
          .filter((e) => e.round === targetRound)
          .map((e) => e.id);
        if (
          prevRoundOrder.length === nextRoundOrder.length &&
          prevRoundOrder.every((id, i) => id === nextRoundOrder[i])
        ) {
          return state;
        }
      }

      return {
        session: { ...session, entries: nextEntries },
        undoStack: pushUndo(state.undoStack, session),
      };
    }

    case 'END_SUSTAINED_COOLDOWN': {
      const session = state.session;
      if (!session) return state;
      const target = session.entries.find((e) => e.id === action.entryId);
      if (!target) return state;

      if (action.tokenId && target.tokens && target.tokens.length > 0) {
        const tok = target.tokens.find((t) => t.id === action.tokenId);
        if (
          !tok ||
          tok.cooldownSpec.kind !== 'POST_EFFECT_ROUNDS' ||
          tok.endedAtRound !== null
        ) {
          return state;
        }
        const nextTokens = target.tokens.map((t) =>
          t.id === tok.id ? { ...t, endedAtRound: session.round } : t,
        );
        const allEnded = nextTokens.every(
          (t) => t.cooldownSpec.kind !== 'POST_EFFECT_ROUNDS' || t.endedAtRound !== null,
        );
        return {
          session: {
            ...session,
            entries: session.entries.map((e) =>
              e.id === target.id
                ? {
                    ...e,
                    tokens: nextTokens,
                    endedAtRound:
                      e.cooldownSpec.kind === 'POST_EFFECT_ROUNDS' && allEnded
                        ? session.round
                        : e.endedAtRound,
                  }
                : e,
            ),
          },
          undoStack: pushUndo(state.undoStack, session),
        };
      }

      const hasSustainedToken =
        target.tokens?.some(
          (t) => t.cooldownSpec.kind === 'POST_EFFECT_ROUNDS' && t.endedAtRound === null,
        ) ?? false;
      const hasSustainedEntry =
        target.cooldownSpec.kind === 'POST_EFFECT_ROUNDS' && target.endedAtRound === null;

      if (!hasSustainedEntry && !hasSustainedToken) {
        return state;
      }

      return {
        session: {
          ...session,
          entries: session.entries.map((e) =>
            e.id === target.id
              ? {
                  ...e,
                  endedAtRound: hasSustainedEntry ? session.round : e.endedAtRound,
                  ...(e.tokens
                    ? {
                        tokens: e.tokens.map((t) =>
                          t.cooldownSpec.kind === 'POST_EFFECT_ROUNDS' &&
                          t.endedAtRound === null
                            ? { ...t, endedAtRound: session.round }
                            : t,
                        ),
                      }
                    : {}),
                }
              : e,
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
