import { describe, expect, it } from 'vitest';
import {
  buildCatalogIndex,
  evaluateCatalogRequirements,
  normalizeSearchText,
} from '../../src/catalog/requirements';
import type { CatalogTechnique } from '../../src/catalog/types';
import { INITIAL_STATS } from '../../src/rules';

function makeCatalogTech(overrides: Partial<CatalogTechnique> = {}): CatalogTechnique {
  return {
    id: 'general/ninjutsu-elemental-suiton/suiton-mizuame-nabara',
    name: 'SUITON MIZUAME NABARA - ELEMENTO AGUA, CAMPO DE JARABE ATRAPANTE',
    romajiName: 'SUITON MIZUAME NABARA',
    spanishName: 'ELEMENTO AGUA, CAMPO DE JARABE ATRAPANTE',
    village: 'General',
    branch: 'Ninjutsu Elemental / Suiton',
    availability: 'GENERAL',
    rank: 'C',
    rankRaw: 'C',
    category: 'NINJUTSU',
    effectType: 'DAMAGE',
    tags: ['Ninjutsu', 'Suiton'],
    types: ['Ofensivo'],
    requiresSeals: true,
    range: 'Área Frontal 5x5',
    chakraCost: '30 CH',
    chakraCostNumber: 30,
    baseDamage: null,
    weaponSize: null,
    requirements: [
      { stat: 'NIN', value: 3 },
      { stat: 'SM', value: 2.5 },
    ],
    requirementsRaw: '3 NIN y 2.5 SM',
    expCost: null,
    formulas: [],
    description: 'Descripción',
    sourceFile: 'GENERAL/NINJUTSU ELEMENTAL/Suiton Ninjutsu/SUITON.pdf',
    ...overrides,
  };
}

describe('catalog requirements evaluator and accent-insensitive search', () => {
  it('evaluates met, partially met, empty, and 0.5-increment requirements accurately', () => {
    const emptyEval = evaluateCatalogRequirements([], INITIAL_STATS);
    expect(emptyEval).toEqual({
      allMet: true,
      hasRequirements: false,
      items: [],
    });

    const partialEval = evaluateCatalogRequirements(
      [
        { stat: 'NIN', value: 3 },
        { stat: 'SM', value: 2.5 },
      ],
      { ...INITIAL_STATS, NIN: 3.0, SM: 2.0 },
    );
    expect(partialEval.allMet).toBe(false);
    expect(partialEval.hasRequirements).toBe(true);
    expect(partialEval.items).toEqual([
      { stat: 'NIN', required: 3, actual: 3.0, met: true },
      { stat: 'SM', required: 2.5, actual: 2.0, met: false },
    ]);

    const exactEval = evaluateCatalogRequirements(
      [
        { stat: 'NIN', value: 3 },
        { stat: 'SM', value: 2.5 },
        { stat: 'ESTAMINA', value: 0.5 },
      ],
      { ...INITIAL_STATS, NIN: 3.0, SM: 2.5, ESTAMINA: 0.5 },
    );
    expect(exactEval.allMet).toBe(true);
    expect(exactEval.items.every((item) => item.met)).toBe(true);
  });

  it('normalizes Spanish accents and Japanese macrons for accent-insensitive search and index lookups', () => {
    expect(normalizeSearchText('Shōja — Prisión de Hielo')).toBe('shoja — prision de hielo');
    expect(normalizeSearchText('Iaidō')).toBe('iaido');

    const techA = makeCatalogTech();
    const techB = makeCatalogTech({
      id: 'general/armas/shōja',
      name: 'SHŌJA - PRISIÓN',
      romajiName: 'SHŌJA',
      spanishName: 'PRISIÓN',
      village: 'Kirigakure',
      branch: 'Clan Yuki',
      tags: ['Hyōton'],
    });

    const index = buildCatalogIndex([techA, techB]);
    expect(index.villages).toEqual(['General', 'Kirigakure']);
    expect(index.branchesByVillage.get('Kirigakure')).toEqual(['Clan Yuki']);
    expect(index.searchTextById.get(techA.id)).toContain('agua');
    expect(index.searchTextById.get(techA.id)).toContain('mizuame');
    expect(index.searchTextById.get(techB.id)).toContain('shoja');
    expect(index.byNormalizedName.get(normalizeSearchText('shōja'))?.id).toBe(techB.id);
    expect(index.byNormalizedName.get(normalizeSearchText('shoja'))?.id).toBe(techB.id);
  });
});
