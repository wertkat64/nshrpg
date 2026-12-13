import type { CharacterTechnique, StatsMap } from '../rules';

export type TeamId = 'attacker' | 'defender';
export type CombatPhase = 'setup' | 'prep' | 'active' | 'finished';
export type ElementType = 'NONE' | 'KATON' | 'SUITON' | 'FUUTON' | 'RAITON' | 'DOTON';
export type DamageNature = 'TANGIBLE' | 'INTERNAL' | 'INTANGIBLE' | 'MENTAL' | 'INDIRECT';
export type TerrainType =
  | 'NONE'
  | 'DESTROYED'
  | 'ELEVATED'
  | 'WET'
  | 'FLOODED'
  | 'SUBMERGED'
  | 'FIRE'
  | 'MUDDY'
  | 'TURBULENCE';
export type CombatPosition = 'GROUND' | 'ELEVATED' | 'FLYING';

export type CooldownKind =
  | 'NONE' // Explicitly allowed multiple times in same round
  | 'PER_ROUND' // Default 3.3.3: 1 use per round (interval = 1)
  | 'INTERVAL_ROUNDS' // 1 use every N rounds (N = 2, 3, 4...)
  | 'POST_EFFECT_ROUNDS' // Sustained effect; N rounds CD starts after endedAtRound
  | 'PER_COMBAT'; // Max M uses per combat (1xc, 2xc, 3xc...)

export interface CooldownSpec {
  readonly kind: CooldownKind;
  readonly intervalRounds: number; // 1 for PER_ROUND, 2..4 for INTERVAL/POST_EFFECT, 0 for NONE
  readonly maxUsesPerCombat: number | null;
}

export interface TrackedCooldown {
  readonly id: string;
  readonly skillKey: string; // Catalog ID or normalized technique+variant key
  readonly skillName: string;
  readonly variantLabel: string; // e.g. 'Uso 1' (Rule 3.3.3.1 independent CDs)
  readonly spec: CooldownSpec;
  readonly usedAtRound: number;
  readonly endedAtRound: number | null; // null while POST_EFFECT_ROUNDS is still sustained/active
  readonly usesCount: number;
}

export interface CombatToolItem {
  readonly id: string;
  readonly name: string;
  readonly sizeSlots: 0 | 1 | 2;
  readonly equipped: boolean;
  readonly chakraCost: number;
  readonly consumesAction: boolean;
  readonly consumesIntPool: boolean;
  readonly usesRemaining: number | null; // null = unlimited
  readonly maxUses: number | null;
  readonly isChakraBooster: boolean;
}

export type StatusCategory = 'CROWD_CONTROL' | 'INDIRECT_DAMAGE' | 'ALTERED_STATE' | 'BUFF';

export interface ActiveStatusEffect {
  readonly id: string;
  readonly name: string;
  readonly category: StatusCategory;
  readonly remainingActions: number | null; // Default 2 general actions (Rule 11.6)
  readonly tickDamage: number; // For indirects (e.g. 63 dmg/action)
  readonly velModifier: number; // e.g. -1 (Wet), -2 (Muddy)
  readonly perModifier: number; // e.g. -2 (Blindness), -1 (Deafness)
  readonly refModifier: number;
}

export interface CombatantState {
  readonly id: string;
  readonly team: TeamId;
  readonly joinOrder: number;
  readonly joinedAtRound: number; // 1 for initial roster; >1 for Irrumpir (Rule 3.2.4)
  readonly sourceCharacterId: string | null;
  readonly name: string;
  readonly rankCode: string;
  readonly stats: StatsMap | null; // Present when loaded from saved Character (for live formula eval)
  readonly sheetTechniques: readonly CharacterTechnique[];

  // Core combat pools
  readonly maxVit: number;
  readonly currentVit: number;
  readonly totalDamageTaken: number;
  readonly unhealableDamageTaken: number; // Mental dmg (6.1) + Saigo 0-CH burn (4.1)
  readonly barrierVit: number; // Degradable VIT / armor shield (7.3.4)
  readonly passiveDefense: number; // Replaced by last skill/item (9.5.3)

