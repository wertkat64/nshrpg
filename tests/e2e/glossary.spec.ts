import { expect, test, type Page } from '@playwright/test';
import { CATALOG_TEST_IDS } from '../../src/catalog/constants';
import { APP_TEST_IDS, CHAR_TEST_IDS } from '../../src/characters/constants/ui';
import { CHARACTER_STORAGE_KEY } from '../../src/characters/constants/storage';
import { STAT_KEYS, type StatKey, type StatsMap } from '../../src/rules/index';
import { TEST_IDS } from '../../src/stats/constants/ui';

const MAEGAN_ID = 'general/armas/maegan';
const MIZUAME_ID = 'general/ninjutsu-elemental-suiton/suiton-mizuame-nabara';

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

test('browses Glossary lazily, searches accent-insensitively, filters, and evaluates live STATs and requirements', async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  // Seed a saved character with NIN 4.0 and INT 2.0 (meets NIN >= 3, misses INT >= 3 for Maegan)
  await page.getByTestId(CHAR_TEST_IDS.dashboardNewBtn).click();
  await page.getByTestId(CHAR_TEST_IDS.profileName).fill('Mei Terumī');
  await setStats(page, {
    NIN: 4.0,
    TAI: 2.0,
    GEN: 2.0,
    INT: 2.0,
    FUE: 2.0,
    AGI: 3.0,
    SM: 3.0,
    ESTAMINA: 2.0,
  });
  await page.getByTestId(CHAR_TEST_IDS.editorSaveBtn).click();

  await page.getByTestId(APP_TEST_IDS.tabGlossary).click();
  await expect(page.getByTestId(CATALOG_TEST_IDS.glossaryView)).toBeVisible();
  await expect(page.getByTestId(CATALOG_TEST_IDS.resultsCount)).toContainText('766');

  // Accent-insensitive search + Village/Rank filters
  await page.getByTestId(CATALOG_TEST_IDS.searchInput).fill('jarabe');
  await page.getByTestId(CATALOG_TEST_IDS.filterVillage).selectOption('General');
  await page.getByTestId(CATALOG_TEST_IDS.filterRank).selectOption('C');
  await expect(page.getByTestId(CATALOG_TEST_IDS.card(MIZUAME_ID))).toBeVisible();

  await page.getByTestId(CATALOG_TEST_IDS.cardExpandBtn(MIZUAME_ID)).click();
  await expect(page.getByTestId(CATALOG_TEST_IDS.cardDescription(MIZUAME_ID))).toContainText(
    'Uso 1 (Ofensivo)',
  );

  // Evaluate Maegan with saved character (4.0 NIN => 580, 2.0 INT => unmet)
  await page.getByTestId(CATALOG_TEST_IDS.filterResetBtn).click();
  await page.getByTestId(CATALOG_TEST_IDS.searchInput).fill('maegan');
  await expect(page.getByTestId(CATALOG_TEST_IDS.card(MAEGAN_ID))).toBeVisible();

  const savedCharOption = page
    .locator(`[data-testid="${CATALOG_TEST_IDS.characterSelect}"] option`)
    .filter({ hasText: 'Mei Terumī' });
  const savedCharValue = await savedCharOption.getAttribute('value');
  expect(savedCharValue).toBeTruthy();
  await page.getByTestId(CATALOG_TEST_IDS.characterSelect).selectOption(savedCharValue!);

  await expect(page.getByTestId(CATALOG_TEST_IDS.cardFormulaCalc(MAEGAN_ID, 0))).toContainText(
    '580',
  );
  await expect(page.getByTestId(CATALOG_TEST_IDS.cardReqBadge(MAEGAN_ID))).toContainText(
    '3 NIN ✓',
  );
  await expect(page.getByTestId(CATALOG_TEST_IDS.cardReqBadge(MAEGAN_ID))).toContainText(
    '3 INT ✗',
  );

  expect(pageErrors).toEqual([]);
});

