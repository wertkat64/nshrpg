import { useState } from 'react';
import { m, useI18n } from '../../i18n';
import { SAIGO_LOW_CH_THRESHOLD } from '../constants/rules';
import { COMBAT_TEST_IDS } from '../constants/ui';
import { evaluateCooldownStatus } from '../engine/cooldowns';
import { computeEffectiveVel, computeZeroOneChMax } from '../engine/turnOrder';
import type {
  CombatantState,
  CombatPosition,
  CombatRoundRecord,
  TerrainType,
} from '../types';

export interface CombatantCardProps {
  readonly combatant: CombatantState;
  readonly allCombatants: readonly CombatantState[];
  readonly currentRound: number;
  readonly completedRounds: readonly CombatRoundRecord[];
  readonly terrain: TerrainType;
  readonly isActiveTurn: boolean;
  readonly defaultExpanded: boolean;
  readonly onOpenReaction: (combatantId: string) => void;
  readonly onUseTool: (combatantId: string, toolId: string) => void;
  readonly onEndSustainedCd: (combatantId: string, cdId: string) => void;
  readonly onUpdateField: (
    combatantId: string,
    patch: Partial<
      Pick<
        CombatantState,
        | 'position'
        | 'disabledArms'
        | 'disabledLegs'
        | 'barrierVit'
        | 'passiveDefense'
        | 'blockedChakra'
        | 'movementTilesRemaining'
      >
    >,
  ) => void;
}

