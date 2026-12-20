use std::collections::{HashMap, HashSet};
use leptos::html;
use leptos::prelude::*;

use crate::ability_sheet::constants::ALL_TABS_FILTER_ID;
use crate::ability_sheet::template::{
    filter_abilities, matches_search_query, render_all_abilities, render_quick_header_lines,
    resolve_sheet_stats, tokenize_search_query,
};
use crate::ability_sheet::types::{AbilitySheetData, ActiveSheetConfig};
use crate::i18n::{t, t_args, use_i18n};
use crate::rules::Character;

#[cfg(target_arch = "wasm32")]
fn fallback_exec_command_copy(text: &str) -> bool {
    use wasm_bindgen::{JsCast, JsValue};

    let Some(doc) = web_sys::window().and_then(|w| w.document()) else {
        return false;
    };
    let Some(body) = doc.body() else {
        return false;
    };
    let Ok(el) = doc.create_element("textarea") else {
        return false;
    };
    let Ok(textarea) = el.dyn_into::<web_sys::HtmlTextAreaElement>() else {
        return false;
    };
    textarea.set_value(text);
    let _ = textarea.set_attribute("readonly", "");
    let _ = textarea.set_attribute(
        "style",
        "position:fixed;left:-9999px;top:0;opacity:0;pointer-events:none;",
    );
    if body.append_child(&textarea).is_err() {
        return false;
    }
    let _ = textarea.focus();
    textarea.select();
    let copied = js_sys::Reflect::get(&doc, &JsValue::from_str("execCommand"))
        .ok()
        .and_then(|v| v.dyn_into::<js_sys::Function>().ok())
        .and_then(|f| f.call1(&doc, &JsValue::from_str("copy")).ok())
        .and_then(|res| res.as_bool())
        .unwrap_or(false);
    let _ = body.remove_child(&textarea);
    copied
}

#[cfg(target_arch = "wasm32")]
fn copy_macro_to_clipboard(text: String, on_done: impl FnOnce(bool) + 'static) {
    wasm_bindgen_futures::spawn_local(async move {
        let clipboard_ok = async {
            let window = web_sys::window()?;
            let clipboard = window.navigator().clipboard();
            let promise = clipboard.write_text(&text);
            wasm_bindgen_futures::JsFuture::from(promise).await.ok()?;
            Some(())
        }
        .await
        .is_some();
        let ok = if clipboard_ok {
            true
        } else {
            fallback_exec_command_copy(&text)
        };
        on_done(ok);
    });
}

#[cfg(not(target_arch = "wasm32"))]
fn copy_macro_to_clipboard(_text: String, on_done: impl FnOnce(bool) + 'static) {
    on_done(true);
}

