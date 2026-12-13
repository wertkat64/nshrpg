import type {
  CatalogTechniqueSummary,
  Character,
  CharacterDraft,
  CharacterTechnique,
  MarkdownCatalogResolver,
  MarkdownLabels,
  MarkdownParseResult,
  MarkdownWarning,
  TechniqueCategory,
  TechniqueEffectType,
  TechniqueRank,
} from './characterTypes';
import {
  MARKDOWN_CATEGORY_ALIASES,
  MARKDOWN_EFFECT_TYPE_ALIASES,
  MARKDOWN_EMPTY_PLACEHOLDERS,
  MARKDOWN_NINJA_RANK_ALIASES,
  MARKDOWN_PROFILE_FIELD_ALIASES,
  MARKDOWN_RANK_ALIASES,
  MARKDOWN_STAT_KEY_ALIASES,
  MARKDOWN_STATS_HEADINGS,
  MARKDOWN_TECHNIQUE_FIELD_ALIASES,
  MARKDOWN_TECHNIQUES_HEADINGS,
  MAX_MARKDOWN_LENGTH,
} from './constants/markdown';
import {
  HALF_POINT_MULTIPLIER,
  INITIAL_STATS,
  MIN_STAT_VALUE,
  STAT_KEYS,
} from './constants/stats';
import {
  DEFAULT_TECHNIQUE_CATEGORY,
  DEFAULT_TECHNIQUE_EFFECT_TYPE,
  DEFAULT_TECHNIQUE_RANK,
  MAX_TECHNIQUES_PER_CHARACTER,
} from './constants/techniques';
import { evaluateTechniqueFormula } from './formula';
import {
  clampHalfPoints,
  formatStatValue,
  fromHalfPoints,
  isValidStatValue,
} from './halfPoints';
import type { StatKey, StatsMap } from './types';

type SectionKind = 'profile' | 'stats' | 'techniques' | 'other';

interface MutableProfile {
  name: string;
  village: string;
  ninjaRank: string;
  specialty: string;
}

interface MutableTechnique {
  readonly id: string;
  readonly headingLine: number;
  name: string;
  catalogId: string;
  catalogIdLine: number | null;
  category: TechniqueCategory;
  rank: TechniqueRank;
  chakraCost: string;
  effectType: TechniqueEffectType;
  formula: string;
  hasExplicitFormula: boolean;
  hasExplicitDescription: boolean;
  descriptionLines: string[];
  inDescription: boolean;
}

const NUMERIC_STAT_PATTERN = /^[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)$/;
const TABLE_SEPARATOR_PATTERN = /^[:\-\s]+$/;

function normalizeKey(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

function getOwnAlias<T>(map: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(map, key) ? map[key] : undefined;
}

function collapseNewlines(raw: string): string {
  return raw.replace(/[\r\n]+/g, ' ').trim();
}

function parseKeyValueLine(rawLine: string): { key: string; value: string } | null {
  const trimmed = rawLine.trim();
  if (trimmed === '') return null;

  const withoutBullet = trimmed.replace(/^[-*•]\s+/, '');

  const boldColonInside = withoutBullet.match(/^\*\*([^*]+?):\*\*\s*(.*)$/);
  if (boldColonInside) {
    return {
      key: boldColonInside[1]!.trim(),
      value: boldColonInside[2]!.trim(),
    };
  }

  const boldColonOutside = withoutBullet.match(/^\*\*([^*]+?)\*\*:\s*(.*)$/);
  if (boldColonOutside) {
    return {
      key: boldColonOutside[1]!.trim(),
      value: boldColonOutside[2]!.trim(),
    };
  }

  const plainColon = withoutBullet.match(/^([^:]+?):\s*(.*)$/);
  if (plainColon) {
    return {
      key: plainColon[1]!.replace(/\*\*/g, '').trim(),
      value: plainColon[2]!.trim(),
    };
  }

  return null;
}

function parseStatTableRow(rawLine: string): { key: string; value: string } | null {
  const trimmed = rawLine.trim();
  if (!trimmed.startsWith('|') || !trimmed.endsWith('|')) return null;

  const cells = trimmed
    .slice(1, -1)
    .split('|')
    .map((cell) => cell.replace(/\*\*/g, '').trim());

  if (cells.length < 2) return null;
  const first = cells[0]!;
  const second = cells[1]!;

  if (TABLE_SEPARATOR_PATTERN.test(first) && TABLE_SEPARATOR_PATTERN.test(second)) {
    return null;
  }

  return { key: first, value: second };
}

function parseStatNumericValue(
  statKey: StatKey,
  rawValue: string,
  line: number,
  warnings: MarkdownWarning[],
): number {
  const cleaned = rawValue.replace(/\*\*/g, '').trim();
  if (!NUMERIC_STAT_PATTERN.test(cleaned)) {
    warnings.push({
      code: 'STAT_INVALID_VALUE',
      line,
      params: { statKey, rawValue: cleaned },
    });
    return MIN_STAT_VALUE;
  }

  const numeric = Number(cleaned.replace(',', '.'));
  if (!Number.isFinite(numeric)) {
    warnings.push({
      code: 'STAT_NON_NUMERIC',
      line,
      params: { statKey },
    });
    return MIN_STAT_VALUE;
  }

  if (!isValidStatValue(numeric)) {
    const snapped = fromHalfPoints(clampHalfPoints(Math.round(numeric * HALF_POINT_MULTIPLIER)));
    warnings.push({
      code: 'STAT_OUT_OF_RANGE',
      line,
      params: {
        statKey,
        rawValue: cleaned,
        adjustedValue: formatStatValue(snapped),
      },
    });
    return snapped;
  }

  return numeric;
}

function normalizeOptionalValue(raw: string): string {
  const trimmed = raw.trim();
  if (MARKDOWN_EMPTY_PLACEHOLDERS.has(normalizeKey(trimmed))) {
    return '';
  }
  return trimmed;
}

function normalizeNinjaRank(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed === '') return '';
  return getOwnAlias(MARKDOWN_NINJA_RANK_ALIASES, normalizeKey(trimmed)) ?? trimmed;
}

