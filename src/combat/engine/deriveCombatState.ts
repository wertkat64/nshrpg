import { SAIGO_LOW_CH_THRESHOLD } from '../constants/rules';
import type {
  CombatLogEntry,
  CombatSessionState,
  CombatantRosterEntry,
  CombatantStatus,
  DerivedActiveCooldown,
  DerivedCombatSnapshot,
  DerivedCombatantState,
  DerivedTeamRoundState,
  TeamId,
} from '../types';
import { evaluateCooldownStatus } from './cooldowns';
import {
  computeTeamActionsMax,
  computeZeroOneChMax,
  isAtemporalCombat,
} from './turnOrder';

export type SkillCooldownWarningCode =
  | 'SUSTAINED_ACTIVE'
  | 'EXHAUSTED'
  | 'ON_COOLDOWN'
  | 'ALREADY_USED_THIS_ROUND';

export interface SkillCooldownWarning {
  readonly code: SkillCooldownWarningCode;
  readonly cooldown?: DerivedActiveCooldown;
}

function normalizeSkillKey(skillKey: string, skillName: string): string {
  const raw = skillKey.trim() || skillName.trim();
  return raw.toLowerCase().replace(/\s+/g, ' ');
}

function wasCombatantActiveAtRoundStart(
  combatant: CombatantRosterEntry,
  entries: readonly CombatLogEntry[],
  round: number,
): boolean {
  if (combatant.maxVit <= 0) {
    return false;
  }
  let priorDamage = 0;
  for (const entry of entries) {
    if (entry.combatantId !== combatant.id || entry.round >= round) {
      continue;
    }
    if (entry.isFleeAction) {
      return false;
    }
    priorDamage += entry.damageTaken;
  }
  return priorDamage < combatant.maxVit;
}

function deriveCooldownsForCombatant(
  entries: readonly CombatLogEntry[],
  currentRound: number,
): DerivedActiveCooldown[] {
  const groups = new Map<string, CombatLogEntry[]>();

  for (const entry of entries) {
    if (entry.cooldownSpec.kind === 'NONE') {
      continue;
    }
    const key = normalizeSkillKey(entry.skillKey, entry.skillName);
    if (!key) {
      continue;
    }
    const existing = groups.get(key);
    if (existing) {
      existing.push(entry);
    } else {
      groups.set(key, [entry]);
    }
  }

  const activeCooldowns: DerivedActiveCooldown[] = [];

  for (const [skillKey, group] of groups.entries()) {
    // Pick the entry from the highest round (breaking ties by latest log order).
    let latest = group[0]!;
    for (let i = 1; i < group.length; i += 1) {
      const candidate = group[i]!;
      if (candidate.round >= latest.round) {
        latest = candidate;
      }
    }

    const usesCount = group.length;
    const evalRes = evaluateCooldownStatus(
      {
        spec: latest.cooldownSpec,
        usedAtRound: latest.round,
        endedAtRound: latest.endedAtRound,
        usesCount,
      },
      currentRound,
    );

    if (!evalRes.isAvailable) {
      activeCooldowns.push({
        entryId: latest.id,
        skillKey,
        skillName: latest.skillName,
        spec: latest.cooldownSpec,
        usedAtRound: latest.round,
        endedAtRound: latest.endedAtRound,
        usesCount,
        isSustainedActive: evalRes.isSustainedActive,
        isExhausted: evalRes.isExhausted,
        availableAtRound: evalRes.availableAtRound,
        roundsRemaining: evalRes.roundsRemaining,
      });
    }
  }

  return activeCooldowns;
}

/**
 * Pure SUMIF derivation engine: computes all combatant pools, statuses,
 * team action counters, 0/1 CH quotas, INT tool uses, and active cooldowns
 * directly from canonical roster + log entries + current round.
 */
