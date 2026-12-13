import { expect, test, type Page } from '@playwright/test';
import { APP_TEST_IDS, CHAR_TEST_IDS } from '../../src/characters/constants/ui';
import { LOCALE_STORAGE_KEY } from '../../src/i18n/constants';
import { parseCharacterMarkdown, STAT_KEYS, type StatKey, type StatsMap } from '../../src/rules/index';
import { TEST_IDS } from '../../src/stats/constants/ui';

async function setStat(page: Page, key: StatKey, value: number) {
  await page.getByTestId(TEST_IDS.statSlider(key)).fill(String(value));
  await expect(page.getByTestId(TEST_IDS.statValue(key))).toHaveText(value.toFixed(1));
}

async function setStats(page: Page, stats: StatsMap) {
  for (const key of STAT_KEYS) {
    await setStat(page, key, stats[key]);
  }
}

function getCardIdFromTestId(testId: string | null): string {
  if (!testId || !testId.startsWith('character-card-')) {
    throw new Error(`Unexpected character card testid: ${String(testId)}`);
  }
  return testId.slice('character-card-'.length);
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();
});

test('defaults to Spanish (es) on clean load with no console/page errors', async ({ page }) => {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });

  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  await expect(page).toHaveTitle('NSHRPG — Fichas y Calculadora de STATs');
  await expect(page.getByTestId(APP_TEST_IDS.localeEsBtn)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId(APP_TEST_IDS.localeEnBtn)).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId(APP_TEST_IDS.tabEditor)).toHaveText('Calculadora / Ficha');
  await expect(page.getByTestId(CHAR_TEST_IDS.dashboardNewBtn)).toHaveText('Nuevo personaje');

  await page.getByTestId(APP_TEST_IDS.tabEditor).click();
  await expect(page.getByTestId(TEST_IDS.rankBadge)).toHaveText('Sin rango (Incompleto)');
  await expect(page.getByTestId(TEST_IDS.derivedSpeed)).toBeVisible();

  expect(pageErrors).toEqual([]);
  expect(consoleErrors).toEqual([]);
});

test('live ES <-> EN switching updates UI, validation, badges, document state, and persists across reload', async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.getByTestId(CHAR_TEST_IDS.dashboardNewBtn).click();
  await page.getByTestId(CHAR_TEST_IDS.profileName).fill('Tenten');
  await page.getByTestId(CHAR_TEST_IDS.profileNinjaRank).selectOption('Independent');

  await setStats(page, {
    NIN: 2.0,
    TAI: 4.5,
    GEN: 1.5,
    INT: 3.5,
    FUE: 4.5,
    AGI: 5.0,
    SM: 2.5,
    ESTAMINA: 2.5,
  });

  await page.getByTestId(CHAR_TEST_IDS.techAddBtn).click();
  await page.getByTestId(CHAR_TEST_IDS.techInputName).fill('Twin Rising Dragons');
  await page.getByTestId(CHAR_TEST_IDS.techInputCategory).selectOption('WEAPONS');
  await page.getByTestId(CHAR_TEST_IDS.techInputRank).selectOption('SPECIAL');
  await page.getByTestId(CHAR_TEST_IDS.techInputEffectType).selectOption('DAMAGE');
  await page.getByTestId(CHAR_TEST_IDS.techInputFormula).fill('(TAI * 0.5) + (AGI * 0.5)');
  await page.getByTestId(CHAR_TEST_IDS.techSaveBtn).click();

  // Verify Spanish before switching
  await expect(page.getByTestId(TEST_IDS.rankBadge)).toHaveText('Rango A');
  await expect(page.locator('.tech-card').first()).toContainText('Armas');
  await expect(page.locator('.tech-card').first()).toContainText('Rango Especial');
  await expect(page.locator('.tech-card').first()).toContainText('Daño: 475');

  // Switch live ES -> EN without reload
  await page.getByTestId(APP_TEST_IDS.localeEnBtn).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page).toHaveTitle('NSHRPG — Character Sheets & STATs Calculator');
  await expect(page.getByTestId(APP_TEST_IDS.localeEnBtn)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId(APP_TEST_IDS.tabEditor)).toHaveText('Calculator / Sheet');
  await expect(page.getByTestId(TEST_IDS.rankBadge)).toHaveText('Rank A');
  await expect(page.locator('.area-derived')).toContainText('Speed');
  await expect(page.getByTestId(TEST_IDS.validationValid)).toContainText('Valid distribution');
  await expect(page.locator('.tech-card').first()).toContainText('Weapons');
  await expect(page.locator('.tech-card').first()).toContainText('Rank Special');
  await expect(page.locator('.tech-card').first()).toContainText('Damage: 475');

  // Save in EN and verify Dashboard card & notice
  await page.getByTestId(CHAR_TEST_IDS.editorSaveBtn).click();
  await expect(page.getByTestId(APP_TEST_IDS.notice)).toContainText('Character "Tenten" saved to Dashboard.');
  await page.getByTestId(APP_TEST_IDS.tabDashboard).click();
  await expect(page.locator('[data-testid^="character-card-"]').first()).toContainText('Rank A');
  await expect(page.locator('[data-testid^="character-card-"]').first()).toContainText('Independent');
  await expect(page.locator('[data-testid^="character-card-"]').first()).toContainText('1 technique');

  // Reload and verify EN persists
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByTestId(APP_TEST_IDS.localeEnBtn)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.evaluate((key) => window.localStorage.getItem(key), LOCALE_STORAGE_KEY)).resolves.toBe('en');
  await expect(page.locator('[data-testid^="character-card-"]').first()).toContainText('Rank A');

  // Switch back EN -> ES live and verify persistence across reload
  await page.getByTestId(APP_TEST_IDS.localeEsBtn).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  await expect(page.locator('[data-testid^="character-card-"]').first()).toContainText('Rango A');
  await expect(page.locator('[data-testid^="character-card-"]').first()).toContainText('Independiente');
  await expect(page.locator('[data-testid^="character-card-"]').first()).toContainText('1 técnica');

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  await expect(page.getByTestId(APP_TEST_IDS.localeEsBtn)).toHaveAttribute('aria-pressed', 'true');

  expect(pageErrors).toEqual([]);
});