function finalizeTechnique(
  builder: MutableTechnique,
  catalogResolver: MarkdownCatalogResolver | undefined,
  warnings: MarkdownWarning[],
): CharacterTechnique {
  if (builder.catalogId !== '') {
    const resolved = catalogResolver?.getById(builder.catalogId);
    if (catalogResolver && !resolved) {
      warnings.push({
        code: 'UNKNOWN_CATALOG_TECHNIQUE',
        line: builder.catalogIdLine ?? builder.headingLine,
        params: {
          catalogId: builder.catalogId,
          techniqueName: builder.name,
        },
      });
    }
    return {
      kind: 'catalog',
      id: builder.id,
      catalogId: builder.catalogId,
      cachedName: resolved?.name ?? builder.name,
    };
  }

  if (
    catalogResolver?.findByExactName &&
    !builder.hasExplicitFormula &&
    !builder.hasExplicitDescription
  ) {
    const matched = catalogResolver.findByExactName(normalizeKey(builder.name));
    if (matched) {
      return {
        kind: 'catalog',
        id: builder.id,
        catalogId: matched.id,
        cachedName: matched.name,
      };
    }
  }

  // Trim leading/trailing empty description lines while preserving internal breaks.
  const lines = [...builder.descriptionLines];
  while (lines.length > 0 && lines[0] === '') lines.shift();
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();

  return {
    kind: 'custom',
    id: builder.id,
    name: builder.name,
    category: builder.category,
    rank: builder.rank,
    chakraCost: builder.chakraCost,
    effectType: builder.effectType,
    formula: builder.formula,
    description: lines.join('\n'),
  };
}

