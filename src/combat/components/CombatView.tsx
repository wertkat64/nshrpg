import { useState } from 'react';
import { m, useI18n } from '../../i18n';
import type { Character } from '../../rules';
import { COMBAT_TEST_IDS } from '../constants/ui';
import type { CombatAction } from '../engine/combatReducer';
import type { CombatSetupDraft, CombatStateWithUndo } from '../types';
import { ActionLoggerSheet, type LogSkillPayload } from './ActionLoggerSheet';
import { CombatantCard } from './CombatantCard';
import { CombatHeaderBar } from './CombatHeaderBar';
import { CombatSetupPanel } from './CombatSetupPanel';
import { CombatTimelinePanel } from './CombatTimelinePanel';
import { DamageLoggerSheet, type DamageLoggerPayload } from './DamageLoggerSheet';

export interface CombatViewProps {
  readonly combatState: CombatStateWithUndo;
  readonly setupDraft: CombatSetupDraft;
  readonly characters: readonly Character[];
  readonly onDispatch: (action: CombatAction) => void;
  readonly onChangeSetupDraft: (next: CombatSetupDraft) => void;
}

export function CombatView({
  combatState,
  setupDraft,
  characters,
  onDispatch,
  onChangeSetupDraft,
}: CombatViewProps) {
  useI18n();
  const [actionModalActorId, setActionModalActorId] = useState<string | null>(null);
  const [isDamageModalOpen, setIsDamageModalOpen] = useState(false);

  const session = combatState.session;

  if (!session) {
    return (
      <div className="combat-root" data-testid={COMBAT_TEST_IDS.viewRoot}>
        <CombatSetupPanel
          setupDraft={setupDraft}
          characters={characters}
          onChangeDraft={onChangeSetupDraft}
          onStartCombat={() => onDispatch({ type: 'START_COMBAT', setup: setupDraft })}
        />
      </div>
    );
  }

  const activeCombatantId =
    session.turnOrder[session.activeTurnIndex] ?? session.combatants[0]?.id ?? '';
  const attackers = session.combatants.filter((c) => c.team === 'attacker');
  const defenders = session.combatants.filter((c) => c.team === 'defender');
  const isOneVsOne = session.combatants.length <= 2;

  const handleSkillSubmit = (payload: LogSkillPayload) => {
    onDispatch({
      type: 'LOG_SKILL_ACTION',
      ...payload,
    });
  };

  const handleDamageSubmit = (payload: DamageLoggerPayload) => {
    onDispatch({
      type: 'APPLY_DAMAGE_OR_HEAL',
      ...payload,
    });
  };

  return (
    <div className="combat-root combat-root--active" data-testid={COMBAT_TEST_IDS.viewRoot}>
      <CombatHeaderBar
        session={session}
        canUndo={combatState.undoStack.length > 0}
        onUndo={() => onDispatch({ type: 'UNDO' })}
        onReset={() => onDispatch({ type: 'RESET_TO_SETUP' })}
        onFinishPrep={() => onDispatch({ type: 'FINISH_PREP_ROUND' })}
        onChangeTerrain={(terrain) => onDispatch({ type: 'SET_TERRAIN', terrain })}
      />

      <div className="combat-arena-layout">
        <div className="combat-teams-grid">
          <section className="combat-team-col">
            <h3 className="combat-team-heading combat-team-heading--attacker">
              {m.combat_setup_team_attacker()}
            </h3>
            <div className="combat-cards-stack">
              {attackers.map((c) => (
                <CombatantCard
                  key={c.id}
                  combatant={c}
                  allCombatants={session.combatants}
                  currentRound={session.round}
                  completedRounds={session.completedRounds}
                  terrain={session.terrain}
                  isActiveTurn={c.id === activeCombatantId}
                  defaultExpanded={isOneVsOne}
                  onOpenReaction={(id) => setActionModalActorId(id)}
                  onUseTool={(actorId, toolId) =>
                    onDispatch({
                      type: 'LOG_TOOL_USE',
                      actorId,
                      toolId,
                      targetId: null,
                    })
                  }
                  onEndSustainedCd={(combatantId, cooldownId) =>
                    onDispatch({
                      type: 'END_SUSTAINED_COOLDOWN',
                      combatantId,
                      cooldownId,
                    })
                  }
                  onUpdateField={(combatantId, patch) =>
                    onDispatch({
                      type: 'UPDATE_COMBATANT_FIELD',
                      combatantId,
                      patch,
                    })
                  }
                />
              ))}
            </div>
          </section>

          <section className="combat-team-col">
            <h3 className="combat-team-heading combat-team-heading--defender">
              {m.combat_setup_team_defender()}
            </h3>
            <div className="combat-cards-stack">
              {defenders.map((c) => (
                <CombatantCard
                  key={c.id}
                  combatant={c}
                  allCombatants={session.combatants}
                  currentRound={session.round}
                  completedRounds={session.completedRounds}
                  terrain={session.terrain}
                  isActiveTurn={c.id === activeCombatantId}
                  defaultExpanded={isOneVsOne}
                  onOpenReaction={(id) => setActionModalActorId(id)}
                  onUseTool={(actorId, toolId) =>
                    onDispatch({
                      type: 'LOG_TOOL_USE',
                      actorId,
                      toolId,
                      targetId: null,
                    })
                  }
                  onEndSustainedCd={(combatantId, cooldownId) =>
                    onDispatch({
                      type: 'END_SUSTAINED_COOLDOWN',
                      combatantId,
                      cooldownId,
                    })
                  }
                  onUpdateField={(combatantId, patch) =>
                    onDispatch({
                      type: 'UPDATE_COMBATANT_FIELD',
                      combatantId,
                      patch,
                    })
                  }
                />
              ))}
            </div>
          </section>
        </div>

        <CombatTimelinePanel log={session.log} />
      </div>

      {/* Sticky One-Thumb Bottom Action Bar */}
      <div className="combat-bottom-bar">
        <button
          type="button"
          className="btn btn--primary combat-bottom-btn"
          data-testid={COMBAT_TEST_IDS.bottomLogSkillBtn}
          onClick={() => setActionModalActorId(activeCombatantId)}
        >
          {m.combat_btn_log_skill()}
        </button>
        <button
          type="button"
          className="btn btn--secondary combat-bottom-btn"
          data-testid={COMBAT_TEST_IDS.bottomLogDamageBtn}
          onClick={() => setIsDamageModalOpen(true)}
        >
          {m.combat_btn_log_damage()}
        </button>
        <button
          type="button"
          className="btn btn--secondary combat-bottom-btn"
          data-testid={COMBAT_TEST_IDS.bottomPassTurnBtn}
          disabled={session.phase !== 'active'}
          onClick={() => onDispatch({ type: 'PASS_TURN' })}
        >
          {m.combat_btn_pass_turn()}
        </button>
      </div>

      {actionModalActorId !== null && (
        <ActionLoggerSheet
          isOpen={true}
          initialActorId={actionModalActorId}
          combatants={session.combatants}
          currentRound={session.round}
          completedRounds={session.completedRounds}
          onClose={() => setActionModalActorId(null)}
          onSubmit={handleSkillSubmit}
        />
      )}

      {isDamageModalOpen && (
        <DamageLoggerSheet
          isOpen={true}
          initialTargetId={activeCombatantId}
          combatants={session.combatants}
          terrain={session.terrain}
          onClose={() => setIsDamageModalOpen(false)}
          onSubmit={handleDamageSubmit}
        />
      )}
    </div>
  );
}
