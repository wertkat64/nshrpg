use leptos::prelude::*;

use crate::catalog::loader::use_catalog;
use crate::catalog::requirements::{IndexMarkdownResolver, to_catalog_technique_summary};
use crate::i18n::{
    get_localized_markdown_template, t, t_args, translate_markdown_error,
    translate_markdown_warning, translate_ninja_rank_display, translate_rank_label,
    translate_technique_category, translate_technique_effect_type, translate_technique_rank,
    use_i18n,
};
use crate::rules::{
    CharacterDraft, CharacterTechnique, FormulaEvaluationResult,
    MAX_TOTAL_VALUE, STAT_KEYS, calculate_character_stats, evaluate_technique_formula,
    format_stat_value, format_total_points, parse_character_markdown,
};
use crate::stats::rank_badge_classes;

#[cfg_attr(not(target_arch = "wasm32"), allow(dead_code))]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ModalFileErrorCode {
    FileTooLarge,
    FileReadError,
}

#[component]
pub fn MarkdownImportModal(
    is_open: Signal<bool>,
    on_close: Callback<()>,
    on_copy_template: Callback<()>,
    on_load_into_editor: Callback<CharacterDraft>,
    on_save_direct_to_dashboard: Callback<CharacterDraft>,
) -> impl IntoView {
    let i18n = use_i18n();
    let catalog = use_catalog();

    let raw_markdown = RwSignal::new(String::new());
    let file_error: RwSignal<Option<ModalFileErrorCode>> = RwSignal::new(None);

    Effect::new(move |_| {
        if is_open.get() {
            catalog.ensure_loaded();
        }
    });

    let parse_result = Memo::new(move |_| {
        let raw = raw_markdown.get();
        if raw.is_empty() {
            return None;
        }
        let cat_idx = catalog.index.get();
        let res = if let Some(idx) = cat_idx.as_ref() {
            let resolver = IndexMarkdownResolver(idx.as_ref());
            parse_character_markdown(&raw, Some(&resolver))
        } else {
            parse_character_markdown(&raw, None)
        };
        Some(res)
    });

    let can_import = Signal::derive(move || parse_result.get().is_some_and(|r| r.ok));

    let handle_close = move || {
        file_error.set(None);
        on_close.run(());
    };

    let handle_file_change = move |ev: web_sys::Event| {
        #[cfg(target_arch = "wasm32")]
        {
            use crate::rules::MAX_MARKDOWN_LENGTH;
            use wasm_bindgen::JsCast;
            use wasm_bindgen::closure::Closure;

            file_error.set(None);
            let Some(target) = ev.target() else { return };
            let Ok(input) = target.dyn_into::<web_sys::HtmlInputElement>() else {
                return;
            };
            let Some(files) = input.files() else { return };
            let Some(file) = files.get(0) else { return };

            if (file.size() as usize) > MAX_MARKDOWN_LENGTH * 2 {
                file_error.set(Some(ModalFileErrorCode::FileTooLarge));
                input.set_value("");
                return;
            }

            let Ok(reader) = web_sys::FileReader::new() else {
                file_error.set(Some(ModalFileErrorCode::FileReadError));
                return;
            };
            let reader_clone = reader.clone();
            let onload = Closure::<dyn FnMut()>::new(move || {
                if let Ok(val) = reader_clone.result()
                    && let Some(text) = val.as_string()
                {
                    raw_markdown.set(text);
                } else {
                    file_error.set(Some(ModalFileErrorCode::FileReadError));
                }
            });
            let onerror = Closure::<dyn FnMut()>::new(move || {
                file_error.set(Some(ModalFileErrorCode::FileReadError));
            });
            reader.set_onload(Some(onload.as_ref().unchecked_ref()));
            reader.set_onerror(Some(onerror.as_ref().unchecked_ref()));
            onload.forget();
            onerror.forget();
            let _ = reader.read_as_text_with_label(&file, "utf-8");
            input.set_value("");
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let _ = ev;
        }
    };

    view! {
        <Show when=move || is_open.get()>
            <div
                class="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
                role="presentation"
                on:keydown=move |ev| {
                    if ev.key() == "Escape" {
                        handle_close();
                    }
                }
                on:click=move |ev| {
                    if ev.target() == ev.current_target() {
                        handle_close();
                    }
                }
            >
                <div
                    class="flex max-h-[90vh] w-full max-w-5xl flex-col gap-3 rounded-xl border border-edge bg-panel p-4 shadow-2xl"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="md-modal-title"
                    data-testid="md-import-modal"
                >
                    <div class="flex items-center justify-between gap-3 border-b border-edge pb-2.5">
                        <h2
                            id="md-modal-title"
                            class="text-sm font-bold uppercase tracking-wider text-accent"
                        >
                            {move || t(i18n.get(), "md_modal_title")}
                        </h2>
                        <button
                            type="button"
                            class="cursor-pointer rounded-lg border border-edge bg-panel-soft px-3 py-1 text-xs font-medium text-ink transition hover:border-accent"
                            data-testid="md-close-btn"
                            on:click=move |_| handle_close()
                        >
                            {move || t(i18n.get(), "md_modal_close")}
                        </button>
                    </div>

                    <div class="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            class="cursor-pointer rounded-lg border border-edge bg-panel-soft px-3 py-1.5 text-xs font-medium text-ink transition hover:border-accent"
                            data-testid="md-copy-template-btn"
                            on:click=move |_| on_copy_template.run(())
                        >
                            {move || t(i18n.get(), "md_modal_copy_template")}
                        </button>
                        <button
                            type="button"
                            class="cursor-pointer rounded-lg border border-edge bg-panel-soft px-3 py-1.5 text-xs font-medium text-ink transition hover:border-accent"
                            data-testid="md-insert-template-btn"
                            on:click=move |_| {
                                file_error.set(None);
                                raw_markdown.set(get_localized_markdown_template(i18n.get()));
                            }
                        >
                            {move || t(i18n.get(), "md_modal_insert_template")}
                        </button>
                        <label class="cursor-pointer rounded-lg border border-edge bg-panel-soft px-3 py-1.5 text-xs font-medium text-ink transition hover:border-accent">
                            {move || t(i18n.get(), "md_modal_upload_label")}
                            <input
                                type="file"
                                accept=".md,.markdown,.txt"
                                class="sr-only"
                                data-testid="md-file-input"
                                on:change=handle_file_change
                            />
                        </label>
                    </div>

                    {move || {
                        let loc = i18n.get();
                        file_error.get().map(|err| view! {
                            <div class="text-xs font-medium text-red-300" role="alert">
                                {match err {
                                    ModalFileErrorCode::FileTooLarge => t(loc, "notice_file_too_large"),
                                    ModalFileErrorCode::FileReadError => t(loc, "notice_file_read_error"),
                                }}
                            </div>
                        })
                    }}

                    <div class="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto lg:grid-cols-2">
                        <div class="flex flex-col gap-1.5">
                            <label class="text-xs font-medium text-muted" for="md-import-textarea">
                                {move || t(i18n.get(), "md_modal_textarea_label")}
                            </label>
                            <textarea
                                id="md-import-textarea"
                                class="min-h-[300px] flex-1 rounded-lg border border-edge bg-panel-soft p-3 font-mono text-xs text-ink placeholder:text-muted/60"
                                rows="14"
                                data-testid="md-textarea"
                                prop:value=move || raw_markdown.get()
                                placeholder=move || t(i18n.get(), "md_modal_textarea_placeholder")
                                on:input=move |ev| {
                                    file_error.set(None);
                                    raw_markdown.set(event_target_value(&ev));
                                }
                            />
                        </div>

                        <div
                            class="flex flex-col gap-3 rounded-xl border border-edge bg-panel-soft p-3.5"
                            data-testid="md-preview"
                        >
                            <h3 class="text-xs font-bold uppercase tracking-wider text-accent">
                                {move || t(i18n.get(), "md_modal_preview_heading")}
                            </h3>

                            {move || {
                                let loc = i18n.get();
                                let Some(parsed) = parse_result.get() else {
                                    return view! {
                                        <p class="text-xs text-muted">
                                            {t(loc, "md_modal_preview_empty_hint")}
                                        </p>
                                    }
                                    .into_any();
                                };

                                let preview_calc = parsed
                                    .ok
                                    .then(|| calculate_character_stats(parsed.draft.stats));
                                let cat_idx = catalog.index.get();

                                view! {
                                    <div class="flex flex-col gap-3 text-xs">
                                        {(!parsed.errors.is_empty()).then(|| view! {
                                            <div class="rounded-lg border border-err/50 bg-err/10 p-2.5 text-red-200" data-testid="md-errors">
                                                <strong class="block mb-1">{t(loc, "md_modal_errors_heading")}</strong>
                                                <ul class="list-disc pl-4 space-y-0.5">
                                                    {parsed.errors.iter().map(|e| view! {
                                                        <li>{translate_markdown_error(loc, e)}</li>
                                                    }).collect_view()}
                                                </ul>
                                            </div>
                                        })}

                                        {(!parsed.warnings.is_empty()).then(|| view! {
                                            <div class="rounded-lg border border-warn/50 bg-warn/10 p-2.5 text-yellow-200" data-testid="md-warnings">
                                                <strong class="block mb-1">{t(loc, "md_modal_warnings_heading")}</strong>
                                                <ul class="list-disc pl-4 space-y-0.5">
                                                    {parsed.warnings.iter().map(|w| view! {
                                                        <li>{translate_markdown_warning(loc, w)}</li>
                                                    }).collect_view()}
                                                </ul>
                                            </div>
                                        })}

                                        {preview_calc.map(|calc| {
                                            let meta_parts: Vec<String> = [
                                                parsed.draft.profile.village.clone(),
                                                translate_ninja_rank_display(loc, &parsed.draft.profile.ninja_rank),
                                                parsed.draft.profile.specialty.clone(),
                                            ]
                                            .into_iter()
                                            .filter(|s| !s.trim().is_empty())
                                            .collect();

                                            view! {
                                                <div class="flex flex-col gap-1.5 rounded-lg border border-edge bg-panel p-3">
                                                    <strong class="text-sm text-ink">
                                                        {if parsed.draft.profile.name.is_empty() {
                                                            t(loc, "default_character_name")
                                                        } else {
                                                            parsed.draft.profile.name.clone()
                                                        }}
                                                    </strong>
                                                    <div class="flex flex-wrap items-center gap-1.5">
                                                        <span class=rank_badge_classes(calc.rank.code)>
                                                            {translate_rank_label(loc, calc.rank.code)}
                                                        </span>
                                                        <span class="rounded-full border border-edge bg-panel-soft px-2 py-0.5 tabular-nums text-ink">
                                                            {format!("{} / {}", format_total_points(calc.total), format_total_points(MAX_TOTAL_VALUE))}
                                                        </span>
                                                        <span class=if calc.is_valid {
                                                            "rounded-full border border-ok/40 bg-ok/10 px-2 py-0.5 font-semibold text-ok"
                                                        } else {
                                                            "rounded-full border border-err/40 bg-err/10 px-2 py-0.5 font-semibold text-red-300"
                                                        }>
                                                            {if calc.is_valid { t(loc, "dashboard_valid_badge") } else { t(loc, "dashboard_invalid_badge") }}
                                                        </span>
                                                    </div>
                                                    {(!meta_parts.is_empty()).then(|| view! {
                                                        <p class="text-muted">{meta_parts.join(" · ")}</p>
                                                    })}
                                                </div>

                                                <div class="flex flex-col gap-1.5">
                                                    <span class="text-muted">
                                                        {t_args(loc, "md_modal_stats_summary", &[("count", parsed.recognized_stats_count.to_string())])}
                                                    </span>
                                                    <div class="grid grid-cols-4 gap-1.5">
                                                        {STAT_KEYS.into_iter().map(|k| view! {
                                                            <div class="rounded-lg border border-edge bg-panel px-2 py-1 text-center">
                                                                <span class="block text-[10px] text-muted">{k.as_str()}</span>
                                                                <strong class="tabular-nums text-ink">
                                                                    {format_stat_value(parsed.draft.stats.get(k))}
                                                                </strong>
                                                            </div>
                                                        }).collect_view()}
                                                    </div>
                                                </div>

                                                <div class="flex flex-col gap-1.5">
                                                    <span class="text-muted">
                                                        {t_args(loc, "md_modal_techniques_summary", &[("count", parsed.recognized_techniques_count.to_string())])}
                                                    </span>
                                                    {if parsed.draft.techniques.is_empty() {
                                                        view! { <p class="text-muted">{t(loc, "md_modal_no_techniques")}</p> }.into_any()
                                                    } else {
                                                        view! {
                                                            <ul class="flex flex-col gap-1.5">
                                                                {parsed.draft.techniques.iter().map(|tech| match tech {
                                                                    CharacterTechnique::Catalog(r) => {
                                                                        let resolved = cat_idx.as_ref().and_then(|idx| idx.by_id.get(&r.catalog_id));
                                                                        let summary = resolved.map(to_catalog_technique_summary);
                                                                        let eval = summary.as_ref().map(|s| evaluate_technique_formula(&s.primary_formula, parsed.draft.stats));
                                                                        let name = resolved.map(|t| t.name.clone()).or_else(|| (!r.cached_name.is_empty()).then(|| r.cached_name.clone())).unwrap_or_else(|| r.catalog_id.clone());
                                                                        view! {
                                                                            <li class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-edge bg-panel px-2.5 py-1.5">
                                                                                <div>
                                                                                    <strong class="text-ink">{name}</strong>
                                                                                    " "
                                                                                    <span class="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent">
                                                                                        {t(loc, "md_preview_catalog_badge")}
                                                                                    </span>
                                                                                    {summary.as_ref().map(|s| view! {
                                                                                        <span class="ml-1 text-muted">
                                                                                            {format!("({})", t_args(loc, "md_preview_tech_meta", &[
                                                                                                ("category", translate_technique_category(loc, s.category)),
                                                                                                ("rank", translate_technique_rank(loc, s.rank)),
                                                                                            ]))}
                                                                                        </span>
                                                                                    })}
                                                                                </div>
                                                                                {summary.as_ref().zip(eval).and_then(|(s, ev)| match ev {
                                                                                    FormulaEvaluationResult::Ok { formatted_value, .. } => Some(view! {
                                                                                        <span class="rounded-md bg-accent-soft px-2 py-0.5 font-bold text-accent">
                                                                                            {t_args(loc, "technique_calc_value", &[
                                                                                                ("effectType", translate_technique_effect_type(loc, s.effect_type)),
                                                                                                ("value", formatted_value),
                                                                                            ])}
                                                                                        </span>
                                                                                    }),
                                                                                    _ => None,
                                                                                })}
                                                                            </li>
                                                                        }.into_any()
                                                                    }
                                                                    CharacterTechnique::Custom(c) => {
                                                                        let eval = evaluate_technique_formula(&c.formula, parsed.draft.stats);
                                                                        view! {
                                                                            <li class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-edge bg-panel px-2.5 py-1.5">
                                                                                <div>
                                                                                    <strong class="text-ink">
                                                                                        {if c.name.is_empty() { t(loc, "default_technique_name") } else { c.name.clone() }}
                                                                                    </strong>
                                                                                    <span class="ml-1 text-muted">
                                                                                        {format!("({})", t_args(loc, "md_preview_tech_meta", &[
                                                                                            ("category", translate_technique_category(loc, c.category)),
                                                                                            ("rank", translate_technique_rank(loc, c.rank)),
                                                                                        ]))}
                                                                                    </span>
                                                                                </div>
                                                                                {match eval {
                                                                                    FormulaEvaluationResult::Ok { formatted_value, .. } => Some(view! {
                                                                                        <span class="rounded-md bg-accent-soft px-2 py-0.5 font-bold text-accent">
                                                                                            {t_args(loc, "technique_calc_value", &[
                                                                                                ("effectType", translate_technique_effect_type(loc, c.effect_type)),
                                                                                                ("value", formatted_value),
                                                                                            ])}
                                                                                        </span>
                                                                                    }),
                                                                                    _ => None,
                                                                                }}
                                                                            </li>
                                                                        }.into_any()
                                                                    }
                                                                }).collect_view()}
                                                            </ul>
                                                        }.into_any()
                                                    }}
                                                </div>
                                            }
                                        })}
                                    </div>
                                }
                                .into_any()
                            }}
                        </div>
                    </div>

                    <div class="flex flex-wrap items-center justify-end gap-2 border-t border-edge pt-3">
                        <button
                            type="button"
                            class="cursor-pointer rounded-lg border border-edge bg-panel-soft px-3.5 py-2 text-xs font-medium text-ink transition hover:border-accent disabled:cursor-not-allowed disabled:opacity-40"
                            data-testid="md-load-editor-btn"
                            disabled=move || !can_import.get()
                            on:click=move |_| {
                                if let Some(parsed) = parse_result.get_untracked()
                                    && parsed.ok
                                {
                                    on_load_into_editor.run(parsed.draft);
                                    raw_markdown.set(String::new());
                                    file_error.set(None);
                                }
                            }
                        >
                            {move || t(i18n.get(), "md_modal_load_editor_button")}
                        </button>
                        <button
                            type="button"
                            class="cursor-pointer rounded-lg border border-accent bg-accent px-3.5 py-2 text-xs font-semibold text-bg transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
                            data-testid="md-save-direct-btn"
                            disabled=move || !can_import.get()
                            on:click=move |_| {
                                if let Some(parsed) = parse_result.get_untracked()
                                    && parsed.ok
                                {
                                    on_save_direct_to_dashboard.run(parsed.draft);
                                    raw_markdown.set(String::new());
                                    file_error.set(None);
                                }
                            }
                        >
                            {move || t(i18n.get(), "md_modal_save_direct_button")}
                        </button>
                    </div>
                </div>
            </div>
        </Show>
    }
}
