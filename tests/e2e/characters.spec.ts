import { expect, test, type Page } from '@playwright/test';
import { APP_TEST_IDS, CHAR_TEST_IDS } from '../../src/characters/constants/ui';
import { CHARACTER_STORAGE_KEY } from '../../src/characters/constants/storage';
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

test('create character, validate name, auto-calculate STAT×100 formulas, and persist across reload', async ({
  page,
}) => {
  await expect(page.getByTestId(CHAR_TEST_IDS.dashboardEmpty)).toBeVisible();
  await page.getByTestId(CHAR_TEST_IDS.dashboardNewBtn).click();

  // Saving without name shows inline validation error
  await page.getByTestId(CHAR_TEST_IDS.editorSaveBtn).click();
  await expect(page.getByTestId(CHAR_TEST_IDS.profileNameError)).toBeVisible();

  await page.getByTestId(CHAR_TEST_IDS.profileName).fill('Sasuke Uchiha');
  await page.getByTestId(CHAR_TEST_IDS.profileVillage).fill('Konohagakure');
  await page.getByTestId(CHAR_TEST_IDS.profileNinjaRank).selectOption('Chūnin');
  await page.getByTestId(CHAR_TEST_IDS.profileSpecialty).fill('Clan Uchiha · Katon');

  // Rank A valid distribution (total 26, two 5.0 stats)
  await setStats(page, {
    NIN: 5.0,
    TAI: 5.0,
    GEN: 3.0,
    INT: 2.5,
    FUE: 4.0,
    AGI: 2.5,
    SM: 2.0,
    ESTAMINA: 2.0,
  });

  // Technique 1: (TAI * 0.5) + (FUE * 0.6) => 490
  await page.getByTestId(CHAR_TEST_IDS.techAddBtn).click();
  await page.getByTestId(CHAR_TEST_IDS.techInputName).fill('Patada Giratoria');
  await page.getByTestId(CHAR_TEST_IDS.techInputCategory).selectOption('TAIJUTSU');
  await page.getByTestId(CHAR_TEST_IDS.techInputRank).selectOption('D');
  await page.getByTestId(CHAR_TEST_IDS.techInputEffectType).selectOption('DAMAGE');
  await page.getByTestId(CHAR_TEST_IDS.techInputFormula).fill('(TAI * 0.5) + (FUE * 0.6)');
  await expect(page.getByTestId(CHAR_TEST_IDS.techFormulaPreview)).toContainText('490');
  await page.getByTestId(CHAR_TEST_IDS.techSaveBtn).click();

  // Technique 2: NIN * 1,10 => 550
  await page.getByTestId(CHAR_TEST_IDS.techAddBtn).click();
  await page.getByTestId(CHAR_TEST_IDS.techInputName).fill('Katon: Gōkakyū');
  await page.getByTestId(CHAR_TEST_IDS.techInputCategory).selectOption('NINJUTSU');
  await page.getByTestId(CHAR_TEST_IDS.techInputRank).selectOption('C');
  await page.getByTestId(CHAR_TEST_IDS.techInputChakra).fill('150');
  await page.getByTestId(CHAR_TEST_IDS.techInputEffectType).selectOption('DAMAGE');
  await page.getByTestId(CHAR_TEST_IDS.techInputFormula).fill('NIN * 1,10');
  await expect(page.getByTestId(CHAR_TEST_IDS.techFormulaPreview)).toContainText('550');
  await page.getByTestId(CHAR_TEST_IDS.techSaveBtn).click();

  // Invalid formula blocks save inline
  await page.getByTestId(CHAR_TEST_IDS.techAddBtn).click();
  await page.getByTestId(CHAR_TEST_IDS.techInputName).fill('Fórmula Rota');
  await page.getByTestId(CHAR_TEST_IDS.techInputFormula).fill('NIN / 0');
  await expect(page.getByTestId(CHAR_TEST_IDS.techFormulaError)).toBeVisible();
  await expect(page.getByTestId(CHAR_TEST_IDS.techSaveBtn)).toBeDisabled();
  await page.getByTestId(CHAR_TEST_IDS.techCancelBtn).click();

  const techCalcs = page.locator('[data-testid^="tech-calc-"]');
  await expect(techCalcs).toHaveCount(2);
  await expect(techCalcs.nth(0)).toContainText('490');
  await expect(techCalcs.nth(1)).toContainText('550');

  // Save character & verify Dashboard card + reload persistence
  await page.getByTestId(CHAR_TEST_IDS.editorSaveBtn).click();
  await expect(page.getByTestId(APP_TEST_IDS.notice)).toContainText('Sasuke Uchiha');

  await page.getByTestId(APP_TEST_IDS.tabDashboard).click();
  const cards = page.locator('[data-testid^="character-card-"]');
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText('Sasuke Uchiha');
  await expect(cards.first()).toContainText('Rango A');
  await expect(cards.first()).toContainText('26 / 35.5');
  await expect(cards.first()).toContainText('Válida');
  await expect(cards.first()).toContainText('2 técnicas');

  await page.reload();
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText('Sasuke Uchiha');
  await expect(cards.first()).toContainText('2 técnicas');
});

