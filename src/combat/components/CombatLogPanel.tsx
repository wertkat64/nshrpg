import { useMemo, useState } from 'react';
import { useCatalog } from '../../catalog';
import { m, useI18n } from '../../i18n';
import { COOLDOWN_PRESET_KEYS, COOLDOWN_PRESETS } from '../constants/rules';
import { COMBAT_TEST_IDS } from '../constants/ui';
import type { CombatLogEntryDraft } from '../engine/combatReducer';
import { formatCooldownSpecShort, specToPresetKey } from '../engine/cooldowns';
import { getSkillCooldownWarning } from '../engine/deriveCombatState';
import {
  ESSENTIAL_ACTIONS,
  inferFromEssentialAction,
  searchSkillSuggestions,
  type InferredSkillDefaults,
  type SkillSuggestionSource,
} from '../engine/skillInference';
import type {
  CombatLogEntry,
  CooldownPresetKey,
  DerivedCombatSnapshot,
  DerivedCombatantState,
} from '../types';

export interface CombatLogPanelProps {
  readonly currentRound: number;
  readonly entries: readonly CombatLogEntry[];
  readonly snapshot: DerivedCombatSnapshot;
  readonly onAddEntry: (entry: CombatLogEntryDraft) => void;
  readonly onUpdateEntry: (entryId: string, entry: CombatLogEntryDraft) => void;
  readonly onDeleteEntry: (entryId: string) => void;
}

interface InlineFormState {
  readonly mode: 'add' | 'edit';
  readonly editingEntryId: string | null;
  readonly combatantId: string;
  readonly round: number;
  readonly skillKey: string;
  readonly skillName: string;
  readonly chInput: string;
  readonly damageInput: string;
  readonly cooldownPresetKey: CooldownPresetKey;
  readonly consumesAction: boolean;
  readonly consumesIntTool: boolean;
  readonly isFleeAction: boolean;
  readonly useExtraCh: boolean;
  readonly priorExtraChCost: number;
}

function getPresetLabel(key: CooldownPresetKey): string {
  switch (key) {
    case 'NONE':
      return m.combat_cd_preset_none();
    case 'EVERY_2_ROUNDS':
      return m.combat_cd_preset_2r();
    case 'EVERY_3_ROUNDS':
      return m.combat_cd_preset_3r();
    case 'EVERY_4_ROUNDS':
      return m.combat_cd_preset_4r();
    case 'ONCE_PER_COMBAT':
      return m.combat_cd_preset_1xc();
    case 'TWICE_PER_COMBAT':
      return m.combat_cd_preset_2xc();
    case 'POST_EFFECT_2_ROUNDS':
      return m.combat_cd_preset_2r_post();
    case 'POST_EFFECT_3_ROUNDS':
      return m.combat_cd_preset_3r_post();
  }
}

function getSourceLabel(source: SkillSuggestionSource): string {
  switch (source) {
    case 'sheet':
      return m.combat_source_sheet();
    case 'essential':
      return m.combat_source_essential();
    case 'tool':
      return m.combat_source_tool();
    case 'glossary':
      return m.combat_source_glossary();
  }
}

function createEmptyFormState(
  combatant: DerivedCombatantState,
  round: number,
): InlineFormState {
  return {
    mode: 'add',
    editingEntryId: null,
    combatantId: combatant.id,
    round,
    skillKey: '',
    skillName: '',
    chInput: '0',
    damageInput: '0',
    cooldownPresetKey: 'NONE',
    consumesAction: true,
    consumesIntTool: false,
    isFleeAction: false,
    useExtraCh: combatant.extraChRemaining > 0,
    priorExtraChCost: 0,
  };
}

function createEditFormState(
  entry: CombatLogEntry,
  combatant: DerivedCombatantState | undefined,
): InlineFormState {
  const totalCh = entry.chCost + entry.extraChCost;
  const availableExtra = (combatant?.extraChRemaining ?? 0) + entry.extraChCost;
  return {
    mode: 'edit',
    editingEntryId: entry.id,
    combatantId: entry.combatantId,
    round: entry.round,
    skillKey: entry.skillKey,
    skillName: entry.skillName,
    chInput: String(totalCh),
    damageInput: String(entry.damageTaken),
    cooldownPresetKey: specToPresetKey(entry.cooldownSpec),
    consumesAction: entry.consumesAction,
    consumesIntTool: entry.consumesIntTool,
    isFleeAction: entry.isFleeAction,
    useExtraCh: entry.extraChCost > 0 || availableExtra > 0,
    priorExtraChCost: entry.extraChCost,
  };
}

