use leptos::prelude::*;

use crate::catalog::requirements::evaluate_catalog_requirements;
use crate::catalog::types::{CatalogAvailability, CatalogTechnique};
use crate::i18n::{
    t, t_args, translate_catalog_availability, translate_technique_category,
    translate_technique_effect_type, translate_technique_rank, use_i18n,
};
use crate::rules::{
    FormulaEvaluationResult, StatsMap, TechniqueRank, evaluate_technique_formula,
};

pub fn availability_pill_classes(avail: CatalogAvailability) -> &'static str {
    match avail {
        CatalogAvailability::General => "rounded-full border border-edge bg-panel px-2.5 py-0.5 text-xs text-muted",
        CatalogAvailability::Limited => "rounded-full border border-warn/50 bg-warn/10 px-2.5 py-0.5 text-xs text-warn",
        CatalogAvailability::Exclusive => "rounded-full border border-purple-400/50 bg-purple-500/15 px-2.5 py-0.5 text-xs text-purple-300",
    }
}

#[component]
pub fn CatalogTechniqueCard(
    technique: CatalogTechnique,
    selected_stats: Signal<Option<StatsMap>>,
    is_added: Signal<bool>,
    on_add: Callback<CatalogTechnique>,
    #[prop(default = false)] is_picker: bool,
) -> impl IntoView {
    let i18n = use_i18n();
    let is_expanded = RwSignal::new(false);

    let tech_id = technique.id.clone();
    let tech_for_add = technique.clone();
    let tech_for_reqs = technique.clone();
    let tech_for_formulas = technique.clone();
    let tech_for_details = technique.clone();
    let tech_for_pills = technique.clone();

    let card_testid = (!is_picker).then(|| format!("glossary-card-{tech_id}"));
    let expand_testid = format!("glossary-expand-{tech_id}");
    let add_testid = if is_picker {
        format!("catalog-picker-add-{tech_id}")
    } else {
        format!("glossary-add-{tech_id}")
    };
    let req_testid = format!("glossary-req-{tech_id}");
    let desc_testid = format!("glossary-desc-{tech_id}");

    view! {
        <article
            class="flex flex-col gap-2.5 rounded-xl border border-edge bg-panel-soft p-3.5"
            data-testid=card_testid
        >
            <div class="flex flex-wrap items-start justify-between gap-2.5">
                <div class="flex min-w-0 flex-1 flex-col gap-1.5">
                    <strong class="text-sm font-bold text-ink">{technique.name.clone()}</strong>
                    <div class="flex flex-wrap items-center gap-1.5">
                        <span class="rounded-full border border-edge bg-panel px-2.5 py-0.5 text-xs text-muted">
                            {format!("{} · {}", tech_for_pills.village, tech_for_pills.branch)}
                        </span>
                        <span class="rounded-full border border-edge bg-panel px-2.5 py-0.5 text-xs text-ink">
                            {move || {
                                let loc = i18n.get();
                                let rank_label = if tech_for_pills.rank_raw != tech_for_pills.rank.as_str()
                                    && tech_for_pills.rank == TechniqueRank::Special
                                {
                                    format!(
                                        "{} ({})",
                                        translate_technique_rank(loc, tech_for_pills.rank),
                                        tech_for_pills.rank_raw
                                    )
                                } else {
                                    translate_technique_rank(loc, tech_for_pills.rank)
                                };
                                t_args(loc, "technique_rank_badge", &[("rank", rank_label)])
                            }}
                        </span>
                        <span class="rounded-full border border-edge bg-panel px-2.5 py-0.5 text-xs text-muted">
                            {move || translate_technique_category(i18n.get(), tech_for_pills.category)}
                        </span>
                        <span class="rounded-full border border-accent/40 bg-accent-soft px-2.5 py-0.5 text-xs font-medium text-accent">
                            {move || translate_technique_effect_type(i18n.get(), tech_for_pills.effect_type)}
                        </span>
                        <span class=availability_pill_classes(tech_for_pills.availability)>
                            {move || translate_catalog_availability(i18n.get(), tech_for_pills.availability)}
                        </span>
                        {(!tech_for_pills.chakra_cost.is_empty()).then(|| {
                            let ch = tech_for_pills.chakra_cost.clone();
                            view! {
                                <span class="rounded-full border border-edge bg-panel px-2.5 py-0.5 text-xs text-sky-300">
                                    {move || format!("{} {ch}", t(i18n.get(), "techniques_chakra_badge_prefix"))}
                                </span>
                            }
                        })}
                        {tech_for_pills.base_damage.map(|dmg| {
                            view! {
                                <span class="rounded-full border border-edge bg-panel px-2.5 py-0.5 text-xs text-muted">
                                    {move || t_args(i18n.get(), "glossary_base_damage", &[("value", dmg.to_string())])}
                                </span>
                            }
                        })}
                        {tech_for_pills.requires_seals.map(|req_seals| {
                            view! {
                                <span class="rounded-full border border-edge bg-panel px-2.5 py-0.5 text-xs text-muted">
                                    {move || {
                                        let loc = i18n.get();
                                        if req_seals {
                                            t(loc, "glossary_seals_required")
                                        } else {
                                            t(loc, "glossary_seals_not_required")
                                        }
                                    }}
                                </span>
                            }
                        })}
                        {tech_for_pills.exp_cost.map(|exp| {
                            view! {
                                <span class="rounded-full border border-edge bg-panel px-2.5 py-0.5 text-xs text-muted">
                                    {move || t_args(i18n.get(), "glossary_exp_badge", &[("exp", exp.to_string())])}
                                </span>
                            }
                        })}
                    </div>
                </div>

                <div class="flex shrink-0 flex-wrap items-center gap-2">
                    <button
                        type="button"
                        class="cursor-pointer rounded-lg border border-edge bg-panel px-2.5 py-1 text-xs font-medium text-ink transition hover:border-accent"
                        aria-expanded=move || is_expanded.get().to_string()
                        data-testid=expand_testid
                        on:click=move |_| is_expanded.update(|v| *v = !*v)
                    >
                        {move || {
                            let loc = i18n.get();
                            if is_expanded.get() {
                                t(loc, "glossary_collapse_details")
                            } else {
                                t(loc, "glossary_expand_details")
                            }
                        }}
                    </button>

                    <button
                        type="button"
                        class=move || {
                            if is_added.get() {
                                "cursor-not-allowed rounded-lg border border-edge bg-panel px-2.5 py-1 text-xs font-medium text-muted opacity-70"
                            } else {
                                "cursor-pointer rounded-lg border border-accent bg-accent px-2.5 py-1 text-xs font-semibold text-bg transition hover:brightness-110"
                            }
                        }
                        disabled=move || is_added.get()
                        data-testid=add_testid
                        on:click=move |_| on_add.run(tech_for_add.clone())
                    >
                        {move || {
                            let loc = i18n.get();
                            let added = is_added.get();
                            match (is_picker, added) {
                                (true, true) => t(loc, "catalog_picker_added"),
                                (true, false) => t(loc, "catalog_picker_add"),
                                (false, true) => t(loc, "glossary_added_to_sheet"),
                                (false, false) => t(loc, "glossary_add_to_sheet"),
                            }
                        }}
                    </button>
                </div>
            </div>

            {move || {
                let stats_opt = selected_stats.get()?;
                let req_eval = evaluate_catalog_requirements(&tech_for_reqs.requirements, stats_opt);
                if !req_eval.has_requirements {
                    return None;
                }
                let loc = i18n.get();
                let prefix = if req_eval.all_met {
                    t(loc, "glossary_req_met")
                } else {
                    t(loc, "glossary_req_unmet")
                };
                let items_text = req_eval
                    .items
                    .iter()
                    .map(|item| {
                        format!(
                            "{} {} {}",
                            item.required,
                            item.stat.as_str(),
                            if item.met { "✓" } else { "✗" }
                        )
                    })
                    .collect::<Vec<_>>()
                    .join(" · ");
                let pill_cls = if req_eval.all_met {
                    "rounded-full border border-ok/40 bg-ok/10 px-2.5 py-0.5 text-xs font-medium text-ok"
                } else {
                    "rounded-full border border-err/40 bg-err/10 px-2.5 py-0.5 text-xs font-medium text-red-300"
                };
                let tid = req_testid.clone();
                Some(view! {
                    <div class="flex flex-wrap gap-1.5">
                        <span class=pill_cls data-testid=tid>
                            {format!("{prefix}: {items_text}")}
                        </span>
                    </div>
                })
            }}

            {(!tech_for_formulas.formulas.is_empty()).then(|| {
                let formulas = tech_for_formulas.formulas.clone();
                let eff_type = tech_for_formulas.effect_type;
                let base_id = tech_for_formulas.id.clone();
                view! {
                    <div class="flex flex-col gap-1.5">
                        {formulas
                            .into_iter()
                            .enumerate()
                            .map(|(idx, formula)| {
                                let calc_tid = format!("glossary-calc-{base_id}-{idx}");
                                let expr = formula.expression.clone();
                                let label = formula.label.clone();
                                let evaluable = formula.evaluable;
                                view! {
                                    <div class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-edge bg-panel px-2.5 py-1.5 text-xs">
                                        <span class="text-muted">
                                            {label.map(|l| view! { <strong class="text-ink">{format!("{l}: ")}</strong> })}
                                            <code class="font-mono text-ink">{expr.clone()}</code>
                                        </span>
                                        {if evaluable {
                                            let expr_eval = expr.clone();
                                            let tid = calc_tid.clone();
                                            view! {
                                                {move || {
                                                    let stats_opt = selected_stats.get()?;
                                                    if let FormulaEvaluationResult::Ok { formatted_value, .. } =
                                                        evaluate_technique_formula(&expr_eval, stats_opt)
                                                    {
                                                        let loc = i18n.get();
                                                        let eff_lbl = translate_technique_effect_type(loc, eff_type);
                                                        let text = t_args(
                                                            loc,
                                                            "technique_calc_value",
                                                            &[("effectType", eff_lbl), ("value", formatted_value)],
                                                        );
                                                        return Some(view! {
                                                            <span
                                                                class="rounded-md bg-accent-soft px-2 py-0.5 font-bold tabular-nums text-accent"
                                                                data-testid=tid.clone()
                                                            >
                                                                {text}
                                                            </span>
                                                        });
                                                    }
                                                    None
                                                }}
                                            }.into_any()
                                        } else {
                                            view! {
                                                <span class="rounded-full border border-edge bg-panel-soft px-2 py-0.5 text-xs text-muted">
                                                    {move || t(i18n.get(), "glossary_formula_special_var")}
                                                </span>
                                            }.into_any()
                                        }}
                                    </div>
                                }
                            })
                            .collect_view()}
                    </div>
                }
            })}

            {move || {
                if !is_expanded.get() {
                    return None;
                }
                let loc = i18n.get();
                let d = &tech_for_details;
                Some(view! {
                    <div class="mt-1 flex flex-col gap-2 border-t border-edge pt-2.5 text-sm">
                        <div class="grid grid-cols-1 gap-1.5 text-xs sm:grid-cols-2">
                            {(!d.range.is_empty()).then(|| view! {
                                <div>
                                    <span class="text-muted">{t(loc, "glossary_range_label")}</span>
                                    " "
                                    <span class="text-ink">{d.range.clone()}</span>
                                </div>
                            })}
                            {(!d.types.is_empty()).then(|| view! {
                                <div>
                                    <span class="text-muted">{t(loc, "glossary_types_label")}</span>
                                    " "
                                    <span class="text-ink">{d.types.join(" / ")}</span>
                                </div>
                            })}
                            {(!d.tags.is_empty()).then(|| view! {
                                <div>
                                    <span class="text-muted">{t(loc, "glossary_tags_label")}</span>
                                    " "
                                    <span class="text-ink">{d.tags.join(", ")}</span>
                                </div>
                            })}
                            {(!d.requirements_raw.is_empty()).then(|| view! {
                                <div>
                                    <span class="text-muted">{t(loc, "glossary_requirements_label")}</span>
                                    " "
                                    <span class="text-ink">{d.requirements_raw.clone()}</span>
                                </div>
                            })}
                            {d.weapon_size.as_ref().map(|sz| view! {
                                <div class="text-ink">
                                    {t_args(loc, "glossary_weapon_size", &[("size", sz.clone())])}
                                </div>
                            })}
                        </div>

                        {(!d.description.is_empty()).then(|| view! {
                            <p
                                class="whitespace-pre-wrap rounded-lg border border-edge bg-panel p-3 text-xs leading-relaxed text-ink/90"
                                data-testid=desc_testid.clone()
                            >
                                {d.description.clone()}
                            </p>
                        })}
                    </div>
                })
            }}
        </article>
    }
}