export function CombatantCard({
  combatant,
  allCombatants,
  currentRound,
  completedRounds,
  terrain,
  isActiveTurn,
  defaultExpanded,
  onOpenReaction,
  onUseTool,
  onEndSustainedCd,
  onUpdateField,
}: CombatantCardProps) {
  useI18n();
  const [manualExpand, setManualExpand] = useState<boolean | null>(null);
  const [openDrawer, setOpenDrawer] = useState<'none' | 'tools' | 'states'>('none');

  const isExpanded = manualExpand ?? (isActiveTurn || defaultExpanded);
  const effectiveVel = computeEffectiveVel(combatant, terrain);
  const zeroOneMax = computeZeroOneChMax(combatant, allCombatants);
  const vitPct =
    combatant.maxVit > 0
      ? Math.max(0, Math.min(100, (combatant.currentVit / combatant.maxVit) * 100))
      : 0;
  const chPct =
    combatant.maxCh > 0
      ? Math.max(0, Math.min(100, (combatant.currentCh / combatant.maxCh) * 100))
      : 0;
  const totalChLeft = combatant.currentCh + combatant.extraChRemaining;

  const activeCooldowns = combatant.cooldowns.filter((cd) => {
    const ev = evaluateCooldownStatus(cd, currentRound, completedRounds);
    return !ev.isAvailable || ev.isSustainedActive || ev.isExhausted;
  });

  return (
    <article
      className={`panel combat-card combat-card--${combatant.team}${
        isActiveTurn ? ' combat-card--active-turn' : ''
      }${combatant.status !== 'active' ? ' combat-card--inactive' : ''}`}
      data-testid={COMBAT_TEST_IDS.combatantCard(combatant.id)}
    >
      <div className="combat-card-head">
        <button
          type="button"
          className="combat-card-toggle"
          data-testid={COMBAT_TEST_IDS.combatantExpandBtn(combatant.id)}
          aria-expanded={isExpanded}
          onClick={() => setManualExpand(!isExpanded)}
        >
          <span className="combat-card-title-row">
            <span className={`combat-team-dot combat-team-dot--${combatant.team}`} />
            <strong className="combat-card-name">{combatant.name}</strong>
            {combatant.status === 'defeated' && (
              <span className="combat-badge combat-badge--error">
                {m.combat_status_defeated()}
              </span>
            )}
            {combatant.status === 'fled' && (
              <span className="combat-badge combat-badge--warn">
                {m.combat_status_fled()}
              </span>
            )}
          </span>
          {!isExpanded && (
            <span className="combat-card-summary muted">
              VIT {combatant.currentVit}/{combatant.maxVit} · CH {combatant.currentCh}/
              {combatant.maxCh} · 0/1: {combatant.zeroOneChUsedThisRound}/{zeroOneMax} · CDs:{' '}
              {activeCooldowns.length}
            </span>
          )}
        </button>

        <button
          type="button"
          className="btn btn--secondary btn--sm"
          data-testid={COMBAT_TEST_IDS.combatantReactionBtn(combatant.id)}
          disabled={combatant.status !== 'active'}
          onClick={() => onOpenReaction(combatant.id)}
        >
          {m.combat_reaction_btn()}
        </button>
      </div>

      {isExpanded && (
        <div className="combat-card-body">
          {/* VIT & CH Bars */}
          <div className="combat-bars">
            <div className="combat-bar-block">
              <div className="combat-bar-label">
                <span>
                  {m.combat_vit_label()}:{' '}
                  <strong data-testid={COMBAT_TEST_IDS.combatantVitText(combatant.id)}>
                    {combatant.currentVit} / {combatant.maxVit}
                  </strong>
                </span>
                <span className="muted">
                  {m.combat_damage_taken_label({ amount: combatant.totalDamageTaken })}
                  {combatant.barrierVit > 0 &&
                    ` · ${m.combat_barrier_label({ amount: combatant.barrierVit })}`}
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
                <span>
                  {m.combat_ch_label()}:{' '}
                  <strong data-testid={COMBAT_TEST_IDS.combatantChText(combatant.id)}>
                    {combatant.currentCh} / {combatant.maxCh}
                  </strong>
                </span>
                <span className="muted">
                  {combatant.extraChMax > 0 &&
                    m.combat_extra_ch_label({
                      remaining: combatant.extraChRemaining,
                      max: combatant.extraChMax,
                    })}
                  {combatant.blockedChakra > 0 &&
                    ` · ${m.combat_blocked_ch_label({ amount: combatant.blockedChakra })}`}
                </span>
              </div>
              <div className="combat-bar-track">
                <div
                  className="combat-bar-fill combat-bar-fill--ch"
                  style={{ width: `${chPct}%` }}
                />
              </div>
              {totalChLeft === 0 ? (
                <span className="combat-badge combat-badge--error">
                  {m.combat_saigo_zero_warning()}
                </span>
              ) : totalChLeft <= SAIGO_LOW_CH_THRESHOLD ? (
                <span className="combat-badge combat-badge--warn">
                  {m.combat_saigo_low_warning()}
                </span>
              ) : null}
            </div>
          </div>

          {/* 4-cell mini counters */}
          <dl className="combat-mini-grid">
            <div className="combat-mini-cell">
              <dt>{m.combat_zero_one_ch_label()}</dt>
              <dd data-testid={COMBAT_TEST_IDS.combatantZeroOneChText(combatant.id)}>
                {combatant.zeroOneChUsedThisRound} / {zeroOneMax}
              </dd>
            </div>

            <div className="combat-mini-cell">
              <dt>{m.combat_vel_mov_label()}</dt>
              <dd data-testid={COMBAT_TEST_IDS.combatantVelText(combatant.id)}>
                <span>
                  {m.combat_vel_mov_value({
                    vel: effectiveVel,
                    tiles: combatant.movementTilesRemaining,
                  })}
                </span>
                <span className="combat-mov-steppers">
                  <button
                    type="button"
                    className="combat-step-btn"
                    aria-label={m.combat_mov_decrease_aria()}
                    onClick={() =>
                      onUpdateField(combatant.id, {
                        movementTilesRemaining: Math.max(
                          0,
                          combatant.movementTilesRemaining - 1,
                        ),
                      })
                    }
                  >
                    −
                  </button>
                  <button
                    type="button"
                    className="combat-step-btn"
                    aria-label={m.combat_mov_increase_aria()}
                    onClick={() =>
                      onUpdateField(combatant.id, {
                        movementTilesRemaining: combatant.movementTilesRemaining + 1,
                      })
                    }
                  >
                    +
                  </button>
                </span>
              </dd>
            </div>

            <div className="combat-mini-cell">
              <dt>{m.combat_int_tools_label()}</dt>
              <dd data-testid={COMBAT_TEST_IDS.combatantIntUsesText(combatant.id)}>
                {combatant.intToolUsesRemaining} / {combatant.intToolUsesMax}
              </dd>
            </div>

            <div className="combat-mini-cell">
              <dt>{m.combat_nca_label()}</dt>
              <dd>{combatant.ncaUsedThisTurn ? m.combat_nca_used() : m.combat_nca_avail()}</dd>
            </div>
          </dl>

          {/* Active Cooldowns Strip */}
          {combatant.cooldowns.length > 0 && (
            <div className="combat-cd-section">
              <span className="combat-section-label">{m.combat_cds_heading()}</span>
              <div className="combat-cd-list">
                {combatant.cooldowns.map((cd) => {
                  const ev = evaluateCooldownStatus(cd, currentRound, completedRounds);
                  const label = cd.variantLabel
                    ? `${cd.skillName} (${cd.variantLabel})`
                    : cd.skillName;
                  return (
                    <div
                      key={cd.id}
                      className={`combat-cd-pill ${
                        ev.isAvailable
                          ? 'combat-cd-pill--ready'
                          : ev.isSustainedActive
                            ? 'combat-cd-pill--sustained'
                            : 'combat-cd-pill--wait'
                      }`}
                      data-testid={COMBAT_TEST_IDS.combatantCooldownBadge(
                        combatant.id,
                        cd.id,
                      )}
                    >
                      <span>
                        <strong>{label}</strong> ·{' '}
                        {ev.isAvailable
                          ? m.combat_cd_ready()
                          : ev.isSustainedActive
                            ? m.combat_cd_sustained({ used: cd.usedAtRound })
                            : ev.isExhausted
                              ? m.combat_cd_exhausted({
                                  used: cd.usedAtRound,
                                  max: cd.spec.maxUsesPerCombat ?? 1,
                                })
                              : m.combat_cd_available_in({
                                  used: cd.usedAtRound,
                                  avail: ev.availableAtRound ?? currentRound + 1,
                                  rem: ev.roundsRemaining,
                                })}
                      </span>
                      {ev.isSustainedActive && (
                        <button
                          type="button"
                          className="btn btn--secondary btn--sm"
                          data-testid={COMBAT_TEST_IDS.combatantEndSustainedBtn(
                            combatant.id,
                            cd.id,
                          )}
                          onClick={() => onEndSustainedCd(combatant.id, cd.id)}
                        >
                          {m.combat_cd_end_sustained()}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Quick Drawers (Tools & States) */}
          <div className="combat-drawer-tabs">
            <button
              type="button"
              className={`btn btn--secondary btn--sm${
                openDrawer === 'tools' ? ' btn--active-drawer' : ''
              }`}
              onClick={() => setOpenDrawer(openDrawer === 'tools' ? 'none' : 'tools')}
            >
              {m.combat_tools_heading()} ({combatant.intToolUsesRemaining}/
              {combatant.intToolUsesMax})
            </button>
            <button
              type="button"
              className={`btn btn--secondary btn--sm${
                openDrawer === 'states' ? ' btn--active-drawer' : ''
              }`}
              onClick={() => setOpenDrawer(openDrawer === 'states' ? 'none' : 'states')}
            >
              {m.combat_states_heading()}
            </button>
          </div>

          {openDrawer === 'tools' && (
            <div className="combat-tools-grid">
              {combatant.tools.map((tool) => {
                const intDepleted =
                  tool.consumesIntPool && combatant.intToolUsesRemaining <= 0;
                const usesDepleted =
                  tool.usesRemaining !== null && tool.usesRemaining <= 0;
                const disabled =
                  combatant.status !== 'active' || intDepleted || usesDepleted;
                return (
                  <div key={tool.id} className="combat-tool-row">
                    <div className="combat-tool-info">
                      <strong>{tool.name}</strong>
                      <span className="muted">
                        {tool.chakraCost > 0 ? `${tool.chakraCost} CH ` : '0 CH '}
                        {!tool.consumesAction ? '[NCA] ' : ''}
                        {tool.consumesIntPool ? `[${m.combat_tool_int_tag()}] ` : ''}
                        {tool.maxUses !== null &&
                          tool.usesRemaining !== null &&
                          m.combat_tool_uses_left({
                            remaining: tool.usesRemaining,
                            max: tool.maxUses,
                          })}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn btn--secondary btn--sm"
                      data-testid={COMBAT_TEST_IDS.combatantToolUseBtn(
                        combatant.id,
                        tool.id,
                      )}
                      disabled={disabled}
                      onClick={() => onUseTool(combatant.id, tool.id)}
                    >
                      {m.combat_tool_use_btn()}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {openDrawer === 'states' && (
            <div className="combat-states-drawer">
              <div className="combat-states-row">
                {(['GROUND', 'ELEVATED', 'FLYING'] as readonly CombatPosition[]).map(
                  (pos) => (
                    <button
                      key={pos}
                      type="button"
                      className={`btn btn--sm ${
                        combatant.position === pos ? 'btn--primary' : 'btn--secondary'
                      }`}
                      onClick={() => onUpdateField(combatant.id, { position: pos })}
                    >
                      {pos === 'GROUND'
                        ? m.combat_position_ground()
                        : pos === 'ELEVATED'
                          ? m.combat_position_elevated()
                          : m.combat_position_flying()}
                    </button>
                  ),
                )}
              </div>

              <div className="combat-setup-grid">
                <label className="combat-field">
                  <span>{m.combat_arms_label()}</span>
                  <select
                    className="combat-input"
                    value={combatant.disabledArms}
                    onChange={(e) =>
                      onUpdateField(combatant.id, {
                        disabledArms: Number(e.target.value) as 0 | 1 | 2,
                      })
                    }
                  >
                    <option value={0}>0</option>
                    <option value={1}>1 (+50% CH)</option>
                    <option value={2}>2 (+100% CH)</option>
                  </select>
                </label>

                <label className="combat-field">
                  <span>{m.combat_legs_label()}</span>
                  <select
                    className="combat-input"
                    value={combatant.disabledLegs}
                    onChange={(e) =>
                      onUpdateField(combatant.id, {
                        disabledLegs: Number(e.target.value) as 0 | 1 | 2,
                      })
                    }
                  >
                    <option value={0}>0</option>
                    <option value={1}>1 (50% VEL)</option>
                    <option value={2}>2 (0 VEL)</option>
                  </select>
                </label>

                <label className="combat-field">
                  <span>{m.combat_blocked_ch_input()}</span>
                  <input
                    type="number"
                    min={0}
                    className="combat-input"
                    value={combatant.blockedChakra}
                    onChange={(e) =>
                      onUpdateField(combatant.id, {
                        blockedChakra: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                  />
                </label>

                <label className="combat-field">
                  <span>{m.combat_barrier_input()}</span>
                  <input
                    type="number"
                    min={0}
                    className="combat-input"
                    value={combatant.barrierVit}
                    onChange={(e) =>
                      onUpdateField(combatant.id, {
                        barrierVit: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                  />
                </label>

                <label className="combat-field">
                  <span>{m.combat_passive_def_input()}</span>
                  <input
                    type="number"
                    min={0}
                    className="combat-input"
                    value={combatant.passiveDefense}
                    onChange={(e) =>
                      onUpdateField(combatant.id, {
                        passiveDefense: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                  />
                </label>
              </div>
            </div>
          )}
        </div>
      )}
    </article>
  );
}
