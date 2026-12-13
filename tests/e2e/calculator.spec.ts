import { expect, test, type Page } from '@playwright/test';
import { APP_TEST_IDS } from '../../src/characters/constants/ui';
import { STAT_KEYS, type StatKey, type StatsMap } from '../../src/rules/index';
import { TEST_IDS } from '../../src/stats/constants/ui';

async function setStat(page: Page, key: StatKey, value: number) {
  await page.getByTestId(TEST_IDS.statSlider(key)).fill(String(value));
  await expect(page.getByTestId(TEST_IDS.statValue(key))).toHaveText(value.toFixed(1));
}

async function setStats(page: Page, stats: StatsMap) {
  for (const key of STAT_KEYS) await setStat(page, key, stats[key]);
}

function build(values: [number, number, number, number, number, number, number, number]): StatsMap {
  const [NIN, TAI, GEN, INT, FUE, AGI, SM, ESTAMINA] = values;
  return { NIN, TAI, GEN, INT, FUE, AGI, SM, ESTAMINA };
}

async function expectRank(page: Page, total: string, badge: string, promotion: string | null) {
  await expect(page.getByTestId(TEST_IDS.totalPoints)).toHaveText(`${total} / 35.5`);
  await expect(page.getByTestId(TEST_IDS.rankBadge)).toHaveText(badge);
  const notice = page.getByTestId(TEST_IDS.promotionNotice);
  if (promotion === null) {
    await expect(notice).toHaveCount(0);
  } else {
    await expect(notice).toHaveText(`Requisito de ascenso en ${promotion}`);
  }
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.getByTestId(APP_TEST_IDS.tabEditor).click();
});

test('initial load shows baseline state', async ({ page }) => {
  await expect(page).toHaveTitle('NSHRPG — Fichas y Calculadora de STATs');
  for (const key of STAT_KEYS) {
    await expect(page.getByTestId(TEST_IDS.statValue(key))).toHaveText('0.5');
    await expect(page.getByTestId(TEST_IDS.statDec(key))).toBeDisabled();
    await expect(page.getByTestId(TEST_IDS.statInc(key))).toBeEnabled();
  }
  await expectRank(page, '4', 'Sin rango (Incompleto)', null);
  await expect(page.getByTestId(TEST_IDS.totalStatus)).toHaveText('Por debajo del mínimo (15)');
  await expect(page.getByTestId(TEST_IDS.validationIssue('TOTAL_BELOW_MIN'))).toHaveText(
    'Total insuficiente (4 / 15): faltan 11 puntos para alcanzar Rango D.',
  );
  await expect(page.getByTestId(TEST_IDS.validationValid)).toHaveCount(0);

  await expect(page.getByTestId(TEST_IDS.derivedVit)).toHaveText('1575');
  await expect(page.getByTestId(TEST_IDS.derivedCh)).toHaveText('75');
  await expect(page.getByTestId(TEST_IDS.derivedSpeed)).toHaveText('5');
  await expect(page.getByTestId(TEST_IDS.derivedRes)).toHaveText('0%');
  await expect(page.getByTestId(TEST_IDS.derivedRef)).toHaveText('1');
  await expect(page.getByTestId(TEST_IDS.derivedPer)).toHaveText('1');

  await expect(page.getByTestId(TEST_IDS.specialIntItems)).toContainText('0 objetos/armas suplementarias en combate');
  await expect(page.getByTestId(TEST_IDS.specialFueSlots)).toContainText('1 huecos de equipamiento');
  await expect(page.getByTestId(TEST_IDS.specialFueSlots)).toContainText('Pequeñas = 0 · Medianas = 1 · Grandes = 2');
  await expect(page.getByTestId(TEST_IDS.specialSmSeals)).toHaveAttribute('data-active', 'false');
});

