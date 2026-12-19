# NSHRPG — Character Sheets, STATs & Combat Calculator

100% client-side **Rust + Leptos (WASM CSR) + Tailwind CSS v4** application for **Naruto Shippuden Hobba RPG** with **zero Node.js runtime or build dependencies**. Manage characters persisted in `localStorage`, allocate the 8 STATs (`0.5 – 5.0` in `0.5` increments), validate total points, ninja rank (`D → S`), and `4.5 / 5.0` cap rules in real time, evaluate technique formulas on the **`STAT × 100`** scale, browse the official technique glossary, run full multi-combatant battles in the **Combat Calculator**, and import/export bilingual **Canonical Markdown (`.md`)** character sheets in **Spanish (`es`)** and **English (`en`)**.

## Architecture & Module Boundaries

```text
nshrpg/
├── Cargo.toml                  # Rust crate: lib + WASM bin `nshrpg` + CLI bin `import-catalog`
├── Trunk.toml                  # Trunk WASM bundler & dev server (127.0.0.1:5180, dist/)
├── index.html                  # Trunk entrypoint (Tailwind CSS v4 + WASM + techniques.json asset)
├── style/
│   └── tailwind.css            # Tailwind CSS v4 (@import "tailwindcss", @source "../src", @theme tokens)
├── public/
│   └── techniques.json         # Pre-generated official technique catalog (lazily fetched at runtime)
├── messages/
│   ├── es.json                 # Spanish UI & diagnostic message catalog (embedded via include_str!)
│   └── en.json                 # English UI & diagnostic message catalog (strict 1:1 parity)
├── src/
│   ├── main.rs                 # WASM CSR entrypoint (console_error_panic_hook + leptos::mount_to_body)
│   ├── lib.rs                  # Public crate root exporting all domain & UI modules
│   ├── app.rs                  # App shell: Dashboard / Editor / Glossary / Combat tabs + ES/EN switcher
│   ├── constants.rs            # Centralized application-level constants
│   ├── storage_util.rs         # Testable StorageLike trait (BrowserStorage + MemoryStorage)
│   ├── time_util.rs            # Cross-target ISO timestamp & ID utilities (WASM js_sys + native std)
│   ├── i18n/                   # Embedded JSON catalog loader, reactive I18nContext, domain translators
│   ├── rules/                  # Pure locale-agnostic NSHRPG domain rules, formula parser, bilingual Markdown
│   ├── stats/                  # Leptos UI for the 8-STAT calculator, rank summary, and derived attributes
│   ├── characters/             # Leptos Dashboard/Editor/Modal UI + validated localStorage boundary (v1 -> v2)
│   ├── catalog/                # Official technique Glossary UI, lazy fetch loader, requirements & PDF layout parser
│   ├── combat/                 # Combat Calculator engine (turn order, cooldowns, reducer, inference) + Leptos UI
│   └── bin/
│       └── import_catalog.rs   # Pure-Rust offline PDF-to-JSON catalog importer (requires poppler `pdftotext`)
└── tests/
    ├── fixtures/               # Committed pdftotext -layout excerpts & Markdown fixtures
    ├── rules_tests.rs          # Half-points, rank caps, derived attributes, formulas, bilingual Markdown
    ├── catalog_tests.rs        # Real public/techniques.json deserialization + all 5 PDF-text fixtures
    ├── combat_tests.rs         # Turn order, Spanish cooldown extraction, reducer/undo, storage v1->v2
    ├── i18n_and_characters_tests.rs  # Strict ES/EN key & placeholder parity + character storage CRUD/migration
    └── e2e_tests.rs            # Native Rust headless Chromium E2E suite (chromiumoxide + tokio, zero Node.js)
```

- **Zero Node.js:** Built exclusively with `rustc`/`cargo` (`wasm32-unknown-unknown`), `trunk`, and the standalone `tailwindcss` CLI binary.
- **Integer Half-Point Arithmetic:** All STAT validation and derived math run on integer half-points (`value * 2`) to eliminate floating-point drift.
- **Safe Formula Evaluator:** Technique formulas use a pure recursive-descent parser (`src/rules/formula.rs`) evaluated on the official `STAT × 100` scale (e.g., `5.0 → 500`) with length, nesting-depth, and division-by-zero guards.
- **Locale-Agnostic Domain & Embedded i18n:** `src/rules/` emits only canonical English domain enums (`NINJUTSU`, `TAIJUTSU`, `GENJUTSU`, `WEAPONS`, `PASSIVE`, `OTHER`; `DAMAGE`, `DEFENSE`, `UTILITY`; `E`–`S`, `SPECIAL`) and structured diagnostic enums. `messages/es.json` and `messages/en.json` are embedded at compile time with 1:1 key and `{placeholder}` parity verified by `cargo test`.
- **Official Technique Catalog (Spanish Game Data):** `public/techniques.json` is copied into `dist/` by Trunk and lazily fetched via browser `fetch("./techniques.json")` when opening the **Glossary**, picking techniques in the editor, importing/exporting catalog references, or searching skills in **Combat**. Official NSHRPG technique strings are preserved verbatim in original Spanish.
- **Backward-Compatible `localStorage` Boundaries:**
  - `nshrpg.characters.v1` (schema v2): validates on read, silently migrates v1 custom techniques and legacy Spanish enum values (`Independiente` → `Independent`), and recovers safely from corruption.
  - `nshrpg.combat.v2` (migrating legacy `nshrpg.combat.v1`): persists active combat sessions and setup drafts.
  - `nshrpg.locale.v1`: persists active UI locale (`es` default, `en`) and syncs `<html lang>` + `document.title`.
- **Zero Secrets / Offline Client:** No backend, no `.env*` files, and no external runtime network calls.

## Bilingual Canonical Markdown (`.md`) Format

`parse_character_markdown` accepts both **English** and **Spanish** headings, profile/technique labels, STAT names, and enum values, normalizing them into canonical English domain values. `character_to_markdown` exports sheets localized to the active UI language (`es` or `en`).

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

## Technique Catalog Import (`import-catalog`)

To regenerate `public/techniques.json` from official PDFs placed under `imports/raw/` (gitignored):

1. Ensure `pdftotext` (Poppler) is installed (`sudo apt install poppler-utils`).
2. Run `cargo run --release --bin import-catalog`.
3. Inspect `imports/catalog-warnings.md` (gitignored) for any parser anomalies. Repeated runs are deterministic.

## Prerequisites & Commands

Install the Rust + WASM + standalone Tailwind toolchain (no Node.js required):

```bash
rustup target add wasm32-unknown-unknown
cargo install --locked trunk
# Install Tailwind CSS v4 standalone CLI binary (`tailwindcss`) onto your PATH
```

Development, verification, and production build commands:

```bash
cargo test                                              # Run all unit & integration tests
cargo clippy --all-targets -- -D warnings               # Strict lints across lib, bins, and tests
cargo check --target wasm32-unknown-unknown --bin nshrpg # Typecheck WASM CSR binary
trunk serve                                             # Start live-reload dev server at http://127.0.0.1:5180
trunk build --release                                   # Build optimized WASM + Tailwind CSS v4 bundle into dist/
cargo test --test e2e_tests -- --ignored --test-threads=1 # Run native Rust headless Chromium E2E suite against dist/
cargo run --release --bin import-catalog                # Regenerate public/techniques.json from imports/raw/*.pdf
```