export function CombatLogPanel({
  currentRound,
  entries,
  snapshot,
  onAddEntry,
  onUpdateEntry,
  onDeleteEntry,
}: CombatLogPanelProps) {
  const { locale } = useI18n();
  const [formState, setFormState] = useState<InlineFormState | null>(null);
  const [showSuggestions, setShowSuggestions] = useState(false);

  const catalogState = useCatalog(formState !== null);

  const selectedCombatant = useMemo(() => {
    if (!formState) return null;
    return (
      snapshot.combatantsById[formState.combatantId] ??
      snapshot.combatants[0] ??
      null
    );
  }, [formState, snapshot]);

  const suggestions = useMemo(() => {
    if (!formState || !selectedCombatant) return [];
    return searchSkillSuggestions({
      query: formState.skillName,
      combatant: selectedCombatant,
      catalogIndex: catalogState.index,
      locale,
      limit: 12,
    });
  }, [formState, selectedCombatant, catalogState.index, locale]);

  const warnings = useMemo(() => {
    if (!formState || !selectedCombatant) return [];
    const list: string[] = [];

    const cdWarn = getSkillCooldownWarning(
      selectedCombatant,
      formState.skillKey,
      formState.skillName,
      entries.filter((e) => e.id !== formState.editingEntryId),
      formState.round,
    );
    if (cdWarn) {
      if (cdWarn.code === 'SUSTAINED_ACTIVE') {
        list.push(m.combat_warn_sustained_active());
      } else if (cdWarn.code === 'EXHAUSTED') {
        list.push(m.combat_warn_exhausted());
      } else if (cdWarn.code === 'ON_COOLDOWN') {
        list.push(
          m.combat_warn_on_cooldown({
            avail: cdWarn.cooldown?.availableAtRound ?? formState.round,
          }),
        );
      } else if (cdWarn.code === 'ALREADY_USED_THIS_ROUND') {
        list.push(m.combat_warn_already_used_round({ round: formState.round }));
      }
    }

    const chNumber = Math.max(0, Number(formState.chInput) || 0);
    if (formState.mode === 'add' && formState.consumesAction) {
      if (snapshot.teams[selectedCombatant.team].actionsRemaining <= 0) {
        list.push(m.combat_warn_no_team_actions());
      }
      if (chNumber <= 1 && selectedCombatant.zeroOneChRemaining <= 0) {
        list.push(m.combat_warn_no_zero_one_ch());
      }
    }
    if (
      formState.mode === 'add' &&
      formState.consumesIntTool &&
      selectedCombatant.intToolUsesRemaining <= 0
    ) {
      list.push(m.combat_warn_no_int_uses());
    }

    return list;
  }, [formState, selectedCombatant, entries, snapshot.teams]);

  const roundGroups = useMemo(() => {
    const groups = new Map<number, CombatLogEntry[]>();
    for (const entry of entries) {
      const list = groups.get(entry.round);
      if (list) {
        list.push(entry);
      } else {
        groups.set(entry.round, [entry]);
      }
    }
    return [...groups.entries()].sort((a, b) => b[0] - a[0]);
  }, [entries]);

  const openAddForm = () => {
    const defaultFighter =
      snapshot.combatantsById[snapshot.activeTurnCombatantId] ??
      snapshot.combatants[0];
    if (!defaultFighter) return;
    setFormState(createEmptyFormState(defaultFighter, currentRound));
    setShowSuggestions(true);
  };

  const openEditForm = (entry: CombatLogEntry) => {
    const fighter = snapshot.combatantsById[entry.combatantId];
    setFormState(createEditFormState(entry, fighter));
    setShowSuggestions(false);
  };

  const applyDefaultsToForm = (defaults: InferredSkillDefaults) => {
    setFormState((prev) =>
      prev
        ? {
            ...prev,
            skillKey: defaults.skillKey,
            skillName: defaults.skillName,
            chInput: String(defaults.chCost),
            cooldownPresetKey: defaults.cooldownPresetKey,
            consumesAction: defaults.consumesAction,
            consumesIntTool: defaults.consumesIntTool,
            isFleeAction: defaults.isFleeAction,
          }
        : prev,
    );
    setShowSuggestions(false);
  };

  const handlePlayerSwitch = (combatantId: string) => {
    const nextCombatant = snapshot.combatantsById[combatantId];
    if (!nextCombatant) return;
    setFormState((prev) =>
      prev
        ? {
            ...prev,
            combatantId,
            useExtraCh: nextCombatant.extraChRemaining > 0,
          }
        : prev,
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formState || !selectedCombatant) return;
    const trimmedName = formState.skillName.trim();
    if (!trimmedName) return;

    const totalCh = Math.max(0, Math.round(Number(formState.chInput) || 0));
    const damageTaken = Math.max(0, Math.round(Number(formState.damageInput) || 0));

    const availableExtra =
      selectedCombatant.extraChRemaining +
      (formState.mode === 'edit' &&
      formState.editingEntryId &&
      entries.find((item) => item.id === formState.editingEntryId)?.combatantId ===
        selectedCombatant.id
        ? formState.priorExtraChCost
        : 0);

    const extraChCost =
      formState.useExtraCh && selectedCombatant.extraChMax > 0
        ? Math.min(totalCh, availableExtra)
        : 0;
    const chCost = Math.max(0, totalCh - extraChCost);

    const payload: CombatLogEntryDraft = {
      round: formState.round,
      combatantId: selectedCombatant.id,
      skillKey: formState.skillKey.trim() || trimmedName.toLowerCase().replace(/\s+/g, ' '),
      skillName: trimmedName,
      chCost,
      extraChCost,
      damageTaken,
      cooldownSpec: COOLDOWN_PRESETS[formState.cooldownPresetKey],
      consumesAction: formState.consumesAction,
      consumesIntTool: formState.consumesIntTool,
      isFleeAction: formState.isFleeAction,
    };

    if (formState.mode === 'edit' && formState.editingEntryId) {
      onUpdateEntry(formState.editingEntryId, payload);
    } else {
      onAddEntry(payload);
    }
    setFormState(null);
    setShowSuggestions(false);
  };

  const availableExtraForSelected = selectedCombatant
    ? selectedCombatant.extraChRemaining +
      (formState?.mode === 'edit' ? formState.priorExtraChCost : 0)
    : 0;

  return (
    <section className="panel combat-log-panel" data-testid={COMBAT_TEST_IDS.logPanel}>
      <div className="combat-log-head">
        <h3>{m.combat_log_heading({ count: entries.length })}</h3>
        <button
          type="button"
          className="btn btn--primary btn--sm"
          data-testid={COMBAT_TEST_IDS.logAddBtn}
          onClick={openAddForm}
        >
          {m.combat_log_add_btn()}
        </button>
      </div>

      {formState && selectedCombatant && (
        <form
          className="combat-inline-form"
          data-testid={COMBAT_TEST_IDS.logInlineForm}
          onSubmit={handleSubmit}
        >
          <div className="combat-form-top">
            <div className="combat-player-pills" role="group" aria-label={m.combat_form_player_label()}>
              {snapshot.combatants.map((c) => {
                const isSelected = c.id === selectedCombatant.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    className={`combat-player-pill${isSelected ? ' combat-player-pill--active' : ''}`}
                    data-testid={COMBAT_TEST_IDS.formPlayerPill(c.id)}
                    aria-pressed={isSelected}
                    onClick={() => handlePlayerSwitch(c.id)}
                  >
                    <span className={`combat-team-dot combat-team-dot--${c.team}`} aria-hidden="true" />
                    <span>{c.name}</span>
                  </button>
                );
              })}
            </div>

            <label className="combat-round-field">
              <span>{m.combat_form_round_label()}</span>
              <input
                type="number"
                min={1}
                max={currentRound}
                className="combat-input combat-input--round"
                data-testid={COMBAT_TEST_IDS.formRoundInput}
                value={formState.round}
                onChange={(e) =>
                  setFormState((prev) =>
                    prev
                      ? {
                          ...prev,
                          round: Math.max(1, Math.min(currentRound, Number(e.target.value) || 1)),
                        }
                      : prev,
                  )
                }
              />
            </label>
          </div>

          <div className="combat-skill-box">
            <label className="combat-field">
              <span>{m.combat_form_skill_label()}</span>
              <input
                type="text"
                className="combat-input"
                data-testid={COMBAT_TEST_IDS.formSkillInput}
                placeholder={m.combat_form_skill_placeholder()}
                value={formState.skillName}
                onFocus={() => setShowSuggestions(true)}
                onChange={(e) => {
                  const nextVal = e.target.value;
                  setFormState((prev) =>
                    prev
                      ? {
                          ...prev,
                          skillName: nextVal,
                          skillKey: nextVal.trim().toLowerCase().replace(/\s+/g, ' '),
                        }
                      : prev,
                  );
                  setShowSuggestions(true);
                }}
              />
            </label>

            <div className="combat-quick-chips">
              {ESSENTIAL_ACTIONS.map((preset) => {
                const defaults = inferFromEssentialAction(
                  preset,
                  locale,
                  selectedCombatant.isSaigoLowCh,
                );
                return (
                  <button
                    key={preset.key}
                    type="button"
                    className="combat-quick-chip"
                    data-testid={COMBAT_TEST_IDS.formQuickChip(preset.key)}
                    onClick={() => applyDefaultsToForm(defaults)}
                  >
                    {defaults.skillName}
                  </button>
                );
              })}
            </div>

            {showSuggestions && suggestions.length > 0 && (
              <div
                className="combat-suggestions"
                data-testid={COMBAT_TEST_IDS.formSuggestionList}
                role="listbox"
              >
                {suggestions.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    role="option"
                    aria-selected={false}
                    className="combat-suggestion-item"
                    data-testid={COMBAT_TEST_IDS.formSuggestionItem(item.key)}
                    onClick={() => applyDefaultsToForm(item.defaults)}
                  >
                    <span className="combat-suggestion-name">{item.label}</span>
                    <span className="combat-suggestion-meta">
                      <span className="combat-mini-tag">{getSourceLabel(item.source)}</span>
                      <span>{item.sublabel}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="combat-form-metrics">
            <label className="combat-field">
              <span>{m.combat_form_ch_label()}</span>
              <input
                type="number"
                min={0}
                className="combat-input"
                data-testid={COMBAT_TEST_IDS.formChInput}
                value={formState.chInput}
                onChange={(e) =>
                  setFormState((prev) => (prev ? { ...prev, chInput: e.target.value } : prev))
                }
              />
            </label>

            <label className="combat-field">
              <span>{m.combat_form_damage_label()}</span>
              <input
                type="number"
                min={0}
                className="combat-input"
                data-testid={COMBAT_TEST_IDS.formDamageInput}
                value={formState.damageInput}
                onChange={(e) =>
                  setFormState((prev) =>
                    prev ? { ...prev, damageInput: e.target.value } : prev,
                  )
                }
              />
            </label>

            <label className="combat-field combat-field--cd">
              <span>{m.combat_form_cd_label()}</span>
              <select
                className="combat-input"
                data-testid={COMBAT_TEST_IDS.formCdSelect}
                value={formState.cooldownPresetKey}
                onChange={(e) =>
                  setFormState((prev) =>
                    prev
                      ? { ...prev, cooldownPresetKey: e.target.value as CooldownPresetKey }
                      : prev,
                  )
                }
              >
                {COOLDOWN_PRESET_KEYS.map((key) => (
                  <option key={key} value={key}>
                    {getPresetLabel(key)}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="combat-form-toggles">
            <label className="combat-checkbox">
              <input
                type="checkbox"
                data-testid={COMBAT_TEST_IDS.formNoActionToggle}
                checked={!formState.consumesAction}
                onChange={(e) =>
                  setFormState((prev) =>
                    prev ? { ...prev, consumesAction: !e.target.checked } : prev,
                  )
                }
              />
              <span>{m.combat_form_no_action_toggle()}</span>
            </label>

            <label className="combat-checkbox">
              <input
                type="checkbox"
                data-testid={COMBAT_TEST_IDS.formIntToolToggle}
                checked={formState.consumesIntTool}
                onChange={(e) =>
                  setFormState((prev) =>
                    prev ? { ...prev, consumesIntTool: e.target.checked } : prev,
                  )
                }
              />
              <span>{m.combat_form_int_tool_toggle()}</span>
            </label>

            {selectedCombatant.extraChMax > 0 && (
              <label className="combat-checkbox">
                <input
                  type="checkbox"
                  data-testid={COMBAT_TEST_IDS.formExtraChToggle}
                  checked={formState.useExtraCh}
                  onChange={(e) =>
                    setFormState((prev) =>
                      prev ? { ...prev, useExtraCh: e.target.checked } : prev,
                    )
                  }
                />
                <span>
                  {m.combat_form_extra_ch_toggle({ remaining: availableExtraForSelected })}
                </span>
              </label>
            )}
          </div>

          {warnings.length > 0 && (
            <div className="combat-form-warnings" data-testid={COMBAT_TEST_IDS.formWarningBadge}>
              {warnings.map((w) => (
                <span key={w} className="combat-badge combat-badge--warn">
                  {w}
                </span>
              ))}
            </div>
          )}

          <div className="combat-form-actions">
            <button
              type="submit"
              className="btn btn--primary"
              data-testid={COMBAT_TEST_IDS.formSubmitBtn}
              disabled={formState.skillName.trim() === ''}
            >
              {formState.mode === 'edit'
                ? m.combat_form_submit_edit()
                : m.combat_form_submit_add()}
            </button>
            <button
              type="button"
              className="btn btn--secondary"
              data-testid={COMBAT_TEST_IDS.formCancelBtn}
              onClick={() => {
                setFormState(null);
                setShowSuggestions(false);
              }}
            >
              {m.combat_form_cancel()}
            </button>
          </div>
        </form>
      )}

      {entries.length === 0 ? (
        <p className="muted combat-log-empty">{m.combat_log_empty()}</p>
      ) : (
        <div className="combat-log-rounds">
          {roundGroups.map(([roundNum, groupEntries]) => (
            <div key={roundNum} className="combat-log-round-group">
              <h4 className="combat-log-round-title">
                {m.combat_log_round_group({ round: roundNum })}
              </h4>
              <ul className="combat-log-list">
                {groupEntries.map((entry) => {
                  const fighter = snapshot.combatantsById[entry.combatantId];
                  const cdShort =
                    entry.cooldownSpec.kind !== 'NONE'
                      ? formatCooldownSpecShort(entry.cooldownSpec)
                      : null;

                  return (
                    <li
                      key={entry.id}
                      className="combat-log-row"
                      data-testid={COMBAT_TEST_IDS.logEntry(entry.id)}
                    >
                      <div className="combat-log-row-main">
                        <span className="combat-log-round-tag">R{entry.round}</span>
                        {fighter && (
                          <span
                            className={`combat-team-dot combat-team-dot--${fighter.team}`}
                            aria-hidden="true"
                          />
                        )}
                        <strong className="combat-log-actor">
                          {fighter?.name ?? entry.combatantId}
                        </strong>
                        <span className="combat-log-skill">{entry.skillName}</span>
                      </div>

                      <div className="combat-log-row-meta">
                        {(entry.chCost > 0 || entry.extraChCost > 0) && (
                          <span className="combat-log-pill combat-log-pill--ch">
                            -{entry.chCost + entry.extraChCost} CH
                          </span>
                        )}
                        {entry.damageTaken > 0 && (
                          <span className="combat-log-pill combat-log-pill--dmg">
                            -{entry.damageTaken} VIT
                          </span>
                        )}
                        {cdShort && (
                          <span className="combat-log-pill combat-log-pill--cd">{cdShort}</span>
                        )}
                        {!entry.consumesAction && (
                          <span className="combat-log-pill">{m.combat_log_no_action_tag()}</span>
                        )}
                        {entry.consumesIntTool && (
                          <span className="combat-log-pill">{m.combat_log_int_tag()}</span>
                        )}
                        {entry.isFleeAction && (
                          <span className="combat-log-pill combat-log-pill--dmg">
                            {m.combat_log_flee_tag()}
                          </span>
                        )}

                        <div className="combat-log-row-actions">
                          <button
                            type="button"
                            className="combat-icon-btn"
                            aria-label={m.combat_log_edit_aria()}
                            data-testid={COMBAT_TEST_IDS.logEditBtn(entry.id)}
                            onClick={() => openEditForm(entry)}
                          >
                            ✎
                          </button>
                          <button
                            type="button"
                            className="combat-icon-btn combat-icon-btn--danger"
                            aria-label={m.combat_log_delete_aria()}
                            data-testid={COMBAT_TEST_IDS.logDeleteBtn(entry.id)}
                            onClick={() => onDeleteEntry(entry.id)}
                          >
                            ✕
                          </button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