#[component]
pub fn AbilitySheetSidePanel(
    sheet_data: Signal<AbilitySheetData>,
    config: Signal<ActiveSheetConfig>,
    characters: Signal<Vec<Character>>,
    on_change_config: Callback<ActiveSheetConfig>,
) -> impl IntoView {
    let i18n = use_i18n();

    let search_query = RwSignal::new(String::new());
    let active_tab = RwSignal::new(ALL_TABS_FILTER_ID.to_string());
    let last_copied_line_id: RwSignal<Option<String>> = RwSignal::new(None);
    let copy_failed_line_id: RwSignal<Option<String>> = RwSignal::new(None);
    let expanded_notes_ids: RwSignal<HashSet<String>> = RwSignal::new(HashSet::new());
    let show_quick_header = RwSignal::new(true);
    let search_input_ref: NodeRef<html::Input> = NodeRef::new();

    let resolved_profile = Memo::new(move |_| {
        let sheet = sheet_data.get();
        let chars = characters.get();
        let cfg = config.get();
        resolve_sheet_stats(&sheet, &chars, cfg.profile_character_id.as_deref())
    });

    let quick_lines = Memo::new(move |_| {
        let sheet = sheet_data.get();
        let (stats, _, _) = resolved_profile.get();
        render_quick_header_lines(&sheet, stats)
    });

    let all_rendered = Memo::new(move |_| {
        let sheet = sheet_data.get();
        let (stats, _, _) = resolved_profile.get();
        render_all_abilities(&sheet, stats)
    });

    let tab_counts = Memo::new(move |_| {
        let all = all_rendered.get();
        let terms = tokenize_search_query(&search_query.get());
        let mut counts: HashMap<String, usize> = HashMap::new();
        let mut total = 0usize;
        for block in &all {
            if matches_search_query(block, &terms) {
                total += 1;
                *counts.entry(block.tab_id.clone()).or_insert(0) += 1;
            }
        }
        (total, counts)
    });

    let trigger_copy = move |line_id: String, text: String| {
        let id_ok = line_id.clone();
        copy_failed_line_id.set(None);
        last_copied_line_id.set(Some(line_id));
        copy_macro_to_clipboard(text, move |ok| {
            if !ok {
                copy_failed_line_id.set(Some(id_ok));
            }
        });
    };

    let toggle_notes = move |block_id: String| {
        expanded_notes_ids.update(|set| {
            if set.contains(&block_id) {
                set.remove(&block_id);
            } else {
                set.insert(block_id);
            }
        });
    };

    let handle_search_keydown = move |ev: web_sys::KeyboardEvent| match ev.key().as_str() {
        "Escape" => {
            if !search_query.get_untracked().is_empty() {
                ev.prevent_default();
                search_query.set(String::new());
            }
        }
        "Enter" => {
            let q = search_query.get_untracked();
            if q.trim().is_empty() {
                return;
            }
            let all = all_rendered.get_untracked();
            let tab = active_tab.get_untracked();
            let (filtered, _) = filter_abilities(&all, &q, &tab);
            if let Some(first_line) = filtered.first().and_then(|b| b.lines.first()) {
                ev.prevent_default();
                trigger_copy(first_line.id.clone(), first_line.text.clone());
            }
        }
        _ => {}
    };

    view! {
        <aside
            class="flex flex-col rounded-xl border border-edge bg-panel lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)]"
            data-testid="ability-sheet-panel"
            aria-label=move || t(i18n.get(), "ability_sheet_panel_aria")
        >
            // Sticky Header + Search + Tab bar
            <div class="flex shrink-0 flex-col gap-2.5 border-b border-edge p-3.5">
                <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="flex min-w-0 items-center gap-2">
                        <h2 class="truncate text-xs font-bold uppercase tracking-widest text-accent">
                            {move || {
                                let (_, name, _) = resolved_profile.get();
                                t_args(i18n.get(), "ability_sheet_title", &[("name", name)])
                            }}
                        </h2>
                        <span
                            class="shrink-0 rounded-full border border-edge bg-panel-soft px-2 py-0.5 text-[10px] font-medium text-muted"
                            data-testid="ability-sheet-stats-source"
                        >
                            {move || {
                                let (_, _, is_linked) = resolved_profile.get();
                                if is_linked {
                                    t(i18n.get(), "ability_sheet_stats_linked")
                                } else {
                                    t(i18n.get(), "ability_sheet_stats_preset")
                                }
                            }}
                        </span>
                    </div>

                    <div class="flex items-center gap-1.5">
                        <button
                            type="button"
                            class="cursor-pointer rounded-md border border-edge bg-panel-soft px-2 py-1 text-[11px] font-medium text-muted transition hover:border-accent hover:text-ink"
                            data-testid="ability-sheet-hide-btn"
                            on:click=move |_| {
                                let mut next = config.get_untracked();
                                next.panel_open = false;
                                on_change_config.run(next);
                            }
                        >
                            {move || t(i18n.get(), "ability_sheet_hide_btn")}
                        </button>
                    </div>
                </div>

                // Optional single-profile link selector as 1-click badges when multiple saved characters exist
                {move || {
                    let chars = characters.get();
                    if chars.len() <= 1 {
                        return None;
                    }
                    let loc = i18n.get();
                    let cur_id = config.get().profile_character_id;
                    let is_auto = cur_id.is_none();
                    Some(view! {
                        <div class="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span class="shrink-0 font-medium text-muted">
                                {t(loc, "ability_sheet_profile_label")}
                            </span>
                            <div
                                class="flex flex-wrap items-center gap-1"
                                role="group"
                                data-testid="ability-sheet-profile-select"
                            >
                                <button
                                    type="button"
                                    class=if is_auto {
                                        "cursor-pointer rounded-full border border-accent bg-accent-soft px-2 py-0.5 text-[11px] font-bold text-ink"
                                    } else {
                                        "cursor-pointer rounded-full border border-edge bg-panel-soft px-2 py-0.5 text-[11px] text-muted hover:border-accent hover:text-ink"
                                    }
                                    aria-pressed=is_auto.to_string()
                                    on:click=move |_| {
                                        let mut next = config.get_untracked();
                                        next.profile_character_id = None;
                                        on_change_config.run(next);
                                    }
                                >
                                    {t_args(
                                        loc,
                                        "ability_sheet_profile_auto",
                                        &[("name", sheet_data.get().profile_name)],
                                    )}
                                </button>
                                {chars
                                    .into_iter()
                                    .map(|c| {
                                        let is_sel = cur_id.as_deref() == Some(c.id.as_str());
                                        let cid = c.id.clone();
                                        view! {
                                            <button
                                                type="button"
                                                class=if is_sel {
                                                    "cursor-pointer rounded-full border border-accent bg-accent px-2 py-0.5 text-[11px] font-bold text-bg"
                                                } else {
                                                    "cursor-pointer rounded-full border border-edge bg-panel-soft px-2 py-0.5 text-[11px] text-muted hover:border-accent hover:text-ink"
                                                }
                                                aria-pressed=is_sel.to_string()
                                                on:click=move |_| {
                                                    let mut next = config.get_untracked();
                                                    next.profile_character_id = Some(cid.clone());
                                                    on_change_config.run(next);
                                                }
                                            >
                                                {c.profile.name}
                                            </button>
                                        }
                                    })
                                    .collect_view()}
                            </div>
                        </div>
                    })
                }}

                // Search input (primary fast interaction)
                <div class="relative flex items-center">
                    <input
                        node_ref=search_input_ref
                        type="search"
                        class="w-full rounded-lg border border-edge bg-panel-soft py-2 pl-3 pr-16 text-sm text-ink placeholder:text-muted/60 focus:border-accent"
                        data-testid="ability-sheet-search"
                        placeholder=move || t(i18n.get(), "ability_sheet_search_placeholder")
                        aria-label=move || t(i18n.get(), "ability_sheet_search_aria")
                        prop:value=move || search_query.get()
                        on:input=move |ev| search_query.set(event_target_value(&ev))
                        on:keydown=handle_search_keydown
                    />
                    <div class="absolute right-2 flex items-center gap-1.5">
                        <span
                            class="text-[11px] font-semibold tabular-nums text-muted"
                            data-testid="ability-sheet-count"
                        >
                            {move || {
                                let (total, _) = tab_counts.get();
                                format!("{}/{}", total, sheet_data.get().abilities.len())
                            }}
                        </span>
                        <Show when=move || !search_query.get().is_empty()>
                            <button
                                type="button"
                                class="cursor-pointer rounded bg-panel px-1.5 py-0.5 text-xs font-bold text-muted hover:text-ink"
                                data-testid="ability-sheet-search-clear"
                                aria-label=move || t(i18n.get(), "ability_sheet_search_clear_aria")
                                on:click=move |_| {
                                    search_query.set(String::new());
                                    if let Some(el) = search_input_ref.get() {
                                        let _ = el.focus();
                                    }
                                }
                            >
                                "×"
                            </button>
                        </Show>
                    </div>
                </div>

                // Category tabs matching the Excel sheets + All
                <div
                    class="flex flex-wrap gap-1"
                    role="tablist"
                    aria-label=move || t(i18n.get(), "ability_sheet_tabs_aria")
                >
                    {move || {
                        let (total_hits, counts) = tab_counts.get();
                        let cur_tab = active_tab.get();
                        let loc = i18n.get();
                        let all_active = cur_tab == ALL_TABS_FILTER_ID;
                        let all_cls = if all_active {
                            "cursor-pointer rounded-md border border-accent bg-accent px-2 py-1 text-[11px] font-bold text-bg"
                        } else {
                            "cursor-pointer rounded-md border border-edge bg-panel-soft px-2 py-1 text-[11px] font-medium text-muted transition hover:border-accent hover:text-ink"
                        };

                        view! {
                            <button
                                type="button"
                                role="tab"
                                aria-selected=all_active.to_string()
                                class=all_cls
                                data-testid="ability-sheet-tab-all"
                                on:click=move |_| active_tab.set(ALL_TABS_FILTER_ID.to_string())
                            >
                                {format!("{} ({total_hits})", t(loc, "ability_sheet_tab_all"))}
                            </button>
                            {sheet_data.get().tabs.into_iter().map(|tab| {
                                let tid_click = tab.id.clone();
                                let test_id = format!("ability-sheet-tab-{}", tab.id);
                                let is_active = cur_tab == tab.id;
                                let cnt = counts.get(&tab.id).copied().unwrap_or(0);
                                let cls = if is_active {
                                    "cursor-pointer rounded-md border border-accent bg-accent px-2 py-1 text-[11px] font-bold text-bg"
                                } else if cnt == 0 && !search_query.get().trim().is_empty() {
                                    "cursor-pointer rounded-md border border-edge/60 bg-panel-soft/40 px-2 py-1 text-[11px] text-muted/50 transition hover:border-accent hover:text-ink"
                                } else {
                                    "cursor-pointer rounded-md border border-edge bg-panel-soft px-2 py-1 text-[11px] font-medium text-muted transition hover:border-accent hover:text-ink"
                                };
                                view! {
                                    <button
                                        type="button"
                                        role="tab"
                                        aria-selected=is_active.to_string()
                                        class=cls
                                        data-testid=test_id
                                        on:click=move |_| active_tab.set(tid_click.clone())
                                    >
                                        {format!("{} ({cnt})", tab.label)}
                                    </button>
                                }
                            }).collect_view()}
                        }
                    }}
                </div>
            </div>

            // Scrollable Body: Quick Header + Ability Cards
            <div class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3.5">
                // Quick-copy Equipment & Combat Stats header (shown only if sheet defines quick header lines)
                <Show when=move || !quick_lines.get().is_empty()>
                <div class="rounded-lg border border-edge bg-panel-soft/60 p-2.5">
                    <button
                        type="button"
                        class="flex w-full cursor-pointer items-center justify-between text-left text-[11px] font-bold uppercase tracking-wider text-muted hover:text-ink"
                        data-testid="ability-sheet-quick-header-toggle"
                        aria-expanded=move || show_quick_header.get().to_string()
                        on:click=move |_| show_quick_header.update(|v| *v = !*v)
                    >
                        <span>{move || t(i18n.get(), "ability_sheet_quick_stats_heading")}</span>
                        <span aria-hidden="true">
                            {move || if show_quick_header.get() { "▾" } else { "▸" }}
                        </span>
                    </button>

                    <Show when=move || show_quick_header.get()>
                        <div class="mt-2 flex flex-col gap-1.5">
                            {move || {
                                let loc = i18n.get();
                                let last_id = last_copied_line_id.get();
                                let fail_id = copy_failed_line_id.get();
                                quick_lines
                                    .get()
                                    .into_iter()
                                    .map(|ql| {
                                        let is_copied = last_id.as_deref() == Some(ql.id.as_str());
                                        let is_failed = fail_id.as_deref() == Some(ql.id.as_str());
                                        let copy_tid = format!("ability-sheet-quick-copy-{}", ql.id);
                                        let text_tid = format!("ability-sheet-line-text-{}", ql.id);
                                        let id_click = ql.id.clone();
                                        let txt_click = ql.text.clone();
                                        let id_btn = ql.id.clone();
                                        let txt_btn = ql.text.clone();

                                        let row_cls = if is_copied && !is_failed {
                                            "flex items-center justify-between gap-2 rounded-md border border-ok/60 bg-ok/10 px-2 py-1.5 transition"
                                        } else {
                                            "flex items-center justify-between gap-2 rounded-md border border-edge bg-panel px-2 py-1.5 transition hover:border-accent/60"
                                        };
                                        let btn_cls = if is_failed {
                                            "shrink-0 cursor-pointer rounded border border-warn bg-warn/20 px-2 py-0.5 text-[11px] font-semibold text-warn"
                                        } else if is_copied {
                                            "shrink-0 cursor-pointer rounded border border-ok bg-ok/20 px-2 py-0.5 text-[11px] font-bold text-ok"
                                        } else {
                                            "shrink-0 cursor-pointer rounded border border-accent/60 bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent transition hover:bg-accent hover:text-bg"
                                        };
                                        let btn_label = if is_failed {
                                            t(loc, "ability_sheet_copy_failed")
                                        } else if is_copied {
                                            t(loc, "ability_sheet_copied_btn")
                                        } else {
                                            t(loc, "ability_sheet_copy_btn")
                                        };

                                        view! {
                                            <div class=row_cls>
                                                <button
                                                    type="button"
                                                    class="min-w-0 flex-1 cursor-pointer text-left font-mono text-xs leading-snug text-ink"
                                                    data-testid=text_tid
                                                    title=t(loc, "ability_sheet_click_to_copy_hint")
                                                    on:click=move |_| trigger_copy(id_click.clone(), txt_click.clone())
                                                >
                                                    {ql.text}
                                                </button>
                                                <button
                                                    type="button"
                                                    class=btn_cls
                                                    data-testid=copy_tid
                                                    on:click=move |_| trigger_copy(id_btn.clone(), txt_btn.clone())
                                                >
                                                    {btn_label}
                                                </button>
                                            </div>
                                        }
                                    })
                                    .collect_view()
                            }}
                        </div>
                    </Show>
                </div>
                </Show>

                // Filtered ability cards
                {move || {
                    let all = all_rendered.get();
                    let q = search_query.get();
                    let tab = active_tab.get();
                    let loc = i18n.get();
                    let last_id = last_copied_line_id.get();
                    let fail_id = copy_failed_line_id.get();
                    let expanded = expanded_notes_ids.get();
                    let (filtered, fell_back_to_all) = filter_abilities(&all, &q, &tab);

                    if filtered.is_empty() {
                        return view! {
                            <div
                                class="rounded-lg border border-edge bg-panel-soft/40 p-6 text-center text-xs text-muted"
                                data-testid="ability-sheet-empty"
                            >
                                {t(loc, "ability_sheet_empty_search")}
                            </div>
                        }
                        .into_any();
                    }

                    let show_tab_badge = tab == ALL_TABS_FILTER_ID || fell_back_to_all;
                    let cards = filtered
                        .into_iter()
                        .map(|block| {
                            let block_id = block.id.clone();
                            let card_tid = format!("ability-sheet-card-{block_id}");
                            let notes_tid = format!("ability-sheet-notes-toggle-{block_id}");
                            let has_notes = !block.notes.is_empty();
                            let is_notes_open = expanded.contains(&block_id);
                            let id_for_notes = block_id.clone();
                            let notes_list = block.notes.clone();
                            let mut unique_cds: Vec<String> = Vec::new();
                            for ln in &block.lines {
                                if !ln.cd.is_empty() && !unique_cds.contains(&ln.cd) {
                                    unique_cds.push(ln.cd.clone());
                                }
                            }
                            let mut extra_counter = 0usize;

                            view! {
                                <article
                                    class="flex flex-col gap-2 rounded-xl border border-edge bg-panel-soft/50 p-3"
                                    data-testid=card_tid
                                >
                                    <div class="flex flex-wrap items-start justify-between gap-2">
                                        <div class="min-w-0 flex-1">
                                            <h3 class="text-sm font-bold leading-tight text-ink">
                                                {block.title.clone()}
                                            </h3>
                                            <div class="mt-1 flex flex-wrap items-center gap-1 text-[10px]">
                                                {show_tab_badge.then(|| view! {
                                                    <span class="rounded bg-accent-soft px-1.5 py-0.5 font-semibold text-accent">
                                                        {block.tab_label.clone()}
                                                    </span>
                                                })}
                                                <span class="rounded border border-edge bg-panel px-1.5 py-0.5 font-medium text-muted">
                                                    {block.section.clone()}
                                                </span>
                                                {(!block.rank.is_empty()).then(|| view! {
                                                    <span class="rounded border border-edge bg-panel px-1.5 py-0.5 font-bold text-ink">
                                                        {format!("R.{}", block.rank)}
                                                    </span>
                                                })}
                                                {(!block.sm.is_empty()).then(|| view! {
                                                    <span class="rounded border border-edge bg-panel px-1.5 py-0.5 font-medium text-sky-300">
                                                        {block.sm.clone()}
                                                    </span>
                                                })}
                                                {(!block.classification.is_empty() && block.classification != "-").then(|| view! {
                                                    <span class="rounded border border-edge bg-panel px-1.5 py-0.5 text-muted">
                                                        {block.classification.clone()}
                                                    </span>
                                                })}
                                            </div>
                                        </div>

                                        {has_notes.then(|| view! {
                                            <button
                                                type="button"
                                                class="shrink-0 cursor-pointer rounded-md border border-edge bg-panel px-2 py-0.5 text-[11px] font-medium text-muted transition hover:border-accent hover:text-ink"
                                                data-testid=notes_tid
                                                aria-expanded=is_notes_open.to_string()
                                                on:click=move |_| toggle_notes(id_for_notes.clone())
                                            >
                                                {if is_notes_open {
                                                    t(loc, "ability_sheet_notes_hide")
                                                } else {
                                                    t(loc, "ability_sheet_notes_show")
                                                }}
                                            </button>
                                        })}
                                    </div>

                                    {is_notes_open.then(|| view! {
                                        <div class="flex flex-col gap-1 rounded-lg border border-edge/80 bg-panel px-2.5 py-2 text-[11px] leading-relaxed text-muted">
                                            {notes_list
                                                .into_iter()
                                                .map(|note| view! { <p class="whitespace-pre-wrap">{note}</p> })
                                                .collect_view()}
                                        </div>
                                    })}

                                    <div class="flex flex-col gap-1.5">
                                        {block.lines.iter().map(|ln| {
                                            if ln.is_primary {
                                                extra_counter = 0;
                                            } else {
                                                extra_counter += 1;
                                            }
                                            let cur_extra_idx = extra_counter;
                                            let is_copied = last_id.as_deref() == Some(ln.id.as_str());
                                            let is_failed = fail_id.as_deref() == Some(ln.id.as_str());
                                            let copy_tid = format!("ability-sheet-copy-{}", ln.id);
                                            let text_tid = format!("ability-sheet-line-text-{}", ln.id);
                                            let id_row = ln.id.clone();
                                            let txt_row = ln.text.clone();
                                            let id_btn = ln.id.clone();
                                            let txt_btn = ln.text.clone();

                                            let row_cls = if is_copied && !is_failed {
                                                if ln.is_primary {
                                                    "flex items-start justify-between gap-2 rounded-lg border border-ok/70 bg-ok/10 px-2.5 py-2 transition"
                                                } else {
                                                    "ml-2.5 flex items-start justify-between gap-2 rounded-lg border border-ok/70 border-l-2 border-l-ok bg-ok/10 px-2.5 py-1.5 transition"
                                                }
                                            } else if ln.is_primary {
                                                "flex items-start justify-between gap-2 rounded-lg border border-edge bg-panel px-2.5 py-2 transition hover:border-accent/70"
                                            } else {
                                                "ml-2.5 flex items-start justify-between gap-2 rounded-lg border border-edge/70 border-l-2 border-l-accent/50 bg-panel/70 px-2.5 py-1.5 transition hover:border-accent/60"
                                            };

                                            let btn_cls = if is_failed {
                                                "shrink-0 cursor-pointer rounded-md border border-warn bg-warn/20 px-2 py-1 text-[11px] font-semibold text-warn"
                                            } else if is_copied {
                                                "shrink-0 cursor-pointer rounded-md border border-ok bg-ok/20 px-2 py-1 text-[11px] font-bold text-ok"
                                            } else if ln.is_primary {
                                                "shrink-0 cursor-pointer rounded-md border border-accent bg-accent px-2 py-1 text-[11px] font-bold text-bg transition hover:brightness-110"
                                            } else {
                                                "shrink-0 cursor-pointer rounded-md border border-edge bg-panel-soft px-2 py-1 text-[11px] font-semibold text-ink transition hover:border-accent hover:text-accent"
                                            };

                                            let btn_label = if is_failed {
                                                t(loc, "ability_sheet_copy_failed")
                                            } else if is_copied {
                                                t(loc, "ability_sheet_copied_btn")
                                            } else {
                                                t(loc, "ability_sheet_copy_btn")
                                            };

                                            let cd_text = ln.cd.clone();
                                            let is_primary = ln.is_primary;

                                            view! {
                                                <div class=row_cls>
                                                    <div class="min-w-0 flex-1">
                                                        <button
                                                            type="button"
                                                            class="w-full cursor-pointer break-words text-left font-mono text-xs leading-snug text-ink"
                                                            data-testid=text_tid
                                                            title=t(loc, "ability_sheet_click_to_copy_hint")
                                                            on:click=move |_| trigger_copy(id_row.clone(), txt_row.clone())
                                                        >
                                                            {(!is_primary).then(|| view! {
                                                                <span class="mr-1.5 inline-block rounded bg-panel-soft px-1 py-0.2 font-sans text-[10px] font-semibold text-muted">
                                                                    {format!("+{cur_extra_idx}")}
                                                                </span>
                                                            })}
                                                            {ln.text.clone()}
                                                        </button>
                                                        {(!cd_text.is_empty()).then(|| {
                                                            let inline_cd_id = format!("{}-cd-inline", ln.id);
                                                            let inline_cd_copy = cd_text.clone();
                                                            view! {
                                                                <div class="mt-1 flex flex-wrap gap-1">
                                                                    <button
                                                                        type="button"
                                                                        class="cursor-pointer rounded bg-warn/15 px-1.5 py-0.5 text-[10px] font-semibold text-warn transition hover:bg-warn/25"
                                                                        title=t(loc, "ability_sheet_click_to_copy_hint")
                                                                        on:click=move |_| trigger_copy(inline_cd_id.clone(), inline_cd_copy.clone())
                                                                    >
                                                                        {format!("CD {cd_text}")}
                                                                    </button>
                                                                </div>
                                                            }
                                                        })}
                                                    </div>

                                                    <button
                                                        type="button"
                                                        class=btn_cls
                                                        data-testid=copy_tid
                                                        on:click=move |_| trigger_copy(id_btn.clone(), txt_btn.clone())
                                                    >
                                                        {btn_label}
                                                    </button>
                                                </div>
                                            }
                                        }).collect_view()}

                                        // Copyable CD bubble(s) at the end of the ability card (exact Excel text)
                                        {unique_cds.into_iter().enumerate().map(|(cd_idx, cd_val)| {
                                            let cd_line_id = format!("{block_id}-cd-{cd_idx}");
                                            let is_copied = last_id.as_deref() == Some(cd_line_id.as_str());
                                            let is_failed = fail_id.as_deref() == Some(cd_line_id.as_str());
                                            let copy_tid = format!("ability-sheet-cd-copy-{block_id}-{cd_idx}");
                                            let text_tid = format!("ability-sheet-cd-text-{block_id}-{cd_idx}");
                                            let id_row = cd_line_id.clone();
                                            let txt_row = cd_val.clone();
                                            let id_btn = cd_line_id;
                                            let txt_btn = cd_val.clone();

                                            let row_cls = if is_copied && !is_failed {
                                                "ml-2.5 flex items-center justify-between gap-2 rounded-lg border border-ok/70 border-l-2 border-l-ok bg-ok/10 px-2.5 py-1.5 transition"
                                            } else {
                                                "ml-2.5 flex items-center justify-between gap-2 rounded-lg border border-warn/40 border-l-2 border-l-warn bg-warn/5 px-2.5 py-1.5 transition hover:border-warn/80"
                                            };

                                            let btn_cls = if is_failed {
                                                "shrink-0 cursor-pointer rounded-md border border-warn bg-warn/20 px-2 py-1 text-[11px] font-semibold text-warn"
                                            } else if is_copied {
                                                "shrink-0 cursor-pointer rounded-md border border-ok bg-ok/20 px-2 py-1 text-[11px] font-bold text-ok"
                                            } else {
                                                "shrink-0 cursor-pointer rounded-md border border-warn/60 bg-warn/15 px-2 py-1 text-[11px] font-semibold text-warn transition hover:bg-warn hover:text-bg"
                                            };

                                            let btn_label = if is_failed {
                                                t(loc, "ability_sheet_copy_failed")
                                            } else if is_copied {
                                                t(loc, "ability_sheet_copied_btn")
                                            } else {
                                                t(loc, "ability_sheet_copy_btn")
                                            };

                                            view! {
                                                <div class=row_cls>
                                                    <button
                                                        type="button"
                                                        class="min-w-0 flex-1 cursor-pointer break-words text-left font-mono text-xs leading-snug text-ink"
                                                        data-testid=text_tid
                                                        title=t(loc, "ability_sheet_click_to_copy_hint")
                                                        on:click=move |_| trigger_copy(id_row.clone(), txt_row.clone())
                                                    >
                                                        <span class="mr-1.5 inline-block rounded bg-warn/20 px-1 py-0.2 font-sans text-[10px] font-bold text-warn">
                                                            "CD"
                                                        </span>
                                                        {cd_val}
                                                    </button>
                                                    <button
                                                        type="button"
                                                        class=btn_cls
                                                        data-testid=copy_tid
                                                        on:click=move |_| trigger_copy(id_btn.clone(), txt_btn.clone())
                                                    >
                                                        {btn_label}
                                                    </button>
                                                </div>
                                            }
                                        }).collect_view()}
                                    </div>
                                </article>
                            }
                        })
                        .collect_view();

                    view! {
                        {fell_back_to_all.then(|| view! {
                            <div
                                class="rounded-lg border border-accent/40 bg-accent-soft px-2.5 py-1.5 text-[11px] text-accent"
                                data-testid="ability-sheet-cross-tab-hint"
                            >
                                {t(loc, "ability_sheet_cross_tab_fallback")}
                            </div>
                        })}
                        <div class="flex flex-col gap-2.5">
                            {cards}
                        </div>
                    }
                    .into_any()
                }}
            </div>
        </aside>
    }
}
