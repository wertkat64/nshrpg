use std::collections::{BTreeMap, HashSet};
use leptos::prelude::*;

use crate::catalog::loader::use_catalog;
use crate::catalog::requirements::normalize_search_text;
use crate::combat::components::skill_token_composer::{
    SkillTokenComposer, create_custom_token, create_ui_token_id, defaults_to_token,
    token_chip_classes,
};
use crate::combat::constants::cooldown_preset;
use crate::combat::engine::{
    CombatLogEntryDraft, ESSENTIAL_ACTIONS, EssentialActionKey, InferredSkillDefaults,
    SkillCooldownWarningCode, format_cooldown_spec_short, format_duration_spec_short,
    get_skill_cooldown_warning, infer_from_essential_action, search_skill_suggestions,
};
use crate::combat::types::{
    CombatLogEntry, CombatLogToken, CombatTokenKind, CooldownKind, CooldownPresetKey,
    DerivedCombatSnapshot, DerivedCombatantState, DurationKind, DurationSpec, TeamId,
};
use crate::i18n::{AppLocale, t, t_args, use_i18n};

#[derive(Clone, Debug, Default)]
struct DraftState {
    combatant_id: Option<String>,
    round: Option<i32>,
    tokens: Vec<CombatLogToken>,
    ch_manual_override: Option<String>,
    damage_input: String,
    heal_input: String,
    consumes_action_override: Option<bool>,
    consumes_nca_override: Option<bool>,
    is_anticipation_override: Option<bool>,
    consumes_int_tool_override: Option<bool>,
    use_extra_ch: Option<bool>,
    show_details: bool,
}