test('adds catalog technique alongside custom technique, persists v2 localStorage across reload, and round-trips Catalog ID in ES and EN Markdown', async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.getByTestId(CHAR_TEST_IDS.dashboardNewBtn).click();
  await page.getByTestId(CHAR_TEST_IDS.profileName).fill('Zabuza');
  await setStats(page, {
    NIN: 4.0,
    TAI: 3.5,
    GEN: 1.5,
    INT: 3.5,
    FUE: 3.5,
    AGI: 3.5,
    SM: 3.0,
    ESTAMINA: 2.5,
  });

  // Add custom technique
  await page.getByTestId(CHAR_TEST_IDS.techAddBtn).click();
  await page.getByTestId(CHAR_TEST_IDS.techInputName).fill('Corte Propio');
  await page.getByTestId(CHAR_TEST_IDS.techInputRank).selectOption('E');
  await page.getByTestId(CHAR_TEST_IDS.techInputFormula).fill('TAI * 0.5');
  await page.getByTestId(CHAR_TEST_IDS.techSaveBtn).click();

  // Add catalog technique from picker modal
  await page.getByTestId(CHAR_TEST_IDS.techAddFromCatalogBtn).click();
  await expect(page.getByTestId(CATALOG_TEST_IDS.pickerModal)).toBeVisible();
  await page.getByTestId(CATALOG_TEST_IDS.pickerSearchInput).fill('maegan');
  await page.getByTestId(CATALOG_TEST_IDS.pickerAddBtn(MAEGAN_ID)).click();
  await expect(page.getByTestId(CATALOG_TEST_IDS.pickerAddBtn(MAEGAN_ID))).toBeDisabled();
  await page.getByTestId(CATALOG_TEST_IDS.pickerCloseBtn).click();

  // Verify 2 cards: custom has Edit button, catalog has Glossary badge + req badge + live calc + no Edit button
  const techItems = page.locator('[data-testid^="tech-item-"]');
  await expect(techItems).toHaveCount(2);
  await expect(page.locator('[data-testid^="tech-edit-"]')).toHaveCount(1);
  await expect(page.locator('[data-testid^="tech-catalog-badge-"]')).toHaveCount(1);
  await expect(page.locator('[data-testid^="tech-req-badge-"]').first()).toContainText(
    'Requisitos cumplidos',
  );
  await expect(page.locator('[data-testid^="tech-calc-"]').nth(1)).toContainText('580');

  // Save character & reload page -> verify v2 schema + persistence
  await page.getByTestId(CHAR_TEST_IDS.editorSaveBtn).click();
  const rawStored = await page.evaluate(
    (key) => window.localStorage.getItem(key),
    CHARACTER_STORAGE_KEY,
  );
  expect(JSON.parse(rawStored!).version).toBe(2);

  await page.reload();
  const card = page.locator('[data-testid^="character-card-"]').first();
  await expect(card).toContainText('Zabuza');
  await expect(card).toContainText('2 técnicas');
  const cardId = getCardIdFromTestId(await card.getAttribute('data-testid'));

  await page.getByTestId(CHAR_TEST_IDS.cardEdit(cardId)).click();
  await expect(page.locator('[data-testid^="tech-catalog-badge-"]')).toHaveCount(1);
  await expect(page.locator('[data-testid^="tech-calc-"]').nth(1)).toContainText('580');

  // Export Spanish Markdown and verify ID de catálogo + re-import in ES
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

  const [esDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId(CHAR_TEST_IDS.editorExportMdBtn).click(),
  ]);
  expect(esDownload.suggestedFilename()).toBe('zabuza.md');
  const esMd = await page.evaluate(async () => {
    const blob = (window as unknown as { __lastExportedBlob: Blob | null }).__lastExportedBlob;
    return blob ? await blob.text() : '';
  });
  expect(esMd).toContain(`- **ID de catálogo:** ${MAEGAN_ID}`);

  await page.getByTestId(CHAR_TEST_IDS.editorImportBtn).click();
  await page.getByTestId(CHAR_TEST_IDS.mdTextarea).fill(esMd);
  await expect(page.getByTestId(CHAR_TEST_IDS.mdWarnings)).toHaveCount(0);
  await expect(page.getByTestId(CHAR_TEST_IDS.mdPreview)).toContainText('Glosario');
  await page.getByTestId(CHAR_TEST_IDS.mdCloseBtn).click();

  // Switch to EN, export English Markdown, and verify Catalog ID + re-import in EN
  await page.getByTestId(APP_TEST_IDS.localeEnBtn).click();
  const [enDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId(CHAR_TEST_IDS.editorExportMdBtn).click(),
  ]);
  expect(enDownload.suggestedFilename()).toBe('zabuza.md');
  const enMd = await page.evaluate(async () => {
    const blob = (window as unknown as { __lastExportedBlob: Blob | null }).__lastExportedBlob;
    return blob ? await blob.text() : '';
  });
  expect(enMd).toContain(`- **Catalog ID:** ${MAEGAN_ID}`);

  await page.getByTestId(CHAR_TEST_IDS.editorImportBtn).click();
  await page.getByTestId(CHAR_TEST_IDS.mdTextarea).fill(enMd);
  await expect(page.getByTestId(CHAR_TEST_IDS.mdWarnings)).toHaveCount(0);
  await expect(page.getByTestId(CHAR_TEST_IDS.mdPreview)).toContainText('Glossary');

  expect(pageErrors).toEqual([]);
});

for (const viewport of [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'mobile', width: 390, height: 844 },
]) {
  test(`no horizontal overflow in Glossary on ${viewport.name}`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.getByTestId(APP_TEST_IDS.tabGlossary).click();
    await expect(page.getByTestId(CATALOG_TEST_IDS.resultsCount)).toContainText('766');

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
}
