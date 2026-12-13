import { expect, test, type Page } from '@playwright/test';
import { APP_TEST_IDS, CHAR_TEST_IDS } from '../../src/characters/constants/ui';
import { COMBAT_TEST_IDS } from '../../src/combat/constants/ui';

function trackRuntimeErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      errors.push(`console.error: ${msg.text()}`);
    }
  });
  return errors;
}

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const noOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth,
  );
  expect(noOverflow).toBe(true);
}

test.describe('Combat Calculator E2E (Log-First CALCGOAT)', () => {
  test('Desktop (1280x720): Saved profile -> direct R1 Turn 1, 2v2 R1 3/3 -> R2 5/5', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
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
    // Ensure zero R0 / terrain controls exist
    await expect(page.getByTestId('combat-setup-prep-toggle')).toHaveCount(0);
    await expect(page.getByTestId('combat-setup-terrain')).toHaveCount(0);

    // Override Attacker 1 VIT & VEL
    await page.getByTestId(COMBAT_TEST_IDS.setupSlotVitInput('slot-attacker-1')).fill('2500');
    await page.getByTestId(COMBAT_TEST_IDS.setupSlotVelInput('slot-attacker-1')).fill('9');

    // Add Attacker 2 & Defender 2 for 2v2
    await page.getByTestId(COMBAT_TEST_IDS.setupAddAttackerBtn).click();
    await page.getByTestId(COMBAT_TEST_IDS.setupAddDefenderBtn).click();
    await page.getByTestId(COMBAT_TEST_IDS.setupStartBtn).click();

    // Enters Round 1 Turn 1 directly with zero modals
    await expect(page.locator('[role="dialog"]')).toHaveCount(0);
    await expect(page.getByTestId(COMBAT_TEST_IDS.headerRoundBadge)).toContainText('Ronda 1');
    await expect(page.getByTestId(COMBAT_TEST_IDS.headerActiveTurn)).toContainText('Renji · VEL 9');
    await expect(page.getByTestId(COMBAT_TEST_IDS.headerAttackerActions)).toContainText('3/3 ACC');
    await expect(page.getByTestId(COMBAT_TEST_IDS.headerDefenderActions)).toContainText('3/3 ACC');
    await expect(page.getByTestId(COMBAT_TEST_IDS.logPanel)).toBeVisible();

    // Pass all 4 turns -> advances to Round 2 with 5/5 actions (Rule 2.2)
    for (let i = 0; i < 4; i += 1) {
      await page.getByTestId(COMBAT_TEST_IDS.headerPassTurnBtn).click();
    }
    await expect(page.getByTestId(COMBAT_TEST_IDS.headerRoundBadge)).toContainText('Ronda 2');
    await expect(page.getByTestId(COMBAT_TEST_IDS.headerAttackerActions)).toContainText('5/5 ACC');
    await expect(page.getByTestId(COMBAT_TEST_IDS.headerDefenderActions)).toContainText('5/5 ACC');

    expect(errors).toEqual([]);
  });

  test('Desktop (1280x720): 2v1 solo defender receives 0/1 CH: 4/4 quota while attackers receive 2/2', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');
    await page.getByTestId(APP_TEST_IDS.tabCombat).click();

    await page.getByTestId(COMBAT_TEST_IDS.setupAddAttackerBtn).click();
    await page.getByTestId(COMBAT_TEST_IDS.setupStartBtn).click();

    await expect(
      page.getByTestId(COMBAT_TEST_IDS.combatantZeroOneChText('slot-defender-1')),
    ).toContainText('4/4');
    await expect(
      page.getByTestId(COMBAT_TEST_IDS.combatantZeroOneChText('slot-attacker-1')),
    ).toContainText('2/2');

    expect(errors).toEqual([]);
  });

  test.describe('Mobile (390x844)', () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test('log-first inline workflow, glossary inference, edit/delete recomputation, reload persistence & i18n', async ({
      page,
    }) => {
      const errors = trackRuntimeErrors(page);
      await page.goto('/');
      await page.getByTestId(APP_TEST_IDS.tabCombat).click();

      await expect(page.getByTestId(COMBAT_TEST_IDS.setupPanel)).toBeVisible();
      await expectNoHorizontalOverflow(page);

      // Start 1v1 combat
      await page.getByTestId(COMBAT_TEST_IDS.setupSlotNameInput('slot-attacker-1')).fill('Ark');
      await page.getByTestId(COMBAT_TEST_IDS.setupSlotVelInput('slot-attacker-1')).fill('9');
      await page.getByTestId(COMBAT_TEST_IDS.setupSlotNameInput('slot-defender-1')).fill('Sasui');
      await page.getByTestId(COMBAT_TEST_IDS.setupSlotVelInput('slot-defender-1')).fill('7');
      await page.getByTestId(COMBAT_TEST_IDS.setupStartBtn).click();

      await expect(page.getByTestId(COMBAT_TEST_IDS.headerBar)).toBeVisible();
      await expect(page.getByTestId(COMBAT_TEST_IDS.logPanel)).toBeVisible();
      await expectNoHorizontalOverflow(page);

      // Tap + Añadir -> inline form opens in place (ZERO modals)
      await page.getByTestId(COMBAT_TEST_IDS.logAddBtn).click();
      await expect(page.getByTestId(COMBAT_TEST_IDS.logInlineForm)).toBeVisible();
      await expect(page.locator('[role="dialog"]')).toHaveCount(0);

      // Search glossary technique Gokakyu -> auto-fills 40 CH & 3R CD
      await page.getByTestId(COMBAT_TEST_IDS.formSkillInput).fill('Gokakyu');
      const gokakyuPick = page.getByTestId(
        COMBAT_TEST_IDS.formSuggestionItem('konohagakure/contenido-exclusivo/katon-gokakyu-no-jutsu'),
      );
      await expect(gokakyuPick).toBeVisible();
      await gokakyuPick.click();

      await expect(page.getByTestId(COMBAT_TEST_IDS.formChInput)).toHaveValue('40');
      await expect(page.getByTestId(COMBAT_TEST_IDS.formCdSelect)).toHaveValue('EVERY_3_ROUNDS');
      await page.getByTestId(COMBAT_TEST_IDS.formSubmitBtn).click();

      // Verify derived scoreboard & header update immediately
      await expect(page.getByTestId(COMBAT_TEST_IDS.combatantChText('slot-attacker-1'))).toHaveText(
        '460 / 500',
      );
      await expect(page.getByTestId(COMBAT_TEST_IDS.headerAttackerActions)).toContainText('2/3 ACC');
      await expect(
        page.locator('[data-testid^="combat-cd-slot-attacker-1-"]').first(),
      ).toContainText('R1 → R4');

      // Re-selecting the same skill shows non-blocking CD warning
      await page.getByTestId(COMBAT_TEST_IDS.logAddBtn).click();
      await page.getByTestId(COMBAT_TEST_IDS.formSkillInput).fill('Gokakyu');
      await gokakyuPick.click();
      await expect(page.getByTestId(COMBAT_TEST_IDS.formWarningBadge)).toBeVisible();
      await expect(page.getByTestId(COMBAT_TEST_IDS.formSubmitBtn)).toBeEnabled();

      // Switch Jugador pill to Defender, pick Recibe daño with damageTaken = 438
      await page.getByTestId(COMBAT_TEST_IDS.formPlayerPill('slot-defender-1')).click();
      await page.getByTestId(COMBAT_TEST_IDS.formQuickChip('take-damage')).click();
      await expect(page.getByTestId(COMBAT_TEST_IDS.formNoActionToggle)).toBeChecked();
      await page.getByTestId(COMBAT_TEST_IDS.formDamageInput).fill('438');
      await page.getByTestId(COMBAT_TEST_IDS.formSubmitBtn).click();

      await expect(page.getByTestId(COMBAT_TEST_IDS.combatantVitText('slot-defender-1'))).toHaveText(
        '762 / 1200',
      );
      await expect(page.getByTestId(COMBAT_TEST_IDS.headerDefenderActions)).toContainText('3/3 ACC');
      await expect(
        page.getByTestId(COMBAT_TEST_IDS.combatantZeroOneChText('slot-defender-1')),
      ).toContainText('2/2');

      // Log an [Usos INT] tool (Kemuridama) via unified autocomplete
      await page.getByTestId(COMBAT_TEST_IDS.logAddBtn).click();
      await page.getByTestId(COMBAT_TEST_IDS.formSkillInput).fill('Kemuridama');
      await page.getByTestId(COMBAT_TEST_IDS.formSuggestionItem('tool-kemuridama')).click();
      await expect(page.getByTestId(COMBAT_TEST_IDS.formIntToolToggle)).toBeChecked();
      await page.getByTestId(COMBAT_TEST_IDS.formSubmitBtn).click();

      await expect(
        page.getByTestId(COMBAT_TEST_IDS.combatantIntUsesText('slot-attacker-1')),
      ).toContainText('2/3');

      // Inline Edit (✎) on the 438 damage row -> change to 200 -> VIT dynamically recomputes (+238)
      const damageRow = page
        .locator('[data-testid^="combat-log-entry-"]', { hasText: '438' })
        .first();
      await damageRow.locator('[data-testid^="combat-log-edit-"]').click();
      await page.getByTestId(COMBAT_TEST_IDS.formDamageInput).fill('200');
      await page.getByTestId(COMBAT_TEST_IDS.formSubmitBtn).click();

      await expect(page.getByTestId(COMBAT_TEST_IDS.combatantVitText('slot-defender-1'))).toHaveText(
        '1000 / 1200',
      );

      // Inline Delete (✕) on Kemuridama row -> INT restores to 3/3, then Undo restores 2/3
      const toolRow = page
        .locator('[data-testid^="combat-log-entry-"]', { hasText: 'Kemuridama' })
        .first();
      await toolRow.locator('[data-testid^="combat-log-delete-"]').click();
      await expect(
        page.getByTestId(COMBAT_TEST_IDS.combatantIntUsesText('slot-attacker-1')),
      ).toContainText('3/3');

      await page.getByTestId(COMBAT_TEST_IDS.headerUndoBtn).click();
      await expect(
        page.getByTestId(COMBAT_TEST_IDS.combatantIntUsesText('slot-attacker-1')),
      ).toContainText('2/3');

      // Log a 2R+ (sustained) skill -> verify (Activo) + [Finalizar] -> R1 -> R3
      await page.getByTestId(COMBAT_TEST_IDS.logAddBtn).click();
      await page.getByTestId(COMBAT_TEST_IDS.formSkillInput).fill('Armadura');
      await page.getByTestId(COMBAT_TEST_IDS.formCdSelect).selectOption('POST_EFFECT_2_ROUNDS');
      await page.getByTestId(COMBAT_TEST_IDS.formSubmitBtn).click();

      const endSustainedBtn = page.locator('[data-testid^="combat-end-sustained-"]').first();
      await expect(endSustainedBtn).toBeVisible();
      await endSustainedBtn.click();
      await expect(
        page.locator('[data-testid^="combat-cd-slot-attacker-1-"]').filter({ hasText: 'Armadura' }),
      ).toContainText('R1 → R3');

      // Reload persistence check (nshrpg.combat.v2)
      await page.reload();
      await page.getByTestId(APP_TEST_IDS.tabCombat).click();
      await expect(page.getByTestId(COMBAT_TEST_IDS.combatantVitText('slot-defender-1'))).toHaveText(
        '1000 / 1200',
      );
      await expect(
        page.getByTestId(COMBAT_TEST_IDS.combatantIntUsesText('slot-attacker-1')),
      ).toContainText('2/3');

      // Locale switch ES <-> EN with zero horizontal overflow
      await page.getByTestId(APP_TEST_IDS.localeEnBtn).click();
      await expect(page.getByTestId(COMBAT_TEST_IDS.headerRoundBadge)).toContainText('Round 1');
      await expect(page.getByTestId(COMBAT_TEST_IDS.headerPassTurnBtn)).toContainText('Pass Turn');
      await expectNoHorizontalOverflow(page);

      // Verify touch targets >= 36px on inline buttons
      const touchCheck = await page.evaluate(() => {
        const btns = Array.from(
          document.querySelectorAll('.combat-icon-btn, .combat-log-head .btn, .combat-hud-controls .btn'),
        );
        return btns
          .map((b) => ({
            text: b.textContent?.trim() ?? '',
            h: Math.round(b.getBoundingClientRect().height),
          }))
          .filter((item) => item.h < 36);
      });
      expect(touchCheck).toEqual([]);

      expect(errors).toEqual([]);
    });
  });
});