#[derive(Clone, Debug)]
struct EditRowState {
    entry_id: String,
    combatant_id: String,
    round: i32,
    tokens: Vec<CombatLogToken>,
    ch_input: String,
    damage_input: String,
    heal_input: String,
    consumes_action: bool,
    consumes_nca: bool,
    is_anticipation: bool,
    consumes_int_tool: bool,
    use_extra_ch: bool,
    prior_extra_ch_cost: i32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum DropPosition {
    Before,
    After,
    End,
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct DragIndicator {
    target_round: i32,
    target_entry_id: Option<String>,
    position: DropPosition,
}

struct TokenSummary {
    ch_sum: i32,
    has_ch_cost: bool,
    consumes_action: bool,
    consumes_nca: bool,
    is_anticipation: bool,
    consumes_int_tool: bool,
}

fn summarize_tokens(tokens: &[CombatLogToken]) -> TokenSummary {
    let mut ch_sum = 0;
    let mut has_ch_cost = false;
    let mut consumes_action = false;
    let mut consumes_nca = false;
    let mut is_anticipation = false;
    let mut consumes_int_tool = false;
    for tok in tokens {
        if tok.has_ch_cost || tok.ch_cost > 0 {
            has_ch_cost = true;
            ch_sum += tok.ch_cost;
        }
        if tok.consumes_action {
            consumes_action = true;
        }
        if tok.consumes_nca {
            consumes_nca = true;
        }
        if tok.is_anticipation {
            is_anticipation = true;
        }
        if tok.consumes_int_tool {
            consumes_int_tool = true;
        }
    }
    TokenSummary {
        ch_sum,
        has_ch_cost,
        consumes_action,
        consumes_nca,
        is_anticipation: is_anticipation && consumes_action,
        consumes_int_tool,
    }
}

fn entry_to_tokens(entry: &CombatLogEntry) -> Vec<CombatLogToken> {
    if let Some(tokens) = &entry.tokens
        && !tokens.is_empty()
    {
        return tokens.clone();
    }
    let total_ch = entry.ch_cost + entry.extra_ch_cost;
    vec![CombatLogToken {
        id: create_ui_token_id(),
        skill_key: entry.skill_key.clone(),
        label: entry.skill_name.clone(),
        kind: if entry.consumes_int_tool {
            CombatTokenKind::Tool
        } else {
            CombatTokenKind::Skill
        },
        ch_cost: total_ch,
        has_ch_cost: entry.has_ch_cost || total_ch > 0,
        cooldown_spec: entry.cooldown_spec,
        duration_spec: entry.duration_spec,
        ended_at_round: entry.ended_at_round,
        consumes_action: entry.consumes_action,
        consumes_nca: entry.consumes_nca,
        is_anticipation: entry.is_anticipation,
        consumes_int_tool: entry.consumes_int_tool,
        is_flee_action: entry.is_flee_action,
    }]
}

#[allow(clippy::too_many_arguments)]
fn build_payload_from_tokens(
    round: i32,
    combatant: &DerivedCombatantState,
    tokens: Vec<CombatLogToken>,
    total_ch: i32,
    has_ch_cost: bool,
    damage_taken: i32,
    heal_amount: i32,
    consumes_action: bool,
    consumes_nca: bool,
    is_anticipation: bool,
    consumes_int_tool: bool,
    use_extra_ch: bool,
    prior_extra_ch_cost: i32,
) -> CombatLogEntryDraft {
    let available_extra = combatant.extra_ch_remaining + prior_extra_ch_cost;
    let extra_ch_cost = if use_extra_ch && combatant.roster.extra_ch_max > 0 {
        total_ch.min(available_extra)
    } else {
        0
    };
    let ch_cost = (total_ch - extra_ch_cost).max(0);
    let primary = &tokens[0];
    let primary_cd = tokens
        .iter()
        .find(|t| t.cooldown_spec.kind != CooldownKind::None)
        .map(|t| t.cooldown_spec)
        .unwrap_or_else(|| cooldown_preset(CooldownPresetKey::None));
    let primary_dur = tokens
        .iter()
        .find(|t| t.duration_spec.kind != DurationKind::None)
        .map(|t| t.duration_spec)
        .unwrap_or_default();
    let skill_name = tokens
        .iter()
        .map(|t| t.label.as_str())
        .collect::<Vec<_>>()
        .join(" + ");
    let is_flee = tokens.iter().any(|t| t.is_flee_action);

    CombatLogEntryDraft {
        round: Some(round),
        combatant_id: combatant.roster.id.clone(),
        skill_key: primary.skill_key.clone(),
        skill_name,
        tokens: Some(tokens),
        ch_cost,
        extra_ch_cost,
        has_ch_cost: has_ch_cost || (ch_cost + extra_ch_cost) > 0,
        damage_taken,
        heal_amount: (heal_amount > 0).then_some(heal_amount),
        cooldown_spec: primary_cd,
        duration_spec: primary_dur,
        consumes_action,
        consumes_nca,
        is_anticipation: is_anticipation && consumes_action,
        consumes_int_tool,
        is_flee_action: is_flee,
    }
}

#[allow(clippy::too_many_arguments)]
fn collect_warnings(
    locale: AppLocale,
    is_add_mode: bool,
    editing_entry_id: Option<&str>,
    combatant: &DerivedCombatantState,
    round: i32,
    tokens: &[CombatLogToken],
    ch_number: i32,
    has_ch_cost: bool,
    consumes_action: bool,
    consumes_nca: bool,
    consumes_int_tool: bool,
    entries: &[CombatLogEntry],
    snapshot: &DerivedCombatSnapshot,
) -> Vec<String> {
    let mut list = Vec::new();
    let mut seen = HashSet::new();
    let mut add_warn = |msg: String| {
        if seen.insert(msg.clone()) {
            list.push(msg);
        }
    };

    let filtered: Vec<CombatLogEntry> = if let Some(eid) = editing_entry_id {
        entries.iter().filter(|e| e.id != eid).cloned().collect()
    } else {
        entries.to_vec()
    };

    for tok in tokens {
        if let Some(cd_warn) =
            get_skill_cooldown_warning(combatant, &tok.skill_key, &tok.label, &filtered, round)
        {
            match cd_warn.code {
                SkillCooldownWarningCode::SustainedActive => {
                    add_warn(format!(
                        "{}: {}",
                        tok.label,
                        t(locale, "combat_warn_sustained_active")
                    ));
                }
                SkillCooldownWarningCode::Exhausted => {
                    add_warn(format!(
                        "{}: {}",
                        tok.label,
                        t(locale, "combat_warn_exhausted")
                    ));
                }
                SkillCooldownWarningCode::OnCooldown => {
                    let avail = cd_warn
                        .cooldown
                        .and_then(|c| c.available_at_round)
                        .unwrap_or(round);
                    add_warn(format!(
                        "{}: {}",
                        tok.label,
                        t_args(locale, "combat_warn_on_cooldown", &[("avail", avail.to_string())])
                    ));
                }
                SkillCooldownWarningCode::AlreadyUsedThisRound => {
                    add_warn(format!(
                        "{}: {}",
                        tok.label,
                        t_args(
                            locale,
                            "combat_warn_already_used_round",
                            &[("round", round.to_string())]
                        )
                    ));
                }
            }
        }
    }

    if is_add_mode && consumes_action && snapshot.team(combatant.roster.team).actions_remaining <= 0
    {
        add_warn(t(locale, "combat_warn_no_team_actions"));
    }
    if is_add_mode && has_ch_cost && ch_number <= 1 && combatant.zero_one_ch_remaining <= 0 {
        add_warn(t(locale, "combat_warn_no_zero_one_ch"));
    }
    if is_add_mode && consumes_nca && combatant.nca_remaining <= 0 {
        add_warn(t(locale, "combat_warn_no_nca_quota"));
    }
    if is_add_mode && consumes_int_tool && combatant.int_tool_uses_remaining <= 0 {
        add_warn(t(locale, "combat_warn_no_int_uses"));
    }

    list
}

fn parse_non_neg(raw: &str) -> i32 {
    raw.trim()
        .parse::<f64>()
        .ok()
        .filter(|v| v.is_finite())
        .map(|v| (v.round() as i32).max(0))
        .unwrap_or(0)
}

fn parse_optional_non_neg(raw: &str) -> Option<i32> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    trimmed
        .parse::<f64>()
        .ok()
        .filter(|v| v.is_finite())
        .map(|v| (v.round() as i32).max(0))
}

#[component]
pub fn CombatLogPanel(
    current_round: Signal<i32>,
    entries: Signal<Vec<CombatLogEntry>>,
    snapshot: Signal<DerivedCombatSnapshot>,
    on_add_entry: Callback<CombatLogEntryDraft>,
    on_update_entry: Callback<(String, CombatLogEntryDraft)>,
    on_delete_entry: Callback<String>,
    on_reorder_entry: Callback<(String, i32, usize)>,
) -> impl IntoView {
    let i18n = use_i18n();
    let catalog = use_catalog();
    catalog.ensure_loaded();

    let draft = RwSignal::new(DraftState::default());
    let draft_query = RwSignal::new(String::new());
    let edit_row: RwSignal<Option<EditRowState>> = RwSignal::new(None);
    let edit_query = RwSignal::new(String::new());
    let dragging_entry_id: RwSignal<Option<String>> = RwSignal::new(None);
    let drag_indicator: RwSignal<Option<DragIndicator>> = RwSignal::new(None);

    let draft_combatant = Signal::derive(move || {
        let d = draft.get();
        let snap = snapshot.get();
        if let Some(cid) = d.combatant_id.as_deref()
            && let Some(found) = snap.combatants_by_id.get(cid)
        {
            return Some(found.clone());
        }
        snap.combatants_by_id
            .get(&snap.active_turn_combatant_id)
            .cloned()
            .or_else(|| snap.combatants.first().cloned())
    });

    let draft_round = Signal::derive(move || {
        let cur = current_round.get();
        draft.get().round.unwrap_or(cur).clamp(1, cur)
    });

    let resolve_pending_text = move |raw: &str, combatant: &DerivedCombatantState| -> Option<CombatLogToken> {
        let cleaned = raw
            .trim_start_matches(|c: char| c.is_whitespace() || c == '*' || c == '+')
            .trim();
        if cleaned.is_empty() {
            return None;
        }
        let norm = normalize_search_text(cleaned);
        let idx = catalog.index.get_untracked();
        let matches = search_skill_suggestions(
            cleaned,
            combatant,
            idx.as_deref(),
            i18n.get_untracked(),
            6,
        );
        if let Some(exact) = matches.iter().find(|m| normalize_search_text(&m.label) == norm) {
            Some(defaults_to_token(&exact.defaults))
        } else {
            Some(create_custom_token(cleaned))
        }
    };

    let submit_draft = move |pending_override: Option<Option<CombatLogToken>>| {
        let Some(combatant) = draft_combatant.get_untracked() else {
            return;
        };
        let d = draft.get_untracked();
        let extra = match pending_override {
            Some(opt) => opt,
            None => resolve_pending_text(&draft_query.get_untracked(), &combatant),
        };
        let mut final_tokens = d.tokens.clone();
        if let Some(tok) = extra {
            final_tokens.push(tok);
        }
        if final_tokens.is_empty() {
            return;
        }
        let sum = summarize_tokens(&final_tokens);
        let (total_ch, has_ch_cost) = match d.ch_manual_override.as_deref() {
            Some(raw) => match parse_optional_non_neg(raw) {
                Some(v) => (v, true),
                None => (0, false),
            },
            None => (sum.ch_sum, sum.has_ch_cost),
        };
        let dmg = parse_non_neg(&d.damage_input);
        let heal = parse_non_neg(&d.heal_input);
        let consumes_action = d.consumes_action_override.unwrap_or(sum.consumes_action);
        let consumes_nca = d.consumes_nca_override.unwrap_or(sum.consumes_nca);
        let is_anticipation = d
            .is_anticipation_override
            .unwrap_or(sum.is_anticipation)
            && consumes_action;
        let consumes_int = d.consumes_int_tool_override.unwrap_or(sum.consumes_int_tool);
        let use_extra = d
            .use_extra_ch
            .unwrap_or(combatant.extra_ch_remaining > 0);

        let payload = build_payload_from_tokens(
            draft_round.get_untracked(),
            &combatant,
            final_tokens,
            total_ch,
            has_ch_cost,
            dmg,
            heal,
            consumes_action,
            consumes_nca,
            is_anticipation,
            consumes_int,
            use_extra,
            0,
        );
        on_add_entry.run(payload);
        draft.set(DraftState::default());
        draft_query.set(String::new());
    };

    let open_inline_edit = move |entry: &CombatLogEntry| {
        let snap = snapshot.get_untracked();
        let fighter = snap.combatants_by_id.get(&entry.combatant_id);
        let total_ch = entry.ch_cost + entry.extra_ch_cost;
        let available_extra = fighter.map(|f| f.extra_ch_remaining).unwrap_or(0) + entry.extra_ch_cost;
        let ch_input = if entry.has_ch_cost || total_ch > 0 {
            total_ch.to_string()
        } else {
            String::new()
        };
        edit_query.set(String::new());
        edit_row.set(Some(EditRowState {
            entry_id: entry.id.clone(),
            combatant_id: entry.combatant_id.clone(),
            round: entry.round,
            tokens: entry_to_tokens(entry),
            ch_input,
            damage_input: entry.damage_taken.to_string(),
            heal_input: entry.heal_amount.unwrap_or(0).to_string(),
            consumes_action: entry.consumes_action,
            consumes_nca: entry.consumes_nca,
            is_anticipation: entry.is_anticipation,
            consumes_int_tool: entry.consumes_int_tool,
            use_extra_ch: entry.extra_ch_cost > 0 || available_extra > 0,
            prior_extra_ch_cost: entry.extra_ch_cost,
        }));
    };

    let submit_edit_row = move |pending_override: Option<Option<CombatLogToken>>| {
        let Some(er) = edit_row.get_untracked() else {
            return;
        };
        let snap = snapshot.get_untracked();
        let Some(combatant) = snap
            .combatants_by_id
            .get(&er.combatant_id)
            .or_else(|| snap.combatants.first())
        else {
            return;
        };
        let extra = match pending_override {
            Some(opt) => opt,
            None => resolve_pending_text(&edit_query.get_untracked(), combatant),
        };
        let mut final_tokens = er.tokens.clone();
        if let Some(tok) = extra {
            final_tokens.push(tok);
        }
        if final_tokens.is_empty() {
            return;
        }
        let (total_ch, has_ch_cost) = match parse_optional_non_neg(&er.ch_input) {
            Some(v) => (v, true),
            None => (0, false),
        };
        let dmg = parse_non_neg(&er.damage_input);
        let heal = parse_non_neg(&er.heal_input);
        let orig_list = entries.get_untracked();
        let prior_extra = orig_list
            .iter()
            .find(|e| e.id == er.entry_id)
            .filter(|e| e.combatant_id == combatant.roster.id)
            .map(|_| er.prior_extra_ch_cost)
            .unwrap_or(0);

        let cur_r = current_round.get_untracked();
        let payload = build_payload_from_tokens(
            er.round.clamp(1, cur_r),
            combatant,
            final_tokens,
            total_ch,
            has_ch_cost,
            dmg,
            heal,
            er.consumes_action,
            er.consumes_nca,
            er.is_anticipation,
            er.consumes_int_tool,
            er.use_extra_ch,
            prior_extra,
        );
        on_update_entry.run((er.entry_id, payload));
        edit_row.set(None);
        edit_query.set(String::new());
    };

    let toggle_row_nca = move |entry: CombatLogEntry| {
        on_update_entry.run((
            entry.id.clone(),
            CombatLogEntryDraft {
                round: Some(entry.round),
                combatant_id: entry.combatant_id,
                skill_key: entry.skill_key,
                skill_name: entry.skill_name,
                tokens: entry.tokens,
                ch_cost: entry.ch_cost,
                extra_ch_cost: entry.extra_ch_cost,
                has_ch_cost: entry.has_ch_cost,
                damage_taken: entry.damage_taken,
                heal_amount: entry.heal_amount,
                cooldown_spec: entry.cooldown_spec,
                duration_spec: entry.duration_spec,
                consumes_action: entry.consumes_action,
                consumes_nca: !entry.consumes_nca,
                is_anticipation: entry.is_anticipation,
                consumes_int_tool: entry.consumes_int_tool,
                is_flee_action: entry.is_flee_action,
            },
        ));
    };

    let toggle_row_anticipation = move |entry: CombatLogEntry| {
        on_update_entry.run((
            entry.id.clone(),
            CombatLogEntryDraft {
                round: Some(entry.round),
                combatant_id: entry.combatant_id,
                skill_key: entry.skill_key,
                skill_name: entry.skill_name,
                tokens: entry.tokens,
                ch_cost: entry.ch_cost,
                extra_ch_cost: entry.extra_ch_cost,
                has_ch_cost: entry.has_ch_cost,
                damage_taken: entry.damage_taken,
                heal_amount: entry.heal_amount,
                cooldown_spec: entry.cooldown_spec,
                duration_spec: entry.duration_spec,
                consumes_action: entry.consumes_action,
                consumes_nca: entry.consumes_nca,
                is_anticipation: !entry.is_anticipation,
                consumes_int_tool: entry.consumes_int_tool,
                is_flee_action: entry.is_flee_action,
            },
        ));
    };

    let handle_quick_chip = move |preset_key: EssentialActionKey| {
        let Some(c) = draft_combatant.get_untracked() else {
            return;
        };
        let Some(preset) = ESSENTIAL_ACTIONS.iter().find(|p| p.key == preset_key) else {
            return;
        };
        let defaults = infer_from_essential_action(preset, i18n.get_untracked(), c.is_saigo_low_ch);
        let tok = defaults_to_token(&defaults);
        let open_details = matches!(
            preset_key,
            EssentialActionKey::TakeDamage | EssentialActionKey::Heal
        );
        draft.update(|d| {
            d.tokens.push(tok);
            if open_details {
                d.show_details = true;
            }
        });
    };

    let round_groups = Memo::new(move |_| {
        let list = entries.get();
        let cur_r = current_round.get();
        let is_dragging = dragging_entry_id.get().is_some();
        let mut map: BTreeMap<i32, Vec<CombatLogEntry>> = BTreeMap::new();
        for e in &list {
            map.entry(e.round).or_default().push(e.clone());
        }
        if !list.is_empty() {
            map.entry(cur_r).or_default();
        }
        if is_dragging {
            for r in 1..=cur_r {
                map.entry(r).or_default();
            }
        }
        map.into_iter()
            .rev()
            .map(|(r, mut v)| {
                v.reverse();
                (r, v)
            })
            .collect::<Vec<_>>()
    });

    view! {
        <section
            class="flex flex-col gap-3.5 rounded-xl border border-edge bg-panel p-4"
            data-testid="combat-log-panel"
        >
            <div class="flex flex-wrap items-center justify-between gap-2">
                <h3 class="text-xs font-bold uppercase tracking-widest text-accent">
                    {move || {
                        t_args(
                            i18n.get(),
                            "combat_log_heading",
                            &[("count", entries.get().len().to_string())],
                        )
                    }}
                </h3>
                <span class="text-xs text-muted">
                    {move || t(i18n.get(), "combat_composer_hint")}
                </span>
            </div>

            <Show when=move || draft_combatant.get().is_some()>
                {move || {
                    let initial_dc = draft_combatant.get_untracked().unwrap();
                    let dc_sig = Signal::derive(move || {
                        draft_combatant.get().unwrap_or_else(|| initial_dc.clone())
                    });

                    view! {
                        <div
                            class="flex flex-col gap-2.5 rounded-xl border border-edge bg-panel-soft/60 p-3"
                            data-testid="combat-log-composer"
                        >
                            <div class="flex flex-wrap items-center justify-between gap-2">
                                {move || {
                                    let dc = dc_sig.get();
                                    let loc = i18n.get();
                                    let snap = snapshot.get();
                                    view! {
                                        <div
                                            class="flex flex-wrap items-center gap-1.5"
                                            role="group"
                                            aria-label=t(loc, "combat_form_player_label")
                                        >
                                            <span class="mr-0.5 text-[11px] font-semibold uppercase tracking-wider text-muted">
                                                {t(loc, "combat_form_player_label")}
                                            </span>
                                            {snap.combatants.iter().map(|c| {
                                                let selected = c.roster.id == dc.roster.id;
                                                let cid = c.roster.id.clone();
                                                let pid_tid = format!("combat-form-player-{cid}");
                                                let dot = match c.roster.team {
                                                    TeamId::Attacker => "h-2 w-2 rounded-full bg-atk",
                                                    TeamId::Defender => "h-2 w-2 rounded-full bg-def",
                                                };
                                                view! {
                                                    <button
                                                        type="button"
                                                        class=if selected {
                                                            "inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-accent bg-accent-soft px-3 py-1 text-xs font-bold text-ink"
                                                        } else {
                                                            "inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-edge bg-panel px-3 py-1 text-xs text-muted hover:border-accent hover:text-ink"
                                                        }
                                                        data-testid=pid_tid
                                                        aria-pressed=selected.to_string()
                                                        on:click=move |_| {
                                                            draft.update(|st| {
                                                                st.combatant_id = Some(cid.clone());
                                                                st.use_extra_ch = None;
                                                            });
                                                        }
                                                    >
                                                        <span class=dot aria-hidden="true" />
                                                        <span>{c.roster.name.clone()}</span>
                                                    </button>
                                                }
                                            }).collect_view()}
                                        </div>
                                    }
                                }}

                                <label class="inline-flex items-center gap-1.5 text-xs font-semibold text-muted">
                                    <span>"R"</span>
                                    <input
                                        type="number"
                                        min="1"
                                        max=move || current_round.get()
                                        aria-label=move || t(i18n.get(), "combat_form_round_label")
                                        class="w-16 rounded-lg border border-edge bg-panel px-2 py-1 text-center text-xs tabular-nums text-ink"
                                        data-testid="combat-form-round"
                                        prop:value=move || draft_round.get().to_string()
                                        on:input=move |ev| {
                                            let cur_r = current_round.get_untracked();
                                            let v = event_target_value(&ev).parse::<i32>().unwrap_or(1).clamp(1, cur_r);
                                            draft.update(|st| st.round = Some(v));
                                        }
                                    />
                                </label>
                            </div>

                            <div class="flex flex-col gap-2 sm:flex-row sm:items-start">
                                <div class="min-w-0 flex-1">
                                    <SkillTokenComposer
                                        combatant=dc_sig
                                        catalog_index=catalog.index.into()
                                        tokens=Signal::derive(move || draft.get().tokens)
                                        query=draft_query.into()
                                        on_query_change=Callback::new(move |next: String| {
                                            draft_query.set(next);
                                        })
                                        on_add_token=Callback::new(move |(tok, defs): (CombatLogToken, Option<InferredSkillDefaults>)| {
                                            draft.update(|st| {
                                                st.tokens.push(tok);
                                                if let Some(df) = defs {
                                                    if df.is_healing_skill {
                                                        st.show_details = true;
                                                    }
                                                    if st.heal_input.is_empty()
                                                        && let Some(h) = df.suggested_heal_amount
                                                        && h > 0
                                                    {
                                                        st.heal_input = h.to_string();
                                                    }
                                                }
                                            });
                                        })
                                        on_remove_token=Callback::new(move |tid: String| {
                                            draft.update(|st| st.tokens.retain(|t| t.id != tid));
                                        })
                                        on_change_token_cooldown=Callback::new(move |(tid, key): (String, CooldownPresetKey)| {
                                            draft.update(|st| {
                                                for tok in &mut st.tokens {
                                                    if tok.id == tid {
                                                        tok.cooldown_spec = cooldown_preset(key);
                                                    }
                                                }
                                            });
                                        })
                                        on_change_token_duration=Callback::new(move |(tid, spec): (String, DurationSpec)| {
                                            draft.update(|st| {
                                                for tok in &mut st.tokens {
                                                    if tok.id == tid {
                                                        tok.duration_spec = spec;
                                                    }
                                                }
                                            });
                                        })
                                        on_submit_immediate=Callback::new(move |pending: Option<CombatLogToken>| {
                                            submit_draft(Some(pending));
                                        })
                                    />
                                </div>

                                <button
                                    type="button"
                                    class="shrink-0 cursor-pointer rounded-lg border border-accent bg-accent px-4 py-2.5 text-xs font-bold text-bg transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
                                    data-testid="combat-form-submit"
                                    disabled=move || draft.get().tokens.is_empty() && draft_query.get().trim().is_empty()
                                    on:click=move |_| submit_draft(None)
                                >
                                    {move || t(i18n.get(), "combat_form_submit_add")}
                                </button>
                            </div>

                            {move || {
                                let dc = dc_sig.get();
                                let loc = i18n.get();
                                let d = draft.get();
                                let d_round = draft_round.get();
                                let snap = snapshot.get();
                                let sum = summarize_tokens(&d.tokens);
                                let (ch_num, has_ch_cost) = match d.ch_manual_override.as_deref() {
                                    Some(raw) => match parse_optional_non_neg(raw) {
                                        Some(v) => (v, true),
                                        None => (0, false),
                                    },
                                    None => (sum.ch_sum, sum.has_ch_cost),
                                };
                                let ch_input_val = d.ch_manual_override.clone().unwrap_or_else(|| {
                                    if sum.has_ch_cost {
                                        sum.ch_sum.to_string()
                                    } else {
                                        String::new()
                                    }
                                });
                                let consumes_action = d.consumes_action_override.unwrap_or(if d.tokens.is_empty() {
                                    true
                                } else {
                                    sum.consumes_action
                                });
                                let consumes_nca = d.consumes_nca_override.unwrap_or(sum.consumes_nca);
                                let is_anticipation = d
                                    .is_anticipation_override
                                    .unwrap_or(sum.is_anticipation)
                                    && consumes_action;
                                let consumes_int = d.consumes_int_tool_override.unwrap_or(sum.consumes_int_tool);
                                let use_extra = d.use_extra_ch.unwrap_or(dc.extra_ch_remaining > 0);
                                let action_mode = if consumes_action && is_anticipation {
                                    "anticipation"
                                } else if consumes_action {
                                    "action"
                                } else if consumes_nca {
                                    "nca"
                                } else {
                                    "free"
                                };

                                let warnings = if !d.tokens.is_empty() || has_ch_cost {
                                    collect_warnings(
                                        loc,
                                        true,
                                        None,
                                        &dc,
                                        d_round,
                                        &d.tokens,
                                        ch_num,
                                        has_ch_cost,
                                        consumes_action,
                                        consumes_nca,
                                        consumes_int,
                                        &entries.get(),
                                        &snap,
                                    )
                                } else {
                                    Vec::new()
                                };

                                let mut summary_parts = Vec::new();
                                if ch_num > 0 {
                                    summary_parts.push(format!("-{ch_num} CH"));
                                } else if has_ch_cost {
                                    summary_parts.push("0 CH".to_string());
                                }
                                let dmg_num = parse_non_neg(&d.damage_input);
                                if dmg_num > 0 {
                                    summary_parts.push(format!("-{dmg_num} VIT"));
                                }
                                let heal_num = parse_non_neg(&d.heal_input);
                                if heal_num > 0 {
                                    summary_parts.push(format!("+{heal_num} VIT"));
                                }
                                if consumes_int {
                                    summary_parts.push(t(loc, "combat_log_int_tag"));
                                }
                                let has_custom_adjustments = d.ch_manual_override.is_some()
                                    || dmg_num > 0
                                    || heal_num > 0
                                    || consumes_int;

                                view! {
                                    <div class="flex flex-col gap-2">
                                        <div class="flex flex-wrap items-center gap-1.5">
                                            <span class="mr-0.5 text-[11px] font-semibold uppercase tracking-wider text-muted">
                                                {t(loc, "combat_composer_quick_label")}
                                            </span>
                                            {ESSENTIAL_ACTIONS.iter().map(|preset| {
                                                let defs = infer_from_essential_action(preset, loc, dc.is_saigo_low_ch);
                                                let chip_tid = format!("combat-form-chip-{}", preset.key.as_str());
                                                let pkey = preset.key;
                                                view! {
                                                    <button
                                                        type="button"
                                                        class="cursor-pointer rounded-full border border-edge/80 bg-panel px-2.5 py-0.5 text-[11px] font-medium text-muted transition hover:border-accent hover:text-ink"
                                                        data-testid=chip_tid
                                                        on:click=move |_| handle_quick_chip(pkey)
                                                    >
                                                        {format!("+ {}", defs.skill_name)}
                                                    </button>
                                                }
                                            }).collect_view()}
                                        </div>

                                        <div class="flex flex-wrap items-center justify-between gap-2 border-t border-edge/50 pt-2">
                                            <div class="flex flex-wrap items-center gap-1.5">
                                                <span class="text-[11px] font-semibold uppercase tracking-wider text-muted">
                                                    {t(loc, "combat_composer_mode_label")}
                                                </span>
                                                <div
                                                    class="inline-flex overflow-hidden rounded-lg border border-edge bg-panel text-[11px]"
                                                    role="group"
                                                    aria-label=t(loc, "combat_action_mode_aria")
                                                >
                                                    <button
                                                        type="button"
                                                        class=if action_mode == "action" {
                                                            "cursor-pointer bg-accent px-2.5 py-1 font-bold text-bg"
                                                        } else {
                                                            "cursor-pointer px-2.5 py-1 text-muted hover:text-ink"
                                                        }
                                                        title=t(loc, "combat_mode_action_hint")
                                                        aria-pressed=(action_mode == "action").to_string()
                                                        data-testid="combat-form-mode-action"
                                                        on:click=move |_| draft.update(|st| {
                                                            st.consumes_action_override = Some(true);
                                                            st.consumes_nca_override = Some(false);
                                                            st.is_anticipation_override = Some(false);
                                                        })
                                                    >
                                                        {t(loc, "combat_mode_action")}
                                                    </button>
                                                    <button
                                                        type="button"
                                                        class=if action_mode == "anticipation" {
                                                            "cursor-pointer bg-amber-500 px-2.5 py-1 font-bold text-bg"
                                                        } else {
                                                            "cursor-pointer px-2.5 py-1 text-muted hover:text-ink"
                                                        }
                                                        title=t(loc, "combat_mode_anticipation_hint")
                                                        aria-pressed=(action_mode == "anticipation").to_string()
                                                        data-testid="combat-form-mode-anticipation"
                                                        on:click=move |_| draft.update(|st| {
                                                            st.consumes_action_override = Some(true);
                                                            st.consumes_nca_override = Some(false);
                                                            st.is_anticipation_override = Some(true);
                                                        })
                                                    >
                                                        {t(loc, "combat_mode_anticipation")}
                                                    </button>
                                                    <button
                                                        type="button"
                                                        class=if action_mode == "nca" {
                                                            "cursor-pointer bg-purple-500 px-2.5 py-1 font-bold text-white"
                                                        } else {
                                                            "cursor-pointer px-2.5 py-1 text-muted hover:text-ink"
                                                        }
                                                        title=t(loc, "combat_mode_nca_hint")
                                                        aria-pressed=(action_mode == "nca").to_string()
                                                        data-testid="combat-form-mode-nca"
                                                        on:click=move |_| draft.update(|st| {
                                                            st.consumes_action_override = Some(false);
                                                            st.consumes_nca_override = Some(true);
                                                            st.is_anticipation_override = Some(false);
                                                        })
                                                    >
                                                        {t(loc, "combat_mode_nca")}
                                                    </button>
                                                    <button
                                                        type="button"
                                                        class=if action_mode == "free" {
                                                            "cursor-pointer bg-emerald-600 px-2.5 py-1 font-bold text-white"
                                                        } else {
                                                            "cursor-pointer px-2.5 py-1 text-muted hover:text-ink"
                                                        }
                                                        title=t(loc, "combat_mode_free_hint")
                                                        aria-pressed=(action_mode == "free").to_string()
                                                        data-testid="combat-form-mode-free"
                                                        on:click=move |_| draft.update(|st| {
                                                            st.consumes_action_override = Some(false);
                                                            st.consumes_nca_override = Some(false);
                                                            st.is_anticipation_override = Some(false);
                                                        })
                                                    >
                                                        {t(loc, "combat_mode_free")}
                                                    </button>
                                                </div>
                                            </div>

                                            <div class="flex flex-wrap items-center gap-2">
                                                {(!summary_parts.is_empty()).then(|| view! {
                                                    <span class="rounded-md bg-panel px-2 py-0.5 text-xs font-semibold tabular-nums text-muted">
                                                        {summary_parts.join(" · ")}
                                                    </span>
                                                })}

                                                <button
                                                    type="button"
                                                    class=if d.show_details || has_custom_adjustments {
                                                        "inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-accent bg-accent-soft px-3 py-1 text-xs font-semibold text-accent"
                                                    } else {
                                                        "inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-edge bg-panel px-3 py-1 text-xs font-medium text-muted transition hover:border-accent hover:text-ink"
                                                    }
                                                    aria-expanded=d.show_details.to_string()
                                                    data-testid="combat-form-details-toggle"
                                                    on:click=move |_| draft.update(|st| st.show_details = !st.show_details)
                                                >
                                                    <span>{t(loc, "combat_composer_details_btn")}</span>
                                                    <span aria-hidden="true">{if d.show_details { "▾" } else { "▸" }}</span>
                                                </button>
                                            </div>
                                        </div>

                                        {d.show_details.then(|| view! {
                                            <div class="flex flex-col gap-2.5 rounded-lg border border-edge/80 bg-panel/70 p-2.5">
                                                <div class="grid grid-cols-3 gap-2">
                                                    <label class="flex flex-col gap-1 text-xs text-muted">
                                                        <span>{t(loc, "combat_form_ch_label")}</span>
                                                        <input
                                                            type="number"
                                                            min="0"
                                                            class="w-full rounded-lg border border-edge bg-panel-soft px-2.5 py-1.5 text-sm tabular-nums text-ink placeholder:text-muted/50"
                                                            data-testid="combat-form-ch"
                                                            placeholder="—"
                                                            prop:value=ch_input_val.clone()
                                                            on:input=move |ev| draft.update(|st| st.ch_manual_override = Some(event_target_value(&ev)))
                                                            on:keydown=move |ev| {
                                                                if ev.key() == "Enter" {
                                                                    ev.prevent_default();
                                                                    submit_draft(None);
                                                                }
                                                            }
                                                        />
                                                    </label>
                                                    <label class="flex flex-col gap-1 text-xs text-muted">
                                                        <span>{t(loc, "combat_form_damage_label")}</span>
                                                        <input
                                                            type="number"
                                                            min="0"
                                                            class="w-full rounded-lg border border-edge bg-panel-soft px-2.5 py-1.5 text-sm tabular-nums text-ink"
                                                            data-testid="combat-form-damage"
                                                            prop:value=d.damage_input.clone()
                                                            placeholder="0"
                                                            on:input=move |ev| draft.update(|st| st.damage_input = event_target_value(&ev))
                                                            on:keydown=move |ev| {
                                                                if ev.key() == "Enter" {
                                                                    ev.prevent_default();
                                                                    submit_draft(None);
                                                                }
                                                            }
                                                        />
                                                    </label>
                                                    <label class="flex flex-col gap-1 text-xs text-muted">
                                                        <span>{t(loc, "combat_form_heal_label")}</span>
                                                        <input
                                                            type="number"
                                                            min="0"
                                                            class="w-full rounded-lg border border-edge bg-panel-soft px-2.5 py-1.5 text-sm tabular-nums text-ink"
                                                            data-testid="combat-form-heal"
                                                            prop:value=d.heal_input.clone()
                                                            placeholder="0"
                                                            on:input=move |ev| draft.update(|st| st.heal_input = event_target_value(&ev))
                                                            on:keydown=move |ev| {
                                                                if ev.key() == "Enter" {
                                                                    ev.prevent_default();
                                                                    submit_draft(None);
                                                                }
                                                            }
                                                        />
                                                    </label>
                                                </div>

                                                <div class="flex flex-wrap items-center gap-2 text-xs">
                                                    <button
                                                        type="button"
                                                        class=if consumes_int {
                                                            "cursor-pointer rounded-full border border-sky-400 bg-sky-500/20 px-3 py-1 text-xs font-bold text-sky-100"
                                                        } else {
                                                            "cursor-pointer rounded-full border border-edge bg-panel-soft px-3 py-1 text-xs text-muted hover:border-accent hover:text-ink"
                                                        }
                                                        aria-pressed=consumes_int.to_string()
                                                        data-testid="combat-form-int-tool"
                                                        on:click=move |_| draft.update(|st| st.consumes_int_tool_override = Some(!consumes_int))
                                                    >
                                                        {t(loc, "combat_form_int_tool_toggle")}
                                                    </button>
                                                    {(dc.roster.extra_ch_max > 0).then(|| view! {
                                                        <button
                                                            type="button"
                                                            class=if use_extra {
                                                                "cursor-pointer rounded-full border border-sky-400 bg-sky-500/20 px-3 py-1 text-xs font-bold text-sky-100"
                                                            } else {
                                                                "cursor-pointer rounded-full border border-edge bg-panel-soft px-3 py-1 text-xs text-muted hover:border-accent hover:text-ink"
                                                            }
                                                            aria-pressed=use_extra.to_string()
                                                            data-testid="combat-form-extra-ch"
                                                            on:click=move |_| draft.update(|st| st.use_extra_ch = Some(!use_extra))
                                                        >
                                                            {t_args(loc, "combat_form_extra_ch_toggle", &[("remaining", dc.extra_ch_remaining.to_string())])}
                                                        </button>
                                                    })}
                                                </div>
                                            </div>
                                        })}

                                        {(!warnings.is_empty()).then(|| view! {
                                            <div class="flex flex-wrap gap-1.5" data-testid="combat-form-warning">
                                                {warnings.into_iter().map(|w| view! {
                                                    <span class="rounded-md border border-warn/50 bg-warn/15 px-2.5 py-0.5 text-xs font-medium text-warn">
                                                        {w}
                                                    </span>
                                                }).collect_view()}
                                            </div>
                                        })}
                                    </div>
                                }
                            }}
                        </div>
                    }
                }}
            </Show>

            {move || {
                let loc = i18n.get();
                let all_entries = entries.get();
                if all_entries.is_empty() {
                    return view! {
                        <p class="py-6 text-center text-sm text-muted">
                            {t(loc, "combat_log_empty")}
                        </p>
                    }
                    .into_any();
                }

                let groups = round_groups.get();
                let snap = snapshot.get();
                let cur_edit = edit_row.get();
                let cur_drag = dragging_entry_id.get();
                let cur_ind = drag_indicator.get();
                let cur_r = current_round.get();

                view! {
                    <div class="flex flex-col gap-3">
                        {groups.into_iter().map(|(round_num, group_entries)| {
                            let is_round_drop = cur_drag.is_some()
                                && cur_ind.as_ref().is_some_and(|i| i.target_round == round_num && i.target_entry_id.is_none());
                            let group_tid = format!("combat-log-round-{round_num}");
                            let group_for_drop = group_entries.clone();

                            view! {
                                <div
                                    class=if is_round_drop {
                                        "flex flex-col gap-2 rounded-xl border border-dashed border-accent bg-accent-soft/40 p-2.5"
                                    } else {
                                        "flex flex-col gap-2 rounded-xl border border-edge bg-panel-soft/40 p-2.5"
                                    }
                                    data-testid=group_tid
                                    on:dragover=move |ev| {
                                        ev.prevent_default();
                                        if let Some(dt) = ev.data_transfer() {
                                            dt.set_drop_effect("move");
                                        }
                                        drag_indicator.set(Some(DragIndicator {
                                            target_round: round_num,
                                            target_entry_id: None,
                                            position: DropPosition::End,
                                        }));
                                    }
                                    on:drop=move |ev| {
                                        ev.prevent_default();
                                        let dragged = dragging_entry_id.get_untracked().or_else(|| {
                                            ev.data_transfer()?.get_data("text/plain").ok().filter(|s| !s.is_empty())
                                        });
                                        if let Some(did) = dragged {
                                            let without = group_for_drop.iter().filter(|e| e.id != did).count();
                                            on_reorder_entry.run((did, round_num, without));
                                        }
                                        dragging_entry_id.set(None);
                                        drag_indicator.set(None);
                                    }
                                >
                                    <h4 class="text-[11px] font-bold uppercase tracking-widest text-muted">
                                        {t_args(loc, "combat_log_round_group", &[("round", round_num.to_string())])}
                                    </h4>

                                    {if group_entries.is_empty() {
                                        view! {
                                            <div class="rounded-lg border border-dashed border-edge py-3 text-center text-xs text-muted">
                                                {t_args(loc, "combat_log_drop_here", &[("round", round_num.to_string())])}
                                            </div>
                                        }.into_any()
                                    } else {
                                        let group_len = group_entries.len();
                                        let group_all_ids: Vec<String> = group_entries.iter().map(|e| e.id.clone()).collect();
                                        view! {
                                            <ul class="flex flex-col gap-1.5">
                                                {group_entries.into_iter().enumerate().map(|(idx_in_round, entry)| {
                                                    let eid = entry.id.clone();
                                                    let entry_tid = format!("combat-log-entry-{eid}");
                                                    let is_editing = cur_edit.as_ref().is_some_and(|er| er.entry_id == eid);

                                                    if is_editing && let Some(er) = cur_edit.clone() {
                                                        let edit_comb = snap
                                                            .combatants_by_id
                                                            .get(&er.combatant_id)
                                                            .or_else(|| snap.combatants.first())
                                                            .cloned();
                                                        if let Some(ec) = edit_comb {
                                                            let orig_same_fighter = entry.combatant_id == ec.roster.id;
                                                            let avail_extra = ec.extra_ch_remaining
                                                                + if orig_same_fighter { er.prior_extra_ch_cost } else { 0 };
                                                            let (edit_ch_val, edit_has_ch) = match parse_optional_non_neg(&er.ch_input) {
                                                                Some(v) => (v, true),
                                                                None => (0, false),
                                                            };
                                                            let edit_warns = if !er.tokens.is_empty() {
                                                                collect_warnings(
                                                                    loc,
                                                                    false,
                                                                    Some(&er.entry_id),
                                                                    &ec,
                                                                    er.round,
                                                                    &er.tokens,
                                                                    edit_ch_val,
                                                                    edit_has_ch,
                                                                    er.consumes_action,
                                                                    er.consumes_nca,
                                                                    er.consumes_int_tool,
                                                                    &all_entries,
                                                                    &snap,
                                                                )
                                                            } else {
                                                                Vec::new()
                                                            };

                                                            let editor_tid = format!("combat-log-editor-{eid}");
                                                            let up_tid = format!("combat-log-up-{eid}");
                                                            let down_tid = format!("combat-log-down-{eid}");
                                                            let skill_tid = format!("combat-edit-skill-{eid}");
                                                            let ch_tid = format!("combat-edit-ch-{eid}");
                                                            let dmg_tid = format!("combat-edit-damage-{eid}");
                                                            let heal_tid = format!("combat-edit-heal-{eid}");
                                                            let save_tid = format!("combat-edit-save-{eid}");
                                                            let cancel_tid = format!("combat-edit-cancel-{eid}");
                                                            let eid_up = eid.clone();
                                                            let eid_down = eid.clone();
                                                            let entry_round = entry.round;
                                                            let ec_for_sig = ec.clone();
                                                            let ec_sig = Signal::derive(move || ec_for_sig.clone());
                                                            let edit_tokens_empty = er.tokens.is_empty();

                                                            return view! {
                                                                <li
                                                                    class="rounded-xl border border-accent bg-panel p-3"
                                                                    data-testid=entry_tid
                                                                >
                                                                    <div class="flex flex-col gap-2.5" data-testid=editor_tid>
                                                                        <div class="flex flex-wrap items-center justify-between gap-2">
                                                                            <div class="flex flex-wrap items-center gap-1.5" role="group">
                                                                                {snap.combatants.iter().map(|c| {
                                                                                    let sel = c.roster.id == ec.roster.id;
                                                                                    let cid = c.roster.id.clone();
                                                                                    let has_ex = c.extra_ch_remaining > 0;
                                                                                    let dot = match c.roster.team {
                                                                                        TeamId::Attacker => "h-2 w-2 rounded-full bg-atk",
                                                                                        TeamId::Defender => "h-2 w-2 rounded-full bg-def",
                                                                                    };
                                                                                    view! {
                                                                                        <button
                                                                                            type="button"
                                                                                            class=if sel {
                                                                                                "inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-accent bg-accent-soft px-2.5 py-0.5 text-xs font-bold text-ink"
                                                                                            } else {
                                                                                                "inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-edge bg-panel-soft px-2.5 py-0.5 text-xs text-muted hover:text-ink"
                                                                                            }
                                                                                            on:click=move |_| edit_row.update(|opt| {
                                                                                                if let Some(st) = opt {
                                                                                                    st.combatant_id = cid.clone();
                                                                                                    st.use_extra_ch = has_ex;
                                                                                                }
                                                                                            })
                                                                                        >
                                                                                            <span class=dot aria-hidden="true" />
                                                                                            <span>{c.roster.name.clone()}</span>
                                                                                        </button>
                                                                                    }
                                                                                }).collect_view()}
                                                                            </div>

                                                                            <div class="flex items-center gap-1.5">
                                                                                <label class="inline-flex items-center gap-1 text-xs text-muted">
                                                                                    <span>"R"</span>
                                                                                    <input
                                                                                        type="number"
                                                                                        min="1"
                                                                                        max=cur_r
                                                                                        class="w-14 rounded border border-edge bg-panel-soft px-1.5 py-0.5 text-center text-xs tabular-nums text-ink"
                                                                                        prop:value=er.round.to_string()
                                                                                        on:input=move |ev| {
                                                                                            let v = event_target_value(&ev).parse::<i32>().unwrap_or(1).clamp(1, cur_r);
                                                                                            edit_row.update(|opt| if let Some(st) = opt { st.round = v; });
                                                                                        }
                                                                                    />
                                                                                </label>
                                                                                <button
                                                                                    type="button"
                                                                                    class="cursor-pointer rounded border border-edge bg-panel-soft px-2 py-0.5 text-xs text-ink disabled:opacity-40"
                                                                                    aria-label=t(loc, "combat_log_move_up_aria")
                                                                                    data-testid=up_tid
                                                                                    disabled=idx_in_round == 0
                                                                                    on:click=move |_| {
                                                                                        let target_vis = idx_in_round.saturating_sub(1);
                                                                                        let rem_count = group_len.saturating_sub(1);
                                                                                        on_reorder_entry.run((eid_up.clone(), entry_round, rem_count.saturating_sub(target_vis)));
                                                                                    }
                                                                                >
                                                                                    "↑"
                                                                                </button>
                                                                                <button
                                                                                    type="button"
                                                                                    class="cursor-pointer rounded border border-edge bg-panel-soft px-2 py-0.5 text-xs text-ink disabled:opacity-40"
                                                                                    aria-label=t(loc, "combat_log_move_down_aria")
                                                                                    data-testid=down_tid
                                                                                    disabled={idx_in_round + 1 >= group_len}
                                                                                    on:click=move |_| {
                                                                                        let rem_count = group_len.saturating_sub(1);
                                                                                        let target_vis = (idx_in_round + 1).min(rem_count);
                                                                                        on_reorder_entry.run((eid_down.clone(), entry_round, rem_count.saturating_sub(target_vis)));
                                                                                    }
                                                                                >
                                                                                    "↓"
                                                                                </button>
                                                                            </div>
                                                                        </div>

                                                                        <SkillTokenComposer
                                                                            combatant=ec_sig
                                                                            catalog_index=catalog.index.into()
                                                                            tokens=Signal::derive(move || edit_row.get().map(|s| s.tokens).unwrap_or_default())
                                                                            query=edit_query.into()
                                                                            input_test_id=skill_tid
                                                                            on_query_change=Callback::new(move |next: String| {
                                                                                edit_query.set(next);
                                                                            })
                                                                            on_add_token=Callback::new(move |(tok, _): (CombatLogToken, Option<InferredSkillDefaults>)| {
                                                                                edit_row.update(|opt| {
                                                                                    if let Some(st) = opt {
                                                                                        if tok.has_ch_cost || tok.ch_cost > 0 {
                                                                                            let cur_ch = parse_optional_non_neg(&st.ch_input).unwrap_or(0);
                                                                                            st.ch_input = (cur_ch + tok.ch_cost).to_string();
                                                                                        }
                                                                                        st.consumes_action = st.consumes_action || tok.consumes_action;
                                                                                        st.consumes_nca = st.consumes_nca || tok.consumes_nca;
                                                                                        st.is_anticipation = (st.is_anticipation || tok.is_anticipation) && st.consumes_action;
                                                                                        st.consumes_int_tool = st.consumes_int_tool || tok.consumes_int_tool;
                                                                                        st.tokens.push(tok);
                                                                                    }
                                                                                });
                                                                            })
                                                                            on_remove_token=Callback::new(move |tid: String| {
                                                                                edit_row.update(|opt| {
                                                                                    if let Some(st) = opt {
                                                                                        let removed_ch = st.tokens.iter().find(|t| t.id == tid).map(|t| t.ch_cost).unwrap_or(0);
                                                                                        st.tokens.retain(|t| t.id != tid);
                                                                                        if let Some(cur_ch) = parse_optional_non_neg(&st.ch_input) {
                                                                                            let next_ch = (cur_ch - removed_ch).max(0);
                                                                                            let any_ch = st.tokens.iter().any(|t| t.has_ch_cost || t.ch_cost > 0);
                                                                                            st.ch_input = if next_ch > 0 || any_ch {
                                                                                                next_ch.to_string()
                                                                                            } else {
                                                                                                String::new()
                                                                                            };
                                                                                        }
                                                                                    }
                                                                                });
                                                                            })
                                                                            on_change_token_cooldown=Callback::new(move |(tid, key): (String, CooldownPresetKey)| {
                                                                                edit_row.update(|opt| {
                                                                                    if let Some(st) = opt {
                                                                                        for t in &mut st.tokens {
                                                                                            if t.id == tid {
                                                                                                t.cooldown_spec = cooldown_preset(key);
                                                                                            }
                                                                                        }
                                                                                    }
                                                                                });
                                                                            })
                                                                            on_change_token_duration=Callback::new(move |(tid, spec): (String, DurationSpec)| {
                                                                                edit_row.update(|opt| {
                                                                                    if let Some(st) = opt {
                                                                                        for t in &mut st.tokens {
                                                                                            if t.id == tid {
                                                                                                t.duration_spec = spec;
                                                                                            }
                                                                                        }
                                                                                    }
                                                                                });
                                                                            })
                                                                            on_submit_immediate=Callback::new(move |pending: Option<CombatLogToken>| {
                                                                                submit_edit_row(Some(pending));
                                                                            })
                                                                            on_escape=Callback::new(move |_| edit_row.set(None))
                                                                        />

                                                                        <div class="grid grid-cols-3 gap-2">
                                                                            <label class="flex flex-col gap-1 text-xs text-muted">
                                                                                <span>{t(loc, "combat_form_ch_label")}</span>
                                                                                <input
                                                                                    type="number"
                                                                                    min="0"
                                                                                    placeholder="—"
                                                                                    class="w-full rounded border border-edge bg-panel-soft px-2 py-1 text-xs tabular-nums text-ink placeholder:text-muted/50"
                                                                                    data-testid=ch_tid
                                                                                    prop:value=er.ch_input.clone()
                                                                                    on:input=move |ev| edit_row.update(|opt| if let Some(st) = opt { st.ch_input = event_target_value(&ev); })
                                                                                    on:keydown=move |ev| {
                                                                                        if ev.key() == "Enter" { ev.prevent_default(); submit_edit_row(None); }
                                                                                        else if ev.key() == "Escape" { ev.prevent_default(); edit_row.set(None); }
                                                                                    }
                                                                                />
                                                                            </label>
                                                                            <label class="flex flex-col gap-1 text-xs text-muted">
                                                                                <span>{t(loc, "combat_form_damage_label")}</span>
                                                                                <input
                                                                                    type="number"
                                                                                    min="0"
                                                                                    class="w-full rounded border border-edge bg-panel-soft px-2 py-1 text-xs tabular-nums text-ink"
                                                                                    data-testid=dmg_tid
                                                                                    prop:value=er.damage_input.clone()
                                                                                    on:input=move |ev| edit_row.update(|opt| if let Some(st) = opt { st.damage_input = event_target_value(&ev); })
                                                                                    on:keydown=move |ev| {
                                                                                        if ev.key() == "Enter" { ev.prevent_default(); submit_edit_row(None); }
                                                                                        else if ev.key() == "Escape" { ev.prevent_default(); edit_row.set(None); }
                                                                                    }
                                                                                />
                                                                            </label>
                                                                            <label class="flex flex-col gap-1 text-xs text-muted">
                                                                                <span>{t(loc, "combat_form_heal_label")}</span>
                                                                                <input
                                                                                    type="number"
                                                                                    min="0"
                                                                                    class="w-full rounded border border-edge bg-panel-soft px-2 py-1 text-xs tabular-nums text-ink"
                                                                                    data-testid=heal_tid
                                                                                    prop:value=er.heal_input.clone()
                                                                                    on:input=move |ev| edit_row.update(|opt| if let Some(st) = opt { st.heal_input = event_target_value(&ev); })
                                                                                    on:keydown=move |ev| {
                                                                                        if ev.key() == "Enter" { ev.prevent_default(); submit_edit_row(None); }
                                                                                        else if ev.key() == "Escape" { ev.prevent_default(); edit_row.set(None); }
                                                                                    }
                                                                                />
                                                                            </label>
                                                                        </div>

                                                                        <div class="flex flex-wrap items-center gap-3 text-xs text-ink">
                                                                            <label class="inline-flex cursor-pointer items-center gap-1.5">
                                                                                <input
                                                                                    type="checkbox"
                                                                                    prop:checked=!er.consumes_action
                                                                                    on:change=move |ev| {
                                                                                        let checked = event_target_checked(&ev);
                                                                                        edit_row.update(|opt| if let Some(st) = opt { st.consumes_action = !checked; });
                                                                                    }
                                                                                />
                                                                                <span>{t(loc, "combat_form_no_action_toggle")}</span>
                                                                            </label>
                                                                            <label class="inline-flex cursor-pointer items-center gap-1.5">
                                                                                <input
                                                                                    type="checkbox"
                                                                                    prop:checked=er.consumes_nca
                                                                                    on:change=move |ev| {
                                                                                        let checked = event_target_checked(&ev);
                                                                                        edit_row.update(|opt| if let Some(st) = opt { st.consumes_nca = checked; });
                                                                                    }
                                                                                />
                                                                                <span>{t(loc, "combat_form_nca_counted_toggle")}</span>
                                                                            </label>
                                                                            <label class="inline-flex cursor-pointer items-center gap-1.5">
                                                                                <input
                                                                                    type="checkbox"
                                                                                    prop:checked=er.is_anticipation
                                                                                    on:change=move |ev| {
                                                                                        let checked = event_target_checked(&ev);
                                                                                        edit_row.update(|opt| {
                                                                                            if let Some(st) = opt {
                                                                                                st.is_anticipation = checked;
                                                                                                if checked {
                                                                                                    st.consumes_action = true;
                                                                                                    st.consumes_nca = false;
                                                                                                }
                                                                                            }
                                                                                        });
                                                                                    }
                                                                                />
                                                                                <span>{t(loc, "combat_form_anticipation_toggle")}</span>
                                                                            </label>
                                                                            <label class="inline-flex cursor-pointer items-center gap-1.5">
                                                                                <input
                                                                                    type="checkbox"
                                                                                    prop:checked=er.consumes_int_tool
                                                                                    on:change=move |ev| {
                                                                                        let checked = event_target_checked(&ev);
                                                                                        edit_row.update(|opt| if let Some(st) = opt { st.consumes_int_tool = checked; });
                                                                                    }
                                                                                />
                                                                                <span>{t(loc, "combat_form_int_tool_toggle")}</span>
                                                                            </label>
                                                                            {(ec.roster.extra_ch_max > 0).then(|| view! {
                                                                                <label class="inline-flex cursor-pointer items-center gap-1.5">
                                                                                    <input
                                                                                        type="checkbox"
                                                                                        prop:checked=er.use_extra_ch
                                                                                        on:change=move |ev| {
                                                                                            let checked = event_target_checked(&ev);
                                                                                            edit_row.update(|opt| if let Some(st) = opt { st.use_extra_ch = checked; });
                                                                                        }
                                                                                    />
                                                                                    <span>
                                                                                        {t_args(loc, "combat_form_extra_ch_toggle", &[("remaining", avail_extra.to_string())])}
                                                                                    </span>
                                                                                </label>
                                                                            })}
                                                                        </div>

                                                                        {(!edit_warns.is_empty()).then(|| view! {
                                                                            <div class="flex flex-wrap gap-1.5">
                                                                                {edit_warns.into_iter().map(|w| view! {
                                                                                    <span class="rounded-md border border-warn/50 bg-warn/15 px-2 py-0.5 text-xs text-warn">{w}</span>
                                                                                }).collect_view()}
                                                                            </div>
                                                                        })}

                                                                        <div class="flex items-center gap-2">
                                                                            <button
                                                                                type="button"
                                                                                class="cursor-pointer rounded-lg border border-accent bg-accent px-3 py-1 text-xs font-bold text-bg disabled:opacity-40"
                                                                                data-testid=save_tid
                                                                                disabled=move || edit_tokens_empty && edit_query.get().trim().is_empty()
                                                                                on:click=move |_| submit_edit_row(None)
                                                                            >
                                                                                {t(loc, "combat_form_submit_edit")}
                                                                            </button>
                                                                            <button
                                                                                type="button"
                                                                                class="cursor-pointer rounded-lg border border-edge bg-panel-soft px-3 py-1 text-xs text-ink"
                                                                                data-testid=cancel_tid
                                                                                on:click=move |_| edit_row.set(None)
                                                                            >
                                                                                {t(loc, "combat_form_cancel")}
                                                                            </button>
                                                                        </div>
                                                                    </div>
                                                                </li>
                                                            }.into_any();
                                                        }
                                                    }

                                                    let fighter = snap.combatants_by_id.get(&entry.combatant_id);
                                                    let is_dragging_row = cur_drag.as_deref() == Some(eid.as_str());
                                                    let is_drop_before = cur_drag.as_deref().is_some_and(|d| d != eid)
                                                        && cur_ind.as_ref().is_some_and(|i| i.target_entry_id.as_deref() == Some(eid.as_str()) && i.position == DropPosition::Before);
                                                    let is_drop_after = cur_drag.as_deref().is_some_and(|d| d != eid)
                                                        && cur_ind.as_ref().is_some_and(|i| i.target_entry_id.as_deref() == Some(eid.as_str()) && i.position == DropPosition::After);

                                                    let row_cls = format!(
                                                        "flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-panel px-2.5 py-2 text-xs transition {} {} {}",
                                                        if is_dragging_row { "opacity-40 border-accent" } else { "border-edge" },
                                                        if is_drop_before { "border-t-2 border-t-accent" } else { "" },
                                                        if is_drop_after { "border-b-2 border-b-accent" } else { "" },
                                                    );

                                                    let drag_tid = format!("combat-log-drag-{eid}");
                                                    let nca_tid = format!("combat-log-nca-toggle-{eid}");
                                                    let ant_tid = format!("combat-log-anticipation-toggle-{eid}");
                                                    let edit_tid = format!("combat-log-edit-{eid}");
                                                    let del_tid = format!("combat-log-delete-{eid}");

                                                    let eid_drag = eid.clone();
                                                    let eid_over = eid.clone();
                                                    let eid_drop = eid.clone();
                                                    let ids_for_drop = group_all_ids.clone();
                                                    let entry_click = entry.clone();
                                                    let entry_ch = entry.clone();
                                                    let entry_dmg = entry.clone();
                                                    let entry_heal = entry.clone();
                                                    let entry_nca = entry.clone();
                                                    let entry_ant = entry.clone();
                                                    let entry_edit = entry.clone();
                                                    let eid_del = eid.clone();

                                                    let has_tokens = entry.tokens.as_ref().is_some_and(|t| !t.is_empty());
                                                    let fallback_cd = (!has_tokens && entry.cooldown_spec.kind != CooldownKind::None)
                                                        .then(|| format_cooldown_spec_short(entry.cooldown_spec));
                                                    let fallback_dur = (!has_tokens && entry.duration_spec.kind != DurationKind::None)
                                                        .then(|| format_duration_spec_short(entry.duration_spec, loc));

                                                    view! {
                                                        <li
                                                            draggable="true"
                                                            class=row_cls
                                                            data-testid=entry_tid
                                                            on:dragstart=move |ev| {
                                                                if let Some(dt) = ev.data_transfer() {
                                                                    dt.set_effect_allowed("move");
                                                                    let _ = dt.set_data("text/plain", &eid_drag);
                                                                }
                                                                dragging_entry_id.set(Some(eid_drag.clone()));
                                                            }
                                                            on:dragend=move |_| {
                                                                dragging_entry_id.set(None);
                                                                drag_indicator.set(None);
                                                            }
                                                            on:dragover=move |ev| {
                                                                ev.prevent_default();
                                                                if let Some(dt) = ev.data_transfer() {
                                                                    dt.set_drop_effect("move");
                                                                }
                                                                let pos = ev
                                                                    .current_target()
                                                                    .and_then(|t| wasm_bindgen::JsCast::dyn_into::<web_sys::Element>(t).ok())
                                                                    .map(|el| {
                                                                        let rect = el.get_bounding_client_rect();
                                                                        if (ev.client_y() as f64) < rect.top() + rect.height() / 2.0 {
                                                                            DropPosition::Before
                                                                        } else {
                                                                            DropPosition::After
                                                                        }
                                                                    })
                                                                    .unwrap_or(DropPosition::Before);
                                                                drag_indicator.set(Some(DragIndicator {
                                                                    target_round: round_num,
                                                                    target_entry_id: Some(eid_over.clone()),
                                                                    position: pos,
                                                                }));
                                                            }
                                                            on:drop=move |ev| {
                                                                ev.prevent_default();
                                                                ev.stop_propagation();
                                                                let dragged = dragging_entry_id.get_untracked().or_else(|| {
                                                                    ev.data_transfer()?.get_data("text/plain").ok().filter(|s| !s.is_empty())
                                                                });
                                                                if let Some(did) = dragged
                                                                    && did != eid_drop
                                                                {
                                                                    let pos = ev
                                                                        .current_target()
                                                                        .and_then(|t| wasm_bindgen::JsCast::dyn_into::<web_sys::Element>(t).ok())
                                                                        .map(|el| {
                                                                            let rect = el.get_bounding_client_rect();
                                                                            if (ev.client_y() as f64) < rect.top() + rect.height() / 2.0 {
                                                                                DropPosition::Before
                                                                            } else {
                                                                                DropPosition::After
                                                                            }
                                                                        })
                                                                        .unwrap_or(DropPosition::Before);
                                                                    let without: Vec<&String> = ids_for_drop.iter().filter(|id| *id != &did).collect();
                                                                    let target_vis = without.iter().position(|id| *id == &eid_drop);
                                                                    let insert_vis = match target_vis {
                                                                        None => 0,
                                                                        Some(v) => if pos == DropPosition::Before { v } else { v + 1 },
                                                                    };
                                                                    let canonical_idx = without.len().saturating_sub(insert_vis);
                                                                    on_reorder_entry.run((did, round_num, canonical_idx));
                                                                }
                                                                dragging_entry_id.set(None);
                                                                drag_indicator.set(None);
                                                            }
                                                        >
                                                            <div class="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                                                                <span
                                                                    class="cursor-grab select-none text-muted"
                                                                    title=t(loc, "combat_log_drag_aria")
                                                                    aria-hidden="true"
                                                                    data-testid=drag_tid
                                                                >
                                                                    "⋮⋮"
                                                                </span>
                                                                <span class="rounded bg-panel-soft px-1.5 py-0.5 font-mono text-[10px] font-bold text-muted">
                                                                    {format!("R{}", entry.round)}
                                                                </span>
                                                                {fighter.map(|f| {
                                                                    let dot = match f.roster.team {
                                                                        TeamId::Attacker => "h-2 w-2 rounded-full bg-atk",
                                                                        TeamId::Defender => "h-2 w-2 rounded-full bg-def",
                                                                    };
                                                                    view! { <span class=dot aria-hidden="true" /> }
                                                                })}
                                                                <strong class="font-bold text-ink">
                                                                    {fighter.map(|f| f.roster.name.clone()).unwrap_or_else(|| entry.combatant_id.clone())}
                                                                </strong>

                                                                <div
                                                                    class="flex cursor-pointer flex-wrap items-center gap-1"
                                                                    on:click=move |_| open_inline_edit(&entry_click)
                                                                >
                                                                    {if let Some(tokens) = &entry.tokens
                                                                        && !tokens.is_empty()
                                                                    {
                                                                        tokens.iter().enumerate().map(|(t_idx, tok)| {
                                                                            let tok_tid = format!("combat-log-token-{}-{}", eid, tok.id);
                                                                            view! {
                                                                                <span class="inline-flex items-center gap-1">
                                                                                    {(t_idx > 0).then(|| view! { <span class="text-muted" aria-hidden="true">"+"</span> })}
                                                                                    <span class=token_chip_classes(tok.kind) data-testid=tok_tid>
                                                                                        <span>{tok.label.clone()}</span>
                                                                                        {(tok.duration_spec.kind != DurationKind::None).then(|| view! {
                                                                                            <span class="rounded bg-amber-500/25 px-1 text-[10px] font-bold text-amber-200">
                                                                                                {format_duration_spec_short(tok.duration_spec, loc)}
                                                                                            </span>
                                                                                        })}
                                                                                        {(tok.cooldown_spec.kind != CooldownKind::None).then(|| view! {
                                                                                            <span class="rounded bg-panel/80 px-1 text-[10px] font-bold text-accent">
                                                                                                {format_cooldown_spec_short(tok.cooldown_spec)}
                                                                                            </span>
                                                                                        })}
                                                                                    </span>
                                                                                </span>
                                                                            }
                                                                        }).collect_view().into_any()
                                                                    } else {
                                                                        view! { <span class="text-ink">{entry.skill_name.clone()}</span> }.into_any()
                                                                    }}
                                                                </div>
                                                            </div>

                                                            <div class="flex flex-wrap items-center gap-1.5">
                                                                {if entry.ch_cost > 0 || entry.extra_ch_cost > 0 {
                                                                    Some(view! {
                                                                        <button
                                                                            type="button"
                                                                            class="cursor-pointer rounded-md bg-sky-500/20 px-2 py-0.5 font-semibold tabular-nums text-sky-300 hover:bg-sky-500/30"
                                                                            on:click=move |_| open_inline_edit(&entry_ch)
                                                                        >
                                                                            {format!("-{} CH", entry.ch_cost + entry.extra_ch_cost)}
                                                                        </button>
                                                                    }.into_any())
                                                                } else if entry.has_ch_cost {
                                                                    let zero_ch_tid = format!("combat-log-zero-ch-{eid}");
                                                                    Some(view! {
                                                                        <button
                                                                            type="button"
                                                                            class="cursor-pointer rounded-md border border-sky-400/40 bg-sky-500/10 px-2 py-0.5 font-semibold tabular-nums text-sky-200 hover:bg-sky-500/20"
                                                                            data-testid=zero_ch_tid
                                                                            on:click=move |_| open_inline_edit(&entry_ch)
                                                                        >
                                                                            "0 CH"
                                                                        </button>
                                                                    }.into_any())
                                                                } else {
                                                                    None
                                                                }}
                                                                {(entry.damage_taken > 0).then(|| view! {
                                                                    <button
                                                                        type="button"
                                                                        class="cursor-pointer rounded-md bg-err/20 px-2 py-0.5 font-semibold tabular-nums text-red-300 hover:bg-err/30"
                                                                        on:click=move |_| open_inline_edit(&entry_dmg)
                                                                    >
                                                                        {format!("-{} VIT", entry.damage_taken)}
                                                                    </button>
                                                                })}
                                                                {entry.heal_amount.filter(|&h| h > 0).map(|h| view! {
                                                                    <button
                                                                        type="button"
                                                                        class="cursor-pointer rounded-md bg-ok/20 px-2 py-0.5 font-semibold tabular-nums text-ok hover:bg-ok/30"
                                                                        on:click=move |_| open_inline_edit(&entry_heal)
                                                                    >
                                                                        {format!("+{h} VIT")}
                                                                    </button>
                                                                })}
                                                                {fallback_dur.map(|dur_txt| view! {
                                                                    <span class="rounded-md bg-amber-500/20 px-2 py-0.5 font-semibold text-amber-200">
                                                                        {dur_txt}
                                                                    </span>
                                                                })}
                                                                {fallback_cd.map(|cd_txt| view! {
                                                                    <span class="rounded-md bg-accent-soft px-2 py-0.5 font-semibold text-accent">
                                                                        {cd_txt}
                                                                    </span>
                                                                })}
                                                                {entry.is_anticipation.then(|| {
                                                                    let e_ant = entry_ant.clone();
                                                                    view! {
                                                                        <button
                                                                            type="button"
                                                                            class="cursor-pointer rounded-md bg-amber-500/20 px-2 py-0.5 font-semibold text-amber-200 hover:bg-amber-500/30"
                                                                            title=t(loc, "combat_log_anticipation_toggle_hint")
                                                                            data-testid=ant_tid
                                                                            on:click=move |_| toggle_row_anticipation(e_ant.clone())
                                                                        >
                                                                            {t(loc, "combat_mode_anticipation")}
                                                                        </button>
                                                                    }
                                                                })}
                                                                {if entry.consumes_nca {
                                                                    let e_nca = entry_nca.clone();
                                                                    Some(view! {
                                                                        <button
                                                                            type="button"
                                                                            class="cursor-pointer rounded-md bg-purple-500/25 px-2 py-0.5 font-semibold text-purple-200 hover:bg-purple-500/35"
                                                                            title=t(loc, "combat_log_nca_toggle_to_free_hint")
                                                                            data-testid=nca_tid
                                                                            on:click=move |_| toggle_row_nca(e_nca.clone())
                                                                        >
                                                                            {t(loc, "combat_mode_nca")}
                                                                        </button>
                                                                    }.into_any())
                                                                } else if !entry.consumes_action {
                                                                    let e_nca = entry_nca.clone();
                                                                    Some(view! {
                                                                        <button
                                                                            type="button"
                                                                            class="cursor-pointer rounded-md bg-emerald-500/20 px-2 py-0.5 font-semibold text-emerald-200 hover:bg-emerald-500/30"
                                                                            title=t(loc, "combat_log_nca_toggle_to_counted_hint")
                                                                            data-testid=nca_tid
                                                                            on:click=move |_| toggle_row_nca(e_nca.clone())
                                                                        >
                                                                            {t(loc, "combat_mode_free")}
                                                                        </button>
                                                                    }.into_any())
                                                                } else {
                                                                    None
                                                                }}
                                                                {entry.consumes_int_tool.then(|| view! {
                                                                    <span class="rounded-md border border-edge bg-panel-soft px-2 py-0.5 text-muted">
                                                                        {t(loc, "combat_log_int_tag")}
                                                                    </span>
                                                                })}
                                                                {entry.is_flee_action.then(|| view! {
                                                                    <span class="rounded-md bg-err/20 px-2 py-0.5 font-semibold text-red-300">
                                                                        {t(loc, "combat_log_flee_tag")}
                                                                    </span>
                                                                })}

                                                                <div class="flex items-center gap-1">
                                                                    <button
                                                                        type="button"
                                                                        class="cursor-pointer rounded border border-edge bg-panel-soft px-1.5 py-0.5 text-muted hover:border-accent hover:text-ink"
                                                                        aria-label=t(loc, "combat_log_edit_aria")
                                                                        data-testid=edit_tid
                                                                        on:click=move |_| open_inline_edit(&entry_edit)
                                                                    >
                                                                        "✎"
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        class="cursor-pointer rounded border border-edge bg-panel-soft px-1.5 py-0.5 text-muted hover:border-err hover:text-red-300"
                                                                        aria-label=t(loc, "combat_log_delete_aria")
                                                                        data-testid=del_tid
                                                                        on:click=move |_| on_delete_entry.run(eid_del.clone())
                                                                    >
                                                                        "✕"
                                                                    </button>
                                                                </div>
                                                            </div>
                                                        </li>
                                                    }.into_any()
                                                }).collect_view()}
                                            </ul>
                                        }.into_any()
                                    }}
                                </div>
                            }
                        }).collect_view()}
                    </div>
                }
                .into_any()
            }}
        </section>
    }
}