test('controls update total, derived attributes and special effects live', async ({ page }) => {
  // Sliders
  for (const key of ['NIN', 'TAI', 'GEN', 'INT'] as const) await setStat(page, key, 2);
  // Buttons: FUE 0.5 -> 2.0
  for (let i = 0; i < 3; i++) await page.getByTestId(TEST_IDS.statInc('FUE')).click();
  await expect(page.getByTestId(TEST_IDS.statValue('FUE'))).toHaveText('2.0');
  await setStat(page, 'AGI', 2);
  await setStat(page, 'SM', 1.5);
  await setStat(page, 'ESTAMINA', 1.5);

  await expectRank(page, '15', 'Rango D', null);
  await expect(page.getByTestId(TEST_IDS.totalStatus)).toHaveText('Dentro del rango permitido (15 – 35.5)');
  await expect(page.getByTestId(TEST_IDS.validationValid)).toBeVisible();

  await setStat(page, 'FUE', 5);
  await expect(page.getByTestId(TEST_IDS.statInc('FUE'))).toBeDisabled();
  await expect(page.getByTestId(TEST_IDS.derivedVit)).toHaveText('2250');
  await expect(page.getByTestId(TEST_IDS.derivedRes)).toHaveText('25%');
  await expect(page.getByTestId(TEST_IDS.specialFueSlots)).toContainText('6 huecos de equipamiento');

  await setStat(page, 'AGI', 4.5);
  await expect(page.getByTestId(TEST_IDS.derivedSpeed)).toHaveText('9');
  await expect(page.getByTestId(TEST_IDS.derivedRef)).toHaveText('3');

  await setStat(page, 'INT', 3.5);
  await expect(page.getByTestId(TEST_IDS.derivedPer)).toHaveText('2');
  await expect(page.getByTestId(TEST_IDS.specialIntItems)).toContainText('3 objetos/armas suplementarias en combate');

  await setStat(page, 'ESTAMINA', 4);
  await setStat(page, 'SM', 5);
  await expect(page.getByTestId(TEST_IDS.derivedCh)).toHaveText('650');
  await expect(page.getByTestId(TEST_IDS.specialSmSeals)).toHaveAttribute('data-active', 'true');
});

test('rank progression shows badges and promotion markers', async ({ page }) => {
  await setStats(page, build([2, 2, 2, 2, 2, 2, 2, 1]));
  await expectRank(page, '15', 'Rango D', null);

  await setStat(page, 'ESTAMINA', 2);
  await expectRank(page, '16', 'Rango C', null);

  await setStats(page, build([2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5]));
  await expectRank(page, '20', 'Rango B', '20*');

  await setStats(page, build([3.5, 3.5, 3.5, 3.5, 3.5, 3.5, 2.5, 2.5]));
  await expectRank(page, '26', 'Rango A', '26*');

  await setStats(page, build([4, 4, 4, 4, 4, 4, 4, 3]));
  await expectRank(page, '31', 'Rango S', '31*');
  await expect(page.getByTestId(TEST_IDS.validationValid)).toBeVisible();

  await setStats(page, build([5, 5, 5, 5, 4, 4, 4, 4]));
  await expectRank(page, '36', 'Excede máximo', null);
  await expect(page.getByTestId(TEST_IDS.totalStatus)).toHaveText('Por encima del máximo (35.5)');
  await expect(page.getByTestId(TEST_IDS.validationIssue('TOTAL_ABOVE_MAX'))).toBeVisible();

  const scale = page.getByTestId(TEST_IDS.rankScale);
  await expect(scale.getByTestId(TEST_IDS.rankTier('D'))).toContainText('15–15.5');
  await expect(scale.getByTestId(TEST_IDS.rankTier('C'))).toContainText('16–19.5');
  await expect(scale.getByTestId(TEST_IDS.rankTier('B'))).toContainText('20*–25.5');
  await expect(scale.getByTestId(TEST_IDS.rankTier('A'))).toContainText('26*–30.5');
  await expect(scale.getByTestId(TEST_IDS.rankTier('S'))).toContainText('31*–35.5');
});