export function deriveCombatSnapshot(
  session: CombatSessionState,
): DerivedCombatSnapshot {
  const entriesByCombatant = new Map<string, CombatLogEntry[]>();
  for (const entry of session.entries) {
    const list = entriesByCombatant.get(entry.combatantId);
    if (list) {
      list.push(entry);
    } else {
      entriesByCombatant.set(entry.combatantId, [entry]);
    }
  }

  let activeAttackersAtRoundStart = 0;
  let activeDefendersAtRoundStart = 0;
  for (const c of session.roster) {
    if (wasCombatantActiveAtRoundStart(c, session.entries, session.round)) {
      if (c.team === 'attacker') {
        activeAttackersAtRoundStart += 1;
      } else {
        activeDefendersAtRoundStart += 1;
      }
    }
  }

  const actionsMax = computeTeamActionsMax(
    activeAttackersAtRoundStart,
    activeDefendersAtRoundStart,
    session.round,
  );

  const actionsUsedByTeam: Record<TeamId, number> = {
    attacker: 0,
    defender: 0,
  };
  const teamByCombatantId = new Map<string, TeamId>();
  for (const c of session.roster) {
    teamByCombatantId.set(c.id, c.team);
  }
  for (const entry of session.entries) {
    if (entry.round === session.round && entry.consumesAction) {
      const team = teamByCombatantId.get(entry.combatantId);
      if (team) {
        actionsUsedByTeam[team] += 1;
      }
    }
  }

  const teams: Record<TeamId, DerivedTeamRoundState> = {
    attacker: {
      actionsMax,
      actionsUsed: actionsUsedByTeam.attacker,
      actionsRemaining: Math.max(0, actionsMax - actionsUsedByTeam.attacker),
    },
    defender: {
      actionsMax,
      actionsUsed: actionsUsedByTeam.defender,
      actionsRemaining: Math.max(0, actionsMax - actionsUsedByTeam.defender),
    },
  };

  const combatantsById: Record<string, DerivedCombatantState> = {};
  const combatants: DerivedCombatantState[] = session.roster.map((c) => {
    const ownEntries = entriesByCombatant.get(c.id) ?? [];
    let totalDamageTaken = 0;
    let totalChSpent = 0;
    let extraChSpent = 0;
    let intToolUsesUsed = 0;
    let zeroOneChUsed = 0;
    let hasFled = false;

    for (const entry of ownEntries) {
      totalDamageTaken += entry.damageTaken;
      totalChSpent += entry.chCost;
      extraChSpent += entry.extraChCost;
      if (entry.consumesIntTool) {
        intToolUsesUsed += 1;
      }
      if (entry.isFleeAction) {
        hasFled = true;
      }
      if (
        entry.round === session.round &&
        entry.consumesAction &&
        entry.chCost + entry.extraChCost <= 1
      ) {
        zeroOneChUsed += 1;
      }
    }

    const currentVit = Math.max(0, c.maxVit - totalDamageTaken);
    const currentCh = Math.max(0, c.maxCh - totalChSpent);
    const extraChRemaining = Math.max(0, c.extraChMax - extraChSpent);
    const totalRemainingCh = currentCh + extraChRemaining;

    const status: CombatantStatus =
      currentVit === 0 ? 'defeated' : hasFled ? 'fled' : 'active';

    const opposingActiveAtRoundStart =
      c.team === 'attacker' ? activeDefendersAtRoundStart : activeAttackersAtRoundStart;
    const zeroOneChMax = computeZeroOneChMax(c, opposingActiveAtRoundStart);
    const zeroOneChRemaining = Math.max(0, zeroOneChMax - zeroOneChUsed);
    const intToolUsesRemaining = Math.max(0, c.intToolUsesMax - intToolUsesUsed);

    const activeCooldowns = deriveCooldownsForCombatant(ownEntries, session.round);

    const isSaigoLowCh = totalRemainingCh > 0 && totalRemainingCh <= SAIGO_LOW_CH_THRESHOLD;
    const isSaigoZeroCh = c.maxCh > 0 && totalRemainingCh === 0;

    const derived: DerivedCombatantState = {
      ...c,
      currentVit,
      totalDamageTaken,
      currentCh,
      totalChSpent,
      extraChRemaining,
      extraChSpent,
      status,
      zeroOneChMax,
      zeroOneChUsed,
      zeroOneChRemaining,
      intToolUsesUsed,
      intToolUsesRemaining,
      activeCooldowns,
      isSaigoLowCh,
      isSaigoZeroCh,
    };
    combatantsById[c.id] = derived;
    return derived;
  });

  const cursorId = session.roundTurnOrder[session.activeTurnIndex];
  const cursorCombatant = cursorId ? combatantsById[cursorId] : undefined;
  const activeTurnCombatantId =
    cursorCombatant && cursorCombatant.status === 'active'
      ? cursorCombatant.id
      : (combatants.find((c) => c.status === 'active')?.id ?? combatants[0]?.id ?? '');

  return {
    combatants,
    combatantsById,
    teams,
    activeTurnCombatantId,
    isAtemporal: isAtemporalCombat(combatants),
  };
}

/**
 * Returns a non-blocking warning if the selected skill is on cooldown
 * or was already logged with consumesAction in the current round (Rule 3.3.3).
 */
export function getSkillCooldownWarning(
  derivedCombatant: DerivedCombatantState,
  skillKey: string,
  skillName: string,
  entries: readonly CombatLogEntry[],
  currentRound: number,
): SkillCooldownWarning | null {
  const targetKey = normalizeSkillKey(skillKey, skillName);
  if (!targetKey) {
    return null;
  }

  const activeCd = derivedCombatant.activeCooldowns.find(
    (cd) => cd.skillKey === targetKey,
  );
  if (activeCd) {
    if (activeCd.isSustainedActive) {
      return { code: 'SUSTAINED_ACTIVE', cooldown: activeCd };
    }
    if (activeCd.isExhausted) {
      return { code: 'EXHAUSTED', cooldown: activeCd };
    }
    return { code: 'ON_COOLDOWN', cooldown: activeCd };
  }

  const alreadyUsedThisRound = entries.some(
    (entry) =>
      entry.combatantId === derivedCombatant.id &&
      entry.round === currentRound &&
      entry.consumesAction &&
      normalizeSkillKey(entry.skillKey, entry.skillName) === targetKey,
  );
  if (alreadyUsedThisRound) {
    return { code: 'ALREADY_USED_THIS_ROUND' };
  }

  return null;
}
