use std::collections::HashSet;
use leptos::prelude::*;

use crate::i18n::{
    t, t_args, translate_rank_label, translate_rank_rule_summary, translate_stat_description,
    translate_stat_label, translate_validation_issue, use_i18n,
};
use crate::rules::{
    CalculationResult, DerivedAttributes, MAX_STAT_VALUE, MAX_TOTAL_HALF, MAX_TOTAL_VALUE,
    MIN_STAT_VALUE, MIN_TOTAL_HALF, RANK_DEFINITIONS, RankCode, STAT_KEYS, STEP_STAT_VALUE,
    SpecialEffects, StatKey, StatsMap, calculate_character_stats, format_stat_value,
    format_total_points, from_half_points, is_valid_stat_value, step_stat_value,
};
use crate::stats::constants::RANK_SCALE_CODES;

pub fn rank_badge_classes(code: RankCode) -> &'static str {
    match code {
        RankCode::D => "inline-block rounded-full border border-lime-400 bg-panel-soft px-3.5 py-1.5 text-sm font-bold text-lime-400",
        RankCode::C => "inline-block rounded-full border border-sky-400 bg-panel-soft px-3.5 py-1.5 text-sm font-bold text-sky-400",
        RankCode::B => "inline-block rounded-full border border-purple-400 bg-panel-soft px-3.5 py-1.5 text-sm font-bold text-purple-400",
        RankCode::A => "inline-block rounded-full border border-accent bg-panel-soft px-3.5 py-1.5 text-sm font-bold text-accent",
        RankCode::S => "inline-block rounded-full border border-yellow-400 bg-yellow-400/15 px-3.5 py-1.5 text-sm font-bold text-yellow-400",
        RankCode::Incomplete => "inline-block rounded-full border border-edge bg-panel-soft px-3.5 py-1.5 text-sm font-bold text-muted",
        RankCode::OverLimit => "inline-block rounded-full border border-err bg-panel-soft px-3.5 py-1.5 text-sm font-bold text-err",
    }
}

#[component]
pub fn StatsCalculator(
    stats: Signal<StatsMap>,
    #[prop(default = Signal::derive(|| 0))] vit_bonus: Signal<i32>,
    #[prop(default = Signal::derive(|| 0))] ch_bonus: Signal<i32>,
    #[prop(default = Signal::derive(|| 0))] int_uses_bonus: Signal<i32>,
    on_change: Callback<StatsMap>,
) -> impl IntoView {
    let i18n = use_i18n();
    let result = Memo::new(move |_| calculate_character_stats(stats.get()));

    let handle_step = Callback::new(move |(key, delta): (StatKey, i32)| {
        let cur = stats.get_untracked();
        let next_val = step_stat_value(cur.get(key), delta);
        on_change.run(cur.with(key, next_val));
    });

    let handle_set = Callback::new(move |(key, val): (StatKey, f64)| {
        if !is_valid_stat_value(val) {
            return;
        }
        let cur = stats.get_untracked();
        on_change.run(cur.with(key, val));
    });

    let handle_reset = Callback::new(move |_: ()| {
        on_change.run(StatsMap::initial());
    });

    view! {
        <div class="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(360px,1.05fr)_minmax(0,1fr)] lg:items-start">
            <section
                class="min-w-0 rounded-xl border border-edge bg-panel p-4 lg:row-span-4"
                aria-labelledby="stats-heading"
            >
                <h2
                    id="stats-heading"
                    class="mb-3 text-xs font-bold uppercase tracking-widest text-accent"
                >
                    {move || t(i18n.get(), "stats_heading")}
                </h2>
                <div class="grid gap-2.5">
                    {STAT_KEYS
                        .into_iter()
                        .map(|key| {
                            let val_sig = Signal::derive(move || stats.get().get(key));
                            let flagged_sig = Signal::derive(move || {
                                let res = result.get();
                                let flagged: HashSet<StatKey> = res
                                    .issues
                                    .iter()
                                    .flat_map(|i| i.stat_keys())
                                    .collect();
                                flagged.contains(&key)
                            });
                            view! {
                                <StatRow
                                    stat_key=key
                                    value=val_sig
                                    flagged=flagged_sig
                                    on_step=handle_step
                                    on_set=handle_set
                                />
                            }
                        })
                        .collect_view()}
                </div>
            </section>

            <RankSummary result=result.into() on_reset=handle_reset />
            <ValidationPanel result=result.into() />
            <DerivedPanel
                derived=Signal::derive(move || result.get().derived)
                vit_bonus=vit_bonus
                ch_bonus=ch_bonus
            />
            <SpecialEffectsPanel
                effects=Signal::derive(move || result.get().special_effects)
                int_uses_bonus=int_uses_bonus
            />
        </div>
    }
}

