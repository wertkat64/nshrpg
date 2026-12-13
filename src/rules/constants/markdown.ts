import type {
  TechniqueCategory,
  TechniqueEffectType,
  TechniqueRank,
} from '../characterTypes';
import type { StatKey } from '../types';

export const MAX_MARKDOWN_LENGTH = 100_000;

export const MARKDOWN_STATS_HEADINGS = new Set([
  'stats',
  'estadisticas',
  'atributos',
  'statistics',
  'attributes',
]);

export const MARKDOWN_TECHNIQUES_HEADINGS = new Set([
  'tecnicas',
  'habilidades',
  'jutsus',
  'techniques',
  'abilities',
  'skills',
  'jutsu',
]);

export type ProfileFieldKey = 'name' | 'village' | 'ninjaRank' | 'specialty';

export const MARKDOWN_PROFILE_FIELD_ALIASES: Readonly<Record<string, ProfileFieldKey>> = {
  nombre: 'name',
  personaje: 'name',
  name: 'name',
  character: 'name',
  aldea: 'village',
  afiliacion: 'village',
  villa: 'village',
  village: 'village',
  affiliation: 'village',
  'rango ninja': 'ninjaRank',
  rango: 'ninjaRank',
  'ninja rank': 'ninjaRank',
  rank: 'ninjaRank',
  'clan / especialidad': 'specialty',
  'clan/especialidad': 'specialty',
  clan: 'specialty',
  especialidad: 'specialty',
  'clan / specialty': 'specialty',
  'clan/specialty': 'specialty',
  specialty: 'specialty',
  speciality: 'specialty',
};

export const MARKDOWN_STAT_KEY_ALIASES: Readonly<Record<string, StatKey>> = {
  nin: 'NIN',
  ninjutsu: 'NIN',
  tai: 'TAI',
  taijutsu: 'TAI',
  gen: 'GEN',
  genjutsu: 'GEN',
  int: 'INT',
  inteligencia: 'INT',
  intelligence: 'INT',
  fue: 'FUE',
  fuerza: 'FUE',
  str: 'FUE',
  strength: 'FUE',
  agi: 'AGI',
  agilidad: 'AGI',
  agility: 'AGI',
  sm: 'SM',
  'sellos de mano': 'SM',
  hs: 'SM',
  'hand seals': 'SM',
  estamina: 'ESTAMINA',
  sta: 'ESTAMINA',
  stamina: 'ESTAMINA',
};

export type TechniqueFieldKey =
  | 'catalogId'
  | 'category'
  | 'rank'
  | 'chakraCost'
  | 'effectType'
  | 'formula'
  | 'description';

export const MARKDOWN_TECHNIQUE_FIELD_ALIASES: Readonly<Record<string, TechniqueFieldKey>> = {
  'id de catalogo': 'catalogId',
  catalogo: 'catalogId',
  'catalog id': 'catalogId',
  catalog: 'catalogId',
  categoria: 'category',
  category: 'category',
  rango: 'rank',
  rank: 'rank',
  chakra: 'chakraCost',
  coste: 'chakraCost',
  costo: 'chakraCost',
  ch: 'chakraCost',
  'chakra cost': 'chakraCost',
  cost: 'chakraCost',
  tipo: 'effectType',
  'tipo de efecto': 'effectType',
  type: 'effectType',
  'effect type': 'effectType',
  formula: 'formula',
  calculo: 'formula',
  calculation: 'formula',
  descripcion: 'description',
  efecto: 'description',
  description: 'description',
  effect: 'description',
};

export const MARKDOWN_EMPTY_PLACEHOLDERS = new Set(['-', 'n/a', 'ninguna', 'ninguno', 'none']);

export const MARKDOWN_CATEGORY_ALIASES: Readonly<Record<string, TechniqueCategory>> = {
  ninjutsu: 'NINJUTSU',
  taijutsu: 'TAIJUTSU',
  genjutsu: 'GENJUTSU',
  armas: 'WEAPONS',
  arma: 'WEAPONS',
  bukijutsu: 'WEAPONS',
  kenjutsu: 'WEAPONS',
  weapons: 'WEAPONS',
  weapon: 'WEAPONS',
  pasiva: 'PASSIVE',
  passive: 'PASSIVE',
  otra: 'OTHER',
  otro: 'OTHER',
  other: 'OTHER',
};

export const MARKDOWN_RANK_ALIASES: Readonly<Record<string, TechniqueRank>> = {
  e: 'E',
  d: 'D',
  c: 'C',
  b: 'B',
  a: 'A',
  s: 'S',
  esp: 'SPECIAL',
  especial: 'SPECIAL',
  spec: 'SPECIAL',
  special: 'SPECIAL',
};

export const MARKDOWN_EFFECT_TYPE_ALIASES: Readonly<Record<string, TechniqueEffectType>> = {
  dano: 'DAMAGE',
  ataque: 'DAMAGE',
  ofensiva: 'DAMAGE',
  ofensivo: 'DAMAGE',
  damage: 'DAMAGE',
  attack: 'DAMAGE',
  offensive: 'DAMAGE',
  defensa: 'DEFENSE',
  escudo: 'DEFENSE',
  defensiva: 'DEFENSE',
  defensivo: 'DEFENSE',
  defense: 'DEFENSE',
  defence: 'DEFENSE',
  shield: 'DEFENSE',
  defensive: 'DEFENSE',
  'utilidad / pasiva': 'UTILITY',
  'utilidad/pasiva': 'UTILITY',
  utilidad: 'UTILITY',
  pasiva: 'UTILITY',
  apoyo: 'UTILITY',
  soporte: 'UTILITY',
  'utility / passive': 'UTILITY',
  'utility/passive': 'UTILITY',
  utility: 'UTILITY',
  passive: 'UTILITY',
  support: 'UTILITY',
};

export const MARKDOWN_NINJA_RANK_ALIASES: Readonly<Record<string, string>> = {
  independiente: 'Independent',
  independent: 'Independent',
};
