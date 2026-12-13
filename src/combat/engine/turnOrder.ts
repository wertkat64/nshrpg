import {
  ATEMPORAL_CH_RATIO_THRESHOLD,
  BASE_ZERO_ONE_CH_LIMIT,
  COMPANION_MAX_ACTIONS_GROUP,
  COMPANION_MAX_ACTIONS_SOLO,
  GROUP_COMBAT_TEAM_ACTIONS,
  INTANGIBLE_LIMIT_GROUP,
  INTANGIBLE_LIMIT_SOLO,
  LIMB_ONE_LEG_VEL_MULTIPLIER,
  ROUND_ONE_TEAM_ACTIONS,
  SOLO_COMBAT_TEAM_ACTIONS,
  SOLO_VS_MULTIPLE_BONUS_ZERO_ONE_CH,
  TERRAIN_MODIFIERS,
} from '../constants/rules';
import type { CombatantState, TeamId, TerrainType } from '../types';

export function countActiveByTeam(
  combatants: readonly CombatantState[],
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

export function isGroupCombat(combatants: readonly CombatantState[]): boolean {
  const activeAttackers = countActiveByTeam(combatants, 'attacker');
  const activeDefenders = countActiveByTeam(combatants, 'defender');
  return activeAttackers >= 2 || activeDefenders >= 2;
}

export function computeEffectiveVel(
  combatant: CombatantState,
  terrain: TerrainType,
): number {
  if (combatant.disabledLegs >= 2) {
    return 0;
  }
  let vel = combatant.baseVel - combatant.evasionVelLost;
  for (const status of combatant.statuses) {
    vel += status.velModifier;
  }
  if (combatant.position === 'GROUND') {
    vel += TERRAIN_MODIFIERS[terrain].groundedVelModifier;
  }
  vel = Math.max(0, vel);
  if (combatant.disabledLegs === 1) {
    vel = Math.floor(vel * LIMB_ONE_LEG_VEL_MULTIPLIER);
  }
  return Math.max(0, vel);
}

export function computeEffectivePer(combatant: CombatantState): number {
  let per = combatant.basePer;
  for (const status of combatant.statuses) {
    per += status.perModifier;
  }
  return Math.max(0, per);
}

export function computeEffectiveRef(combatant: CombatantState): number {
  let ref = combatant.baseRef;
  for (const status of combatant.statuses) {
    ref += status.refModifier;
  }
  return Math.max(0, ref);
}

/**
 * Rule 1.1 & 3.2 turn order hierarchy:
 * 0) Round 1 initiator override (if set)
 * 1) Effective VEL (descending)
 * 2) Passive turn priority flag
 * 3) Skill turn priority flag
 * 4) Attacker team before Defender team
 * 5) Join order (ascending)
 */
export function computeTurnOrder(
  combatants: readonly CombatantState[],
  round: number,
  firstTurnInitiatorId: string | null,
  terrain: TerrainType,
): string[] {
  const eligible = combatants.filter(
    (c) => c.status === 'active' && !(round > 1 && c.joinedAtRound === round),
  );

  const sorted = [...eligible].sort((a, b) => {
    if (round === 1 && firstTurnInitiatorId !== null) {
      if (a.id === firstTurnInitiatorId && b.id !== firstTurnInitiatorId) {
        return -1;
      }
      if (b.id === firstTurnInitiatorId && a.id !== firstTurnInitiatorId) {
        return 1;
      }
    }

    const velDiff = computeEffectiveVel(b, terrain) - computeEffectiveVel(a, terrain);
    if (velDiff !== 0) {
      return velDiff;
    }

    const passiveDiff = Number(b.turnPriorityPassive) - Number(a.turnPriorityPassive);
    if (passiveDiff !== 0) {
      return passiveDiff;
    }

    const skillDiff = Number(b.turnPrioritySkill) - Number(a.turnPrioritySkill);
    if (skillDiff !== 0) {
      return skillDiff;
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
 * Round 2+ is 5 if either team has >= 2 active combatants, else 3.
 */
export function computeTeamActionsMax(
  combatants: readonly CombatantState[],
  round: number,
): number {
  if (round <= 1) {
    return ROUND_ONE_TEAM_ACTIONS;
  }
  return isGroupCombat(combatants) ? GROUP_COMBAT_TEAM_ACTIONS : SOLO_COMBAT_TEAM_ACTIONS;
}

/**
 * Rule 2.5, 2.5.1, 2.5.2, 2.5.3:
 * Default 2 per round; 4 only if started solo vs >= 2 enemies and no ally joined mid-combat.
 */
export function computeZeroOneChMax(
  combatant: CombatantState,
  combatants: readonly CombatantState[],
): number {
  if (!combatant.startedSoloVsMultiple || combatant.hadAllyJoinMidCombat) {
    return BASE_ZERO_ONE_CH_LIMIT;
  }
  const opposingTeam: TeamId = combatant.team === 'attacker' ? 'defender' : 'attacker';
  const opposingActive = countActiveByTeam(combatants, opposingTeam);
  if (opposingActive >= 2) {
    return BASE_ZERO_ONE_CH_LIMIT + SOLO_VS_MULTIPLE_BONUS_ZERO_ONE_CH;
  }
  return BASE_ZERO_ONE_CH_LIMIT;
}

export function computeIntangibleLimit(combatants: readonly CombatantState[]): number {
  return isGroupCombat(combatants) ? INTANGIBLE_LIMIT_GROUP : INTANGIBLE_LIMIT_SOLO;
}

export function computeCompanionMaxActions(combatants: readonly CombatantState[]): number {
  return isGroupCombat(combatants) ? COMPANION_MAX_ACTIONS_GROUP : COMPANION_MAX_ACTIONS_SOLO;
}

/**
 * Rule 1.3 & 1.3.1:
 * Combate Atemporal triggers when any active combatant has < 25% maxCh,
 * ONLY when both teams have equal active headcounts (1v1 or 2v2).
 */
export function isAtemporalCombat(combatants: readonly CombatantState[]): boolean {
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
