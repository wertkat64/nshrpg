import { useEffect, useMemo, useState } from 'react';
import {
  m,
  translateDamageNature,
  translateElementType,
  useI18n,
} from '../../i18n';
import { ELEMENT_TYPES } from '../constants/rules';
import { COMBAT_TEST_IDS } from '../constants/ui';
import { calculateClashAndDamage } from '../engine/damage';
import { computeEffectivePer, computeEffectiveRef } from '../engine/turnOrder';
import type {
  CombatAngleCoverage,
  CombatantState,
  CombatDefenseMode,
  DamageNature,
  ElementType,
  TerrainType,
} from '../types';

export interface DamageLoggerPayload {
  readonly targetId: string;
  readonly mode: 'DAMAGE' | 'HEAL';
  readonly amount: number;
  readonly isUnhealable: boolean;
  readonly sourceName: string;
}

export interface DamageLoggerSheetProps {
  readonly isOpen: boolean;
  readonly initialTargetId: string;
  readonly combatants: readonly CombatantState[];
  readonly terrain: TerrainType;
  readonly onClose: () => void;
  readonly onSubmit: (payload: DamageLoggerPayload) => void;
}

const DAMAGE_NATURES: readonly DamageNature[] = [
  'TANGIBLE',
  'INTERNAL',
  'INTANGIBLE',
  'MENTAL',
  'INDIRECT',
];

