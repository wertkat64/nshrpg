use leptos::prelude::*;

use crate::characters::constants::{MAX_TEXT_FIELD_LENGTH, NINJA_RANK_PRESETS};
use crate::i18n::{t, translate_ninja_rank_display, use_i18n};
use crate::rules::CharacterProfile;

#[component]
pub fn ProfileForm(
    profile: Signal<CharacterProfile>,
    has_name_error: Signal<bool>,
    on_change: Callback<CharacterProfile>,
) -> impl IntoView {
    let i18n = use_i18n();

    view! {
        <section
            class="rounded-xl border border-edge bg-panel p-4"
            aria-labelledby="profile-heading"
        >
            <h2
                id="profile-heading"
                class="mb-3 text-xs font-bold uppercase tracking-widest text-accent"
            >
                {move || t(i18n.get(), "profile_heading")}
            </h2>

            <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div class="flex flex-col gap-1">
                    <label class="text-xs font-medium text-muted" for="character-profile-name">
                        {move || t(i18n.get(), "profile_name_label")}
                    </label>
                    <input
                        id="character-profile-name"
                        type="text"
                        class=move || {
                            if has_name_error.get() {
                                "w-full rounded-lg border border-err bg-panel-soft px-3 py-2 text-sm text-ink placeholder:text-muted/60"
                            } else {
                                "w-full rounded-lg border border-edge bg-panel-soft px-3 py-2 text-sm text-ink placeholder:text-muted/60"
                            }
                        }
                        data-testid="profile-name"
                        maxlength=MAX_TEXT_FIELD_LENGTH
                        prop:value=move || profile.get().name
                        placeholder=move || t(i18n.get(), "profile_name_placeholder")
                        aria-invalid=move || has_name_error.get().to_string()
                        on:input=move |ev| {
                            let mut next = profile.get_untracked();
                            next.name = event_target_value(&ev);
                            on_change.run(next);
                        }
                    />
                    <Show when=move || has_name_error.get()>
                        <span
                            class="text-xs font-medium text-red-300"
                            role="alert"
                            data-testid="profile-name-error"
                        >
                            {move || t(i18n.get(), "profile_name_required_error")}
                        </span>
                    </Show>
                </div>

                <div class="flex flex-col gap-1">
                    <label class="text-xs font-medium text-muted" for="character-profile-village">
                        {move || t(i18n.get(), "profile_village_label")}
                    </label>
                    <input
                        id="character-profile-village"
                        type="text"
                        class="w-full rounded-lg border border-edge bg-panel-soft px-3 py-2 text-sm text-ink placeholder:text-muted/60"
                        data-testid="profile-village"
                        maxlength=MAX_TEXT_FIELD_LENGTH
                        prop:value=move || profile.get().village
                        placeholder=move || t(i18n.get(), "profile_village_placeholder")
                        on:input=move |ev| {
                            let mut next = profile.get_untracked();
                            next.village = event_target_value(&ev);
                            on_change.run(next);
                        }
                    />
                </div>

                <div class="flex flex-col gap-1">
                    <label class="text-xs font-medium text-muted" for="character-profile-ninja-rank">
                        {move || t(i18n.get(), "profile_ninja_rank_label")}
                    </label>
                    <select
                        id="character-profile-ninja-rank"
                        class="w-full rounded-lg border border-edge bg-panel-soft px-3 py-2 text-sm text-ink"
                        data-testid="profile-ninja-rank"
                        prop:value=move || profile.get().ninja_rank
                        on:change=move |ev| {
                            let mut next = profile.get_untracked();
                            next.ninja_rank = event_target_value(&ev);
                            on_change.run(next);
                        }
                    >
                        <option value="">
                            {move || t(i18n.get(), "profile_ninja_rank_placeholder")}
                        </option>
                        {NINJA_RANK_PRESETS
                            .into_iter()
                            .map(|opt| {
                                view! {
                                    <option value=opt>
                                        {move || translate_ninja_rank_display(i18n.get(), opt)}
                                    </option>
                                }
                            })
                            .collect_view()}
                        {move || {
                            let cur = profile.get().ninja_rank;
                            let is_custom = !cur.trim().is_empty()
                                && !NINJA_RANK_PRESETS.contains(&cur.as_str());
                            is_custom.then(|| {
                                let val = cur.clone();
                                view! { <option value=val>{cur}</option> }
                            })
                        }}
                    </select>
                </div>

                <div class="flex flex-col gap-1">
                    <label class="text-xs font-medium text-muted" for="character-profile-specialty">
                        {move || t(i18n.get(), "profile_specialty_label")}
                    </label>
                    <input
                        id="character-profile-specialty"
                        type="text"
                        class="w-full rounded-lg border border-edge bg-panel-soft px-3 py-2 text-sm text-ink placeholder:text-muted/60"
                        data-testid="profile-specialty"
                        maxlength=MAX_TEXT_FIELD_LENGTH
                        prop:value=move || profile.get().specialty
                        placeholder=move || t(i18n.get(), "profile_specialty_placeholder")
                        on:input=move |ev| {
                            let mut next = profile.get_untracked();
                            next.specialty = event_target_value(&ev);
                            on_change.run(next);
                        }
                    />
                </div>

                <div class="grid grid-cols-1 gap-3 sm:col-span-2 sm:grid-cols-3">
                    <div class="flex flex-col gap-1">
                        <label class="text-xs font-medium text-muted" for="character-profile-vit-bonus">
                            {move || t(i18n.get(), "profile_vit_bonus_label")}
                        </label>
                        <input
                            id="character-profile-vit-bonus"
                            type="number"
                            step="25"
                            class="w-full rounded-lg border border-edge bg-panel-soft px-3 py-2 text-sm tabular-nums text-ink placeholder:text-muted/60"
                            data-testid="profile-vit-bonus"
                            prop:value=move || profile.get().vit_bonus.to_string()
                            placeholder=move || t(i18n.get(), "profile_bonus_placeholder")
                            on:input=move |ev| {
                                let mut next = profile.get_untracked();
                                next.vit_bonus = event_target_value(&ev).trim().parse::<i32>().unwrap_or(0);
                                on_change.run(next);
                            }
                        />
                    </div>

                    <div class="flex flex-col gap-1">
                        <label class="text-xs font-medium text-muted" for="character-profile-ch-bonus">
                            {move || t(i18n.get(), "profile_ch_bonus_label")}
                        </label>
                        <input
                            id="character-profile-ch-bonus"
                            type="number"
                            step="25"
                            class="w-full rounded-lg border border-edge bg-panel-soft px-3 py-2 text-sm tabular-nums text-ink placeholder:text-muted/60"
                            data-testid="profile-ch-bonus"
                            prop:value=move || profile.get().ch_bonus.to_string()
                            placeholder=move || t(i18n.get(), "profile_bonus_placeholder")
                            on:input=move |ev| {
                                let mut next = profile.get_untracked();
                                next.ch_bonus = event_target_value(&ev).trim().parse::<i32>().unwrap_or(0);
                                on_change.run(next);
                            }
                        />
                    </div>

                    <div class="flex flex-col gap-1">
                        <label class="text-xs font-medium text-muted" for="character-profile-int-uses-bonus">
                            {move || t(i18n.get(), "profile_int_uses_bonus_label")}
                        </label>
                        <input
                            id="character-profile-int-uses-bonus"
                            type="number"
                            min="-20"
                            max="20"
                            step="1"
                            class="w-full rounded-lg border border-edge bg-panel-soft px-3 py-2 text-sm tabular-nums text-ink placeholder:text-muted/60"
                            data-testid="profile-int-uses-bonus"
                            prop:value=move || profile.get().int_uses_bonus.to_string()
                            placeholder=move || t(i18n.get(), "profile_bonus_placeholder")
                            on:input=move |ev| {
                                let mut next = profile.get_untracked();
                                next.int_uses_bonus = event_target_value(&ev)
                                    .trim()
                                    .parse::<i32>()
                                    .unwrap_or(0)
                                    .clamp(-20, 20);
                                on_change.run(next);
                            }
                        />
                    </div>
                </div>
            </div>
        </section>
    }
}
