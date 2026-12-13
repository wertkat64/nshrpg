import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from 'react';
import {
  createMarkdownCatalogResolver,
  toCatalogTechniqueSummary,
  useCatalog,
} from '../../catalog';
import {
  getLocalizedMarkdownTemplate,
  m,
  translateMarkdownError,
  translateMarkdownWarning,
  translateNinjaRankDisplay,
  translateRankLabel,
  translateTechniqueCategory,
  translateTechniqueEffectType,
  translateTechniqueRank,
  useI18n,
} from '../../i18n';
import {
  calculateCharacterStats,
  evaluateTechniqueFormula,
  formatStatValue,
  formatTotalPoints,
  isCatalogTechniqueRef,
  MAX_MARKDOWN_LENGTH,
  MAX_TOTAL_VALUE,
  parseCharacterMarkdown,
  STAT_KEYS,
  type CharacterDraft,
} from '../../rules';
import { CHAR_TEST_IDS } from '../constants/ui';

type ModalFileErrorCode = 'FILE_TOO_LARGE' | 'FILE_READ_ERROR';

export interface MarkdownImportModalProps {
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly onCopyTemplate: () => void;
  readonly onLoadIntoEditor: (draft: CharacterDraft) => void;
  readonly onSaveDirectToDashboard: (draft: CharacterDraft) => void;
}

