use std::collections::HashSet;
use leptos::prelude::*;

use crate::catalog::components::technique_card::CatalogTechniqueCard;
use crate::catalog::constants::{CATALOG_AVAILABILITIES, CATALOG_PAGE_SIZE};
use crate::catalog::loader::{CatalogLoadStatus, use_catalog};
use crate::catalog::requirements::{
    PreparedSearchQuery, score_catalog_names, score_catalog_names_partial,
};
use crate::catalog::types::CatalogTechnique;
use crate::i18n::{
    t, t_args, translate_catalog_availability, translate_technique_category,
    translate_technique_rank, use_i18n,
};
use crate::rules::{
    Character, CharacterDraft, StatsMap, TECHNIQUE_CATEGORIES, TECHNIQUE_RANKS,
};

const CHAR_EVAL_DRAFT: &str = "__draft__";
const CHAR_EVAL_NONE: &str = "__none__";

#[component]
pub fn GlossaryView(
    draft: Signal<CharacterDraft>,
    characters: Signal<Vec<Character>>,
    on_add_technique_to_draft: Callback<CatalogTechnique>,
) -> impl IntoView {
    let i18n = use_i18n();
    let catalog = use_catalog();
    catalog.ensure_loaded();

    let search_query = RwSignal::new(String::new());
    let village_filter = RwSignal::new(String::new());
    let branch_filter = RwSignal::new(String::new());
    let rank_filter = RwSignal::new(String::new());
    let category_filter = RwSignal::new(String::new());
    let availability_filter = RwSignal::new(String::new());
    let evaluator_id = RwSignal::new(CHAR_EVAL_DRAFT.to_string());
    let visible_limit = RwSignal::new(CATALOG_PAGE_SIZE);

    let added_catalog_ids = Memo::new(move |_| {
        let mut set = HashSet::new();
        for tech in &draft.get().techniques {
            if let Some(r) = tech.as_catalog() {
                set.insert(r.catalog_id.clone());
            }
        }
        set
    });

    let selected_stats = Signal::derive(move || -> Option<StatsMap> {
        let ev_id = evaluator_id.get();
        if ev_id == CHAR_EVAL_NONE {
            return None;
        }
        if ev_id == CHAR_EVAL_DRAFT {
            return Some(draft.get().stats);
        }
        let chars = characters.get();
        chars
            .iter()
            .find(|c| c.id == ev_id)
            .map(|c| c.stats)
            .or_else(|| Some(draft.get().stats))
    });

    let branch_options = Memo::new(move |_| {
        let Some(idx) = catalog.index.get() else {
            return Vec::new();
        };
        let vil = village_filter.get();
        if !vil.is_empty() {
            idx.branches_by_village
                .get(&vil)
                .cloned()
                .unwrap_or_default()
        } else {
            idx.all_branches.clone()
        }
    });

    let filtered = Memo::new(move |_| -> Vec<usize> {
        let Some(idx) = catalog.index.get() else {
            return Vec::new();
        };
        let pq = PreparedSearchQuery::new(&search_query.get());
        let vil = village_filter.get();
        let br = branch_filter.get();
        let rk = rank_filter.get();
        let cat = category_filter.get();
        let avail = availability_filter.get();

        let base_indices: Vec<usize> = idx
            .techniques
            .iter()
            .enumerate()
            .filter_map(|(i, tech)| {
                if !vil.is_empty() && tech.village != vil {
                    return None;
                }
                if !br.is_empty() && tech.branch != br {
                    return None;
                }
                if !rk.is_empty() && tech.rank.as_str() != rk {
                    return None;
                }
                if !cat.is_empty() && tech.category.as_str() != cat {
                    return None;
                }
                if !avail.is_empty() && tech.availability.as_str() != avail {
                    return None;
                }
                Some(i)
            })
            .collect();

        if pq.is_empty() {
            return base_indices;
        }

        let mut scored: Vec<(f64, usize)> = Vec::new();
        for &i in &base_indices {
            let full_score = if let Some(names) = idx.normalized_names.get(i) {
                score_catalog_names(names, &pq, 0.7)
            } else {
                0.0
            };
            if full_score > 0.0 {
                scored.push((full_score, i));
            }
        }

        if scored.is_empty() && pq.is_multi_word() {
            for &i in &base_indices {
                let p_score = if let Some(names) = idx.normalized_names.get(i) {
                    score_catalog_names_partial(names, &pq)
                } else {
                    0.0
                };
                if p_score > 0.0 {
                    scored.push((p_score, i));
                }
            }
        }

        scored.sort_by(|a, b| {
            b.0.partial_cmp(&a.0)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then_with(|| idx.techniques[a.1].name.cmp(&idx.techniques[b.1].name))
        });

        scored.into_iter().map(|(_, i)| i).collect()
    });

    let reset_filters = move |_| {
        search_query.set(String::new());
        village_filter.set(String::new());
        branch_filter.set(String::new());
        rank_filter.set(String::new());
        category_filter.set(String::new());
        availability_filter.set(String::new());
        visible_limit.set(CATALOG_PAGE_SIZE);
    };

    view! {
        <div class="flex flex-col gap-4" data-testid="glossary-view">
            <section class="rounded-xl border border-edge bg-panel p-4">
                <div class="mb-3.5 flex flex-wrap items-start justify-between gap-2">
                    <div>
                        <h2 class="text-xs font-bold uppercase tracking-widest text-accent">
                            {move || t(i18n.get(), "glossary_heading")}
                        </h2>
                        <p class="mt-1 text-sm text-muted">
                            {move || t(i18n.get(), "glossary_subtitle")}
                        </p>
                    </div>
                    <p class="text-xs italic text-muted">
                        {move || t(i18n.get(), "glossary_source_note")}
                    </p>
                </div>

                <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                    <div class="flex flex-col gap-1 sm:col-span-2">
                        <label class="text-xs font-medium text-muted" for="glossary-search-input">
                            {move || t(i18n.get(), "glossary_search_label")}
                        </label>
                        <input
                            id="glossary-search-input"
                            type="search"
                            class="w-full rounded-lg border border-edge bg-panel-soft px-3 py-2 text-sm text-ink placeholder:text-muted/60"
                            data-testid="glossary-search-input"
                            prop:value=move || search_query.get()
                            placeholder=move || t(i18n.get(), "glossary_search_placeholder")
                            on:input=move |ev| {
                                search_query.set(event_target_value(&ev));
                                visible_limit.set(CATALOG_PAGE_SIZE);
                            }
                        />
                    </div>

                    <div class="flex flex-col gap-1 sm:col-span-2">
                        <label class="text-xs font-medium text-muted" for="glossary-character-select">
                            {move || t(i18n.get(), "glossary_character_label")}
                        </label>
                        <select
                            id="glossary-character-select"
                            class="w-full rounded-lg border border-edge bg-panel-soft px-3 py-2 text-sm text-ink"
                            data-testid="glossary-character-select"
                            prop:value=move || evaluator_id.get()
                            on:change=move |ev| evaluator_id.set(event_target_value(&ev))
                        >
                            <option value=CHAR_EVAL_DRAFT>
                                {move || {
                                    let loc = i18n.get();
                                    let d = draft.get();
                                    let name = if d.profile.name.trim().is_empty() {
                                        t(loc, "default_character_name")
                                    } else {
                                        d.profile.name
                                    };
                                    t_args(loc, "glossary_character_active", &[("name", name)])
                                }}
                            </option>
                            {move || {
                                let draft_id = draft.get().id;
                                characters
                                    .get()
                                    .into_iter()
                                    .filter(|c| draft_id.as_deref() != Some(c.id.as_str()))
                                    .map(|c| {
                                        view! { <option value=c.id>{c.profile.name}</option> }
                                    })
                                    .collect_view()
                            }}
                            <option value=CHAR_EVAL_NONE>
                                {move || t(i18n.get(), "glossary_character_none")}
                            </option>
                        </select>
                    </div>

                    <div class="flex flex-col gap-1">
                        <label class="text-xs font-medium text-muted" for="glossary-filter-village">
                            {move || t(i18n.get(), "glossary_filter_village")}
                        </label>
                        <select
                            id="glossary-filter-village"
                            class="w-full rounded-lg border border-edge bg-panel-soft px-3 py-2 text-sm text-ink"
                            data-testid="glossary-filter-village"
                            prop:value=move || village_filter.get()
                            on:change=move |ev| {
                                let next_vil = event_target_value(&ev);
                                village_filter.set(next_vil.clone());
                                visible_limit.set(CATALOG_PAGE_SIZE);
                                if !next_vil.is_empty()
                                    && let Some(idx) = catalog.index.get_untracked()
                                {
                                    let valid = idx
                                        .branches_by_village
                                        .get(&next_vil)
                                        .map(|v| v.as_slice())
                                        .unwrap_or(&[]);
                                    let cur_br = branch_filter.get_untracked();
                                    if !cur_br.is_empty() && !valid.contains(&cur_br) {
                                        branch_filter.set(String::new());
                                    }
                                }
                            }
                        >
                            <option value="">{move || t(i18n.get(), "glossary_filter_all")}</option>
                            {move || {
                                catalog.index.get().map(|idx| {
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
                        <label class="text-xs font-medium text-muted" for="glossary-filter-branch">
                            {move || t(i18n.get(), "glossary_filter_branch")}
                        </label>
                        <select
                            id="glossary-filter-branch"
                            class="w-full rounded-lg border border-edge bg-panel-soft px-3 py-2 text-sm text-ink"
                            data-testid="glossary-filter-branch"
                            prop:value=move || branch_filter.get()
                            on:change=move |ev| {
                                branch_filter.set(event_target_value(&ev));
                                visible_limit.set(CATALOG_PAGE_SIZE);
                            }
                        >
                            <option value="">{move || t(i18n.get(), "glossary_filter_all")}</option>
                            {move || {
                                branch_options
                                    .get()
                                    .into_iter()
                                    .map(|b| {
                                        let val = b.clone();
                                        view! { <option value=val>{b}</option> }
                                    })
                                    .collect_view()
                            }}
                        </select>
                    </div>

                    <div class="flex flex-col gap-1">
                        <label class="text-xs font-medium text-muted" for="glossary-filter-rank">
                            {move || t(i18n.get(), "glossary_filter_rank")}
                        </label>
                        <select
                            id="glossary-filter-rank"
                            class="w-full rounded-lg border border-edge bg-panel-soft px-3 py-2 text-sm text-ink"
                            data-testid="glossary-filter-rank"
                            prop:value=move || rank_filter.get()
                            on:change=move |ev| {
                                rank_filter.set(event_target_value(&ev));
                                visible_limit.set(CATALOG_PAGE_SIZE);
                            }
                        >
                            <option value="">{move || t(i18n.get(), "glossary_filter_all")}</option>
                            {TECHNIQUE_RANKS
                                .into_iter()
                                .map(|r| {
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
                        <label class="text-xs font-medium text-muted" for="glossary-filter-category">
                            {move || t(i18n.get(), "glossary_filter_category")}
                        </label>
                        <select
                            id="glossary-filter-category"
                            class="w-full rounded-lg border border-edge bg-panel-soft px-3 py-2 text-sm text-ink"
                            data-testid="glossary-filter-category"
                            prop:value=move || category_filter.get()
                            on:change=move |ev| {
                                category_filter.set(event_target_value(&ev));
                                visible_limit.set(CATALOG_PAGE_SIZE);
                            }
                        >
                            <option value="">{move || t(i18n.get(), "glossary_filter_all")}</option>
                            {TECHNIQUE_CATEGORIES
                                .into_iter()
                                .map(|c| {
                                    view! {
                                        <option value=c.as_str()>
                                            {move || translate_technique_category(i18n.get(), c)}
                                        </option>
                                    }
                                })
                                .collect_view()}
                        </select>
                    </div>

                    <div class="flex flex-col gap-1">
                        <label class="text-xs font-medium text-muted" for="glossary-filter-availability">
                            {move || t(i18n.get(), "glossary_filter_availability")}
                        </label>
                        <select
                            id="glossary-filter-availability"
                            class="w-full rounded-lg border border-edge bg-panel-soft px-3 py-2 text-sm text-ink"
                            data-testid="glossary-filter-availability"
                            prop:value=move || availability_filter.get()
                            on:change=move |ev| {
                                availability_filter.set(event_target_value(&ev));
                                visible_limit.set(CATALOG_PAGE_SIZE);
                            }
                        >
                            <option value="">{move || t(i18n.get(), "glossary_filter_all")}</option>
                            {CATALOG_AVAILABILITIES
                                .into_iter()
                                .map(|a| {
                                    view! {
                                        <option value=a.as_str()>
                                            {move || translate_catalog_availability(i18n.get(), a)}
                                        </option>
                                    }
                                })
                                .collect_view()}
                        </select>
                    </div>

                    <div class="flex items-end">
                        <button
                            type="button"
                            class="w-full cursor-pointer rounded-lg border border-edge bg-panel-soft px-3 py-2 text-sm font-medium text-ink transition hover:border-accent"
                            data-testid="glossary-filter-reset-btn"
                            on:click=reset_filters
                        >
                            {move || t(i18n.get(), "glossary_filter_reset")}
                        </button>
                    </div>
                </div>

                <Show when=move || catalog.status.get() == CatalogLoadStatus::Ready>
                    <div class="mt-3 border-t border-edge pt-2.5">
                        <span class="text-xs text-muted" data-testid="glossary-results-count">
                            {move || {
                                let total = filtered.with(Vec::len);
                                let shown = total.min(visible_limit.get());
                                t_args(
                                    i18n.get(),
                                    "glossary_results_count",
                                    &[
                                        ("shown", shown.to_string()),
                                        ("total", total.to_string()),
                                    ],
                                )
                            }}
                        </span>
                    </div>
                </Show>
            </section>

            {move || {
                let loc = i18n.get();
                match catalog.status.get() {
                    CatalogLoadStatus::Idle | CatalogLoadStatus::Loading => view! {
                        <section class="rounded-xl border border-edge bg-panel p-8 text-center">
                            <p class="text-sm text-muted">{t(loc, "glossary_loading")}</p>
                        </section>
                    }
                    .into_any(),
                    CatalogLoadStatus::Error => view! {
                        <section class="rounded-xl border border-err/50 bg-panel p-8 text-center">
                            <p class="text-sm text-err" role="alert">{t(loc, "glossary_error")}</p>
                        </section>
                    }
                    .into_any(),
                    CatalogLoadStatus::Ready => {
                        let limit = visible_limit.get();
                        let (total, visible_indices): (usize, Vec<usize>) = filtered.with(|all| {
                            (all.len(), all.iter().take(limit).copied().collect())
                        });
                        let shown = total.min(limit);
                        if total == 0 {
                            return view! {
                                <section class="rounded-xl border border-edge bg-panel p-8 text-center">
                                    <p class="text-sm text-muted">{t(loc, "glossary_empty_results")}</p>
                                </section>
                            }
                            .into_any();
                        }
                        let Some(idx) = catalog.index.get() else {
                            return view! { <div /> }.into_any();
                        };
                        let visible: Vec<CatalogTechnique> = visible_indices
                            .into_iter()
                            .filter_map(|i| idx.techniques.get(i).cloned())
                            .collect();
                        view! {
                            <div class="flex flex-col gap-3">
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
                                                selected_stats=selected_stats
                                                is_added=is_added
                                                on_add=on_add_technique_to_draft
                                            />
                                        }
                                    })
                                    .collect_view()}
                            </div>

                            {(shown < total).then(|| {
                                let rem = total - shown;
                                view! {
                                    <div class="flex justify-center pt-1">
                                        <button
                                            type="button"
                                            class="cursor-pointer rounded-lg border border-edge bg-panel px-5 py-2 text-sm font-medium text-ink transition hover:border-accent"
                                            data-testid="glossary-load-more-btn"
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
    }
}
