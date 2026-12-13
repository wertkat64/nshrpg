import { m } from '../../i18n';
import type { SpecialEffects } from '../../rules';
import { TEST_IDS } from '../constants/ui';

interface SpecialEffectsPanelProps {
  effects: SpecialEffects;
}

export function SpecialEffectsPanel({ effects }: SpecialEffectsPanelProps) {
  return (
    <section className="panel area-special" aria-labelledby="special-heading">
      <h2 id="special-heading">{m.stats_special_heading()}</h2>
      <ul className="special-list">
        <li className="special-item">
          <span className="special-title">{m.special_int_title()}</span>
          <span data-testid={TEST_IDS.specialIntItems}>
            <strong className="special-count">{effects.supplementaryItems}</strong> {m.special_int_suffix()}
          </span>
        </li>
        <li className="special-item">
          <span className="special-title">{m.special_fue_title()}</span>
          <span data-testid={TEST_IDS.specialFueSlots}>
            <strong className="special-count">{effects.equipmentSlots}</strong> {m.special_fue_suffix()}
            <span className="special-legend">{m.special_fue_legend()}</span>
          </span>
        </li>
        <li className="special-item">
          <span className="special-title">{m.special_sm_title()}</span>
          <span
            data-testid={TEST_IDS.specialSmSeals}
            data-active={effects.oneHandedSeals}
            className={`seal-badge${effects.oneHandedSeals ? ' seal-badge--active' : ''}`}
          >
            {m.special_sm_description()} — {effects.oneHandedSeals ? m.special_sm_active() : m.special_sm_inactive()}
          </span>
        </li>
      </ul>
    </section>
  );
}
