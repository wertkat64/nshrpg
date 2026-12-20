use std::collections::HashSet;
use leptos::prelude::*;

use crate::combat::components::active_effects_bar::render_active_effect_status;
use crate::combat::constants::MAX_COMBAT_INT_USES;
use crate::combat::types::{
    CombatTokenKind, CombatantStatus, DerivedActiveCooldown, DerivedCombatantState,
    DerivedTrackedUse, DurationKind, TeamId,
};
use crate::i18n::{AppLocale, t, t_args, use_i18n};

fn render_cooldown_label(locale: AppLocale, cd: &DerivedActiveCooldown) -> String {
    if cd.is_sustained_active {
        return t_args(
            locale,
            "combat_cd_sustained",
            &[("used", cd.used_at_round.to_string())],
        );
    }
    if cd.is_exhausted {
        return t_args(
            locale,
            "combat_cd_exhausted",
            &[
                ("used", cd.used_at_round.to_string()),
                ("max", cd.spec.max_uses_per_combat.unwrap_or(1).to_string()),
            ],
        );
    }
    t_args(
        locale,
        "combat_cd_available_in",
        &[
            ("used", cd.used_at_round.to_string()),
            ("avail", cd.available_at_round.unwrap_or(cd.used_at_round).to_string()),
        ],
    )
}

fn render_tracked_meta(item: &DerivedTrackedUse) -> String {
    if let Some(max) = item.max_uses_per_combat {
        format!("R{} · {}/{}xC", item.last_used_round, item.uses_count, max)
    } else {
        format!("R{} · {}x", item.last_used_round, item.uses_count)
    }
}

