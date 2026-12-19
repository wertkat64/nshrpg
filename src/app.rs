use leptos::prelude::*;

use crate::catalog::{
    CatalogTechnique, GlossaryView, provide_catalog, to_catalog_technique_summary,
};
use crate::characters::{
    CharacterEditorView, DashboardView, MarkdownImportModal, StorageErrorCode, delete_character,
    load_characters, slugify_filename, upsert_character,
};
use crate::combat::{
    CombatAction, CombatSetupDraft, CombatStateWithUndo, CombatView, combat_reducer,
    load_combat_session, save_combat_session,
};
use crate::i18n::{
    AppLocale, get_localized_markdown_template, get_markdown_labels, provide_i18n, t, t_args,
    translate_storage_error,
};
use crate::rules::{
    CatalogTechniqueRef, Character, CharacterDraft, CharacterTechnique, calculate_character_stats,
    character_to_markdown,
};
use crate::time_util::generate_id;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ActiveTab {
    Dashboard,
    Editor,
    Glossary,
    Combat,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum NoticeTone {
    Ok,
    Warn,
    Error,
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum AppNotice {
    StorageRecovered,
    StorageError(StorageErrorCode),
    CharacterSaved(String),
    CharacterDeleted(String),
    CharacterExported(String),
    CopiedMarkdown,
    CopiedTemplate,
    CopyFailed,
    ImportedLoaded(String),
    ImportedSaved(String),
}

impl AppNotice {
    fn tone(&self) -> NoticeTone {
        match self {
            AppNotice::StorageRecovered | AppNotice::CopyFailed => NoticeTone::Warn,
            AppNotice::StorageError(_) => NoticeTone::Error,
            _ => NoticeTone::Ok,
        }
    }

    fn render(&self, locale: AppLocale) -> String {
        match self {
            AppNotice::StorageRecovered => t(locale, "notice_storage_recovered"),
            AppNotice::StorageError(code) => translate_storage_error(locale, *code),
            AppNotice::CharacterSaved(name) => {
                t_args(locale, "notice_saved", &[("name", name.clone())])
            }
            AppNotice::CharacterDeleted(name) => {
                t_args(locale, "notice_deleted", &[("name", name.clone())])
            }
            AppNotice::CharacterExported(filename) => {
                t_args(locale, "notice_exported", &[("filename", filename.clone())])
            }
            AppNotice::CopiedMarkdown => t(locale, "notice_copied_markdown"),
            AppNotice::CopiedTemplate => t(locale, "notice_copied_template"),
            AppNotice::CopyFailed => t(locale, "notice_copy_failed"),
            AppNotice::ImportedLoaded(name) => {
                let display = if name.trim().is_empty() {
                    t(locale, "default_character_name")
                } else {
                    name.clone()
                };
                t_args(locale, "notice_imported_loaded", &[("name", display)])
            }
            AppNotice::ImportedSaved(name) => {
                t_args(locale, "notice_imported_saved", &[("name", name.clone())])
            }
        }
    }
}

#[cfg(target_arch = "wasm32")]
fn download_markdown_file(filename_slug: &str, content: &str) -> String {
    use wasm_bindgen::JsCast;

    let filename = format!("{filename_slug}.md");
    let parts = js_sys::Array::new();
    parts.push(&wasm_bindgen::JsValue::from_str(content));
    let opts = web_sys::BlobPropertyBag::new();
    opts.set_type("text/markdown;charset=utf-8");

    if let Ok(blob) = web_sys::Blob::new_with_str_sequence_and_options(&parts, &opts)
        && let Ok(url) = web_sys::Url::create_object_url_with_blob(&blob)
        && let Some(doc) = web_sys::window().and_then(|w| w.document())
        && let Ok(el) = doc.create_element("a")
        && let Ok(anchor) = el.dyn_into::<web_sys::HtmlAnchorElement>()
    {
        anchor.set_href(&url);
        anchor.set_download(&filename);
        if let Some(body) = doc.body() {
            let _ = body.append_child(&anchor);
            anchor.click();
            let _ = body.remove_child(&anchor);
        }
        let _ = web_sys::Url::revoke_object_url(&url);
    }
    filename
}

#[cfg(not(target_arch = "wasm32"))]
fn download_markdown_file(filename_slug: &str, _content: &str) -> String {
    format!("{filename_slug}.md")
}

#[cfg(target_arch = "wasm32")]
fn copy_text_async(text: String, on_done: impl FnOnce(bool) + 'static) {
    wasm_bindgen_futures::spawn_local(async move {
        let ok = async {
            let window = web_sys::window()?;
            let clipboard = window.navigator().clipboard();
            let promise = clipboard.write_text(&text);
            wasm_bindgen_futures::JsFuture::from(promise).await.ok()?;
            Some(())
        }
        .await
        .is_some();
        on_done(ok);
    });
}

#[cfg(not(target_arch = "wasm32"))]
fn copy_text_async(_text: String, on_done: impl FnOnce(bool) + 'static) {
    on_done(false);
}

#[component]
pub fn App() -> impl IntoView {
    let i18n = provide_i18n();
    let catalog = provide_catalog();

    let initial_storage = load_characters();
    let characters: RwSignal<Vec<Character>> = RwSignal::new(initial_storage.characters);

    let initial_combat = load_combat_session();
    let combat_state: RwSignal<CombatStateWithUndo> = RwSignal::new(CombatStateWithUndo {
        session: initial_combat.session,
        undo_stack: Vec::new(),
    });
    let combat_setup_draft: RwSignal<CombatSetupDraft> = RwSignal::new(initial_combat.setup_draft);

    let active_tab: RwSignal<ActiveTab> = RwSignal::new(ActiveTab::Dashboard);
    let draft: RwSignal<CharacterDraft> = RwSignal::new(CharacterDraft::empty());
    let has_name_error: RwSignal<bool> = RwSignal::new(false);
    let is_import_modal_open: RwSignal<bool> = RwSignal::new(false);

    let initial_notice = if let Some(err) = initial_storage.error_code {
        Some(AppNotice::StorageError(err))
    } else if initial_storage.recovered_from_corruption {
        Some(AppNotice::StorageRecovered)
    } else {
        None
    };
    let notice: RwSignal<Option<AppNotice>> = RwSignal::new(initial_notice);

    // Persist combat session and setup draft whenever they change.
    Effect::new(move |_| {
        let cs = combat_state.get();
        let sd = combat_setup_draft.get();
        save_combat_session(cs.session.as_ref(), &sd);
    });

    let handle_combat_dispatch = Callback::new(move |action: CombatAction| {
        combat_state.update(|prev| {
            let next = combat_reducer(prev.clone(), action);
            *prev = next;
        });
    });

    let handle_add_to_combat = Callback::new(move |character: Character| {
        let calc = calculate_character_stats(character.stats);
        combat_setup_draft.update(|prev| {
            let idx = prev
                .slots
                .iter()
                .position(|s| s.source_character_id.is_none())
                .unwrap_or(0);
            if let Some(slot) = prev.slots.get_mut(idx) {
                slot.source_character_id = Some(character.id.clone());
                slot.name = character.profile.name.clone();
                slot.rank_code = calc.rank.code.as_str().to_string();
                slot.stats = Some(character.stats);
                slot.sheet_techniques = character.techniques.clone();
                slot.max_vit = calc.derived.vit;
                slot.max_ch = calc.derived.ch;
                slot.base_vel = calc.derived.speed;
                slot.int_tool_uses_max = calc.special_effects.supplementary_items;
            }
        });
        active_tab.set(ActiveTab::Combat);
    });

    let handle_draft_change = Callback::new(move |next_draft: CharacterDraft| {
        if has_name_error.get_untracked() && !next_draft.profile.name.trim().is_empty() {
            has_name_error.set(false);
        }
        draft.set(next_draft);
    });

    let handle_new_character = Callback::new(move |_: ()| {
        draft.set(CharacterDraft::empty());
        has_name_error.set(false);
        active_tab.set(ActiveTab::Editor);
    });

    let handle_edit_character = Callback::new(move |character: Character| {
        draft.set(character.to_draft());
        has_name_error.set(false);
        active_tab.set(ActiveTab::Editor);
    });

    let handle_save_editor = Callback::new(move |_: ()| {
        let cur = draft.get_untracked();
        if cur.profile.name.trim().is_empty() {
            has_name_error.set(true);
            return;
        }
        let res = upsert_character(&cur);
        if !res.ok {
            notice.set(Some(AppNotice::StorageError(
                res.error_code.unwrap_or(StorageErrorCode::WriteError),
            )));
            return;
        }
        characters.set(res.characters);
        if let Some(saved) = res.character {
            let saved_name = saved.profile.name.clone();
            draft.set(saved.to_draft());
            has_name_error.set(false);
            notice.set(Some(AppNotice::CharacterSaved(saved_name)));
        }
    });

    let handle_delete_character = Callback::new(move |character: Character| {
        let res = delete_character(&character.id);
        if !res.ok {
            notice.set(Some(AppNotice::StorageError(
                res.error_code.unwrap_or(StorageErrorCode::DeleteError),
            )));
            return;
        }
        characters.set(res.characters);
        if draft.get_untracked().id.as_deref() == Some(character.id.as_str()) {
            draft.update(|d| d.id = None);
        }
        notice.set(Some(AppNotice::CharacterDeleted(character.profile.name)));
    });

    let export_draft_md = move |target: &CharacterDraft| -> String {
        let labels = get_markdown_labels(i18n.get_untracked());
        let cat_idx = catalog.index.get_untracked();
        if let Some(idx) = cat_idx.as_ref() {
            let lookup = |cid: &str| idx.by_id.get(cid).map(to_catalog_technique_summary);
            character_to_markdown(target, &labels, Some(&lookup))
        } else {
            character_to_markdown(target, &labels, None)
        }
    };

    let handle_export_character = Callback::new(move |character: Character| {
        let target = character.to_draft();
        let content = export_draft_md(&target);
        let filename = download_markdown_file(&slugify_filename(&target.profile.name), &content);
        notice.set(Some(AppNotice::CharacterExported(filename)));
    });

    let handle_export_editor = Callback::new(move |_: ()| {
        let target = draft.get_untracked();
        let content = export_draft_md(&target);
        let filename = download_markdown_file(&slugify_filename(&target.profile.name), &content);
        notice.set(Some(AppNotice::CharacterExported(filename)));
    });

    let handle_copy_editor_md = Callback::new(move |_: ()| {
        let target = draft.get_untracked();
        let content = export_draft_md(&target);
        copy_text_async(content, move |ok| {
            notice.set(Some(if ok {
                AppNotice::CopiedMarkdown
            } else {
                AppNotice::CopyFailed
            }));
        });
    });

    let handle_copy_template = Callback::new(move |_: ()| {
        let tpl = get_localized_markdown_template(i18n.get_untracked());
        copy_text_async(tpl, move |ok| {
            notice.set(Some(if ok {
                AppNotice::CopiedTemplate
            } else {
                AppNotice::CopyFailed
            }));
        });
    });

    let handle_add_catalog_to_draft = Callback::new(move |tech: CatalogTechnique| {
        draft.update(|prev| {
            if prev
                .techniques
                .iter()
                .any(|t| t.as_catalog().is_some_and(|r| r.catalog_id == tech.id))
            {
                return;
            }
            prev.techniques
                .push(CharacterTechnique::Catalog(CatalogTechniqueRef {
                    id: generate_id("catref"),
                    catalog_id: tech.id,
                    cached_name: tech.name,
                }));
        });
    });

    let handle_load_imported = Callback::new(move |imported: CharacterDraft| {
        let name = imported.profile.name.clone();
        draft.set(imported);
        has_name_error.set(false);
        is_import_modal_open.set(false);
        active_tab.set(ActiveTab::Editor);
        notice.set(Some(AppNotice::ImportedLoaded(name)));
    });

    let handle_save_imported_direct = Callback::new(move |mut imported: CharacterDraft| {
        if imported.profile.name.trim().is_empty() {
            imported.profile.name = t(i18n.get_untracked(), "default_imported_name");
        }
        let res = upsert_character(&imported);
        if !res.ok {
            notice.set(Some(AppNotice::StorageError(
                res.error_code.unwrap_or(StorageErrorCode::WriteError),
            )));
            return;
        }
        characters.set(res.characters);
        is_import_modal_open.set(false);
        active_tab.set(ActiveTab::Dashboard);
        if let Some(saved) = res.character {
            notice.set(Some(AppNotice::ImportedSaved(saved.profile.name)));
        }
    });

    let tab_btn_cls = move |tab: ActiveTab| {
        if active_tab.get() == tab {
            "cursor-pointer rounded-lg border border-accent bg-accent px-3 py-1.5 text-xs font-bold text-bg transition"
        } else {
            "cursor-pointer rounded-lg border border-edge bg-panel-soft px-3 py-1.5 text-xs font-medium text-ink transition hover:border-accent"
        }
    };

    view! {
        <div class="mx-auto max-w-7xl px-4 pb-12 pt-5">
            <header class="mb-5 flex flex-wrap items-center justify-between gap-4 border-l-4 border-accent pl-3.5">
                <div class="min-w-0">
                    <h1 class="text-xl font-bold tracking-tight text-ink sm:text-2xl">
                        {move || t(i18n.get(), "app_title")}
                    </h1>
                    <p class="mt-0.5 text-xs text-muted sm:text-sm">
                        {move || t(i18n.get(), "app_subtitle")}
                    </p>
                </div>

                <div class="flex flex-wrap items-center gap-2.5">
                    <nav
                        class="flex flex-wrap items-center gap-1.5"
                        role="tablist"
                        aria-label=move || t(i18n.get(), "nav_primary_views_aria")
                    >
                        <button
                            type="button"
                            role="tab"
                            aria-selected=move || (active_tab.get() == ActiveTab::Dashboard).to_string()
                            class=move || tab_btn_cls(ActiveTab::Dashboard)
                            data-testid="tab-dashboard"
                            on:click=move |_| active_tab.set(ActiveTab::Dashboard)
                        >
                            {move || format!("{} ({})", t(i18n.get(), "tab_dashboard"), characters.get().len())}
                        </button>
                        <button
                            type="button"
                            role="tab"
                            aria-selected=move || (active_tab.get() == ActiveTab::Editor).to_string()
                            class=move || tab_btn_cls(ActiveTab::Editor)
                            data-testid="tab-editor"
                            on:click=move |_| active_tab.set(ActiveTab::Editor)
                        >
                            {move || t(i18n.get(), "tab_editor")}
                        </button>
                        <button
                            type="button"
                            role="tab"
                            aria-selected=move || (active_tab.get() == ActiveTab::Glossary).to_string()
                            class=move || tab_btn_cls(ActiveTab::Glossary)
                            data-testid="tab-glossary"
                            on:click=move |_| active_tab.set(ActiveTab::Glossary)
                        >
                            {move || t(i18n.get(), "tab_glossary")}
                        </button>
                        <button
                            type="button"
                            role="tab"
                            aria-selected=move || (active_tab.get() == ActiveTab::Combat).to_string()
                            class=move || tab_btn_cls(ActiveTab::Combat)
                            data-testid="tab-combat"
                            on:click=move |_| active_tab.set(ActiveTab::Combat)
                        >
                            {move || {
                                let loc = i18n.get();
                                if let Some(sess) = combat_state.get().session {
                                    t_args(loc, "tab_combat_active", &[("round", sess.round.to_string())])
                                } else {
                                    t(loc, "tab_combat")
                                }
                            }}
                        </button>
                    </nav>

                    <div
                        class="inline-flex overflow-hidden rounded-lg border border-edge bg-panel-soft"
                        role="group"
                        aria-label=move || t(i18n.get(), "locale_switcher_aria")
                    >
                        <button
                            type="button"
                            class=move || {
                                if i18n.get() == AppLocale::Es {
                                    "cursor-pointer bg-accent px-2.5 py-1.5 text-xs font-bold text-bg"
                                } else {
                                    "cursor-pointer px-2.5 py-1.5 text-xs font-medium text-muted hover:text-ink"
                                }
                            }
                            data-testid="locale-es-btn"
                            aria-pressed=move || (i18n.get() == AppLocale::Es).to_string()
                            aria-label=move || t(i18n.get(), "locale_switch_es_aria")
                            on:click=move |_| i18n.set_locale(AppLocale::Es)
                        >
                            {move || t(i18n.get(), "locale_code_es")}
                        </button>
                        <button
                            type="button"
                            class=move || {
                                if i18n.get() == AppLocale::En {
                                    "cursor-pointer bg-accent px-2.5 py-1.5 text-xs font-bold text-bg"
                                } else {
                                    "cursor-pointer px-2.5 py-1.5 text-xs font-medium text-muted hover:text-ink"
                                }
                            }
                            data-testid="locale-en-btn"
                            aria-pressed=move || (i18n.get() == AppLocale::En).to_string()
                            aria-label=move || t(i18n.get(), "locale_switch_en_aria")
                            on:click=move |_| i18n.set_locale(AppLocale::En)
                        >
                            {move || t(i18n.get(), "locale_code_en")}
                        </button>
                    </div>
                </div>
            </header>

            {move || {
                let loc = i18n.get();
                notice.get().map(|n| {
                    let cls = match n.tone() {
                        NoticeTone::Ok => "mb-4 flex items-center justify-between gap-3 rounded-xl border border-ok/40 bg-ok/10 px-4 py-2.5 text-sm text-green-200",
                        NoticeTone::Warn => "mb-4 flex items-center justify-between gap-3 rounded-xl border border-warn/40 bg-warn/10 px-4 py-2.5 text-sm text-yellow-200",
                        NoticeTone::Error => "mb-4 flex items-center justify-between gap-3 rounded-xl border border-err/50 bg-err/10 px-4 py-2.5 text-sm text-red-200",
                    };
                    view! {
                        <div class=cls role="status" aria-live="polite" data-testid="app-notice">
                            <span>{n.render(loc)}</span>
                            <button
                                type="button"
                                class="cursor-pointer rounded-lg border border-edge bg-panel px-2.5 py-1 text-xs font-medium text-ink transition hover:border-accent"
                                on:click=move |_| notice.set(None)
                            >
                                {t(loc, "notice_close")}
                            </button>
                        </div>
                    }
                })
            }}

            <main>
                {move || match active_tab.get() {
                    ActiveTab::Dashboard => view! {
                        <DashboardView
                            characters=characters.into()
                            on_new_character=handle_new_character
                            on_open_import=Callback::new(move |_| is_import_modal_open.set(true))
                            on_edit_character=handle_edit_character
                            on_add_to_combat=handle_add_to_combat
                            on_export_character=handle_export_character
                            on_delete_character=handle_delete_character
                        />
                    }
                    .into_any(),
                    ActiveTab::Editor => view! {
                        <CharacterEditorView
                            draft=draft.into()
                            has_name_error=has_name_error.into()
                            on_change_draft=handle_draft_change
                            on_save=handle_save_editor
                            on_open_import=Callback::new(move |_| is_import_modal_open.set(true))
                            on_copy_markdown=handle_copy_editor_md
                            on_export_markdown=handle_export_editor
                            on_reset_new=handle_new_character
                        />
                    }
                    .into_any(),
                    ActiveTab::Glossary => view! {
                        <GlossaryView
                            draft=draft.into()
                            characters=characters.into()
                            on_add_technique_to_draft=handle_add_catalog_to_draft
                        />
                    }
                    .into_any(),
                    ActiveTab::Combat => view! {
                        <CombatView
                            combat_state=combat_state.into()
                            setup_draft=combat_setup_draft.into()
                            characters=characters.into()
                            on_dispatch=handle_combat_dispatch
                            on_change_setup_draft=Callback::new(move |next| combat_setup_draft.set(next))
                        />
                    }
                    .into_any(),
                }}
            </main>

            <MarkdownImportModal
                is_open=is_import_modal_open.into()
                on_close=Callback::new(move |_| is_import_modal_open.set(false))
                on_copy_template=handle_copy_template
                on_load_into_editor=handle_load_imported
                on_save_direct_to_dashboard=handle_save_imported_direct
            />
        </div>
    }
}
