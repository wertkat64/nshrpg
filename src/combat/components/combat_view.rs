use leptos::html;
use leptos::prelude::*;

use crate::ability_sheet::{
    AbilitySheetData, AbilitySheetSidePanel, ActiveSheetConfig, resolve_sheet_stats,
};
use crate::combat::components::active_effects_bar::ActiveEffectsBar;
use crate::combat::components::header_bar::CombatHeaderBar;
use crate::combat::components::log_panel::CombatLogPanel;
use crate::combat::components::scoreboard::CombatScoreboard;
use crate::combat::components::setup_panel::CombatSetupPanel;
use crate::combat::engine::{CombatAction, CombatLogEntryDraft, derive_combat_snapshot};
use crate::combat::types::{CombatSetupDraft, CombatStateWithUndo};
use crate::i18n::{t, t_args, use_i18n};
use crate::rules::Character;

#[component]
pub fn CombatView(
    combat_state: Signal<CombatStateWithUndo>,
    setup_draft: Signal<CombatSetupDraft>,
    characters: Signal<Vec<Character>>,
    sheet_data: Signal<Option<AbilitySheetData>>,
    sheet_config: Signal<ActiveSheetConfig>,
    on_dispatch: Callback<CombatAction>,
    on_change_setup_draft: Callback<CombatSetupDraft>,
    on_change_sheet_config: Callback<ActiveSheetConfig>,
    on_import_sheet_json: Callback<String>,
    on_clear_sheet: Callback<()>,
) -> impl IntoView {
    let i18n = use_i18n();
    let file_input_ref: NodeRef<html::Input> = NodeRef::new();

    let has_session = Memo::new(move |_| combat_state.get().session.is_some());

    let snapshot_opt = Memo::new(move |_| {
        combat_state
            .get()
            .session
            .as_ref()
            .map(derive_combat_snapshot)
    });

    let active_sheet_name = Memo::new(move |_| {
        let Some(sheet) = sheet_data.get() else {
            return String::new();
        };
        let chars = characters.get();
        let cfg = sheet_config.get();
        let (_, name, _) = resolve_sheet_stats(&sheet, &chars, cfg.profile_character_id.as_deref());
        name
    });

    let is_side_panel_open = Signal::derive(move || {
        let cfg = sheet_config.get();
        sheet_data.get().is_some() && cfg.enabled && cfg.panel_open
    });

    let trigger_file_picker = move || {
        if let Some(input) = file_input_ref.get() {
            input.click();
        }
    };

    let handle_file_change = move |ev: web_sys::Event| {
        #[cfg(target_arch = "wasm32")]
        {
            use wasm_bindgen::JsCast;
            use wasm_bindgen::closure::Closure;

            let Some(target) = ev.target() else { return };
            let Ok(input) = target.dyn_into::<web_sys::HtmlInputElement>() else {
                return;
            };
            let Some(files) = input.files() else { return };
            let Some(file) = files.get(0) else { return };

            let Ok(reader) = web_sys::FileReader::new() else {
                input.set_value("");
                return;
            };
            let reader_clone = reader.clone();
            let on_import = on_import_sheet_json;
            let onload = Closure::<dyn FnMut()>::new(move || {
                if let Ok(val) = reader_clone.result()
                    && let Some(text) = val.as_string()
                {
                    on_import.run(text);
                }
            });
            reader.set_onload(Some(onload.as_ref().unchecked_ref()));
            onload.forget();
            let _ = reader.read_as_text(&file);
            input.set_value("");
        }
        #[cfg(not(target_arch = "wasm32"))]
        let _ = (ev, on_import_sheet_json);
    };

    view! {
        <div class="flex flex-col gap-4" data-testid="combat-view-root">
            <input
                node_ref=file_input_ref
                type="file"
                accept=".json,application/json"
                class="hidden"
                data-testid="ability-sheet-file-input"
                on:change=handle_file_change
            />

            <div
                class=move || {
                    let loaded = sheet_data.get();
                    let cfg = sheet_config.get();
                    if loaded.is_none() || !cfg.enabled {
                        "flex flex-wrap items-center justify-between gap-2 rounded-lg border border-edge/60 bg-panel/60 px-3 py-1.5"
                    } else {
                        "flex flex-wrap items-center justify-between gap-2 rounded-xl border border-edge bg-panel px-3.5 py-2"
                    }
                }
                data-testid="ability-sheet-toolbar"
            >
                {move || {
                    let loaded = sheet_data.get();
                    let cfg = sheet_config.get();
                    let loc = i18n.get();
                    if loaded.is_none() || !cfg.enabled {
                        view! {
                            <div class="flex min-w-0 items-center gap-2 text-xs text-muted">
                                <span>{t(loc, "ability_sheet_toolbar_inactive_hint")}</span>
                            </div>
                            <button
                                type="button"
                                class="cursor-pointer rounded-lg border border-accent bg-accent-soft px-3 py-1.5 text-xs font-semibold text-accent transition hover:bg-accent hover:text-bg"
                                data-testid="ability-sheet-import-btn"
                                on:click=move |_| trigger_file_picker()
                            >
                                {t(loc, "ability_sheet_import_btn")}
                            </button>
                        }
                        .into_any()
                    } else {
                        let profile_name = active_sheet_name.get();
                        let is_open = cfg.panel_open;
                        view! {
                            <div class="flex min-w-0 flex-wrap items-center gap-2 text-xs">
                                <span class="h-2 w-2 rounded-full bg-ok" aria-hidden="true" />
                                <span class="font-semibold text-ink">
                                    {t_args(loc, "ability_sheet_toolbar_active", &[("name", profile_name)])}
                                </span>
                            </div>
                            <div class="flex flex-wrap items-center gap-2">
                                <button
                                    type="button"
                                    class=if is_open {
                                        "cursor-pointer rounded-lg border border-accent bg-accent px-3 py-1 text-xs font-bold text-bg transition hover:brightness-110"
                                    } else {
                                        "cursor-pointer rounded-lg border border-accent bg-accent-soft px-3 py-1 text-xs font-semibold text-accent transition hover:bg-accent hover:text-bg"
                                    }
                                    data-testid="ability-sheet-toggle-btn"
                                    aria-pressed=is_open.to_string()
                                    on:click=move |_| {
                                        let mut next = sheet_config.get_untracked();
                                        next.panel_open = !next.panel_open;
                                        on_change_sheet_config.run(next);
                                    }
                                >
                                    {if is_open {
                                        t(loc, "ability_sheet_hide_panel_btn")
                                    } else {
                                        t(loc, "ability_sheet_show_panel_btn")
                                    }}
                                </button>
                                <button
                                    type="button"
                                    class="cursor-pointer rounded-lg border border-edge bg-panel-soft px-2.5 py-1 text-xs font-medium text-ink transition hover:border-accent hover:text-accent"
                                    data-testid="ability-sheet-replace-btn"
                                    on:click=move |_| trigger_file_picker()
                                >
                                    {t(loc, "ability_sheet_replace_btn")}
                                </button>
                                <button
                                    type="button"
                                    class="cursor-pointer rounded-lg border border-edge bg-panel-soft px-2.5 py-1 text-xs font-medium text-muted transition hover:border-err hover:text-red-300"
                                    data-testid="ability-sheet-deactivate-btn"
                                    on:click=move |_| on_clear_sheet.run(())
                                >
                                    {t(loc, "ability_sheet_deactivate_btn")}
                                </button>
                            </div>
                        }
                        .into_any()
                    }
                }}
            </div>

            <div class=move || {
                if is_side_panel_open.get() {
                    "flex flex-col gap-4 lg:flex-row lg:items-start"
                } else {
                    "flex flex-col gap-4"
                }
            }>
                <div class="flex min-w-0 flex-1 flex-col gap-4">
                    {move || {
                        if !has_session.get() {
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
                        }

                        let Some(snap_init) = snapshot_opt.get_untracked() else {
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
                            <CombatScoreboard
                                combatants=Signal::derive(move || snap_sig.get().combatants)
                                active_turn_combatant_id=Signal::derive(move || snap_sig.get().active_turn_combatant_id)
                                on_end_sustained_cooldown=Callback::new(move |(entry_id, token_id)| {
                                    on_dispatch.run(CombatAction::EndSustainedCooldown { entry_id, token_id });
                                })
                                on_change_int_uses_max=Callback::new(move |(combatant_id, int_tool_uses_max)| {
                                    on_dispatch.run(CombatAction::UpdateCombatantIntUsesMax {
                                        combatant_id,
                                        int_tool_uses_max,
                                    });
                                })
                            />

                            <ActiveEffectsBar
                                effects=Signal::derive(move || snap_sig.get().active_effects)
                                on_end_effect=Callback::new(move |(entry_id, token_id)| {
                                    on_dispatch.run(CombatAction::EndSustainedCooldown { entry_id, token_id });
                                })
                            />

                            <CombatHeaderBar
                                round=round_sig
                                snapshot=snap_sig
                                can_undo=can_undo_sig
                                on_pass_turn=Callback::new(move |_| on_dispatch.run(CombatAction::PassTurn))
                                on_undo=Callback::new(move |_| on_dispatch.run(CombatAction::Undo))
                                on_reset=Callback::new(move |_| on_dispatch.run(CombatAction::ResetToSetup))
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

                {move || {
                    if !is_side_panel_open.get() {
                        return None;
                    }
                    let fallback = sheet_data.get()?;
                    let resolved_sheet = Signal::derive(move || {
                        sheet_data.get().unwrap_or_else(|| fallback.clone())
                    });
                    Some(view! {
                        <div class="w-full shrink-0 lg:w-[440px] xl:w-[520px]">
                            <AbilitySheetSidePanel
                                sheet_data=resolved_sheet
                                config=sheet_config
                                characters=characters
                                on_change_config=on_change_sheet_config
                            />
                        </div>
                    })
                }}
            </div>
        </div>
    }
}