test('supports bilingual .md template, cross-locale import, and localized export round-trip', async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  // Switch to EN, insert localized EN template, verify 0 warnings, save, and export EN markdown
  await page.getByTestId(APP_TEST_IDS.localeEnBtn).click();
  await page.getByTestId(CHAR_TEST_IDS.dashboardImportBtn).click();
  await page.getByTestId(CHAR_TEST_IDS.mdInsertTemplateBtn).click();

  await expect(page.getByTestId(CHAR_TEST_IDS.mdTextarea)).toHaveValue(/## Techniques/);
  await expect(page.getByTestId(CHAR_TEST_IDS.mdWarnings)).toHaveCount(0);
  await expect(page.getByTestId(CHAR_TEST_IDS.mdPreview)).toContainText('Character Name');
  await page.getByTestId(CHAR_TEST_IDS.mdSaveDirectBtn).click();

  await page.evaluate(() => {
    const origCreateObjectURL = URL.createObjectURL.bind(URL);
    (window as unknown as { __lastExportedBlob: Blob | null }).__lastExportedBlob = null;
    URL.createObjectURL = (obj: Blob | MediaSource) => {
      if (obj instanceof Blob) {
        (window as unknown as { __lastExportedBlob: Blob | null }).__lastExportedBlob = obj;
      }
      return origCreateObjectURL(obj);
    };
  });

  const enCard = page.locator('[data-testid^="character-card-"]').first();
  const enCardId = getCardIdFromTestId(await enCard.getAttribute('data-testid'));
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId(CHAR_TEST_IDS.cardExport(enCardId)).click(),
  ]);
  expect(download.suggestedFilename()).toBe('character-name.md');

  const exportedEnContent = await page.evaluate(async () => {
    const blob = (window as unknown as { __lastExportedBlob: Blob | null }).__lastExportedBlob;
    return blob ? await blob.text() : '';
  });
  expect(exportedEnContent).toContain('## Techniques');
  expect(exportedEnContent).toContain('- **Category:** Ninjutsu');
  expect(exportedEnContent).toContain('- **Type:** Damage');
  const reparsedEn = parseCharacterMarkdown(exportedEnContent);
  expect(reparsedEn.ok).toBe(true);
  expect(reparsedEn.warnings).toEqual([]);

  // Import a Spanish .md sheet while UI locale is EN -> 0 warnings and translated preview badges
  const spanishMd = `# Zabuza Momochi

- **Aldea:** Kirigakure
- **Rango Ninja:** Independiente

## STATs
- **NIN:** 3.5
- **TAI:** 4.5
- **GEN:** 2.0
- **INT:** 3.5
- **FUE:** 4.5
- **AGI:** 4.0
- **SM:** 2.5
- **ESTAMINA:** 2.0

## Técnicas

### Kubikiribōchō
- **Categoría:** Armas
- **Rango:** Especial
- **Tipo:** Daño
- **Fórmula:** FUE * 1.0`;

  await page.getByTestId(CHAR_TEST_IDS.dashboardImportBtn).click();
  await page.getByTestId(CHAR_TEST_IDS.mdTextarea).fill(spanishMd);
  await expect(page.getByTestId(CHAR_TEST_IDS.mdWarnings)).toHaveCount(0);
  await expect(page.getByTestId(CHAR_TEST_IDS.mdPreview)).toContainText('Weapons · Rank Special');
  await expect(page.getByTestId(CHAR_TEST_IDS.mdPreview)).toContainText('Damage: 450');
  await page.getByTestId(CHAR_TEST_IDS.mdLoadEditorBtn).click();
  await expect(page.getByTestId(CHAR_TEST_IDS.profileNinjaRank)).toHaveValue('Independent');

  // Switch to ES and import an English .md sheet -> 0 warnings and Spanish badges
  await page.getByTestId(APP_TEST_IDS.localeEsBtn).click();
  const englishMd = `# Tenten

- **Village:** Konohagakure
- **Ninja Rank:** Independent

## Attributes
- **Ninjutsu:** 1.5
- **Taijutsu:** 4.0
- **Genjutsu:** 1.0
- **Intelligence:** 3.5
- **Strength:** 3.0
- **Agility:** 4.5
- **Hand Seals:** 1.5
- **Stamina:** 2.5

## Techniques

### Kunai Barrage
- **Category:** Weapons
- **Rank:** Special
- **Effect Type:** Damage
- **Formula:** TAI * 1.0`;

  await page.getByTestId(CHAR_TEST_IDS.editorImportBtn).click();
  await page.getByTestId(CHAR_TEST_IDS.mdTextarea).fill(englishMd);
  await expect(page.getByTestId(CHAR_TEST_IDS.mdWarnings)).toHaveCount(0);
  await expect(page.getByTestId(CHAR_TEST_IDS.mdPreview)).toContainText('Armas · Rango Especial');
  await expect(page.getByTestId(CHAR_TEST_IDS.mdPreview)).toContainText('Daño: 400');

  expect(pageErrors).toEqual([]);
});

