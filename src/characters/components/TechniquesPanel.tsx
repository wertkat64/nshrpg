import { useMemo, useState } from 'react';
import {
  CatalogPickerModal,
  evaluateCatalogRequirements,
  useCatalog,
  type CatalogTechnique,
} from '../../catalog';
import {
  m,
  translateCatalogAvailability,
  translateFormulaError,
  translateTechniqueCategory,
  translateTechniqueEffectType,
  translateTechniqueRank,
} from '../../i18n';
import {
  DEFAULT_TECHNIQUE_CATEGORY,
  DEFAULT_TECHNIQUE_EFFECT_TYPE,
  DEFAULT_TECHNIQUE_RANK,
  evaluateTechniqueFormula,
  isCatalogTechniqueRef,
  MAX_FORMULA_LENGTH,
  TECHNIQUE_CATEGORIES,
  TECHNIQUE_EFFECT_TYPES,
  TECHNIQUE_RANKS,
  type CatalogTechniqueRef,
  type CharacterTechnique,
  type CustomTechnique,
  type StatsMap,
  type TechniqueCategory,
  type TechniqueEffectType,
  type TechniqueRank,
} from '../../rules';
import { MAX_DESCRIPTION_LENGTH, MAX_TEXT_FIELD_LENGTH } from '../constants/storage';
import { CHAR_TEST_IDS } from '../constants/ui';

export interface TechniquesPanelProps {
  readonly techniques: readonly CharacterTechnique[];
  readonly stats: StatsMap;
  readonly onChange: (nextTechniques: readonly CharacterTechnique[]) => void;
}

interface TechniqueFormState {
  readonly name: string;
  readonly category: TechniqueCategory;
  readonly rank: TechniqueRank;
  readonly chakraCost: string;
  readonly effectType: TechniqueEffectType;
  readonly formula: string;
  readonly description: string;
}

const EMPTY_FORM_STATE: TechniqueFormState = {
  name: '',
  category: DEFAULT_TECHNIQUE_CATEGORY,
  rank: DEFAULT_TECHNIQUE_RANK,
  chakraCost: '',
  effectType: DEFAULT_TECHNIQUE_EFFECT_TYPE,
  formula: '',
  description: '',
};

let techIdSequence = 0;

function createTechniqueId(): string {
  try {
    const uuid = globalThis.crypto?.randomUUID?.();
    if (typeof uuid === 'string' && uuid.length > 0) {
      return uuid;
    }
  } catch {
    // Fallback below when crypto.randomUUID is unavailable.
  }
  techIdSequence += 1;
  return `tech-${Date.now()}-${techIdSequence}`;
}