  readonly maxCh: number;
  readonly currentCh: number;
  readonly totalChSpent: number;
  readonly extraChMax: number; // CALCGOAT EXTRA reserve
  readonly extraChRemaining: number;
  readonly extraChSpent: number;
  readonly blockedChakra: number; // Auto-recovers at end of round (11.5.10)
  readonly chakraBoosterUsed: boolean; // Max 1 booster type per combat (6.5.7)
  readonly activeChakraSkillName: string | null; // Max 1 active at a time (7.15)

  // Speed, perception, reflexes & tie-breakers
  readonly baseVel: number;
  readonly evasionVelLost: number; // Permanent -1 VEL per evaded tile (COMANDOS: Evadir)
  readonly movementTilesRemaining: number; // Resets each round to effectiveVel (3.3.4)
  readonly resPercent: number;
  readonly basePer: number;
  readonly baseRef: number;
  readonly oneHandedSeals: boolean;
  readonly turnPriorityPassive: boolean; // Rule 3.2 tie-breaker #2
  readonly turnPrioritySkill: boolean; // Rule 3.2 tie-breaker #3

  // Limbs, position, companions & status flags
  readonly position: CombatPosition;
  readonly disabledArms: 0 | 1 | 2; // +50% / +100% seal CH penalty (11.5.1)
  readonly disabledLegs: 0 | 1 | 2; // 50% / 0% physical VEL (11.5.1)
  readonly hasActiveCompanion: boolean; // Grants team +1 companion bonus action (13.3)
  readonly companionName: string;
  readonly companionVit: number;
  readonly companionMaxVit: number;
  readonly status: 'active' | 'defeated' | 'fled';
  readonly hasRevivedInCombat: boolean; // Max 1 revive per combat (7.11.3)
  readonly ccImmuneUntilOwnTurnEnd: boolean; // Rule 11.4.3

  // Per-round / per-turn personal counters
  readonly startedSoloVsMultiple: boolean; // True ONLY if team started Round 1 with 1 vs >=2 (2.5.2)
  readonly hadAllyJoinMidCombat: boolean; // Immediately revokes solo +2 0/1 CH bonus (2.5.3)
  readonly zeroOneChUsedThisRound: number;
  readonly ncaUsedThisTurn: boolean; // Max 1 non-exempt NCA per own turn (2.4)
  readonly highPerRef56UsedThisRound: number; // Rule 8.11
  readonly highPerRef4UsedThisRound: number; // Rule 8.11

  // Tools & Cooldowns
  readonly equipmentSlotsMax: number; // 1 + floor(FUE)
  readonly intToolUsesMax: number; // floor(INT)
  readonly intToolUsesRemaining: number;
  readonly tools: readonly CombatToolItem[];
  readonly cooldowns: readonly TrackedCooldown[];
  readonly statuses: readonly ActiveStatusEffect[];
}

export interface TeamRoundState {
  readonly actionsMax: number; // 3 (R1 or 1v1) | 5 (R2+ group)
  readonly actionsRemaining: number;
  readonly companionBonusRemaining: 0 | 1; // Rule 13.3
  readonly companionActionsUsedThisRound: number;
  readonly intangibleUsedThisRound: number; // Max 2 (1v1) | 3 (group) per Rule 2.8
}

export type CombatResolutionMode = 'NORMAL' | 'ANTICIPATED' | 'NULLIFIED' | 'REFLECTED';

export interface CombatLogEntry {
  readonly id: string;
  readonly round: number;
  readonly actorId: string;
  readonly actorName: string;
  readonly targetId: string | null;
  readonly kind: 'SKILL' | 'TOOL' | 'DAMAGE' | 'HEAL' | 'PASS_TURN' | 'ROUND_START' | 'STATUS';
  readonly skillName: string;
  readonly variantLabel: string;
  readonly resolution: CombatResolutionMode;
  readonly actionsSpent: number;
  readonly baseChakraCost: number;
  readonly actualChakraCost: number; // 0 if ANTICIPATED (7.5.3); includes Saigo / arm seal modifiers
  readonly extraChakraSpent: number;
  readonly damageDealtOrTaken: number;
  readonly saigoBurnDamage: number;
  readonly cooldownLabel: string;
  readonly notes: string;
  readonly affectsOpponent: boolean; // Drives Rule 3.1.3 round CD qualification
}