#[component]
fn StatRow(
    stat_key: StatKey,
    value: Signal<f64>,
    flagged: Signal<bool>,
    on_step: Callback<(StatKey, i32)>,
    on_set: Callback<(StatKey, f64)>,
) -> impl IntoView {
    let i18n = use_i18n();
    let slider_id = format!("stat-slider-input-{}", stat_key.as_str());
    let row_test_id = format!("stat-row-{}", stat_key.as_str());
    let dec_test_id = format!("stat-dec-{}", stat_key.as_str());
    let slider_test_id = format!("stat-slider-{}", stat_key.as_str());
    let inc_test_id = format!("stat-inc-{}", stat_key.as_str());
    let val_test_id = format!("stat-value-{}", stat_key.as_str());

    view! {
        <div
            class=move || {
                if flagged.get() {
                    "grid gap-2 rounded-lg border border-err bg-panel-soft px-3 py-2.5 shadow-[inset_3px_0_0_var(--color-err)]"
                } else {
                    "grid gap-2 rounded-lg border border-edge bg-panel-soft px-3 py-2.5"
                }
            }
            data-testid=row_test_id
        >
            <label class="flex flex-wrap items-baseline gap-x-2 gap-y-1" for=slider_id.clone()>
                <span class="min-w-10 font-bold text-accent">{stat_key.as_str()}</span>
                <span class="font-semibold text-ink">
                    {move || translate_stat_label(i18n.get(), stat_key)}
                </span>
                <span class="text-xs text-muted">
                    {move || translate_stat_description(i18n.get(), stat_key)}
                </span>
            </label>

            <div class="grid grid-cols-[auto_minmax(0,1fr)_auto_3rem] items-center gap-2">
                <button
                    type="button"
                    class="min-w-[52px] cursor-pointer rounded-lg border border-edge bg-panel px-2 py-1.5 text-sm text-ink transition hover:border-accent disabled:cursor-not-allowed disabled:opacity-40"
                    data-testid=dec_test_id
                    aria-label=move || {
                        let lbl = translate_stat_label(i18n.get(), stat_key);
                        t_args(i18n.get(), "stat_decrement_aria", &[("label", lbl)])
                    }
                    disabled=move || { value.get() <= MIN_STAT_VALUE }
                    on:click=move |_| on_step.run((stat_key, -1))
                >
                    "−0.5"
                </button>

                <input
                    id=slider_id.clone()
                    type="range"
                    class="min-w-0 w-full cursor-pointer"
                    data-testid=slider_test_id
                    aria-label=move || translate_stat_label(i18n.get(), stat_key)
                    min=MIN_STAT_VALUE
                    max=MAX_STAT_VALUE
                    step=STEP_STAT_VALUE
                    prop:value=move || format_stat_value(value.get())
                    on:input=move |ev| {
                        if let Ok(v) = event_target_value(&ev).parse::<f64>() {
                            on_set.run((stat_key, v));
                        }
                    }
                />

                <button
                    type="button"
                    class="min-w-[52px] cursor-pointer rounded-lg border border-edge bg-panel px-2 py-1.5 text-sm text-ink transition hover:border-accent disabled:cursor-not-allowed disabled:opacity-40"
                    data-testid=inc_test_id
                    aria-label=move || {
                        let lbl = translate_stat_label(i18n.get(), stat_key);
                        t_args(i18n.get(), "stat_increment_aria", &[("label", lbl)])
                    }
                    disabled=move || { value.get() >= MAX_STAT_VALUE }
                    on:click=move |_| on_step.run((stat_key, 1))
                >
                    "+0.5"
                </button>

                <output
                    class="text-right text-lg font-bold tabular-nums text-ink"
                    data-testid=val_test_id
                    for=slider_id
                >
                    {move || format_stat_value(value.get())}
                </output>
            </div>
        </div>
    }
}

