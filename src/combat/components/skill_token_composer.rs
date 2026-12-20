use std::sync::Arc;
use leptos::html;
use leptos::prelude::*;

use crate::catalog::requirements::normalize_search_text;
use crate::catalog::types::CatalogIndex;
use crate::combat::constants::{
    COOLDOWN_PRESET_KEYS, DURATION_QUICK_PRESETS, MAX_EFFECT_DURATION_VALUE,
    MIN_SKILL_SUGGESTION_QUERY_CHARS, cooldown_preset,
};
use crate::combat::engine::{
    InferredSkillDefaults, SkillSuggestion, SkillSuggestionSource, clean_skill_query,
    extract_catalog_duration_specs, format_cooldown_spec_short, format_duration_spec_short,
    search_skill_suggestions, spec_to_preset_key,
};
use crate::combat::types::{
    CombatLogToken, CombatTokenKind, CooldownKind, CooldownPresetKey, DerivedCombatantState,
    DurationKind, DurationSpec,
};
use crate::i18n::{AppLocale, t, t_args, use_i18n};
use crate::rules::CharacterTechnique;
use crate::time_util::generate_id;

fn lookup_token_duration_options(
    skill_key: &str,
    combatant: &DerivedCombatantState,
    catalog_index: Option<&CatalogIndex>,
) -> Vec<DurationSpec> {
    if let Some(tech) = catalog_index.and_then(|idx| idx.by_id.get(skill_key)) {
        return extract_catalog_duration_specs(&tech.description);
    }
    if let Some(custom_id) = skill_key.strip_prefix("sheet-") {
        for tech in &combatant.roster.sheet_techniques {
            if let CharacterTechnique::Custom(c) = tech
                && c.id == custom_id
            {
                return extract_catalog_duration_specs(&c.description);
            }
        }
    }
    Vec::new()
}

pub fn create_ui_token_id() -> String {
    generate_id("tok")
}

pub fn defaults_to_token(defaults: &InferredSkillDefaults) -> CombatLogToken {
    CombatLogToken {
        id: create_ui_token_id(),
        skill_key: defaults.skill_key.clone(),
        label: defaults.skill_name.clone(),
        kind: defaults.token_kind,
        ch_cost: defaults.ch_cost,
        has_ch_cost: defaults.has_ch_cost,
        cooldown_spec: cooldown_preset(defaults.cooldown_preset_key),
        duration_spec: defaults.duration_spec,
        ended_at_round: None,
        consumes_action: defaults.consumes_action,
        consumes_nca: defaults.consumes_nca,
        is_anticipation: defaults.is_anticipation,
        consumes_int_tool: defaults.consumes_int_tool,
        is_flee_action: defaults.is_flee_action,
    }
}

pub fn create_custom_token(raw_text: &str) -> CombatLogToken {
    let cleaned = raw_text
        .trim_start_matches(|c: char| c.is_whitespace() || c == '*' || c == '+')
        .trim()
        .to_string();
    let skill_key = cleaned
        .to_lowercase()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    CombatLogToken {
        id: create_ui_token_id(),
        skill_key,
        label: cleaned,
        kind: CombatTokenKind::Custom,
        ch_cost: 0,
        has_ch_cost: false,
        cooldown_spec: cooldown_preset(CooldownPresetKey::None),
        duration_spec: DurationSpec::default(),
        ended_at_round: None,
        consumes_action: true,
        consumes_nca: false,
        is_anticipation: false,
        consumes_int_tool: false,
        is_flee_action: false,
    }
}

fn source_label(locale: AppLocale, source: SkillSuggestionSource) -> String {
    match source {
        SkillSuggestionSource::Sheet => t(locale, "combat_source_sheet"),
        SkillSuggestionSource::Essential => t(locale, "combat_source_essential"),
        SkillSuggestionSource::Tool => t(locale, "combat_source_tool"),
        SkillSuggestionSource::Glossary => t(locale, "combat_source_glossary"),
    }
}

fn preset_short_label(key: CooldownPresetKey) -> String {
    if key == CooldownPresetKey::None {
        "—".to_string()
    } else {
        format_cooldown_spec_short(cooldown_preset(key))
    }
}

