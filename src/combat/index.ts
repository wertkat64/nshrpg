import './styles/combat.css';

export type {
  CombatantRosterEntry,
  CombatantStatus,
  CombatLogEntry,
  CombatSessionState,
  CombatSetupDraft,
  CombatSetupSlot,
  CombatStateWithUndo,
  CooldownKind,
  CooldownPresetKey,
  CooldownSpec,
  DerivedActiveCooldown,
  DerivedCombatantState,
  DerivedCombatSnapshot,
  DerivedTeamRoundState,
  StoredCombatEnvelope,
  TeamId,
} from './types';

export { COMBAT_TEST_IDS } from './constants/ui';

export {
  combatReducer,
  type CombatAction,
  type CombatLogEntryDraft,
} from './engine/combatReducer';

export {
  evaluateCooldownStatus,
  extractCatalogCooldownPresets,
  formatCooldownSpecShort,
  presetKeyToSpec,
  specToPresetKey,
} from './engine/cooldowns';

export {
  deriveCombatSnapshot,
  getSkillCooldownWarning,
  type SkillCooldownWarning,
  type SkillCooldownWarningCode,
} from './engine/deriveCombatState';

export {
  ESSENTIAL_ACTIONS,
  getEssentialActionLabel,
  inferFromCatalogTechnique,
  inferFromEssentialAction,
  inferFromSheetTechnique,
  inferFromToolPreset,
  searchSkillSuggestions,
  type EssentialActionKey,
  type EssentialActionPreset,
  type InferredSkillDefaults,
  type SkillSuggestion,
  type SkillSuggestionSource,
} from './engine/skillInference';

export {
  computeTeamActionsMax,
  computeTurnOrder,
  computeZeroOneChMax,
  countActiveByTeam,
  isAtemporalCombat,
} from './engine/turnOrder';

export {
  clearCombatSession,
  createDefaultSetupDraft,
  createDefaultSetupSlot,
  loadCombatSession,
  saveCombatSession,
} from './storage/combatStorage';

export { CombatView, type CombatViewProps } from './components/CombatView';
