import { MAX_NCA_PER_ROUND, SAIGO_LOW_CH_THRESHOLD } from '../constants/rules';
import type {
  CombatLogEntry,
  CombatLogToken,
  CombatSessionState,
  CombatTokenKind,
  CombatantRosterEntry,
  CombatantStatus,
  CooldownSpec,
  DerivedActiveCooldown,
  DerivedCombatSnapshot,
  DerivedCombatantState,
  DerivedTeamRoundState,
  DerivedTrackedUse,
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
  const priorOwnEntries = entries
    .filter((e) => e.combatantId === combatant.id && e.round < round)
    .sort((a, b) => a.round - b.round);

  let vit = combatant.maxVit;
  for (const entry of priorOwnEntries) {
    if (entry.isFleeAction) {
      return false;
    }
    const heal = entry.healAmount ?? 0;
    vit = Math.min(combatant.maxVit, Math.max(0, vit - entry.damageTaken + heal));
  }
  return vit > 0;
}

interface EffectiveSkillUse {
  readonly entryId: string;
  readonly tokenId?: string;
  readonly round: number;
  readonly skillKey: string;
  readonly label: string;
  readonly kind: CombatTokenKind;
  readonly cooldownSpec: CooldownSpec;
  readonly endedAtRound: number | null;
  readonly consumesAction: boolean;
  readonly consumesIntTool: boolean;
}

function expandEntryUses(entry: CombatLogEntry): readonly EffectiveSkillUse[] {
  if (entry.tokens && entry.tokens.length > 0) {
    return entry.tokens.map((tok: CombatLogToken) => ({
      entryId: entry.id,
      tokenId: tok.id,
      round: entry.round,
      skillKey: tok.skillKey,
      label: tok.label,
      kind: tok.kind,
      cooldownSpec: tok.cooldownSpec,
      endedAtRound: tok.endedAtRound,
      consumesAction: tok.consumesAction,
      consumesIntTool: tok.consumesIntTool,
    }));
  }
  return [
    {
      entryId: entry.id,
      round: entry.round,
      skillKey: entry.skillKey,
      label: entry.skillName,
      kind: entry.consumesIntTool ? 'tool' : 'skill',
      cooldownSpec: entry.cooldownSpec,
      endedAtRound: entry.endedAtRound,
      consumesAction: entry.consumesAction,
      consumesIntTool: entry.consumesIntTool,
    },
  ];
}