pub fn token_chip_classes(kind: CombatTokenKind) -> &'static str {
    match kind {
        CombatTokenKind::Skill => "relative inline-flex items-center gap-1 rounded-md border border-accent/50 bg-accent-soft px-2 py-0.5 text-xs font-medium text-ink",
        CombatTokenKind::Passive => "relative inline-flex items-center gap-1 rounded-md border border-purple-400/50 bg-purple-500/20 px-2 py-0.5 text-xs font-medium text-purple-100",
        CombatTokenKind::Tool => "relative inline-flex items-center gap-1 rounded-md border border-sky-400/50 bg-sky-500/20 px-2 py-0.5 text-xs font-medium text-sky-100",
        CombatTokenKind::Essential => "relative inline-flex items-center gap-1 rounded-md border border-emerald-400/50 bg-emerald-500/15 px-2 py-0.5 text-xs font-medium text-emerald-100",
        CombatTokenKind::Custom => "relative inline-flex items-center gap-1 rounded-md border border-edge bg-panel px-2 py-0.5 text-xs font-medium text-ink",
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum TokenPopoverKind {
    Cooldown,
    Duration,
}

#[component]
pub fn SkillTokenComposer(
    combatant: Signal<DerivedCombatantState>,
    catalog_index: Signal<Option<Arc<CatalogIndex>>>,
    tokens: Signal<Vec<CombatLogToken>>,
    query: Signal<String>,
    #[prop(default = "combat-form-skill-input".to_string())] input_test_id: String,
    on_query_change: Callback<String>,
    on_add_token: Callback<(CombatLogToken, Option<InferredSkillDefaults>)>,
    on_remove_token: Callback<String>,
    on_change_token_cooldown: Callback<(String, CooldownPresetKey)>,
    on_change_token_duration: Callback<(String, DurationSpec)>,
    on_submit_immediate: Callback<Option<CombatLogToken>>,
    #[prop(optional)] on_escape: Option<Callback<()>>,
) -> impl IntoView {
    let i18n = use_i18n();
    let is_focused = RwSignal::new(false);
    let highlighted_idx = RwSignal::new(0usize);
    let open_popover: RwSignal<Option<(String, TokenPopoverKind)>> = RwSignal::new(None);
    let custom_dur_input: RwSignal<String> = RwSignal::new("2".to_string());
    let input_ref: NodeRef<html::Input> = NodeRef::new();

    let suggestions = Memo::new(move |_| {
        if !is_focused.get() {
            return Vec::new();
        }
        let q = query.get();
        if clean_skill_query(&q).chars().count() < MIN_SKILL_SUGGESTION_QUERY_CHARS {
            return Vec::new();
        }
        let c = combatant.get();
        let idx = catalog_index.get();
        search_skill_suggestions(&q, &c, idx.as_deref(), i18n.get(), 8)
    });

    let show_min_chars_hint = Memo::new(move |_| {
        if !is_focused.get() {
            return false;
        }
        let len = clean_skill_query(&query.get()).chars().count();
        len > 0 && len < MIN_SKILL_SUGGESTION_QUERY_CHARS
    });

    let commit_suggestion = move |item: SkillSuggestion| {
        let tok = defaults_to_token(&item.defaults);
        on_add_token.run((tok, Some(item.defaults)));
        on_query_change.run(String::new());
        highlighted_idx.set(0);
        open_popover.set(None);
        if let Some(el) = input_ref.get() {
            let _ = el.focus();
        }
    };

    let commit_custom_text = move |raw: &str| {
        let tok = create_custom_token(raw);
        if tok.label.is_empty() {
            return;
        }
        on_add_token.run((tok, None));
        on_query_change.run(String::new());
        highlighted_idx.set(0);
        open_popover.set(None);
        if let Some(el) = input_ref.get() {
            let _ = el.focus();
        }
    };

    let handle_keydown = move |ev: web_sys::KeyboardEvent| {
        let list = suggestions.get_untracked();
        let q = query.get_untracked();
        let cleaned = clean_skill_query(&q).to_string();
        let has_enough_chars = cleaned.chars().count() >= MIN_SKILL_SUGGESTION_QUERY_CHARS;
        let norm_cleaned = normalize_search_text(&cleaned);
        let has_exact_match = list
            .iter()
            .any(|s| normalize_search_text(&s.label) == norm_cleaned);
        let has_custom_option = has_enough_chars && !cleaned.is_empty() && !has_exact_match;
        let total_options = list.len() + usize::from(has_custom_option);
        let safe_idx = if total_options == 0 {
            0
        } else {
            highlighted_idx.get_untracked().min(total_options - 1)
        };

        match ev.key().as_str() {
            "ArrowDown" if total_options > 0 => {
                ev.prevent_default();
                highlighted_idx.set((safe_idx + 1) % total_options);
            }
            "ArrowUp" if total_options > 0 => {
                ev.prevent_default();
                highlighted_idx.set((safe_idx + total_options - 1) % total_options);
            }
            "Tab" => {
                if !cleaned.is_empty() {
                    if let Some(top) = list.get(safe_idx).cloned() {
                        ev.prevent_default();
                        commit_suggestion(top);
                    } else if has_custom_option || list.is_empty() {
                        ev.prevent_default();
                        commit_custom_text(&cleaned);
                    }
                }
            }
            "Enter" => {
                ev.prevent_default();
                let pending = if !cleaned.is_empty() {
                    if let Some(exact) = list
                        .iter()
                        .find(|s| normalize_search_text(&s.label) == norm_cleaned)
                    {
                        Some(defaults_to_token(&exact.defaults))
                    } else {
                        Some(create_custom_token(&cleaned))
                    }
                } else {
                    None
                };
                on_submit_immediate.run(pending);
                highlighted_idx.set(0);
                open_popover.set(None);
            }
            "Backspace" if query.get_untracked().is_empty() => {
                let cur_tokens = tokens.get_untracked();
                if let Some(last) = cur_tokens.last() {
                    ev.prevent_default();
                    let last_id = last.id.clone();
                    on_remove_token.run(last_id.clone());
                    if open_popover
                        .get_untracked()
                        .as_ref()
                        .is_some_and(|(id, _)| id == &last_id)
                    {
                        open_popover.set(None);
                    }
                }
            }
            "Escape" => {
                if open_popover.get_untracked().is_some() {
                    ev.prevent_default();
                    open_popover.set(None);
                    return;
                }
                if is_focused.get_untracked() && !query.get_untracked().is_empty() {
                    ev.prevent_default();
                    on_query_change.run(String::new());
                    return;
                }
                is_focused.set(false);
                if let Some(cb) = on_escape {
                    cb.run(());
                }
            }
            _ => {}
        }
    };

    view! {
        <div class="relative">
            {move || {
                if !show_min_chars_hint.get() {
                    return None;
                }
                let loc = i18n.get();
                Some(view! {
                    <div
                        class="absolute bottom-full left-0 right-0 z-30 mb-1.5 rounded-xl border border-edge bg-panel px-3 py-2 text-xs text-muted shadow-xl"
                        data-testid="combat-form-min-chars-hint"
                    >
                        {t_args(
                            loc,
                            "combat_composer_min_chars_hint",
                            &[("min", MIN_SKILL_SUGGESTION_QUERY_CHARS.to_string())],
                        )}
                    </div>
                })
            }}

            {move || {
                if !is_focused.get() {
                    return None;
                }
                let raw_q = query.get();
                let cleaned = clean_skill_query(&raw_q).to_string();
                if cleaned.chars().count() < MIN_SKILL_SUGGESTION_QUERY_CHARS {
                    return None;
                }
                let list = suggestions.get();
                let norm_cleaned = normalize_search_text(&cleaned);
                let has_exact_match = list
                    .iter()
                    .any(|s| normalize_search_text(&s.label) == norm_cleaned);
                let show_custom = !cleaned.is_empty() && !has_exact_match;
                if list.is_empty() && !show_custom {
                    return None;
                }
                let loc = i18n.get();
                let total_options = list.len() + usize::from(show_custom);
                let safe_idx = highlighted_idx.get().min(total_options.saturating_sub(1));
                let custom_idx = list.len();
                let custom_is_hl = show_custom && safe_idx == custom_idx;
                let cleaned_for_click = cleaned.clone();
                Some(view! {
                    <div
                        class="absolute bottom-full left-0 right-0 z-30 mb-1.5 flex max-h-64 flex-col overflow-y-auto rounded-xl border border-edge bg-panel shadow-2xl"
                        data-testid="combat-form-suggestions"
                        role="listbox"
                    >
                        {list
                            .into_iter()
                            .enumerate()
                            .map(|(idx, item)| {
                                let is_hl = idx == safe_idx;
                                let item_tid = format!("combat-form-pick-{}", item.key);
                                let item_clone = item.clone();
                                view! {
                                    <button
                                        type="button"
                                        role="option"
                                        aria-selected=is_hl.to_string()
                                        class=if is_hl {
                                            "flex w-full cursor-pointer items-center justify-between gap-2 bg-accent-soft px-3 py-2 text-left text-xs text-ink"
                                        } else {
                                            "flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left text-xs text-ink hover:bg-panel-soft"
                                        }
                                        data-testid=item_tid
                                        on:mousedown=move |ev| {
                                            ev.prevent_default();
                                            commit_suggestion(item_clone.clone());
                                        }
                                    >
                                        <span class="truncate font-semibold">{item.label}</span>
                                        <span class="flex shrink-0 items-center gap-1.5 text-[11px] text-muted">
                                            <span class="rounded bg-panel-soft px-1.5 py-0.5 text-[10px] font-semibold text-accent">
                                                {source_label(loc, item.source)}
                                            </span>
                                            <span>{item.sublabel}</span>
                                            {is_hl.then(|| view! {
                                                <kbd class="rounded border border-edge bg-panel px-1 py-0.5 font-mono text-[10px] text-ink">
                                                    "Tab"
                                                </kbd>
                                            })}
                                        </span>
                                    </button>
                                }
                            })
                            .collect_view()}

                        {show_custom.then(|| {
                            let label_text = t_args(
                                loc,
                                "combat_composer_add_custom_option",
                                &[("name", cleaned.clone())],
                            );
                            view! {
                                <button
                                    type="button"
                                    role="option"
                                    aria-selected=custom_is_hl.to_string()
                                    class=if custom_is_hl {
                                        "flex w-full cursor-pointer items-center justify-between gap-2 border-t border-edge/60 bg-accent-soft px-3 py-2 text-left text-xs text-ink"
                                    } else {
                                        "flex w-full cursor-pointer items-center justify-between gap-2 border-t border-edge/60 px-3 py-2 text-left text-xs text-muted hover:bg-panel-soft hover:text-ink"
                                    }
                                    data-testid="combat-form-pick-custom"
                                    on:mousedown=move |ev| {
                                        ev.prevent_default();
                                        commit_custom_text(&cleaned_for_click);
                                    }
                                >
                                    <span class="truncate font-semibold">{label_text}</span>
                                    <span class="flex shrink-0 items-center gap-1.5 text-[11px] text-muted">
                                        <span class="rounded bg-panel-soft px-1.5 py-0.5 text-[10px] font-semibold text-muted">
                                            {t(loc, "combat_source_custom")}
                                        </span>
                                        {custom_is_hl.then(|| view! {
                                            <kbd class="rounded border border-edge bg-panel px-1 py-0.5 font-mono text-[10px] text-ink">
                                                "Tab"
                                            </kbd>
                                        })}
                                    </span>
                                </button>
                            }
                        })}
                    </div>
                })
            }}

            <div
                class=move || {
                    if is_focused.get() {
                        "flex min-h-[42px] flex-wrap items-center gap-1.5 rounded-lg border border-accent bg-panel-soft px-2.5 py-1.5 ring-1 ring-accent/30"
                    } else {
                        "flex min-h-[42px] flex-wrap items-center gap-1.5 rounded-lg border border-edge bg-panel-soft px-2.5 py-1.5"
                    }
                }
                on:click=move |_| {
                    if let Some(el) = input_ref.get() {
                        let _ = el.focus();
                    }
                }
            >
                {move || {
                    let loc = i18n.get();
                    let cur_pop = open_popover.get();
                    let cur_combatant = combatant.get();
                    let cur_catalog = catalog_index.get();
                    tokens
                        .get()
                        .into_iter()
                        .map(|tok| {
                            let preset_key = spec_to_preset_key(tok.cooldown_spec);
                            let has_cd = tok.cooldown_spec.kind != CooldownKind::None;
                            let has_dur = tok.duration_spec.kind != DurationKind::None;
                            let detected_dur_options = lookup_token_duration_options(
                                &tok.skill_key,
                                &cur_combatant,
                                cur_catalog.as_deref(),
                            );
                            let has_alt_dur_options = detected_dur_options.len() >= 2;
                            let is_cd_open = cur_pop
                                .as_ref()
                                .is_some_and(|(id, kind)| id == &tok.id && *kind == TokenPopoverKind::Cooldown);
                            let is_dur_open = cur_pop
                                .as_ref()
                                .is_some_and(|(id, kind)| id == &tok.id && *kind == TokenPopoverKind::Duration);
                            let chip_tid = format!("combat-form-token-{}", tok.id);
                            let q1xc_tid = format!("combat-form-token-1xc-{}", tok.id);
                            let dur_tid = format!("combat-form-token-dur-{}", tok.id);
                            let cd_tid = format!("combat-form-token-cd-{}", tok.id);
                            let rem_tid = format!("combat-form-token-remove-{}", tok.id);

                            let tid_1xc = tok.id.clone();
                            let tid_dur = tok.id.clone();
                            let tid_cd = tok.id.clone();
                            let tid_rem = tok.id.clone();
                            let tid_pop_cd = tok.id.clone();
                            let tid_pop_dur = tok.id.clone();
                            let cur_dur_spec = tok.duration_spec;
                            let initial_custom_val = if cur_dur_spec.value > 0 {
                                cur_dur_spec.value.to_string()
                            } else {
                                "2".to_string()
                            };

                            view! {
                                <span
                                    class=token_chip_classes(tok.kind)
                                    data-testid=chip_tid
                                    on:click=move |ev| ev.stop_propagation()
                                >
                                    <span>{tok.label.clone()}</span>

                                    {(!has_cd && tok.kind == CombatTokenKind::Passive).then(|| view! {
                                        <button
                                            type="button"
                                            class="cursor-pointer rounded bg-panel/80 px-1 text-[10px] font-bold text-accent hover:bg-accent hover:text-bg"
                                            title=t(loc, "combat_cd_preset_1xc")
                                            data-testid=q1xc_tid
                                            on:click=move |_| on_change_token_cooldown.run((tid_1xc.clone(), CooldownPresetKey::OncePerCombat))
                                        >
                                            "1xC"
                                        </button>
                                    })}

                                    <button
                                        type="button"
                                        class=if has_dur {
                                            "cursor-pointer rounded bg-amber-400 px-1 text-[10px] font-bold text-bg"
                                        } else {
                                            "cursor-pointer rounded bg-panel/70 px-1 text-[10px] text-muted hover:text-ink"
                                        }
                                        title=t(loc, "combat_token_dur_aria")
                                        aria-expanded=is_dur_open.to_string()
                                        data-testid=dur_tid
                                        on:click=move |_| {
                                            let opening = !open_popover
                                                .get_untracked()
                                                .as_ref()
                                                .is_some_and(|(id, k)| id == &tid_dur && *k == TokenPopoverKind::Duration);
                                            if opening {
                                                custom_dur_input.set(initial_custom_val.clone());
                                                open_popover.set(Some((tid_dur.clone(), TokenPopoverKind::Duration)));
                                            } else {
                                                open_popover.set(None);
                                            }
                                        }
                                    >
                                        {if has_dur {
                                            let short = format_duration_spec_short(tok.duration_spec, loc);
                                            if has_alt_dur_options {
                                                format!("{short} ▾")
                                            } else {
                                                short
                                            }
                                        } else {
                                            t(loc, "combat_token_dur_short")
                                        }}
                                    </button>

                                    <button
                                        type="button"
                                        class=if has_cd {
                                            "cursor-pointer rounded bg-accent px-1 text-[10px] font-bold text-bg"
                                        } else {
                                            "cursor-pointer rounded bg-panel/70 px-1 text-[10px] text-muted hover:text-ink"
                                        }
                                        title=t(loc, "combat_token_cd_aria")
                                        aria-expanded=is_cd_open.to_string()
                                        data-testid=cd_tid
                                        on:click=move |_| {
                                            open_popover.update(|cur| {
                                                if cur
                                                    .as_ref()
                                                    .is_some_and(|(id, k)| id == &tid_cd && *k == TokenPopoverKind::Cooldown)
                                                {
                                                    *cur = None;
                                                } else {
                                                    *cur = Some((tid_cd.clone(), TokenPopoverKind::Cooldown));
                                                }
                                            });
                                        }
                                    >
                                        {if has_cd {
                                            format_cooldown_spec_short(tok.cooldown_spec)
                                        } else {
                                            "CD".to_string()
                                        }}
                                    </button>

                                    <button
                                        type="button"
                                        class="cursor-pointer px-0.5 text-sm leading-none text-muted hover:text-err"
                                        aria-label=t_args(loc, "combat_token_remove_aria", &[("name", tok.label.clone())])
                                        data-testid=rem_tid
                                        on:click=move |_| {
                                            on_remove_token.run(tid_rem.clone());
                                            if open_popover
                                                .get_untracked()
                                                .as_ref()
                                                .is_some_and(|(id, _)| id == &tid_rem)
                                            {
                                                open_popover.set(None);
                                            }
                                        }
                                    >
                                        "×"
                                    </button>

                                    {is_dur_open.then(|| {
                                        let tid_pt = tid_pop_dur.clone();
                                        let tid_act = tid_pop_dur.clone();
                                        let custom_input_tid = format!("combat-form-token-dur-input-{}", tok.id);
                                        let custom_pt_tid = format!("combat-form-token-dur-apply-pt-{}", tok.id);
                                        let custom_act_tid = format!("combat-form-token-dur-apply-act-{}", tok.id);
                                        view! {
                                            <div
                                                class="absolute left-0 top-full z-40 mt-1 flex min-w-[240px] flex-col gap-2 rounded-lg border border-edge bg-panel p-2 shadow-xl"
                                                role="menu"
                                            >
                                                {has_alt_dur_options.then(|| {
                                                    let opts = detected_dur_options.clone();
                                                    let tid_skill_opts = tid_pop_dur.clone();
                                                    view! {
                                                        <div
                                                            class="flex flex-col gap-1 border-b border-edge pb-1.5"
                                                            data-testid=format!("combat-form-token-dur-detected-{}", tok.id)
                                                        >
                                                            <span class="text-[10px] font-semibold uppercase tracking-wider text-amber-300">
                                                                {t(loc, "combat_dur_detected_options")}
                                                            </span>
                                                            <div class="flex flex-wrap gap-1">
                                                                {opts.into_iter().map(|spec| {
                                                                    let tid_opt = tid_skill_opts.clone();
                                                                    let active = cur_dur_spec == spec;
                                                                    view! {
                                                                        <button
                                                                            type="button"
                                                                            class=if active {
                                                                                "cursor-pointer rounded bg-amber-400 px-2 py-0.5 text-[11px] font-bold text-bg"
                                                                            } else {
                                                                                "cursor-pointer rounded border border-amber-400/60 bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-200 hover:bg-amber-400 hover:text-bg"
                                                                            }
                                                                            on:click=move |_| {
                                                                                on_change_token_duration.run((tid_opt.clone(), spec));
                                                                                open_popover.set(None);
                                                                            }
                                                                        >
                                                                            {format_duration_spec_short(spec, loc)}
                                                                        </button>
                                                                    }
                                                                }).collect_view()}
                                                            </div>
                                                        </div>
                                                    }
                                                })}

                                                <div class="flex flex-wrap gap-1">
                                                    {DURATION_QUICK_PRESETS.iter().copied().map(|spec| {
                                                        let tid_opt = tid_pop_dur.clone();
                                                        let active = cur_dur_spec == spec;
                                                        view! {
                                                            <button
                                                                type="button"
                                                                class=if active {
                                                                    "cursor-pointer rounded bg-amber-400 px-2 py-0.5 text-[11px] font-bold text-bg"
                                                                } else {
                                                                    "cursor-pointer rounded border border-edge bg-panel-soft px-2 py-0.5 text-[11px] text-ink hover:border-amber-400"
                                                                }
                                                                on:click=move |_| {
                                                                    on_change_token_duration.run((tid_opt.clone(), spec));
                                                                    open_popover.set(None);
                                                                }
                                                            >
                                                                {format_duration_spec_short(spec, loc)}
                                                            </button>
                                                        }
                                                    }).collect_view()}
                                                </div>

                                                <div class="flex items-center gap-1.5 border-t border-edge pt-1.5">
                                                    <input
                                                        type="number"
                                                        min="1"
                                                        max=MAX_EFFECT_DURATION_VALUE
                                                        class="w-14 rounded border border-edge bg-panel-soft px-1.5 py-0.5 text-center text-xs tabular-nums text-ink"
                                                        data-testid=custom_input_tid
                                                        prop:value=move || custom_dur_input.get()
                                                        on:input=move |ev| custom_dur_input.set(event_target_value(&ev))
                                                    />
                                                    <button
                                                        type="button"
                                                        class="cursor-pointer rounded border border-amber-400/60 bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-200 hover:bg-amber-400 hover:text-bg"
                                                        data-testid=custom_pt_tid
                                                        on:click=move |_| {
                                                            let val = custom_dur_input
                                                                .get_untracked()
                                                                .trim()
                                                                .parse::<i32>()
                                                                .unwrap_or(1)
                                                                .clamp(1, MAX_EFFECT_DURATION_VALUE);
                                                            on_change_token_duration.run((
                                                                tid_pt.clone(),
                                                                DurationSpec {
                                                                    kind: DurationKind::RoundsPt,
                                                                    value: val,
                                                                },
                                                            ));
                                                            open_popover.set(None);
                                                        }
                                                    >
                                                        {t(loc, "combat_dur_unit_pt")}
                                                    </button>
                                                    <button
                                                        type="button"
                                                        class="cursor-pointer rounded border border-sky-400/60 bg-sky-500/15 px-2 py-0.5 text-[11px] font-semibold text-sky-200 hover:bg-sky-400 hover:text-bg"
                                                        data-testid=custom_act_tid
                                                        on:click=move |_| {
                                                            let val = custom_dur_input
                                                                .get_untracked()
                                                                .trim()
                                                                .parse::<i32>()
                                                                .unwrap_or(1)
                                                                .clamp(1, MAX_EFFECT_DURATION_VALUE);
                                                            on_change_token_duration.run((
                                                                tid_act.clone(),
                                                                DurationSpec {
                                                                    kind: DurationKind::Actions,
                                                                    value: val,
                                                                },
                                                            ));
                                                            open_popover.set(None);
                                                        }
                                                    >
                                                        {t(loc, "combat_dur_unit_actions")}
                                                    </button>
                                                </div>
                                            </div>
                                        }
                                    })}

                                    {is_cd_open.then(|| view! {
                                        <div
                                            class="absolute left-0 top-full z-40 mt-1 flex flex-wrap gap-1 rounded-lg border border-edge bg-panel p-1.5 shadow-xl min-w-[200px]"
                                            role="menu"
                                        >
                                            {COOLDOWN_PRESET_KEYS.into_iter().map(|key| {
                                                let tid_opt = tid_pop_cd.clone();
                                                let active = preset_key == key;
                                                view! {
                                                    <button
                                                        type="button"
                                                        class=if active {
                                                            "cursor-pointer rounded bg-accent px-2 py-0.5 text-[11px] font-bold text-bg"
                                                        } else {
                                                            "cursor-pointer rounded border border-edge bg-panel-soft px-2 py-0.5 text-[11px] text-ink hover:border-accent"
                                                        }
                                                        on:click=move |_| {
                                                            on_change_token_cooldown.run((tid_opt.clone(), key));
                                                            open_popover.set(None);
                                                        }
                                                    >
                                                        {preset_short_label(key)}
                                                    </button>
                                                }
                                            }).collect_view()}
                                        </div>
                                    })}
                                </span>
                            }
                        })
                        .collect_view()
                }}

                <input
                    node_ref=input_ref
                    type="text"
                    class="min-w-[140px] flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-muted/60"
                    data-testid=input_test_id
                    placeholder=move || {
                        let loc = i18n.get();
                        if tokens.get().is_empty() {
                            t(loc, "combat_composer_placeholder")
                        } else {
                            t(loc, "combat_composer_add_more_placeholder")
                        }
                    }
                    prop:value=move || query.get()
                    on:focus=move |_| is_focused.set(true)
                    on:blur=move |_| is_focused.set(false)
                    on:input=move |ev| {
                        is_focused.set(true);
                        on_query_change.run(event_target_value(&ev));
                        highlighted_idx.set(0);
                    }
                    on:keydown=handle_keydown
                />
            </div>
        </div>
    }
}
