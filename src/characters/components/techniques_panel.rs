use std::collections::HashSet;
use leptos::prelude::*;

use crate::catalog::components::{CatalogPickerModal, availability_pill_classes};
use crate::catalog::loader::{CatalogLoadStatus, use_catalog};
use crate::catalog::requirements::evaluate_catalog_requirements;
use crate::catalog::types::CatalogTechnique;
use crate::characters::constants::{MAX_DESCRIPTION_LENGTH, MAX_TEXT_FIELD_LENGTH};
use crate::i18n::{
    t, t_args, translate_catalog_availability, translate_formula_error,
    translate_technique_category, translate_technique_effect_type, translate_technique_rank,
    use_i18n,
};
use crate::rules::{
    CatalogTechniqueRef, CharacterTechnique, CustomTechnique, DEFAULT_TECHNIQUE_CATEGORY,
    DEFAULT_TECHNIQUE_EFFECT_TYPE, DEFAULT_TECHNIQUE_RANK, FormulaEvaluationResult,
    MAX_FORMULA_LENGTH, StatsMap, TECHNIQUE_CATEGORIES, TECHNIQUE_EFFECT_TYPES, TECHNIQUE_RANKS,
    TechniqueCategory, TechniqueEffectType, TechniqueRank, evaluate_technique_formula,
};
use crate::time_util::generate_id;

#[derive(Clone, Debug)]
struct TechniqueFormState {
    name: String,
    category: TechniqueCategory,
    rank: TechniqueRank,
    chakra_cost: String,
    effect_type: TechniqueEffectType,
    formula: String,
    description: String,
}

impl Default for TechniqueFormState {
    fn default() -> Self {
        Self {
            name: String::new(),
            category: DEFAULT_TECHNIQUE_CATEGORY,
            rank: DEFAULT_TECHNIQUE_RANK,
            chakra_cost: String::new(),
            effect_type: DEFAULT_TECHNIQUE_EFFECT_TYPE,
            formula: String::new(),
            description: String::new(),
        }
    }
}

