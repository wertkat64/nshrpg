import type { CharacterTechnique, StatsMap } from '../rules';

export type TeamId = 'attacker' | 'defender';
export type CombatantStatus = 'active' | 'defeated' | 'fled';
export type CombatTokenKind = 'skill' | 'passive' | 'tool' | 'essential' | 'custom';

export type CooldownKind =
  | 'NONE'
  | 'INTERVAL_ROUNDS'
  | 'POST_EFFECT_ROUNDS'
  | 'PER_COMBAT';

export type CooldownPresetKey =
  | 'NONE'
  | 'EVERY_2_ROUNDS'
  | 'EVERY_3_ROUNDS'
  | 'EVERY_4_ROUNDS'
  | 'ONCE_PER_COMBAT'
  | 'TWICE_PER_COMBAT'
  | 'POST_EFFECT_2_ROUNDS'
  | 'POST_EFFECT_3_ROUNDS';

export interface CooldownSpec {
  readonly kind: CooldownKind;
  readonly intervalRounds: number;
  readonly maxUsesPerCombat: number | null;
}

export interface CombatantRosterEntry {
  readonly id: string;
  readonly team: TeamId;
  readonly joinOrder: number;
  readonly sourceCharacterId: string | null;
  readonly name: string;
  readonly rankCode: string;
  readonly stats: StatsMap | null;
  readonly sheetTechniques: readonly CharacterTechnique[];
  readonly maxVit: number;
  readonly maxCh: number;
  readonly extraChMax: number;
  readonly baseVel: number;
  readonly intToolUsesMax: number;
  readonly startedSoloVsMultiple: boolean;
}

export interface CombatLogToken {
  readonly id: string;
  readonly skillKey: string;
  readonly label: string;
  readonly kind: CombatTokenKind;
  readonly chCost: number;
  readonly cooldownSpec: CooldownSpec;
  readonly endedAtRound: number | null;
  readonly consumesAction: boolean;
  readonly consumesNca?: boolean;
  readonly consumesIntTool: boolean;
  readonly isFleeAction: boolean;
}

export interface CombatLogEntry {
  readonly id: string;
  readonly round: number;
  readonly combatantId: string;
  readonly skillKey: string;
  readonly skillName: string;
  readonly tokens?: readonly CombatLogToken[];
  readonly chCost: number;
  readonly extraChCost: number;
  readonly damageTaken: number;
  readonly healAmount?: number;
  readonly cooldownSpec: CooldownSpec;
  readonly endedAtRound: number | null;
  readonly consumesAction: boolean;
  readonly consumesNca?: boolean;
  readonly consumesIntTool: boolean;
  readonly isFleeAction: boolean;
}

export interface CombatSessionState {
  readonly round: number;
  readonly firstTurnInitiatorId: string | null;
  readonly roundTurnOrder: readonly string[];
  readonly activeTurnIndex: number;
  readonly roster: readonly CombatantRosterEntry[];
  readonly entries: readonly CombatLogEntry[];
}

export interface DerivedActiveCooldown {
  readonly entryId: string;
  readonly tokenId?: string;
  readonly skillKey: string;
  readonly skillName: string;
  readonly spec: CooldownSpec;
  readonly usedAtRound: number;
  readonly endedAtRound: number | null;
  readonly usesCount: number;
  readonly isSustainedActive: boolean;
  readonly isExhausted: boolean;
  readonly availableAtRound: number | null;
  readonly roundsRemaining: number;
}

export interface DerivedTrackedUse {
  readonly key: string;
  readonly label: string;
  readonly kind: CombatTokenKind;
  readonly usesCount: number;
  readonly lastUsedRound: number;
  readonly maxUsesPerCombat: number | null;
  readonly isExhausted: boolean;
}

export interface DerivedCombatantState extends CombatantRosterEntry {
  readonly currentVit: number;
  readonly totalDamageTaken: number;
  readonly totalHealingReceived: number;
  readonly currentCh: number;
  readonly totalChSpent: number;
  readonly extraChRemaining: number;
  readonly extraChSpent: number;
  readonly status: CombatantStatus;
  readonly zeroOneChMax: number;
  readonly zeroOneChUsed: number;
  readonly zeroOneChRemaining: number;
  readonly ncaMax: number;
  readonly ncaUsed: number;
  readonly ncaRemaining: number;
  readonly intToolUsesUsed: number;
  readonly intToolUsesRemaining: number;
  readonly activeCooldowns: readonly DerivedActiveCooldown[];
  readonly trackedUses: readonly DerivedTrackedUse[];
  readonly isSaigoLowCh: boolean;
  readonly isSaigoZeroCh: boolean;
}

export interface DerivedTeamRoundState {
  readonly actionsMax: number;
  readonly actionsUsed: number;
  readonly actionsRemaining: number;
}

export interface DerivedCombatSnapshot {
  readonly combatants: readonly DerivedCombatantState[];
  readonly combatantsById: Readonly<Record<string, DerivedCombatantState>>;
  readonly teams: Readonly<Record<TeamId, DerivedTeamRoundState>>;
  readonly activeTurnCombatantId: string;
  readonly isAtemporal: boolean;
}

export interface CombatSetupSlot {
  readonly id: string;
  readonly team: TeamId;
  readonly sourceCharacterId: string | null;
  readonly name: string;
  readonly rankCode: string;
  readonly stats: StatsMap | null;
  readonly sheetTechniques: readonly CharacterTechnique[];
  readonly maxVit: number;
  readonly maxCh: number;
  readonly extraChMax: number;
  readonly baseVel: number;
  readonly intToolUsesMax: number;
}

export interface CombatSetupDraft {
  readonly slots: readonly CombatSetupSlot[];
  readonly firstTurnInitiatorSlotId: string | null;
}

export interface CombatStateWithUndo {
  readonly session: CombatSessionState | null;
  readonly undoStack: readonly CombatSessionState[];
}

export interface StoredCombatEnvelope {
  readonly version: number;
  readonly updatedAt: string;
  readonly session: CombatSessionState | null;
  readonly setupDraft: CombatSetupDraft;
}
