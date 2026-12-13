import { useState } from 'react';
import { m, useI18n } from '../i18n';
import {
  calculateCharacterStats,
  INITIAL_STATS,
  isValidStatValue,
  STAT_KEYS,
  stepStatValue,
  type StatKey,
  type StatsMap,
} from '../rules';
import './styles/stats.css';
import { StatRow } from './components/StatRow';
import { RankSummary } from './components/RankSummary';
import { ValidationPanel } from './components/ValidationPanel';
import { DerivedPanel } from './components/DerivedPanel';
import { SpecialEffectsPanel } from './components/SpecialEffectsPanel';

export interface StatsCalculatorProps {
  readonly stats?: StatsMap;
  readonly onChange?: (nextStats: StatsMap) => void;
  readonly embedded?: boolean;
}

export function StatsCalculator({
  stats: controlledStats,
  onChange,
  embedded = false,
}: StatsCalculatorProps = {}) {
  useI18n();
  const [internalStats, setInternalStats] = useState<StatsMap>(INITIAL_STATS);
  const stats = controlledStats ?? internalStats;
  const result = calculateCharacterStats(stats);
  const flaggedKeys = new Set(
    result.issues.flatMap((issue) => ('statKeys' in issue ? issue.statKeys : [])),
  );

  const commitStats = (nextStats: StatsMap) => {
    if (onChange) {
      onChange(nextStats);
    } else {
      setInternalStats(nextStats);
    }
  };

  const handleStep = (key: StatKey, delta: -1 | 1) => {
    commitStats({ ...stats, [key]: stepStatValue(stats[key], delta) });
  };

  const handleSetStat = (key: StatKey, value: number) => {
    if (!isValidStatValue(value)) return;
    commitStats({ ...stats, [key]: value });
  };

  const handleReset = () => commitStats({ ...INITIAL_STATS });

  const grid = (
    <div className="app-grid">
      <section className="panel area-stats" aria-labelledby="stats-heading">
        <h2 id="stats-heading">{m.stats_heading()}</h2>
        <div className="stat-list">
          {STAT_KEYS.map((key) => (
            <StatRow
              key={key}
              statKey={key}
              value={stats[key]}
              flagged={flaggedKeys.has(key)}
              onStep={handleStep}
              onSet={handleSetStat}
            />
          ))}
        </div>
      </section>

      <RankSummary result={result} onReset={handleReset} />
      <ValidationPanel result={result} />
      <DerivedPanel derived={result.derived} />
      <SpecialEffectsPanel effects={result.specialEffects} />
    </div>
  );

  if (embedded) {
    return grid;
  }

  return (
    <div className="app">
      <header className="app-header">
        <h1>{m.stats_app_title()}</h1>
        <p>{m.stats_app_subtitle()}</p>
      </header>
      <main>{grid}</main>
    </div>
  );
}