export interface CombatRoundRecord {
  readonly round: number;
  readonly countedForCooldown: boolean; // Rule 3.1.3
}

export interface CombatSessionState {
  readonly phase: CombatPhase;
  readonly round: number; // 0 during 'prep', >= 1 during 'active'
  readonly firstTurnInitiatorId: string | null; // Rule 1.1 Round 1 override
  readonly turnOrder: readonly string[]; // Ordered combatant IDs for current round
  readonly activeTurnIndex: number;
  readonly roundHadOpponentInteraction: boolean;
  readonly consecutiveInactiveRounds: number; // Rule 4.10 warning at 3
  readonly completedRounds: readonly CombatRoundRecord[];
  readonly terrain: TerrainType;
  readonly terrainRemainingRounds: number;
  readonly teams: Readonly<Record<TeamId, TeamRoundState>>;
  readonly combatants: readonly CombatantState[];
  readonly log: readonly CombatLogEntry[];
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
  readonly resPercent: number;
  readonly basePer: number;
  readonly baseRef: number;
  readonly equipmentSlotsMax: number;
  readonly intToolUsesMax: number;
  readonly oneHandedSeals: boolean;
  readonly turnPriorityPassive: boolean;
  readonly turnPrioritySkill: boolean;
  readonly hasActiveCompanion: boolean;
  readonly companionName: string;
  readonly companionMaxVit: number;
}

export interface CombatSetupDraft {
  readonly slots: readonly CombatSetupSlot[];
  readonly startWithPrepRound: boolean;
  readonly firstTurnInitiatorSlotId: string | null;
  readonly initialTerrain: TerrainType;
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

export type CombatDefenseMode =
  | 'NONE'
  | 'BLOCK_DEFENSE'
  | 'EVASION'
  | 'COUNTERATTACK';

export type CombatAngleCoverage = 'COVERED' | 'UNCOVERED';

export interface DamageCalculationInput {
  readonly rawAttackDamage: number;
  readonly attackNature: DamageNature;
  readonly attackElement: ElementType;
  readonly attackPerOrRefRequired: number;
  readonly isAoE: boolean;
  readonly isPiercing: boolean;
  readonly reduceDefensePercent: number;
  readonly ignoreDefensePercent: number;

  readonly defenseMode: CombatDefenseMode;
  readonly rawDefenseValue: number;
  readonly defenseElement: ElementType;
  readonly persistentFieldDefense: number;
  readonly defenderPerOrRef: number;
  readonly angleCoverage: CombatAngleCoverage;

  readonly terrain: TerrainType;
  readonly targetIsGrounded: boolean;
  readonly targetBarrierVit: number;
  readonly targetPassiveDefense: number;
  readonly targetResPercent: number;
  readonly targetCurrentVitBeforeHit: number;
  readonly targetMaxVit: number;
  readonly targetHasCounterSkill: boolean;
  readonly counterAttackDamage: number;
}

export interface DamageCalculationBreakdown {
  readonly attackAfterElementAndTerrain: number;
  readonly defenseAfterElement: number;
  readonly effectiveDefenseValue: number;
  readonly perRefDeficit: number;
  readonly evasionHitRatio: number;
  readonly counterTriggered: boolean;
  readonly counterSurplusDamageToAttacker: number;
  readonly damageAfterActiveDefense: number;
  readonly barrierAbsorbed: number;
  readonly passiveDefenseAbsorbed: number;
  readonly resPercentApplied: number;
  readonly resAbsorbed: number;
  readonly finalHpDamage: number;
  readonly isCcThreshold50Met: boolean;
  readonly isCcThreshold25Met: boolean;
  readonly canAmputateArmBeforeHit: boolean;
  readonly canAmputateLegBeforeHit: boolean;
}
