import { m } from '../paraglide/messages';
import {
  characterToMarkdown,
  type CharacterDraft,
  type MarkdownLabels,
} from '../rules';
import {
  translateTechniqueCategory,
  translateTechniqueEffectType,
  translateTechniqueRank,
} from './translators';

export function getMarkdownLabels(): MarkdownLabels {
  return {
    defaultCharacterName: m.default_character_name(),
    defaultTechniqueName: m.default_technique_name(),
    profileVillage: m.md_label_village(),
    profileNinjaRank: m.md_label_ninja_rank(),
    profileSpecialty: m.md_label_specialty(),
    sectionStats: m.md_section_stats(),
    sectionTechniques: m.md_section_techniques(),
    fieldCatalogId: m.md_field_catalog_id(),
    fieldCategory: m.md_field_category(),
    fieldRank: m.md_field_rank(),
    fieldChakra: m.md_field_chakra(),
    fieldEffectType: m.md_field_effect_type(),
    fieldFormula: m.md_field_formula(),
    fieldDescription: m.md_field_description(),
    categoryLabels: {
      NINJUTSU: translateTechniqueCategory('NINJUTSU'),
      TAIJUTSU: translateTechniqueCategory('TAIJUTSU'),
      GENJUTSU: translateTechniqueCategory('GENJUTSU'),
      WEAPONS: translateTechniqueCategory('WEAPONS'),
      PASSIVE: translateTechniqueCategory('PASSIVE'),
      OTHER: translateTechniqueCategory('OTHER'),
    },
    rankLabels: {
      E: translateTechniqueRank('E'),
      D: translateTechniqueRank('D'),
      C: translateTechniqueRank('C'),
      B: translateTechniqueRank('B'),
      A: translateTechniqueRank('A'),
      S: translateTechniqueRank('S'),
      SPECIAL: translateTechniqueRank('SPECIAL'),
    },
    effectTypeLabels: {
      DAMAGE: translateTechniqueEffectType('DAMAGE'),
      DEFENSE: translateTechniqueEffectType('DEFENSE'),
      UTILITY: translateTechniqueEffectType('UTILITY'),
    },
  };
}

export function getLocalizedMarkdownTemplate(): string {
  const sampleDraft: CharacterDraft = {
    id: null,
    profile: {
      name: m.md_template_character_name(),
      village: 'Konohagakure',
      ninjaRank: 'Chūnin',
      specialty: m.md_template_specialty(),
    },
    stats: {
      NIN: 4.5,
      TAI: 3.5,
      GEN: 3.0,
      INT: 3.5,
      FUE: 3.0,
      AGI: 4.0,
      SM: 2.5,
      ESTAMINA: 2.0,
    },
    techniques: [
      {
        kind: 'custom',
        id: 'template-tech-1',
        name: m.md_template_tech1_name(),
        category: 'NINJUTSU',
        rank: 'C',
        chakraCost: '150',
        effectType: 'DAMAGE',
        formula: 'NIN * 1.10',
        description: m.md_template_tech1_desc(),
      },
      {
        kind: 'custom',
        id: 'template-tech-2',
        name: m.md_template_tech2_name(),
        category: 'TAIJUTSU',
        rank: 'D',
        chakraCost: '0',
        effectType: 'DAMAGE',
        formula: '(TAI * 0.5) + (FUE * 0.6)',
        description: m.md_template_tech2_desc(),
      },
    ],
  };

  return characterToMarkdown(sampleDraft, getMarkdownLabels());
}
