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

test.describe('Combat Calculator E2E (Fast Badge Composer, Accordions & Draggable Log)', () => {
  test('Desktop (1280x720): Accordions collapsed by default, Tab+Enter combo (*defender + joubu 1xC), passive tracking, and drag & drop reorder across rounds', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');

    // Create a saved character profile with a passive technique "Joubu"
    await page.getByTestId(CHAR_TEST_IDS.dashboardNewBtn).click();
    await page.getByTestId(CHAR_TEST_IDS.profileName).fill('Renji');
    await page.getByTestId(CHAR_TEST_IDS.techAddBtn).click();
    await page.getByTestId(CHAR_TEST_IDS.techInputName).fill('Joubu');
    await page.getByTestId(CHAR_TEST_IDS.techInputCategory).selectOption('PASSIVE');
    await page.getByTestId(CHAR_TEST_IDS.techSaveBtn).click();
    await page.getByTestId(CHAR_TEST_IDS.editorSaveBtn).click();

    // Send character to Combat from Dashboard
    await page.getByTestId(APP_TEST_IDS.tabDashboard).click();
    const combatButtons = page.locator('[data-testid^="card-combat-"]');
    await expect(combatButtons.first()).toBeVisible();
    await combatButtons.first().click();

    await expect(page.getByTestId(COMBAT_TEST_IDS.setupPanel)).toBeVisible();
    await page.getByTestId(COMBAT_TEST_IDS.setupSlotVitInput('slot-attacker-1')).fill('2500');
    await page.getByTestId(COMBAT_TEST_IDS.setupSlotVelInput('slot-attacker-1')).fill('9');
    await page.getByTestId(COMBAT_TEST_IDS.setupStartBtn).click();

    // Enters Round 1 Turn 1 directly with zero modals
    await expect(page.locator('[role="dialog"]')).toHaveCount(0);
    await expect(page.getByTestId(COMBAT_TEST_IDS.headerRoundBadge)).toContainText('Ronda 1');
    await expect(page.getByTestId(COMBAT_TEST_IDS.headerActiveTurn)).toContainText('Renji · VEL 9');

    // Accordions start collapsed: compact VIT/CH visible, detailed body hidden until clicked
    await expect(
      page.getByTestId(COMBAT_TEST_IDS.combatantSummaryVit('slot-attacker-1')),
    ).toContainText('2500');
    await expect(
      page.getByTestId(COMBAT_TEST_IDS.combatantAccordionBody('slot-attacker-1')),
    ).toHaveCount(0);

    // Quick composer is always ready without clicking "+ Añadir"
    const skillInput = page.getByTestId(COMBAT_TEST_IDS.formSkillInput);
    await expect(skillInput).toBeVisible();

    // Type "*def" -> suggestions appear ABOVE the input -> press Tab to add badge
    await skillInput.click();
    await skillInput.fill('*def');
    const suggestionList = page.getByTestId(COMBAT_TEST_IDS.formSuggestionList);
    await expect(suggestionList).toBeVisible();

    const isSuggestionsAboveInput = await page.evaluate(() => {
      const listEl = document.querySelector('[data-testid="combat-form-suggestions"]');
      const inputEl = document.querySelector('[data-testid="combat-form-skill-input"]');
      if (!listEl || !inputEl) return false;
      return listEl.getBoundingClientRect().bottom <= inputEl.getBoundingClientRect().top + 8;
    });
    expect(isSuggestionsAboveInput).toBe(true);

    await skillInput.press('Tab');
    await expect(page.locator('.combat-token-chip')).toHaveCount(1);

    // Stack passive "Joubu" with Tab, mark 1xC in 1 click, and press Enter to log immediately
    await skillInput.fill('jou');
    await expect(
      page.locator('[data-testid^="combat-form-pick-sheet-"]').first(),
    ).toContainText('Joubu');
    await skillInput.press('Tab');

    const quick1xCBtn = page.locator('[data-testid^="combat-form-token-1xc-"]').first();
    await expect(quick1xCBtn).toBeVisible();
    await quick1xCBtn.click();

    await skillInput.press('Enter');

    // Verify combo badges appear on the logged line
    const firstRow = page.locator('[data-testid^="combat-log-entry-"]').first();
    await expect(firstRow).toContainText('Defender / Bloqueo');
    await expect(firstRow).toContainText('Joubu');
    await expect(firstRow).toContainText('1xC');
    // NCA combo does not consume attacker's actions
    await expect(page.getByTestId(COMBAT_TEST_IDS.headerAttackerActions)).toContainText('3/3 ACC');

    // Expand Renji's accordion -> verify Joubu is recorded in Passives & per-combat uses + NCA still 1/1
    await page.getByTestId(COMBAT_TEST_IDS.combatantAccordionToggle('slot-attacker-1')).click();
    await expect(
      page.getByTestId(COMBAT_TEST_IDS.combatantAccordionBody('slot-attacker-1')),
    ).toBeVisible();
    await expect(
      page.getByTestId(COMBAT_TEST_IDS.combatantNcaText('slot-attacker-1')),
    ).toContainText('1/1');
    await expect(
      page.locator('[data-testid^="combat-tracked-slot-attacker-1-"]').first(),
    ).toContainText('Joubu');
    await expect(
      page.locator('[data-testid^="combat-tracked-slot-attacker-1-"]').first(),
    ).toContainText('1/1xC');

    // Log a non-defensive NCA (Kibaku Fūda) -> actions stay 3/3, NCA drops to 0/1; 1-click on row pill omits it (Libre -> NCA 1/1)
    await skillInput.fill('Kibaku');
    await skillInput.press('Tab');
    await skillInput.press('Enter');
    await expect(page.getByTestId(COMBAT_TEST_IDS.headerAttackerActions)).toContainText('3/3 ACC');
    await expect(
      page.getByTestId(COMBAT_TEST_IDS.combatantNcaText('slot-attacker-1')),
    ).toContainText('0/1');

    const kibakuRow = page
      .locator('[data-testid^="combat-log-entry-"]', { hasText: 'Kibaku' })
      .first();
    const kibakuNcaToggle = kibakuRow.locator('[data-testid^="combat-log-nca-toggle-"]');
    await expect(kibakuNcaToggle).toContainText('NCA 1/R');
    await kibakuNcaToggle.click();
    await expect(kibakuNcaToggle).toContainText('Libre');
    await expect(
      page.getByTestId(COMBAT_TEST_IDS.combatantNcaText('slot-attacker-1')),
    ).toContainText('1/1');

    // Delete Kibaku row to keep drag & drop test clean
    await kibakuRow.locator('[data-testid^="combat-log-delete-"]').click();

    // Log a second action (Atacar) in Round 1 -> newest appears FIRST at top of the list
    await skillInput.fill('atacar');
    await skillInput.press('Tab');
    await skillInput.press('Enter');
    await expect(page.getByTestId(COMBAT_TEST_IDS.headerAttackerActions)).toContainText('2/3 ACC');

    const rowsBefore = page.locator('[data-testid^="combat-log-entry-"]');
    await expect(rowsBefore).toHaveCount(2);
    await expect(rowsBefore.nth(0)).toContainText('Atacar');
    await expect(rowsBefore.nth(1)).toContainText('Joubu');

    // Reorder within Round 1 via drag & drop: drag older row (Joubu) above newest row (Atacar)
    const secondRow = rowsBefore.nth(1);
    const targetRow = rowsBefore.nth(0);
    await secondRow.dragTo(targetRow, { targetPosition: { x: 20, y: 4 } });

    await expect(rowsBefore.nth(0)).toContainText('Joubu');
    await expect(rowsBefore.nth(1)).toContainText('Atacar');

    // Advance to Round 2 (2 turns in 1v1) -> R2 appears, drag "Atacar" from R1 into R2
    await page.getByTestId(COMBAT_TEST_IDS.headerPassTurnBtn).click();
    await page.getByTestId(COMBAT_TEST_IDS.headerPassTurnBtn).click();
    await expect(page.getByTestId(COMBAT_TEST_IDS.headerRoundBadge)).toContainText('Ronda 2');
    await expect(page.getByTestId(COMBAT_TEST_IDS.headerAttackerActions)).toContainText('3/3 ACC');

    const atacarRow = page.locator('[data-testid^="combat-log-entry-"]', { hasText: 'Atacar' });
    const round2Group = page.getByTestId(COMBAT_TEST_IDS.logRoundGroup(2));
    await expect(round2Group).toBeVisible();
    await atacarRow.dragTo(round2Group);

    // Moving Atacar to Round 2 updates its R2 tag and recalculates Round 2 actions to 2/3
    await expect(round2Group).toContainText('Atacar');
    await expect(round2Group).toContainText('R2');
    await expect(page.getByTestId(COMBAT_TEST_IDS.headerAttackerActions)).toContainText('2/3 ACC');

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

    // Open both accordions to inspect 0/1 CH quotas
    await page.getByTestId(COMBAT_TEST_IDS.combatantAccordionToggle('slot-defender-1')).click();
    await page.getByTestId(COMBAT_TEST_IDS.combatantAccordionToggle('slot-attacker-1')).click();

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

    test('fast badge composer, glossary inference, direct per-line edit/delete, reload persistence & i18n', async ({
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
      await expect(page.getByTestId(COMBAT_TEST_IDS.logComposer)).toBeVisible();
      await expect(page.locator('[role="dialog"]')).toHaveCount(0);
      await expectNoHorizontalOverflow(page);

      // Search glossary technique Gokakyu -> click suggestion -> badge added with 40 CH & 3R -> Enter logs
      const skillInput = page.getByTestId(COMBAT_TEST_IDS.formSkillInput);
      await skillInput.click();
      await skillInput.fill('Gokakyu');
      const gokakyuPick = page.getByTestId(
        COMBAT_TEST_IDS.formSuggestionItem(
          'konohagakure/contenido-exclusivo/katon-gokakyu-no-jutsu',
        ),
      );
      await expect(gokakyuPick).toBeVisible();
      await gokakyuPick.click();
      await skillInput.press('Enter');

      // Verify compact accordion header updates immediately without even opening it
      await expect(
        page.getByTestId(COMBAT_TEST_IDS.combatantSummaryCh('slot-attacker-1')),
      ).toContainText('460');
      await expect(page.getByTestId(COMBAT_TEST_IDS.headerAttackerActions)).toContainText('2/3 ACC');

      // Open attacker accordion to verify detailed CH bar & cooldown badge
      await page.getByTestId(COMBAT_TEST_IDS.combatantAccordionToggle('slot-attacker-1')).click();
      await expect(
        page.getByTestId(COMBAT_TEST_IDS.combatantChText('slot-attacker-1')),
      ).toHaveText('460 / 500');
      await expect(
        page.locator('[data-testid^="combat-cd-slot-attacker-1-"]').first(),
      ).toContainText('R1 → R4');

      // Re-selecting the same skill shows non-blocking CD warning
      await skillInput.click();
      await skillInput.fill('Gokakyu');
      await gokakyuPick.click();
      await expect(page.getByTestId(COMBAT_TEST_IDS.formWarningBadge)).toBeVisible();
      await expect(page.getByTestId(COMBAT_TEST_IDS.formSubmitBtn)).toBeEnabled();
      // Remove badge via Backspace
      await skillInput.press('Backspace');

      // Switch player pill to Defender, tap Recibe daño quick chip (auto-opens Details), enter 438 & Enter
      await page.getByTestId(COMBAT_TEST_IDS.formPlayerPill('slot-defender-1')).click();
      await page.getByTestId(COMBAT_TEST_IDS.formQuickChip('take-damage')).click();
      await expect(page.getByTestId(COMBAT_TEST_IDS.formNoActionToggle)).toBeChecked();
      await page.getByTestId(COMBAT_TEST_IDS.formDamageInput).fill('438');
      await page.getByTestId(COMBAT_TEST_IDS.formDamageInput).press('Enter');

      await expect(
        page.getByTestId(COMBAT_TEST_IDS.combatantSummaryVit('slot-defender-1')),
      ).toContainText('762');
      await expect(page.getByTestId(COMBAT_TEST_IDS.headerDefenderActions)).toContainText('3/3 ACC');

      // Log an [Usos INT] tool (Kemuridama) via autocomplete for Attacker
      await page.getByTestId(COMBAT_TEST_IDS.formPlayerPill('slot-attacker-1')).click();
      await skillInput.click();
      await skillInput.fill('Kemuridama');
      await page.getByTestId(COMBAT_TEST_IDS.formSuggestionItem('tool-kemuridama')).click();
      await skillInput.press('Enter');

      await expect(
        page.getByTestId(COMBAT_TEST_IDS.combatantIntUsesText('slot-attacker-1')),
      ).toContainText('2/3');

      // Direct in-place Edit (✎) on the 438 damage row -> change to 200 -> VIT dynamically recomputes (+238)
      const damageRow = page
        .locator('[data-testid^="combat-log-entry-"]', { hasText: '438' })
        .first();
      await damageRow.locator('[data-testid^="combat-log-edit-"]').click();
      const inlineEditor = page.locator('[data-testid^="combat-log-editor-"]').first();
      await expect(inlineEditor).toBeVisible();
      const editDmgInput = inlineEditor.locator('[data-testid^="combat-edit-damage-"]');
      await editDmgInput.fill('200');
      await editDmgInput.press('Enter');

      await expect(
        page.getByTestId(COMBAT_TEST_IDS.combatantSummaryVit('slot-defender-1')),
      ).toContainText('1000');

      // Log Shousen no Jutsu healing (+150 VIT) for Defender -> VIT rises from 1000 to 1150 & green +150 VIT pill appears
      await page.getByTestId(COMBAT_TEST_IDS.formPlayerPill('slot-defender-1')).click();
      await skillInput.click();
      await skillInput.fill('Shousen');
      const shousenPick = page.getByTestId(
        COMBAT_TEST_IDS.formSuggestionItem('general/iryo-ninjutsu/shousen-no-jutsu'),
      );
      await expect(shousenPick).toBeVisible();
      await shousenPick.click();
      await expect(page.getByTestId(COMBAT_TEST_IDS.formHealInput)).toBeVisible();
      await page.getByTestId(COMBAT_TEST_IDS.formHealInput).fill('150');
      await page.getByTestId(COMBAT_TEST_IDS.formHealInput).press('Enter');

      await expect(
        page.getByTestId(COMBAT_TEST_IDS.combatantSummaryVit('slot-defender-1')),
      ).toContainText('1150');
      await expect(
        page.locator('[data-testid^="combat-log-entry-"]', { hasText: '+150 VIT' }).first(),
      ).toBeVisible();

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

      // Reload persistence check (nshrpg.combat.v2)
      await page.reload();
      await page.getByTestId(APP_TEST_IDS.tabCombat).click();
      await expect(
        page.getByTestId(COMBAT_TEST_IDS.combatantSummaryVit('slot-defender-1')),
      ).toContainText('1150');
      await page.getByTestId(COMBAT_TEST_IDS.combatantAccordionToggle('slot-attacker-1')).click();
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
          document.querySelectorAll(
            '.combat-icon-btn, .combat-composer-actions .btn, .combat-hud-controls .btn',
          ),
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
