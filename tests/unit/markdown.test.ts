import { describe, expect, it } from 'vitest';
import {
  characterToMarkdown,
  isCatalogTechniqueRef,
  MAX_MARKDOWN_LENGTH,
  MAX_TECHNIQUES_PER_CHARACTER,
  parseCharacterMarkdown,
  type CatalogTechniqueSummary,
  type Character,
  type MarkdownCatalogResolver,
  type MarkdownLabels,
} from '../../src/rules';

const EN_LABELS: MarkdownLabels = {
  defaultCharacterName: 'Unnamed character',
  defaultTechniqueName: 'Unnamed technique',
  profileVillage: 'Village',
  profileNinjaRank: 'Ninja Rank',
  profileSpecialty: 'Clan / Specialty',
  sectionStats: 'STATs',
  sectionTechniques: 'Techniques',
  fieldCatalogId: 'Catalog ID',
  fieldCategory: 'Category',
  fieldRank: 'Rank',
  fieldChakra: 'Chakra',
  fieldEffectType: 'Type',
  fieldFormula: 'Formula',
  fieldDescription: 'Description',
  categoryLabels: {
    NINJUTSU: 'Ninjutsu',
    TAIJUTSU: 'Taijutsu',
    GENJUTSU: 'Genjutsu',
    WEAPONS: 'Weapons',
    PASSIVE: 'Passive',
    OTHER: 'Other',
  },
  rankLabels: {
    E: 'E',
    D: 'D',
    C: 'C',
    B: 'B',
    A: 'A',
    S: 'S',
    SPECIAL: 'Special',
  },
  effectTypeLabels: {
    DAMAGE: 'Damage',
    DEFENSE: 'Defense',
    UTILITY: 'Utility / Passive',
  },
};

const ES_LABELS: MarkdownLabels = {
  defaultCharacterName: 'Personaje sin nombre',
  defaultTechniqueName: 'Técnica sin nombre',
  profileVillage: 'Aldea',
  profileNinjaRank: 'Rango Ninja',
  profileSpecialty: 'Clan / Especialidad',
  sectionStats: 'STATs',
  sectionTechniques: 'Técnicas',
  fieldCatalogId: 'ID de catálogo',
  fieldCategory: 'Categoría',
  fieldRank: 'Rango',
  fieldChakra: 'Chakra',
  fieldEffectType: 'Tipo',
  fieldFormula: 'Fórmula',
  fieldDescription: 'Descripción',
  categoryLabels: {
    NINJUTSU: 'Ninjutsu',
    TAIJUTSU: 'Taijutsu',
    GENJUTSU: 'Genjutsu',
    WEAPONS: 'Armas',
    PASSIVE: 'Pasiva',
    OTHER: 'Otra',
  },
  rankLabels: {
    E: 'E',
    D: 'D',
    C: 'C',
    B: 'B',
    A: 'A',
    S: 'S',
    SPECIAL: 'Especial',
  },
  effectTypeLabels: {
    DAMAGE: 'Daño',
    DEFENSE: 'Defensa',
    UTILITY: 'Utilidad / Pasiva',
  },
};

