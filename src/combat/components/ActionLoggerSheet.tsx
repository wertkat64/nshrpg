import { useEffect, useMemo, useState } from 'react';
import {
  normalizeSearchText,
  useCatalog,
  type CatalogTechnique,
} from '../../catalog';
import { m, useI18n } from '../../i18n';
import {
  evaluateTechniqueFormula,
  isCatalogTechniqueRef,
  type CharacterTechnique,
} from '../../rules';
import {
  COOLDOWN_PRESETS,
  EVASION_COMMAND_ID,
  EXEMPT_NCA_COMMAND_IDS,
} from '../constants/rules';
import { COMBAT_TEST_IDS } from '../constants/ui';
import {
  evaluateCooldownStatus,
  extractCatalogCooldownPresets,
} from '../engine/cooldowns';
import type {
  CombatantState,
  CombatResolutionMode,
  CombatRoundRecord,
  CooldownSpec,
} from '../types';

export type ActionSourceTab = 'sheet' | 'commands' | 'glossary' | 'manual';

export interface LogSkillPayload {
  readonly actorId: string;
  readonly targetId: string | null;
  readonly skillKey: string;
  readonly skillName: string;
  readonly variantLabel: string;
  readonly baseChakraCost: number;
  readonly requiresSeals: boolean;
  readonly actionsCost: number;
  readonly isNca: boolean;
  readonly isExemptNca: boolean;
  readonly isIntangible: boolean;
  readonly cooldownSpec: CooldownSpec;
  readonly resolution: CombatResolutionMode;
  readonly damageDealtOrTaken: number;
  readonly evadedTiles: number;
  readonly affectsOpponent: boolean;
}

export interface ActionLoggerSheetProps {
  readonly isOpen: boolean;
  readonly initialActorId: string;
  readonly combatants: readonly CombatantState[];
  readonly currentRound: number;
  readonly completedRounds: readonly CombatRoundRecord[];
  readonly onClose: () => void;
  readonly onSubmit: (payload: LogSkillPayload) => void;
}

type PresetKey = keyof typeof COOLDOWN_PRESETS;

const PRESET_OPTIONS: readonly { readonly key: PresetKey; readonly getLabel: () => string }[] = [
  { key: 'NONE', getLabel: () => m.combat_cd_preset_none() },
  { key: 'ONCE_PER_ROUND', getLabel: () => m.combat_cd_preset_1r() },
  { key: 'EVERY_2_ROUNDS', getLabel: () => m.combat_cd_preset_2r() },
  { key: 'EVERY_3_ROUNDS', getLabel: () => m.combat_cd_preset_3r() },
  { key: 'EVERY_4_ROUNDS', getLabel: () => m.combat_cd_preset_4r() },
  { key: 'POST_EFFECT_2_ROUNDS', getLabel: () => m.combat_cd_preset_2r_post() },
  { key: 'POST_EFFECT_3_ROUNDS', getLabel: () => m.combat_cd_preset_3r_post() },
  { key: 'ONCE_PER_COMBAT', getLabel: () => m.combat_cd_preset_1xc() },
  { key: 'TWICE_PER_COMBAT', getLabel: () => m.combat_cd_preset_2xc() },
];

function specToPresetKey(spec: CooldownSpec): PresetKey {
  if (spec.kind === 'NONE') return 'NONE';
  if (spec.kind === 'PER_ROUND') return 'ONCE_PER_ROUND';
  if (spec.kind === 'INTERVAL_ROUNDS') {
    if (spec.intervalRounds === 2) return 'EVERY_2_ROUNDS';
    if (spec.intervalRounds === 3) return 'EVERY_3_ROUNDS';
    if (spec.intervalRounds >= 4) return 'EVERY_4_ROUNDS';
  }
  if (spec.kind === 'POST_EFFECT_ROUNDS') {
    if (spec.intervalRounds === 2) return 'POST_EFFECT_2_ROUNDS';
    if (spec.intervalRounds >= 3) return 'POST_EFFECT_3_ROUNDS';
  }
  if (spec.kind === 'PER_COMBAT') {
    return (spec.maxUsesPerCombat ?? 1) >= 2 ? 'TWICE_PER_COMBAT' : 'ONCE_PER_COMBAT';
  }
  return 'ONCE_PER_ROUND';
}

