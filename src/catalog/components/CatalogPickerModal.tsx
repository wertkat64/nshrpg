import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  m,
  translateTechniqueCategory,
  translateTechniqueRank,
  useI18n,
} from '../../i18n';
import {
  TECHNIQUE_CATEGORIES,
  TECHNIQUE_RANKS,
  type StatsMap,
  type TechniqueCategory,
  type TechniqueRank,
} from '../../rules';
import { CATALOG_PAGE_SIZE, CATALOG_TEST_IDS } from '../constants';
import { useCatalog } from '../loader';
import { normalizeSearchText } from '../requirements';
import type { CatalogTechnique } from '../types';
import { CatalogTechniqueCard } from './CatalogTechniqueCard';

export interface CatalogPickerModalProps {
  readonly isOpen: boolean;
  readonly stats: StatsMap;
  readonly addedCatalogIds: ReadonlySet<string>;
  readonly onClose: () => void;
  readonly onAddTechnique: (technique: CatalogTechnique) => void;
}

export function CatalogPickerModal({
  isOpen,
  stats,
  addedCatalogIds,
  onClose,
  onAddTechnique,
}: CatalogPickerModalProps) {
  useI18n();
  const { status, index } = useCatalog(isOpen);

  const [searchQuery, setSearchQuery] = useState('');
  const [villageFilter, setVillageFilter] = useState('');
  const [rankFilter, setRankFilter] = useState<TechniqueRank | ''>('');
  const [categoryFilter, setCategoryFilter] = useState<TechniqueCategory | ''>('');
  const [visibleLimit, setVisibleLimit] = useState(CATALOG_PAGE_SIZE);

  const handleClose = useCallback(() => {
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        handleClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, handleClose]);

  const normalizedQuery = useMemo(() => normalizeSearchText(searchQuery), [searchQuery]);

  const filteredTechniques = useMemo(() => {
    if (!index) return [];
    return index.techniques.filter((tech) => {
      if (villageFilter !== '' && tech.village !== villageFilter) return false;
      if (rankFilter !== '' && tech.rank !== rankFilter) return false;
      if (categoryFilter !== '' && tech.category !== categoryFilter) return false;
      if (normalizedQuery !== '') {
        const haystack = index.searchTextById.get(tech.id) ?? '';
        if (!haystack.includes(normalizedQuery)) return false;
      }
      return true;
    });
  }, [index, villageFilter, rankFilter, categoryFilter, normalizedQuery]);

  const visibleTechniques = useMemo(
    () => filteredTechniques.slice(0, visibleLimit),
    [filteredTechniques, visibleLimit],
  );

  if (!isOpen) {
    return null;
  }

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div
        className="modal-dialog catalog-picker-dialog panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="catalog-picker-title"
        data-testid={CATALOG_TEST_IDS.pickerModal}
      >
        <div className="modal-header">
          <h2 id="catalog-picker-title">{m.catalog_picker_title()}</h2>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            data-testid={CATALOG_TEST_IDS.pickerCloseBtn}
            onClick={handleClose}
          >
            {m.catalog_picker_close()}
          </button>
        </div>

        <div className="catalog-picker-filters">
          <div className="form-field glossary-search-field">
            <label htmlFor="catalog-picker-search">{m.glossary_search_label()}</label>
            <input
              id="catalog-picker-search"
              type="search"
              className="text-input"
              data-testid={CATALOG_TEST_IDS.pickerSearchInput}
              value={searchQuery}
              placeholder={m.glossary_search_placeholder()}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setVisibleLimit(CATALOG_PAGE_SIZE);
              }}
            />
          </div>

          <div className="form-field">
            <label htmlFor="catalog-picker-village">{m.glossary_filter_village()}</label>
            <select
              id="catalog-picker-village"
              className="text-input"
              value={villageFilter}
              onChange={(e) => {
                setVillageFilter(e.target.value);
                setVisibleLimit(CATALOG_PAGE_SIZE);
              }}
            >
              <option value="">{m.glossary_filter_all()}</option>
              {index?.villages.map((village) => (
                <option key={village} value={village}>
                  {village}
                </option>
              ))}
            </select>
          </div>

          <div className="form-field">
            <label htmlFor="catalog-picker-rank">{m.glossary_filter_rank()}</label>
            <select
              id="catalog-picker-rank"
              className="text-input"
              value={rankFilter}
              onChange={(e) => {
                setRankFilter(e.target.value as TechniqueRank | '');
                setVisibleLimit(CATALOG_PAGE_SIZE);
              }}
            >
              <option value="">{m.glossary_filter_all()}</option>
              {TECHNIQUE_RANKS.map((rank) => (
                <option key={rank} value={rank}>
                  {translateTechniqueRank(rank)}
                </option>
              ))}
            </select>
          </div>

          <div className="form-field">
            <label htmlFor="catalog-picker-category">{m.glossary_filter_category()}</label>
            <select
              id="catalog-picker-category"
              className="text-input"
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value as TechniqueCategory | '');
                setVisibleLimit(CATALOG_PAGE_SIZE);
              }}
            >
              <option value="">{m.glossary_filter_all()}</option>
              {TECHNIQUE_CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {translateTechniqueCategory(category)}
                </option>
              ))}
            </select>
          </div>
        </div>

        {status === 'loading' || status === 'idle' ? (
          <p className="muted">{m.glossary_loading()}</p>
        ) : status === 'error' ? (
          <p className="field-error" role="alert">
            {m.glossary_error()}
          </p>
        ) : (
          <div className="catalog-picker-results">
            <span className="muted">
              {m.glossary_results_count({
                shown: visibleTechniques.length,
                total: filteredTechniques.length,
              })}
            </span>

            {filteredTechniques.length === 0 ? (
              <p className="muted">{m.glossary_empty_results()}</p>
            ) : (
              <div className="tech-list catalog-picker-list">
                {visibleTechniques.map((tech) => (
                  <CatalogTechniqueCard
                    key={tech.id}
                    variant="picker"
                    technique={tech}
                    selectedStats={stats}
                    isAdded={addedCatalogIds.has(tech.id)}
                    onAdd={onAddTechnique}
                  />
                ))}
              </div>
            )}

            {visibleTechniques.length < filteredTechniques.length && (
              <div className="glossary-load-more">
                <button
                  type="button"
                  className="btn btn--secondary btn--sm"
                  onClick={() => setVisibleLimit((prev) => prev + CATALOG_PAGE_SIZE)}
                >
                  {m.glossary_load_more({
                    remaining: filteredTechniques.length - visibleTechniques.length,
                  })}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
