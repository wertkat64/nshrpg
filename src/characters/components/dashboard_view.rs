use leptos::prelude::*;

use crate::i18n::{
    t, t_args, translate_ninja_rank_display, translate_rank_label, use_i18n,
};
use crate::rules::{
    Character, MAX_TOTAL_VALUE, calculate_character_stats, format_total_points,
};
use crate::stats::rank_badge_classes;

#[component]
pub fn DashboardView(
    characters: Signal<Vec<Character>>,
    on_new_character: Callback<()>,
    on_open_import: Callback<()>,
    on_edit_character: Callback<Character>,
    on_add_to_combat: Callback<Character>,
    on_export_character: Callback<Character>,
    on_delete_character: Callback<Character>,
) -> impl IntoView {
    let i18n = use_i18n();
    let pending_delete_id: RwSignal<Option<String>> = RwSignal::new(None);

    view! {
        <div class="flex flex-col gap-4">
            <div class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-edge bg-panel p-4">
                <h2 class="text-xs font-bold uppercase tracking-widest text-accent">
                    {move || t(i18n.get(), "dashboard_heading")}
                </h2>
                <div class="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        class="cursor-pointer rounded-lg border border-accent bg-accent px-3.5 py-2 text-sm font-semibold text-bg transition hover:brightness-110"
                        data-testid="dashboard-new-btn"
                        on:click=move |_| on_new_character.run(())
                    >
                        {move || t(i18n.get(), "dashboard_new_character")}
                    </button>
                    <button
                        type="button"
                        class="cursor-pointer rounded-lg border border-edge bg-panel-soft px-3.5 py-2 text-sm font-medium text-ink transition hover:border-accent"
                        data-testid="dashboard-import-btn"
                        on:click=move |_| on_open_import.run(())
                    >
                        {move || t(i18n.get(), "dashboard_import_markdown")}
                    </button>
                </div>
            </div>

            {move || {
                let list = characters.get();
                let loc = i18n.get();
                if list.is_empty() {
                    return view! {
                        <section
                            class="rounded-xl border border-edge bg-panel p-10 text-center"
                            data-testid="dashboard-empty"
                        >
                            <h3 class="mb-2 text-lg font-bold text-ink">
                                {t(loc, "dashboard_empty_title")}
                            </h3>
                            <p class="mx-auto max-w-xl text-sm text-muted">
                                {t(loc, "dashboard_empty_description")}
                            </p>
                        </section>
                    }
                    .into_any();
                }

                view! {
                    <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
                        {list
                            .into_iter()
                            .map(|character| {
                                let calc = calculate_character_stats(character.stats);
                                let char_id = character.id.clone();
                                let card_tid = format!("character-card-{char_id}");
                                let edit_tid = format!("card-edit-{char_id}");
                                let combat_tid = format!("card-combat-{char_id}");
                                let export_tid = format!("card-export-{char_id}");
                                let del_tid = format!("card-delete-{char_id}");
                                let del_confirm_tid = format!("card-delete-confirm-{char_id}");
                                let del_cancel_tid = format!("card-delete-cancel-{char_id}");

                                let meta_parts: Vec<String> = [
                                    character.profile.village.clone(),
                                    translate_ninja_rank_display(loc, &character.profile.ninja_rank),
                                    character.profile.specialty.clone(),
                                ]
                                .into_iter()
                                .filter(|s| !s.trim().is_empty())
                                .collect();
                                let meta_str = meta_parts.join(" · ");
                                let tech_count = character.techniques.len();
                                let tech_count_label = if tech_count == 1 {
                                    t_args(loc, "dashboard_techniques_count_one", &[("count", "1".to_string())])
                                } else {
                                    t_args(loc, "dashboard_techniques_count_other", &[("count", tech_count.to_string())])
                                };

                                let c_edit = character.clone();
                                let c_combat = character.clone();
                                let c_export = character.clone();
                                let c_delete = character.clone();
                                let id_for_check = char_id.clone();
                                let id_for_set = char_id.clone();

                                view! {
                                    <article
                                        class="flex flex-col gap-3 rounded-xl border border-edge bg-panel p-4"
                                        data-testid=card_tid
                                    >
                                        <div class="flex items-start justify-between gap-3">
                                            <div class="min-w-0 flex-1">
                                                <h3 class="truncate text-lg font-bold text-ink">
                                                    {character.profile.name.clone()}
                                                </h3>
                                                {(!meta_str.is_empty()).then(|| view! {
                                                    <p class="truncate text-xs text-muted">{meta_str}</p>
                                                })}
                                            </div>
                                            <span class=rank_badge_classes(calc.rank.code)>
                                                {translate_rank_label(loc, calc.rank.code)}
                                            </span>
                                        </div>

                                        <div class="flex flex-wrap items-center gap-1.5">
                                            <span class="rounded-full border border-edge bg-panel-soft px-2.5 py-0.5 text-xs text-muted">
                                                {format!("{}: ", t(loc, "dashboard_total_label"))}
                                                <strong class="text-ink tabular-nums">
                                                    {format!(
                                                        "{} / {}",
                                                        format_total_points(calc.total),
                                                        format_total_points(MAX_TOTAL_VALUE)
                                                    )}
                                                </strong>
                                            </span>
                                            <span class=if calc.is_valid {
                                                "rounded-full border border-ok/40 bg-ok/10 px-2.5 py-0.5 text-xs font-semibold text-ok"
                                            } else {
                                                "rounded-full border border-err/40 bg-err/10 px-2.5 py-0.5 text-xs font-semibold text-red-300"
                                            }>
                                                {if calc.is_valid {
                                                    t(loc, "dashboard_valid_badge")
                                                } else {
                                                    t(loc, "dashboard_invalid_badge")
                                                }}
                                            </span>
                                            <span class="rounded-full border border-edge bg-panel-soft px-2.5 py-0.5 text-xs text-muted">
                                                {tech_count_label}
                                            </span>
                                        </div>

                                        <dl class="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
                                            <div class="rounded-lg border border-edge bg-panel-soft px-2 py-1.5 text-center">
                                                <dt class="text-[11px] text-muted">{t(loc, "derived_vit_title")}</dt>
                                                <dd class="text-sm font-bold tabular-nums text-accent">{(calc.derived.vit + character.profile.vit_bonus).max(1)}</dd>
                                            </div>
                                            <div class="rounded-lg border border-edge bg-panel-soft px-2 py-1.5 text-center">
                                                <dt class="text-[11px] text-muted">{t(loc, "derived_ch_title")}</dt>
                                                <dd class="text-sm font-bold tabular-nums text-accent">{(calc.derived.ch + character.profile.ch_bonus).max(0)}</dd>
                                            </div>
                                            <div class="rounded-lg border border-edge bg-panel-soft px-2 py-1.5 text-center">
                                                <dt class="text-[11px] text-muted">{t(loc, "derived_speed_short")}</dt>
                                                <dd class="text-sm font-bold tabular-nums text-accent">{calc.derived.speed}</dd>
                                            </div>
                                            <div class="rounded-lg border border-edge bg-panel-soft px-2 py-1.5 text-center">
                                                <dt class="text-[11px] text-muted">{t(loc, "derived_res_title")}</dt>
                                                <dd class="text-sm font-bold tabular-nums text-accent">{format!("{}%", calc.derived.res_percent)}</dd>
                                            </div>
                                            <div class="rounded-lg border border-edge bg-panel-soft px-2 py-1.5 text-center">
                                                <dt class="text-[11px] text-muted">{t(loc, "derived_ref_title")}</dt>
                                                <dd class="text-sm font-bold tabular-nums text-accent">{calc.derived.ref_val}</dd>
                                            </div>
                                            <div class="rounded-lg border border-edge bg-panel-soft px-2 py-1.5 text-center">
                                                <dt class="text-[11px] text-muted">{t(loc, "derived_per_title")}</dt>
                                                <dd class="text-sm font-bold tabular-nums text-accent">{calc.derived.per_val}</dd>
                                            </div>
                                        </dl>

                                        <div class="mt-auto flex flex-wrap items-center gap-2 pt-1">
                                            <button
                                                type="button"
                                                class="cursor-pointer rounded-lg border border-accent bg-accent px-2.5 py-1 text-xs font-semibold text-bg transition hover:brightness-110"
                                                data-testid=edit_tid
                                                on:click=move |_| on_edit_character.run(c_edit.clone())
                                            >
                                                {t(loc, "dashboard_edit_action")}
                                            </button>
                                            <button
                                                type="button"
                                                class="cursor-pointer rounded-lg border border-edge bg-panel-soft px-2.5 py-1 text-xs font-medium text-ink transition hover:border-accent"
                                                data-testid=combat_tid
                                                on:click=move |_| on_add_to_combat.run(c_combat.clone())
                                            >
                                                {t(loc, "card_combat")}
                                            </button>
                                            <button
                                                type="button"
                                                class="cursor-pointer rounded-lg border border-edge bg-panel-soft px-2.5 py-1 text-xs font-medium text-ink transition hover:border-accent"
                                                data-testid=export_tid
                                                on:click=move |_| on_export_character.run(c_export.clone())
                                            >
                                                {t(loc, "dashboard_export_action")}
                                            </button>

                                            {move || {
                                                let is_confirming = pending_delete_id
                                                    .get()
                                                    .as_deref()
                                                    == Some(id_for_check.as_str());
                                                let loc_now = i18n.get();
                                                if is_confirming {
                                                    let c_del = c_delete.clone();
                                                    let tid_c = del_confirm_tid.clone();
                                                    let tid_x = del_cancel_tid.clone();
                                                    view! {
                                                        <div class="flex items-center gap-1.5">
                                                            <span class="text-xs text-muted">
                                                                {t(loc_now, "dashboard_delete_prompt")}
                                                            </span>
                                                            <button
                                                                type="button"
                                                                class="cursor-pointer rounded-lg border border-err bg-err/20 px-2.5 py-1 text-xs font-semibold text-red-200 transition hover:bg-err/30"
                                                                data-testid=tid_c
                                                                on:click=move |_| {
                                                                    pending_delete_id.set(None);
                                                                    on_delete_character.run(c_del.clone());
                                                                }
                                                            >
                                                                {t(loc_now, "dashboard_delete_confirm")}
                                                            </button>
                                                            <button
                                                                type="button"
                                                                class="cursor-pointer rounded-lg border border-edge bg-panel-soft px-2.5 py-1 text-xs font-medium text-ink transition hover:border-accent"
                                                                data-testid=tid_x
                                                                on:click=move |_| pending_delete_id.set(None)
                                                            >
                                                                {t(loc_now, "dashboard_delete_cancel")}
                                                            </button>
                                                        </div>
                                                    }
                                                    .into_any()
                                                } else {
                                                    let id_s = id_for_set.clone();
                                                    let tid_d = del_tid.clone();
                                                    view! {
                                                        <button
                                                            type="button"
                                                            class="cursor-pointer rounded-lg border border-err/50 bg-err/10 px-2.5 py-1 text-xs font-medium text-red-300 transition hover:bg-err/20"
                                                            data-testid=tid_d
                                                            on:click=move |_| pending_delete_id.set(Some(id_s.clone()))
                                                        >
                                                            {t(loc_now, "dashboard_delete_action")}
                                                        </button>
                                                    }
                                                    .into_any()
                                                }
                                            }}
                                        </div>
                                    </article>
                                }
                            })
                            .collect_view()}
                    </div>
                }
                .into_any()
            }}
        </div>
    }
}
