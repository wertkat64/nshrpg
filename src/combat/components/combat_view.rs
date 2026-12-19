use leptos::prelude::*;

use crate::combat::components::header_bar::CombatHeaderBar;
use crate::combat::components::log_panel::CombatLogPanel;
use crate::combat::components::scoreboard::CombatScoreboard;
use crate::combat::components::setup_panel::CombatSetupPanel;
use crate::combat::engine::{CombatAction, CombatLogEntryDraft, derive_combat_snapshot};
use crate::combat::types::{CombatSetupDraft, CombatStateWithUndo};
use crate::rules::Character;

#[component]
pub fn CombatView(
    combat_state: Signal<CombatStateWithUndo>,
    setup_draft: Signal<CombatSetupDraft>,
    characters: Signal<Vec<Character>>,
    on_dispatch: Callback<CombatAction>,
    on_change_setup_draft: Callback<CombatSetupDraft>,
) -> impl IntoView {
    let snapshot_opt = Memo::new(move |_| {
        combat_state
            .get()
            .session
            .as_ref()
            .map(derive_combat_snapshot)
    });

    view! {
        <div class="flex flex-col gap-4" data-testid="combat-view-root">
            {move || {
                let st = combat_state.get();
                let Some(_session) = st.session else {
                    return view! {
                        <CombatSetupPanel
                            setup_draft=setup_draft
                            characters=characters
                            on_change_draft=on_change_setup_draft
                            on_start_combat=Callback::new(move |_| {
                                on_dispatch.run(CombatAction::StartCombat {
                                    setup: setup_draft.get_untracked(),
                                });
                            })
                        />
                    }
                    .into_any();
                };

                let Some(snap_init) = snapshot_opt.get() else {
                    return view! { <div /> }.into_any();
                };
                let snap_fallback = snap_init.clone();
                let snap_sig = Signal::derive(move || {
                    snapshot_opt
                        .get()
                        .unwrap_or_else(|| snap_fallback.clone())
                });
                let round_sig = Signal::derive(move || {
                    combat_state
                        .get()
                        .session
                        .map(|s| s.round)
                        .unwrap_or(1)
                });
                let entries_sig = Signal::derive(move || {
                    combat_state
                        .get()
                        .session
                        .map(|s| s.entries)
                        .unwrap_or_default()
                });
                let can_undo_sig = Signal::derive(move || !combat_state.get().undo_stack.is_empty());

                view! {
                    <CombatHeaderBar
                        round=round_sig
                        snapshot=snap_sig
                        can_undo=can_undo_sig
                        on_pass_turn=Callback::new(move |_| on_dispatch.run(CombatAction::PassTurn))
                        on_undo=Callback::new(move |_| on_dispatch.run(CombatAction::Undo))
                        on_reset=Callback::new(move |_| on_dispatch.run(CombatAction::ResetToSetup))
                    />

                    <CombatScoreboard
                        combatants=Signal::derive(move || snap_sig.get().combatants)
                        active_turn_combatant_id=Signal::derive(move || snap_sig.get().active_turn_combatant_id)
                        on_end_sustained_cooldown=Callback::new(move |(entry_id, token_id)| {
                            on_dispatch.run(CombatAction::EndSustainedCooldown { entry_id, token_id });
                        })
                    />

                    <CombatLogPanel
                        current_round=round_sig
                        entries=entries_sig
                        snapshot=snap_sig
                        on_add_entry=Callback::new(move |entry: CombatLogEntryDraft| {
                            on_dispatch.run(CombatAction::AddLogEntry { entry });
                        })
                        on_update_entry=Callback::new(move |(entry_id, entry): (String, CombatLogEntryDraft)| {
                            on_dispatch.run(CombatAction::UpdateLogEntry { entry_id, entry });
                        })
                        on_delete_entry=Callback::new(move |entry_id: String| {
                            on_dispatch.run(CombatAction::DeleteLogEntry { entry_id });
                        })
                        on_reorder_entry=Callback::new(move |(entry_id, target_round, target_index_in_round)| {
                            on_dispatch.run(CombatAction::ReorderLogEntry {
                                entry_id,
                                target_round,
                                target_index_in_round,
                            });
                        })
                    />
                }
                .into_any()
            }}
        </div>
    }
}
