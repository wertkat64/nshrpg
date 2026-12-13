import { useState } from 'react';
import { m, translateNinjaRankDisplay, translateRankLabel, useI18n } from '../../i18n';
import {
  calculateCharacterStats,
  formatTotalPoints,
  MAX_TOTAL_VALUE,
  type Character,
} from '../../rules';
import { CHAR_TEST_IDS } from '../constants/ui';

export interface DashboardViewProps {
  readonly characters: readonly Character[];
  readonly onNewCharacter: () => void;
  readonly onOpenImport: () => void;
  readonly onEditCharacter: (character: Character) => void;
  readonly onAddToCombat?: (character: Character) => void;
  readonly onExportCharacter: (character: Character) => void;
  readonly onDeleteCharacter: (character: Character) => void;
}

export function DashboardView({
  characters,
  onNewCharacter,
  onOpenImport,
  onEditCharacter,
  onAddToCombat,
  onExportCharacter,
  onDeleteCharacter,
}: DashboardViewProps) {
  useI18n();
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  return (
    <div className="dashboard-layout">
      <div className="panel dashboard-toolbar">
        <h2>{m.dashboard_heading()}</h2>
        <div className="btn-row">
          <button
            type="button"
            className="btn btn--primary"
            data-testid={CHAR_TEST_IDS.dashboardNewBtn}
            onClick={onNewCharacter}
          >
            {m.dashboard_new_character()}
          </button>
          <button
            type="button"
            className="btn btn--secondary"
            data-testid={CHAR_TEST_IDS.dashboardImportBtn}
            onClick={onOpenImport}
          >
            {m.dashboard_import_markdown()}
          </button>
        </div>
      </div>

      {characters.length === 0 ? (
        <section className="panel empty-state" data-testid={CHAR_TEST_IDS.dashboardEmpty}>
          <h3>{m.dashboard_empty_title()}</h3>
          <p className="muted">{m.dashboard_empty_description()}</p>
        </section>
      ) : (
        <div className="character-grid">
          {characters.map((character) => {
            const calc = calculateCharacterStats(character.stats);
            const isConfirming = pendingDeleteId === character.id;
            const metadataParts = [
              character.profile.village,
              translateNinjaRankDisplay(character.profile.ninjaRank),
              character.profile.specialty,
            ].filter((part) => part.trim() !== '');
            const techCount = character.techniques.length;

            return (
              <article
                key={character.id}
                className="panel character-card"
                data-testid={CHAR_TEST_IDS.characterCard(character.id)}
              >
                <div className="character-card-header">
                  <div className="character-card-identity">
                    <h3 className="character-card-name">{character.profile.name}</h3>
                    {metadataParts.length > 0 && (
                      <p className="muted character-card-meta">
                        {metadataParts.join(' · ')}
                      </p>
                    )}
                  </div>

                  <span className={`rank-badge rank-badge--${calc.rank.code}`}>
                    {translateRankLabel(calc.rank.code)}
                  </span>
                </div>

                <div className="pill-row">
                  <span className="pill">
                    {m.dashboard_total_label()}:{' '}
                    <strong>
                      {formatTotalPoints(calc.total)} / {formatTotalPoints(MAX_TOTAL_VALUE)}
                    </strong>
                  </span>
                  <span
                    className={`pill ${calc.isValid ? 'pill--ok' : 'pill--error'}`}
                  >
                    {calc.isValid
                      ? m.dashboard_valid_badge()
                      : m.dashboard_invalid_badge()}
                  </span>
                  <span className="pill">
                    {techCount === 1
                      ? m.dashboard_techniques_count_one({ count: techCount })
                      : m.dashboard_techniques_count_other({ count: techCount })}
                  </span>
                </div>

                <dl className="mini-derived-grid">
                  <div className="mini-derived-cell">
                    <dt>{m.derived_vit_title()}</dt>
                    <dd>{calc.derived.vit}</dd>
                  </div>
                  <div className="mini-derived-cell">
                    <dt>{m.derived_ch_title()}</dt>
                    <dd>{calc.derived.ch}</dd>
                  </div>
                  <div className="mini-derived-cell">
                    <dt>{m.derived_speed_short()}</dt>
                    <dd>{calc.derived.speed}</dd>
                  </div>
                  <div className="mini-derived-cell">
                    <dt>{m.derived_res_title()}</dt>
                    <dd>{calc.derived.resPercent}%</dd>
                  </div>
                  <div className="mini-derived-cell">
                    <dt>{m.derived_ref_title()}</dt>
                    <dd>{calc.derived.ref}</dd>
                  </div>
                  <div className="mini-derived-cell">
                    <dt>{m.derived_per_title()}</dt>
                    <dd>{calc.derived.per}</dd>
                  </div>
                </dl>

                <div className="character-card-actions">
                  <button
                    type="button"
                    className="btn btn--primary btn--sm"
                    data-testid={CHAR_TEST_IDS.cardEdit(character.id)}
                    onClick={() => onEditCharacter(character)}
                  >
                    {m.dashboard_edit_action()}
                  </button>
                  {onAddToCombat && (
                    <button
                      type="button"
                      className="btn btn--secondary btn--sm"
                      data-testid={CHAR_TEST_IDS.cardCombat(character.id)}
                      onClick={() => onAddToCombat(character)}
                    >
                      {m.card_combat()}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn--secondary btn--sm"
                    data-testid={CHAR_TEST_IDS.cardExport(character.id)}
                    onClick={() => onExportCharacter(character)}
                  >
                    {m.dashboard_export_action()}
                  </button>

                  {isConfirming ? (
                    <div className="delete-confirm-group">
                      <span className="muted">{m.dashboard_delete_prompt()}</span>
                      <button
                        type="button"
                        className="btn btn--danger btn--sm"
                        data-testid={CHAR_TEST_IDS.cardDeleteConfirm(character.id)}
                        onClick={() => {
                          setPendingDeleteId(null);
                          onDeleteCharacter(character);
                        }}
                      >
                        {m.dashboard_delete_confirm()}
                      </button>
                      <button
                        type="button"
                        className="btn btn--secondary btn--sm"
                        data-testid={CHAR_TEST_IDS.cardDeleteCancel(character.id)}
                        onClick={() => setPendingDeleteId(null)}
                      >
                        {m.dashboard_delete_cancel()}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="btn btn--danger btn--sm"
                      data-testid={CHAR_TEST_IDS.cardDelete(character.id)}
                      onClick={() => setPendingDeleteId(character.id)}
                    >
                      {m.dashboard_delete_action()}
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