export function TechniquesPanel({ techniques, stats, onChange }: TechniquesPanelProps) {
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [expandedCatalogIds, setExpandedCatalogIds] = useState<ReadonlySet<string>>(new Set());
  const [formState, setFormState] = useState<TechniqueFormState>(EMPTY_FORM_STATE);

  const hasCatalogRefs = useMemo(
    () => techniques.some(isCatalogTechniqueRef),
    [techniques],
  );
  const { status: catalogStatus, index: catalogIndex } = useCatalog(
    hasCatalogRefs || isPickerOpen,
  );

  const addedCatalogIds = useMemo(() => {
    const ids = new Set<string>();
    for (const tech of techniques) {
      if (isCatalogTechniqueRef(tech)) {
        ids.add(tech.catalogId);
      }
    }
    return ids;
  }, [techniques]);

  const liveEval = evaluateTechniqueFormula(formState.formula, stats);
  const canSave = formState.name.trim() !== '' && liveEval.status !== 'error';

  const openNewForm = () => {
    setEditingId(null);
    setFormState(EMPTY_FORM_STATE);
    setIsFormOpen(true);
  };

  const openEditForm = (tech: CustomTechnique) => {
    setEditingId(tech.id);
    setFormState({
      name: tech.name,
      category: tech.category,
      rank: tech.rank,
      chakraCost: tech.chakraCost,
      effectType: tech.effectType,
      formula: tech.formula,
      description: tech.description,
    });
    setIsFormOpen(true);
  };

  const closeForm = () => {
    setIsFormOpen(false);
    setEditingId(null);
    setFormState(EMPTY_FORM_STATE);
  };

  const handleSaveTechnique = () => {
    if (!canSave) return;

    const cleanTech: CustomTechnique = {
      kind: 'custom',
      id: editingId ?? createTechniqueId(),
      name: formState.name.trim(),
      category: formState.category,
      rank: formState.rank,
      chakraCost: formState.chakraCost.trim(),
      effectType: formState.effectType,
      formula: formState.formula.trim(),
      description: formState.description.trim(),
    };

    if (editingId !== null) {
      onChange(techniques.map((t) => (t.id === editingId ? cleanTech : t)));
    } else {
      onChange([...techniques, cleanTech]);
    }

    closeForm();
  };

  const handleDeleteTechnique = (id: string) => {
    if (editingId === id) {
      closeForm();
    }
    onChange(techniques.filter((t) => t.id !== id));
  };

  const handleAddCatalogTechnique = (catalogTech: CatalogTechnique) => {
    if (addedCatalogIds.has(catalogTech.id)) return;
    const ref: CatalogTechniqueRef = {
      kind: 'catalog',
      id: createTechniqueId(),
      catalogId: catalogTech.id,
      cachedName: catalogTech.name,
    };
    onChange([...techniques, ref]);
  };

  const toggleCatalogExpanded = (techId: string) => {
    setExpandedCatalogIds((prev) => {
      const next = new Set(prev);
      if (next.has(techId)) {
        next.delete(techId);
      } else {
        next.add(techId);
      }
      return next;
    });
  };

  return (
    <section className="panel" aria-labelledby="techniques-heading">
      <div className="panel-header-row">
        <h2 id="techniques-heading">{m.techniques_heading()}</h2>
        <div className="btn-row">
          <button
            type="button"
            className="btn btn--secondary"
            data-testid={CHAR_TEST_IDS.techAddFromCatalogBtn}
            onClick={() => setIsPickerOpen(true)}
          >
            {m.techniques_add_from_catalog()}
          </button>
          <button
            type="button"
            className="btn btn--primary"
            data-testid={CHAR_TEST_IDS.techAddBtn}
            onClick={openNewForm}
          >
            {m.techniques_add_button()}
          </button>
        </div>
      </div>

      {isFormOpen && (
        <div className="tech-form">
          <h3>
            {editingId !== null ? m.techniques_form_title_edit() : m.techniques_form_title_new()}
          </h3>

          <div className="tech-form-grid">
            <div className="form-field tech-form-field--wide">
              <label htmlFor="tech-input-name">{m.techniques_name_label()}</label>
              <input
                id="tech-input-name"
                type="text"
                className="text-input"
                data-testid={CHAR_TEST_IDS.techInputName}
                value={formState.name}
                maxLength={MAX_TEXT_FIELD_LENGTH}
                placeholder={m.techniques_name_placeholder()}
                onChange={(e) => setFormState({ ...formState, name: e.target.value })}
              />
            </div>

            <div className="form-field">
              <label htmlFor="tech-input-category">{m.techniques_category_label()}</label>
              <select
                id="tech-input-category"
                className="text-input"
                data-testid={CHAR_TEST_IDS.techInputCategory}
                value={formState.category}
                onChange={(e) =>
                  setFormState({ ...formState, category: e.target.value as TechniqueCategory })
                }
              >
                {TECHNIQUE_CATEGORIES.map((category) => (
                  <option key={category} value={category}>
                    {translateTechniqueCategory(category)}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-field">
              <label htmlFor="tech-input-rank">{m.techniques_rank_label()}</label>
              <select
                id="tech-input-rank"
                className="text-input"
                data-testid={CHAR_TEST_IDS.techInputRank}
                value={formState.rank}
                onChange={(e) =>
                  setFormState({ ...formState, rank: e.target.value as TechniqueRank })
                }
              >
                {TECHNIQUE_RANKS.map((rank) => (
                  <option key={rank} value={rank}>
                    {translateTechniqueRank(rank)}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-field">
              <label htmlFor="tech-input-chakra">{m.techniques_chakra_label()}</label>
              <input
                id="tech-input-chakra"
                type="text"
                className="text-input"
                data-testid={CHAR_TEST_IDS.techInputChakra}
                value={formState.chakraCost}
                maxLength={MAX_TEXT_FIELD_LENGTH}
                placeholder={m.techniques_chakra_placeholder()}
                onChange={(e) => setFormState({ ...formState, chakraCost: e.target.value })}
              />
            </div>

            <div className="form-field">
              <label htmlFor="tech-input-effect-type">{m.techniques_effect_type_label()}</label>
              <select
                id="tech-input-effect-type"
                className="text-input"
                data-testid={CHAR_TEST_IDS.techInputEffectType}
                value={formState.effectType}
                onChange={(e) =>
                  setFormState({
                    ...formState,
                    effectType: e.target.value as TechniqueEffectType,
                  })
                }
              >
                {TECHNIQUE_EFFECT_TYPES.map((effectType) => (
                  <option key={effectType} value={effectType}>
                    {translateTechniqueEffectType(effectType)}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-field tech-form-field--wide">
              <label htmlFor="tech-input-formula">{m.techniques_formula_label()}</label>
              <input
                id="tech-input-formula"
                type="text"
                className={`text-input${liveEval.status === 'error' ? ' text-input--error' : ''}`}
                data-testid={CHAR_TEST_IDS.techInputFormula}
                value={formState.formula}
                maxLength={MAX_FORMULA_LENGTH}
                placeholder={m.techniques_formula_placeholder()}
                onChange={(e) => setFormState({ ...formState, formula: e.target.value })}
              />
              <span className="muted">{m.techniques_formula_hint()}</span>

              {liveEval.status === 'ok' && (
                <div
                  className="formula-preview"
                  data-testid={CHAR_TEST_IDS.techFormulaPreview}
                >
                  {m.techniques_formula_preview_prefix()}{' '}
                  <strong>{liveEval.formattedValue}</strong>
                </div>
              )}

              {liveEval.status === 'error' && (
                <div
                  className="field-error"
                  role="alert"
                  data-testid={CHAR_TEST_IDS.techFormulaError}
                >
                  {translateFormulaError(liveEval.errorCode, liveEval.token)}
                </div>
              )}
            </div>

            <div className="form-field tech-form-field--wide">
              <label htmlFor="tech-input-description">{m.techniques_description_label()}</label>
              <textarea
                id="tech-input-description"
                className="text-input text-area"
                rows={3}
                data-testid={CHAR_TEST_IDS.techInputDescription}
                value={formState.description}
                maxLength={MAX_DESCRIPTION_LENGTH}
                placeholder={m.techniques_description_placeholder()}
                onChange={(e) => setFormState({ ...formState, description: e.target.value })}
              />
            </div>
          </div>

          <div className="btn-row">
            <button
              type="button"
              className="btn btn--primary"
              data-testid={CHAR_TEST_IDS.techSaveBtn}
              disabled={!canSave}
              onClick={handleSaveTechnique}
            >
              {m.techniques_save_button()}
            </button>
            <button
              type="button"
              className="btn btn--secondary"
              data-testid={CHAR_TEST_IDS.techCancelBtn}
              onClick={closeForm}
            >
              {m.techniques_cancel_button()}
            </button>
          </div>
        </div>
      )}

      {techniques.length === 0 ? (
        <p className="muted">{m.techniques_empty_message()}</p>
      ) : (
        <ul className="tech-list">
          {techniques.map((tech) => {
            if (isCatalogTechniqueRef(tech)) {
              const resolved = catalogIndex?.byId.get(tech.catalogId);
              const isExpanded = expandedCatalogIds.has(tech.id);
              const displayName =
                resolved?.name || tech.cachedName || tech.catalogId;
              const reqEval = resolved
                ? evaluateCatalogRequirements(resolved.requirements, stats)
                : null;
              const effectLabel = resolved
                ? translateTechniqueEffectType(resolved.effectType)
                : '';

              return (
                <li
                  key={tech.id}
                  className="tech-card"
                  data-testid={CHAR_TEST_IDS.techItem(tech.id)}
                >
                  <div className="tech-card-top">
                    <div className="tech-card-title-group">
                      <strong className="tech-card-name">{displayName}</strong>
                      <div className="pill-row">
                        <span
                          className="pill pill--accent"
                          data-testid={CHAR_TEST_IDS.techCatalogBadge(tech.id)}
                        >
                          {m.techniques_catalog_badge()}
                        </span>

                        {resolved ? (
                          <>
                            <span className="pill">
                              {resolved.village} · {resolved.branch}
                            </span>
                            <span className="pill">
                              {translateTechniqueCategory(resolved.category)}
                            </span>
                            <span className="pill">
                              {m.technique_rank_badge({
                                rank:
                                  resolved.rankRaw !== resolved.rank &&
                                  resolved.rank === 'SPECIAL'
                                    ? `${translateTechniqueRank(resolved.rank)} (${resolved.rankRaw})`
                                    : translateTechniqueRank(resolved.rank),
                              })}
                            </span>
                            <span className="pill pill--accent">{effectLabel}</span>
                            <span
                              className={`pill catalog-avail--${resolved.availability.toLowerCase()}`}
                            >
                              {translateCatalogAvailability(resolved.availability)}
                            </span>
                            {resolved.chakraCost !== '' && (
                              <span className="pill">
                                {m.techniques_chakra_badge_prefix()} {resolved.chakraCost}
                              </span>
                            )}
                            {resolved.expCost !== null && (
                              <span className="pill">
                                {m.glossary_exp_badge({ exp: resolved.expCost })}
                              </span>
                            )}
                          </>
                        ) : catalogStatus === 'ready' ? (
                          <span className="pill pill--error">
                            {m.techniques_catalog_not_found({ catalogId: tech.catalogId })}
                          </span>
                        ) : (
                          <span className="pill muted">{m.glossary_loading()}</span>
                        )}
                      </div>
                    </div>

                    <div className="btn-row">
                      {resolved && resolved.description !== '' && (
                        <button
                          type="button"
                          className="btn btn--secondary btn--sm"
                          aria-expanded={isExpanded}
                          onClick={() => toggleCatalogExpanded(tech.id)}
                        >
                          {isExpanded
                            ? m.glossary_collapse_details()
                            : m.glossary_expand_details()}
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn--danger btn--sm"
                        data-testid={CHAR_TEST_IDS.techDelete(tech.id)}
                        onClick={() => handleDeleteTechnique(tech.id)}
                      >
                        {m.techniques_delete_button()}
                      </button>
                    </div>
                  </div>

                  {reqEval !== null && reqEval.hasRequirements && (
                    <div className="pill-row">
                      <span
                        className={`pill ${reqEval.allMet ? 'pill--ok' : 'pill--error'}`}
                        data-testid={CHAR_TEST_IDS.techReqBadge(tech.id)}
                      >
                        {reqEval.allMet ? m.glossary_req_met() : m.glossary_req_unmet()}:{' '}
                        {reqEval.items
                          .map((item) => `${item.required} ${item.stat} ${item.met ? '✓' : '✗'}`)
                          .join(' · ')}
                      </span>
                    </div>
                  )}

                  {resolved && resolved.formulas.length > 0 && (
                    <div className="catalog-formulas-list">
                      {resolved.formulas.map((formula, idx) => {
                        const evalResult = formula.evaluable
                          ? evaluateTechniqueFormula(formula.expression, stats)
                          : null;
                        return (
                          <div
                            key={`${formula.label ?? 'base'}-${formula.expression}-${idx}`}
                            className="tech-formula-row"
                          >
                            <span className="tech-formula-raw">
                              {formula.label !== null && <strong>{formula.label}: </strong>}
                              <code>{formula.expression}</code>
                            </span>
                            {formula.evaluable ? (
                              evalResult !== null && evalResult.status === 'ok' && (
                                <span
                                  className="tech-calc-badge"
                                  data-testid={
                                    idx === 0
                                      ? CHAR_TEST_IDS.techCalc(tech.id)
                                      : `${CHAR_TEST_IDS.techCalc(tech.id)}-${idx}`
                                  }
                                >
                                  {m.technique_calc_value({
                                    effectType: effectLabel,
                                    value: evalResult.formattedValue,
                                  })}
                                </span>
                              )
                            ) : (
                              <span className="pill">{m.glossary_formula_special_var()}</span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {resolved && isExpanded && resolved.description !== '' && (
                    <p className="tech-description">{resolved.description}</p>
                  )}
                </li>
              );
            }

            const evalResult = evaluateTechniqueFormula(tech.formula, stats);
            const effectLabel = translateTechniqueEffectType(tech.effectType);
            return (
              <li
                key={tech.id}
                className="tech-card"
                data-testid={CHAR_TEST_IDS.techItem(tech.id)}
              >
                <div className="tech-card-top">
                  <div className="tech-card-title-group">
                    <strong className="tech-card-name">
                      {tech.name || m.default_technique_name()}
                    </strong>
                    <div className="pill-row">
                      <span className="pill">{translateTechniqueCategory(tech.category)}</span>
                      <span className="pill">
                        {m.technique_rank_badge({ rank: translateTechniqueRank(tech.rank) })}
                      </span>
                      <span className="pill pill--accent">{effectLabel}</span>
                      {tech.chakraCost !== '' && (
                        <span className="pill">
                          {m.techniques_chakra_badge_prefix()} {tech.chakraCost}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="btn-row">
                    <button
                      type="button"
                      className="btn btn--secondary btn--sm"
                      data-testid={CHAR_TEST_IDS.techEdit(tech.id)}
                      onClick={() => openEditForm(tech)}
                    >
                      {m.techniques_edit_button()}
                    </button>
                    <button
                      type="button"
                      className="btn btn--danger btn--sm"
                      data-testid={CHAR_TEST_IDS.techDelete(tech.id)}
                      onClick={() => handleDeleteTechnique(tech.id)}
                    >
                      {m.techniques_delete_button()}
                    </button>
                  </div>
                </div>

                {tech.formula !== '' && (
                  <div className="tech-formula-row">
                    <span className="tech-formula-raw">
                      {m.techniques_formula_raw_label()} <code>{tech.formula}</code>
                    </span>
                    <span
                      className={`tech-calc-badge${
                        evalResult.status === 'error' ? ' tech-calc-badge--error' : ''
                      }`}
                      data-testid={CHAR_TEST_IDS.techCalc(tech.id)}
                    >
                      {evalResult.status === 'ok'
                        ? m.technique_calc_value({
                            effectType: effectLabel,
                            value: evalResult.formattedValue,
                          })
                        : evalResult.status === 'error'
                          ? translateFormulaError(evalResult.errorCode, evalResult.token)
                          : ''}
                    </span>
                  </div>
                )}

                {tech.description !== '' && (
                  <p className="tech-description">{tech.description}</p>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <CatalogPickerModal
        isOpen={isPickerOpen}
        stats={stats}
        addedCatalogIds={addedCatalogIds}
        onClose={() => setIsPickerOpen(false)}
        onAddTechnique={handleAddCatalogTechnique}
      />
    </section>
  );
}
