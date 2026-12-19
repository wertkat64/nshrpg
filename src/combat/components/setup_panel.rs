use leptos::prelude::*;

use crate::combat::constants::MAX_COMBATANTS_PER_TEAM;
use crate::combat::storage::create_default_setup_slot;
use crate::combat::types::{CombatSetupDraft, CombatSetupSlot, TeamId};
use crate::i18n::{t, use_i18n};
use crate::rules::{Character, calculate_character_stats};
use crate::time_util::generate_id;

#[component]
pub fn CombatSetupPanel(
    setup_draft: Signal<CombatSetupDraft>,
    characters: Signal<Vec<Character>>,
    on_change_draft: Callback<CombatSetupDraft>,
    on_start_combat: Callback<()>,
) -> impl IntoView {
    let i18n = use_i18n();

    let update_slot = move |slot_id: String, updater: Box<dyn FnOnce(&mut CombatSetupSlot)>| {
        let mut next = setup_draft.get_untracked();
        for slot in &mut next.slots {
            if slot.id == slot_id {
                updater(slot);
                break;
            }
        }
        on_change_draft.run(next);
    };

    let handle_select_character = move |slot_id: String, char_id: String| {
        if char_id.is_empty() {
            update_slot(
                slot_id,
                Box::new(|s| {
                    s.source_character_id = None;
                    s.stats = None;
                    s.sheet_techniques.clear();
                }),
            );
            return;
        }
        let chars = characters.get_untracked();
        let Some(ch) = chars.into_iter().find(|c| c.id == char_id) else {
            return;
        };
        let calc = calculate_character_stats(ch.stats);
        update_slot(
            slot_id,
            Box::new(move |s| {
                s.source_character_id = Some(ch.id);
                s.name = ch.profile.name;
                s.rank_code = calc.rank.code.as_str().to_string();
                s.stats = Some(ch.stats);
                s.sheet_techniques = ch.techniques;
                s.max_vit = (calc.derived.vit + ch.profile.vit_bonus).max(1);
                s.max_ch = (calc.derived.ch + ch.profile.ch_bonus).max(0);
                s.base_vel = calc.derived.speed;
                s.int_tool_uses_max = calc.special_effects.supplementary_items;
            }),
        );
    };

    let handle_add_slot = move |team: TeamId| {
        let mut next = setup_draft.get_untracked();
        let team_count = next.slots.iter().filter(|s| s.team == team).count();
        if team_count >= MAX_COMBATANTS_PER_TEAM {
            return;
        }
        let mut new_slot = create_default_setup_slot(team, team_count, "");
        new_slot.id = generate_id(&format!("slot-{}", team.as_str()));
        next.slots.push(new_slot);
        on_change_draft.run(next);
    };

    let handle_remove_slot = move |slot_id: String, team: TeamId| {
        let mut next = setup_draft.get_untracked();
        let team_count = next.slots.iter().filter(|s| s.team == team).count();
        if team_count <= 1 {
            return;
        }
        next.slots.retain(|s| s.id != slot_id);
        if next.first_turn_initiator_slot_id.as_deref() == Some(slot_id.as_str()) {
            next.first_turn_initiator_slot_id = None;
        }
        on_change_draft.run(next);
    };

    let render_slot_card = move |slot: CombatSetupSlot, team_count: usize| {
        let loc = i18n.get();
        let chars = characters.get();
        let sid = slot.id.clone();

        let card_tid = format!("combat-setup-slot-{sid}");
        let src_tid = format!("combat-setup-source-{sid}");
        let rem_tid = format!("combat-setup-remove-{sid}");
        let name_tid = format!("combat-setup-name-{sid}");
        let vit_tid = format!("combat-setup-vit-{sid}");
        let ch_tid = format!("combat-setup-ch-{sid}");
        let extra_tid = format!("combat-setup-extra-ch-{sid}");
        let vel_tid = format!("combat-setup-vel-{sid}");
        let int_tid = format!("combat-setup-int-{sid}");

        let sid_src = sid.clone();
        let sid_rem = sid.clone();
        let sid_name = sid.clone();
        let sid_vit = sid.clone();
        let sid_ch = sid.clone();
        let sid_extra = sid.clone();
        let sid_vel = sid.clone();
        let sid_int = sid.clone();
        let team = slot.team;

        view! {
            <div
                class="flex flex-col gap-3 rounded-xl border border-edge bg-panel-soft p-3.5"
                data-testid=card_tid
            >
                <div class="flex flex-wrap items-center justify-between gap-2">
                    <select
                        class="min-w-0 flex-1 rounded-lg border border-edge bg-panel px-2.5 py-1.5 text-xs text-ink"
                        data-testid=src_tid
                        aria-label=t(loc, "combat_setup_source_label")
                        prop:value=slot.source_character_id.clone().unwrap_or_default()
                        on:change=move |ev| {
                            handle_select_character(sid_src.clone(), event_target_value(&ev));
                        }
                    >
                        <option value="">{t(loc, "combat_setup_source_custom")}</option>
                        {chars
                            .into_iter()
                            .map(|c| view! { <option value=c.id>{c.profile.name}</option> })
                            .collect_view()}
                    </select>

                    {(team_count > 1).then(|| view! {
                        <button
                            type="button"
                            class="cursor-pointer rounded-lg border border-edge bg-panel px-2.5 py-1 text-xs font-medium text-ink transition hover:border-err hover:text-red-300"
                            data-testid=rem_tid
                            on:click=move |_| handle_remove_slot(sid_rem.clone(), team)
                        >
                            {t(loc, "combat_setup_remove_slot")}
                        </button>
                    })}
                </div>

                <div class="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                    <label class="col-span-2 flex flex-col gap-1 sm:col-span-3">
                        <span class="text-xs text-muted">{t(loc, "combat_setup_name_label")}</span>
                        <input
                            type="text"
                            class="w-full rounded-lg border border-edge bg-panel px-2.5 py-1.5 text-sm text-ink"
                            data-testid=name_tid
                            prop:value=slot.name.clone()
                            on:input=move |ev| {
                                let v = event_target_value(&ev);
                                update_slot(sid_name.clone(), Box::new(move |s| s.name = v));
                            }
                        />
                    </label>

                    <label class="flex flex-col gap-1">
                        <span class="text-xs text-muted">{t(loc, "combat_setup_vit_label")}</span>
                        <input
                            type="number"
                            min="1"
                            class="w-full rounded-lg border border-edge bg-panel px-2.5 py-1.5 text-sm tabular-nums text-ink"
                            data-testid=vit_tid
                            prop:value=slot.max_vit.to_string()
                            on:input=move |ev| {
                                let v = event_target_value(&ev).parse::<i32>().unwrap_or(1).max(1);
                                update_slot(sid_vit.clone(), Box::new(move |s| s.max_vit = v));
                            }
                        />
                    </label>

                    <label class="flex flex-col gap-1">
                        <span class="text-xs text-muted">{t(loc, "combat_setup_ch_label")}</span>
                        <input
                            type="number"
                            min="0"
                            class="w-full rounded-lg border border-edge bg-panel px-2.5 py-1.5 text-sm tabular-nums text-ink"
                            data-testid=ch_tid
                            prop:value=slot.max_ch.to_string()
                            on:input=move |ev| {
                                let v = event_target_value(&ev).parse::<i32>().unwrap_or(0).max(0);
                                update_slot(sid_ch.clone(), Box::new(move |s| s.max_ch = v));
                            }
                        />
                    </label>

                    <label class="flex flex-col gap-1">
                        <span class="text-xs text-muted">{t(loc, "combat_setup_extra_ch_label")}</span>
                        <input
                            type="number"
                            min="0"
                            class="w-full rounded-lg border border-edge bg-panel px-2.5 py-1.5 text-sm tabular-nums text-ink"
                            data-testid=extra_tid
                            prop:value=slot.extra_ch_max.to_string()
                            on:input=move |ev| {
                                let v = event_target_value(&ev).parse::<i32>().unwrap_or(0).max(0);
                                update_slot(sid_extra.clone(), Box::new(move |s| s.extra_ch_max = v));
                            }
                        />
                    </label>

                    <label class="flex flex-col gap-1">
                        <span class="text-xs text-muted">{t(loc, "combat_setup_vel_label")}</span>
                        <input
                            type="number"
                            min="0"
                            class="w-full rounded-lg border border-edge bg-panel px-2.5 py-1.5 text-sm tabular-nums text-ink"
                            data-testid=vel_tid
                            prop:value=slot.base_vel.to_string()
                            on:input=move |ev| {
                                let v = event_target_value(&ev).parse::<i32>().unwrap_or(0).max(0);
                                update_slot(sid_vel.clone(), Box::new(move |s| s.base_vel = v));
                            }
                        />
                    </label>

                    <label class="flex flex-col gap-1">
                        <span class="text-xs text-muted">{t(loc, "combat_setup_int_uses_label")}</span>
                        <input
                            type="number"
                            min="0"
                            max="20"
                            class="w-full rounded-lg border border-edge bg-panel px-2.5 py-1.5 text-sm tabular-nums text-ink"
                            data-testid=int_tid
                            prop:value=slot.int_tool_uses_max.to_string()
                            on:input=move |ev| {
                                let v = event_target_value(&ev).parse::<i32>().unwrap_or(0).clamp(0, 20);
                                update_slot(sid_int.clone(), Box::new(move |s| s.int_tool_uses_max = v));
                            }
                        />
                    </label>
                </div>
            </div>
        }
    };

    view! {
        <section
            class="flex flex-col gap-4 rounded-xl border border-edge bg-panel p-4"
            data-testid="combat-setup-panel"
        >
            <div>
                <h2 class="text-xs font-bold uppercase tracking-widest text-accent">
                    {move || t(i18n.get(), "combat_setup_heading")}
                </h2>
                <p class="mt-1 text-sm text-muted">
                    {move || t(i18n.get(), "combat_setup_subtitle")}
                </p>
            </div>

            {move || {
                let draft = setup_draft.get();
                let loc = i18n.get();
                let attackers: Vec<CombatSetupSlot> = draft
                    .slots
                    .iter()
                    .filter(|s| s.team == TeamId::Attacker)
                    .cloned()
                    .collect();
                let defenders: Vec<CombatSetupSlot> = draft
                    .slots
                    .iter()
                    .filter(|s| s.team == TeamId::Defender)
                    .cloned()
                    .collect();
                let atk_len = attackers.len();
                let def_len = defenders.len();

                view! {
                    <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
                        <div class="flex flex-col gap-3">
                            <div class="flex items-center justify-between gap-2 border-b border-atk/40 pb-2">
                                <h3 class="flex items-center gap-2 text-sm font-bold text-atk">
                                    <span class="h-2.5 w-2.5 rounded-full bg-atk" aria-hidden="true" />
                                    {t(loc, "combat_setup_team_attacker")}
                                </h3>
                                {(atk_len < MAX_COMBATANTS_PER_TEAM).then(|| view! {
                                    <button
                                        type="button"
                                        class="cursor-pointer rounded-lg border border-edge bg-panel-soft px-2.5 py-1 text-xs font-medium text-ink transition hover:border-accent"
                                        data-testid="combat-setup-add-attacker"
                                        on:click=move |_| handle_add_slot(TeamId::Attacker)
                                    >
                                        {t(loc, "combat_setup_add_attacker")}
                                    </button>
                                })}
                            </div>
                            {attackers.iter().cloned().map(|s| render_slot_card(s, atk_len)).collect_view()}
                        </div>

                        <div class="flex flex-col gap-3">
                            <div class="flex items-center justify-between gap-2 border-b border-def/40 pb-2">
                                <h3 class="flex items-center gap-2 text-sm font-bold text-def">
                                    <span class="h-2.5 w-2.5 rounded-full bg-def" aria-hidden="true" />
                                    {t(loc, "combat_setup_team_defender")}
                                </h3>
                                {(def_len < MAX_COMBATANTS_PER_TEAM).then(|| view! {
                                    <button
                                        type="button"
                                        class="cursor-pointer rounded-lg border border-edge bg-panel-soft px-2.5 py-1 text-xs font-medium text-ink transition hover:border-accent"
                                        data-testid="combat-setup-add-defender"
                                        on:click=move |_| handle_add_slot(TeamId::Defender)
                                    >
                                        {t(loc, "combat_setup_add_defender")}
                                    </button>
                                })}
                            </div>
                            {defenders.iter().cloned().map(|s| render_slot_card(s, def_len)).collect_view()}
                        </div>
                    </div>

                    <div class="max-w-md">
                        <label class="flex flex-col gap-1">
                            <span class="text-xs font-medium text-muted">
                                {t(loc, "combat_setup_initiator_label")}
                            </span>
                            <select
                                class="w-full rounded-lg border border-edge bg-panel-soft px-3 py-2 text-sm text-ink"
                                data-testid="combat-setup-initiator"
                                prop:value=draft.first_turn_initiator_slot_id.clone().unwrap_or_default()
                                on:change=move |ev| {
                                    let val = event_target_value(&ev);
                                    let mut next = setup_draft.get_untracked();
                                    next.first_turn_initiator_slot_id = if val.is_empty() { None } else { Some(val) };
                                    on_change_draft.run(next);
                                }
                            >
                                <option value="">{t(loc, "combat_setup_initiator_vel")}</option>
                                {attackers.into_iter().map(|s| view! {
                                    <option value=s.id>{s.name}</option>
                                }).collect_view()}
                            </select>
                        </label>
                    </div>
                }
            }}

            <div class="pt-1">
                <button
                    type="button"
                    class="w-full cursor-pointer rounded-lg border border-accent bg-accent px-5 py-2.5 text-sm font-bold text-bg transition hover:brightness-110 sm:w-auto"
                    data-testid="combat-setup-start"
                    on:click=move |_| on_start_combat.run(())
                >
                    {move || t(i18n.get(), "combat_setup_start_btn")}
                </button>
            </div>
        </section>
    }
}
