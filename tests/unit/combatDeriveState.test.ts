import { describe, expect, it } from 'vitest';
import { COOLDOWN_PRESETS } from '../../src/combat/constants/rules';
import {
  deriveCombatSnapshot,
  getSkillCooldownWarning,
} from '../../src/combat/engine/deriveCombatState';
import type {
  CombatLogEntry,
  CombatSessionState,
  CombatantRosterEntry,
} from '../../src/combat/types';

function makeRoster(): CombatantRosterEntry[] {
  return [
    {
      id: 'atk-1',
      team: 'attacker',
      joinOrder: 0,
      sourceCharacterId: null,
      name: 'Ark',
      rankCode: 'CHUNIN',
      stats: null,
      sheetTechniques: [],
      maxVit: 1825,
      maxCh: 700,
      extraChMax: 100,
      baseVel: 8,
      intToolUsesMax: 3,
      startedSoloVsMultiple: false,
    },
    {
      id: 'def-1',
      team: 'defender',
      joinOrder: 1,
      sourceCharacterId: null,
      name: 'Sasui',
      rankCode: 'CHUNIN',
      stats: null,
      sheetTechniques: [],
      maxVit: 2500,
      maxCh: 775,
      extraChMax: 0,
      baseVel: 9,
      intToolUsesMax: 3,
      startedSoloVsMultiple: false,
    },
  ];
}

function makeEntry(overrides: Partial<CombatLogEntry> = {}): CombatLogEntry {
  return {
    id: 'log-1',
    round: 1,
    combatantId: 'atk-1',
    skillKey: 'toppa',
    skillName: 'Fūton: Toppa',
    chCost: 30,
    extraChCost: 0,
    damageTaken: 0,
    cooldownSpec: COOLDOWN_PRESETS.NONE,
    endedAtRound: null,
    consumesAction: true,
    consumesIntTool: false,
    isFleeAction: false,
    ...overrides,
  };
}

