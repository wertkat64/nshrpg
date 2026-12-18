import { useState } from 'react';
import { m, useI18n } from '../../i18n';
import { COMBAT_TEST_IDS } from '../constants/ui';
import type {
  DerivedActiveCooldown,
  DerivedCombatantState,
  DerivedTrackedUse,
} from '../types';

export interface CombatScoreboardProps {
  readonly combatants: readonly DerivedCombatantState[];
  readonly activeTurnCombatantId: string;
  readonly onEndSustainedCooldown: (entryId: string, tokenId?: string) => void;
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

function renderTrackedUseMeta(item: DerivedTrackedUse): string {
  if (item.maxUsesPerCombat !== null) {
    return `R${item.lastUsedRound} · ${item.usesCount}/${item.maxUsesPerCombat}xC`;
  }
  return `R${item.lastUsedRound} · ${item.usesCount}x`;
}

export function CombatScoreboard({
  combatants,
  activeTurnCombatantId,
  onEndSustainedCooldown,
}: CombatScoreboardProps) {
  useI18n();
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(() => new Set());

  const toggleExpanded = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const attackers = combatants.filter((c) => c.team === 'attacker');
  const defenders = combatants.filter((c) => c.team === 'defender');

  const renderFighterCard = (c: DerivedCombatantState) => {
    const isActiveTurn = c.id === activeTurnCombatantId;
    const isInactive = c.status !== 'active';
    const isExpanded = expandedIds.has(c.id);
    const vitPct =
      c.maxVit > 0 ? Math.max(0, Math.min(100, (c.currentVit / c.maxVit) * 100)) : 0;
    const chPct =
      c.maxCh > 0 ? Math.max(0, Math.min(100, (c.currentCh / c.maxCh) * 100)) : 0;
    const trackedKeys = new Set<string>([
      ...c.activeCooldowns.map((cd) => cd.skillKey),
      ...c.trackedUses.map((t) => t.key),
    ]);
    const trackedCount = trackedKeys.size;

    return (
      <article
        key={c.id}
        className={`panel combat-score-card${isActiveTurn ? ' combat-score-card--active' : ''}${
          isInactive ? ' combat-score-card--inactive' : ''
        }${isExpanded ? ' combat-score-card--expanded' : ''}`}
        data-testid={COMBAT_TEST_IDS.combatantCard(c.id)}
      >
        <button
          type="button"
          className="combat-accordion-header"
          aria-expanded={isExpanded}
          data-testid={COMBAT_TEST_IDS.combatantAccordionToggle(c.id)}
          onClick={() => toggleExpanded(c.id)}
        >
          <span className="combat-score-identity">
            <span
              className={`combat-team-dot combat-team-dot--${c.team}`}
              aria-hidden="true"
            />
            <strong className="combat-score-name">{c.name}</strong>
            {c.status === 'defeated' && (
              <span className="combat-badge combat-badge--compact combat-badge--error">
                {m.combat_status_defeated()}
              </span>
            )}
            {c.status === 'fled' && (
              <span className="combat-badge combat-badge--compact combat-badge--warn">
                {m.combat_status_fled()}
              </span>
            )}
            {c.status === 'active' && c.isSaigoZeroCh && (
              <span className="combat-badge combat-badge--compact combat-badge--error">
                0 CH
              </span>
            )}
            {c.status === 'active' && !c.isSaigoZeroCh && c.isSaigoLowCh && (
              <span className="combat-badge combat-badge--compact combat-badge--warn">
                ≤20 CH
              </span>
            )}
          </span>

          <span className="combat-accordion-summary">
            <span
              className="combat-summary-stat combat-summary-stat--vit"
              data-testid={COMBAT_TEST_IDS.combatantSummaryVit(c.id)}
            >
              {m.combat_vit_label()} {c.currentVit}
            </span>
            <span
              className="combat-summary-stat combat-summary-stat--ch"
              data-testid={COMBAT_TEST_IDS.combatantSummaryCh(c.id)}
            >
              {m.combat_ch_label()} {c.currentCh}
              {c.extraChRemaining > 0 ? `+${c.extraChRemaining}` : ''}
            </span>
            {c.ncaUsed > 0 && (
              <span className="combat-badge combat-badge--compact combat-badge--nca">
                {m.combat_nca_short_used({ remaining: c.ncaRemaining, max: c.ncaMax })}
              </span>
            )}
            {trackedCount > 0 && (
              <span className="combat-summary-dot" title={m.combat_tracked_uses_heading()}>
                {trackedCount}
              </span>
            )}
            <span className="combat-accordion-chevron" aria-hidden="true">
              {isExpanded ? '▾' : '▸'}
            </span>
          </span>
        </button>

        {isExpanded && (
          <div
            className="combat-accordion-body"
            data-testid={COMBAT_TEST_IDS.combatantAccordionBody(c.id)}
          >
            {(c.isSaigoZeroCh || c.isSaigoLowCh) && c.status === 'active' && (
              <div className="combat-score-flags">
                {c.isSaigoZeroCh ? (
                  <span className="combat-badge combat-badge--error">
                    {m.combat_saigo_zero_warning()}
                  </span>
                ) : (
                  <span className="combat-badge combat-badge--warn">
                    {m.combat_saigo_low_warning()}
                  </span>
                )}
              </div>
            )}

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
                  <div
                    className="combat-bar-fill combat-bar-fill--vit"
                    style={{ width: `${vitPct}%` }}
                  />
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
                  <div
                    className="combat-bar-fill combat-bar-fill--ch"
                    style={{ width: `${chPct}%` }}
                  />
                </div>
              </div>
            </div>

            <div className="combat-score-quotas">
              <span
                className="combat-quota-chip"
                data-testid={COMBAT_TEST_IDS.combatantVelText(c.id)}
              >
                {m.combat_vel_badge({ vel: c.baseVel })}
              </span>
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
                className={`combat-quota-chip${
                  c.ncaRemaining === 0 ? ' combat-quota-chip--warn' : ''
                }`}
                data-testid={COMBAT_TEST_IDS.combatantNcaText(c.id)}
              >
                {m.combat_nca_quota_label({
                  remaining: c.ncaRemaining,
                  max: c.ncaMax,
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
                    key={`${cd.entryId}-${cd.tokenId ?? cd.skillKey}`}
                    className={`combat-cd-chip${
                      cd.isSustainedActive ? ' combat-cd-chip--sustained' : ''
                    }${cd.isExhausted ? ' combat-cd-chip--exhausted' : ''}`}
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
                        onClick={() => onEndSustainedCooldown(cd.entryId, cd.tokenId)}
                      >
                        {m.combat_cd_end_sustained()}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {c.trackedUses.length > 0 && (
              <div className="combat-tracked-block">
                <span className="combat-tracked-heading">
                  {m.combat_tracked_uses_heading()}
                </span>
                <div className="combat-tracked-list">
                  {c.trackedUses.map((item) => (
                    <span
                      key={item.key}
                      className={`combat-tracked-chip combat-tracked-chip--${item.kind}${
                        item.isExhausted ? ' combat-tracked-chip--exhausted' : ''
                      }`}
                      data-testid={COMBAT_TEST_IDS.combatantTrackedUseBadge(c.id, item.key)}
                    >
                      <strong>{item.label}</strong>
                      <span>{renderTrackedUseMeta(item)}</span>
                    </span>
                  ))}
                </div>
              </div>
            )}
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
