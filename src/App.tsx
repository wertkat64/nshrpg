import { useEffect, useState } from 'react';
import {
  GlossaryView,
  loadCatalog,
  toCatalogTechniqueSummary,
  type CatalogTechnique,
} from './catalog';
import {
  combatReducer,
  CombatView,
  loadCombatSession,
  saveCombatSession,
  type CombatAction,
  type CombatSetupDraft,
  type CombatStateWithUndo,
} from './combat';
import {
  APP_TEST_IDS,
  CharacterEditorView,
  DashboardView,
  deleteCharacter,
  loadCharacters,
  MarkdownImportModal,
  slugifyFilename,
  upsertCharacter,
  type StorageErrorCode,
} from './characters';
import {
  getLocalizedMarkdownTemplate,
  getMarkdownLabels,
  m,
  translateStorageError,
  useI18n,
} from './i18n';
import {
  calculateCharacterStats,
  characterToMarkdown,
  createEmptyCharacterDraft,
  isCatalogTechniqueRef,
  type CatalogTechniqueRef,
  type CatalogTechniqueSummary,
  type Character,
  type CharacterDraft,
} from './rules';

type ActiveTab = 'dashboard' | 'editor' | 'glossary' | 'combat';

let glossaryRefSequence = 0;

function createCatalogRefId(): string {
  try {
    const uuid = globalThis.crypto?.randomUUID?.();
    if (typeof uuid === 'string' && uuid.length > 0) {
      return uuid;
    }
  } catch {
    // Fallback below when crypto.randomUUID is unavailable.
  }
  glossaryRefSequence += 1;
  return `catref-${Date.now()}-${glossaryRefSequence}`;
}

type AppNotice =
  | { readonly tone: 'warn'; readonly code: 'STORAGE_RECOVERED' }
  | { readonly tone: 'error'; readonly code: 'STORAGE_ERROR'; readonly errorCode: StorageErrorCode }
  | { readonly tone: 'ok'; readonly code: 'CHARACTER_SAVED'; readonly name: string }
  | { readonly tone: 'ok'; readonly code: 'CHARACTER_DELETED'; readonly name: string }
  | { readonly tone: 'ok'; readonly code: 'CHARACTER_EXPORTED'; readonly filename: string }
  | { readonly tone: 'ok'; readonly code: 'COPIED_MARKDOWN' }
  | { readonly tone: 'ok'; readonly code: 'COPIED_TEMPLATE' }
  | { readonly tone: 'warn'; readonly code: 'COPY_FAILED' }
  | { readonly tone: 'ok'; readonly code: 'IMPORTED_LOADED'; readonly name: string }
  | { readonly tone: 'ok'; readonly code: 'IMPORTED_SAVED'; readonly name: string };

function renderNoticeText(notice: AppNotice): string {
  switch (notice.code) {
    case 'STORAGE_RECOVERED':
      return m.notice_storage_recovered();
    case 'STORAGE_ERROR':
      return translateStorageError(notice.errorCode);
    case 'CHARACTER_SAVED':
      return m.notice_saved({ name: notice.name });
    case 'CHARACTER_DELETED':
      return m.notice_deleted({ name: notice.name });
    case 'CHARACTER_EXPORTED':
      return m.notice_exported({ filename: notice.filename });
    case 'COPIED_MARKDOWN':
      return m.notice_copied_markdown();
    case 'COPIED_TEMPLATE':
      return m.notice_copied_template();
    case 'COPY_FAILED':
      return m.notice_copy_failed();
    case 'IMPORTED_LOADED':
      return m.notice_imported_loaded({ name: notice.name || m.default_character_name() });
    case 'IMPORTED_SAVED':
      return m.notice_imported_saved({ name: notice.name });
  }
}

