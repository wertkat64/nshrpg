import {
  ATEMPORAL_CH_RATIO_THRESHOLD,
  BASE_ZERO_ONE_CH_LIMIT,
  GROUP_COMBAT_TEAM_ACTIONS,
  ROUND_ONE_TEAM_ACTIONS,
  SOLO_COMBAT_TEAM_ACTIONS,
  SOLO_VS_MULTIPLE_BONUS_ZERO_ONE_CH,
} from '../constants/rules';
import type { CombatantRosterEntry, DerivedCombatantState, TeamId } from '../types';

export function countActiveByTeam(
  combatants: readonly DerivedCombatantState[],
  team: TeamId,
): number {
  let count = 0;
  for (const c of combatants) {
    if (c.team === team && c.status === 'active') {
      count += 1;
    }
  }
  return count;
}

/**
 * Rule 1.1 & 3.2 turn order hierarchy:
 * 0) Round 1 initiator override (if set)
 * 1) VEL (descending)
 * 2) Attacker team before Defender team
 * 3) Join order (ascending)
 */
export function computeTurnOrder(
  combatants: readonly (CombatantRosterEntry | DerivedCombatantState)[],
  round: number,
  firstTurnInitiatorId: string | null,
): string[] {
  const eligible = combatants.filter((c) => !('status' in c) || c.status === 'active');

  const sorted = [...eligible].sort((a, b) => {
    if (round === 1 && firstTurnInitiatorId !== null) {
      if (a.id === firstTurnInitiatorId && b.id !== firstTurnInitiatorId) {
        return -1;
      }
      if (b.id === firstTurnInitiatorId && a.id !== firstTurnInitiatorId) {
        return 1;
      }
    }

    const velDiff = b.baseVel - a.baseVel;
    if (velDiff !== 0) {
      return velDiff;
    }

    if (a.team !== b.team) {
      return a.team === 'attacker' ? -1 : 1;
    }

    return a.joinOrder - b.joinOrder;
  });

  return sorted.map((c) => c.id);
}

/**
 * Rule 2.1, 2.2, 2.2.1, 2.2.2:
 * Round 1 is always 3 actions per team.
 * Round 2+ is 5 if either team had >= 2 active combatants at round start, else 3.
 */
export function computeTeamActionsMax(
  activeAttackersAtRoundStart: number,
  activeDefendersAtRoundStart: number,
  round: number,
): number {
  if (round <= 1) {
    return ROUND_ONE_TEAM_ACTIONS;
  }
  return activeAttackersAtRoundStart >= 2 || activeDefendersAtRoundStart >= 2
    ? GROUP_COMBAT_TEAM_ACTIONS
    : SOLO_COMBAT_TEAM_ACTIONS;
}

/**
 * Rule 2.5 & 2.5.2:
 * Default 2 per round; 4 only if started solo vs >= 2 enemies and opposing team still has >= 2 active.
 */
export function computeZeroOneChMax(
  combatant: CombatantRosterEntry,
  opposingActiveAtRoundStart: number,
): number {
  if (combatant.startedSoloVsMultiple && opposingActiveAtRoundStart >= 2) {
    return BASE_ZERO_ONE_CH_LIMIT + SOLO_VS_MULTIPLE_BONUS_ZERO_ONE_CH;
  }
  return BASE_ZERO_ONE_CH_LIMIT;
}

/**
 * Rule 1.3 & 1.3.1:
 * Combate Atemporal triggers when any active combatant has < 25% maxCh,
 * ONLY when both teams have equal active headcounts (1v1 or 2v2).
 */
export function isAtemporalCombat(combatants: readonly DerivedCombatantState[]): boolean {
  const activeAttackers = countActiveByTeam(combatants, 'attacker');
  const activeDefenders = countActiveByTeam(combatants, 'defender');
  if (activeAttackers === 0 || activeAttackers !== activeDefenders) {
    return false;
  }
  return combatants.some(
    (c) =>
      c.status === 'active' &&
      c.maxCh > 0 &&
      c.currentCh < c.maxCh * ATEMPORAL_CH_RATIO_THRESHOLD,
  );
}
