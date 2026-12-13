import { expect, test, type Page } from '@playwright/test';
import { APP_TEST_IDS, CHAR_TEST_IDS } from '../../src/characters/constants/ui';
import { COMBAT_TEST_IDS } from '../../src/combat/constants/ui';

async function getMiniCellOverflowIssues(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const issues: string[] = [];
    const cells = Array.from(document.querySelectorAll('.combat-mini-cell'));
    for (const cell of cells) {
      if (cell.scrollWidth > cell.clientWidth + 1) {
        issues.push(`cell overflow: ${cell.scrollWidth} > ${cell.clientWidth}`);
      }
      const cellRect = cell.getBoundingClientRect();
      const stepBtns = Array.from(cell.querySelectorAll('.combat-step-btn'));
      for (const btn of stepBtns) {
        const btnRect = btn.getBoundingClientRect();
        if (btnRect.right > cellRect.right + 1 || btnRect.left < cellRect.left - 1) {
          issues.push(
            `step-btn out of cell bounds: btn[${btnRect.left},${btnRect.right}] vs cell[${cellRect.left},${cellRect.right}]`,
          );
        }
      }
    }
    return issues;
  });
}

async function getSourceTabIssues(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const issues: string[] = [];
    const buttons = Array.from(document.querySelectorAll('.combat-source-tabs button'));
    const rects = buttons.map((btn) => ({
      text: btn.textContent?.trim() ?? '',
      scrollW: btn.scrollWidth,
      clientW: btn.clientWidth,
      rect: btn.getBoundingClientRect(),
    }));
    for (const item of rects) {
      if (item.scrollW > item.clientW + 1) {
        issues.push(`tab overflow "${item.text}": ${item.scrollW} > ${item.clientW}`);
      }
    }
    for (let i = 0; i < rects.length; i += 1) {
      for (let j = i + 1; j < rects.length; j += 1) {
        const a = rects[i]!.rect;
        const b = rects[j]!.rect;
        const overlaps =
          a.left < b.right - 1 &&
          a.right > b.left + 1 &&
          a.top < b.bottom - 1 &&
          a.bottom > b.top + 1;
        if (overlaps) {
          issues.push(`tab overlap "${rects[i]!.text}" vs "${rects[j]!.text}"`);
        }
      }
    }
    return issues;
  });
}

