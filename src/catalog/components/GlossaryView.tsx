import { useMemo, useState } from 'react';
import {
  m,
  translateCatalogAvailability,
  translateTechniqueCategory,
  translateTechniqueRank,
  useI18n,
} from '../../i18n';
import {
  isCatalogTechniqueRef,
  TECHNIQUE_CATEGORIES,
  TECHNIQUE_RANKS,
  type Character,
  type CharacterDraft,
  type StatsMap,
  type TechniqueCategory,
  type TechniqueRank,
} from '../../rules';
import {
  CATALOG_AVAILABILITIES,
  CATALOG_PAGE_SIZE,
  CATALOG_TEST_IDS,
} from '../constants';
import { useCatalog } from '../loader';
import { normalizeSearchText } from '../requirements';
import type { CatalogAvailability, CatalogTechnique } from '../types';
import { CatalogTechniqueCard } from './CatalogTechniqueCard';

export interface GlossaryViewProps {
  readonly draft: CharacterDraft;
  readonly characters: readonly Character[];
  readonly onAddTechniqueToDraft: (technique: CatalogTechnique) => void;
}

const CHAR_EVAL_DRAFT = '__draft__';
const CHAR_EVAL_NONE = '__none__';

export function GlossaryView({
  draft,
  characters,
  onAddTechniqueToDraft,
}: GlossaryViewProps) {
  useI18n();
  const { status, index } = useCatalog(true);

  const [searchQuery, setSearchQuery] = useState('');
  const [villageFilter, setVillageFilter] = useState('');
  const [branchFilter, setBranchFilter] = useState('');
  const [rankFilter, setRankFilter] = useState<TechniqueRank | ''>('');
  const [categoryFilter, setCategoryFilter] = useState<TechniqueCategory | ''>('');
  const [availabilityFilter, setAvailabilityFilter] = useState<CatalogAvailability | ''>('');
  const [evaluatorId, setEvaluatorId] = useState<string>(CHAR_EVAL_DRAFT);
  const [visibleLimit, setVisibleLimit] = useState(CATALOG_PAGE_SIZE);

  const addedCatalogIds = useMemo(() => {
    const ids = new Set<string>();
    for (const tech of draft.techniques) {
      if (isCatalogTechniqueRef(tech)) {
        ids.add(tech.catalogId);
      }
    }
    return ids;
  }, [draft.techniques]);

  const savedOtherCharacters = useMemo(
    () => characters.filter((c) => c.id !== draft.id),
    [characters, draft.id],
  );

  const selectedStats: StatsMap | null = useMemo(() => {
    if (evaluatorId === CHAR_EVAL_NONE) return null;
    if (evaluatorId === CHAR_EVAL_DRAFT) return draft.stats;
    const found = characters.find((c) => c.id === evaluatorId);
    return found ? found.stats : draft.stats;
  }, [evaluatorId, draft.stats, characters]);

  const branchOptions = useMemo(() => {
    if (!index) return [];
    if (villageFilter !== '') {
      return index.branchesByVillage.get(villageFilter) ?? [];
    }
    return index.allBranches;
  }, [index, villageFilter]);

  const normalizedQuery = useMemo(() => normalizeSearchText(searchQuery), [searchQuery]);

  const filteredTechniques = useMemo(() => {
    if (!index) return [];
    return index.techniques.filter((tech) => {
      if (villageFilter !== '' && tech.village !== villageFilter) return false;
      if (branchFilter !== '' && tech.branch !== branchFilter) return false;
      if (rankFilter !== '' && tech.rank !== rankFilter) return false;
      if (categoryFilter !== '' && tech.category !== categoryFilter) return false;
      if (availabilityFilter !== '' && tech.availability !== availabilityFilter) return false;
      if (normalizedQuery !== '') {
        const haystack = index.searchTextById.get(tech.id) ?? '';
        if (!haystack.includes(normalizedQuery)) return false;
      }
      return true;
    });
  }, [
    index,
    villageFilter,
    branchFilter,
    rankFilter,
    categoryFilter,
    availabilityFilter,
    normalizedQuery,
  ]);

  const visibleTechniques = useMemo(
    () => filteredTechniques.slice(0, visibleLimit),
    [filteredTechniques, visibleLimit],
  );

  const handleVillageChange = (nextVillage: string) => {
    setVillageFilter(nextVillage);
    setVisibleLimit(CATALOG_PAGE_SIZE);
    if (nextVillage !== '' && index) {
      const validBranches = index.branchesByVillage.get(nextVillage) ?? [];
      if (branchFilter !== '' && !validBranches.includes(branchFilter)) {
        setBranchFilter('');
      }
    }
  };

  const resetFilters = () => {
    setSearchQuery('');
    setVillageFilter('');
    setBranchFilter('');
    setRankFilter('');
    setCategoryFilter('');
    setAvailabilityFilter('');
    setVisibleLimit(CATALOG_PAGE_SIZE);
  };

  const draftDisplayName = draft.profile.name.trim() || m.default_character_name();

  return (
    <div className="glossary-layout" data-testid={CATALOG_TEST_IDS.glossaryView}>
      <section className="panel glossary-header-panel">
        <div className="glossary-title-row">
          <div>
            <h2>{m.glossary_heading()}</h2>
            <p className="muted">{m.glossary_subtitle()}</p>
          </div>
          <p className="muted glossary-source-note">{m.glossary_source_note()}</p>
        </div>

        <div className="glossary-controls-grid">
          <div className="form-field glossary-search-field">
            <label htmlFor="glossary-search-input">{m.glossary_search_label()}</label>
            <input
              id="glossary-search-input"
              type="search"
              className="text-input"
              data-testid={CATALOG_TEST_IDS.searchInput}
              value={searchQuery}
              placeholder={m.glossary_search_placeholder()}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setVisibleLimit(CATALOG_PAGE_SIZE);
              }}
            />
          </div>

          <div className="form-field">
            <label htmlFor="glossary-character-select">{m.glossary_character_label()}</label>
            <select
              id="glossary-character-select"
              className="text-input"
              data-testid={CATALOG_TEST_IDS.characterSelect}
              value={evaluatorId}
              onChange={(e) => setEvaluatorId(e.target.value)}
            >
              <option value={CHAR_EVAL_DRAFT}>
                {m.glossary_character_active({ name: draftDisplayName })}
              </option>
              {savedOtherCharacters.map((char) => (
                <option key={char.id} value={char.id}>
                  {char.profile.name}
                </option>
              ))}
              <option value={CHAR_EVAL_NONE}>{m.glossary_character_none()}</option>
            </select>
          </div>

          <div className="form-field">
            <label htmlFor="glossary-filter-village">{m.glossary_filter_village()}</label>
            <select
              id="glossary-filter-village"
              className="text-input"
              data-testid={CATALOG_TEST_IDS.filterVillage}
              value={villageFilter}
              onChange={(e) => handleVillageChange(e.target.value)}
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
            <label htmlFor="glossary-filter-branch">{m.glossary_filter_branch()}</label>
            <select
              id="glossary-filter-branch"
              className="text-input"
              data-testid={CATALOG_TEST_IDS.filterBranch}
              value={branchFilter}
              onChange={(e) => {
                setBranchFilter(e.target.value);
                setVisibleLimit(CATALOG_PAGE_SIZE);
              }}
            >
              <option value="">{m.glossary_filter_all()}</option>
              {branchOptions.map((branch) => (
                <option key={branch} value={branch}>
                  {branch}
                </option>
              ))}
            </select>
          </div>

          <div className="form-field">
            <label htmlFor="glossary-filter-rank">{m.glossary_filter_rank()}</label>
            <select
              id="glossary-filter-rank"
              className="text-input"
              data-testid={CATALOG_TEST_IDS.filterRank}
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
            <label htmlFor="glossary-filter-category">{m.glossary_filter_category()}</label>
            <select
              id="glossary-filter-category"
              className="text-input"
              data-testid={CATALOG_TEST_IDS.filterCategory}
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

          <div className="form-field">
            <label htmlFor="glossary-filter-availability">{m.glossary_filter_availability()}</label>
            <select
              id="glossary-filter-availability"
              className="text-input"
              data-testid={CATALOG_TEST_IDS.filterAvailability}
              value={availabilityFilter}
              onChange={(e) => {
                setAvailabilityFilter(e.target.value as CatalogAvailability | '');
                setVisibleLimit(CATALOG_PAGE_SIZE);
              }}
            >
              <option value="">{m.glossary_filter_all()}</option>
              {CATALOG_AVAILABILITIES.map((avail) => (
                <option key={avail} value={avail}>
                  {translateCatalogAvailability(avail)}
                </option>
              ))}
            </select>
          </div>

          <div className="glossary-reset-wrap">
            <button
              type="button"
              className="btn btn--secondary"
              data-testid={CATALOG_TEST_IDS.filterResetBtn}
              onClick={resetFilters}
            >
              {m.glossary_filter_reset()}
            </button>
          </div>
        </div>

        {status === 'ready' && (
          <div className="glossary-results-bar">
            <span className="muted" data-testid={CATALOG_TEST_IDS.resultsCount}>
              {m.glossary_results_count({
                shown: visibleTechniques.length,
                total: filteredTechniques.length,
              })}
            </span>
          </div>
        )}
      </section>

      {status === 'loading' || status === 'idle' ? (
        <section className="panel empty-state">
          <p className="muted">{m.glossary_loading()}</p>
        </section>
      ) : status === 'error' ? (
        <section className="panel empty-state">
          <p className="field-error" role="alert">
            {m.glossary_error()}
          </p>
        </section>
      ) : filteredTechniques.length === 0 ? (
        <section className="panel empty-state">
          <p className="muted">{m.glossary_empty_results()}</p>
        </section>
      ) : (
        <>
          <div className="tech-list">
            {visibleTechniques.map((tech) => (
              <CatalogTechniqueCard
                key={tech.id}
                technique={tech}
                selectedStats={selectedStats}
                isAdded={addedCatalogIds.has(tech.id)}
                onAdd={onAddTechniqueToDraft}
              />
            ))}
          </div>

          {visibleTechniques.length < filteredTechniques.length && (
            <div className="glossary-load-more">
              <button
                type="button"
                className="btn btn--secondary"
                data-testid={CATALOG_TEST_IDS.loadMoreBtn}
                onClick={() => setVisibleLimit((prev) => prev + CATALOG_PAGE_SIZE)}
              >
                {m.glossary_load_more({
                  remaining: filteredTechniques.length - visibleTechniques.length,
                })}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