#[component]
fn RankSummary(
    result: Signal<CalculationResult>,
    on_reset: Callback<()>,
) -> impl IntoView {
    let i18n = use_i18n();

    let scale_items: Vec<(RankCode, String)> = RANK_SCALE_CODES
        .into_iter()
        .map(|code| {
            let def = RANK_DEFINITIONS.iter().find(|r| r.code == code).unwrap();
            let min_str = format!(
                "{}{}",
                format_total_points(from_half_points(def.min_half)),
                if def.promotion_at.is_some() { "*" } else { "" }
            );
            let max_str = format_total_points(from_half_points(def.max_half));
            (code, format!("{min_str}–{max_str}"))
        })
        .collect();

    view! {
        <section
            class="min-w-0 rounded-xl border border-edge bg-panel p-4"
            aria-labelledby="summary-heading"
        >
            <h2
                id="summary-heading"
                class="mb-3 text-xs font-bold uppercase tracking-widest text-accent"
            >
                {move || t(i18n.get(), "stats_summary_heading")}
            </h2>

            <div class="mb-3.5 flex flex-wrap justify-between gap-3">
                <div class="flex flex-col gap-1">
                    <span class="text-xs text-muted">
                        {move || t(i18n.get(), "stats_total_label")}
                    </span>
                    <strong class="text-3xl font-bold tabular-nums text-ink" data-testid="total-points">
                        {move || {
                            format!(
                                "{} / {}",
                                format_total_points(result.get().total),
                                format_total_points(MAX_TOTAL_VALUE)
                            )
                        }}
                    </strong>
                    <span
                        class=move || {
                            let th = result.get().total_half;
                            if th < MIN_TOTAL_HALF {
                                "text-sm font-semibold text-warn"
                            } else if th > MAX_TOTAL_HALF {
                                "text-sm font-semibold text-err"
                            } else {
                                "text-sm font-semibold text-ok"
                            }
                        }
                        data-testid="total-status"
                    >
                        {move || {
                            let th = result.get().total_half;
                            let loc = i18n.get();
                            if th < MIN_TOTAL_HALF {
                                t(loc, "stats_total_status_below")
                            } else if th > MAX_TOTAL_HALF {
                                t(loc, "stats_total_status_above")
                            } else {
                                t(loc, "stats_total_status_valid")
                            }
                        }}
                    </span>
                </div>

                <div class="flex flex-col items-end gap-1.5">
                    <span
                        class=move || rank_badge_classes(result.get().rank.code)
                        data-testid="rank-badge"
                    >
                        {move || translate_rank_label(i18n.get(), result.get().rank.code)}
                    </span>
                    {move || {
                        result.get().rank.promotion_marker.map(|marker| {
                            view! {
                                <span
                                    class="rounded-md bg-accent-soft px-2 py-0.5 text-xs text-accent"
                                    data-testid="promotion-notice"
                                >
                                    {move || {
                                        t_args(
                                            i18n.get(),
                                            "stats_promotion_notice",
                                            &[("marker", marker.to_string())],
                                        )
                                    }}
                                </span>
                            }
                        })
                    }}
                </div>
            </div>

            <ol
                class="mb-3.5 grid grid-cols-5 gap-1.5"
                data-testid="rank-scale"
                aria-label=move || t(i18n.get(), "stats_rank_scale_label")
            >
                {scale_items
                    .into_iter()
                    .map(|(code, range)| {
                        let tier_id = format!("rank-tier-{}", code.as_str());
                        view! {
                            <li
                                class=move || {
                                    if result.get().rank.code == code {
                                        "flex flex-col items-center rounded-lg border border-accent bg-accent-soft px-1 py-1.5 text-xs text-ink"
                                    } else {
                                        "flex flex-col items-center rounded-lg border border-edge bg-panel-soft px-1 py-1.5 text-xs text-muted"
                                    }
                                }
                                data-testid=tier_id
                                aria-current=move || {
                                    (result.get().rank.code == code).then_some("step")
                                }
                            >
                                <span class="text-base font-bold">{code.as_str()}</span>
                                <span class="whitespace-nowrap tabular-nums">{range}</span>
                            </li>
                        }
                    })
                    .collect_view()}
            </ol>

            <button
                type="button"
                class="w-full cursor-pointer rounded-lg border border-accent bg-transparent px-3 py-2.5 text-sm font-semibold text-accent transition hover:bg-accent-soft"
                data-testid="reset-stats-btn"
                on:click=move |_| on_reset.run(())
            >
                {move || t(i18n.get(), "stats_reset_button")}
            </button>
        </section>
    }
}

