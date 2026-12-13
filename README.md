# NSHRPG — Character Sheets & STATs Calculator

100% client-side application for **Naruto Shippuden Hobba RPG**: manage characters persisted in `localStorage`, allocate the 8 STATs (`0.5 – 5.0` in `0.5` increments), validate total points, ninja rank (`D → S`), and `4.5 / 5.0` cap rules in real time, evaluate technique formulas on the **`STAT × 100`** scale, and import/export bilingual **Canonical Markdown (`.md`)** character sheets in **Spanish (`es`)** and **English (`en`)**.

## Architecture & Module Boundaries

```text
nshrpg/
├── project.inlang/
│   └── settings.json    # Inlang Paraglide config (baseLocale: "es", locales: ["es", "en"])
├── messages/
│   ├── es.json          # Spanish UI & diagnostic message catalog (1:1 parity)
│   └── en.json          # English UI & diagnostic message catalog (1:1 parity)
├── src/
│   ├── constants.ts     # Local dev/preview server constants (DEV_HOST, DEV_PORT)
│   ├── main.tsx         # React entrypoint wrapped in <I18nProvider>
│   ├── App.tsx          # App shell with Dashboard/Editor/Glossary tabs and live ES/EN switcher
│   ├── paraglide/       # Gitignored generated Paraglide output (via i18n:compile / Vite)
│   ├── i18n/            # Thin React i18n context, locale storage boundary, and domain translators
│   ├── rules/           # Pure, locale-agnostic TypeScript domain rules (zero React/DOM/storage/prose)
│   ├── stats/           # React UI submodule for the 8-STAT calculator
│   ├── characters/      # React UI submodule + validated localStorage boundary (v1 -> v2) & Markdown UI
│   └── catalog/         # Official technique Glossary UI, lazy loader, requirement checker, and pure PDF layout parser
├── scripts/
│   └── import-catalog.mjs # Offline deterministic PDF-to-JSON catalog importer (requires poppler-utils pdftotext)
└── tests/
    ├── fixtures/catalog/# Committed pdftotext -layout excerpts for parser unit tests
    ├── unit/            # Vitest (domain rules, formulas, catalog parser, bilingual Markdown, storage, i18n parity)
    └── e2e/             # Playwright Chromium (calculator, characters, glossary, and live ES/EN i18n flows)
```

- **Integer Half-Point Arithmetic:** All STAT validation and derived math run on integer half-points (`value * 2`) to eliminate floating-point drift.
- **Safe Formula Evaluator:** Technique formulas use a pure recursive-descent parser (`src/rules/formula.ts`) with zero `eval` or `new Function`, evaluated on the official `STAT × 100` scale (e.g., `5.0 → 500`).
- **Locale-Agnostic Domain & English-Only Codebase:** `src/rules/` emits only canonical English domain enums (`NINJUTSU`, `TAIJUTSU`, `GENJUTSU`, `WEAPONS`, `PASSIVE`, `OTHER`; `DAMAGE`, `DEFENSE`, `UTILITY`; `E`–`S`, `SPECIAL`) and structured diagnostic codes/parameters. All visible UI copy lives strictly in `messages/es.json` and `messages/en.json` and is rendered via `@inlang/paraglide-js`.
- **Official Technique Catalog (Spanish Game Data):** `src/catalog/data/techniques.json` is lazily loaded as an async chunk when browsing the **Glossary**, picking techniques in the editor, or importing/exporting catalog references. Official technique game-content strings (`name`, `types`, `range`, `requirementsRaw`, `description`) are preserved verbatim in their original Spanish from the NSHRPG manual PDFs.
- **Validated `localStorage` Boundaries:**
  - `src/characters/storage/characterStorage.ts` (`nshrpg.characters.v1`, schema v2): validates schema on read, silently migrates v1 custom techniques and legacy Spanish enum values to canonical English codes, validates/deduplicates `CatalogTechniqueRef` entries, and recovers safely from corruption.
  - `src/i18n/localeStorage.ts` (`nshrpg.locale.v1`): persists the active UI locale (`es` default, `en`) with safe fallback.
- **Zero Secrets / Offline Client:** No backend, no `.env*` files, and no external runtime network calls.

## Paraglide i18n Workflow

- Source message catalogs live in `messages/es.json` and `messages/en.json` with strict 1:1 key and `{placeholder}` parity.
- `pnpm run i18n:compile` compiles `project.inlang/settings.json` into the gitignored `src/paraglide/` directory (`globalVariable` + `baseLocale` strategy).
- `vite.config.ts` integrates `paraglideVitePlugin` automatically during `pnpm run dev` and `pnpm run build`.
- Switching between `ES` and `EN` in the header updates `<html lang>`, `document.title`, all UI copy, open notices, validation messages, and Markdown templates immediately without reloading the page.