test('edit character updates technique calculation live and persists in-place without duplication', async ({
  page,
}) => {
  await page.getByTestId(CHAR_TEST_IDS.dashboardNewBtn).click();
  await page.getByTestId(CHAR_TEST_IDS.profileName).fill('Rock Lee');
  await setStats(page, {
    NIN: 0.5,
    TAI: 5.0,
    GEN: 0.5,
    INT: 2.0,
    FUE: 4.0,
    AGI: 4.0,
    SM: 0.5,
    ESTAMINA: 3.5,
  });

  await page.getByTestId(CHAR_TEST_IDS.techAddBtn).click();
  await page.getByTestId(CHAR_TEST_IDS.techInputName).fill('Konoha Senpū');
  await page.getByTestId(CHAR_TEST_IDS.techInputFormula).fill('(TAI * 0.5) + (FUE * 0.6)');
  await page.getByTestId(CHAR_TEST_IDS.techSaveBtn).click();
  await page.getByTestId(CHAR_TEST_IDS.editorSaveBtn).click();

  await page.getByTestId(APP_TEST_IDS.tabDashboard).click();
  const card = page.locator('[data-testid^="character-card-"]').first();
  const cardId = getCardIdFromTestId(await card.getAttribute('data-testid'));

  await page.getByTestId(CHAR_TEST_IDS.cardEdit(cardId)).click();
  await expect(page.locator('[data-testid^="tech-calc-"]').first()).toContainText('490');

  // Change TAI from 5.0 to 3.0 -> (300 * 0.5) + (400 * 0.6) = 390 live!
  await setStat(page, 'TAI', 3.0);
  await expect(page.locator('[data-testid^="tech-calc-"]').first()).toContainText('390');

  await page.getByTestId(CHAR_TEST_IDS.profileName).fill('Rock Lee Editado');
  await page.getByTestId(CHAR_TEST_IDS.editorSaveBtn).click();

  await page.getByTestId(APP_TEST_IDS.tabDashboard).click();
  await expect(page.locator('[data-testid^="character-card-"]')).toHaveCount(1);
  await expect(page.getByTestId(CHAR_TEST_IDS.characterCard(cardId))).toContainText(
    'Rock Lee Editado',
  );

  await page.reload();
  await expect(page.locator('[data-testid^="character-card-"]')).toHaveCount(1);
  await page.getByTestId(CHAR_TEST_IDS.cardEdit(cardId)).click();
  await expect(page.locator('[data-testid^="tech-calc-"]').first()).toContainText('390');
});

test('inline delete confirmation cancels cleanly and deletes permanently on confirm', async ({
  page,
}) => {
  await page.getByTestId(CHAR_TEST_IDS.dashboardNewBtn).click();
  await page.getByTestId(CHAR_TEST_IDS.profileName).fill('Temporal');
  await page.getByTestId(CHAR_TEST_IDS.editorSaveBtn).click();

  await page.getByTestId(APP_TEST_IDS.tabDashboard).click();
  const card = page.locator('[data-testid^="character-card-"]').first();
  const cardId = getCardIdFromTestId(await card.getAttribute('data-testid'));

  await page.getByTestId(CHAR_TEST_IDS.cardDelete(cardId)).click();
  await page.getByTestId(CHAR_TEST_IDS.cardDeleteCancel(cardId)).click();
  await expect(page.getByTestId(CHAR_TEST_IDS.characterCard(cardId))).toBeVisible();

  await page.getByTestId(CHAR_TEST_IDS.cardDelete(cardId)).click();
  await page.getByTestId(CHAR_TEST_IDS.cardDeleteConfirm(cardId)).click();
  await expect(page.getByTestId(CHAR_TEST_IDS.dashboardEmpty)).toBeVisible();

  await page.reload();
  await expect(page.getByTestId(CHAR_TEST_IDS.dashboardEmpty)).toBeVisible();
});

