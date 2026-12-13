import { describe, expect, it } from 'vitest';
import { buildCatalogIndex } from '../../src/catalog';
import { DEFAULT_TOOL_KIT_PRESETS } from '../../src/combat/constants/tools';
import {
  ESSENTIAL_ACTIONS,
  inferFromCatalogTechnique,
  inferFromEssentialAction,
  inferFromSheetTechnique,
  inferFromToolPreset,
  searchSkillSuggestions,
} from '../../src/combat/engine/skillInference';
import type { CatalogTechnique } from '../../src/catalog';

function makeCatalogTech(overrides: Partial<CatalogTechnique> = {}): CatalogTechnique {
  return {
    id: 'konohagakure/test/sample',
    name: 'SAMPLE TECH',
    romajiName: 'Sample Tech',
    spanishName: 'Técnica de Prueba',
    village: 'Konohagakure',
    branch: 'Clan Uchiha',
    availability: 'GENERAL',
    rank: 'C',
    rankRaw: 'C',
    category: 'NINJUTSU',
    effectType: 'DAMAGE',
    tags: [],
    types: ['Ofensivo'],
    requiresSeals: true,
    range: 'Alcance 5',
    chakraCost: '40 CH',
    chakraCostNumber: 40,
    baseDamage: null,
    weaponSize: null,
    requirements: [],
    requirementsRaw: '',
    expCost: 100,
    formulas: [],
    description: 'Lanza fuego. Un uso cada 3 rondas.',
    sourceFile: 'test.pdf',
    ...overrides,
  };
}

describe('combatSkillInference', () => {
  it('infers consumesAction=false for Recibe daño, Evadir, DEFENSE, PASSIVE, and [NCA]', () => {
    const takeDmg = ESSENTIAL_ACTIONS.find((e) => e.key === 'take-damage')!;
    expect(inferFromEssentialAction(takeDmg, 'es')).toMatchObject({
      skillName: 'Recibe daño',
      consumesAction: false,
      chCost: 0,
    });

    const evade = ESSENTIAL_ACTIONS.find((e) => e.key === 'evade')!;
    expect(inferFromEssentialAction(evade, 'en')).toMatchObject({
      skillName: 'Evade',
      consumesAction: false,
    });

    const defenseTech = makeCatalogTech({
      id: 'general/test/wall',
      effectType: 'DEFENSE',
      chakraCostNumber: 35,
      description: 'Bloquea daño. Un uso cada 2 rondas.',
    });
    expect(inferFromCatalogTechnique(defenseTech)).toMatchObject({
      chCost: 35,
      cooldownPresetKey: 'EVERY_2_ROUNDS',
      consumesAction: false,
    });

    const ncaTech = makeCatalogTech({
      id: 'general/test/buff',
      effectType: 'UTILITY',
      description: '[NCA] Activa aura. No consume acción.',
    });
    expect(inferFromCatalogTechnique(ncaTech).consumesAction).toBe(false);

    const passiveTech = makeCatalogTech({
      id: 'general/test/passive',
      category: 'PASSIVE',
      effectType: 'UTILITY',
      description: 'Pasiva permanente.',
    });
    expect(inferFromCatalogTechnique(passiveTech).consumesAction).toBe(false);
  });

  it('infers consumesIntTool=true for [Usos INT] tools and supplementary catalog items', () => {
    const kemuri = DEFAULT_TOOL_KIT_PRESETS.find((t) => t.key === 'kemuridama')!;
    expect(inferFromToolPreset(kemuri)).toMatchObject({
      skillName: 'Kemuridama',
      consumesAction: true,
      consumesIntTool: true,
    });

    const kibaku = DEFAULT_TOOL_KIT_PRESETS.find((t) => t.key === 'kibaku-fuuda')!;
    expect(inferFromToolPreset(kibaku)).toMatchObject({
      skillName: 'Kibaku Fūda',
      chCost: 1,
      consumesAction: false,
      consumesIntTool: true,
    });

    const catalogSupp = makeCatalogTech({
      id: 'general/armas/kibaku',
      name: 'KIBAKU FŪDA',
      types: ['Arma Suplementaria'],
      chakraCostNumber: 0,
      description: 'Herramienta suplementaria explosiva.',
    });
    expect(inferFromCatalogTechnique(catalogSupp).consumesIntTool).toBe(true);
  });

  it('applies Saigo low-CH floor (0 CH -> 1 CH) on action-consuming skills', () => {
    const attack = ESSENTIAL_ACTIONS.find((e) => e.key === 'attack')!;
    expect(inferFromEssentialAction(attack, 'es', true).chCost).toBe(1);

    const takeDmg = ESSENTIAL_ACTIONS.find((e) => e.key === 'take-damage')!;
    expect(inferFromEssentialAction(takeDmg, 'es', true).chCost).toBe(0);
  });

  it('ranks sheet techniques, essentials, tools, and glossary matches cleanly', () => {
    const catalogTech = makeCatalogTech({
      id: 'konohagakure/uchiha/katon-gokakyu',
      name: 'KATON: GŌKAKYŪ NO JUTSU',
      romajiName: 'Katon Gokakyu no Jutsu',
    });
    const catalogIndex = buildCatalogIndex([catalogTech]);

    const sheetTech = {
      kind: 'custom' as const,
      id: 'custom-1',
      name: 'Fūton: Toppa',
      category: 'NINJUTSU' as const,
      rank: 'C' as const,
      chakraCost: '30',
      effectType: 'DAMAGE' as const,
      formula: 'NIN * 1',
      description: 'Un uso cada 3 rondas.',
    };
    expect(inferFromSheetTechnique(sheetTech, catalogIndex)).toMatchObject({
      skillName: 'Fūton: Toppa',
      chCost: 30,
      cooldownPresetKey: 'EVERY_3_ROUNDS',
      consumesAction: true,
    });

    const resultsToppa = searchSkillSuggestions({
      query: 'toppa',
      combatant: { sheetTechniques: [sheetTech], isSaigoLowCh: false },
      catalogIndex,
      locale: 'es',
    });
    expect(resultsToppa[0]).toMatchObject({
      source: 'sheet',
      label: 'Fūton: Toppa',
    });

    const resultsGokakyu = searchSkillSuggestions({
      query: 'gokakyu',
      combatant: { sheetTechniques: [], isSaigoLowCh: false },
      catalogIndex,
      locale: 'es',
    });
    expect(resultsGokakyu[0]).toMatchObject({
      source: 'glossary',
      label: 'KATON: GŌKAKYŪ NO JUTSU',
    });

    const resultsKemuri = searchSkillSuggestions({
      query: 'kemuridama',
      combatant: { sheetTechniques: [], isSaigoLowCh: false },
      catalogIndex,
      locale: 'es',
    });
    expect(resultsKemuri[0]).toMatchObject({
      source: 'tool',
      label: 'Kemuridama',
    });
  });
});
