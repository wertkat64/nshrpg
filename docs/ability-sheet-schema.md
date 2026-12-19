# Personal Ability Sheet JSON Schema

The Combat view lets you load a local `.json` file with your character's combat macros.
The file stays **100% private in your browser's `localStorage`** (`nshrpg.ability_sheet_data.v1`) and is never bundled into the repository or sent anywhere.

## Top-Level Fields

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `version` | `number` | Yes | Must be `1`. |
| `profileName` | `string` | Yes | Character name (used for auto-linking & auto-registration in Dashboard/Combat). |
| `village` | `string` | No | Village label used when auto-registering the profile. |
| `ninjaRank` | `string` | No | Ninja rank label (e.g. `"Jounin"`, `"Chounin"`). |
| `specialty` | `string` | No | Clan / specialties summary. |
| `vitBonus` | `number` | No | Extra flat VIT bonus from clan/passives (default `0`). Applied to the character sheet (Dashboard & Editor), Combat Setup, and `{{VIT}}` formulas. |
| `chBonus` | `number` | No | Extra flat CH bonus from clan/passives (default `0`). Applied to the character sheet (Dashboard & Editor), Combat Setup, and `{{CH}}` formulas. |
| `armorResBonus` | `number` | No | Extra armor RES% bonus used by `{{RES_WITH_ARMOR}}` (default `0`). |
| `defaultStats` | `object` | Yes | Base stats (`NIN`, `TAI`, `GEN`, `FUE`, `INT`, `AGI`, `ESTAMINA`, `SM`). |
| `defaultWeapons` | `object` | No | Base weapon values (`shuriken`, `kunai`, `senbon`, `fuumaShuriken`, `weapon`). |
| `quickHeaderLines` | `array` | No | Quick-copy header bubbles shown at the top of the panel (`{ id, label, template }`). |
| `tabs` | `array` | Yes | Non-empty list of category tabs (`{ id, label }`). |
| `abilities` | `array` | Yes | Non-empty list of ability blocks. |

## Ability Block Schema

```json
{
  "id": "offensive-example-jutsu",
  "tabId": "offensive",
  "section": "SUITON",
  "title": "Example Jutsu",
  "sm": "RS",
  "classification": "NIN Suiton",
  "rank": "B",
  "notes": [
    "Optional clarifications shown when clicking 'Aclaraciones'."
  ],
  "lines": [
    {
      "id": "offensive-example-jutsu-l1",
      "isPrimary": true,
      "ch": "[35 CH]",
      "cd": "[1 uso cada 2R]",
      "template": "*Example Jutsu [35 CH] [Alc. 5] (-{{round(NIN * 1.45)}} y 1A Aturdido)"
    }
  ]
}
```

## Supported Template Variables (`{{...}}`)

- Scaled stats (`stat * 100`): `NIN`, `TAI`, `GEN`, `FUE`, `INT`, `AGI`, `EST`, `SM`
- Raw stats: `AGI_RAW`, `EST_RAW`
- Derived stats: `VIT`, `CH`, `VEL`, `RES`, `RES_WITH_ARMOR`, `PER`, `REF`
- Weapons: `W_SHURIKEN`, `W_KUNAI`, `W_SENBON`, `W_FUUMA`, `W_ARMA`
- Functions & operators: `round(...)`, `+`, `-`, `*`, `/`, `(...)`

## Automatic Features

- **Habbo 100-character split:** Any rendered line longer than 100 characters is automatically split into `<= 100`-character bubbles without breaking `[...]` brackets, abbreviations (`Alc. 3`, `DEF. interna`), or `(...)` groups.
- **Copyable CD footer:** Every unique `cd` value in a block is automatically shown at the bottom of the card with its own Copy button.
- **Live profile sync:** If your saved character in Dashboard matches `profileName` (or is manually linked), formulas recalculate dynamically from that character's stats.

## Minimal Valid Example

```json
{
  "version": 1,
  "profileName": "Shinobi Example",
  "village": "Konohagakure",
  "ninjaRank": "Jounin",
  "specialty": "Suiton · Fuuton",
  "vitBonus": 0,
  "chBonus": 0,
  "armorResBonus": 5,
  "defaultStats": {
    "NIN": 5.0,
    "TAI": 1.0,
    "GEN": 3.0,
    "FUE": 4.0,
    "INT": 4.5,
    "AGI": 4.5,
    "ESTAMINA": 5.0,
    "SM": 4.5
  },
  "defaultWeapons": {
    "shuriken": 290,
    "kunai": 300,
    "senbon": 285,
    "fuumaShuriken": 360,
    "weapon": 375
  },
  "quickHeaderLines": [
    {
      "id": "header-stats",
      "label": "Combat stats",
      "template": "[{{VIT}} VIT, {{CH}} CH, {{VEL}} VEL, {{RES_WITH_ARMOR}} RES, {{PER}} PER, {{REF}} REF]"
    }
  ],
  "tabs": [
    { "id": "offensive", "label": "Ofensivos" },
    { "id": "defensive", "label": "Defensivos" }
  ],
  "abilities": [
    {
      "id": "offensive-suiton-example",
      "tabId": "offensive",
      "section": "SUITON",
      "title": "Suiton, Mizurappa",
      "sm": "RS",
      "classification": "NIN Suiton",
      "rank": "D",
      "notes": ["Deja Terreno Mojado por 2A."],
      "lines": [
        {
          "id": "offensive-suiton-example-l1",
          "isPrimary": true,
          "ch": "[25 CH]",
          "cd": "[1 uso cada 2R]",
          "template": "*Suiton, Mizurappa [25 CH] [Alc. 4] (-{{round(NIN * 1.25)}} y 2 casillas atrás)"
        }
      ]
    }
  ]
}
```