export function MarkdownImportModal({
  isOpen,
  onClose,
  onCopyTemplate,
  onLoadIntoEditor,
  onSaveDirectToDashboard,
}: MarkdownImportModalProps) {
  useI18n();
  const [rawMarkdown, setRawMarkdown] = useState('');
  const [fileErrorCode, setFileErrorCode] = useState<ModalFileErrorCode | null>(null);
  const { index: catalogIndex } = useCatalog(isOpen);

  const catalogResolver = useMemo(
    () => (catalogIndex ? createMarkdownCatalogResolver(catalogIndex) : undefined),
    [catalogIndex],
  );

  const handleClose = useCallback(() => {
    setFileErrorCode(null);
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        handleClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, handleClose]);

  if (!isOpen) {
    return null;
  }

  const hasContent = rawMarkdown.length > 0;
  const parseResult = hasContent ? parseCharacterMarkdown(rawMarkdown, catalogResolver) : null;
  const canImport = parseResult !== null && parseResult.ok;
  const previewCalc =
    parseResult !== null && parseResult.ok
      ? calculateCharacterStats(parseResult.draft.stats)
      : null;

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setFileErrorCode(null);

    if (file.size > MAX_MARKDOWN_LENGTH * 2) {
      setFileErrorCode('FILE_TOO_LARGE');
      event.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setRawMarkdown(reader.result);
      } else {
        setFileErrorCode('FILE_READ_ERROR');
      }
    };
    reader.onerror = () => {
      setFileErrorCode('FILE_READ_ERROR');
    };
    reader.readAsText(file, 'utf-8');
    event.target.value = '';
  };

  const handleLoadEditor = () => {
    if (!canImport) return;
    onLoadIntoEditor(parseResult.draft);
    setRawMarkdown('');
    setFileErrorCode(null);
  };

  const handleSaveDirect = () => {
    if (!canImport) return;
    onSaveDirectToDashboard(parseResult.draft);
    setRawMarkdown('');
    setFileErrorCode(null);
  };

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div
        className="modal-dialog panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="md-modal-title"
        data-testid={CHAR_TEST_IDS.mdImportModal}
      >
        <div className="modal-header">
          <h2 id="md-modal-title">{m.md_modal_title()}</h2>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            data-testid={CHAR_TEST_IDS.mdCloseBtn}
            onClick={handleClose}
          >
            {m.md_modal_close()}
          </button>
        </div>

        <div className="modal-helper-bar">
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            data-testid={CHAR_TEST_IDS.mdCopyTemplateBtn}
            onClick={onCopyTemplate}
          >
            {m.md_modal_copy_template()}
          </button>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            data-testid={CHAR_TEST_IDS.mdInsertTemplateBtn}
            onClick={() => {
              setFileErrorCode(null);
              setRawMarkdown(getLocalizedMarkdownTemplate());
            }}
          >
            {m.md_modal_insert_template()}
          </button>
          <label className="btn btn--secondary btn--sm file-upload-label">
            {m.md_modal_upload_label()}
            <input
              type="file"
              accept=".md,.markdown,.txt"
              className="sr-only-input"
              data-testid={CHAR_TEST_IDS.mdFileInput}
              onChange={handleFileChange}
            />
          </label>
        </div>

        {fileErrorCode !== null && (
          <div className="field-error" role="alert">
            {fileErrorCode === 'FILE_TOO_LARGE'
              ? m.notice_file_too_large()
              : m.notice_file_read_error()}
          </div>
        )}

        <div className="modal-body-grid">
          <div className="form-field">
            <label htmlFor="md-import-textarea">{m.md_modal_textarea_label()}</label>
            <textarea
              id="md-import-textarea"
              className="text-input md-textarea"
              rows={14}
              data-testid={CHAR_TEST_IDS.mdTextarea}
              value={rawMarkdown}
              placeholder={m.md_modal_textarea_placeholder()}
              onChange={(e) => {
                setFileErrorCode(null);
                setRawMarkdown(e.target.value);
              }}
            />
          </div>

          <div className="md-preview-box" data-testid={CHAR_TEST_IDS.mdPreview}>
            <h3>{m.md_modal_preview_heading()}</h3>

            {parseResult === null ? (
              <p className="muted">{m.md_modal_preview_empty_hint()}</p>
            ) : (
              <div className="md-preview-content">
                {parseResult.errors.length > 0 && (
                  <div className="md-feedback md-feedback--error" data-testid={CHAR_TEST_IDS.mdErrors}>
                    <strong>{m.md_modal_errors_heading()}</strong>
                    <ul>
                      {parseResult.errors.map((err, idx) => (
                        <li key={idx}>{translateMarkdownError(err)}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {parseResult.warnings.length > 0 && (
                  <div
                    className="md-feedback md-feedback--warn"
                    data-testid={CHAR_TEST_IDS.mdWarnings}
                  >
                    <strong>{m.md_modal_warnings_heading()}</strong>
                    <ul>
                      {parseResult.warnings.map((warn, idx) => (
                        <li key={idx}>{translateMarkdownWarning(warn)}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {parseResult.ok && previewCalc !== null && (
                  <>
                    <div className="md-preview-profile">
                      <strong>{parseResult.draft.profile.name || m.default_character_name()}</strong>
                      <div className="pill-row">
                        <span className={`rank-badge rank-badge--${previewCalc.rank.code}`}>
                          {translateRankLabel(previewCalc.rank.code)}
                        </span>
                        <span className="pill">
                          {formatTotalPoints(previewCalc.total)} / {formatTotalPoints(MAX_TOTAL_VALUE)}
                        </span>
                        <span
                          className={`pill ${previewCalc.isValid ? 'pill--ok' : 'pill--error'}`}
                        >
                          {previewCalc.isValid
                            ? m.dashboard_valid_badge()
                            : m.dashboard_invalid_badge()}
                        </span>
                      </div>
                      {(parseResult.draft.profile.village !== '' ||
                        parseResult.draft.profile.ninjaRank !== '' ||
                        parseResult.draft.profile.specialty !== '') && (
                        <p className="muted">
                          {[
                            parseResult.draft.profile.village,
                            translateNinjaRankDisplay(parseResult.draft.profile.ninjaRank),
                            parseResult.draft.profile.specialty,
                          ]
                            .filter((v) => v !== '')
                            .join(' · ')}
                        </p>
                      )}
                    </div>

                    <div className="md-preview-stats">
                      <span className="muted">
                        {m.md_modal_stats_summary({ count: parseResult.recognizedStatsCount })}
                      </span>
                      <div className="mini-stats-grid">
                        {STAT_KEYS.map((key) => (
                          <div key={key} className="mini-derived-cell">
                            <span className="mini-stat-key">{key}</span>
                            <strong>{formatStatValue(parseResult.draft.stats[key])}</strong>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="md-preview-techniques">
                      <span className="muted">
                        {m.md_modal_techniques_summary({ count: parseResult.recognizedTechniquesCount })}
                      </span>
                      {parseResult.draft.techniques.length === 0 ? (
                        <p className="muted">{m.md_modal_no_techniques()}</p>
                      ) : (
                        <ul className="md-tech-list">
                          {parseResult.draft.techniques.map((tech) => {
                            if (isCatalogTechniqueRef(tech)) {
                              const resolved = catalogIndex?.byId.get(tech.catalogId);
                              const summary = resolved
                                ? toCatalogTechniqueSummary(resolved)
                                : null;
                              const evalRes = summary
                                ? evaluateTechniqueFormula(
                                    summary.primaryFormula,
                                    parseResult.draft.stats,
                                  )
                                : null;

                              return (
                                <li key={tech.id} className="md-tech-row">
                                  <div>
                                    <strong>
                                      {resolved?.name || tech.cachedName || tech.catalogId}
                                    </strong>{' '}
                                    <span className="pill pill--accent">
                                      {m.md_preview_catalog_badge()}
                                    </span>{' '}
                                    {summary && (
                                      <span className="muted">
                                        ({m.md_preview_tech_meta({
                                          category: translateTechniqueCategory(summary.category),
                                          rank: translateTechniqueRank(summary.rank),
                                        })})
                                      </span>
                                    )}
                                  </div>
                                  {summary && evalRes !== null && evalRes.status === 'ok' && (
                                    <span className="pill pill--accent">
                                      {m.technique_calc_value({
                                        effectType: translateTechniqueEffectType(summary.effectType),
                                        value: evalRes.formattedValue,
                                      })}
                                    </span>
                                  )}
                                </li>
                              );
                            }

                            const evalRes = evaluateTechniqueFormula(
                              tech.formula,
                              parseResult.draft.stats,
                            );
                            return (
                              <li key={tech.id} className="md-tech-row">
                                <div>
                                  <strong>{tech.name || m.default_technique_name()}</strong>{' '}
                                  <span className="muted">
                                    ({m.md_preview_tech_meta({
                                      category: translateTechniqueCategory(tech.category),
                                      rank: translateTechniqueRank(tech.rank),
                                    })})
                                  </span>
                                </div>
                                {evalRes.status === 'ok' && (
                                  <span className="pill pill--accent">
                                    {m.technique_calc_value({
                                      effectType: translateTechniqueEffectType(tech.effectType),
                                      value: evalRes.formattedValue,
                                    })}
                                  </span>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="btn btn--secondary"
            data-testid={CHAR_TEST_IDS.mdLoadEditorBtn}
            disabled={!canImport}
            onClick={handleLoadEditor}
          >
            {m.md_modal_load_editor_button()}
          </button>
          <button
            type="button"
            className="btn btn--primary"
            data-testid={CHAR_TEST_IDS.mdSaveDirectBtn}
            disabled={!canImport}
            onClick={handleSaveDirect}
          >
            {m.md_modal_save_direct_button()}
          </button>
        </div>
      </div>
    </div>
  );
}