export function DamageLoggerSheet({
  isOpen,
  initialTargetId,
  combatants,
  terrain,
  onClose,
  onSubmit,
}: DamageLoggerSheetProps) {
  useI18n();

  const [targetId, setTargetId] = useState(initialTargetId);
  const [mode, setMode] = useState<'DAMAGE' | 'HEAL'>('DAMAGE');
  const [amount, setAmount] = useState(0);
  const [isUnhealable, setIsUnhealable] = useState(false);
  const [sourceName, setSourceName] = useState('');

  const [showAssistant, setShowAssistant] = useState(false);
  const [rawAttackDamage, setRawAttackDamage] = useState(500);
  const [attackElement, setAttackElement] = useState<ElementType>('NONE');
  const [attackNature, setAttackNature] = useState<DamageNature>('TANGIBLE');
  const [defenseMode, setDefenseMode] = useState<CombatDefenseMode>('BLOCK_DEFENSE');
  const [rawDefenseValue, setRawDefenseValue] = useState(0);
  const [defenseElement, setDefenseElement] = useState<ElementType>('NONE');
  const [angleCoverage, setAngleCoverage] = useState<CombatAngleCoverage>('COVERED');
  const [reqPerRef, setReqPerRef] = useState(3);
  const [isPiercing, setIsPiercing] = useState(false);
  const [ignoreDefPct, setIgnoreDefPct] = useState(0);
  const [reduceDefPct, setReduceDefPct] = useState(0);

  const target =
    combatants.find((c) => c.id === targetId) ??
    combatants.find((c) => c.id === initialTargetId) ??
    combatants[0];

  const defenderPerOrRef = target
    ? Math.max(computeEffectivePer(target), computeEffectiveRef(target))
    : 3;

  const breakdown = useMemo(() => {
    if (!target) return null;
    return calculateClashAndDamage({
      rawAttackDamage,
      attackNature,
      attackElement,
      attackPerOrRefRequired: reqPerRef,
      isAoE: false,
      isPiercing,
      reduceDefensePercent: reduceDefPct,
      ignoreDefensePercent: ignoreDefPct,
      defenseMode,
      rawDefenseValue,
      defenseElement,
      persistentFieldDefense: 0,
      defenderPerOrRef,
      angleCoverage,
      terrain,
      targetIsGrounded: target.position === 'GROUND',
      targetBarrierVit: target.barrierVit,
      targetPassiveDefense: target.passiveDefense,
      targetResPercent: target.resPercent,
      targetCurrentVitBeforeHit: target.currentVit,
      targetMaxVit: target.maxVit,
      targetHasCounterSkill: defenseMode === 'COUNTERATTACK',
      counterAttackDamage: rawDefenseValue,
    });
  }, [
    target,
    rawAttackDamage,
    attackNature,
    attackElement,
    reqPerRef,
    isPiercing,
    reduceDefPct,
    ignoreDefPct,
    defenseMode,
    rawDefenseValue,
    defenseElement,
    defenderPerOrRef,
    angleCoverage,
    terrain,
  ]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !target) {
    return null;
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmit({
      targetId: target.id,
      mode,
      amount: Math.max(0, amount),
      isUnhealable: mode === 'DAMAGE' && isUnhealable,
      sourceName: sourceName.trim(),
    });
    onClose();
  };

  return (
    <div
      className="combat-modal-backdrop"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="panel combat-modal" data-testid={COMBAT_TEST_IDS.damageModal}>
        <div className="combat-modal-head">
          <h3>{m.combat_damage_modal_title()}</h3>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            data-testid={COMBAT_TEST_IDS.damageModalCloseBtn}
            onClick={onClose}
          >
            {m.combat_action_close_btn()}
          </button>
        </div>

        <form className="combat-modal-form" onSubmit={handleSubmit}>
          <label className="combat-field">
            <span>{m.combat_damage_target_label()}</span>
            <select
              className="combat-input"
              data-testid={COMBAT_TEST_IDS.damageTargetSelect}
              value={target.id}
              onChange={(e) => setTargetId(e.target.value)}
            >
              {combatants.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.currentVit}/{c.maxVit} VIT)
                </option>
              ))}
            </select>
          </label>

          <div className="combat-source-tabs">
            <button
              type="button"
              className={`tab-btn${mode === 'DAMAGE' ? ' tab-btn--active' : ''}`}
              data-testid={COMBAT_TEST_IDS.damageModeDamageBtn}
              onClick={() => setMode('DAMAGE')}
            >
              {m.combat_damage_mode_dmg()}
            </button>
            <button
              type="button"
              className={`tab-btn${mode === 'HEAL' ? ' tab-btn--active' : ''}`}
              data-testid={COMBAT_TEST_IDS.damageModeHealBtn}
              onClick={() => setMode('HEAL')}
            >
              {m.combat_damage_mode_heal()}
            </button>
          </div>

          <div className="combat-setup-grid">
            <label className="combat-field">
              <span>{m.combat_damage_amount_label()}</span>
              <input
                type="number"
                min={0}
                className="combat-input"
                data-testid={COMBAT_TEST_IDS.damageAmountInput}
                value={amount}
                onChange={(e) => setAmount(Math.max(0, Number(e.target.value) || 0))}
              />
            </label>

            <label className="combat-field">
              <span>{m.combat_damage_source_label()}</span>
              <input
                type="text"
                className="combat-input"
                value={sourceName}
                onChange={(e) => setSourceName(e.target.value)}
              />
            </label>
          </div>

          {mode === 'DAMAGE' && (
            <>
              <label className="combat-checkbox">
                <input
                  type="checkbox"
                  checked={isUnhealable}
                  onChange={(e) => setIsUnhealable(e.target.checked)}
                />
                <span>{m.combat_damage_unhealable()}</span>
              </label>

              <button
                type="button"
                className="btn btn--secondary btn--sm"
                data-testid={COMBAT_TEST_IDS.damageAssistantToggle}
                aria-expanded={showAssistant}
                onClick={() => setShowAssistant(!showAssistant)}
              >
                {m.combat_damage_assistant_toggle()}
              </button>

              {showAssistant && breakdown && (
                <div className="combat-assistant-box">
                  <div className="combat-setup-grid">
                    <label className="combat-field">
                      <span>{m.combat_assistant_atk_label()}</span>
                      <input
                        type="number"
                        min={0}
                        className="combat-input"
                        data-testid={COMBAT_TEST_IDS.damageAssistantAttackInput}
                        value={rawAttackDamage}
                        onChange={(e) =>
                          setRawAttackDamage(Math.max(0, Number(e.target.value) || 0))
                        }
                      />
                    </label>

                    <label className="combat-field">
                      <span>{m.combat_assistant_atk_elem()}</span>
                      <select
                        className="combat-input"
                        data-testid={COMBAT_TEST_IDS.damageAssistantAttackElemSelect}
                        value={attackElement}
                        onChange={(e) => setAttackElement(e.target.value as ElementType)}
                      >
                        {ELEMENT_TYPES.map((el) => (
                          <option key={el} value={el}>
                            {translateElementType(el)}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="combat-field">
                      <span>{m.combat_assistant_nature()}</span>
                      <select
                        className="combat-input"
                        value={attackNature}
                        onChange={(e) => setAttackNature(e.target.value as DamageNature)}
                      >
                        {DAMAGE_NATURES.map((n) => (
                          <option key={n} value={n}>
                            {translateDamageNature(n)}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="combat-field">
                      <span>{m.combat_assistant_def_mode()}</span>
                      <select
                        className="combat-input"
                        data-testid={COMBAT_TEST_IDS.damageAssistantDefModeSelect}
                        value={defenseMode}
                        onChange={(e) =>
                          setDefenseMode(e.target.value as CombatDefenseMode)
                        }
                      >
                        <option value="NONE">{m.combat_assistant_def_none()}</option>
                        <option value="BLOCK_DEFENSE">{m.combat_assistant_def_block()}</option>
                        <option value="EVASION">{m.combat_assistant_def_evade()}</option>
                        <option value="COUNTERATTACK">
                          {m.combat_assistant_def_counter()}
                        </option>
                      </select>
                    </label>

                    <label className="combat-field">
                      <span>{m.combat_assistant_def_val()}</span>
                      <input
                        type="number"
                        min={0}
                        className="combat-input"
                        data-testid={COMBAT_TEST_IDS.damageAssistantDefValueInput}
                        value={rawDefenseValue}
                        onChange={(e) =>
                          setRawDefenseValue(Math.max(0, Number(e.target.value) || 0))
                        }
                      />
                    </label>

                    <label className="combat-field">
                      <span>{m.combat_assistant_def_elem()}</span>
                      <select
                        className="combat-input"
                        data-testid={COMBAT_TEST_IDS.damageAssistantDefElemSelect}
                        value={defenseElement}
                        onChange={(e) => setDefenseElement(e.target.value as ElementType)}
                      >
                        {ELEMENT_TYPES.map((el) => (
                          <option key={el} value={el}>
                            {translateElementType(el)}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="combat-field">
                      <span>{m.combat_assistant_angle()}</span>
                      <select
                        className="combat-input"
                        value={angleCoverage}
                        onChange={(e) =>
                          setAngleCoverage(e.target.value as CombatAngleCoverage)
                        }
                      >
                        <option value="COVERED">{m.combat_assistant_angle_covered()}</option>
                        <option value="UNCOVERED">
                          {m.combat_assistant_angle_uncovered()}
                        </option>
                      </select>
                    </label>

                    <label className="combat-field">
                      <span>{m.combat_assistant_req_per_ref()}</span>
                      <input
                        type="number"
                        min={0}
                        className="combat-input"
                        value={reqPerRef}
                        onChange={(e) =>
                          setReqPerRef(Math.max(0, Number(e.target.value) || 0))
                        }
                      />
                    </label>

                    <label className="combat-field">
                      <span>{m.combat_assistant_ignore_pct()}</span>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        className="combat-input"
                        value={ignoreDefPct}
                        onChange={(e) =>
                          setIgnoreDefPct(
                            Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                          )
                        }
                      />
                    </label>

                    <label className="combat-field">
                      <span>{m.combat_assistant_reduce_pct()}</span>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        className="combat-input"
                        value={reduceDefPct}
                        onChange={(e) =>
                          setReduceDefPct(
                            Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                          )
                        }
                      />
                    </label>
                  </div>

                  <label className="combat-checkbox">
                    <input
                      type="checkbox"
                      checked={isPiercing}
                      onChange={(e) => setIsPiercing(e.target.checked)}
                    />
                    <span>{m.combat_assistant_pierce()}</span>
                  </label>

                  <p className="combat-assistant-preview">
                    {m.combat_assistant_preview({
                      final: breakdown.finalHpDamage,
                      res: breakdown.resAbsorbed,
                      barrier: breakdown.barrierAbsorbed,
                      passive: breakdown.passiveDefenseAbsorbed,
                    })}
                  </p>

                  <button
                    type="button"
                    className="btn btn--secondary btn--sm"
                    data-testid={COMBAT_TEST_IDS.damageAssistantApplyBtn}
                    onClick={() => {
                      setAmount(breakdown.finalHpDamage);
                      if (attackNature === 'MENTAL') {
                        setIsUnhealable(true);
                      }
                    }}
                  >
                    {m.combat_assistant_apply_btn()}
                  </button>
                </div>
              )}
            </>
          )}

          <button
            type="submit"
            className="btn btn--primary combat-submit-btn"
            data-testid={COMBAT_TEST_IDS.damageSubmitBtn}
          >
            {m.combat_damage_submit_btn()}
          </button>
        </form>
      </div>
    </div>
  );
}
