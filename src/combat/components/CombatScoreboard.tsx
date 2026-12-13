import { m, useI18n } from '../../i18n';
import { COMBAT_TEST_IDS } from '../constants/ui';
import type { DerivedActiveCooldown, DerivedCombatantState } from '../types';

export interface CombatScoreboardProps {
  readonly combatants: readonly DerivedCombatantState[];
  readonly activeTurnCombatantId: string;
  readonly onEndSustainedCooldown: (entryId: string) => void;
}

function renderCooldownLabel(cd: DerivedActiveCooldown): string {
  if (cd.isSustainedActive) {
    return m.combat_cd_sustained({ used: cd.usedAtRound });
  }
  if (cd.isExhausted) {
    return m.combat_cd_exhausted({
      used: cd.usedAtRound,
      max: cd.spec.maxUsesPerCombat ?? 1,
    });
  }
  return m.combat_cd_available_in({
    used: cd.usedAtRound,
    avail: cd.availableAtRound ?? cd.usedAtRound,
  });
}

export function CombatScoreboard({
  combatants,
  activeTurnCombatantId,
  onEndSustainedCooldown,
}: CombatScoreboardProps) {
  useI18n();

  const attackers = combatants.filter((c) => c.team === 'attacker');
  const defenders = combatants.filter((c) => c.team === 'defender');

  const renderFighterCard = (c: DerivedCombatantState) => {
    const isActiveTurn = c.id === activeTurnCombatantId;
    const isInactive = c.status !== 'active';
    const vitPct = c.maxVit > 0 ? Math.max(0, Math.min(100, (c.currentVit / c.maxVit) * 100)) : 0;
    const chPct = c.maxCh > 0 ? Math.max(0, Math.min(100, (c.currentCh / c.maxCh) * 100)) : 0;

    return (
      <article
        key={c.id}
        className={`panel combat-score-card${isActiveTurn ? ' combat-score-card--active' : ''}${
          isInactive ? ' combat-score-card--inactive' : ''
        }`}
        data-testid={COMBAT_TEST_IDS.combatantCard(c.id)}
      >
        <div className="combat-score-top">
          <div className="combat-score-identity">
            <span className={`combat-team-dot combat-team-dot--${c.team}`} aria-hidden="true" />
            <strong className="combat-score-name">{c.name}</strong>
            <span
              className="combat-badge combat-badge--compact"
              data-testid={COMBAT_TEST_IDS.combatantVelText(c.id)}
            >
              {m.combat_vel_badge({ vel: c.baseVel })}
            </span>
          </div>

          <div className="combat-score-flags">
            {c.status === 'defeated' && (
              <span className="combat-badge combat-badge--error">
                {m.combat_status_defeated()}
              </span>
            )}
            {c.status === 'fled' && (
              <span className="combat-badge combat-badge--warn">{m.combat_status_fled()}</span>
            )}
            {c.status === 'active' && c.isSaigoZeroCh && (
              <span className="combat-badge combat-badge--error">
                {m.combat_saigo_zero_warning()}
              </span>
            )}
            {c.status === 'active' && !c.isSaigoZeroCh && c.isSaigoLowCh && (
              <span className="combat-badge combat-badge--warn">
                {m.combat_saigo_low_warning()}
              </span>
            )}
          </div>
        </div>

        <div className="combat-score-pools">
          <div className="combat-bar-block">
            <div className="combat-bar-label">
              <span>{m.combat_vit_label()}</span>
              <span>
                <strong data-testid={COMBAT_TEST_IDS.combatantVitText(c.id)}>
                  {c.currentVit} / {c.maxVit}
                </strong>
                {c.totalDamageTaken > 0 && (
                  <span className="combat-delta-dmg">
                    {' '}
                    {m.combat_damage_taken_label({ amount: c.totalDamageTaken })}
                  </span>
                )}
              </span>
            </div>
            <div className="combat-bar-track">
              <div className="combat-bar-fill combat-bar-fill--vit" style={{ width: `${vitPct}%` }} />
            </div>
          </div>

          <div className="combat-bar-block">
            <div className="combat-bar-label">
              <span>{m.combat_ch_label()}</span>
              <span>
                <strong data-testid={COMBAT_TEST_IDS.combatantChText(c.id)}>
                  {c.currentCh} / {c.maxCh}
                </strong>
                {c.extraChMax > 0 && (
                  <span
                    className="combat-extra-ch-tag"
                    data-testid={COMBAT_TEST_IDS.combatantExtraChText(c.id)}
                  >
                    {' · '}
                    {m.combat_extra_ch_label({
                      remaining: c.extraChRemaining,
                      max: c.extraChMax,
                    })}
                  </span>
                )}
              </span>
            </div>
            <div className="combat-bar-track">
              <div className="combat-bar-fill combat-bar-fill--ch" style={{ width: `${chPct}%` }} />
            </div>
          </div>
        </div>

        <div className="combat-score-quotas">
          <span
            className="combat-quota-chip"
            data-testid={COMBAT_TEST_IDS.combatantZeroOneChText(c.id)}
          >
            {m.combat_zero_one_ch_label({
              remaining: c.zeroOneChRemaining,
              max: c.zeroOneChMax,
            })}
          </span>
          <span
            className="combat-quota-chip"
            data-testid={COMBAT_TEST_IDS.combatantIntUsesText(c.id)}
          >
            {m.combat_int_tools_label({
              remaining: c.intToolUsesRemaining,
              max: c.intToolUsesMax,
            })}
          </span>
        </div>

        {c.activeCooldowns.length > 0 && (
          <div className="combat-score-cds">
            {c.activeCooldowns.map((cd) => (
              <div
                key={cd.entryId}
                className={`combat-cd-chip${
                  cd.isSustainedActive ? ' combat-cd-chip--sustained' : ''
                }`}
                data-testid={COMBAT_TEST_IDS.combatantCooldownBadge(c.id, cd.entryId)}
              >
                <span className="combat-cd-chip-text">
                  <strong>{cd.skillName}</strong> · {renderCooldownLabel(cd)}
                </span>
                {cd.isSustainedActive && (
                  <button
                    type="button"
                    className="btn btn--secondary btn--xs"
                    data-testid={COMBAT_TEST_IDS.combatantEndSustainedBtn(cd.entryId)}
                    onClick={() => onEndSustainedCooldown(cd.entryId)}
                  >
                    {m.combat_cd_end_sustained()}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </article>
    );
  };

  return (
    <section className="combat-scoreboard" data-testid={COMBAT_TEST_IDS.scoreboard}>
      <div className="combat-scoreboard-col">{attackers.map(renderFighterCard)}</div>
      <div className="combat-scoreboard-col">{defenders.map(renderFighterCard)}</div>
    </section>
  );
}
