import { m, translateStatDescription, translateStatLabel } from '../../i18n';
import {
  formatStatValue,
  MAX_STAT_VALUE,
  MIN_STAT_VALUE,
  STEP_STAT_VALUE,
  type StatKey,
} from '../../rules';
import { TEST_IDS } from '../constants/ui';

interface StatRowProps {
  statKey: StatKey;
  value: number;
  flagged: boolean;
  onStep: (key: StatKey, delta: -1 | 1) => void;
  onSet: (key: StatKey, value: number) => void;
}

export function StatRow({ statKey, value, flagged, onStep, onSet }: StatRowProps) {
  const label = translateStatLabel(statKey);
  const shortDescription = translateStatDescription(statKey);
  const sliderId = `stat-slider-input-${statKey}`;

  return (
    <div
      className={`stat-row${flagged ? ' stat-row--flagged' : ''}`}
      data-testid={TEST_IDS.statRow(statKey)}
    >
      <label className="stat-name" htmlFor={sliderId}>
        <span className="stat-code">{statKey}</span>
        <span className="stat-label">{label}</span>
        <span className="stat-desc">{shortDescription}</span>
      </label>

      <div className="stat-controls">
        <button
          type="button"
          className="stat-btn"
          data-testid={TEST_IDS.statDec(statKey)}
          aria-label={m.stat_decrement_aria({ label })}
          disabled={value <= MIN_STAT_VALUE}
          onClick={() => onStep(statKey, -1)}
        >
          −0.5
        </button>
        <input
          id={sliderId}
          type="range"
          className="stat-slider"
          data-testid={TEST_IDS.statSlider(statKey)}
          aria-label={label}
          min={MIN_STAT_VALUE}
          max={MAX_STAT_VALUE}
          step={STEP_STAT_VALUE}
          value={value}
          onChange={(e) => onSet(statKey, Number(e.target.value))}
        />
        <button
          type="button"
          className="stat-btn"
          data-testid={TEST_IDS.statInc(statKey)}
          aria-label={m.stat_increment_aria({ label })}
          disabled={value >= MAX_STAT_VALUE}
          onClick={() => onStep(statKey, 1)}
        >
          +0.5
        </button>
        <output className="stat-value" data-testid={TEST_IDS.statValue(statKey)} htmlFor={sliderId}>
          {formatStatValue(value)}
        </output>
      </div>
    </div>
  );
}
