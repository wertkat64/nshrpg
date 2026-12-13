import { m, useI18n } from '../../i18n';
import { COMBAT_TEST_IDS } from '../constants/ui';
import type { DerivedCombatSnapshot } from '../types';

export interface CombatHeaderBarProps {
  readonly round: number;
  readonly snapshot: DerivedCombatSnapshot;
  readonly canUndo: boolean;
  readonly onPassTurn: () => void;
  readonly onUndo: () => void;
  readonly onReset: () => void;
}

export function CombatHeaderBar({
  round,
  snapshot,
  canUndo,
  onPassTurn,
  onUndo,
  onReset,
}: CombatHeaderBarProps) {
  useI18n();

  const activeCombatant = snapshot.combatantsById[snapshot.activeTurnCombatantId] ?? null;
  const hasActiveFighter = snapshot.combatants.some((c) => c.status === 'active');

  return (
    <header className="combat-hud" data-testid={COMBAT_TEST_IDS.headerBar}>
      <div className="combat-hud-row">
        <div className="combat-hud-badges">
          <span
            className="combat-badge combat-badge--round"
            data-testid={COMBAT_TEST_IDS.headerRoundBadge}
          >
            {m.combat_round_label({ round })}
          </span>

          {activeCombatant && (
            <span
              className="combat-badge combat-badge--turn"
              data-testid={COMBAT_TEST_IDS.headerActiveTurn}
            >
              {m.combat_turn_label({
                name: activeCombatant.name,
                vel: activeCombatant.baseVel,
              })}
            </span>
          )}

          {snapshot.isAtemporal && (
            <span
              className="combat-badge combat-badge--warn"
              data-testid={COMBAT_TEST_IDS.headerAtemporalBadge}
            >
              {m.combat_atemporal_badge()}
            </span>
          )}
        </div>

        <div className="combat-hud-controls">
          <button
            type="button"
            className="btn btn--primary btn--sm"
            data-testid={COMBAT_TEST_IDS.headerPassTurnBtn}
            disabled={!hasActiveFighter}
            onClick={onPassTurn}
          >
            {m.combat_pass_turn_btn()}
          </button>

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
              remaining: snapshot.teams.attacker.actionsRemaining,
              max: snapshot.teams.attacker.actionsMax,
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
              remaining: snapshot.teams.defender.actionsRemaining,
              max: snapshot.teams.defender.actionsMax,
            })}
          </span>
        </div>
      </div>
    </header>
  );
}
