import { describe, expect, it } from 'vitest';
import {
  extractFormulas,
  finalizeCatalogTechniques,
  normalizePdfText,
  parseCatalogDocument,
  resolveAvailability,
} from '../../src/catalog/parser';
import type { CatalogParseWarning } from '../../src/catalog/types';
import kenjutsuRankETxt from '../fixtures/catalog/kenjutsu-rank-e.txt?raw';
import kuchiyosePandaTxt from '../fixtures/catalog/kuchiyose-panda.txt?raw';
import multiClanYukiTxt from '../fixtures/catalog/multi-clan-yuki.txt?raw';
import singleSuitonTxt from '../fixtures/catalog/single-suiton.txt?raw';
import weaponBoushurikenTxt from '../fixtures/catalog/weapon-boushuriken.txt?raw';

const FIXTURES = {
  'single-suiton.txt': singleSuitonTxt,
  'multi-clan-yuki.txt': multiClanYukiTxt,
  'weapon-boushuriken.txt': weaponBoushurikenTxt,
  'kenjutsu-rank-e.txt': kenjutsuRankETxt,
  'kuchiyose-panda.txt': kuchiyosePandaTxt,
} as const;

function readFixture(name: keyof typeof FIXTURES): string {
  return FIXTURES[name];
}

describe('catalog PDF layout parser', () => {
  it('parses single elemental Suiton jutsu with wrapped title, multi-line header, and STAT requirements', () => {
    const raw = readFixture('single-suiton.txt');
    const result = parseCatalogDocument(
      raw,
      'GENERAL/NINJUTSU ELEMENTAL/Suiton Ninjutsu/SUITON MIZUAME NABARA.pdf',
    );

    expect(result.warnings).toEqual([]);
    expect(result.techniques).toHaveLength(1);

    const tech = result.techniques[0]!;
    expect(tech.id).toBe('general/ninjutsu-elemental-suiton/suiton-mizuame-nabara');
    expect(tech.name).toBe('SUITON MIZUAME NABARA - ELEMENTO AGUA, CAMPO DE JARABE ATRAPANTE');
    expect(tech.romajiName).toBe('SUITON MIZUAME NABARA');
    expect(tech.spanishName).toBe('ELEMENTO AGUA, CAMPO DE JARABE ATRAPANTE');
    expect(tech.village).toBe('General');
    expect(tech.branch).toBe('Ninjutsu Elemental / Suiton');
    expect(tech.availability).toBe('GENERAL');
    expect(tech.rank).toBe('C');
    expect(tech.category).toBe('NINJUTSU');
    expect(tech.effectType).toBe('DAMAGE');
    expect(tech.requiresSeals).toBe(true);
    expect(tech.chakraCost).toBe('30 CH');
    expect(tech.chakraCostNumber).toBe(30);
    expect(tech.range).toBe('Área Frontal 5x5');
    expect(tech.types).toEqual(['Ofensivo', 'Anticipación']);
    expect(tech.requirements).toEqual([
      { stat: 'NIN', value: 3 },
      { stat: 'SM', value: 2.5 },
    ]);
    expect(tech.description).toContain('Uso 1 (Ofensivo):');
    expect(tech.description).toContain('Aclaraciones:');
  });

  it('skips Clan Yuki intro prose and extracts both weapon and multi-use jutsu blocks', () => {
    const raw = readFixture('multi-clan-yuki.txt');
    const result = parseCatalogDocument(raw, 'KIRIGAKURE/CLAN YUKI/CLAN YUKI.pdf');

    expect(result.warnings).toEqual([]);
    expect(result.techniques).toHaveLength(2);

    const [senbon, satsujin] = result.techniques;
    expect(senbon!.romajiName).toBe('YUKI SENBON');
    expect(senbon!.category).toBe('WEAPONS');
    expect(senbon!.baseDamage).toBe(325);
    expect(senbon!.weaponSize).toBe('Pequeño');

    expect(satsujin!.romajiName).toBe('SENBON SATSUJIN');
    expect(satsujin!.types).toEqual(['Ofensivo', 'Combo']);
    expect(satsujin!.requirements).toEqual([{ stat: 'AGI', value: 3 }]);
    expect(satsujin!.formulas.map((f) => [f.label, f.expression, f.evaluable])).toEqual([
      ['Uso 1 (Ofensivo)', '(TAI * 0.6) + (AGI * 0.6) + (ARMA * 0.25)', false],
      ['Uso 2 (Combo)', '(TAI * 0.5) + (AGI * 0.5) + (ARMA * 0.25)', false],
    ]);
  });

  it('parses weapon document with Daño Base, Tamaño, no seals, and LIMITED availability', () => {
    const raw = readFixture('weapon-boushuriken.txt');
    const result = parseCatalogDocument(
      raw,
      'GENERAL/ARMAS/Limitadas _ Exclusivas/BOUSHURIKEN.pdf',
    );

    expect(result.warnings).toEqual([]);
    expect(result.techniques).toHaveLength(1);

    const tech = result.techniques[0]!;
    expect(tech.id).toBe('general/armas/boushuriken');
    expect(tech.category).toBe('WEAPONS');
    expect(tech.effectType).toBe('DAMAGE');
    expect(tech.availability).toBe('LIMITED');
    expect(tech.rank).toBe('B');
    expect(tech.baseDamage).toBe(325);
    expect(tech.weaponSize).toBe('Pequeña');
    expect(tech.requiresSeals).toBeNull();
    expect(tech.chakraCost).toBe('');
  });

  it('splits same-page Rank E Kenjutsu techniques and tags ARMA formulas as non-evaluable', () => {
    const raw = readFixture('kenjutsu-rank-e.txt');
    const result = parseCatalogDocument(raw, 'GENERAL/ARMAS/KENJUTSU.pdf');

    expect(result.warnings).toEqual([]);
    expect(result.techniques).toHaveLength(2);

    const [shomen, hidari] = result.techniques;
    expect(shomen!.romajiName).toBe('SHOMEN');
    expect(shomen!.rank).toBe('E');
    expect(shomen!.rankRaw).toBe('E');
    expect(shomen!.category).toBe('WEAPONS');
    expect(shomen!.effectType).toBe('DAMAGE');
    expect(shomen!.chakraCost).toBe('0 CH');
    expect(shomen!.formulas).toEqual([
      {
        label: 'Fuerza',
        expression: '(ARMA * 0.3) + (FUE * 0.3) + (TAI * 0.4)',
        raw: '(ARMA * 0,3) + (FUE * 0,3) + (TAI * 0,4)',
        evaluable: false,
      },
      {
        label: 'Agilidad',
        expression: '(ARMA * 0.3) + (AGI * 0.3) + (TAI * 0.4)',
        raw: '(ARMA * 0,3) + (AGI * 0,3) + (TAI * 0,4)',
        evaluable: false,
      },
    ]);

    expect(hidari!.romajiName).toBe('HIDARI UKE');
    expect(hidari!.rank).toBe('E');
    expect(hidari!.effectType).toBe('DEFENSE');
  });

  it('detects TIPO: Limitado from Kuchiyose intro prose, ignores intro STATS, and parses attacks', () => {
    const raw = readFixture('kuchiyose-panda.txt');
    const result = parseCatalogDocument(
      raw,
      'GENERAL/KUCHIYOSES/KYODAI PANDA - PANDA GIGANTE.pdf',
    );

    expect(result.warnings).toEqual([]);
    expect(result.techniques).toHaveLength(3);
    expect(result.techniques[0]!.availability).toBe('LIMITED');
    expect(result.techniques[0]!.romajiName).toBe('PANDA NO KEN');
    expect(result.techniques[1]!.romajiName).toBe('PANDA NO TOSSHIN');
    expect(result.techniques[2]!.romajiName).toBe('KYOJUU NO PANDA');
    expect(result.techniques[2]!.effectType).toBe('DEFENSE');
  });

  it('handles synthetic edge cases: zero-width stripping, prose Rango guards, unit exclusions, S+/C/B/A ranks, collisions, and fallback titles', () => {
    const synthetic = [
      '         Rango B/A respectivamente.',
      '         Rango B.',
      '',
      '                      DAI RASENRINGU - GRAN ANILLO EN ESPIRAL',
      '                                       Ninjutsu',
      '    Rango S+       Ofensivo     No requiere sellos     Alcance 4     85 CH     Requisitos: 4.5 NIN y 1500 EXP',
      '',
      'Efectos: Dura EST * 2.5 usos, pero daña EST * 0,2 + NIN * 1,5.',
      '\f',
      '    Rango C/B/A    Suplementario    Propio    -    Requisitos: -',
      '',
      'Aclaraciones:\u200B\uFEFF',
      '    -\u200B Sin título explícito.',
    ].join('\n');

    const normalized = normalizePdfText(synthetic);
    expect(normalized).not.toMatch(/[\u200B-\u200D\uFEFF]/);

    const parsed = parseCatalogDocument(
      synthetic,
      'GENERAL/CONTENIDO SUPERIOR/RASENRINGU.docx.pdf',
    );
    expect(parsed.techniques).toHaveLength(2);
    expect(parsed.warnings.some((w) => w.code === 'TITLE_FALLBACK_FILENAME')).toBe(true);

    const [first, second] = parsed.techniques;
    expect(first!.rank).toBe('SPECIAL');
    expect(first!.rankRaw).toBe('S+');
    expect(first!.availability).toBe('EXCLUSIVE');
    expect(first!.expCost).toBe(1500);
    expect(first!.requirements).toEqual([{ stat: 'NIN', value: 4.5 }]);
    expect(first!.formulas).toEqual([
      {
        label: null,
        expression: 'ESTAMINA * 0.2 + NIN * 1.5',
        raw: 'EST * 0,2 + NIN * 1,5',
        evaluable: true,
      },
    ]);

    expect(second!.name).toBe('RASENRINGU');
    expect(second!.rank).toBe('SPECIAL');
    expect(second!.rankRaw).toBe('C/B/A');

    // Non-combat unit scale exclusion
    expect(extractFormulas('Dura EST * 2.5 usos y 3 rondas.')).toEqual([]);

    // Deterministic slug collision resolution
    const warnings: CatalogParseWarning[] = [];
    const finalized = finalizeCatalogTechniques([first!, { ...first! }], warnings);
    expect(finalized.map((t) => t.id)).toEqual([
      'general/contenido-superior/dai-rasenringu',
      'general/contenido-superior/dai-rasenringu-2',
    ]);
    expect(warnings.map((w) => w.code)).toEqual(['DUPLICATE_ID_RESOLVED']);

    // Mixed availability folder rules
    expect(
      resolveAvailability(
        'AMEGAKURE/GENERALES/Limitadas _ Exclusivas/Ukojizai.pdf',
        '',
        'Esta técnica es exclusiva de Amegakure.',
      ),
    ).toBe('EXCLUSIVE');
    expect(
      resolveAvailability(
        'AMEGAKURE/GENERALES/Limitadas _ Exclusivas/Ukojizai.pdf',
        '',
        'Esta técnica es limitada y exclusiva según caso.',
      ),
    ).toBe('LIMITED');
  });
});