export function ActionLoggerSheet({
  isOpen,
  initialActorId,
  combatants,
  currentRound,
  completedRounds,
  onClose,
  onSubmit,
}: ActionLoggerSheetProps) {
  useI18n();
  const catalogState = useCatalog(isOpen);

  const [actorId, setActorId] = useState(initialActorId);
  const [sourceTab, setSourceTab] = useState<ActionSourceTab>('commands');
  const [searchQuery, setSearchQuery] = useState('');

  const [selectedSkillKey, setSelectedSkillKey] = useState('manual-action');
  const [skillName, setSkillName] = useState('');
  const [variantLabel, setVariantLabel] = useState('');
  const [baseChakraCost, setBaseChakraCost] = useState(0);
  const [cdPresetKey, setCdPresetKey] = useState<PresetKey>('ONCE_PER_ROUND');
  const [resolution, setResolution] = useState<CombatResolutionMode>('NORMAL');
  const [costsAction, setCostsAction] = useState(true);
  const [isNca, setIsNca] = useState(false);
  const [isExemptNca, setIsExemptNca] = useState(false);
  const [requiresSeals, setRequiresSeals] = useState(false);
  const [isIntangible, setIsIntangible] = useState(false);
  const [affectsOpponent, setAffectsOpponent] = useState(true);
  const [damageValue, setDamageValue] = useState(0);
  const [evadedTiles, setEvadedTiles] = useState(0);

  const activeCombatants = useMemo(
    () => combatants.filter((c) => c.status === 'active'),
    [combatants],
  );
  const effectiveActor =
    activeCombatants.find((c) => c.id === actorId) ??
    activeCombatants.find((c) => c.id === initialActorId) ??
    activeCombatants[0];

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

  const normalizedQuery = normalizeSearchText(searchQuery);

  const commandTechniques = useMemo(() => {
    if (!catalogState.index) return [];
    return catalogState.index.techniques.filter((t) => {
      if (t.branch !== 'Comandos') return false;
      if (!normalizedQuery) return true;
      return normalizeSearchText(`${t.name} ${t.spanishName ?? ''}`).includes(
        normalizedQuery,
      );
    });
  }, [catalogState.index, normalizedQuery]);

  const glossaryTechniques = useMemo(() => {
    if (!catalogState.index) return [];
    const list = catalogState.index.techniques.filter((t) => {
      if (!normalizedQuery) return true;
      return normalizeSearchText(
        `${t.name} ${t.romajiName} ${t.spanishName ?? ''} ${t.branch}`,
      ).includes(normalizedQuery);
    });
    return list.slice(0, 40);
  }, [catalogState.index, normalizedQuery]);

  const isSkillOnCooldown = (key: string): boolean => {
    if (!effectiveActor) return false;
    const normalized = key.trim().toLowerCase();
    const cd = effectiveActor.cooldowns.find(
      (c) =>
        c.skillKey.trim().toLowerCase() === normalized &&
        c.variantLabel.trim().toLowerCase() === variantLabel.trim().toLowerCase(),
    );
    if (!cd) return false;
    return !evaluateCooldownStatus(cd, currentRound, completedRounds).isAvailable;
  };

  const applyCatalogSelection = (tech: CatalogTechnique) => {
    setSelectedSkillKey(tech.id);
    setSkillName(tech.name);
    setBaseChakraCost(tech.chakraCostNumber ?? 0);
    setRequiresSeals(tech.requiresSeals === true);
    setIsIntangible(tech.types.some((t) => t.toLowerCase().includes('intangible')));

    const descUpper = tech.description.toUpperCase();
    const hasNca = descUpper.includes('NO CONSUME ACCIÓN') || descUpper.includes('[NCA]');
    const isCommandReaction =
      tech.branch === 'Comandos' &&
      (tech.id.includes('evadir') ||
        tech.id.includes('bloquear') ||
        tech.id.includes('huir') ||
        EXEMPT_NCA_COMMAND_IDS.has(tech.id));
    setIsNca(hasNca);
    setIsExemptNca(EXEMPT_NCA_COMMAND_IDS.has(tech.id));
    setCostsAction(!(hasNca || isCommandReaction));

    const presets = extractCatalogCooldownPresets(tech.description);
    if (presets.length > 0) {
      setCdPresetKey(specToPresetKey(presets[0]!.spec));
    } else if (tech.branch === 'Comandos') {
      setCdPresetKey('NONE');
    } else {
      setCdPresetKey('ONCE_PER_ROUND');
    }

    if (effectiveActor?.stats && tech.formulas.length > 0) {
      const f = tech.formulas[0]!;
      if (f.evaluable) {
        const res = evaluateTechniqueFormula(f.expression, effectiveActor.stats);
        if (res.status === 'ok' && res.value !== null) {
          setDamageValue(Math.round(res.value));
          return;
        }
      }
    }
    setDamageValue(tech.baseDamage ?? 0);
  };

  const applySheetSelection = (tech: CharacterTechnique) => {
    if (isCatalogTechniqueRef(tech)) {
      const catalogTech = catalogState.index?.byId.get(tech.catalogId);
      if (catalogTech) {
        applyCatalogSelection(catalogTech);
        return;
      }
      setSelectedSkillKey(tech.catalogId);
      setSkillName(tech.cachedName || tech.catalogId);
      setBaseChakraCost(0);
      setCdPresetKey('ONCE_PER_ROUND');
      return;
    }

    setSelectedSkillKey(`sheet-${tech.id}`);
    setSkillName(tech.name);
    setBaseChakraCost(Math.max(0, Number(tech.chakraCost) || 0));
    setCdPresetKey('ONCE_PER_ROUND');
    if (effectiveActor?.stats && tech.formula.trim()) {
      const res = evaluateTechniqueFormula(tech.formula, effectiveActor.stats);
      if (res.status === 'ok' && res.value !== null) {
        setDamageValue(Math.round(res.value));
      }
    }
  };

  if (!isOpen || !effectiveActor) {
    return null;
  }

  const trimmedSkillName = skillName.trim();
  const resolvedSkillKey = selectedSkillKey || trimmedSkillName.toLowerCase();
  const isSelectedOnCooldown =
    Boolean(trimmedSkillName) && isSkillOnCooldown(resolvedSkillKey);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!trimmedSkillName || isSelectedOnCooldown) return;

    onSubmit({
      actorId: effectiveActor.id,
      targetId: null,
      skillKey: resolvedSkillKey,
      skillName: trimmedSkillName,
      variantLabel: variantLabel.trim(),
      baseChakraCost: Math.max(0, baseChakraCost),
      requiresSeals,
      actionsCost: costsAction ? 1 : 0,
      isNca,
      isExemptNca,
      isIntangible,
      cooldownSpec: COOLDOWN_PRESETS[cdPresetKey],
      resolution,
      damageDealtOrTaken: Math.max(0, damageValue),
      evadedTiles: selectedSkillKey === EVASION_COMMAND_ID ? Math.max(0, evadedTiles) : 0,
      affectsOpponent,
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
      <div className="panel combat-modal" data-testid={COMBAT_TEST_IDS.actionModal}>
        <div className="combat-modal-head">
          <h3>{m.combat_action_modal_title()}</h3>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            data-testid={COMBAT_TEST_IDS.actionModalCloseBtn}
            onClick={onClose}
          >
            {m.combat_action_close_btn()}
          </button>
        </div>

        <form className="combat-modal-form" onSubmit={handleSubmit}>
          <label className="combat-field">
            <span>{m.combat_action_actor_label()}</span>
            <select
              className="combat-input"
              value={effectiveActor.id}
              onChange={(e) => setActorId(e.target.value)}
            >
              {combatants
                .filter((c) => c.status === 'active')
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.currentCh} CH)
                  </option>
                ))}
            </select>
          </label>

          {/* 4 fast source tabs */}
          <div className="combat-source-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={sourceTab === 'sheet'}
              className={`tab-btn${sourceTab === 'sheet' ? ' tab-btn--active' : ''}`}
              data-testid={COMBAT_TEST_IDS.actionSourceSheetBtn}
              onClick={() => setSourceTab('sheet')}
            >
              {m.combat_action_src_sheet()} ({effectiveActor.sheetTechniques.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sourceTab === 'commands'}
              className={`tab-btn${sourceTab === 'commands' ? ' tab-btn--active' : ''}`}
              data-testid={COMBAT_TEST_IDS.actionSourceCommandsBtn}
              onClick={() => setSourceTab('commands')}
            >
              {m.combat_action_src_commands()}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sourceTab === 'glossary'}
              className={`tab-btn${sourceTab === 'glossary' ? ' tab-btn--active' : ''}`}
              data-testid={COMBAT_TEST_IDS.actionSourceGlossaryBtn}
              onClick={() => setSourceTab('glossary')}
            >
              {m.combat_action_src_glossary()}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sourceTab === 'manual'}
              className={`tab-btn${sourceTab === 'manual' ? ' tab-btn--active' : ''}`}
              data-testid={COMBAT_TEST_IDS.actionSourceManualBtn}
              onClick={() => {
                setSourceTab('manual');
                setSelectedSkillKey(`manual-${Date.now()}`);
              }}
            >
              {m.combat_action_src_manual()}
            </button>
          </div>

          {(sourceTab === 'commands' || sourceTab === 'glossary') && (
            <input
              type="search"
              className="combat-input"
              data-testid={COMBAT_TEST_IDS.actionSearchInput}
              placeholder={m.combat_action_search_placeholder()}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          )}

          {sourceTab === 'sheet' && (
            <div className="combat-picker-list">
              {effectiveActor.sheetTechniques.length === 0 ? (
                <p className="muted">{m.combat_action_empty_sheet()}</p>
              ) : (
                effectiveActor.sheetTechniques.map((tech) => {
                  const key = isCatalogTechniqueRef(tech)
                    ? tech.catalogId
                    : `sheet-${tech.id}`;
                  const label = isCatalogTechniqueRef(tech)
                    ? tech.cachedName || tech.catalogId
                    : tech.name;
                  const onCd = isSkillOnCooldown(key);
                  return (
                    <button
                      key={tech.id}
                      type="button"
                      disabled={onCd}
                      className="combat-pick-item"
                      data-testid={COMBAT_TEST_IDS.actionPickItem(key)}
                      onClick={() => applySheetSelection(tech)}
                    >
                      <strong>{label}</strong>
                      <span className="muted">
                        {onCd
                          ? 'CD'
                          : isCatalogTechniqueRef(tech)
                            ? catalogState.index?.byId.get(tech.catalogId)?.chakraCost ?? ''
                            : `${tech.chakraCost} CH`}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          )}

          {(sourceTab === 'commands' || sourceTab === 'glossary') && (
            <div className="combat-picker-list">
              {(sourceTab === 'commands' ? commandTechniques : glossaryTechniques).map(
                (tech) => {
                  const onCd = isSkillOnCooldown(tech.id);
                  const presets = extractCatalogCooldownPresets(tech.description);
                  return (
                    <button
                      key={tech.id}
                      type="button"
                      disabled={onCd}
                      className="combat-pick-item"
                      data-testid={COMBAT_TEST_IDS.actionPickItem(tech.id)}
                      onClick={() => applyCatalogSelection(tech)}
                    >
                      <span>
                        <strong>{tech.name}</strong>
                        <span className="muted"> · {tech.branch}</span>
                      </span>
                      <span className="muted">
                        {onCd ? 'CD' : `${tech.chakraCostNumber ?? 0} CH`}
                        {presets[0] ? ` · ${presets[0].label}` : ''}
                      </span>
                    </button>
                  );
                },
              )}
            </div>
          )}

          <div className="combat-setup-grid">
            <label className="combat-field combat-field--wide">
              <span>{m.combat_action_name_label()}</span>
              <input
                type="text"
                required
                className="combat-input"
                data-testid={COMBAT_TEST_IDS.actionManualNameInput}
                value={skillName}
                onChange={(e) => setSkillName(e.target.value)}
              />
            </label>

            <label className="combat-field">
              <span>{m.combat_action_ch_label()}</span>
              <input
                type="number"
                min={0}
                className="combat-input"
                data-testid={COMBAT_TEST_IDS.actionManualChInput}
                value={baseChakraCost}
                onChange={(e) => setBaseChakraCost(Math.max(0, Number(e.target.value) || 0))}
              />
            </label>

            <label className="combat-field">
              <span>{m.combat_action_cd_label()}</span>
              <select
                className="combat-input"
                data-testid={COMBAT_TEST_IDS.actionManualCdSelect}
                value={cdPresetKey}
                onChange={(e) => setCdPresetKey(e.target.value as PresetKey)}
              >
                {PRESET_OPTIONS.map((opt) => (
                  <option key={opt.key} value={opt.key}>
                    {opt.getLabel()}
                  </option>
                ))}
              </select>
            </label>

            <label className="combat-field">
              <span>{m.combat_action_resolution_label()}</span>
              <select
                className="combat-input"
                data-testid={COMBAT_TEST_IDS.actionResolutionSelect}
                value={resolution}
                onChange={(e) => setResolution(e.target.value as CombatResolutionMode)}
              >
                <option value="NORMAL">{m.combat_action_res_normal()}</option>
                <option value="ANTICIPATED">{m.combat_action_res_anticipated()}</option>
                <option value="NULLIFIED">{m.combat_action_res_nullified()}</option>
                <option value="REFLECTED">{m.combat_action_res_reflected()}</option>
              </select>
            </label>

            <label className="combat-field">
              <span>{m.combat_action_damage_label()}</span>
              <input
                type="number"
                min={0}
                className="combat-input"
                value={damageValue}
                onChange={(e) => setDamageValue(Math.max(0, Number(e.target.value) || 0))}
              />
            </label>

            <label className="combat-field">
              <span>{m.combat_action_variant_label()}</span>
              <input
                type="text"
                className="combat-input"
                value={variantLabel}
                onChange={(e) => setVariantLabel(e.target.value)}
              />
            </label>

            {selectedSkillKey === EVASION_COMMAND_ID && (
              <label className="combat-field">
                <span>{m.combat_action_evaded_tiles_label()}</span>
                <input
                  type="number"
                  min={0}
                  className="combat-input"
                  value={evadedTiles}
                  onChange={(e) => setEvadedTiles(Math.max(0, Number(e.target.value) || 0))}
                />
              </label>
            )}
          </div>

          <div className="combat-checkbox-grid">
            <label className="combat-checkbox">
              <input
                type="checkbox"
                checked={costsAction}
                onChange={(e) => setCostsAction(e.target.checked)}
              />
              <span>{m.combat_action_costs_action()}</span>
            </label>
            <label className="combat-checkbox">
              <input
                type="checkbox"
                checked={isNca}
                onChange={(e) => {
                  setIsNca(e.target.checked);
                  if (e.target.checked) setCostsAction(false);
                }}
              />
              <span>{m.combat_action_nca()}</span>
            </label>
            <label className="combat-checkbox">
              <input
                type="checkbox"
                checked={requiresSeals}
                onChange={(e) => setRequiresSeals(e.target.checked)}
              />
              <span>{m.combat_action_seals()}</span>
            </label>
            <label className="combat-checkbox">
              <input
                type="checkbox"
                checked={isIntangible}
                onChange={(e) => setIsIntangible(e.target.checked)}
              />
              <span>{m.combat_action_intangible()}</span>
            </label>
            <label className="combat-checkbox">
              <input
                type="checkbox"
                checked={affectsOpponent}
                onChange={(e) => setAffectsOpponent(e.target.checked)}
              />
              <span>{m.combat_action_affects_opponent()}</span>
            </label>
          </div>

          <button
            type="submit"
            className="btn btn--primary combat-submit-btn"
            data-testid={COMBAT_TEST_IDS.actionSubmitBtn}
            disabled={!trimmedSkillName || isSelectedOnCooldown}
          >
            {m.combat_action_submit_btn()}
          </button>
        </form>
      </div>
    </div>
  );
}
