import { m, translateRankRuleSummary, translateValidationIssue } from '../../i18n';
import type { CalculationResult } from '../../rules';
import { TEST_IDS } from '../constants/ui';

interface ValidationPanelProps {
  result: CalculationResult;
}

export function ValidationPanel({ result }: ValidationPanelProps) {
  return (
    <section
      className={`panel area-validation validation${result.isValid ? ' validation--ok' : ' validation--error'}`}
      data-testid={TEST_IDS.validationPanel}
      role="status"
      aria-live="polite"
      aria-labelledby="validation-heading"
    >
      <h2 id="validation-heading">{m.stats_validation_heading()}</h2>

      {result.isValid ? (
        <p className="validation-valid" data-testid={TEST_IDS.validationValid}>
          ✓ {m.stats_valid_message()}
        </p>
      ) : (
        <ul className="validation-errors" data-testid={TEST_IDS.validationErrors}>
          {result.issues.map((issue, index) => (
            <li key={`${issue.code}-${index}`} data-testid={TEST_IDS.validationIssue(issue.code)}>
              {translateValidationIssue(issue)}
            </li>
          ))}
        </ul>
      )}

      <p className="rank-rule-summary" data-testid={TEST_IDS.rankRuleSummary}>
        <strong>{m.stats_active_rule_label()}</strong> {translateRankRuleSummary(result.rank.ruleSummaryCode)}
      </p>
    </section>
  );
}