#[component]
fn ValidationPanel(result: Signal<CalculationResult>) -> impl IntoView {
    let i18n = use_i18n();

    view! {
        <section
            class=move || {
                if result.get().is_valid {
                    "min-w-0 rounded-xl border border-ok/50 bg-panel p-4"
                } else {
                    "min-w-0 rounded-xl border border-err/50 bg-panel p-4"
                }
            }
            data-testid="validation-panel"
            role="status"
            aria-live="polite"
            aria-labelledby="validation-heading"
        >
            <h2
                id="validation-heading"
                class="mb-3 text-xs font-bold uppercase tracking-widest text-accent"
            >
                {move || t(i18n.get(), "stats_validation_heading")}
            </h2>

            {move || {
                let res = result.get();
                let loc = i18n.get();
                if res.is_valid {
                    view! {
                        <p class="mb-2.5 font-semibold text-ok" data-testid="validation-valid">
                            {format!("✓ {}", t(loc, "stats_valid_message"))}
                        </p>
                    }
                    .into_any()
                } else {
                    view! {
                        <ul
                            class="mb-2.5 grid list-disc gap-1.5 pl-5 text-sm text-red-300"
                            data-testid="validation-errors"
                        >
                            {res.issues
                                .iter()
                                .map(|issue| {
                                    let tid = format!("validation-issue-{}", issue.code_str());
                                    let msg = translate_validation_issue(loc, issue);
                                    view! { <li data-testid=tid>{msg}</li> }
                                })
                                .collect_view()}
                        </ul>
                    }
                    .into_any()
                }
            }}

            <p class="text-sm text-muted" data-testid="rank-rule-summary">
                <strong class="text-ink">
                    {move || t(i18n.get(), "stats_active_rule_label")}
                </strong>
                " "
                {move || translate_rank_rule_summary(i18n.get(), result.get().rank.rule_summary_code)}
            </p>
        </section>
    }
}

#[component]
fn DerivedPanel(
    derived: Signal<DerivedAttributes>,
    vit_bonus: Signal<i32>,
    ch_bonus: Signal<i32>,
) -> impl IntoView {
    let i18n = use_i18n();

    view! {
        <section
            class="min-w-0 rounded-xl border border-edge bg-panel p-4"
            aria-labelledby="derived-heading"
        >
            <h2
                id="derived-heading"
                class="mb-3 text-xs font-bold uppercase tracking-widest text-accent"
            >
                {move || t(i18n.get(), "stats_derived_heading")}
            </h2>
            <dl class="grid grid-cols-[repeat(auto-fit,minmax(135px,1fr))] gap-2.5">
                {move || {
                    let d = derived.get();
                    let vb = vit_bonus.get();
                    let cb = ch_bonus.get();
                    let total_vit = (d.vit + vb).max(1);
                    let total_ch = (d.ch + cb).max(0);
                    let loc = i18n.get();
                    let vit_hint = if vb != 0 {
                        let sign = if vb > 0 { "+" } else { "" };
                        format!("{} ({sign}{vb})", t(loc, "derived_vit_hint"))
                    } else {
                        t(loc, "derived_vit_hint")
                    };
                    let ch_hint = if cb != 0 {
                        let sign = if cb > 0 { "+" } else { "" };
                        format!("{} ({sign}{cb})", t(loc, "derived_ch_hint"))
                    } else {
                        t(loc, "derived_ch_hint")
                    };
                    let cards = [
                        ("derived-vit", t(loc, "derived_vit_title"), vit_hint, total_vit.to_string()),
                        ("derived-ch", t(loc, "derived_ch_title"), ch_hint, total_ch.to_string()),
                        ("derived-speed", t(loc, "derived_speed_title"), t(loc, "derived_speed_hint"), d.speed.to_string()),
                        ("derived-res", t(loc, "derived_res_title"), t(loc, "derived_res_hint"), format!("{}%", d.res_percent)),
                        ("derived-ref", t(loc, "derived_ref_title"), t(loc, "derived_ref_hint"), d.ref_val.to_string()),
                        ("derived-per", t(loc, "derived_per_title"), t(loc, "derived_per_hint"), d.per_val.to_string()),
                    ];
                    cards
                        .into_iter()
                        .map(|(tid, title, hint, val)| {
                            view! {
                                <div class="flex flex-col gap-1 rounded-lg border border-edge bg-panel-soft px-3 py-2.5">
                                    <dt class="flex flex-col">
                                        <span class="font-bold text-ink">{title}</span>
                                        <span class="text-xs text-muted">{hint}</span>
                                    </dt>
                                    <dd class="text-2xl font-bold tabular-nums text-accent" data-testid=tid>
                                        {val}
                                    </dd>
                                </div>
                            }
                        })
                        .collect_view()
                }}
            </dl>
        </section>
    }
}

