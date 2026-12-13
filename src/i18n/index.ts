export { m } from '../paraglide/messages';
export {
  BASE_LOCALE,
  LOCALE_STORAGE_KEY,
  SUPPORTED_LOCALES,
  type AppLocale,
} from './constants';
export {
  readStoredLocale,
  writeStoredLocale,
  type LocaleStorageLike,
} from './localeStorage';
export {
  I18nProvider,
  useI18n,
  type I18nContextValue,
  type I18nProviderProps,
} from './I18nProvider';
export {
  translateCatalogAvailability,
  translateDamageNature,
  translateElementType,
  translateFormulaError,
  translateMarkdownError,
  translateMarkdownWarning,
  translateNinjaRankDisplay,
  translateRankLabel,
  translateRankRuleSummary,
  translateStatDescription,
  translateStatLabel,
  translateStorageError,
  translateTechniqueCategory,
  translateTechniqueEffectType,
  translateTechniqueRank,
  translateTerrainType,
  translateValidationIssue,
} from './translators';
export { getLocalizedMarkdownTemplate, getMarkdownLabels } from './markdownLabels';
