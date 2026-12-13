import { m, translateTerrainType, useI18n } from '../../i18n';
import { MAX_INACTIVE_ROUNDS_BEFORE_DRAW, TERRAIN_TYPES } from '../constants/rules';
import { COMBAT_TEST_IDS } from '../constants/ui';
import {
  computeEffectiveVel,
  computeIntangibleLimit,
  isAtemporalCombat,
} from '../engine/turnOrder';
import type { CombatSessionState, TerrainType } from '../types';

export interface CombatHeaderBarProps {
  readonly session: CombatSessionState;
  readonly canUndo: boolean;
  readonly onUndo: () => void;
  readonly onReset: () => void;
  readonly onFinishPrep: () => void;
  readonly onChangeTerrain: (terrain: TerrainType) => void;
}

export function CombatHeaderBar({
  session,
  canUndo,
  onUndo,
  onReset,
  onFinishPrep,
  onChangeTerrain,
}: CombatHeaderBarProps) {
  useI18n();

  const activeCombatantId = session.turnOrder[session.activeTurnIndex] ?? null;
  const activeCombatant =
    session.combatants.find((c) => c.id === activeCombatantId) ?? null;

  const atemporal = isAtemporalCombat(session.combatants);
  const intangibleMax = computeIntangibleLimit(session.combatants);

  return (
    <header className="combat-hud" data-testid={COMBAT_TEST_IDS.headerBar}>
      <div className="combat-hud-row">
        <div className="combat-hud-badges">
          <span
            className="combat-badge combat-badge--round"
            data-testid={COMBAT_TEST_IDS.headerRoundBadge}
          >
            {session.phase === 'prep'
              ? m.combat_round_prep()
              : m.combat_round_label({ round: session.round })}
          </span>

          {activeCombatant && session.phase === 'active' && (
            <span
              className="combat-badge combat-badge--turn"
              data-testid={COMBAT_TEST_IDS.headerActiveTurn}
            >
              {m.combat_turn_label({
                name: activeCombatant.name,
                vel: computeEffectiveVel(activeCombatant, session.terrain),
              })}
            </span>
          )}

          {atemporal && (
            <span
              className="combat-badge combat-badge--warn"
              data-testid={COMBAT_TEST_IDS.headerAtemporalBadge}
            >
              {m.combat_atemporal_badge()}
            </span>
          )}

          {session.consecutiveInactiveRounds > 0 && (
            <span
              className={`combat-badge ${
                session.consecutiveInactiveRounds >= MAX_INACTIVE_ROUNDS_BEFORE_DRAW
                  ? 'combat-badge--error'
                  : 'combat-badge--warn'
              }`}
            >
              {m.combat_inactive_warning({ count: session.consecutiveInactiveRounds })}
            </span>
          )}
        </div>

        <div className="combat-hud-controls">
          <select
            className="combat-input combat-input--compact"
            data-testid={COMBAT_TEST_IDS.headerTerrainBadge}
            aria-label={m.combat_setup_terrain_label()}
            value={session.terrain}
            onChange={(e) => onChangeTerrain(e.target.value as TerrainType)}
          >
            {TERRAIN_TYPES.map((t) => (
              <option key={t} value={t}>
                {translateTerrainType(t)}
              </option>
            ))}
          </select>

          {session.phase === 'prep' && (
            <button
              type="button"
              className="btn btn--primary btn--sm"
              data-testid={COMBAT_TEST_IDS.headerFinishPrepBtn}
              onClick={onFinishPrep}
            >
              {m.combat_finish_prep_btn()}
            </button>
          )}

          <button
            type="button"
            className="btn btn--secondary btn--sm"
            data-testid={COMBAT_TEST_IDS.headerUndoBtn}
            disabled={!canUndo}
            onClick={onUndo}
          >
            {m.combat_undo_btn()}
          </button>

          <button
            type="button"
            className="btn btn--secondary btn--sm"
            data-testid={COMBAT_TEST_IDS.headerResetBtn}
            onClick={onReset}
          >
            {m.combat_reset_btn()}
          </button>
        </div>
      </div>

      <div className="combat-hud-teams">
        <div
          className="combat-team-pill combat-team-pill--attacker"
          data-testid={COMBAT_TEST_IDS.headerAttackerActions}
        >
          <strong>{m.combat_team_attacker_short()}</strong>
          <span>
            {m.combat_actions_counter({
              remaining: session.teams.attacker.actionsRemaining,
              max: session.teams.attacker.actionsMax,
            })}
          </span>
          {session.teams.attacker.companionBonusRemaining > 0 && (
            <span className="combat-mini-tag">{m.combat_companion_bonus_badge()}</span>
          )}
          <span className="muted">
            {m.combat_intangible_counter({
              used: session.teams.attacker.intangibleUsedThisRound,
              max: intangibleMax,
            })}
          </span>
        </div>

        <div
          className="combat-team-pill combat-team-pill--defender"
          data-testid={COMBAT_TEST_IDS.headerDefenderActions}
        >
          <strong>{m.combat_team_defender_short()}</strong>
          <span>
            {m.combat_actions_counter({
              remaining: session.teams.defender.actionsRemaining,
              max: session.teams.defender.actionsMax,
            })}
          </span>
          {session.teams.defender.companionBonusRemaining > 0 && (
            <span className="combat-mini-tag">{m.combat_companion_bonus_badge()}</span>
          )}
          <span className="muted">
            {m.combat_intangible_counter({
              used: session.teams.defender.intangibleUsedThisRound,
              max: intangibleMax,
            })}
          </span>
        </div>
      </div>
    </header>
  );
}
