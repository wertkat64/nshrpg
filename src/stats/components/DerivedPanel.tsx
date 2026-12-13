import { m } from '../../i18n';
import type { DerivedAttributes } from '../../rules';
import { TEST_IDS } from '../constants/ui';

interface DerivedPanelProps {
  derived: DerivedAttributes;
}

export function DerivedPanel({ derived }: DerivedPanelProps) {
  const cards = [
    {
      id: TEST_IDS.derivedVit,
      title: m.derived_vit_title(),
      hint: m.derived_vit_hint(),
      value: String(derived.vit),
    },
    {
      id: TEST_IDS.derivedCh,
      title: m.derived_ch_title(),
      hint: m.derived_ch_hint(),
      value: String(derived.ch),
    },
    {
      id: TEST_IDS.derivedSpeed,
      title: m.derived_speed_title(),
      hint: m.derived_speed_hint(),
      value: String(derived.speed),
    },
    {
      id: TEST_IDS.derivedRes,
      title: m.derived_res_title(),
      hint: m.derived_res_hint(),
      value: `${derived.resPercent}%`,
    },
    {
      id: TEST_IDS.derivedRef,
      title: m.derived_ref_title(),
      hint: m.derived_ref_hint(),
      value: String(derived.ref),
    },
    {
      id: TEST_IDS.derivedPer,
      title: m.derived_per_title(),
      hint: m.derived_per_hint(),
      value: String(derived.per),
    },
  ];

  return (
    <section className="panel area-derived" aria-labelledby="derived-heading">
      <h2 id="derived-heading">{m.stats_derived_heading()}</h2>
      <dl className="derived-grid">
        {cards.map((card) => (
          <div className="derived-card" key={card.id}>
            <dt>
              <span className="derived-title">{card.title}</span>
              <span className="derived-hint">{card.hint}</span>
            </dt>
            <dd className="derived-value" data-testid={card.id}>
              {card.value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