describe('combatDeriveState (SUMIF engine)', () => {
  it('subtracts damageTaken from the row combatantId and marks defeated/fled statuses', () => {
    const roster = makeRoster();
    const session: CombatSessionState = {
      round: 1,
      firstTurnInitiatorId: null,
      roundTurnOrder: ['def-1', 'atk-1'],
      activeTurnIndex: 0,
      roster,
      entries: [
        makeEntry({
          id: 'e1',
          combatantId: 'def-1',
          skillKey: 'essential:take-damage',
          skillName: 'Recibe daño',
          chCost: 0,
          damageTaken: 438,
          consumesAction: false,
        }),
        makeEntry({
          id: 'e2',
          combatantId: 'def-1',
          skillKey: 'essential:take-damage',
          skillName: 'Recibe daño',
          chCost: 0,
          damageTaken: 2100,
          consumesAction: false,
        }),
      ],
    };

    const snap = deriveCombatSnapshot(session);
    expect(snap.combatantsById['def-1']!.currentVit).toBe(0);
    expect(snap.combatantsById['def-1']!.totalDamageTaken).toBe(2538);
    expect(snap.combatantsById['def-1']!.status).toBe('defeated');
    expect(snap.combatantsById['atk-1']!.currentVit).toBe(1825);
    expect(snap.combatantsById['atk-1']!.status).toBe('active');

    const fleeSession: CombatSessionState = {
      ...session,
      entries: [
        makeEntry({
          id: 'e-flee',
          combatantId: 'atk-1',
          skillKey: 'essential:flee',
          skillName: 'Huir',
          chCost: 0,
          consumesAction: false,
          isFleeAction: true,
        }),
      ],
    };
    const fleeSnap = deriveCombatSnapshot(fleeSession);
    expect(fleeSnap.combatantsById['atk-1']!.status).toBe('fled');
  });

  it('derives Base CH, Extra CH, and dynamically recomputes on row edit/delete', () => {
    const roster = makeRoster();
    const baseSession: CombatSessionState = {
      round: 1,
      firstTurnInitiatorId: null,
      roundTurnOrder: ['def-1', 'atk-1'],
      activeTurnIndex: 0,
      roster,
      entries: [
        makeEntry({ id: 'e1', combatantId: 'atk-1', chCost: 50, extraChCost: 100 }),
        makeEntry({ id: 'e2', combatantId: 'atk-1', chCost: 20, extraChCost: 0 }),
      ],
    };

    const snap1 = deriveCombatSnapshot(baseSession);
    expect(snap1.combatantsById['atk-1']!.extraChRemaining).toBe(0);
    expect(snap1.combatantsById['atk-1']!.currentCh).toBe(630);

    // Deleting e1 restores 100 extra CH + 50 base CH
    const afterDelete = deriveCombatSnapshot({
      ...baseSession,
      entries: baseSession.entries.filter((e) => e.id !== 'e1'),
    });
    expect(afterDelete.combatantsById['atk-1']!.extraChRemaining).toBe(100);
    expect(afterDelete.combatantsById['atk-1']!.currentCh).toBe(680);
  });

  it('enforces team action caps for 1v1, 2v2 R1=3, R2=5, and 2v2->1v1 contraction', () => {
    const twoVTwoRoster: CombatantRosterEntry[] = [
      ...makeRoster(),
      { ...makeRoster()[0]!, id: 'atk-2', team: 'attacker', joinOrder: 2, name: 'A2' },
      { ...makeRoster()[1]!, id: 'def-2', team: 'defender', joinOrder: 3, name: 'D2' },
    ];

    const r1Snap = deriveCombatSnapshot({
      round: 1,
      firstTurnInitiatorId: null,
      roundTurnOrder: ['def-1', 'def-2', 'atk-1', 'atk-2'],
      activeTurnIndex: 0,
      roster: twoVTwoRoster,
      entries: [makeEntry({ id: 'e1', round: 1, combatantId: 'atk-1', consumesAction: true })],
    });
    expect(r1Snap.teams.attacker.actionsMax).toBe(3);
    expect(r1Snap.teams.attacker.actionsRemaining).toBe(2);

    // Knock out atk-2 and def-2 during Round 2 -> Round 2 stays 5 actions (active at start of R2)
    const r2Entries: CombatLogEntry[] = [
      makeEntry({ id: 'k1', round: 2, combatantId: 'atk-2', damageTaken: 1825, consumesAction: false }),
      makeEntry({ id: 'k2', round: 2, combatantId: 'def-2', damageTaken: 2500, consumesAction: false }),
    ];
    const r2Snap = deriveCombatSnapshot({
      round: 2,
      firstTurnInitiatorId: null,
      roundTurnOrder: ['def-1', 'def-2', 'atk-1', 'atk-2'],
      activeTurnIndex: 0,
      roster: twoVTwoRoster,
      entries: r2Entries,
    });
    expect(r2Snap.teams.attacker.actionsMax).toBe(5);
    expect(r2Snap.teams.defender.actionsMax).toBe(5);

    // At start of Round 3, only 1v1 remains -> contracts back to 3 actions per team
    const r3Snap = deriveCombatSnapshot({
      round: 3,
      firstTurnInitiatorId: null,
      roundTurnOrder: ['def-1', 'atk-1'],
      activeTurnIndex: 0,
      roster: twoVTwoRoster,
      entries: r2Entries,
    });
    expect(r3Snap.teams.attacker.actionsMax).toBe(3);
    expect(r3Snap.teams.defender.actionsMax).toBe(3);
  });

  it('tracks 0/1 CH quota (2/2 vs 4/4 solo) ignoring consumesAction=false rows and tracks INT tools', () => {
    const soloRoster: CombatantRosterEntry[] = [
      { ...makeRoster()[0]!, id: 'atk-1', startedSoloVsMultiple: true },
      { ...makeRoster()[1]!, id: 'def-1', startedSoloVsMultiple: false },
      { ...makeRoster()[1]!, id: 'def-2', joinOrder: 2, name: 'Def2', startedSoloVsMultiple: false },
    ];

    const session: CombatSessionState = {
      round: 1,
      firstTurnInitiatorId: null,
      roundTurnOrder: ['def-1', 'def-2', 'atk-1'],
      activeTurnIndex: 0,
      roster: soloRoster,
      entries: [
        makeEntry({ id: 'e1', combatantId: 'atk-1', chCost: 1, consumesAction: true }),
        makeEntry({
          id: 'e2',
          combatantId: 'atk-1',
          skillKey: 'essential:take-damage',
          skillName: 'Recibe daño',
          chCost: 0,
          damageTaken: 100,
          consumesAction: false,
        }),
        makeEntry({
          id: 'e3',
          combatantId: 'atk-1',
          skillKey: 'tool-kemuridama',
          skillName: 'Kemuridama',
          chCost: 0,
          consumesAction: true,
          consumesIntTool: true,
        }),
      ],
    };

    const snap = deriveCombatSnapshot(session);
    expect(snap.combatantsById['atk-1']!.zeroOneChMax).toBe(4);
    expect(snap.combatantsById['atk-1']!.zeroOneChUsed).toBe(2);
    expect(snap.combatantsById['atk-1']!.zeroOneChRemaining).toBe(2);
    expect(snap.combatantsById['atk-1']!.intToolUsesRemaining).toBe(2);
    expect(snap.combatantsById['def-1']!.zeroOneChMax).toBe(2);

    // Deleting INT tool row restores intToolUsesRemaining to 3
    const afterDelete = deriveCombatSnapshot({
      ...session,
      entries: session.entries.filter((e) => e.id !== 'e3'),
    });
    expect(afterDelete.combatantsById['atk-1']!.intToolUsesRemaining).toBe(3);
    expect(afterDelete.combatantsById['atk-1']!.zeroOneChRemaining).toBe(3);
  });

  it('derives active cooldowns and non-blocking same-round / on-CD warnings', () => {
    const roster = makeRoster();
    const session: CombatSessionState = {
      round: 1,
      firstTurnInitiatorId: null,
      roundTurnOrder: ['def-1', 'atk-1'],
      activeTurnIndex: 0,
      roster,
      entries: [
        makeEntry({
          id: 'e1',
          round: 1,
          combatantId: 'atk-1',
          skillKey: 'toppa',
          skillName: 'Toppa',
          chCost: 30,
          cooldownSpec: COOLDOWN_PRESETS.EVERY_3_ROUNDS,
          consumesAction: true,
        }),
        makeEntry({
          id: 'e2',
          round: 1,
          combatantId: 'atk-1',
          skillKey: 'kunai',
          skillName: 'Kunai',
          chCost: 0,
          cooldownSpec: COOLDOWN_PRESETS.NONE,
          consumesAction: true,
        }),
      ],
    };

    const snap = deriveCombatSnapshot(session);
    const atk = snap.combatantsById['atk-1']!;
    expect(atk.activeCooldowns).toHaveLength(1);
    expect(atk.activeCooldowns[0]).toMatchObject({
      skillKey: 'toppa',
      availableAtRound: 4,
    });

    expect(
      getSkillCooldownWarning(atk, 'toppa', 'Toppa', session.entries, 1)?.code,
    ).toBe('ON_COOLDOWN');
    expect(
      getSkillCooldownWarning(atk, 'kunai', 'Kunai', session.entries, 1)?.code,
    ).toBe('ALREADY_USED_THIS_ROUND');
    expect(
      getSkillCooldownWarning(atk, 'other', 'Other', session.entries, 1),
    ).toBeNull();
  });

  it('tracks passives, per-combat uses, and per-token cooldowns on combo entries (e.g. Defender + Joubu)', () => {
    const roster = makeRoster();
    const session: CombatSessionState = {
      round: 1,
      firstTurnInitiatorId: null,
      roundTurnOrder: ['def-1', 'atk-1'],
      activeTurnIndex: 0,
      roster,
      entries: [
        makeEntry({
          id: 'e-combo',
          round: 1,
          combatantId: 'atk-1',
          skillKey: 'essential:defend',
          skillName: 'Defender / Bloqueo + Joubu',
          tokens: [
            {
              id: 't1',
              skillKey: 'essential:defend',
              label: 'Defender / Bloqueo',
              kind: 'essential',
              chCost: 0,
              cooldownSpec: COOLDOWN_PRESETS.NONE,
              endedAtRound: null,
              consumesAction: false,
              consumesIntTool: false,
              isFleeAction: false,
            },
            {
              id: 't2',
              skillKey: 'sheet-joubu',
              label: 'Joubu',
              kind: 'passive',
              chCost: 0,
              cooldownSpec: COOLDOWN_PRESETS.ONCE_PER_COMBAT,
              endedAtRound: null,
              consumesAction: false,
              consumesIntTool: false,
              isFleeAction: false,
            },
          ],
          chCost: 0,
          consumesAction: false,
          consumesIntTool: false,
        }),
      ],
    };

    const snap = deriveCombatSnapshot(session);
    const atk = snap.combatantsById['atk-1']!;
    expect(snap.teams.attacker.actionsRemaining).toBe(3);
    expect(atk.activeCooldowns).toHaveLength(1);
    expect(atk.activeCooldowns[0]).toMatchObject({
      skillKey: 'sheet-joubu',
      skillName: 'Joubu',
      isExhausted: true,
    });
    expect(atk.trackedUses).toHaveLength(1);
    expect(atk.trackedUses[0]).toMatchObject({
      key: 'sheet-joubu',
      label: 'Joubu',
      kind: 'passive',
      usesCount: 1,
      maxUsesPerCombat: 1,
      isExhausted: true,
    });
    expect(
      getSkillCooldownWarning(atk, 'sheet-joubu', 'Joubu', session.entries, 1)?.code,
    ).toBe('EXHAUSTED');
  });

  it('tracks 1/round NCA quota per combatant in their own round while passives, defenses, and damage stay free', () => {
    const roster = makeRoster();
    const session: CombatSessionState = {
      round: 1,
      firstTurnInitiatorId: null,
      roundTurnOrder: ['def-1', 'atk-1'],
      activeTurnIndex: 0,
      roster,
      entries: [
        makeEntry({
          id: 'e-passive',
          round: 1,
          combatantId: 'atk-1',
          skillKey: 'sheet-joubu',
          skillName: 'Joubu',
          chCost: 0,
          consumesAction: false,
          consumesNca: false,
        }),
        makeEntry({
          id: 'e-dmg',
          round: 1,
          combatantId: 'atk-1',
          skillKey: 'essential:take-damage',
          skillName: 'Recibe daño',
          chCost: 0,
          damageTaken: 100,
          consumesAction: false,
          consumesNca: false,
        }),
        makeEntry({
          id: 'e-nca',
          round: 1,
          combatantId: 'atk-1',
          skillKey: 'tool-kibaku-fuuda',
          skillName: 'Kibaku Fūda',
          chCost: 1,
          consumesAction: false,
          consumesNca: true,
          consumesIntTool: true,
        }),
      ],
    };

    const snapR1 = deriveCombatSnapshot(session);
    expect(snapR1.teams.attacker.actionsRemaining).toBe(3);
    expect(snapR1.combatantsById['atk-1']!.ncaUsed).toBe(1);
    expect(snapR1.combatantsById['atk-1']!.ncaRemaining).toBe(0);
    expect(snapR1.combatantsById['def-1']!.ncaRemaining).toBe(1);

    // Next round resets per-round NCA quota back to 1/1
    const snapR2 = deriveCombatSnapshot({ ...session, round: 2 });
    expect(snapR2.combatantsById['atk-1']!.ncaUsed).toBe(0);
    expect(snapR2.combatantsById['atk-1']!.ncaRemaining).toBe(1);
  });

  it('applies healing chronologically, clamps VIT at maxVit without overheal buffer, and restores VIT on edit', () => {
    const roster = makeRoster(); // def-1 has maxVit 2500
    const session: CombatSessionState = {
      round: 3,
      firstTurnInitiatorId: null,
      roundTurnOrder: ['def-1', 'atk-1'],
      activeTurnIndex: 0,
      roster,
      entries: [
        makeEntry({
          id: 'e1',
          round: 1,
          combatantId: 'def-1',
          skillKey: 'essential:take-damage',
          skillName: 'Recibe daño',
          chCost: 0,
          damageTaken: 400,
          consumesAction: false,
        }),
        makeEntry({
          id: 'e2',
          round: 2,
          combatantId: 'def-1',
          skillKey: 'general/iryo-ninjutsu/shousen-no-jutsu',
          skillName: 'Shousen no Jutsu',
          chCost: 30,
          damageTaken: 0,
          healAmount: 650, // Overheals 2100 + 650 -> clamps at 2500
          consumesAction: true,
        }),
        makeEntry({
          id: 'e3',
          round: 3,
          combatantId: 'def-1',
          skillKey: 'essential:take-damage',
          skillName: 'Recibe daño',
          chCost: 0,
          damageTaken: 300, // 2500 - 300 = 2200 (not 2450!)
          consumesAction: false,
        }),
      ],
    };

    const snap = deriveCombatSnapshot(session);
    expect(snap.combatantsById['def-1']!.currentVit).toBe(2200);
    expect(snap.combatantsById['def-1']!.totalHealingReceived).toBe(650);
    expect(snap.combatantsById['def-1']!.currentCh).toBe(745);
  });
});
