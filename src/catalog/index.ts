import './styles/catalog.css';

export {
  CATALOG_AVAILABILITIES,
  CATALOG_DATASET_SCHEMA_VERSION,
  CATALOG_PAGE_SIZE,
  CATALOG_TEST_IDS,
  MAX_CATALOG_ID_SLUG_LENGTH,
} from './constants';

export type {
  CatalogAvailability,
  CatalogDataset,
  CatalogFormula,
  CatalogIndex,
  CatalogParseWarning,
  CatalogParseWarningCode,
  CatalogRequirement,
  CatalogTechnique,
} from './types';

export {
  buildCatalogIndex,
  buildTechniqueSearchText,
  evaluateCatalogRequirements,
  normalizeSearchText,
  toCatalogTechniqueSummary,
  type RequirementEvaluation,
  type RequirementStatStatus,
} from './requirements';

export {
  createMarkdownCatalogResolver,
  getLoadedCatalogSync,
  loadCatalog,
  useCatalog,
  type UseCatalogState,
} from './loader';

export { GlossaryView, type GlossaryViewProps } from './components/GlossaryView';
export {
  CatalogTechniqueCard,
  type CatalogTechniqueCardProps,
} from './components/CatalogTechniqueCard';
export {
  CatalogPickerModal,
  type CatalogPickerModalProps,
} from './components/CatalogPickerModal';