/** Parses bilingual (Spanish & English) NSHRPG Markdown into canonical English domain codes. */
export function parseCharacterMarkdown(
  markdown: string,
  catalogResolver?: MarkdownCatalogResolver,
): MarkdownParseResult {
  const normalizedInput = markdown.replace(/\r\n?/g, '\n');

  if (normalizedInput.trim() === '') {
    return {
      ok: false,
      draft: {
        id: null,
        profile: { name: '', village: '', ninjaRank: '', specialty: '' },
        stats: { ...INITIAL_STATS },
        techniques: [],
      },
      errors: [{ code: 'EMPTY_INPUT' }],
      warnings: [],
      recognizedStatsCount: 0,
      recognizedTechniquesCount: 0,
    };
  }

  if (normalizedInput.length > MAX_MARKDOWN_LENGTH) {
    return {
      ok: false,
      draft: {
        id: null,
        profile: { name: '', village: '', ninjaRank: '', specialty: '' },
        stats: { ...INITIAL_STATS },
        techniques: [],
      },
      errors: [{ code: 'INPUT_TOO_LARGE', params: { maxLength: MAX_MARKDOWN_LENGTH } }],
      warnings: [],
      recognizedStatsCount: 0,
      recognizedTechniquesCount: 0,
    };
  }

  const lines = normalizedInput.split('\n');
  const profile: MutableProfile = {
    name: '',
    village: '',
    ninjaRank: '',
    specialty: '',
  };
  const stats: StatsMap = { ...INITIAL_STATS };
  const seenStats = new Set<StatKey>();
  const warnings: MarkdownWarning[] = [];
  const techBuilders: MutableTechnique[] = [];

  let section: SectionKind = 'profile';
  let currentTech: MutableTechnique | null = null;
  let techniquesOverflowWarned = false;

  const flushTechnique = () => {
    if (currentTech !== null) {
      techBuilders.push(currentTech);
      currentTech = null;
    }
  };

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx]!;
    const lineNumber = lineIdx + 1;
    const trimmed = line.trim();

    // Top-level character title (# Name)
    if (trimmed.startsWith('# ') && !trimmed.startsWith('## ')) {
      flushTechnique();
      const headingName = trimmed.slice(2).trim();
      if (headingName !== '' && profile.name === '') {
        profile.name = headingName;
      }
      continue;
    }

    // Section heading (## ...)
    if (trimmed.startsWith('## ') && !trimmed.startsWith('### ')) {
      flushTechnique();
      const headingText = normalizeKey(trimmed.slice(3));
      if (MARKDOWN_STATS_HEADINGS.has(headingText)) {
        section = 'stats';
      } else if (MARKDOWN_TECHNIQUES_HEADINGS.has(headingText)) {
        section = 'techniques';
      } else {
        section = 'other';
      }
      continue;
    }

    // Technique heading (### ...)
    if (trimmed.startsWith('### ')) {
      if (section === 'techniques') {
        flushTechnique();
        if (techBuilders.length >= MAX_TECHNIQUES_PER_CHARACTER) {
          if (!techniquesOverflowWarned) {
            warnings.push({
              code: 'TECHNIQUES_LIMIT_EXCEEDED',
              line: lineNumber,
              params: { maxTechniques: MAX_TECHNIQUES_PER_CHARACTER },
            });
            techniquesOverflowWarned = true;
          }
          continue;
        }
        const techName = trimmed.slice(4).trim();
        currentTech = {
          id: `md-tech-${techBuilders.length + 1}`,
          headingLine: lineNumber,
          name: techName,
          catalogId: '',
          catalogIdLine: null,
          category: DEFAULT_TECHNIQUE_CATEGORY,
          rank: DEFAULT_TECHNIQUE_RANK,
          chakraCost: '',
          effectType: DEFAULT_TECHNIQUE_EFFECT_TYPE,
          formula: '',
          hasExplicitFormula: false,
          hasExplicitDescription: false,
          descriptionLines: [],
          inDescription: false,
        };
      }
      continue;
    }

    if (section === 'profile') {
      const kv = parseKeyValueLine(line);
      if (!kv) continue;
      const alias = getOwnAlias(MARKDOWN_PROFILE_FIELD_ALIASES, normalizeKey(kv.key));
      if (alias) {
        profile[alias] = alias === 'ninjaRank' ? normalizeNinjaRank(kv.value) : kv.value;
      }
      continue;
    }

    if (section === 'stats') {
      const parsedEntry = parseStatTableRow(line) ?? parseKeyValueLine(line);
      if (!parsedEntry) continue;
      const statKey = getOwnAlias(MARKDOWN_STAT_KEY_ALIASES, normalizeKey(parsedEntry.key));
      if (!statKey) continue;

      const parsedVal = parseStatNumericValue(statKey, parsedEntry.value, lineNumber, warnings);
      if (seenStats.has(statKey)) {
        warnings.push({
          code: 'STAT_DUPLICATE',
          line: lineNumber,
          params: { statKey, value: formatStatValue(parsedVal) },
        });
      }
      seenStats.add(statKey);
      stats[statKey] = parsedVal;
      continue;
    }

    if (section === 'techniques' && currentTech !== null) {
      const kv = parseKeyValueLine(line);
      const fieldKey = kv
        ? getOwnAlias(MARKDOWN_TECHNIQUE_FIELD_ALIASES, normalizeKey(kv.key))
        : undefined;

      if (kv && fieldKey) {
        currentTech.inDescription = false;

        switch (fieldKey) {
          case 'catalogId': {
            currentTech.catalogId = normalizeOptionalValue(kv.value);
            currentTech.catalogIdLine = lineNumber;
            break;
          }
          case 'category': {
            const rawCat = kv.value.trim();
            if (rawCat !== '') {
              const mapped = getOwnAlias(MARKDOWN_CATEGORY_ALIASES, normalizeKey(rawCat));
              if (mapped) {
                currentTech.category = mapped;
              } else {
                currentTech.category = DEFAULT_TECHNIQUE_CATEGORY;
                warnings.push({
                  code: 'UNKNOWN_TECHNIQUE_CATEGORY',
                  line: lineNumber,
                  params: {
                    rawValue: rawCat,
                    techniqueName: currentTech.name,
                    fallback: DEFAULT_TECHNIQUE_CATEGORY,
                  },
                });
              }
            }
            break;
          }
          case 'rank': {
            const rawRank = kv.value.trim();
            if (rawRank !== '') {
              const mapped = getOwnAlias(MARKDOWN_RANK_ALIASES, normalizeKey(rawRank));
              if (mapped) {
                currentTech.rank = mapped;
              } else {
                currentTech.rank = DEFAULT_TECHNIQUE_RANK;
                warnings.push({
                  code: 'UNKNOWN_TECHNIQUE_RANK',
                  line: lineNumber,
                  params: {
                    rawValue: rawRank,
                    techniqueName: currentTech.name,
                    fallback: DEFAULT_TECHNIQUE_RANK,
                  },
                });
              }
            }
            break;
          }
          case 'chakraCost': {
            currentTech.chakraCost = normalizeOptionalValue(kv.value);
            break;
          }
          case 'effectType': {
            const rawType = kv.value.trim();
            if (rawType !== '') {
              const mapped = getOwnAlias(MARKDOWN_EFFECT_TYPE_ALIASES, normalizeKey(rawType));
              if (mapped) {
                currentTech.effectType = mapped;
              } else {
                currentTech.effectType = DEFAULT_TECHNIQUE_EFFECT_TYPE;
                warnings.push({
                  code: 'UNKNOWN_TECHNIQUE_EFFECT_TYPE',
                  line: lineNumber,
                  params: {
                    rawValue: rawType,
                    techniqueName: currentTech.name,
                    fallback: DEFAULT_TECHNIQUE_EFFECT_TYPE,
                  },
                });
              }
            }
            break;
          }
          case 'formula': {
            currentTech.formula = normalizeOptionalValue(kv.value);
            if (currentTech.formula !== '') {
              currentTech.hasExplicitFormula = true;
            }
            break;
          }
          case 'description': {
            currentTech.inDescription = true;
            if (kv.value !== '') {
              currentTech.hasExplicitDescription = true;
              currentTech.descriptionLines.push(kv.value);
            }
            break;
          }
        }
        continue;
      }

      if (currentTech.inDescription) {
        if (trimmed !== '') {
          currentTech.hasExplicitDescription = true;
        }
        currentTech.descriptionLines.push(trimmed === '' ? '' : line.trimEnd());
      }
    }
  }

  flushTechnique();

  const techniques = techBuilders.map((builder) =>
    finalizeTechnique(builder, catalogResolver, warnings),
  );

  const recognizedMetadataCount = [
    profile.name,
    profile.village,
    profile.ninjaRank,
    profile.specialty,
  ].filter((v) => v.trim() !== '').length;

  const recognizedStatsCount = seenStats.size;
  const recognizedTechniquesCount = techniques.length;

  if (
    recognizedMetadataCount === 0 &&
    recognizedStatsCount === 0 &&
    recognizedTechniquesCount === 0
  ) {
    return {
      ok: false,
      draft: {
        id: null,
        profile,
        stats,
        techniques: [],
      },
      errors: [{ code: 'UNRECOGNIZED_FORMAT' }],
      warnings: [],
      recognizedStatsCount: 0,
      recognizedTechniquesCount: 0,
    };
  }

  const missingStats = STAT_KEYS.filter((key) => !seenStats.has(key));
  if (missingStats.length > 0) {
    warnings.push({
      code: 'STATS_MISSING',
      params: { statKeys: missingStats },
    });
  }

  for (const tech of techniques) {
    if (tech.kind === 'custom' && tech.formula !== '') {
      const evalResult = evaluateTechniqueFormula(tech.formula, stats);
      if (evalResult.status === 'error') {
        warnings.push({
          code: 'INVALID_TECHNIQUE_FORMULA',
          params: {
            techniqueName: tech.name,
            errorCode: evalResult.errorCode,
            token: evalResult.token,
          },
        });
      }
    }
  }

  return {
    ok: true,
    draft: {
      id: null,
      profile,
      stats,
      techniques,
    },
    errors: [],
    warnings,
    recognizedStatsCount,
    recognizedTechniquesCount,
  };
}

