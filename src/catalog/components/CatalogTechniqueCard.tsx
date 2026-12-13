import { useState } from 'react';
import {
  m,
  translateCatalogAvailability,
  translateTechniqueCategory,
  translateTechniqueEffectType,
  translateTechniqueRank,
  useI18n,
} from '../../i18n';
import { evaluateTechniqueFormula, type StatsMap } from '../../rules';
import { CATALOG_TEST_IDS } from '../constants';
import { evaluateCatalogRequirements } from '../requirements';
import type { CatalogTechnique } from '../types';

export interface CatalogTechniqueCardProps {
  readonly technique: CatalogTechnique;
  readonly selectedStats: StatsMap | null;
  readonly isAdded: boolean;
  readonly onAdd: (technique: CatalogTechnique) => void;
  readonly variant?: 'glossary' | 'picker';
}

export function CatalogTechniqueCard({
  technique,
  selectedStats,
  isAdded,
  onAdd,
  variant = 'glossary',
}: CatalogTechniqueCardProps) {
  useI18n();
  const [isExpanded, setIsExpanded] = useState(false);

  const reqEval =
    selectedStats !== null
      ? evaluateCatalogRequirements(technique.requirements, selectedStats)
      : null;

  const effectLabel = translateTechniqueEffectType(technique.effectType);
  const rankDisplay =
    technique.rankRaw !== technique.rank && technique.rank === 'SPECIAL'
      ? `${translateTechniqueRank(technique.rank)} (${technique.rankRaw})`
      : translateTechniqueRank(technique.rank);

  const addLabel =
    variant === 'picker'
      ? isAdded
        ? m.catalog_picker_added()
        : m.catalog_picker_add()
      : isAdded
        ? m.glossary_added_to_sheet()
        : m.glossary_add_to_sheet();

  return (
    <article
      className="tech-card catalog-card"
      data-testid={variant === 'glossary' ? CATALOG_TEST_IDS.card(technique.id) : undefined}
    >
      <div className="tech-card-top">
        <div className="tech-card-title-group">
          <strong className="tech-card-name">{technique.name}</strong>
          <div className="pill-row">
            <span className="pill">
              {technique.village} · {technique.branch}
            </span>
            <span className="pill">
              {m.technique_rank_badge({ rank: rankDisplay })}
            </span>
            <span className="pill">{translateTechniqueCategory(technique.category)}</span>
            <span className="pill pill--accent">{effectLabel}</span>
            <span className={`pill catalog-avail--${technique.availability.toLowerCase()}`}>
              {translateCatalogAvailability(technique.availability)}
            </span>
            {technique.chakraCost !== '' && (
              <span className="pill">
                {m.techniques_chakra_badge_prefix()} {technique.chakraCost}
              </span>
            )}
            {technique.baseDamage !== null && (
              <span className="pill">
                {m.glossary_base_damage({ value: technique.baseDamage })}
              </span>
            )}
            {technique.requiresSeals !== null && (
              <span className="pill">
                {technique.requiresSeals
                  ? m.glossary_seals_required()
                  : m.glossary_seals_not_required()}
              </span>
            )}
            {technique.expCost !== null && (
              <span className="pill">{m.glossary_exp_badge({ exp: technique.expCost })}</span>
            )}
          </div>
        </div>

        <div className="btn-row">
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            aria-expanded={isExpanded}
            data-testid={CATALOG_TEST_IDS.cardExpandBtn(technique.id)}
            onClick={() => setIsExpanded((prev) => !prev)}
          >
            {isExpanded ? m.glossary_collapse_details() : m.glossary_expand_details()}
          </button>
          <button
            type="button"
            className={`btn btn--sm ${isAdded ? 'btn--secondary' : 'btn--primary'}`}
            disabled={isAdded}
            data-testid={
              variant === 'picker'
                ? CATALOG_TEST_IDS.pickerAddBtn(technique.id)
                : CATALOG_TEST_IDS.cardAddBtn(technique.id)
            }
            onClick={() => onAdd(technique)}
          >
            {addLabel}
          </button>
        </div>
      </div>

      {reqEval !== null && reqEval.hasRequirements && (
        <div className="pill-row">
          <span
            className={`pill ${reqEval.allMet ? 'pill--ok' : 'pill--error'}`}
            data-testid={CATALOG_TEST_IDS.cardReqBadge(technique.id)}
          >
            {reqEval.allMet ? m.glossary_req_met() : m.glossary_req_unmet()}:{' '}
            {reqEval.items
              .map((item) => `${item.required} ${item.stat} ${item.met ? '✓' : '✗'}`)
              .join(' · ')}
          </span>
        </div>
      )}

      {technique.formulas.length > 0 && (
        <div className="catalog-formulas-list">
          {technique.formulas.map((formula, idx) => {
            const evalResult =
              formula.evaluable && selectedStats !== null
                ? evaluateTechniqueFormula(formula.expression, selectedStats)
                : null;

            return (
              <div key={`${formula.label ?? 'base'}-${formula.expression}-${idx}`} className="tech-formula-row">
                <span className="tech-formula-raw">
                  {formula.label !== null && <strong>{formula.label}: </strong>}
                  <code>{formula.expression}</code>
                </span>
                {formula.evaluable ? (
                  evalResult !== null && evalResult.status === 'ok' && (
                    <span
                      className="tech-calc-badge"
                      data-testid={CATALOG_TEST_IDS.cardFormulaCalc(technique.id, idx)}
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

      {isExpanded && (
        <div className="catalog-card-details">
          <div className="catalog-meta-grid">
            {technique.range !== '' && (
              <div>
                <span className="muted">{m.glossary_range_label()}</span> {technique.range}
              </div>
            )}
            {technique.types.length > 0 && (
              <div>
                <span className="muted">{m.glossary_types_label()}</span>{' '}
                {technique.types.join(' / ')}
              </div>
            )}
            {technique.tags.length > 0 && (
              <div>
                <span className="muted">{m.glossary_tags_label()}</span>{' '}
                {technique.tags.join(', ')}
              </div>
            )}
            {technique.requirementsRaw !== '' && (
              <div>
                <span className="muted">{m.glossary_requirements_label()}</span>{' '}
                {technique.requirementsRaw}
              </div>
            )}
            {technique.weaponSize !== null && (
              <div>{m.glossary_weapon_size({ size: technique.weaponSize })}</div>
            )}
          </div>

          {technique.description !== '' && (
            <p
              className="tech-description"
              data-testid={CATALOG_TEST_IDS.cardDescription(technique.id)}
            >
              {technique.description}
            </p>
          )}
        </div>
      )}
    </article>
  );
}
