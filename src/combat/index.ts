import './styles/combat.css';

export type {
  ActiveStatusEffect,
  CombatantState,
  CombatAngleCoverage,
  CombatDefenseMode,
  CombatLogEntry,
  CombatPhase,
  CombatPosition,
  CombatResolutionMode,
  CombatRoundRecord,
  CombatSessionState,
  CombatSetupDraft,
  CombatSetupSlot,
  CombatStateWithUndo,
  CombatToolItem,
  CooldownKind,
  CooldownSpec,
  DamageCalculationBreakdown,
  DamageCalculationInput,
  DamageNature,
  ElementType,
  StatusCategory,
  StoredCombatEnvelope,
  TeamId,
  TeamRoundState,
  TerrainType,
  TrackedCooldown,
} from './types';

export { COMBAT_TEST_IDS } from './constants/ui';

export {
  combatReducer,
  type CombatAction,
} from './engine/combatReducer';

export {
  evaluateCooldownStatus,
  extractCatalogCooldownPresets,
  formatCooldownSpecShort,
} from './engine/cooldowns';

export { calculateClashAndDamage } from './engine/damage';

export {
  computeEffectivePer,
  computeEffectiveRef,
  computeEffectiveVel,
  computeTeamActionsMax,
  computeTurnOrder,
  computeZeroOneChMax,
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
