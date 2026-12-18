import { useMemo } from 'react';
import { useI18n } from '../../i18n';
import type { Character } from '../../rules';
import { COMBAT_TEST_IDS } from '../constants/ui';
import type { CombatAction } from '../engine/combatReducer';
import { deriveCombatSnapshot } from '../engine/deriveCombatState';
import type { CombatSetupDraft, CombatStateWithUndo } from '../types';
import { CombatHeaderBar } from './CombatHeaderBar';
import { CombatLogPanel } from './CombatLogPanel';
import { CombatScoreboard } from './CombatScoreboard';
import { CombatSetupPanel } from './CombatSetupPanel';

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

  const session = combatState.session;
  const snapshot = useMemo(
    () => (session ? deriveCombatSnapshot(session) : null),
    [session],
  );

  if (!session || !snapshot) {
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

  return (
    <div className="combat-root combat-root--active" data-testid={COMBAT_TEST_IDS.viewRoot}>
      <CombatHeaderBar
        round={session.round}
        snapshot={snapshot}
        canUndo={combatState.undoStack.length > 0}
        onPassTurn={() => onDispatch({ type: 'PASS_TURN' })}
        onUndo={() => onDispatch({ type: 'UNDO' })}
        onReset={() => onDispatch({ type: 'RESET_TO_SETUP' })}
      />

      <CombatScoreboard
        combatants={snapshot.combatants}
        activeTurnCombatantId={snapshot.activeTurnCombatantId}
        onEndSustainedCooldown={(entryId, tokenId) =>
          onDispatch({
            type: 'END_SUSTAINED_COOLDOWN',
            entryId,
            ...(tokenId ? { tokenId } : {}),
          })
        }
      />

      <CombatLogPanel
        currentRound={session.round}
        entries={session.entries}
        snapshot={snapshot}
        onAddEntry={(entry) => onDispatch({ type: 'ADD_LOG_ENTRY', entry })}
        onUpdateEntry={(entryId, entry) =>
          onDispatch({ type: 'UPDATE_LOG_ENTRY', entryId, entry })
        }
        onDeleteEntry={(entryId) => onDispatch({ type: 'DELETE_LOG_ENTRY', entryId })}
        onReorderEntry={(entryId, targetRound, targetIndexInRound) =>
          onDispatch({
            type: 'REORDER_LOG_ENTRY',
            entryId,
            targetRound,
            targetIndexInRound,
          })
        }
      />
    </div>
  );
}