test('canonical Markdown import (paste + file upload), live preview, direct save, and export round-trip', async ({
  page,
}) => {
  const sampleMarkdown = `# Itachi Uchiha

- **Aldea:** Konohagakure
- **Rango Ninja:** ANBU
- **Clan / Especialidad:** Clan Uchiha · Mangekyō

## STATs

- **NIN:** 5,0
- **TAI:** 3,5
- **GEN:** 5,0
- **INT:** 4,5
- **FUE:** 2,5
- **AGI:** 4,5
- **SM:** 4,0
- **ESTAMINA:** 2,0

## Técnicas

### Tsukuyomi
- **Categoría:** Genjutsu
- **Rango:** S
- **Chakra:** 300
- **Tipo:** Daño
- **Fórmula:** GEN * 1,10
- **Descripción:** Ilusión temporal extrema.`;

  // 1. Open modal, verify invalid text error, then paste valid MD with custom rank & comma decimals
  await page.getByTestId(CHAR_TEST_IDS.dashboardImportBtn).click();
  await expect(page.getByTestId(CHAR_TEST_IDS.mdImportModal)).toBeVisible();

  await page.getByTestId(CHAR_TEST_IDS.mdTextarea).fill('texto suelto no valido');
  await expect(page.getByTestId(CHAR_TEST_IDS.mdErrors)).toBeVisible();
  await expect(page.getByTestId(CHAR_TEST_IDS.mdLoadEditorBtn)).toBeDisabled();

  await page.getByTestId(CHAR_TEST_IDS.mdTextarea).fill(sampleMarkdown);
  await expect(page.getByTestId(CHAR_TEST_IDS.mdPreview)).toContainText('Itachi Uchiha');
  await expect(page.getByTestId(CHAR_TEST_IDS.mdPreview)).toContainText('550');

  await page.getByTestId(CHAR_TEST_IDS.mdLoadEditorBtn).click();
  await expect(page.getByTestId(CHAR_TEST_IDS.profileName)).toHaveValue('Itachi Uchiha');
  await expect(page.getByTestId(CHAR_TEST_IDS.profileNinjaRank)).toHaveValue('ANBU');
  await page.getByTestId(CHAR_TEST_IDS.editorSaveBtn).click();

  // 2. Upload .md file with warning (missing STATs) & save directly to Dashboard
  await page.getByTestId(APP_TEST_IDS.tabDashboard).click();
  await page.getByTestId(CHAR_TEST_IDS.dashboardImportBtn).click();
  await page.getByTestId(CHAR_TEST_IDS.mdFileInput).setInputFiles('tests/e2e/fixtures/shino.md');
  await expect(page.getByTestId(CHAR_TEST_IDS.mdWarnings)).toBeVisible();
  await page.getByTestId(CHAR_TEST_IDS.mdSaveDirectBtn).click();

  await expect(page.locator('[data-testid^="character-card-"]')).toHaveCount(2);
  await page.reload();
  await expect(page.locator('[data-testid^="character-card-"]')).toHaveCount(2);

  // 3. Export .md from Itachi card & validate canonical round-trip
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

  const itachiCard = page
    .locator('[data-testid^="character-card-"]')
    .filter({ hasText: 'Itachi Uchiha' })
    .first();
  const itachiId = getCardIdFromTestId(await itachiCard.getAttribute('data-testid'));

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId(CHAR_TEST_IDS.cardExport(itachiId)).click(),
  ]);
  expect(download.suggestedFilename()).toBe('itachi-uchiha.md');
  expect(await download.failure()).toBeNull();

  const exportedContent = await page.evaluate(async () => {
    const blob = (window as unknown as { __lastExportedBlob: Blob | null }).__lastExportedBlob;
    return blob ? await blob.text() : '';
  });
  expect(exportedContent).toContain('# Itachi Uchiha');
  expect(exportedContent).toContain('## STATs');
  expect(exportedContent).toContain('## Técnicas');

  const reparsed = parseCharacterMarkdown(exportedContent);
  expect(reparsed.ok).toBe(true);
  expect(reparsed.warnings).toEqual([]);
  expect(reparsed.draft.profile.name).toBe('Itachi Uchiha');
});

test('recovers gracefully from corrupted localStorage without crashing', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.evaluate((key) => {
    window.localStorage.setItem(key, '{corrupted-json-payload');
  }, CHARACTER_STORAGE_KEY);

  await page.reload();
  await expect(page.getByTestId(CHAR_TEST_IDS.dashboardEmpty)).toBeVisible();
  await expect(page.getByTestId(APP_TEST_IDS.notice)).toContainText('datos dañados');
  expect(pageErrors).toEqual([]);
});

for (const viewport of [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'mobile', width: 390, height: 844 },
]) {
  test(`no horizontal overflow on ${viewport.name} across Dashboard and Editor`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });

    // Seed a character via Markdown direct save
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