## Bilingual Canonical Markdown (`.md`) Format

`parseCharacterMarkdown` accepts both **English** and **Spanish** headings, profile/technique labels, STAT names, and enum values, normalizing them into canonical English domain values. `characterToMarkdown` exports sheets localized to the active UI language (`es` or `en`).

### English Example

```markdown
# Character Name

- **Village:** Konohagakure
- **Ninja Rank:** Chūnin
- **Clan / Specialty:** Uchiha Clan · Katon

## STATs

- **NIN:** 4.5
- **TAI:** 3.5
- **GEN:** 3.0
- **INT:** 3.5
- **FUE:** 3.0
- **AGI:** 4.0
- **SM:** 2.5
- **ESTAMINA:** 2.0

## Techniques

### Katon: Gōkakyū no Jutsu
- **Category:** Ninjutsu
- **Rank:** C
- **Chakra:** 150
- **Type:** Damage
- **Formula:** NIN * 1.10
- **Description:** Releases a massive fireball from the mouth that scorches the area ahead.

### SUITON MIZUAME NABARA - ELEMENTO AGUA, CAMPO DE JARABE ATRAPANTE
- **Catalog ID:** general/ninjutsu-elemental-suiton/suiton-mizuame-nabara
- **Category:** Ninjutsu
- **Rank:** C
- **Chakra:** 30 CH
- **Type:** Damage
```

### Spanish Example

```markdown
# Nombre del Personaje

- **Aldea:** Konohagakure
- **Rango Ninja:** Chūnin
- **Clan / Especialidad:** Clan Uchiha · Katon

## STATs

- **NIN:** 4.5
- **TAI:** 3.5
- **GEN:** 3.0
- **INT:** 3.5
- **FUE:** 3.0
- **AGI:** 4.0
- **SM:** 2.5
- **ESTAMINA:** 2.0

## Técnicas

### Katon: Gōkakyū no Jutsu
- **Categoría:** Ninjutsu
- **Rango:** C
- **Chakra:** 150
- **Tipo:** Daño
- **Fórmula:** NIN * 1.10
- **Descripción:** Libera una gran esfera de fuego desde la boca que calcina el área frontal.

### SUITON MIZUAME NABARA - ELEMENTO AGUA, CAMPO DE JARABE ATRAPANTE
- **ID de catálogo:** general/ninjutsu-elemental-suiton/suiton-mizuame-nabara
- **Categoría:** Ninjutsu
- **Rango:** C
- **Chakra:** 30 CH
- **Tipo:** Daño
```

- Supports both `.` and `,` decimal separators (`3.5` or `3,5`, `1.10` or `1,10`), list or table format under `## STATs`, and multi-line descriptions.
- Supported categories: `Ninjutsu`, `Taijutsu`, `Genjutsu`, `Weapons` (`Armas`), `Passive` (`Pasiva`), `Other` (`Otra`).
- Supported technique ranks: `E`, `D`, `C`, `B`, `A`, `S`, `Special` (`Especial`).
- Supported effect types: `Damage` (`Daño`), `Defense` (`Defensa`), `Utility / Passive` (`Utilidad / Pasiva`).
- Catalog technique references export `- **Catalog ID:** <id>` / `- **ID de catálogo:** <id>` with compact header metadata (omitting multi-paragraph PDF descriptions) and resolve back to `CatalogTechniqueRef` on import.

## Technique Catalog Import (`catalog:import`)

To regenerate `src/catalog/data/techniques.json` from official PDFs placed under `imports/raw/` (gitignored):

1. Ensure `pdftotext` (Poppler) is installed (`sudo apt install poppler-utils`).
2. Run `pnpm run catalog:import`.
3. Inspect `imports/catalog-warnings.md` (gitignored) for any parser anomalies. Repeated runs are deterministic and byte-identical.

## Commands

```bash
pnpm install --frozen-lockfile   # Install pinned dependencies (or `pnpm ci`)
pnpm exec playwright install chromium  # First-time setup for E2E tests

pnpm run i18n:compile            # Compile Paraglide messages into src/paraglide/
pnpm run catalog:import          # Regenerate src/catalog/data/techniques.json from imports/raw/*.pdf
pnpm run dev                     # Start Vite dev server at http://127.0.0.1:5180
pnpm run typecheck               # Compile i18n + strict TypeScript check
pnpm run build                   # Compile i18n + typecheck + production Vite bundle
pnpm run test:unit               # Run Vitest unit test suite
pnpm run test:e2e                # Run Playwright Chromium E2E test suite
pnpm run test                    # Run test:unit + test:e2e
```