test.describe('Combat Calculator E2E', () => {
  test('Desktop (1280x720): Saved profile -> 2v2 setup, R1 3 actions -> R2 5 actions', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');

    // Create a saved character profile
    await page.getByTestId(CHAR_TEST_IDS.dashboardNewBtn).click();
    await page.getByTestId(CHAR_TEST_IDS.profileName).fill('Renji');
    await page.getByTestId(CHAR_TEST_IDS.editorSaveBtn).click();

    // Send character to Combat from Dashboard
    await page.getByTestId(APP_TEST_IDS.tabDashboard).click();
    const combatButtons = page.locator('[data-testid^="card-combat-"]');
    await expect(combatButtons.first()).toBeVisible();
    await combatButtons.first().click();

    await expect(page.getByTestId(COMBAT_TEST_IDS.setupPanel)).toBeVisible();

    // Override Attacker 1 VIT & VEL
    await page.getByTestId(COMBAT_TEST_IDS.setupSlotVitInput('slot-attacker-1')).fill('2500');
    await page.getByTestId(COMBAT_TEST_IDS.setupSlotVelInput('slot-attacker-1')).fill('9');

    // Add Attacker 2 & Defender 2 for 2v2
    await page.getByTestId(COMBAT_TEST_IDS.setupAddAttackerBtn).click();
    await page.getByTestId(COMBAT_TEST_IDS.setupAddDefenderBtn).click();

    await page.getByTestId(COMBAT_TEST_IDS.setupStartBtn).click();

    // Round 1 in 2v2 must start with 3 actions per team (Rule 2.2.1)
    await expect(page.getByTestId(COMBAT_TEST_IDS.headerRoundBadge)).toContainText('Ronda 1');
    await expect(page.getByTestId(COMBAT_TEST_IDS.headerAttackerActions)).toContainText('3/3 ACC');
    await expect(page.getByTestId(COMBAT_TEST_IDS.headerDefenderActions)).toContainText('3/3 ACC');
    await expect(page.getByTestId(COMBAT_TEST_IDS.headerActiveTurn)).toContainText('Renji (VEL 9)');

    // Element-level layout check: .combat-mini-cell & .combat-step-btn must not overflow in 2v2
    expect(await getMiniCellOverflowIssues(page)).toEqual([]);

    // Pass all 4 turns to advance to Round 2 -> actions upgrade to 5/5 (Rule 2.2)
    for (let i = 0; i < 4; i += 1) {
      await page.getByTestId(COMBAT_TEST_IDS.bottomPassTurnBtn).click();
    }

    await expect(page.getByTestId(COMBAT_TEST_IDS.headerRoundBadge)).toContainText('Ronda 2');
    await expect(page.getByTestId(COMBAT_TEST_IDS.headerAttackerActions)).toContainText('5/5 ACC');
    await expect(page.getByTestId(COMBAT_TEST_IDS.headerDefenderActions)).toContainText('5/5 ACC');
  });

  test('Desktop (1280x720): 2v1 solo combatant receives 0 / 4 quota for 0/1 CH skills', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');
    await page.getByTestId(APP_TEST_IDS.tabCombat).click();

    await page.getByTestId(COMBAT_TEST_IDS.setupAddAttackerBtn).click();
    await page.getByTestId(COMBAT_TEST_IDS.setupStartBtn).click();

    await page.getByTestId(COMBAT_TEST_IDS.combatantExpandBtn('slot-defender-1')).click();
    await expect(
      page.getByTestId(COMBAT_TEST_IDS.combatantZeroOneChText('slot-defender-1')),
    ).toHaveText('0 / 4');
    await expect(
      page.getByTestId(COMBAT_TEST_IDS.combatantZeroOneChText('slot-attacker-1')),
    ).toHaveText('0 / 2');
  });

  test.describe('Mobile (390x844)', () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test('zero horizontal overflow, glossary CD, INT tools, Clash assistant, reload persistence & i18n', async ({
      page,
    }) => {
      await page.goto('/');
      await page.getByTestId(APP_TEST_IDS.tabCombat).click();

      await expect(page.getByTestId(COMBAT_TEST_IDS.setupPanel)).toBeVisible();
      const setupOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      );
      expect(setupOverflow).toBe(true);

      // Start 1v1 combat
      await page.getByTestId(COMBAT_TEST_IDS.setupSlotNameInput('slot-attacker-1')).fill('Sasui');
      await page.getByTestId(COMBAT_TEST_IDS.setupSlotVelInput('slot-attacker-1')).fill('9');
      await page.getByTestId(COMBAT_TEST_IDS.setupSlotNameInput('slot-defender-1')).fill('Rival');
      await page.getByTestId(COMBAT_TEST_IDS.setupSlotVelInput('slot-defender-1')).fill('7');
      await page.getByTestId(COMBAT_TEST_IDS.setupStartBtn).click();

      await expect(page.getByTestId(COMBAT_TEST_IDS.headerBar)).toBeVisible();
      const activeOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      );
      expect(activeOverflow).toBe(true);

      // Element-level layout check on mobile (390x844): .combat-mini-cell & .combat-step-btn stay within bounds
      expect(await getMiniCellOverflowIssues(page)).toEqual([]);

      // Log a skill from Glossary / Manual with 3R CD & 1 CH
      await page.getByTestId(COMBAT_TEST_IDS.bottomLogSkillBtn).click();
      await expect(page.getByTestId(COMBAT_TEST_IDS.actionModal)).toBeVisible();

      // Element-level layout check: .combat-source-tabs buttons must not overflow or overlap
      expect(await getSourceTabIssues(page)).toEqual([]);

      await page.getByTestId(COMBAT_TEST_IDS.actionSourceGlossaryBtn).click();
      await page.getByTestId(COMBAT_TEST_IDS.actionSearchInput).fill('Gokakyu');
      const firstPick = page.locator('[data-testid^="combat-action-pick-"]').first();
      await expect(firstPick).toBeVisible();
      await firstPick.click();

      // Set 3R cooldown and 1 CH to verify both CD tracking and 0/1 CH quota
      await page.getByTestId(COMBAT_TEST_IDS.actionManualChInput).fill('1');
      await page.getByTestId(COMBAT_TEST_IDS.actionManualCdSelect).selectOption('EVERY_3_ROUNDS');
      await page.getByTestId(COMBAT_TEST_IDS.actionSubmitBtn).click();

      await expect(page.getByTestId(COMBAT_TEST_IDS.headerAttackerActions)).toContainText('2/3 ACC');
      await expect(
        page.getByTestId(COMBAT_TEST_IDS.combatantZeroOneChText('slot-attacker-1')),
      ).toHaveText('1 / 2');
      await expect(
        page.locator('[data-testid^="combat-cd-slot-attacker-1-"]').first(),
      ).toContainText('R1 → Disp. R4');

      // Verify cooldown re-use prevention: picking the same skill on CD is disabled,
      // and switching actor back to Sasui disables submit when that skill is already on CD
      await page.getByTestId(COMBAT_TEST_IDS.bottomLogSkillBtn).click();
      await page.getByTestId(COMBAT_TEST_IDS.actionSourceGlossaryBtn).click();
      await page.getByTestId(COMBAT_TEST_IDS.actionSearchInput).fill('Gokakyu');
      await expect(page.locator('[data-testid^="combat-action-pick-"]').first()).toBeDisabled();

      const actorSelect = page.getByTestId(COMBAT_TEST_IDS.actionModal).locator('select').first();
      await actorSelect.selectOption('slot-defender-1');
      await expect(page.locator('[data-testid^="combat-action-pick-"]').first()).toBeEnabled();
      await page.locator('[data-testid^="combat-action-pick-"]').first().click();
      await expect(page.getByTestId(COMBAT_TEST_IDS.actionSubmitBtn)).toBeEnabled();
      await actorSelect.selectOption('slot-attacker-1');
      await expect(page.getByTestId(COMBAT_TEST_IDS.actionSubmitBtn)).toBeDisabled();

      await page.keyboard.press('Escape');
      await expect(page.getByTestId(COMBAT_TEST_IDS.actionModal)).toHaveCount(0);

      // Use [Usos INT] tool (Kibaku Fuda)
      const atkCard = page.getByTestId(COMBAT_TEST_IDS.combatantCard('slot-attacker-1'));
      await atkCard.getByRole('button', { name: /Herramientas/i }).click();
      await page
        .getByTestId(COMBAT_TEST_IDS.combatantToolUseBtn('slot-attacker-1', 'tool-kibaku-fuuda'))
        .click();
      await expect(
        page.getByTestId(COMBAT_TEST_IDS.combatantIntUsesText('slot-attacker-1')),
      ).toHaveText('2 / 3');

      // Record damage using Clash & Defense Assistant (-20% elemental clash)
      await page.getByTestId(COMBAT_TEST_IDS.bottomLogDamageBtn).click();
      await page.getByTestId(COMBAT_TEST_IDS.damageTargetSelect).selectOption('slot-defender-1');
      await page.getByTestId(COMBAT_TEST_IDS.damageAssistantToggle).click();
      await page.getByTestId(COMBAT_TEST_IDS.damageAssistantAttackInput).fill('1000');
      await page.getByTestId(COMBAT_TEST_IDS.damageAssistantAttackElemSelect).selectOption('KATON');
      await page.getByTestId(COMBAT_TEST_IDS.damageAssistantDefValueInput).fill('500');
      await page.getByTestId(COMBAT_TEST_IDS.damageAssistantDefElemSelect).selectOption('SUITON');
      await page.getByTestId(COMBAT_TEST_IDS.damageAssistantApplyBtn).click();

      // 1000 * 0.8 (Katon weak vs Suiton) - 500 = 300
      await expect(page.getByTestId(COMBAT_TEST_IDS.damageAmountInput)).toHaveValue('300');
      await page.getByTestId(COMBAT_TEST_IDS.damageSubmitBtn).click();

      await expect(
        page.getByTestId(COMBAT_TEST_IDS.combatantVitText('slot-defender-1')),
      ).toHaveText('900 / 1200');

      // Direct damage entry + Undo restoration check
      await page.getByTestId(COMBAT_TEST_IDS.bottomLogDamageBtn).click();
      await page.getByTestId(COMBAT_TEST_IDS.damageTargetSelect).selectOption('slot-defender-1');
      await page.getByTestId(COMBAT_TEST_IDS.damageAmountInput).fill('100');
      await page.getByTestId(COMBAT_TEST_IDS.damageSubmitBtn).click();
      await expect(
        page.getByTestId(COMBAT_TEST_IDS.combatantVitText('slot-defender-1')),
      ).toHaveText('800 / 1200');

      await page.getByTestId(COMBAT_TEST_IDS.headerUndoBtn).click();
      await expect(
        page.getByTestId(COMBAT_TEST_IDS.combatantVitText('slot-defender-1')),
      ).toHaveText('900 / 1200');

      // Reload persistence check
      await page.reload();
      await page.getByTestId(APP_TEST_IDS.tabCombat).click();
      await expect(
        page.getByTestId(COMBAT_TEST_IDS.combatantVitText('slot-defender-1')),
      ).toHaveText('900 / 1200');
      await expect(
        page.getByTestId(COMBAT_TEST_IDS.combatantIntUsesText('slot-attacker-1')),
      ).toHaveText('2 / 3');

      // Pass both turns to reach Round 2 and verify 0/1 CH quota resets to 0 / 2
      await page.getByTestId(COMBAT_TEST_IDS.bottomPassTurnBtn).click();
      await page.getByTestId(COMBAT_TEST_IDS.bottomPassTurnBtn).click();
      await expect(page.getByTestId(COMBAT_TEST_IDS.headerRoundBadge)).toContainText('Ronda 2');
      await expect(
        page.getByTestId(COMBAT_TEST_IDS.combatantZeroOneChText('slot-attacker-1')),
      ).toHaveText('0 / 2');

      // Locale switch ES -> EN
      await page.getByTestId(APP_TEST_IDS.localeEnBtn).click();
      await expect(page.getByTestId(COMBAT_TEST_IDS.headerRoundBadge)).toContainText('Round 2');
      await expect(page.getByTestId(COMBAT_TEST_IDS.bottomPassTurnBtn)).toContainText('Pass Turn');

      // Verify EN mobile source tabs have zero overflow/overlap too
      await page.getByTestId(COMBAT_TEST_IDS.bottomLogSkillBtn).click();
      await expect(page.getByTestId(COMBAT_TEST_IDS.actionModal)).toBeVisible();
      expect(await getSourceTabIssues(page)).toEqual([]);
      await page.keyboard.press('Escape');
      await expect(page.getByTestId(COMBAT_TEST_IDS.actionModal)).toHaveCount(0);
    });
  });
});
