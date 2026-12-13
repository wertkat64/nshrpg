import { m, useI18n } from '../../i18n';
import type {
  CharacterDraft,
  CharacterProfile,
  CharacterTechnique,
  StatsMap,
} from '../../rules';
import { StatsCalculator } from '../../stats';
import { CHAR_TEST_IDS } from '../constants/ui';
import { ProfileForm } from './ProfileForm';
import { TechniquesPanel } from './TechniquesPanel';

export interface CharacterEditorViewProps {
  readonly draft: CharacterDraft;
  readonly hasNameError: boolean;
  readonly onChangeDraft: (nextDraft: CharacterDraft) => void;
  readonly onSave: () => void;
  readonly onOpenImport: () => void;
  readonly onCopyMarkdown: () => void;
  readonly onExportMarkdown: () => void;
  readonly onResetNew: () => void;
}

export function CharacterEditorView({
  draft,
  hasNameError,
  onChangeDraft,
  onSave,
  onOpenImport,
  onCopyMarkdown,
  onExportMarkdown,
  onResetNew,
}: CharacterEditorViewProps) {
  useI18n();

  const handleProfileChange = (nextProfile: CharacterProfile) => {
    onChangeDraft({ ...draft, profile: nextProfile });
  };

  const handleStatsChange = (nextStats: StatsMap) => {
    onChangeDraft({ ...draft, stats: nextStats });
  };

  const handleTechniquesChange = (nextTechniques: readonly CharacterTechnique[]) => {
    onChangeDraft({ ...draft, techniques: nextTechniques });
  };

  return (
    <div className="editor-layout">
      <div className="editor-toolbar panel" data-testid={CHAR_TEST_IDS.editorToolbar}>
        <div className="editor-mode-group">
          <span className={`mode-badge${draft.id !== null ? ' mode-badge--editing' : ''}`}>
            {draft.id !== null ? m.editor_mode_editing() : m.editor_mode_new()}
          </span>
          {draft.profile.name.trim() !== '' && (
            <strong className="editor-title-preview">{draft.profile.name}</strong>
          )}
        </div>

        <div className="btn-row">
          <button
            type="button"
            className="btn btn--primary"
            data-testid={CHAR_TEST_IDS.editorSaveBtn}
            onClick={onSave}
          >
            {m.editor_save_button()}
          </button>
          <button
            type="button"
            className="btn btn--secondary"
            data-testid={CHAR_TEST_IDS.editorImportBtn}
            onClick={onOpenImport}
          >
            {m.editor_import_button()}
          </button>
          <button
            type="button"
            className="btn btn--secondary"
            data-testid={CHAR_TEST_IDS.editorCopyMdBtn}
            onClick={onCopyMarkdown}
          >
            {m.editor_copy_md_button()}
          </button>
          <button
            type="button"
            className="btn btn--secondary"
            data-testid={CHAR_TEST_IDS.editorExportMdBtn}
            onClick={onExportMarkdown}
          >
            {m.editor_export_md_button()}
          </button>
          <button
            type="button"
            className="btn btn--secondary"
            data-testid={CHAR_TEST_IDS.editorClearBtn}
            onClick={onResetNew}
          >
            {m.editor_clear_button()}
          </button>
        </div>
      </div>

      <ProfileForm
        profile={draft.profile}
        hasNameError={hasNameError}
        onChange={handleProfileChange}
      />

      <StatsCalculator
        embedded
        stats={draft.stats}
        onChange={handleStatsChange}
      />

      <TechniquesPanel
        techniques={draft.techniques}
        stats={draft.stats}
        onChange={handleTechniquesChange}
      />
    </div>
  );
}
