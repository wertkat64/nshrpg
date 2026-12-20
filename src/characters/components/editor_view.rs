use leptos::prelude::*;

use crate::characters::components::profile_form::ProfileForm;
use crate::characters::components::techniques_panel::TechniquesPanel;
use crate::i18n::{t, use_i18n};
use crate::rules::{CharacterDraft, CharacterProfile, CharacterTechnique, StatsMap};
use crate::stats::StatsCalculator;

#[component]
pub fn CharacterEditorView(
    draft: Signal<CharacterDraft>,
    has_name_error: Signal<bool>,
    on_change_draft: Callback<CharacterDraft>,
    on_save: Callback<()>,
    on_open_import: Callback<()>,
    on_copy_markdown: Callback<()>,
    on_export_markdown: Callback<()>,
    on_reset_new: Callback<()>,
) -> impl IntoView {
    let i18n = use_i18n();

    let handle_profile_change = Callback::new(move |next_profile: CharacterProfile| {
        let mut next = draft.get_untracked();
        next.profile = next_profile;
        on_change_draft.run(next);
    });

    let handle_stats_change = Callback::new(move |next_stats: StatsMap| {
        let mut next = draft.get_untracked();
        next.stats = next_stats;
        on_change_draft.run(next);
    });

    let handle_techniques_change = Callback::new(move |next_techs: Vec<CharacterTechnique>| {
        let mut next = draft.get_untracked();
        next.techniques = next_techs;
        on_change_draft.run(next);
    });

    view! {
        <div class="flex flex-col gap-4">
            <div
                class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-edge bg-panel p-4"
                data-testid="editor-toolbar"
            >
                <div class="flex flex-wrap items-center gap-2.5">
                    <span class=move || {
                        if draft.get().id.is_some() {
                            "rounded-full border border-accent/40 bg-accent-soft px-3 py-0.5 text-xs font-semibold text-accent"
                        } else {
                            "rounded-full border border-edge bg-panel-soft px-3 py-0.5 text-xs font-semibold text-muted"
                        }
                    }>
                        {move || {
                            let loc = i18n.get();
                            if draft.get().id.is_some() {
                                t(loc, "editor_mode_editing")
                            } else {
                                t(loc, "editor_mode_new")
                            }
                        }}
                    </span>
                    {move || {
                        let name = draft.get().profile.name;
                        (!name.trim().is_empty()).then(|| view! {
                            <strong class="text-base font-bold text-ink">{name}</strong>
                        })
                    }}
                </div>

                <div class="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        class="cursor-pointer rounded-lg border border-accent bg-accent px-3.5 py-2 text-xs font-semibold text-bg transition hover:brightness-110"
                        data-testid="editor-save-btn"
                        on:click=move |_| on_save.run(())
                    >
                        {move || t(i18n.get(), "editor_save_button")}
                    </button>
                    <button
                        type="button"
                        class="cursor-pointer rounded-lg border border-edge bg-panel-soft px-3 py-2 text-xs font-medium text-ink transition hover:border-accent"
                        data-testid="editor-import-btn"
                        on:click=move |_| on_open_import.run(())
                    >
                        {move || t(i18n.get(), "editor_import_button")}
                    </button>
                    <button
                        type="button"
                        class="cursor-pointer rounded-lg border border-edge bg-panel-soft px-3 py-2 text-xs font-medium text-ink transition hover:border-accent"
                        data-testid="editor-copy-md-btn"
                        on:click=move |_| on_copy_markdown.run(())
                    >
                        {move || t(i18n.get(), "editor_copy_md_button")}
                    </button>
                    <button
                        type="button"
                        class="cursor-pointer rounded-lg border border-edge bg-panel-soft px-3 py-2 text-xs font-medium text-ink transition hover:border-accent"
                        data-testid="editor-export-md-btn"
                        on:click=move |_| on_export_markdown.run(())
                    >
                        {move || t(i18n.get(), "editor_export_md_button")}
                    </button>
                    <button
                        type="button"
                        class="cursor-pointer rounded-lg border border-edge bg-panel-soft px-3 py-2 text-xs font-medium text-ink transition hover:border-accent"
                        data-testid="editor-clear-btn"
                        on:click=move |_| on_reset_new.run(())
                    >
                        {move || t(i18n.get(), "editor_clear_button")}
                    </button>
                </div>
            </div>

            <ProfileForm
                profile=Signal::derive(move || draft.get().profile)
                has_name_error=has_name_error
                on_change=handle_profile_change
            />

            <StatsCalculator
                stats=Signal::derive(move || draft.get().stats)
                vit_bonus=Signal::derive(move || draft.get().profile.vit_bonus)
                ch_bonus=Signal::derive(move || draft.get().profile.ch_bonus)
                int_uses_bonus=Signal::derive(move || draft.get().profile.int_uses_bonus)
                on_change=handle_stats_change
            />

            <TechniquesPanel
                techniques=Signal::derive(move || draft.get().techniques)
                stats=Signal::derive(move || draft.get().stats)
                on_change=handle_techniques_change
            />
        </div>
    }
}
