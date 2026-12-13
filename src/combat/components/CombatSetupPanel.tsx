import { useState } from 'react';
import { m, translateTerrainType, useI18n } from '../../i18n';
import { calculateCharacterStats, type Character } from '../../rules';
import { MAX_COMBATANTS_PER_TEAM, TERRAIN_TYPES } from '../constants/rules';
import { COMBAT_TEST_IDS } from '../constants/ui';
import { createDefaultSetupSlot } from '../storage/combatStorage';
import type { CombatSetupDraft, CombatSetupSlot, TeamId, TerrainType } from '../types';

export interface CombatSetupPanelProps {
  readonly setupDraft: CombatSetupDraft;
  readonly characters: readonly Character[];
  readonly onChangeDraft: (next: CombatSetupDraft) => void;
  readonly onStartCombat: () => void;
}

export function CombatSetupPanel({
  setupDraft,
  characters,
  onChangeDraft,
  onStartCombat,
}: CombatSetupPanelProps) {
  useI18n();
  const [expandedAdvanced, setExpandedAdvanced] = useState<Readonly<Record<string, boolean>>>({});

  const attackerSlots = setupDraft.slots.filter((s) => s.team === 'attacker');
  const defenderSlots = setupDraft.slots.filter((s) => s.team === 'defender');

  const updateSlot = (slotId: string, updater: (slot: CombatSetupSlot) => CombatSetupSlot) => {
    onChangeDraft({
      ...setupDraft,
      slots: setupDraft.slots.map((s) => (s.id === slotId ? updater(s) : s)),
    });
  };

  const handleSelectCharacter = (slotId: string, characterId: string) => {
    if (characterId === '') {
      updateSlot(slotId, (slot) => ({
        ...slot,
        sourceCharacterId: null,
        stats: null,
        sheetTechniques: [],
      }));
      return;
    }
    const char = characters.find((c) => c.id === characterId);
    if (!char) {
      return;
    }
    const calc = calculateCharacterStats(char.stats);
    updateSlot(slotId, (slot) => ({
      ...slot,
      sourceCharacterId: char.id,
      name: char.profile.name,
      rankCode: calc.rank.code,
      stats: { ...char.stats },
      sheetTechniques: char.techniques.map((t) => ({ ...t })),
      maxVit: calc.derived.vit,
      maxCh: calc.derived.ch,
      baseVel: calc.derived.speed,
      resPercent: calc.derived.resPercent,
      basePer: calc.derived.per,
      baseRef: calc.derived.ref,
      equipmentSlotsMax: calc.specialEffects.equipmentSlots,
      intToolUsesMax: calc.specialEffects.supplementaryItems,
      oneHandedSeals: calc.specialEffects.oneHandedSeals,
    }));
  };

  const handleAddSlot = (team: TeamId) => {
    const teamSlots = setupDraft.slots.filter((s) => s.team === team);
    if (teamSlots.length >= MAX_COMBATANTS_PER_TEAM) {
      return;
    }
    const newSlot = createDefaultSetupSlot(team, teamSlots.length);
    // Ensure unique id if one was removed and re-added
    const uniqueId = `slot-${team}-${Date.now()}-${teamSlots.length + 1}`;
    onChangeDraft({
      ...setupDraft,
      slots: [...setupDraft.slots, { ...newSlot, id: uniqueId }],
    });
  };

  const handleRemoveSlot = (slotId: string, team: TeamId) => {
    const teamSlots = setupDraft.slots.filter((s) => s.team === team);
    if (teamSlots.length <= 1) {
      return;
    }
    onChangeDraft({
      ...setupDraft,
      slots: setupDraft.slots.filter((s) => s.id !== slotId),
      firstTurnInitiatorSlotId:
        setupDraft.firstTurnInitiatorSlotId === slotId
          ? null
          : setupDraft.firstTurnInitiatorSlotId,
    });
  };

  const renderSlotCard = (slot: CombatSetupSlot, teamCount: number) => {
    const showAdvanced = Boolean(expandedAdvanced[slot.id]);
    return (
      <div
        key={slot.id}
        className="combat-setup-slot"
        data-testid={COMBAT_TEST_IDS.setupSlotCard(slot.id)}
      >
        <div className="combat-setup-slot-header">
          <select
            className="combat-input"
            data-testid={COMBAT_TEST_IDS.setupSlotSourceSelect(slot.id)}
            aria-label={m.combat_setup_source_label()}
            value={slot.sourceCharacterId ?? ''}
            onChange={(e) => handleSelectCharacter(slot.id, e.target.value)}
          >
            <option value="">{m.combat_setup_source_custom()}</option>
            {characters.map((c) => (
              <option key={c.id} value={c.id}>
                {c.profile.name}
              </option>
            ))}
          </select>

          {teamCount > 1 && (
            <button
              type="button"
              className="btn btn--secondary btn--sm"
              data-testid={COMBAT_TEST_IDS.setupSlotRemoveBtn(slot.id)}
              onClick={() => handleRemoveSlot(slot.id, slot.team)}
            >
              {m.combat_setup_remove_slot()}
            </button>
          )}
        </div>

        <div className="combat-setup-grid">
          <label className="combat-field combat-field--wide">
            <span>{m.combat_setup_name_label()}</span>
            <input
              type="text"
              className="combat-input"
              data-testid={COMBAT_TEST_IDS.setupSlotNameInput(slot.id)}
              value={slot.name}
              onChange={(e) =>
                updateSlot(slot.id, (s) => ({ ...s, name: e.target.value }))
              }
            />
          </label>

          <label className="combat-field">
            <span>{m.combat_setup_vit_label()}</span>
            <input
              type="number"
              min={1}
              className="combat-input"
              data-testid={COMBAT_TEST_IDS.setupSlotVitInput(slot.id)}
              value={slot.maxVit}
              onChange={(e) =>
                updateSlot(slot.id, (s) => ({
                  ...s,
                  maxVit: Math.max(1, Number(e.target.value) || 1),
                }))
              }
            />
          </label>

          <label className="combat-field">
            <span>{m.combat_setup_ch_label()}</span>
            <input
              type="number"
              min={0}
              className="combat-input"
              data-testid={COMBAT_TEST_IDS.setupSlotChInput(slot.id)}
              value={slot.maxCh}
              onChange={(e) =>
                updateSlot(slot.id, (s) => ({
                  ...s,
                  maxCh: Math.max(0, Number(e.target.value) || 0),
                }))
              }
            />
          </label>

          <label className="combat-field">
            <span>{m.combat_setup_extra_ch_label()}</span>
            <input
              type="number"
              min={0}
              className="combat-input"
              data-testid={COMBAT_TEST_IDS.setupSlotExtraChInput(slot.id)}
              value={slot.extraChMax}
              onChange={(e) =>
                updateSlot(slot.id, (s) => ({
                  ...s,
                  extraChMax: Math.max(0, Number(e.target.value) || 0),
                }))
              }
            />
          </label>

          <label className="combat-field">
            <span>{m.combat_setup_vel_label()}</span>
            <input
              type="number"
              min={0}
              className="combat-input"
              data-testid={COMBAT_TEST_IDS.setupSlotVelInput(slot.id)}
              value={slot.baseVel}
              onChange={(e) =>
                updateSlot(slot.id, (s) => ({
                  ...s,
                  baseVel: Math.max(0, Number(e.target.value) || 0),
                }))
              }
            />
          </label>
        </div>

        <div className="combat-setup-slot-footer">
          <label className="combat-checkbox">
            <input
              type="checkbox"
              checked={slot.hasActiveCompanion}
              onChange={(e) =>
                updateSlot(slot.id, (s) => ({
                  ...s,
                  hasActiveCompanion: e.target.checked,
                }))
              }
            />
            <span>{m.combat_setup_companion_toggle()}</span>
          </label>

          <button
            type="button"
            className="btn btn--secondary btn--sm"
            onClick={() =>
              setExpandedAdvanced((prev) => ({
                ...prev,
                [slot.id]: !showAdvanced,
              }))
            }
          >
            {showAdvanced ? m.combat_collapse_details() : m.combat_expand_details()}
          </button>
        </div>

        {showAdvanced && (
          <div className="combat-setup-grid combat-setup-grid--advanced">
            <label className="combat-field">
              <span>{m.combat_setup_res_label()}</span>
              <input
                type="number"
                min={0}
                max={100}
                className="combat-input"
                value={slot.resPercent}
                onChange={(e) =>
                  updateSlot(slot.id, (s) => ({
                    ...s,
                    resPercent: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                  }))
                }
              />
            </label>
            <label className="combat-field">
              <span>{m.combat_setup_per_label()}</span>
              <input
                type="number"
                min={0}
                className="combat-input"
                value={slot.basePer}
                onChange={(e) =>
                  updateSlot(slot.id, (s) => ({
                    ...s,
                    basePer: Math.max(0, Number(e.target.value) || 0),
                  }))
                }
              />
            </label>
            <label className="combat-field">
              <span>{m.combat_setup_ref_label()}</span>
              <input
                type="number"
                min={0}
                className="combat-input"
                value={slot.baseRef}
                onChange={(e) =>
                  updateSlot(slot.id, (s) => ({
                    ...s,
                    baseRef: Math.max(0, Number(e.target.value) || 0),
                  }))
                }
              />
            </label>
            <label className="combat-field">
              <span>{m.combat_setup_int_uses_label()}</span>
              <input
                type="number"
                min={0}
                className="combat-input"
                value={slot.intToolUsesMax}
                onChange={(e) =>
                  updateSlot(slot.id, (s) => ({
                    ...s,
                    intToolUsesMax: Math.max(0, Number(e.target.value) || 0),
                  }))
                }
              />
            </label>
          </div>
        )}
      </div>
    );
  };

  return (
    <section className="panel combat-setup" data-testid={COMBAT_TEST_IDS.setupPanel}>
      <div className="combat-setup-intro">
        <h2>{m.combat_setup_heading()}</h2>
        <p className="muted">{m.combat_setup_subtitle()}</p>
      </div>

      <div className="combat-setup-teams">
        <div className="combat-setup-team">
          <div className="combat-setup-team-head">
            <h3>{m.combat_setup_team_attacker()}</h3>
            {attackerSlots.length < MAX_COMBATANTS_PER_TEAM && (
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                data-testid={COMBAT_TEST_IDS.setupAddAttackerBtn}
                onClick={() => handleAddSlot('attacker')}
              >
                {m.combat_setup_add_attacker()}
              </button>
            )}
          </div>
          {attackerSlots.map((slot) => renderSlotCard(slot, attackerSlots.length))}
        </div>

        <div className="combat-setup-team">
          <div className="combat-setup-team-head">
            <h3>{m.combat_setup_team_defender()}</h3>
            {defenderSlots.length < MAX_COMBATANTS_PER_TEAM && (
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                data-testid={COMBAT_TEST_IDS.setupAddDefenderBtn}
                onClick={() => handleAddSlot('defender')}
              >
                {m.combat_setup_add_defender()}
              </button>
            )}
          </div>
          {defenderSlots.map((slot) => renderSlotCard(slot, defenderSlots.length))}
        </div>
      </div>

      <div className="combat-setup-options">
        <label className="combat-checkbox">
          <input
            type="checkbox"
            data-testid={COMBAT_TEST_IDS.setupPrepToggle}
            checked={setupDraft.startWithPrepRound}
            onChange={(e) =>
              onChangeDraft({ ...setupDraft, startWithPrepRound: e.target.checked })
            }
          />
          <span>{m.combat_setup_prep_toggle()}</span>
        </label>

        <label className="combat-field">
          <span>{m.combat_setup_initiator_label()}</span>
          <select
            className="combat-input"
            data-testid={COMBAT_TEST_IDS.setupInitiatorSelect}
            value={setupDraft.firstTurnInitiatorSlotId ?? ''}
            onChange={(e) =>
              onChangeDraft({
                ...setupDraft,
                firstTurnInitiatorSlotId: e.target.value || null,
              })
            }
          >
            <option value="">{m.combat_setup_initiator_vel()}</option>
            {attackerSlots.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>

        <label className="combat-field">
          <span>{m.combat_setup_terrain_label()}</span>
          <select
            className="combat-input"
            data-testid={COMBAT_TEST_IDS.setupTerrainSelect}
            value={setupDraft.initialTerrain}
            onChange={(e) =>
              onChangeDraft({
                ...setupDraft,
                initialTerrain: e.target.value as TerrainType,
              })
            }
          >
            {TERRAIN_TYPES.map((t) => (
              <option key={t} value={t}>
                {translateTerrainType(t)}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="combat-setup-start-row">
        <button
          type="button"
          className="btn btn--primary combat-start-btn"
          data-testid={COMBAT_TEST_IDS.setupStartBtn}
          onClick={onStartCombat}
        >
          {m.combat_setup_start_btn()}
        </button>
      </div>
    </section>
  );
}