#[component]
pub fn TechniquesPanel(
    techniques: Signal<Vec<CharacterTechnique>>,
    stats: Signal<StatsMap>,
    on_change: Callback<Vec<CharacterTechnique>>,
) -> impl IntoView {
    let i18n = use_i18n();
    let catalog = use_catalog();

    let is_form_open = RwSignal::new(false);
    let is_picker_open = RwSignal::new(false);
    let editing_id: RwSignal<Option<String>> = RwSignal::new(None);
    let expanded_catalog_ids: RwSignal<HashSet<String>> = RwSignal::new(HashSet::new());
    let form_state = RwSignal::new(TechniqueFormState::default());

    Effect::new(move |_| {
        let has_catalog = techniques.get().iter().any(|t| t.is_catalog());
        if has_catalog || is_picker_open.get() {
            catalog.ensure_loaded();
        }
    });

    let added_catalog_ids = Signal::derive(move || {
        let mut ids = HashSet::new();
        for tech in techniques.get() {
            if let Some(r) = tech.as_catalog() {
                ids.insert(r.catalog_id.clone());
            }
        }
        ids
    });

    let live_eval = Memo::new(move |_| {
        let f = form_state.get().formula;
        evaluate_technique_formula(&f, stats.get())
    });

    let can_save = Signal::derive(move || {
        !form_state.get().name.trim().is_empty()
            && !matches!(live_eval.get(), FormulaEvaluationResult::Error { .. })
    });

    let open_new_form = move |_| {
        editing_id.set(None);
        form_state.set(TechniqueFormState::default());
        is_form_open.set(true);
    };

    let open_edit_form = Callback::new(move |tech: CustomTechnique| {
        editing_id.set(Some(tech.id));
        form_state.set(TechniqueFormState {
            name: tech.name,
            category: tech.category,
            rank: tech.rank,
            chakra_cost: tech.chakra_cost,
            effect_type: tech.effect_type,
            formula: tech.formula,
            description: tech.description,
        });
        is_form_open.set(true);
    });

    let close_form = move || {
        is_form_open.set(false);
        editing_id.set(None);
        form_state.set(TechniqueFormState::default());
    };

    let handle_save_tech = move |_| {
        if !can_save.get_untracked() {
            return;
        }
        let fs = form_state.get_untracked();
        let ed_id = editing_id.get_untracked();
        let clean = CharacterTechnique::Custom(CustomTechnique {
            id: ed_id.clone().unwrap_or_else(|| generate_id("tech")),
            name: fs.name.trim().to_string(),
            category: fs.category,
            rank: fs.rank,
            chakra_cost: fs.chakra_cost.trim().to_string(),
            effect_type: fs.effect_type,
            formula: fs.formula.trim().to_string(),
            description: fs.description.trim().to_string(),
        });

        let mut list = techniques.get_untracked();
        if let Some(eid) = ed_id {
            for item in &mut list {
                if item.id() == eid {
                    *item = clean.clone();
                }
            }
        } else {
            list.push(clean);
        }
        on_change.run(list);
        close_form();
    };

    let handle_delete_tech = Callback::new(move |id: String| {
        if editing_id.get_untracked().as_deref() == Some(id.as_str()) {
            close_form();
        }
        let next: Vec<CharacterTechnique> = techniques
            .get_untracked()
            .into_iter()
            .filter(|t| t.id() != id)
            .collect();
        on_change.run(next);
    });

    let handle_add_catalog = Callback::new(move |cat_tech: CatalogTechnique| {
        let mut list = techniques.get_untracked();
        if list
            .iter()
            .any(|t| t.as_catalog().is_some_and(|r| r.catalog_id == cat_tech.id))
        {
            return;
        }
        list.push(CharacterTechnique::Catalog(CatalogTechniqueRef {
            id: generate_id("tech"),
            catalog_id: cat_tech.id,
            cached_name: cat_tech.name,
        }));
        on_change.run(list);
    });

    view! {
        <section
            class="rounded-xl border border-edge bg-panel p-4"
            aria-labelledby="techniques-heading"
        >
            <div class="mb-3 flex flex-wrap items-center justify-between gap-2.5">
                <h2
                    id="techniques-heading"
                    class="text-xs font-bold uppercase tracking-widest text-accent"
                >
                    {move || t(i18n.get(), "techniques_heading")}
                </h2>
                <div class="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        class="cursor-pointer rounded-lg border border-edge bg-panel-soft px-3 py-1.5 text-xs font-medium text-ink transition hover:border-accent"
                        data-testid="tech-add-from-catalog-btn"
                        on:click=move |_| is_picker_open.set(true)
                    >
                        {move || t(i18n.get(), "techniques_add_from_catalog")}
                    </button>
                    <button
                        type="button"
                        class="cursor-pointer rounded-lg border border-accent bg-accent px-3 py-1.5 text-xs font-semibold text-bg transition hover:brightness-110"
                        data-testid="tech-add-btn"
                        on:click=open_new_form
                    >
                        {move || t(i18n.get(), "techniques_add_button")}
                    </button>
                </div>
            </div>

            <Show when=move || is_form_open.get()>
                <div class="mb-4 flex flex-col gap-3 rounded-xl border border-accent/40 bg-panel-soft p-4">
                    <h3 class="text-sm font-bold text-ink">
                        {move || {
                            let loc = i18n.get();
                            if editing_id.get().is_some() {
                                t(loc, "techniques_form_title_edit")
                            } else {
                                t(loc, "techniques_form_title_new")
                            }
                        }}
                    </h3>

                    <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div class="flex flex-col gap-1 sm:col-span-2">
                            <label class="text-xs font-medium text-muted" for="tech-input-name">
                                {move || t(i18n.get(), "techniques_name_label")}
                            </label>
                            <input
                                id="tech-input-name"
                                type="text"
                                class="w-full rounded-lg border border-edge bg-panel px-3 py-2 text-sm text-ink placeholder:text-muted/60"
                                data-testid="tech-input-name"
                                maxlength=MAX_TEXT_FIELD_LENGTH
                                prop:value=move || form_state.get().name
                                placeholder=move || t(i18n.get(), "techniques_name_placeholder")
                                on:input=move |ev| {
                                    form_state.update(|f| f.name = event_target_value(&ev));
                                }
                            />
                        </div>

                        <div class="flex flex-col gap-1">
                            <label class="text-xs font-medium text-muted" for="tech-input-category">
                                {move || t(i18n.get(), "techniques_category_label")}
                            </label>
                            <select
                                id="tech-input-category"
                                class="w-full rounded-lg border border-edge bg-panel px-3 py-2 text-sm text-ink"
                                data-testid="tech-input-category"
                                prop:value=move || form_state.get().category.as_str()
                                on:change=move |ev| {
                                    if let Some(cat) = TechniqueCategory::from_canonical(&event_target_value(&ev)) {
                                        form_state.update(|f| f.category = cat);
                                    }
                                }
                            >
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
                            <label class="text-xs font-medium text-muted" for="tech-input-rank">
                                {move || t(i18n.get(), "techniques_rank_label")}
                            </label>
                            <select
                                id="tech-input-rank"
                                class="w-full rounded-lg border border-edge bg-panel px-3 py-2 text-sm text-ink"
                                data-testid="tech-input-rank"
                                prop:value=move || form_state.get().rank.as_str()
                                on:change=move |ev| {
                                    if let Some(r) = TechniqueRank::from_canonical(&event_target_value(&ev)) {
                                        form_state.update(|f| f.rank = r);
                                    }
                                }
                            >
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
                            <label class="text-xs font-medium text-muted" for="tech-input-chakra">
                                {move || t(i18n.get(), "techniques_chakra_label")}
                            </label>
                            <input
                                id="tech-input-chakra"
                                type="text"
                                class="w-full rounded-lg border border-edge bg-panel px-3 py-2 text-sm text-ink placeholder:text-muted/60"
                                data-testid="tech-input-chakra"
                                maxlength=MAX_TEXT_FIELD_LENGTH
                                prop:value=move || form_state.get().chakra_cost
                                placeholder=move || t(i18n.get(), "techniques_chakra_placeholder")
                                on:input=move |ev| {
                                    form_state.update(|f| f.chakra_cost = event_target_value(&ev));
                                }
                            />
                        </div>

                        <div class="flex flex-col gap-1">
                            <label class="text-xs font-medium text-muted" for="tech-input-effect-type">
                                {move || t(i18n.get(), "techniques_effect_type_label")}
                            </label>
                            <select
                                id="tech-input-effect-type"
                                class="w-full rounded-lg border border-edge bg-panel px-3 py-2 text-sm text-ink"
                                data-testid="tech-input-effect-type"
                                prop:value=move || form_state.get().effect_type.as_str()
                                on:change=move |ev| {
                                    if let Some(e) = TechniqueEffectType::from_canonical(&event_target_value(&ev)) {
                                        form_state.update(|f| f.effect_type = e);
                                    }
                                }
                            >
                                {TECHNIQUE_EFFECT_TYPES
                                    .into_iter()
                                    .map(|e| {
                                        view! {
                                            <option value=e.as_str()>
                                                {move || translate_technique_effect_type(i18n.get(), e)}
                                            </option>
                                        }
                                    })
                                    .collect_view()}
                            </select>
                        </div>

                        <div class="flex flex-col gap-1 sm:col-span-2">
                            <label class="text-xs font-medium text-muted" for="tech-input-formula">
                                {move || t(i18n.get(), "techniques_formula_label")}
                            </label>
                            <input
                                id="tech-input-formula"
                                type="text"
                                class=move || {
                                    if matches!(live_eval.get(), FormulaEvaluationResult::Error { .. }) {
                                        "w-full rounded-lg border border-err bg-panel px-3 py-2 font-mono text-sm text-ink"
                                    } else {
                                        "w-full rounded-lg border border-edge bg-panel px-3 py-2 font-mono text-sm text-ink"
                                    }
                                }
                                data-testid="tech-input-formula"
                                maxlength=MAX_FORMULA_LENGTH
                                prop:value=move || form_state.get().formula
                                placeholder=move || t(i18n.get(), "techniques_formula_placeholder")
                                on:input=move |ev| {
                                    form_state.update(|f| f.formula = event_target_value(&ev));
                                }
                            />
                            <span class="text-xs text-muted">
                                {move || t(i18n.get(), "techniques_formula_hint")}
                            </span>
                            {move || {
                                let loc = i18n.get();
                                match live_eval.get() {
                                    FormulaEvaluationResult::Ok { formatted_value, .. } => Some(view! {
                                        <div
                                            class="mt-1 rounded-lg border border-accent/40 bg-accent-soft px-3 py-1.5 text-xs text-accent"
                                            data-testid="tech-formula-preview"
                                        >
                                            {t(loc, "techniques_formula_preview_prefix")}
                                            " "
                                            <strong class="font-bold tabular-nums">{formatted_value}</strong>
                                        </div>
                                    }.into_any()),
                                    FormulaEvaluationResult::Error { error_code, .. } => Some(view! {
                                        <div
                                            class="mt-1 text-xs font-medium text-red-300"
                                            role="alert"
                                            data-testid="tech-formula-error"
                                        >
                                            {translate_formula_error(loc, error_code)}
                                        </div>
                                    }.into_any()),
                                    FormulaEvaluationResult::Empty => None,
                                }
                            }}
                        </div>

                        <div class="flex flex-col gap-1 sm:col-span-2">
                            <label class="text-xs font-medium text-muted" for="tech-input-description">
                                {move || t(i18n.get(), "techniques_description_label")}
                            </label>
                            <textarea
                                id="tech-input-description"
                                class="w-full rounded-lg border border-edge bg-panel px-3 py-2 text-sm text-ink placeholder:text-muted/60"
                                rows="3"
                                data-testid="tech-input-description"
                                maxlength=MAX_DESCRIPTION_LENGTH
                                prop:value=move || form_state.get().description
                                placeholder=move || t(i18n.get(), "techniques_description_placeholder")
                                on:input=move |ev| {
                                    form_state.update(|f| f.description = event_target_value(&ev));
                                }
                            />
                        </div>
                    </div>

                    <div class="flex flex-wrap items-center gap-2 pt-1">
                        <button
                            type="button"
                            class="cursor-pointer rounded-lg border border-accent bg-accent px-3.5 py-1.5 text-xs font-semibold text-bg transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
                            data-testid="tech-save-btn"
                            disabled=move || !can_save.get()
                            on:click=handle_save_tech
                        >
                            {move || t(i18n.get(), "techniques_save_button")}
                        </button>
                        <button
                            type="button"
                            class="cursor-pointer rounded-lg border border-edge bg-panel px-3.5 py-1.5 text-xs font-medium text-ink transition hover:border-accent"
                            data-testid="tech-cancel-btn"
                            on:click=move |_| close_form()
                        >
                            {move || t(i18n.get(), "techniques_cancel_button")}
                        </button>
                    </div>
                </div>
            </Show>

            {move || {
                let list = techniques.get();
                let loc = i18n.get();
                let cur_stats = stats.get();
                let cat_idx = catalog.index.get();
                let cat_status = catalog.status.get();
                let expanded = expanded_catalog_ids.get();

                if list.is_empty() {
                    return view! {
                        <p class="text-sm text-muted">{t(loc, "techniques_empty_message")}</p>
                    }
                    .into_any();
                }

                view! {
                    <ul class="flex flex-col gap-3">
                        {list
                            .into_iter()
                            .map(|tech| match tech {
                                CharacterTechnique::Catalog(cat_ref) => {
                                    let resolved = cat_idx
                                        .as_ref()
                                        .and_then(|idx| idx.by_id.get(&cat_ref.catalog_id))
                                        .cloned();
                                    let is_exp = expanded.contains(&cat_ref.id);
                                    let display_name = resolved
                                        .as_ref()
                                        .map(|r| r.name.clone())
                                        .or_else(|| (!cat_ref.cached_name.is_empty()).then(|| cat_ref.cached_name.clone()))
                                        .unwrap_or_else(|| cat_ref.catalog_id.clone());
                                    let req_eval = resolved
                                        .as_ref()
                                        .map(|r| evaluate_catalog_requirements(&r.requirements, cur_stats));
                                    let tid_item = format!("tech-item-{}", cat_ref.id);
                                    let tid_badge = format!("tech-catalog-badge-{}", cat_ref.id);
                                    let tid_req = format!("tech-req-badge-{}", cat_ref.id);
                                    let tid_del = format!("tech-delete-{}", cat_ref.id);
                                    let id_for_toggle = cat_ref.id.clone();
                                    let id_for_del = cat_ref.id.clone();
                                    let base_calc_tid = format!("tech-calc-{}", cat_ref.id);

                                    view! {
                                        <li
                                            class="flex flex-col gap-2.5 rounded-xl border border-edge bg-panel-soft p-3.5"
                                            data-testid=tid_item
                                        >
                                            <div class="flex flex-wrap items-start justify-between gap-2.5">
                                                <div class="flex min-w-0 flex-1 flex-col gap-1.5">
                                                    <strong class="text-sm font-bold text-ink">{display_name}</strong>
                                                    <div class="flex flex-wrap items-center gap-1.5">
                                                        <span
                                                            class="rounded-full border border-accent/40 bg-accent-soft px-2.5 py-0.5 text-xs font-semibold text-accent"
                                                            data-testid=tid_badge
                                                        >
                                                            {t(loc, "techniques_catalog_badge")}
                                                        </span>
                                                        {if let Some(res) = &resolved {
                                                            let eff_lbl = translate_technique_effect_type(loc, res.effect_type);
                                                            let rank_lbl = if res.rank_raw != res.rank.as_str()
                                                                && res.rank == TechniqueRank::Special
                                                            {
                                                                format!("{} ({})", translate_technique_rank(loc, res.rank), res.rank_raw)
                                                            } else {
                                                                translate_technique_rank(loc, res.rank)
                                                            };
                                                            view! {
                                                                <span class="rounded-full border border-edge bg-panel px-2.5 py-0.5 text-xs text-muted">
                                                                    {format!("{} · {}", res.village, res.branch)}
                                                                </span>
                                                                <span class="rounded-full border border-edge bg-panel px-2.5 py-0.5 text-xs text-muted">
                                                                    {translate_technique_category(loc, res.category)}
                                                                </span>
                                                                <span class="rounded-full border border-edge bg-panel px-2.5 py-0.5 text-xs text-ink">
                                                                    {t_args(loc, "technique_rank_badge", &[("rank", rank_lbl)])}
                                                                </span>
                                                                <span class="rounded-full border border-accent/40 bg-accent-soft px-2.5 py-0.5 text-xs font-medium text-accent">
                                                                    {eff_lbl}
                                                                </span>
                                                                <span class=availability_pill_classes(res.availability)>
                                                                    {translate_catalog_availability(loc, res.availability)}
                                                                </span>
                                                                {(!res.chakra_cost.is_empty()).then(|| view! {
                                                                    <span class="rounded-full border border-edge bg-panel px-2.5 py-0.5 text-xs text-sky-300">
                                                                        {format!("{} {}", t(loc, "techniques_chakra_badge_prefix"), res.chakra_cost)}
                                                                    </span>
                                                                })}
                                                                {res.exp_cost.map(|exp| view! {
                                                                    <span class="rounded-full border border-edge bg-panel px-2.5 py-0.5 text-xs text-muted">
                                                                        {t_args(loc, "glossary_exp_badge", &[("exp", exp.to_string())])}
                                                                    </span>
                                                                })}
                                                            }.into_any()
                                                        } else if cat_status == CatalogLoadStatus::Ready {
                                                            view! {
                                                                <span class="rounded-full border border-err/40 bg-err/10 px-2.5 py-0.5 text-xs text-red-300">
                                                                    {t_args(loc, "techniques_catalog_not_found", &[("catalogId", cat_ref.catalog_id.clone())])}
                                                                </span>
                                                            }.into_any()
                                                        } else {
                                                            view! {
                                                                <span class="rounded-full border border-edge bg-panel px-2.5 py-0.5 text-xs text-muted">
                                                                    {t(loc, "glossary_loading")}
                                                                </span>
                                                            }.into_any()
                                                        }}
                                                    </div>
                                                </div>

                                                <div class="flex shrink-0 items-center gap-2">
                                                    {resolved.as_ref().is_some_and(|r| !r.description.is_empty()).then(|| {
                                                        let id_t = id_for_toggle.clone();
                                                        view! {
                                                            <button
                                                                type="button"
                                                                class="cursor-pointer rounded-lg border border-edge bg-panel px-2.5 py-1 text-xs font-medium text-ink transition hover:border-accent"
                                                                aria-expanded=is_exp.to_string()
                                                                on:click=move |_| {
                                                                    expanded_catalog_ids.update(|set| {
                                                                        if set.contains(&id_t) {
                                                                            set.remove(&id_t);
                                                                        } else {
                                                                            set.insert(id_t.clone());
                                                                        }
                                                                    });
                                                                }
                                                            >
                                                                {if is_exp {
                                                                    t(loc, "glossary_collapse_details")
                                                                } else {
                                                                    t(loc, "glossary_expand_details")
                                                                }}
                                                            </button>
                                                        }
                                                    })}
                                                    <button
                                                        type="button"
                                                        class="cursor-pointer rounded-lg border border-err/50 bg-err/10 px-2.5 py-1 text-xs font-medium text-red-300 transition hover:bg-err/20"
                                                        data-testid=tid_del
                                                        on:click=move |_| handle_delete_tech.run(id_for_del.clone())
                                                    >
                                                        {t(loc, "techniques_delete_button")}
                                                    </button>
                                                </div>
                                            </div>

                                            {req_eval.filter(|r| r.has_requirements).map(|re| {
                                                let prefix = if re.all_met {
                                                    t(loc, "glossary_req_met")
                                                } else {
                                                    t(loc, "glossary_req_unmet")
                                                };
                                                let txt = re
                                                    .items
                                                    .iter()
                                                    .map(|i| format!("{} {} {}", i.required, i.stat.as_str(), if i.met { "✓" } else { "✗" }))
                                                    .collect::<Vec<_>>()
                                                    .join(" · ");
                                                let cls = if re.all_met {
                                                    "rounded-full border border-ok/40 bg-ok/10 px-2.5 py-0.5 text-xs font-medium text-ok"
                                                } else {
                                                    "rounded-full border border-err/40 bg-err/10 px-2.5 py-0.5 text-xs font-medium text-red-300"
                                                };
                                                view! {
                                                    <div class="flex flex-wrap gap-1.5">
                                                        <span class=cls data-testid=tid_req>
                                                            {format!("{prefix}: {txt}")}
                                                        </span>
                                                    </div>
                                                }
                                            })}

                                            {resolved.as_ref().filter(|r| !r.formulas.is_empty()).map(|res| {
                                                let eff_lbl = translate_technique_effect_type(loc, res.effect_type);
                                                view! {
                                                    <div class="flex flex-col gap-1.5">
                                                        {res.formulas
                                                            .iter()
                                                            .enumerate()
                                                            .map(|(idx, formula)| {
                                                                let calc_tid = if idx == 0 {
                                                                    base_calc_tid.clone()
                                                                } else {
                                                                    format!("{base_calc_tid}-{idx}")
                                                                };
                                                                let eval = formula.evaluable.then(|| {
                                                                    evaluate_technique_formula(&formula.expression, cur_stats)
                                                                });
                                                                view! {
                                                                    <div class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-edge bg-panel px-2.5 py-1.5 text-xs">
                                                                        <span class="text-muted">
                                                                            {formula.label.as_ref().map(|l| view! { <strong class="text-ink">{format!("{l}: ")}</strong> })}
                                                                            <code class="font-mono text-ink">{formula.expression.clone()}</code>
                                                                        </span>
                                                                        {if formula.evaluable {
                                                                            match eval {
                                                                                Some(FormulaEvaluationResult::Ok { formatted_value, .. }) => Some(view! {
                                                                                    <span class="rounded-md bg-accent-soft px-2 py-0.5 font-bold tabular-nums text-accent" data-testid=calc_tid>
                                                                                        {t_args(loc, "technique_calc_value", &[("effectType", eff_lbl.clone()), ("value", formatted_value)])}
                                                                                    </span>
                                                                                }.into_any()),
                                                                                _ => None,
                                                                            }
                                                                        } else {
                                                                            Some(view! {
                                                                                <span class="rounded-full border border-edge bg-panel-soft px-2 py-0.5 text-xs text-muted">
                                                                                    {t(loc, "glossary_formula_special_var")}
                                                                                </span>
                                                                            }.into_any())
                                                                        }}
                                                                    </div>
                                                                }
                                                            })
                                                            .collect_view()}
                                                    </div>
                                                }
                                            })}

                                            {resolved.as_ref().filter(|r| is_exp && !r.description.is_empty()).map(|res| view! {
                                                <p class="whitespace-pre-wrap rounded-lg border border-edge bg-panel p-3 text-xs leading-relaxed text-ink/90">
                                                    {res.description.clone()}
                                                </p>
                                            })}
                                        </li>
                                    }
                                    .into_any()
                                }
                                CharacterTechnique::Custom(custom) => {
                                    let eval_res = evaluate_technique_formula(&custom.formula, cur_stats);
                                    let eff_lbl = translate_technique_effect_type(loc, custom.effect_type);
                                    let tid_item = format!("tech-item-{}", custom.id);
                                    let tid_calc = format!("tech-calc-{}", custom.id);
                                    let tid_edit = format!("tech-edit-{}", custom.id);
                                    let tid_del = format!("tech-delete-{}", custom.id);
                                    let c_edit = custom.clone();
                                    let id_del = custom.id.clone();

                                    view! {
                                        <li
                                            class="flex flex-col gap-2.5 rounded-xl border border-edge bg-panel-soft p-3.5"
                                            data-testid=tid_item
                                        >
                                            <div class="flex flex-wrap items-start justify-between gap-2.5">
                                                <div class="flex min-w-0 flex-1 flex-col gap-1.5">
                                                    <strong class="text-sm font-bold text-ink">
                                                        {if custom.name.is_empty() {
                                                            t(loc, "default_technique_name")
                                                        } else {
                                                            custom.name.clone()
                                                        }}
                                                    </strong>
                                                    <div class="flex flex-wrap items-center gap-1.5">
                                                        <span class="rounded-full border border-edge bg-panel px-2.5 py-0.5 text-xs text-muted">
                                                            {translate_technique_category(loc, custom.category)}
                                                        </span>
                                                        <span class="rounded-full border border-edge bg-panel px-2.5 py-0.5 text-xs text-ink">
                                                            {t_args(loc, "technique_rank_badge", &[("rank", translate_technique_rank(loc, custom.rank))])}
                                                        </span>
                                                        <span class="rounded-full border border-accent/40 bg-accent-soft px-2.5 py-0.5 text-xs font-medium text-accent">
                                                            {eff_lbl.clone()}
                                                        </span>
                                                        {(!custom.chakra_cost.is_empty()).then(|| view! {
                                                            <span class="rounded-full border border-edge bg-panel px-2.5 py-0.5 text-xs text-sky-300">
                                                                {format!("{} {}", t(loc, "techniques_chakra_badge_prefix"), custom.chakra_cost)}
                                                            </span>
                                                        })}
                                                    </div>
                                                </div>

                                                <div class="flex shrink-0 items-center gap-2">
                                                    <button
                                                        type="button"
                                                        class="cursor-pointer rounded-lg border border-edge bg-panel px-2.5 py-1 text-xs font-medium text-ink transition hover:border-accent"
                                                        data-testid=tid_edit
                                                        on:click=move |_| open_edit_form.run(c_edit.clone())
                                                    >
                                                        {t(loc, "techniques_edit_button")}
                                                    </button>
                                                    <button
                                                        type="button"
                                                        class="cursor-pointer rounded-lg border border-err/50 bg-err/10 px-2.5 py-1 text-xs font-medium text-red-300 transition hover:bg-err/20"
                                                        data-testid=tid_del
                                                        on:click=move |_| handle_delete_tech.run(id_del.clone())
                                                    >
                                                        {t(loc, "techniques_delete_button")}
                                                    </button>
                                                </div>
                                            </div>

                                            {(!custom.formula.is_empty()).then(|| {
                                                let (badge_cls, badge_text) = match eval_res {
                                                    FormulaEvaluationResult::Ok { formatted_value, .. } => (
                                                        "rounded-md bg-accent-soft px-2 py-0.5 font-bold tabular-nums text-accent",
                                                        t_args(loc, "technique_calc_value", &[("effectType", eff_lbl), ("value", formatted_value)]),
                                                    ),
                                                    FormulaEvaluationResult::Error { error_code, .. } => (
                                                        "rounded-md bg-err/15 px-2 py-0.5 font-semibold text-red-300",
                                                        translate_formula_error(loc, error_code),
                                                    ),
                                                    FormulaEvaluationResult::Empty => ("", String::new()),
                                                };
                                                view! {
                                                    <div class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-edge bg-panel px-2.5 py-1.5 text-xs">
                                                        <span class="text-muted">
                                                            {t(loc, "techniques_formula_raw_label")}
                                                            " "
                                                            <code class="font-mono text-ink">{custom.formula.clone()}</code>
                                                        </span>
                                                        <span class=badge_cls data-testid=tid_calc>
                                                            {badge_text}
                                                        </span>
                                                    </div>
                                                }
                                            })}

                                            {(!custom.description.is_empty()).then(|| view! {
                                                <p class="whitespace-pre-wrap text-xs leading-relaxed text-ink/90">
                                                    {custom.description.clone()}
                                                </p>
                                            })}
                                        </li>
                                    }
                                    .into_any()
                                }
                            })
                            .collect_view()}
                    </ul>
                }
                .into_any()
            }}

            <CatalogPickerModal
                is_open=is_picker_open.into()
                stats=stats
                added_catalog_ids=added_catalog_ids
                on_close=Callback::new(move |_| is_picker_open.set(false))
                on_add_technique=handle_add_catalog
            />
        </section>
    }
}