for (const locale of ['es', 'en'] as const) {
  for (const viewport of [
    { name: 'desktop', width: 1280, height: 800 },
    { name: 'mobile', width: 390, height: 844 },
  ]) {
    test(`no horizontal overflow in ${locale} on ${viewport.name} across Dashboard and Editor`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      if (locale === 'en') {
        await page.getByTestId(APP_TEST_IDS.localeEnBtn).click();
      }

      await page.getByTestId(CHAR_TEST_IDS.dashboardImportBtn).click();
      await page.getByTestId(CHAR_TEST_IDS.mdInsertTemplateBtn).click();
      await page.getByTestId(CHAR_TEST_IDS.mdSaveDirectBtn).click();
      await expect(page.locator('[data-testid^="character-card-"]')).toHaveCount(1);

      const dashboardOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(dashboardOverflow).toBeLessThanOrEqual(0);

      const card = page.locator('[data-testid^="character-card-"]').first();
      const cardId = getCardIdFromTestId(await card.getAttribute('data-testid'));
      await page.getByTestId(CHAR_TEST_IDS.cardEdit(cardId)).click();
      await expect(page.getByTestId(CHAR_TEST_IDS.editorToolbar)).toBeVisible();

      const editorOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(editorOverflow).toBeLessThanOrEqual(0);
    });
  }
}
