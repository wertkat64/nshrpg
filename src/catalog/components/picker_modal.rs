use std::collections::HashSet;
use leptos::prelude::*;

use crate::catalog::components::technique_card::CatalogTechniqueCard;
use crate::catalog::constants::CATALOG_PAGE_SIZE;
use crate::catalog::loader::{CatalogLoadStatus, use_catalog};
use crate::catalog::requirements::{
    normalize_search_text, score_search_partial, score_search_text,
};
use crate::catalog::types::CatalogTechnique;
use crate::i18n::{
    t, t_args, translate_technique_category, translate_technique_rank, use_i18n,
};
use crate::rules::{
    StatsMap, TECHNIQUE_CATEGORIES, TECHNIQUE_RANKS, TechniqueCategory, TechniqueRank,
};

#[component]
pub fn CatalogPickerModal(
    is_open: Signal<bool>,
    stats: Signal<StatsMap>,
    added_catalog_ids: Signal<HashSet<String>>,
    on_close: Callback<()>,
    on_add_technique: Callback<CatalogTechnique>,
) -> impl IntoView {
    let i18n = use_i18n();
    let catalog = use_catalog();

    let search_query = RwSignal::new(String::new());
    let village_filter = RwSignal::new(String::new());
    let rank_filter = RwSignal::new(String::new());
    let category_filter = RwSignal::new(String::new());
    let visible_limit = RwSignal::new(CATALOG_PAGE_SIZE);

    Effect::new(move |_| {
        if is_open.get() {
            catalog.ensure_loaded();
        }
    });

    let filtered = Memo::new(move |_| {
        let Some(idx) = catalog.index.get() else {
            return Vec::new();
        };
        let norm_q = normalize_search_text(&search_query.get());
        let vil = village_filter.get();
        let rank_str = rank_filter.get();
        let cat_str = category_filter.get();

        let base_matches: Vec<(usize, &CatalogTechnique)> = idx
            .techniques
            .iter()
            .enumerate()
            .filter(|(_, tech)| {
                if !vil.is_empty() && tech.village != vil {
                    return false;
                }
                if !rank_str.is_empty() && tech.rank.as_str() != rank_str {
                    return false;
                }
                if !cat_str.is_empty() && tech.category.as_str() != cat_str {
                    return false;
                }
                true
            })
            .collect();

        if norm_q.is_empty() {
            return base_matches.into_iter().map(|(_, t)| t.clone()).collect();
        }

        let mut scored: Vec<(f64, &CatalogTechnique)> = Vec::new();
        for &(i, tech) in &base_matches {
            let name_score = if let Some(names) = idx.normalized_names.get(i) {
                score_search_text(&names.name, &norm_q)
                    .max(score_search_text(&names.romaji, &norm_q))
                    .max(score_search_text(&names.spanish, &norm_q))
            } else {
                0.0
            };
            let full_score = if name_score > 0.0 {
                name_score
            } else {
                let hay = idx
                    .search_text_by_id
                    .get(&tech.id)
                    .map(|s| s.as_str())
                    .unwrap_or("");
                score_search_text(hay, &norm_q) * 0.7
            };
            if full_score > 0.0 {
                scored.push((full_score, tech));
            }
        }

        if scored.is_empty() && norm_q.contains(' ') {
            for &(i, tech) in &base_matches {
                let p_score = if let Some(names) = idx.normalized_names.get(i) {
                    score_search_partial(&names.name, &norm_q)
                        .max(score_search_partial(&names.romaji, &norm_q))
                        .max(score_search_partial(&names.spanish, &norm_q))
                } else {
                    0.0
                };
                if p_score > 0.0 {
                    scored.push((p_score, tech));
                }
            }
        }

        scored.sort_by(|a, b| {
            b.0.partial_cmp(&a.0)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then_with(|| a.1.name.cmp(&b.1.name))
        });

        scored.into_iter().map(|(_, t)| t.clone()).collect()
    });

    view! {
        <Show when=move || is_open.get()>
            <div
                class="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
                role="presentation"
                on:keydown=move |ev| {
                    if ev.key() == "Escape" {
                        on_close.run(());
                    }
                }
                on:click=move |ev| {
                    if ev.target() == ev.current_target() {
                        on_close.run(());
                    }
                }
            >
                <div
                    class="flex max-h-[90vh] w-full max-w-4xl flex-col gap-3 rounded-xl border border-edge bg-panel p-4 shadow-2xl"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="catalog-picker-title"
                    data-testid="catalog-picker-modal"
                >
                    <div class="flex items-center justify-between gap-3 border-b border-edge pb-2.5">
                        <h2
                            id="catalog-picker-title"
                            class="text-sm font-bold uppercase tracking-wider text-accent"
                        >
                            {move || t(i18n.get(), "catalog_picker_title")}
                        </h2>
                        <button
                            type="button"
                            class="cursor-pointer rounded-lg border border-edge bg-panel-soft px-3 py-1 text-xs font-medium text-ink transition hover:border-accent"
                            data-testid="catalog-picker-close-btn"
                            on:click=move |_| on_close.run(())
                        >
                            {move || t(i18n.get(), "catalog_picker_close")}
                        </button>
                    </div>

                    <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                        <div class="flex flex-col gap-1 sm:col-span-2 lg:col-span-1">
                            <label class="text-xs font-medium text-muted" for="catalog-picker-search">
                                {move || t(i18n.get(), "glossary_search_label")}
                            </label>
                            <input
                                id="catalog-picker-search"
                                type="search"
                                class="w-full rounded-lg border border-edge bg-panel-soft px-3 py-1.5 text-sm text-ink placeholder:text-muted/60"
                                data-testid="catalog-picker-search-input"
                                prop:value=move || search_query.get()
                                placeholder=move || t(i18n.get(), "glossary_search_placeholder")
                                on:input=move |ev| {
                                    search_query.set(event_target_value(&ev));
                                    visible_limit.set(CATALOG_PAGE_SIZE);
                                }
                            />
                        </div>

                        <div class="flex flex-col gap-1">
                            <label class="text-xs font-medium text-muted" for="catalog-picker-village">
                                {move || t(i18n.get(), "glossary_filter_village")}
                            </label>
                            <select
                                id="catalog-picker-village"
                                class="w-full rounded-lg border border-edge bg-panel-soft px-3 py-1.5 text-sm text-ink"
                                prop:value=move || village_filter.get()
                                on:change=move |ev| {
                                    village_filter.set(event_target_value(&ev));
                                    visible_limit.set(CATALOG_PAGE_SIZE);
                                }
                            >
                                <option value="">{move || t(i18n.get(), "glossary_filter_all")}</option>
                                {move || {
                                    catalog
                                        .index
                                        .get()
                                        .map(|idx| {
                                            idx.villages
                                                .iter()
                                                .map(|v| {
                                                    let val = v.clone();
                                                    let label = v.clone();
                                                    view! { <option value=val>{label}</option> }
                                                })
                                                .collect_view()
                                        })
                                }}
                            </select>
                        </div>

                        <div class="flex flex-col gap-1">
                            <label class="text-xs font-medium text-muted" for="catalog-picker-rank">
                                {move || t(i18n.get(), "glossary_filter_rank")}
                            </label>
                            <select
                                id="catalog-picker-rank"
                                class="w-full rounded-lg border border-edge bg-panel-soft px-3 py-1.5 text-sm text-ink"
                                prop:value=move || rank_filter.get()
                                on:change=move |ev| {
                                    rank_filter.set(event_target_value(&ev));
                                    visible_limit.set(CATALOG_PAGE_SIZE);
                                }
                            >
                                <option value="">{move || t(i18n.get(), "glossary_filter_all")}</option>
                                {TECHNIQUE_RANKS
                                    .into_iter()
                                    .map(|r: TechniqueRank| {
                                        view! {
                                            <option value=r.as_str()>
                                                {move || translate_technique_rank(i18n.get(), r)}
                                            </option>
                                        }
                                    })
                                    .collect_view()}
                            </select>
                        </div>

                        <div class="flex flex-col gap-1">
                            <label class="text-xs font-medium text-muted" for="catalog-picker-category">
                                {move || t(i18n.get(), "glossary_filter_category")}
                            </label>
                            <select
                                id="catalog-picker-category"
                                class="w-full rounded-lg border border-edge bg-panel-soft px-3 py-1.5 text-sm text-ink"
                                prop:value=move || category_filter.get()
                                on:change=move |ev| {
                                    category_filter.set(event_target_value(&ev));
                                    visible_limit.set(CATALOG_PAGE_SIZE);
                                }
                            >
                                <option value="">{move || t(i18n.get(), "glossary_filter_all")}</option>
                                {TECHNIQUE_CATEGORIES
                                    .into_iter()
                                    .map(|c: TechniqueCategory| {
                                        view! {
                                            <option value=c.as_str()>
                                                {move || translate_technique_category(i18n.get(), c)}
                                            </option>
                                        }
                                    })
                                    .collect_view()}
                            </select>
                        </div>
                    </div>

                    <div class="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto pr-1">
                        {move || {
                            let loc = i18n.get();
                            match catalog.status.get() {
                                CatalogLoadStatus::Idle | CatalogLoadStatus::Loading => view! {
                                    <p class="py-8 text-center text-sm text-muted">
                                        {t(loc, "glossary_loading")}
                                    </p>
                                }
                                .into_any(),
                                CatalogLoadStatus::Error => view! {
                                    <p class="py-8 text-center text-sm text-err" role="alert">
                                        {t(loc, "glossary_error")}
                                    </p>
                                }
                                .into_any(),
                                CatalogLoadStatus::Ready => {
                                    let all = filtered.get();
                                    let limit = visible_limit.get();
                                    let total = all.len();
                                    let shown = total.min(limit);
                                    let visible: Vec<CatalogTechnique> =
                                        all.into_iter().take(limit).collect();

                                    view! {
                                        <span class="text-xs text-muted">
                                            {t_args(
                                                loc,
                                                "glossary_results_count",
                                                &[
                                                    ("shown", shown.to_string()),
                                                    ("total", total.to_string()),
                                                ],
                                            )}
                                        </span>

                                        {if total == 0 {
                                            view! {
                                                <p class="py-6 text-center text-sm text-muted">
                                                    {t(loc, "glossary_empty_results")}
                                                </p>
                                            }
                                            .into_any()
                                        } else {
                                            view! {
                                                <div class="flex flex-col gap-2.5">
                                                    {visible
                                                        .into_iter()
                                                        .map(|tech| {
                                                            let tid = tech.id.clone();
                                                            let is_added = Signal::derive(move || {
                                                                added_catalog_ids.get().contains(&tid)
                                                            });
                                                            view! {
                                                                <CatalogTechniqueCard
                                                                    technique=tech
                                                                    selected_stats=Signal::derive(move || Some(stats.get()))
                                                                    is_added=is_added
                                                                    on_add=on_add_technique
                                                                    is_picker=true
                                                                />
                                                            }
                                                        })
                                                        .collect_view()}
                                                </div>
                                            }
                                            .into_any()
                                        }}

                                        {(shown < total).then(|| {
                                            let rem = total - shown;
                                            view! {
                                                <div class="flex justify-center pt-2">
                                                    <button
                                                        type="button"
                                                        class="cursor-pointer rounded-lg border border-edge bg-panel-soft px-4 py-1.5 text-xs font-medium text-ink transition hover:border-accent"
                                                        on:click=move |_| visible_limit.update(|v| *v += CATALOG_PAGE_SIZE)
                                                    >
                                                        {t_args(loc, "glossary_load_more", &[("remaining", rem.to_string())])}
                                                    </button>
                                                </div>
                                            }
                                        })}
                                    }
                                    .into_any()
                                }
                            }
                        }}
                    </div>
                </div>
            </div>
        </Show>
    }
}
