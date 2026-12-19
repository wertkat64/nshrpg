use leptos::prelude::*;

use crate::combat::types::{CombatantStatus, DerivedCombatSnapshot};
use crate::i18n::{t, t_args, use_i18n};

#[component]
pub fn CombatHeaderBar(
    round: Signal<i32>,
    snapshot: Signal<DerivedCombatSnapshot>,
    can_undo: Signal<bool>,
    on_pass_turn: Callback<()>,
    on_undo: Callback<()>,
    on_reset: Callback<()>,
) -> impl IntoView {
    let i18n = use_i18n();

    view! {
        <header
            class="flex flex-col gap-3 rounded-xl border border-edge bg-panel p-3.5"
            data-testid="combat-header-bar"
        >
            <div class="flex flex-wrap items-center justify-between gap-2.5">
                <div class="flex flex-wrap items-center gap-2">
                    <span
                        class="rounded-full border border-accent bg-accent-soft px-3 py-1 text-xs font-bold text-accent"
                        data-testid="combat-round-badge"
                    >
                        {move || t_args(i18n.get(), "combat_round_label", &[("round", round.get().to_string())])}
                    </span>

                    {move || {
                        let snap = snapshot.get();
                        let loc = i18n.get();
                        snap.combatants_by_id
                            .get(&snap.active_turn_combatant_id)
                            .map(|active| view! {
                                <span
                                    class="rounded-full border border-edge bg-panel-soft px-3 py-1 text-xs font-semibold text-ink"
                                    data-testid="combat-active-turn"
                                >
                                    {t_args(
                                        loc,
                                        "combat_turn_label",
                                        &[
                                            ("name", active.roster.name.clone()),
                                            ("vel", active.roster.base_vel.to_string()),
                                        ],
                                    )}
                                </span>
                            })
                    }}

                    <Show when=move || snapshot.get().is_atemporal>
                        <span
                            class="rounded-full border border-warn/60 bg-warn/15 px-3 py-1 text-xs font-bold text-warn"
                            data-testid="combat-atemporal-badge"
                        >
                            {move || t(i18n.get(), "combat_atemporal_badge")}
                        </span>
                    </Show>
                </div>

                <div class="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        class="cursor-pointer rounded-lg border border-accent bg-accent px-3 py-1.5 text-xs font-semibold text-bg transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
                        data-testid="combat-pass-turn-btn"
                        disabled=move || {
                            !snapshot
                                .get()
                                .combatants
                                .iter()
                                .any(|c| c.status == CombatantStatus::Active)
                        }
                        on:click=move |_| on_pass_turn.run(())
                    >
                        {move || t(i18n.get(), "combat_pass_turn_btn")}
                    </button>

                    <button
                        type="button"
                        class="cursor-pointer rounded-lg border border-edge bg-panel-soft px-3 py-1.5 text-xs font-medium text-ink transition hover:border-accent disabled:cursor-not-allowed disabled:opacity-40"
                        data-testid="combat-undo-btn"
                        disabled=move || !can_undo.get()
                        on:click=move |_| on_undo.run(())
                    >
                        {move || t(i18n.get(), "combat_undo_btn")}
                    </button>

                    <button
                        type="button"
                        class="cursor-pointer rounded-lg border border-edge bg-panel-soft px-3 py-1.5 text-xs font-medium text-ink transition hover:border-err hover:text-red-300"
                        data-testid="combat-reset-btn"
                        on:click=move |_| on_reset.run(())
                    >
                        {move || t(i18n.get(), "combat_reset_btn")}
                    </button>
                </div>
            </div>

            <div class="grid grid-cols-2 gap-2">
                <div
                    class="flex items-center justify-between rounded-lg border border-atk/40 bg-atk/10 px-3 py-1.5 text-xs"
                    data-testid="combat-attacker-actions"
                >
                    <strong class="text-atk">
                        {move || t(i18n.get(), "combat_team_attacker_short")}
                    </strong>
                    <span class="font-semibold tabular-nums text-ink">
                        {move || {
                            let tm = snapshot.get().attacker_team;
                            t_args(
                                i18n.get(),
                                "combat_actions_counter",
                                &[
                                    ("remaining", tm.actions_remaining.to_string()),
                                    ("max", tm.actions_max.to_string()),
                                ],
                            )
                        }}
                    </span>
                </div>

                <div
                    class="flex items-center justify-between rounded-lg border border-def/40 bg-def/10 px-3 py-1.5 text-xs"
                    data-testid="combat-defender-actions"
                >
                    <strong class="text-def">
                        {move || t(i18n.get(), "combat_team_defender_short")}
                    </strong>
                    <span class="font-semibold tabular-nums text-ink">
                        {move || {
                            let tm = snapshot.get().defender_team;
                            t_args(
                                i18n.get(),
                                "combat_actions_counter",
                                &[
                                    ("remaining", tm.actions_remaining.to_string()),
                                    ("max", tm.actions_max.to_string()),
                                ],
                            )
                        }}
                    </span>
                </div>
            </div>
        </header>
    }
}