function downloadMarkdownFile(filenameSlug: string, content: string): string {
  const filename = `${filenameSlug}.md`;
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

export function App() {
  const { locale, setLocale } = useI18n();
  const [initialStorageState] = useState(() => loadCharacters());
  const [characters, setCharacters] = useState<readonly Character[]>(
    initialStorageState.characters,
  );
  const [initialCombatStorage] = useState(() => loadCombatSession());
  const [combatState, setCombatState] = useState<CombatStateWithUndo>(() => ({
    session: initialCombatStorage.session,
    undoStack: [],
  }));
  const [combatSetupDraft, setCombatSetupDraft] = useState<CombatSetupDraft>(
    () => initialCombatStorage.setupDraft,
  );
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [draft, setDraft] = useState<CharacterDraft>(() => createEmptyCharacterDraft());
  const [hasNameError, setHasNameError] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [notice, setNotice] = useState<AppNotice | null>(() => {
    if (initialStorageState.errorCode !== null) {
      return { tone: 'error', code: 'STORAGE_ERROR', errorCode: initialStorageState.errorCode };
    }
    if (initialStorageState.recoveredFromCorruption) {
      return { tone: 'warn', code: 'STORAGE_RECOVERED' };
    }
    return null;
  });

  useEffect(() => {
    saveCombatSession(combatState.session, combatSetupDraft);
  }, [combatState.session, combatSetupDraft]);

  const handleCombatDispatch = (action: CombatAction) => {
    setCombatState((prev) => combatReducer(prev, action));
  };

  const handleAddToCombat = (character: Character) => {
    const calc = calculateCharacterStats(character.stats);
    setCombatSetupDraft((prev) => {
      const targetIdx = prev.slots.findIndex((s) => s.sourceCharacterId === null);
      const idxToUpdate = targetIdx >= 0 ? targetIdx : 0;
      const nextSlots = prev.slots.map((slot, idx) =>
        idx === idxToUpdate
          ? {
              ...slot,
              sourceCharacterId: character.id,
              name: character.profile.name,
              rankCode: calc.rank.code,
              stats: { ...character.stats },
              sheetTechniques: character.techniques.map((t) => ({ ...t })),
              maxVit: calc.derived.vit,
              maxCh: calc.derived.ch,
              baseVel: calc.derived.speed,
              resPercent: calc.derived.resPercent,
              basePer: calc.derived.per,
              baseRef: calc.derived.ref,
              equipmentSlotsMax: calc.specialEffects.equipmentSlots,
              intToolUsesMax: calc.specialEffects.supplementaryItems,
              oneHandedSeals: calc.specialEffects.oneHandedSeals,
            }
          : slot,
      );
      return { ...prev, slots: nextSlots };
    });
    setActiveTab('combat');
  };

  const handleDraftChange = (nextDraft: CharacterDraft) => {
    setDraft(nextDraft);
    if (hasNameError && nextDraft.profile.name.trim() !== '') {
      setHasNameError(false);
    }
  };

  const handleNewCharacter = () => {
    setDraft(createEmptyCharacterDraft());
    setHasNameError(false);
    setActiveTab('editor');
  };

  const handleEditCharacter = (character: Character) => {
    setDraft({
      id: character.id,
      profile: { ...character.profile },
      stats: { ...character.stats },
      techniques: character.techniques.map((t) => ({ ...t })),
    });
    setHasNameError(false);
    setActiveTab('editor');
  };

  const handleSaveEditorDraft = () => {
    if (draft.profile.name.trim() === '') {
      setHasNameError(true);
      return;
    }

    const result = upsertCharacter(draft);
    if (!result.ok || result.character === null) {
      setNotice({
        tone: 'error',
        code: 'STORAGE_ERROR',
        errorCode: result.errorCode ?? 'WRITE_ERROR',
      });
      return;
    }

    setCharacters(result.characters);
    setDraft({
      id: result.character.id,
      profile: { ...result.character.profile },
      stats: { ...result.character.stats },
      techniques: result.character.techniques.map((t) => ({ ...t })),
    });
    setHasNameError(false);
    setNotice({
      tone: 'ok',
      code: 'CHARACTER_SAVED',
      name: result.character.profile.name,
    });
  };

  const handleDeleteCharacter = (character: Character) => {
    const result = deleteCharacter(character.id);
    if (!result.ok) {
      setNotice({
        tone: 'error',
        code: 'STORAGE_ERROR',
        errorCode: result.errorCode ?? 'DELETE_ERROR',
      });
      return;
    }

    setCharacters(result.characters);
    if (draft.id === character.id) {
      setDraft({ ...draft, id: null });
    }
    setNotice({
      tone: 'ok',
      code: 'CHARACTER_DELETED',
      name: character.profile.name,
    });
  };

  const buildCatalogLookup = async (
    target: Character | CharacterDraft,
  ): Promise<((catalogId: string) => CatalogTechniqueSummary | undefined) | undefined> => {
    if (!target.techniques.some(isCatalogTechniqueRef)) {
      return undefined;
    }
    const index = await loadCatalog();
    return (catalogId: string) => {
      const tech = index.byId.get(catalogId);
      return tech ? toCatalogTechniqueSummary(tech) : undefined;
    };
  };

  const handleExportMarkdown = async (target: Character | CharacterDraft) => {
    const catalogLookup = await buildCatalogLookup(target);
    const content = characterToMarkdown(target, getMarkdownLabels(), catalogLookup);
    const filename = downloadMarkdownFile(slugifyFilename(target.profile.name), content);
    setNotice({ tone: 'ok', code: 'CHARACTER_EXPORTED', filename });
  };

  const handleCopyEditorMarkdown = async () => {
    const catalogLookup = await buildCatalogLookup(draft);
    const copied = await copyText(characterToMarkdown(draft, getMarkdownLabels(), catalogLookup));
    setNotice(
      copied
        ? { tone: 'ok', code: 'COPIED_MARKDOWN' }
        : { tone: 'warn', code: 'COPY_FAILED' },
    );
  };

  const handleAddCatalogTechniqueToDraft = (technique: CatalogTechnique) => {
    const alreadyAdded = draft.techniques.some(
      (t) => isCatalogTechniqueRef(t) && t.catalogId === technique.id,
    );
    if (alreadyAdded) return;
    const ref: CatalogTechniqueRef = {
      kind: 'catalog',
      id: createCatalogRefId(),
      catalogId: technique.id,
      cachedName: technique.name,
    };
    setDraft((prev) => ({
      ...prev,
      techniques: [...prev.techniques, ref],
    }));
  };

  const handleCopyTemplate = async () => {
    const copied = await copyText(getLocalizedMarkdownTemplate());
    setNotice(
      copied
        ? { tone: 'ok', code: 'COPIED_TEMPLATE' }
        : { tone: 'warn', code: 'COPY_FAILED' },
    );
  };

  const handleLoadImportedIntoEditor = (importedDraft: CharacterDraft) => {
    setDraft(importedDraft);
    setHasNameError(false);
    setIsImportModalOpen(false);
    setActiveTab('editor');
    setNotice({
      tone: 'ok',
      code: 'IMPORTED_LOADED',
      name: importedDraft.profile.name,
    });
  };

  const handleSaveImportedDirect = (importedDraft: CharacterDraft) => {
    const normalizedDraft: CharacterDraft =
      importedDraft.profile.name.trim() === ''
        ? {
            ...importedDraft,
            profile: { ...importedDraft.profile, name: m.default_imported_name() },
          }
        : importedDraft;

    const result = upsertCharacter(normalizedDraft);
    if (!result.ok || result.character === null) {
      setNotice({
        tone: 'error',
        code: 'STORAGE_ERROR',
        errorCode: result.errorCode ?? 'WRITE_ERROR',
      });
      return;
    }

    setCharacters(result.characters);
    setIsImportModalOpen(false);
    setActiveTab('dashboard');
    setNotice({
      tone: 'ok',
      code: 'IMPORTED_SAVED',
      name: result.character.profile.name,
    });
  };

  return (
    <div className="app">
      <header className="app-header app-header--shell">
        <div className="app-header-titles">
          <h1>{m.app_title()}</h1>
          <p>{m.app_subtitle()}</p>
        </div>

        <div className="app-header-controls">
          <nav className="app-tabs" role="tablist" aria-label={m.nav_primary_views_aria()}>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'dashboard'}
              className={`tab-btn${activeTab === 'dashboard' ? ' tab-btn--active' : ''}`}
              data-testid={APP_TEST_IDS.tabDashboard}
              onClick={() => setActiveTab('dashboard')}
            >
              {m.tab_dashboard()} ({characters.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'editor'}
              className={`tab-btn${activeTab === 'editor' ? ' tab-btn--active' : ''}`}
              data-testid={APP_TEST_IDS.tabEditor}
              onClick={() => setActiveTab('editor')}
            >
              {m.tab_editor()}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'glossary'}
              className={`tab-btn${activeTab === 'glossary' ? ' tab-btn--active' : ''}`}
              data-testid={APP_TEST_IDS.tabGlossary}
              onClick={() => setActiveTab('glossary')}
            >
              {m.tab_glossary()}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'combat'}
              className={`tab-btn${activeTab === 'combat' ? ' tab-btn--active' : ''}`}
              data-testid={APP_TEST_IDS.tabCombat}
              onClick={() => setActiveTab('combat')}
            >
              {combatState.session !== null &&
              (combatState.session.phase === 'active' ||
                combatState.session.phase === 'prep')
                ? m.tab_combat_active({ round: combatState.session.round })
                : m.tab_combat()}
            </button>
          </nav>

          <div className="locale-switcher" role="group" aria-label={m.locale_switcher_aria()}>
            <button
              type="button"
              className={`locale-btn${locale === 'es' ? ' locale-btn--active' : ''}`}
              data-testid={APP_TEST_IDS.localeEsBtn}
              aria-pressed={locale === 'es'}
              aria-label={m.locale_switch_es_aria()}
              onClick={() => setLocale('es')}
            >
              {m.locale_code_es()}
            </button>
            <button
              type="button"
              className={`locale-btn${locale === 'en' ? ' locale-btn--active' : ''}`}
              data-testid={APP_TEST_IDS.localeEnBtn}
              aria-pressed={locale === 'en'}
              aria-label={m.locale_switch_en_aria()}
              onClick={() => setLocale('en')}
            >
              {m.locale_code_en()}
            </button>
          </div>
        </div>
      </header>

      {notice !== null && (
        <div
          className={`app-notice app-notice--${notice.tone}`}
          role="status"
          aria-live="polite"
          data-testid={APP_TEST_IDS.notice}
        >
          <span>{renderNoticeText(notice)}</span>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            onClick={() => setNotice(null)}
          >
            {m.notice_close()}
          </button>
        </div>
      )}

      <main>
        {activeTab === 'dashboard' ? (
          <DashboardView
            characters={characters}
            onNewCharacter={handleNewCharacter}
            onOpenImport={() => setIsImportModalOpen(true)}
            onEditCharacter={handleEditCharacter}
            onAddToCombat={handleAddToCombat}
            onExportCharacter={(character) => {
              void handleExportMarkdown(character);
            }}
            onDeleteCharacter={handleDeleteCharacter}
          />
        ) : activeTab === 'editor' ? (
          <CharacterEditorView
            draft={draft}
            hasNameError={hasNameError}
            onChangeDraft={handleDraftChange}
            onSave={handleSaveEditorDraft}
            onOpenImport={() => setIsImportModalOpen(true)}
            onCopyMarkdown={() => {
              void handleCopyEditorMarkdown();
            }}
            onExportMarkdown={() => {
              void handleExportMarkdown(draft);
            }}
            onResetNew={handleNewCharacter}
          />
        ) : activeTab === 'glossary' ? (
          <GlossaryView
            draft={draft}
            characters={characters}
            onAddTechniqueToDraft={handleAddCatalogTechniqueToDraft}
          />
        ) : (
          <CombatView
            combatState={combatState}
            setupDraft={combatSetupDraft}
            characters={characters}
            onDispatch={handleCombatDispatch}
            onChangeSetupDraft={setCombatSetupDraft}
          />
        )}
      </main>

      <MarkdownImportModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        onCopyTemplate={() => {
          void handleCopyTemplate();
        }}
        onLoadIntoEditor={handleLoadImportedIntoEditor}
        onSaveDirectToDashboard={handleSaveImportedDirect}
      />
    </div>
  );
}