#[component]
pub fn CombatScoreboard(
    combatants: Signal<Vec<DerivedCombatantState>>,
    active_turn_combatant_id: Signal<String>,
    on_end_sustained_cooldown: Callback<(String, Option<String>)>,
    on_change_int_uses_max: Callback<(String, i32)>,
) -> impl IntoView {
    let i18n = use_i18n();
    let expanded_ids: RwSignal<HashSet<String>> = RwSignal::new(HashSet::new());

    let toggle_expanded = move |id: String| {
        expanded_ids.update(|set| {
            if set.contains(&id) {
                set.remove(&id);
            } else {
                set.insert(id);
            }
        });
    };

    let render_card = move |c: DerivedCombatantState| {
        let loc = i18n.get();
        let active_id = active_turn_combatant_id.get();
        let is_active_turn = c.roster.id == active_id;
        let is_inactive = c.status != CombatantStatus::Active;
        let cid = c.roster.id.clone();
        let is_expanded = expanded_ids.get().contains(&cid);

        let vit_pct = if c.roster.max_vit > 0 {
            ((c.current_vit as f64 / c.roster.max_vit as f64) * 100.0).clamp(0.0, 100.0)
        } else {
            0.0
        };
        let ch_pct = if c.roster.max_ch > 0 {
            ((c.current_ch as f64 / c.roster.max_ch as f64) * 100.0).clamp(0.0, 100.0)
        } else {
            0.0
        };

        let mut tracked_keys: HashSet<&str> = HashSet::new();
        for cd in &c.active_cooldowns {
            tracked_keys.insert(&cd.skill_key);
        }
        for tu in &c.tracked_uses {
            tracked_keys.insert(&tu.key);
        }
        let tracked_count = tracked_keys.len();
        let timed_effects_count = c
            .active_effects
            .iter()
            .filter(|ef| ef.duration_spec.kind != DurationKind::None)
            .count();

        let card_cls = format!(
            "rounded-xl border bg-panel transition {} {}",
            if is_active_turn {
                "border-accent ring-1 ring-accent/40"
            } else {
                "border-edge"
            },
            if is_inactive { "opacity-60" } else { "" }
        );
        let dot_cls = match c.roster.team {
            TeamId::Attacker => "h-2.5 w-2.5 shrink-0 rounded-full bg-atk",
            TeamId::Defender => "h-2.5 w-2.5 shrink-0 rounded-full bg-def",
        };

        let cid_toggle = cid.clone();
        let card_tid = format!("combat-card-{cid}");
        let toggle_tid = format!("combat-accordion-toggle-{cid}");
        let body_tid = format!("combat-accordion-body-{cid}");
        let sum_vit_tid = format!("combat-summary-vit-{cid}");
        let sum_ch_tid = format!("combat-summary-ch-{cid}");
        let sum_zo_tid = format!("combat-summary-zero-one-ch-{cid}");
        let sum_int_tid = format!("combat-summary-int-{cid}");
        let vit_tid = format!("combat-vit-{cid}");
        let ch_tid = format!("combat-ch-{cid}");
        let extra_tid = format!("combat-extra-ch-{cid}");
        let vel_tid = format!("combat-vel-{cid}");
        let zo_tid = format!("combat-zero-one-ch-{cid}");
        let nca_tid = format!("combat-nca-{cid}");
        let int_tid = format!("combat-int-uses-{cid}");

        view! {
            <article class=card_cls data-testid=card_tid>
                <button
                    type="button"
                    class="flex w-full cursor-pointer flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-left"
                    aria-expanded=is_expanded.to_string()
                    data-testid=toggle_tid
                    on:click=move |_| toggle_expanded(cid_toggle.clone())
                >
                    <span class="flex min-w-0 items-center gap-2">
                        <span class=dot_cls aria-hidden="true" />
                        <strong class="truncate text-sm font-bold text-ink">
                            {c.roster.name.clone()}
                        </strong>
                        {(c.status == CombatantStatus::Defeated).then(|| view! {
                            <span class="rounded-full bg-err/20 px-2 py-0.5 text-[11px] font-semibold text-red-300">
                                {t(loc, "combat_status_defeated")}
                            </span>
                        })}
                        {(c.status == CombatantStatus::Fled).then(|| view! {
                            <span class="rounded-full bg-warn/20 px-2 py-0.5 text-[11px] font-semibold text-warn">
                                {t(loc, "combat_status_fled")}
                            </span>
                        })}
                        {(c.status == CombatantStatus::Active && c.is_saigo_zero_ch).then(|| view! {
                            <span class="rounded-full bg-err/20 px-2 py-0.5 text-[11px] font-semibold text-red-300">
                                "0 CH"
                            </span>
                        })}
                        {(c.status == CombatantStatus::Active && !c.is_saigo_zero_ch && c.is_saigo_low_ch).then(|| view! {
                            <span class="rounded-full bg-warn/20 px-2 py-0.5 text-[11px] font-semibold text-warn">
                                "≤20 CH"
                            </span>
                        })}
                    </span>

                    <span class="flex flex-wrap items-center gap-2 text-xs">
                        <span
                            class="font-semibold tabular-nums text-ok"
                            data-testid=sum_vit_tid
                        >
                            {format!("{} {}", t(loc, "combat_vit_label"), c.current_vit)}
                        </span>
                        <span
                            class="font-semibold tabular-nums text-sky-400"
                            data-testid=sum_ch_tid
                        >
                            {format!(
                                "{} {}{}",
                                t(loc, "combat_ch_label"),
                                c.current_ch,
                                if c.extra_ch_remaining > 0 {
                                    format!("+{}", c.extra_ch_remaining)
                                } else {
                                    String::new()
                                }
                            )}
                        </span>
                        {(c.zero_one_ch_used > 0).then(|| {
                            let zo_cls = if c.zero_one_ch_remaining == 0 {
                                "rounded-full border border-warn/50 bg-warn/15 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-warn"
                            } else {
                                "rounded-full border border-sky-400/40 bg-sky-500/10 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-sky-200"
                            };
                            view! {
                                <span class=zo_cls data-testid=sum_zo_tid>
                                    {t_args(loc, "combat_zero_one_ch_label", &[
                                        ("remaining", c.zero_one_ch_remaining.to_string()),
                                        ("max", c.zero_one_ch_max.to_string()),
                                    ])}
                                </span>
                            }
                        })}
                        {(c.int_tool_uses_used > 0).then(|| {
                            let int_cls = if c.int_tool_uses_remaining == 0 {
                                "rounded-full border border-warn/50 bg-warn/15 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-warn"
                            } else {
                                "rounded-full border border-edge bg-panel-soft px-2 py-0.5 text-[11px] font-semibold tabular-nums text-muted"
                            };
                            view! {
                                <span class=int_cls data-testid=sum_int_tid>
                                    {t_args(loc, "combat_int_tools_label", &[
                                        ("remaining", c.int_tool_uses_remaining.to_string()),
                                        ("max", c.roster.int_tool_uses_max.to_string()),
                                    ])}
                                </span>
                            }
                        })}
                        {(c.nca_used > 0).then(|| view! {
                            <span class="rounded-full bg-purple-500/20 px-2 py-0.5 text-[11px] font-semibold text-purple-300">
                                {t_args(loc, "combat_nca_short_used", &[
                                    ("remaining", c.nca_remaining.to_string()),
                                    ("max", c.nca_max.to_string()),
                                ])}
                            </span>
                        })}
                        {(timed_effects_count > 0).then(|| view! {
                            <span
                                class="flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-500/20 px-1.5 text-[11px] font-bold text-amber-300"
                                title=t(loc, "combat_card_active_effects_heading")
                            >
                                {format!("⏱ {timed_effects_count}")}
                            </span>
                        })}
                        {(tracked_count > 0).then(|| view! {
                            <span
                                class="flex h-5 min-w-5 items-center justify-center rounded-full bg-accent-soft px-1.5 text-[11px] font-bold text-accent"
                                title=t(loc, "combat_tracked_uses_heading")
                            >
                                {tracked_count}
                            </span>
                        })}
                        <span class="text-muted" aria-hidden="true">
                            {if is_expanded { "▾" } else { "▸" }}
                        </span>
                    </span>
                </button>

                {is_expanded.then(|| {
                    let c_id_for_cd = cid.clone();
                    let cid_int_dec = cid.clone();
                    let cid_int_inc = cid.clone();
                    let int_dec_tid = format!("combat-int-dec-{cid}");
                    let int_inc_tid = format!("combat-int-inc-{cid}");
                    let cur_int_max = c.roster.int_tool_uses_max;
                    view! {
                        <div
                            class="flex flex-col gap-3 border-t border-edge px-3.5 py-3"
                            data-testid=body_tid
                        >
                            {((c.is_saigo_zero_ch || c.is_saigo_low_ch) && c.status == CombatantStatus::Active).then(|| view! {
                                <div class="flex flex-wrap gap-1.5">
                                    {if c.is_saigo_zero_ch {
                                        view! {
                                            <span class="rounded-md bg-err/20 px-2.5 py-1 text-xs font-semibold text-red-200">
                                                {t(loc, "combat_saigo_zero_warning")}
                                            </span>
                                        }.into_any()
                                    } else {
                                        view! {
                                            <span class="rounded-md bg-warn/20 px-2.5 py-1 text-xs font-semibold text-warn">
                                                {t(loc, "combat_saigo_low_warning")}
                                            </span>
                                        }.into_any()
                                    }}
                                </div>
                            })}

                            <div class="grid gap-2.5">
                                <div class="flex flex-col gap-1">
                                    <div class="flex items-center justify-between text-xs">
                                        <span class="font-medium text-muted">{t(loc, "combat_vit_label")}</span>
                                        <span class="tabular-nums">
                                            <strong class="text-ink" data-testid=vit_tid>
                                                {format!("{} / {}", c.current_vit, c.roster.max_vit)}
                                            </strong>
                                            {(c.total_damage_taken > 0).then(|| view! {
                                                <span class="ml-1 text-red-400">
                                                    {t_args(loc, "combat_damage_taken_label", &[("amount", c.total_damage_taken.to_string())])}
                                                </span>
                                            })}
                                        </span>
                                    </div>
                                    <div class="h-2 w-full overflow-hidden rounded-full bg-panel-soft">
                                        <div
                                            class="h-full rounded-full bg-ok transition-all"
                                            style:width=format!("{vit_pct:.1}%")
                                        />
                                    </div>
                                </div>

                                <div class="flex flex-col gap-1">
                                    <div class="flex items-center justify-between text-xs">
                                        <span class="font-medium text-muted">{t(loc, "combat_ch_label")}</span>
                                        <span class="tabular-nums">
                                            <strong class="text-ink" data-testid=ch_tid>
                                                {format!("{} / {}", c.current_ch, c.roster.max_ch)}
                                            </strong>
                                            {(c.roster.extra_ch_max > 0).then(|| view! {
                                                <span class="ml-1 text-sky-300" data-testid=extra_tid>
                                                    {format!("· {}", t_args(loc, "combat_extra_ch_label", &[
                                                        ("remaining", c.extra_ch_remaining.to_string()),
                                                        ("max", c.roster.extra_ch_max.to_string()),
                                                    ]))}
                                                </span>
                                            })}
                                        </span>
                                    </div>
                                    <div class="h-2 w-full overflow-hidden rounded-full bg-panel-soft">
                                        <div
                                            class="h-full rounded-full bg-sky-400 transition-all"
                                            style:width=format!("{ch_pct:.1}%")
                                        />
                                    </div>
                                </div>
                            </div>

                            <div class="flex flex-wrap gap-1.5 text-xs">
                                <span
                                    class="rounded-md border border-edge bg-panel-soft px-2 py-0.5 tabular-nums text-muted"
                                    data-testid=vel_tid
                                >
                                    {t_args(loc, "combat_vel_badge", &[("vel", c.roster.base_vel.to_string())])}
                                </span>
                                <span
                                    class=if c.zero_one_ch_remaining == 0 {
                                        "rounded-md border border-warn/50 bg-warn/10 px-2 py-0.5 tabular-nums text-warn"
                                    } else {
                                        "rounded-md border border-edge bg-panel-soft px-2 py-0.5 tabular-nums text-muted"
                                    }
                                    data-testid=zo_tid
                                >
                                    {t_args(loc, "combat_zero_one_ch_label", &[
                                        ("remaining", c.zero_one_ch_remaining.to_string()),
                                        ("max", c.zero_one_ch_max.to_string()),
                                    ])}
                                </span>
                                <span
                                    class=if c.nca_remaining == 0 {
                                        "rounded-md border border-warn/50 bg-warn/10 px-2 py-0.5 tabular-nums text-warn"
                                    } else {
                                        "rounded-md border border-edge bg-panel-soft px-2 py-0.5 tabular-nums text-muted"
                                    }
                                    data-testid=nca_tid
                                >
                                    {t_args(loc, "combat_nca_quota_label", &[
                                        ("remaining", c.nca_remaining.to_string()),
                                        ("max", c.nca_max.to_string()),
                                    ])}
                                </span>
                                <span
                                    class={if c.int_tool_uses_remaining == 0 && c.roster.int_tool_uses_max > 0 {
                                        "inline-flex items-center gap-1 rounded-md border border-warn/50 bg-warn/10 px-2 py-0.5 tabular-nums text-warn"
                                    } else {
                                        "inline-flex items-center gap-1 rounded-md border border-edge bg-panel-soft px-2 py-0.5 tabular-nums text-muted"
                                    }}
                                    data-testid=int_tid
                                >
                                    <span>
                                        {t_args(loc, "combat_int_tools_label", &[
                                            ("remaining", c.int_tool_uses_remaining.to_string()),
                                            ("max", c.roster.int_tool_uses_max.to_string()),
                                        ])}
                                    </span>
                                    <button
                                        type="button"
                                        class="cursor-pointer rounded border border-edge bg-panel px-1.5 text-[11px] font-bold leading-4 text-ink transition hover:border-accent disabled:cursor-not-allowed disabled:opacity-35"
                                        aria-label=t(loc, "combat_int_dec_aria")
                                        data-testid=int_dec_tid
                                        disabled={cur_int_max <= 0}
                                        on:click=move |_| {
                                            on_change_int_uses_max.run((cid_int_dec.clone(), (cur_int_max - 1).max(0)));
                                        }
                                    >
                                        "−"
                                    </button>
                                    <button
                                        type="button"
                                        class="cursor-pointer rounded border border-edge bg-panel px-1.5 text-[11px] font-bold leading-4 text-ink transition hover:border-accent disabled:cursor-not-allowed disabled:opacity-35"
                                        aria-label=t(loc, "combat_int_inc_aria")
                                        data-testid=int_inc_tid
                                        disabled={cur_int_max >= MAX_COMBAT_INT_USES}
                                        on:click=move |_| {
                                            on_change_int_uses_max.run((cid_int_inc.clone(), (cur_int_max + 1).min(MAX_COMBAT_INT_USES)));
                                        }
                                    >
                                        "+"
                                    </button>
                                </span>
                            </div>

                            {(!c.active_effects.is_empty()).then(|| {
                                let timed: Vec<_> = c
                                    .active_effects
                                    .iter()
                                    .filter(|ef| ef.duration_spec.kind != DurationKind::None)
                                    .cloned()
                                    .collect();
                                (!timed.is_empty()).then(|| view! {
                                    <div class="flex flex-col gap-1.5">
                                        <span class="text-[11px] font-semibold uppercase tracking-wider text-amber-300">
                                            {t(loc, "combat_card_active_effects_heading")}
                                        </span>
                                        <div class="flex flex-wrap gap-1.5">
                                            {timed.into_iter().map(|ef| {
                                                let ef_tid = format!("combat-card-effect-{}-{}", c_id_for_cd, ef.entry_id);
                                                let eid = ef.entry_id.clone();
                                                let tok_id = ef.token_id.clone();
                                                let is_urgent = ef.expires_this_turn
                                                    || (ef.duration_spec.kind == DurationKind::Actions && ef.remaining <= 1);
                                                let chip_cls = if is_urgent {
                                                    "flex items-center gap-2 rounded-lg border border-warn/60 bg-warn/15 px-2.5 py-1 text-xs text-ink"
                                                } else {
                                                    "flex items-center gap-2 rounded-lg border border-amber-400/40 bg-amber-500/10 px-2.5 py-1 text-xs text-ink"
                                                };
                                                let status_txt = render_active_effect_status(loc, &ef);
                                                view! {
                                                    <div class=chip_cls data-testid=ef_tid>
                                                        <span>
                                                            <strong>{ef.skill_name.clone()}</strong>
                                                            {format!(" · {status_txt}")}
                                                        </span>
                                                        <button
                                                            type="button"
                                                            class="cursor-pointer rounded border border-warn/60 bg-panel px-2 py-0.5 text-[11px] font-semibold text-warn hover:bg-warn/20"
                                                            on:click=move |_| on_end_sustained_cooldown.run((eid.clone(), tok_id.clone()))
                                                        >
                                                            {t(loc, "combat_cd_end_sustained")}
                                                        </button>
                                                    </div>
                                                }
                                            }).collect_view()}
                                        </div>
                                    </div>
                                })
                            })}

                            {(!c.active_cooldowns.is_empty()).then(|| view! {
                                <div class="flex flex-wrap gap-1.5">
                                    {c.active_cooldowns.iter().map(|cd| {
                                        let cd_tid = format!("combat-cd-{}-{}", c_id_for_cd, cd.entry_id);
                                        let end_tid = format!("combat-end-sustained-{}", cd.entry_id);
                                        let eid = cd.entry_id.clone();
                                        let tok_id = cd.token_id.clone();
                                        let chip_cls = if cd.is_exhausted {
                                            "flex items-center gap-2 rounded-lg border border-err/50 bg-err/10 px-2.5 py-1 text-xs text-red-200"
                                        } else if cd.is_sustained_active {
                                            "flex items-center gap-2 rounded-lg border border-warn/50 bg-warn/10 px-2.5 py-1 text-xs text-yellow-200"
                                        } else {
                                            "flex items-center gap-2 rounded-lg border border-edge bg-panel-soft px-2.5 py-1 text-xs text-ink"
                                        };
                                        view! {
                                            <div class=chip_cls data-testid=cd_tid>
                                                <span>
                                                    <strong>{cd.skill_name.clone()}</strong>
                                                    {format!(" · {}", render_cooldown_label(loc, cd))}
                                                </span>
                                                {cd.is_sustained_active.then(|| view! {
                                                    <button
                                                        type="button"
                                                        class="cursor-pointer rounded border border-warn/60 bg-panel px-2 py-0.5 text-[11px] font-semibold text-warn hover:bg-warn/20"
                                                        data-testid=end_tid
                                                        on:click=move |_| on_end_sustained_cooldown.run((eid.clone(), tok_id.clone()))
                                                    >
                                                        {t(loc, "combat_cd_end_sustained")}
                                                    </button>
                                                })}
                                            </div>
                                        }
                                    }).collect_view()}
                                </div>
                            })}

                            {(!c.tracked_uses.is_empty()).then(|| view! {
                                <div class="flex flex-col gap-1.5">
                                    <span class="text-[11px] font-semibold uppercase tracking-wider text-muted">
                                        {t(loc, "combat_tracked_uses_heading")}
                                    </span>
                                    <div class="flex flex-wrap gap-1.5">
                                        {c.tracked_uses.iter().map(|item| {
                                            let tu_tid = format!("combat-tracked-{}-{}", c_id_for_cd, item.key);
                                            let cls = if item.is_exhausted {
                                                "inline-flex items-center gap-1.5 rounded-md border border-err/50 bg-err/10 px-2 py-0.5 text-xs text-red-200"
                                            } else if item.kind == CombatTokenKind::Passive {
                                                "inline-flex items-center gap-1.5 rounded-md border border-purple-400/40 bg-purple-500/15 px-2 py-0.5 text-xs text-purple-200"
                                            } else {
                                                "inline-flex items-center gap-1.5 rounded-md border border-edge bg-panel-soft px-2 py-0.5 text-xs text-ink"
                                            };
                                            view! {
                                                <span class=cls data-testid=tu_tid>
                                                    <strong>{item.label.clone()}</strong>
                                                    <span class="text-muted">{render_tracked_meta(item)}</span>
                                                </span>
                                            }
                                        }).collect_view()}
                                    </div>
                                </div>
                            })}
                        </div>
                    }
                })}
            </article>
        }
    };

    view! {
        <section
            class="grid grid-cols-1 gap-3 md:grid-cols-2"
            data-testid="combat-scoreboard"
        >
            {move || {
                let all = combatants.get();
                let attackers: Vec<_> = all
                    .iter()
                    .filter(|c| c.roster.team == TeamId::Attacker)
                    .cloned()
                    .collect();
                let defenders: Vec<_> = all
                    .iter()
                    .filter(|c| c.roster.team == TeamId::Defender)
                    .cloned()
                    .collect();
                view! {
                    <div class="flex flex-col gap-2.5">
                        {attackers.into_iter().map(render_card).collect_view()}
                    </div>
                    <div class="flex flex-col gap-2.5">
                        {defenders.into_iter().map(render_card).collect_view()}
                    </div>
                }
            }}
        </section>
    }
}
