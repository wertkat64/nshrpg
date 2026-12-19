use leptos::prelude::*;

use crate::combat::types::{DerivedActiveEffect, DurationKind, TeamId};
use crate::i18n::{AppLocale, t, t_args, use_i18n};

pub fn render_active_effect_status(locale: AppLocale, ef: &DerivedActiveEffect) -> String {
    match ef.duration_spec.kind {
        DurationKind::Actions => t_args(
            locale,
            "combat_effect_actions_remaining",
            &[
                ("remaining", ef.remaining.to_string()),
                ("total", ef.duration_spec.value.to_string()),
            ],
        ),
        DurationKind::RoundsPt => {
            let exp = ef.expires_at_round.unwrap_or(ef.started_at_round);
            if ef.expires_this_turn {
                t_args(
                    locale,
                    "combat_effect_expires_this_pt",
                    &[("round", exp.to_string())],
                )
            } else {
                t_args(
                    locale,
                    "combat_effect_until_round_pt",
                    &[("round", exp.to_string())],
                )
            }
        }
        DurationKind::None => t_args(
            locale,
            "combat_cd_sustained",
            &[("used", ef.started_at_round.to_string())],
        ),
    }
}

#[component]
pub fn ActiveEffectsBar(
    effects: Signal<Vec<DerivedActiveEffect>>,
    on_end_effect: Callback<(String, Option<String>)>,
) -> impl IntoView {
    let i18n = use_i18n();

    view! {
        <Show when=move || !effects.get().is_empty()>
            <section
                class="flex flex-col gap-2 rounded-xl border border-amber-400/35 bg-panel p-3"
                data-testid="combat-active-effects-bar"
            >
                <div class="flex flex-wrap items-center justify-between gap-2">
                    <h3 class="text-[11px] font-bold uppercase tracking-widest text-amber-300">
                        {move || {
                            t_args(
                                i18n.get(),
                                "combat_active_effects_heading",
                                &[("count", effects.get().len().to_string())],
                            )
                        }}
                    </h3>
                    <span class="text-[11px] text-muted">
                        {move || t(i18n.get(), "combat_active_effects_hint")}
                    </span>
                </div>

                <div class="flex flex-wrap gap-2">
                    {move || {
                        let loc = i18n.get();
                        effects
                            .get()
                            .into_iter()
                            .map(|ef| {
                                let eid = ef.entry_id.clone();
                                let tok_id = ef.token_id.clone();
                                let chip_tid = match &tok_id {
                                    Some(tid) => format!("combat-active-effect-{eid}-{tid}"),
                                    None => format!("combat-active-effect-{eid}"),
                                };
                                let end_tid = match &tok_id {
                                    Some(tid) => format!("combat-effect-end-{eid}-{tid}"),
                                    None => format!("combat-effect-end-{eid}"),
                                };
                                let dot_cls = match ef.combatant_team {
                                    TeamId::Attacker => "h-2 w-2 shrink-0 rounded-full bg-atk",
                                    TeamId::Defender => "h-2 w-2 shrink-0 rounded-full bg-def",
                                };
                                let is_urgent = ef.expires_this_turn
                                    || (ef.duration_spec.kind == DurationKind::Actions && ef.remaining <= 1);
                                let chip_cls = if is_urgent {
                                    "flex flex-wrap items-center gap-2 rounded-lg border border-warn/70 bg-warn/15 px-2.5 py-1.5 text-xs text-ink"
                                } else {
                                    "flex flex-wrap items-center gap-2 rounded-lg border border-edge bg-panel-soft px-2.5 py-1.5 text-xs text-ink"
                                };
                                let status_cls = if is_urgent {
                                    "rounded bg-warn/25 px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-warn"
                                } else {
                                    "rounded bg-amber-500/20 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-amber-200"
                                };
                                let status_text = render_active_effect_status(loc, &ef);

                                view! {
                                    <div class=chip_cls data-testid=chip_tid>
                                        <span class="flex items-center gap-1.5">
                                            <span class=dot_cls aria-hidden="true" />
                                            <span class="text-muted">{ef.combatant_name.clone()}</span>
                                            <strong class="font-bold text-ink">{ef.skill_name.clone()}</strong>
                                        </span>

                                        <span class=status_cls>{status_text}</span>

                                        {ef.has_post_effect_cd.then(|| view! {
                                            <span class="rounded border border-edge bg-panel px-1.5 py-0.5 text-[10px] font-semibold text-muted">
                                                {t_args(
                                                    loc,
                                                    "combat_effect_post_cd_tag",
                                                    &[("rounds", ef.cooldown_spec.interval_rounds.to_string())],
                                                )}
                                            </span>
                                        })}

                                        <button
                                            type="button"
                                            class="cursor-pointer rounded border border-warn/60 bg-panel px-2 py-0.5 text-[11px] font-semibold text-warn transition hover:bg-warn/20"
                                            data-testid=end_tid
                                            on:click=move |_| on_end_effect.run((eid.clone(), tok_id.clone()))
                                        >
                                            {t(loc, "combat_cd_end_sustained")}
                                        </button>
                                    </div>
                                }
                            })
                            .collect_view()
                    }}
                </div>
            </section>
        </Show>
    }
}