/** Serializes a Character or CharacterDraft into Canonical NSHRPG Markdown using localized labels. */
export function characterToMarkdown(
  character: Character | CharacterDraft,
  labels: MarkdownLabels,
  catalogLookup?: (catalogId: string) => CatalogTechniqueSummary | undefined,
): string {
  const lines: string[] = [];
  const cleanName = collapseNewlines(character.profile.name) || labels.defaultCharacterName;
  const cleanVillage = collapseNewlines(character.profile.village);
  const cleanRank = collapseNewlines(character.profile.ninjaRank);
  const cleanSpecialty = collapseNewlines(character.profile.specialty);

  lines.push(`# ${cleanName}`);

  if (cleanVillage !== '' || cleanRank !== '' || cleanSpecialty !== '') {
    lines.push('');
    if (cleanVillage !== '') lines.push(`- **${labels.profileVillage}:** ${cleanVillage}`);
    if (cleanRank !== '') lines.push(`- **${labels.profileNinjaRank}:** ${cleanRank}`);
    if (cleanSpecialty !== '') lines.push(`- **${labels.profileSpecialty}:** ${cleanSpecialty}`);
  }

  lines.push('');
  lines.push(`## ${labels.sectionStats}`);
  lines.push('');
  for (const key of STAT_KEYS) {
    lines.push(`- **${key}:** ${formatStatValue(character.stats[key])}`);
  }

  if (character.techniques.length > 0) {
    lines.push('');
    lines.push(`## ${labels.sectionTechniques}`);

    for (const tech of character.techniques) {
      if (tech.kind === 'catalog') {
        const resolved = catalogLookup?.(tech.catalogId);
        const techName =
          collapseNewlines(resolved?.name ?? tech.cachedName) || tech.catalogId;
        lines.push('');
        lines.push(`### ${techName}`);
        lines.push(`- **${labels.fieldCatalogId}:** ${tech.catalogId}`);
        if (resolved) {
          const resolvedChakra = collapseNewlines(resolved.chakraCost);
          const resolvedFormula = collapseNewlines(resolved.primaryFormula);
          lines.push(`- **${labels.fieldCategory}:** ${labels.categoryLabels[resolved.category]}`);
          lines.push(`- **${labels.fieldRank}:** ${labels.rankLabels[resolved.rank]}`);
          if (resolvedChakra !== '') {
            lines.push(`- **${labels.fieldChakra}:** ${resolvedChakra}`);
          }
          lines.push(
            `- **${labels.fieldEffectType}:** ${labels.effectTypeLabels[resolved.effectType]}`,
          );
          if (resolvedFormula !== '') {
            lines.push(`- **${labels.fieldFormula}:** ${resolvedFormula}`);
          }
        }
        continue;
      }

      const techName = collapseNewlines(tech.name) || labels.defaultTechniqueName;
      const techChakra = collapseNewlines(tech.chakraCost);
      const techFormula = collapseNewlines(tech.formula);
      const techDesc = tech.description.replace(/\r\n?/g, '\n').trim();

      lines.push('');
      lines.push(`### ${techName}`);
      lines.push(`- **${labels.fieldCategory}:** ${labels.categoryLabels[tech.category]}`);
      lines.push(`- **${labels.fieldRank}:** ${labels.rankLabels[tech.rank]}`);
      if (techChakra !== '') {
        lines.push(`- **${labels.fieldChakra}:** ${techChakra}`);
      }
      lines.push(`- **${labels.fieldEffectType}:** ${labels.effectTypeLabels[tech.effectType]}`);
      if (techFormula !== '') {
        lines.push(`- **${labels.fieldFormula}:** ${techFormula}`);
      }
      if (techDesc !== '') {
        lines.push(`- **${labels.fieldDescription}:** ${techDesc}`);
      }
    }
  }

  return lines.join('\n');
}