#[component]
fn SpecialEffectsPanel(
    effects: Signal<SpecialEffects>,
    int_uses_bonus: Signal<i32>,
) -> impl IntoView {
    let i18n = use_i18n();

    view! {
        <section
            class="min-w-0 rounded-xl border border-edge bg-panel p-4"
            aria-labelledby="special-heading"
        >
            <h2
                id="special-heading"
                class="mb-3 text-xs font-bold uppercase tracking-widest text-accent"
            >
                {move || t(i18n.get(), "stats_special_heading")}
            </h2>
            <ul class="grid gap-2.5">
                <li class="flex flex-col gap-1 rounded-lg border border-edge bg-panel-soft px-3 py-2.5">
                    <span class="text-sm font-bold text-ink">
                        {move || t(i18n.get(), "special_int_title")}
                    </span>
                    <span class="text-sm text-ink" data-testid="special-int-items">
                        <strong class="text-lg text-accent">
                            {move || (effects.get().supplementary_items + int_uses_bonus.get()).max(0)}
                        </strong>
                        " "
                        {move || t(i18n.get(), "special_int_suffix")}
                        {move || {
                            let bonus = int_uses_bonus.get();
                            (bonus != 0).then(|| {
                                let base = effects.get().supplementary_items;
                                let sign = if bonus > 0 { "+" } else { "" };
                                view! {
                                    <span class="ml-1.5 text-xs font-medium text-muted">
                                        {format!("({base} {sign}{bonus})")}
                                    </span>
                                }
                            })
                        }}
                    </span>
                </li>

                <li class="flex flex-col gap-1 rounded-lg border border-edge bg-panel-soft px-3 py-2.5">
                    <span class="text-sm font-bold text-ink">
                        {move || t(i18n.get(), "special_fue_title")}
                    </span>
                    <span class="text-sm text-ink" data-testid="special-fue-slots">
                        <strong class="text-lg text-accent">
                            {move || effects.get().equipment_slots}
                        </strong>
                        " "
                        {move || t(i18n.get(), "special_fue_suffix")}
                        <span class="mt-0.5 block text-xs text-muted">
                            {move || t(i18n.get(), "special_fue_legend")}
                        </span>
                    </span>
                </li>

                <li class="flex flex-col gap-1 rounded-lg border border-edge bg-panel-soft px-3 py-2.5">
                    <span class="text-sm font-bold text-ink">
                        {move || t(i18n.get(), "special_sm_title")}
                    </span>
                    <span
                        data-testid="special-sm-seals"
                        data-active=move || effects.get().one_handed_seals.to_string()
                        class=move || {
                            if effects.get().one_handed_seals {
                                "text-sm font-semibold text-ok"
                            } else {
                                "text-sm text-muted"
                            }
                        }
                    >
                        {move || {
                            let loc = i18n.get();
                            let active = effects.get().one_handed_seals;
                            format!(
                                "{} — {}",
                                t(loc, "special_sm_description"),
                                if active {
                                    t(loc, "special_sm_active")
                                } else {
                                    t(loc, "special_sm_inactive")
                                }
                            )
                        }}
                    </span>
                </li>
            </ul>
        </section>
    }
}