describe('Canonical bilingual NSHRPG Markdown parser & serializer', () => {
  it('parses Spanish Markdown aliases into canonical English domain codes with zero warnings', () => {
    const md = `# Rock Lee

* Afiliación: Konoha
* Rango: Independiente
* Especialidad: Taijutsu puro

## Estadísticas

| STAT | Valor |
| :--- | :---: |
| NIN | 0,5 |
| TAI | 5,0 |
| GEN | 0,5 |
| INT | 2,5 |
| FUE | 4,5 |
| AGI | 5,0 |
| SM | 0,5 |
| ESTAMINA | 4,0 |

## Habilidades

### Loto Primario
- Categoria: Taijutsu
- Rango: Esp
- Coste: 200
- Tipo de efecto: Ataque
- Calculo: (TAI * 0,8) + (FUE * 0,5)
- Efecto: Abre la primera puerta interna.
Requiere haber atado al objetivo previamente.
Nota: Causa fatiga al terminar.`;

    const result = parseCharacterMarkdown(md);
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.draft.profile).toEqual({
      name: 'Rock Lee',
      village: 'Konoha',
      ninjaRank: 'Independent',
      specialty: 'Taijutsu puro',
    });
    expect(result.draft.stats.TAI).toBe(5.0);
    expect(result.draft.stats.INT).toBe(2.5);
    expect(result.draft.techniques[0]).toMatchObject({
      name: 'Loto Primario',
      category: 'TAIJUTSU',
      rank: 'SPECIAL',
      chakraCost: '200',
      effectType: 'DAMAGE',
      formula: '(TAI * 0,8) + (FUE * 0,5)',
      description:
        'Abre la primera puerta interna.\nRequiere haber atado al objetivo previamente.\nNota: Causa fatiga al terminar.',
    });
  });

  it('parses English Markdown headings, STAT aliases, and enums into identical canonical codes', () => {
    const md = `# Tenten

- **Village:** Konohagakure
- **Ninja Rank:** Independent
- **Clan / Specialty:** Twin Rising Dragons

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
- **Chakra Cost:** 50
- **Effect Type:** Damage
- **Formula:** (TAI * 0.5) + (AGI * 0.5)
- **Description:** Launches a volley of hidden weapons.

### Iron Wall Scroll
- **Category:** Passive
- **Rank:** B
- **Type:** Defense
- **Formula:** INT * 1.0

### Chakra Storage Seal
- **Category:** Other
- **Rank:** C
- **Effect Type:** Utility / Passive`;

    const result = parseCharacterMarkdown(md);
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.recognizedStatsCount).toBe(8);
    expect(result.recognizedTechniquesCount).toBe(3);

    expect(result.draft.profile).toEqual({
      name: 'Tenten',
      village: 'Konohagakure',
      ninjaRank: 'Independent',
      specialty: 'Twin Rising Dragons',
    });
    expect(result.draft.stats).toEqual({
      NIN: 1.5,
      TAI: 4.0,
      GEN: 1.0,
      INT: 3.5,
      FUE: 3.0,
      AGI: 4.5,
      SM: 1.5,
      ESTAMINA: 2.5,
    });
    expect(result.draft.techniques[0]).toMatchObject({
      name: 'Kunai Barrage',
      category: 'WEAPONS',
      rank: 'SPECIAL',
      chakraCost: '50',
      effectType: 'DAMAGE',
      formula: '(TAI * 0.5) + (AGI * 0.5)',
    });
    expect(result.draft.techniques[1]).toMatchObject({
      category: 'PASSIVE',
      rank: 'B',
      effectType: 'DEFENSE',
    });
    expect(result.draft.techniques[2]).toMatchObject({
      category: 'OTHER',
      rank: 'C',
      effectType: 'UTILITY',
    });
  });

  it('emits typed warnings with line numbers and params for invalid/missing/duplicate STATs, unknown enums, and bad formulas', () => {
    const md = `# Incomplete Shinobi

## STATs
- **NIN:** 6.0
- **TAI:** 3.3
- **NIN:** 4.5
- **GEN:** invalid-value

## Techniques

### Odd Technique
- **Category:** UnknownKekkei
- **Rank:** Z
- **Type:** HealingMagic
- **Formula:** NIN / 0`;

    const result = parseCharacterMarkdown(md);
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);

    expect(result.draft.stats.NIN).toBe(4.5);
    expect(result.draft.stats.TAI).toBe(3.5);
    expect(result.draft.stats.GEN).toBe(0.5);
    expect(result.draft.stats.FUE).toBe(0.5);

    expect(result.draft.techniques[0]).toMatchObject({
      category: 'OTHER',
      rank: 'D',
      effectType: 'UTILITY',
    });

    expect(result.warnings).toEqual([
      {
        code: 'STAT_OUT_OF_RANGE',
        line: 4,
        params: { statKey: 'NIN', rawValue: '6.0', adjustedValue: '5.0' },
      },
      {
        code: 'STAT_OUT_OF_RANGE',
        line: 5,
        params: { statKey: 'TAI', rawValue: '3.3', adjustedValue: '3.5' },
      },
      {
        code: 'STAT_DUPLICATE',
        line: 6,
        params: { statKey: 'NIN', value: '4.5' },
      },
      {
        code: 'STAT_INVALID_VALUE',
        line: 7,
        params: { statKey: 'GEN', rawValue: 'invalid-value' },
      },
      {
        code: 'UNKNOWN_TECHNIQUE_CATEGORY',
        line: 12,
        params: {
          rawValue: 'UnknownKekkei',
          techniqueName: 'Odd Technique',
          fallback: 'OTHER',
        },
      },
      {
        code: 'UNKNOWN_TECHNIQUE_RANK',
        line: 13,
        params: {
          rawValue: 'Z',
          techniqueName: 'Odd Technique',
          fallback: 'D',
        },
      },
      {
        code: 'UNKNOWN_TECHNIQUE_EFFECT_TYPE',
        line: 14,
        params: {
          rawValue: 'HealingMagic',
          techniqueName: 'Odd Technique',
          fallback: 'UTILITY',
        },
      },
      {
        code: 'STATS_MISSING',
        params: { statKeys: ['INT', 'FUE', 'AGI', 'SM', 'ESTAMINA'] },
      },
      {
        code: 'INVALID_TECHNIQUE_FORMULA',
        params: {
          techniqueName: 'Odd Technique',
          errorCode: 'DIVISION_BY_ZERO',
          token: null,
        },
      },
    ]);
  });

  it('caps techniques beyond MAX_TECHNIQUES_PER_CHARACTER with typed warning', () => {
    const blocks = Array.from({ length: MAX_TECHNIQUES_PER_CHARACTER + 3 }, (_, i) => {
      return `### Tech ${i + 1}\n- **Category:** Ninjutsu\n- **Rank:** D\n- **Type:** Damage`;
    }).join('\n\n');

    const result = parseCharacterMarkdown(`# Tester\n\n## Techniques\n\n${blocks}`);
    expect(result.ok).toBe(true);
    expect(result.draft.techniques).toHaveLength(MAX_TECHNIQUES_PER_CHARACTER);
    expect(result.warnings).toContainEqual({
      code: 'TECHNIQUES_LIMIT_EXCEEDED',
      line: expect.any(Number),
      params: { maxTechniques: MAX_TECHNIQUES_PER_CHARACTER },
    });
  });

  it('returns typed fatal errors on empty, unrecognized, or oversized inputs', () => {
    expect(parseCharacterMarkdown('')).toMatchObject({
      ok: false,
      errors: [{ code: 'EMPTY_INPUT' }],
    });
    expect(parseCharacterMarkdown('   \n  ')).toMatchObject({
      ok: false,
      errors: [{ code: 'EMPTY_INPUT' }],
    });
    expect(parseCharacterMarkdown('Hello world without markdown structure')).toMatchObject({
      ok: false,
      errors: [{ code: 'UNRECOGNIZED_FORMAT' }],
    });

    const oversized = `# Long\n${'a'.repeat(MAX_MARKDOWN_LENGTH + 1)}`;
    const tooBig = parseCharacterMarkdown(oversized);
    expect(tooBig.ok).toBe(false);
    expect(tooBig.errors).toEqual([
      { code: 'INPUT_TOO_LARGE', params: { maxLength: MAX_MARKDOWN_LENGTH } },
    ]);
  });

  it.each([
    ['English', EN_LABELS],
    ['Spanish', ES_LABELS],
  ] as const)(
    'serializes Character to %s canonical Markdown and round-trips with 0 errors and 0 warnings',
    (_localeName, labels) => {
      const character: Character = {
        id: 'char-1',
        profile: {
          name: 'Kakashi\nHatake',
          village: 'Konohagakure',
          ninjaRank: 'Jōnin',
          specialty: 'Sharingan · Raiton',
        },
        stats: {
          NIN: 4.5,
          TAI: 4.0,
          GEN: 3.5,
          INT: 5.0,
          FUE: 3.0,
          AGI: 4.5,
          SM: 4.0,
          ESTAMINA: 2.5,
        },
        techniques: [
          {
            kind: 'custom',
            id: 't1',
            name: 'Raikiri\nCutter',
            category: 'NINJUTSU',
            rank: 'S',
            chakraCost: '250',
            effectType: 'DAMAGE',
            formula: '(NIN * 0.8) + (AGI * 0.4)',
            description: 'Concentrates Raiton chakra in the palm.\nPierces defenses.',
          },
          {
            kind: 'custom',
            id: 't2',
            name: 'Earth Wall',
            category: 'WEAPONS',
            rank: 'SPECIAL',
            chakraCost: '',
            effectType: 'DEFENSE',
            formula: 'NIN * 0.9',
            description: '',
          },
        ],
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      };

      const md = characterToMarkdown(character, labels);
      expect(md).toContain('# Kakashi Hatake');
      expect(md).toContain(`## ${labels.sectionTechniques}`);
      expect(md).toContain('### Raikiri Cutter');

      const reparsed = parseCharacterMarkdown(md);
      expect(reparsed.ok).toBe(true);
      expect(reparsed.errors).toEqual([]);
      expect(reparsed.warnings).toEqual([]);
      expect(reparsed.draft.profile).toEqual({
        name: 'Kakashi Hatake',
        village: 'Konohagakure',
        ninjaRank: 'Jōnin',
        specialty: 'Sharingan · Raiton',
      });
      expect(reparsed.draft.stats).toEqual(character.stats);
      expect(reparsed.draft.techniques.map(({ id: _id, ...rest }) => rest)).toEqual([
        {
          kind: 'custom',
          name: 'Raikiri Cutter',
          category: 'NINJUTSU',
          rank: 'S',
          chakraCost: '250',
          effectType: 'DAMAGE',
          formula: '(NIN * 0.8) + (AGI * 0.4)',
          description: 'Concentrates Raiton chakra in the palm.\nPierces defenses.',
        },
        {
          kind: 'custom',
          name: 'Earth Wall',
          category: 'WEAPONS',
          rank: 'SPECIAL',
          chakraCost: '',
          effectType: 'DEFENSE',
          formula: 'NIN * 0.9',
          description: '',
        },
      ]);
    },
  );

  it('safely ignores or defaults Object.prototype property names without corrupting draft', () => {
    const md = `# Prototype Shinobi
- **constructor:** MaliciousCtor
- **toString:** MaliciousToString
- **valueOf:** MaliciousValueOf
- **hasOwnProperty:** MaliciousHasOwn
- **__proto__:** MaliciousProto

## STATs
| constructor | 4.5 |
- **toString:** 3.0
- **valueOf:** 2.0
- **hasOwnProperty:** 1.5
- **__proto__:** 2.5

## Techniques

### Prototype Tech
- **constructor:** Ignored
- **toString:** Ignored
- **valueOf:** Ignored
- **hasOwnProperty:** Ignored
- **__proto__:** Ignored
- **Category:** constructor
- **Rank:** toString
- **Type:** valueOf

### Prototype Tech 2
- **Category:** __proto__
- **Rank:** hasOwnProperty
- **Type:** constructor`;

    const result = parseCharacterMarkdown(md);
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.recognizedStatsCount).toBe(0);
    expect(result.recognizedTechniquesCount).toBe(2);

    expect(Object.keys(result.draft.profile).sort()).toEqual([
      'name',
      'ninjaRank',
      'specialty',
      'village',
    ]);
    expect(result.draft.profile).toEqual({
      name: 'Prototype Shinobi',
      village: '',
      ninjaRank: '',
      specialty: '',
    });

    expect(Object.keys(result.draft.stats)).toEqual([
      'NIN',
      'TAI',
      'GEN',
      'INT',
      'FUE',
      'AGI',
      'SM',
      'ESTAMINA',
    ]);
    expect(result.draft.stats).toEqual({
      NIN: 0.5,
      TAI: 0.5,
      GEN: 0.5,
      INT: 0.5,
      FUE: 0.5,
      AGI: 0.5,
      SM: 0.5,
      ESTAMINA: 0.5,
    });

    for (const tech of result.draft.techniques) {
      expect(isCatalogTechniqueRef(tech)).toBe(false);
      if (!isCatalogTechniqueRef(tech)) {
        expect(typeof tech.category).toBe('string');
        expect(typeof tech.rank).toBe('string');
        expect(typeof tech.effectType).toBe('string');
        expect(tech.category).toBe('OTHER');
        expect(tech.rank).toBe('D');
        expect(tech.effectType).toBe('UTILITY');
      }
    }

    expect(result.warnings.some((w) => w.code === 'STATS_MISSING')).toBe(true);
    expect(
      result.warnings.some(
        (w) => w.code === 'UNKNOWN_TECHNIQUE_CATEGORY' && w.params.rawValue === 'constructor',
      ),
    ).toBe(true);
    expect(
      result.warnings.some(
        (w) => w.code === 'UNKNOWN_TECHNIQUE_RANK' && w.params.rawValue === 'toString',
      ),
    ).toBe(true);
    expect(
      result.warnings.some(
        (w) => w.code === 'UNKNOWN_TECHNIQUE_EFFECT_TYPE' && w.params.rawValue === 'valueOf',
      ),
    ).toBe(true);
    expect(
      result.warnings.some(
        (w) => w.code === 'UNKNOWN_TECHNIQUE_CATEGORY' && w.params.rawValue === '__proto__',
      ),
    ).toBe(true);
    expect(
      result.warnings.some(
        (w) => w.code === 'UNKNOWN_TECHNIQUE_RANK' && w.params.rawValue === 'hasOwnProperty',
      ),
    ).toBe(true);
    expect(
      result.warnings.some(
        (w) => w.code === 'UNKNOWN_TECHNIQUE_EFFECT_TYPE' && w.params.rawValue === 'constructor',
      ),
    ).toBe(true);
  });

  it('supports Rank E, Catalog ID round-trip in EN and ES, exact-name catalog resolution, and unknown catalog ID warnings', () => {
    const sampleSummary: CatalogTechniqueSummary = {
      id: 'general/ninjutsu-elemental-suiton/suiton-mizuame-nabara',
      name: 'SUITON MIZUAME NABARA - ELEMENTO AGUA, CAMPO DE JARABE ATRAPANTE',
      category: 'NINJUTSU',
      rank: 'C',
      chakraCost: '30 CH',
      effectType: 'DAMAGE',
      primaryFormula: 'NIN * 1.1',
    };

    const resolver: MarkdownCatalogResolver = {
      getById: (id) => (id === sampleSummary.id ? sampleSummary : undefined),
      findByExactName: (norm) =>
        norm === 'suiton mizuame nabara - elemento agua, campo de jarabe atrapante'
          ? sampleSummary
          : undefined,
    };

    const character: Character = {
      id: 'char-cat-1',
      profile: {
        name: 'Mei Terumī',
        village: 'Kirigakure',
        ninjaRank: 'Kage',
        specialty: 'Suiton',
      },
      stats: {
        NIN: 5.0,
        TAI: 2.5,
        GEN: 2.0,
        INT: 3.5,
        FUE: 2.5,
        AGI: 3.5,
        SM: 4.5,
        ESTAMINA: 3.5,
      },
      techniques: [
        {
          kind: 'catalog',
          id: 'cat-1',
          catalogId: sampleSummary.id,
          cachedName: sampleSummary.name,
        },
        {
          kind: 'custom',
          id: 'cust-1',
          name: 'Basic Slash',
          category: 'WEAPONS',
          rank: 'E',
          chakraCost: '0 CH',
          effectType: 'DAMAGE',
          formula: 'TAI * 0.4',
          description: 'Quick Rank E slash.',
        },
      ],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };

    for (const labels of [EN_LABELS, ES_LABELS]) {
      const md = characterToMarkdown(character, labels, resolver.getById);
      expect(md).toContain(`- **${labels.fieldCatalogId}:** ${sampleSummary.id}`);
      expect(md).toContain('- **');
      expect(md).not.toContain('viscosa');

      const parsed = parseCharacterMarkdown(md, resolver);
      expect(parsed.ok).toBe(true);
      expect(parsed.warnings).toEqual([]);
      expect(parsed.draft.techniques[0]).toMatchObject({
        kind: 'catalog',
        catalogId: sampleSummary.id,
        cachedName: sampleSummary.name,
      });
      expect(parsed.draft.techniques[1]).toMatchObject({
        kind: 'custom',
        name: 'Basic Slash',
        rank: 'E',
      });
    }

    // Exact-name resolution without Catalog ID when no custom formula/description
    const byName = parseCharacterMarkdown(
      `# Shinobi\n\n## STATs\n- **NIN:** 3\n- **TAI:** 2\n- **GEN:** 1\n- **INT:** 2\n- **FUE:** 2\n- **AGI:** 2\n- **SM:** 2\n- **ESTAMINA:** 1\n\n## Techniques\n\n### SUITON MIZUAME NABARA - ELEMENTO AGUA, CAMPO DE JARABE ATRAPANTE\n- **Category:** Ninjutsu\n- **Rank:** C`,
      resolver,
    );
    expect(byName.draft.techniques[0]).toMatchObject({
      kind: 'catalog',
      catalogId: sampleSummary.id,
    });

    // Unknown Catalog ID emits non-blocking warning while preserving ref
    const unknown = parseCharacterMarkdown(
      `# Shinobi\n\n## Techniques\n\n### Missing Technique\n- **Catalog ID:** missing/branch/unknown-jutsu`,
      resolver,
    );
    expect(unknown.ok).toBe(true);
    expect(unknown.draft.techniques[0]).toMatchObject({
      kind: 'catalog',
      catalogId: 'missing/branch/unknown-jutsu',
      cachedName: 'Missing Technique',
    });
    expect(unknown.warnings).toContainEqual({
      code: 'UNKNOWN_CATALOG_TECHNIQUE',
      line: 6,
      params: {
        catalogId: 'missing/branch/unknown-jutsu',
        techniqueName: 'Missing Technique',
      },
    });
  });
});