test('rank cap validation: Rank C forbids 4.5', async ({ page }) => {
  await setStats(page, build([4.5, 1.5, 1.5, 1.5, 1.5, 1.5, 1.5, 2.5]));
  await expectRank(page, '16', 'Rango C', null);
  await expect(page.getByTestId(TEST_IDS.validationIssue('CAP_UNDER_RANK_B'))).toHaveText(
    'En Rango D y C (total menor a 20), ningún STAT puede ser 4.5 o 5.0 (máximo permitido: 4.0).',
  );
  await expect(page.getByTestId(TEST_IDS.statRow('NIN'))).toHaveClass(/stat-row--flagged/);

  await page.getByTestId(TEST_IDS.statDec('NIN')).click();
  await expect(page.getByTestId(TEST_IDS.statValue('NIN'))).toHaveText('4.0');
  await expect(page.getByTestId(TEST_IDS.validationIssue('CAP_UNDER_RANK_B'))).toHaveCount(0);
  await expect(page.getByTestId(TEST_IDS.validationValid)).toBeVisible();
  await expect(page.getByTestId(TEST_IDS.statRow('NIN'))).not.toHaveClass(/stat-row--flagged/);
});

test('rank cap validation: Rank B low vs high tier', async ({ page }) => {
  await setStats(page, build([4.5, 5, 2, 2, 2, 2, 1.5, 1]));
  await expectRank(page, '20', 'Rango B', '20*');
  await expect(page.getByTestId(TEST_IDS.validationIssue('CAP_RANK_B_LOW'))).toContainText(
    'Actual: 1 en 4.5 y 1 en 5.0.',
  );
  await expect(page.getByTestId(TEST_IDS.rankRuleSummary)).toContainText('20 – 23.5');

  await setStat(page, 'GEN', 4);
  await setStat(page, 'INT', 4);
  await expectRank(page, '24', 'Rango B', '20*');
  await expect(page.getByTestId(TEST_IDS.validationIssue('CAP_RANK_B_LOW'))).toHaveCount(0);
  await expect(page.getByTestId(TEST_IDS.validationValid)).toBeVisible();
  await expect(page.getByTestId(TEST_IDS.rankRuleSummary)).toContainText('24 – 25.5');
});

test('rank cap validation: Rank A option limits', async ({ page }) => {
  await setStats(page, build([4.5, 4.5, 4.5, 5, 5, 1, 1, 0.5]));
  await expectRank(page, '26', 'Rango A', '26*');
  await expect(page.getByTestId(TEST_IDS.validationIssue('CAP_RANK_A'))).toContainText(
    'Actual: 3 en 4.5 y 2 en 5.0.',
  );

  await page.getByTestId(TEST_IDS.statInc('ESTAMINA')).click();
  await page.getByTestId(TEST_IDS.statDec('GEN')).click();
  await expectRank(page, '26', 'Rango A', '26*');
  await expect(page.getByTestId(TEST_IDS.validationIssue('CAP_RANK_A'))).toHaveCount(0);
  await expect(page.getByTestId(TEST_IDS.validationValid)).toBeVisible();
});

test('reset returns all STATs to baseline', async ({ page }) => {
  await setStats(page, build([4, 4, 4, 4, 4, 4, 4, 3]));
  await expectRank(page, '31', 'Rango S', '31*');

  await page.getByTestId(TEST_IDS.resetButton).click();
  for (const key of STAT_KEYS) {
    await expect(page.getByTestId(TEST_IDS.statValue(key))).toHaveText('0.5');
  }
  await expectRank(page, '4', 'Sin rango (Incompleto)', null);
});

for (const viewport of [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'mobile', width: 390, height: 844 },
]) {
  test(`no horizontal overflow on ${viewport.name}`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto('/');
    await page.getByTestId(APP_TEST_IDS.tabEditor).click();
    await expect(page.getByTestId(TEST_IDS.rankBadge)).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
}
