import { m, translateNinjaRankDisplay } from '../../i18n';
import type { CharacterProfile } from '../../rules';
import { MAX_TEXT_FIELD_LENGTH } from '../constants/storage';
import { CHAR_TEST_IDS, NINJA_RANK_PRESETS } from '../constants/ui';

export interface ProfileFormProps {
  readonly profile: CharacterProfile;
  readonly hasNameError: boolean;
  readonly onChange: (nextProfile: CharacterProfile) => void;
}

export function ProfileForm({ profile, hasNameError, onChange }: ProfileFormProps) {
  const isCustomNinjaRank =
    profile.ninjaRank.trim() !== '' &&
    !(NINJA_RANK_PRESETS as readonly string[]).includes(profile.ninjaRank);

  const updateField = <K extends keyof CharacterProfile>(
    field: K,
    value: CharacterProfile[K],
  ) => {
    onChange({
      ...profile,
      [field]: value,
    });
  };

  return (
    <section className="panel" aria-labelledby="profile-heading">
      <h2 id="profile-heading">{m.profile_heading()}</h2>

      <div className="profile-grid">
        <div className="form-field">
          <label htmlFor="character-profile-name">{m.profile_name_label()}</label>
          <input
            id="character-profile-name"
            type="text"
            className={`text-input${hasNameError ? ' text-input--error' : ''}`}
            data-testid={CHAR_TEST_IDS.profileName}
            value={profile.name}
            maxLength={MAX_TEXT_FIELD_LENGTH}
            placeholder={m.profile_name_placeholder()}
            aria-invalid={hasNameError}
            onChange={(e) => updateField('name', e.target.value)}
          />
          {hasNameError && (
            <span
              className="field-error"
              role="alert"
              data-testid={CHAR_TEST_IDS.profileNameError}
            >
              {m.profile_name_required_error()}
            </span>
          )}
        </div>

        <div className="form-field">
          <label htmlFor="character-profile-village">{m.profile_village_label()}</label>
          <input
            id="character-profile-village"
            type="text"
            className="text-input"
            data-testid={CHAR_TEST_IDS.profileVillage}
            value={profile.village}
            maxLength={MAX_TEXT_FIELD_LENGTH}
            placeholder={m.profile_village_placeholder()}
            onChange={(e) => updateField('village', e.target.value)}
          />
        </div>

        <div className="form-field">
          <label htmlFor="character-profile-ninja-rank">{m.profile_ninja_rank_label()}</label>
          <select
            id="character-profile-ninja-rank"
            className="text-input"
            data-testid={CHAR_TEST_IDS.profileNinjaRank}
            value={profile.ninjaRank}
            onChange={(e) => updateField('ninjaRank', e.target.value)}
          >
            <option value="">{m.profile_ninja_rank_placeholder()}</option>
            {NINJA_RANK_PRESETS.map((option) => (
              <option key={option} value={option}>
                {translateNinjaRankDisplay(option)}
              </option>
            ))}
            {isCustomNinjaRank && (
              <option value={profile.ninjaRank}>{profile.ninjaRank}</option>
            )}
          </select>
        </div>

        <div className="form-field">
          <label htmlFor="character-profile-specialty">{m.profile_specialty_label()}</label>
          <input
            id="character-profile-specialty"
            type="text"
            className="text-input"
            data-testid={CHAR_TEST_IDS.profileSpecialty}
            value={profile.specialty}
            maxLength={MAX_TEXT_FIELD_LENGTH}
            placeholder={m.profile_specialty_placeholder()}
            onChange={(e) => updateField('specialty', e.target.value)}
          />
        </div>
      </div>
    </section>
  );
}
