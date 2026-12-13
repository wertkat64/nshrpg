import { m, translateRankLabel } from '../../i18n';
import {
  formatTotalPoints,
  fromHalfPoints,
  MAX_TOTAL_HALF,
  MAX_TOTAL_VALUE,
  MIN_TOTAL_HALF,
  RANK_DEFINITIONS,
  type CalculationResult,
} from '../../rules';
import { RANK_SCALE_CODES, TEST_IDS } from '../constants/ui';

interface RankSummaryProps {
  result: CalculationResult;
  onReset: () => void;
}

type TotalStatus = 'below' | 'valid' | 'above';

function totalStatusOf(totalHalf: number): TotalStatus {
  if (totalHalf < MIN_TOTAL_HALF) return 'below';
  if (totalHalf > MAX_TOTAL_HALF) return 'above';
  return 'valid';
}

function translateTotalStatus(status: TotalStatus): string {
  switch (status) {
    case 'below':
      return m.stats_total_status_below();
    case 'valid':
      return m.stats_total_status_valid();
    case 'above':
      return m.stats_total_status_above();
  }
}

const RANK_SCALE = RANK_SCALE_CODES.map((code) => {
  const def = RANK_DEFINITIONS.find((r) => r.code === code);
  if (!def) throw new Error(`Unknown rank ${code}`);
  const min = `${formatTotalPoints(fromHalfPoints(def.minHalf))}${def.promotionAt !== null ? '*' : ''}`;
  return { code, range: `${min}–${formatTotalPoints(fromHalfPoints(def.maxHalf))}` };
});

export function RankSummary({ result, onReset }: RankSummaryProps) {
  const { rank, total, totalHalf } = result;
  const status = totalStatusOf(totalHalf);

  return (
    <section className="panel area-summary" aria-labelledby="summary-heading">
      <h2 id="summary-heading">{m.stats_summary_heading()}</h2>

      <div className="summary-top">
        <div className="total-box">
          <span className="muted">{m.stats_total_label()}</span>
          <strong className="total-points" data-testid={TEST_IDS.totalPoints}>
            {formatTotalPoints(total)} / {formatTotalPoints(MAX_TOTAL_VALUE)}
          </strong>
          <span className={`total-status total-status--${status}`} data-testid={TEST_IDS.totalStatus}>
            {translateTotalStatus(status)}
          </span>
        </div>

        <div className="rank-box">
          <span className={`rank-badge rank-badge--${rank.code}`} data-testid={TEST_IDS.rankBadge}>
            {translateRankLabel(rank.code)}
          </span>
          {rank.promotionMarker !== null && (
            <span className="promotion-notice" data-testid={TEST_IDS.promotionNotice}>
              {m.stats_promotion_notice({ marker: rank.promotionMarker })}
            </span>
          )}
        </div>
      </div>

      <ol className="rank-scale" data-testid={TEST_IDS.rankScale} aria-label={m.stats_rank_scale_label()}>
        {RANK_SCALE.map((tier) => (
          <li
            key={tier.code}
            className={`rank-tier${tier.code === rank.code ? ' rank-tier--active' : ''}`}
            data-testid={TEST_IDS.rankTier(tier.code)}
            aria-current={tier.code === rank.code ? 'step' : undefined}
          >
            <span className="rank-tier-code">{tier.code}</span>
            <span className="rank-tier-range">{tier.range}</span>
          </li>
        ))}
      </ol>

      <button type="button" className="reset-btn" data-testid={TEST_IDS.resetButton} onClick={onReset}>
        {m.stats_reset_button()}
      </button>
    </section>
  );
}