function deriveCooldownsForCombatant(
  entries: readonly CombatLogEntry[],
  currentRound: number,
): DerivedActiveCooldown[] {
  const groups = new Map<string, EffectiveSkillUse[]>();

  for (const entry of entries) {
    for (const use of expandEntryUses(entry)) {
      if (use.cooldownSpec.kind === 'NONE') {
        continue;
      }
      const key = normalizeSkillKey(use.skillKey, use.label);
      if (!key) {
        continue;
      }
      const existing = groups.get(key);
      if (existing) {
        existing.push(use);
      } else {
        groups.set(key, [use]);
      }
    }
  }

  const activeCooldowns: DerivedActiveCooldown[] = [];

  for (const [skillKey, group] of groups.entries()) {
    // Pick the use from the highest round (breaking ties by latest log order).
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
        entryId: latest.entryId,
        ...(latest.tokenId ? { tokenId: latest.tokenId } : {}),
        skillKey,
        skillName: latest.label,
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

function deriveTrackedUsesForCombatant(
  entries: readonly CombatLogEntry[],
): DerivedTrackedUse[] {
  const groups = new Map<string, EffectiveSkillUse[]>();

  for (const entry of entries) {
    for (const use of expandEntryUses(entry)) {
      const shouldTrack =
        use.kind === 'passive' ||
        use.kind === 'tool' ||
        use.consumesIntTool ||
        use.cooldownSpec.kind === 'PER_COMBAT';
      if (!shouldTrack) {
        continue;
      }
      const key = normalizeSkillKey(use.skillKey, use.label);
      if (!key) {
        continue;
      }
      const existing = groups.get(key);
      if (existing) {
        existing.push(use);
      } else {
        groups.set(key, [use]);
      }
    }
  }

  const tracked: DerivedTrackedUse[] = [];
  for (const [key, group] of groups.entries()) {
    let latest = group[0]!;
    let maxUsesPerCombat: number | null = null;
    for (const item of group) {
      if (item.round >= latest.round) {
        latest = item;
      }
      if (item.cooldownSpec.kind === 'PER_COMBAT') {
        maxUsesPerCombat = item.cooldownSpec.maxUsesPerCombat ?? 1;
      }
    }
    const usesCount = group.length;
    tracked.push({
      key,
      label: latest.label,
      kind: latest.kind,
      usesCount,
      lastUsedRound: latest.round,
      maxUsesPerCombat,
      isExhausted: maxUsesPerCombat !== null && usesCount >= maxUsesPerCombat,
    });
  }

  return tracked;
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
    const chronologicalEntries = [...ownEntries].sort((a, b) => a.round - b.round);
    let currentVit = c.maxVit;
    let totalDamageTaken = 0;
    let totalHealingReceived = 0;
    let totalChSpent = 0;
    let extraChSpent = 0;
    let intToolUsesUsed = 0;
    let zeroOneChUsed = 0;
    let ncaUsed = 0;
    let hasFled = false;

    for (const entry of chronologicalEntries) {
      const heal = entry.healAmount ?? 0;
      totalDamageTaken += entry.damageTaken;
      totalHealingReceived += heal;
      currentVit = Math.min(c.maxVit, Math.max(0, currentVit - entry.damageTaken + heal));
      totalChSpent += entry.chCost;
      extraChSpent += entry.extraChCost;
      if (entry.consumesIntTool) {
        const tokenIntCount = entry.tokens
          ? entry.tokens.filter((t) => t.consumesIntTool).length
          : 0;
        intToolUsesUsed += Math.max(1, tokenIntCount);
      }
      if (entry.isFleeAction) {
        hasFled = true;
      }
      if (entry.round === session.round && entry.consumesNca) {
        ncaUsed += 1;
      }
      if (
        entry.round === session.round &&
        entry.consumesAction &&
        entry.chCost + entry.extraChCost <= 1
      ) {
        zeroOneChUsed += 1;
      }
    }

    const currentCh = Math.max(0, c.maxCh - totalChSpent);
    const extraChRemaining = Math.max(0, c.extraChMax - extraChSpent);
    const totalRemainingCh = currentCh + extraChRemaining;

    const status: CombatantStatus =
      currentVit === 0 ? 'defeated' : hasFled ? 'fled' : 'active';

    const opposingActiveAtRoundStart =
      c.team === 'attacker' ? activeDefendersAtRoundStart : activeAttackersAtRoundStart;
    const zeroOneChMax = computeZeroOneChMax(c, opposingActiveAtRoundStart);
    const zeroOneChRemaining = Math.max(0, zeroOneChMax - zeroOneChUsed);
    const ncaMax = MAX_NCA_PER_ROUND;
    const ncaRemaining = Math.max(0, ncaMax - ncaUsed);
    const intToolUsesRemaining = Math.max(0, c.intToolUsesMax - intToolUsesUsed);

    const activeCooldowns = deriveCooldownsForCombatant(ownEntries, session.round);
    const trackedUses = deriveTrackedUsesForCombatant(ownEntries);

    const isSaigoLowCh = totalRemainingCh > 0 && totalRemainingCh <= SAIGO_LOW_CH_THRESHOLD;
    const isSaigoZeroCh = c.maxCh > 0 && totalRemainingCh === 0;

    const derived: DerivedCombatantState = {
      ...c,
      currentVit,
      totalDamageTaken,
      totalHealingReceived,
      currentCh,
      totalChSpent,
      extraChRemaining,
      extraChSpent,
      status,
      zeroOneChMax,
      zeroOneChUsed,
      zeroOneChRemaining,
      ncaMax,
      ncaUsed,
      ncaRemaining,
      intToolUsesUsed,
      intToolUsesRemaining,
      activeCooldowns,
      trackedUses,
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

  const alreadyUsedThisRound = entries.some((entry) => {
    if (entry.combatantId !== derivedCombatant.id || entry.round !== currentRound) {
      return false;
    }
    if (entry.tokens && entry.tokens.length > 0) {
      return entry.tokens.some(
        (tok) =>
          tok.consumesAction &&
          normalizeSkillKey(tok.skillKey, tok.label) === targetKey,
      );
    }
    return (
      entry.consumesAction &&
      normalizeSkillKey(entry.skillKey, entry.skillName) === targetKey
    );
  });
  if (alreadyUsedThisRound) {
    return { code: 'ALREADY_USED_THIS_ROUND' };
  }

  return null;
}
