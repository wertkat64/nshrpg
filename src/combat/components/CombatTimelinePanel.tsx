import { m, useI18n } from '../../i18n';
import { COMBAT_TEST_IDS } from '../constants/ui';
import type { CombatLogEntry } from '../types';

export interface CombatTimelinePanelProps {
  readonly log: readonly CombatLogEntry[];
}

export function CombatTimelinePanel({ log }: CombatTimelinePanelProps) {
  useI18n();

  if (log.length === 0) {
    return (
      <section className="panel combat-timeline" data-testid={COMBAT_TEST_IDS.timelinePanel}>
        <h3>{m.combat_timeline_heading()}</h3>
        <p className="muted">{m.combat_timeline_empty()}</p>
      </section>
    );
  }

  // Group newest-first by round
  const roundsMap = new Map<number, CombatLogEntry[]>();
  for (let i = log.length - 1; i >= 0; i -= 1) {
    const entry = log[i]!;
    const existing = roundsMap.get(entry.round);
    if (existing) {
      existing.push(entry);
    } else {
      roundsMap.set(entry.round, [entry]);
    }
  }

  return (
    <section className="panel combat-timeline" data-testid={COMBAT_TEST_IDS.timelinePanel}>
      <h3>{m.combat_timeline_heading()}</h3>
      <div className="combat-timeline-groups">
        {[...roundsMap.entries()].map(([round, entries]) => (
          <div key={round} className="combat-timeline-round">
            <h4 className="combat-timeline-round-title">
              {m.combat_timeline_round_group({ round })}
            </h4>
            <ul className="combat-timeline-list">
              {entries.map((entry) => (
                <li
                  key={entry.id}
                  className="combat-timeline-item"
                  data-testid={COMBAT_TEST_IDS.timelineEntry(entry.id)}
                >
                  <div className="combat-timeline-main">
                    <strong>{entry.actorName}</strong>
                    <span> · {entry.skillName}</span>
                    {entry.variantLabel && <span className="muted"> ({entry.variantLabel})</span>}
                    {entry.resolution !== 'NORMAL' && (
                      <span className="combat-mini-tag">{entry.resolution}</span>
                    )}
                  </div>
                  <div className="combat-timeline-meta muted">
                    {entry.actionsSpent > 0 && <span>{entry.actionsSpent} ACC</span>}
                    {entry.actualChakraCost > 0 && <span>{entry.actualChakraCost} CH</span>}
                    {entry.damageDealtOrTaken > 0 && (
                      <span>
                        {entry.kind === 'HEAL' ? '+' : ''}
                        {entry.damageDealtOrTaken} VIT
                      </span>
                    )}
                    {entry.saigoBurnDamage > 0 && (
                      <span>Saigo -{entry.saigoBurnDamage} VIT</span>
                    )}
                    {entry.cooldownLabel && <span>CD {entry.cooldownLabel}</span>}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
