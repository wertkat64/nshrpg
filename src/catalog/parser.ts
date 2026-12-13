import { STAT_KEYS } from '../rules/constants/stats.ts';
import type {
  TechniqueCategory,
  TechniqueEffectType,
  TechniqueRank,
} from '../rules/characterTypes.ts';
import type { StatKey } from '../rules/types.ts';
import {
  BRANCH_SEGMENT_NORMALIZATION_MAP,
  MAX_CATALOG_ID_SLUG_LENGTH,
  NON_STAT_FORMULA_VARIABLES,
  VILLAGE_DISPLAY_MAP,
} from './constants.ts';
import type {
  CatalogAvailability,
  CatalogFormula,
  CatalogParseWarning,
  CatalogRequirement,
  CatalogTechnique,
} from './types.ts';

const STAT_KEY_SET: ReadonlySet<string> = new Set<string>(STAT_KEYS);
const ALL_FORMULA_VARIABLES: ReadonlySet<string> = new Set<string>([
  ...STAT_KEYS,
  'EST',
  ...NON_STAT_FORMULA_VARIABLES,
]);

const HEADER_RANK_ANCHOR_RE =
  /^\s*Rango\s+(E|D|C|B|A|S\+|S|C\/B\/A|B\/A|Especial|Único|Unico)(?:\s{2,}(.+)|\s*)$/i;

const PROSE_GUARD_KEYWORDS_RE =
  /(?:Ofensivo|Defensivo|Ataque|Defensa|Suplementario|Requiere|No requiere|Requisitos|Daño Base|Tamaño|\b\d+\s*CH\b)/i;

const DOWNWARD_HEADER_CONTINUATION_RE =
  /^(?:Contraataque|Anticipación|Anticipacion|Suplementario|Combo|sobre el objetivo|EXP|Pequeñ|Median|Grand|CH|Requisitos|Ofensivo|Defensivo|Ataque|Defensa|No requiere|Requiere|Alcance|Área|Area|Daño Base|Tamaño|Arma\s+\S+|\d+(?:[.,]\d+)?\s*(?:NIN|TAI|GEN|INT|FUE|AGI|SM|ESTAMINA|EST)\b|\d+(?:[.,]\d{3})?\s*EXP\b)/i;

const UPWARD_HEADER_LABEL_RE =
  /(?:Daño\s+Base:|Tamaño:|Requisitos?:|Requiere:|Ofensivo|Defensivo|Suplementario|Contraataque|Anticipaci[oó]n|Anulaci[oó]n|Combo|Alcance|Área|Area|No\s+requiere|Requiere\s+sellos|Arma\s+(?:Ofensiva|Defensiva|de\s+Filo|Arrojadiza))/i;

const NON_HEADER_BODY_START_RE =
  /^(?:Efectos?:|Aclaraciones?:|Elemento\s+[a-záéíóúñ]|Uso\s+\d+|Características?:|Afinidad\b)/;

const FORMULA_LABEL_RE =
  /^(Uso\s+\d+(?:\s*\([^)]+\))?|Renkei\s+Ninjutsu|(?:Primera|Segunda|Tercera)\s+Fase|Fuerza|Agilidad|Modo\s+[^:]{1,30}|Nivel\s+\d+)\s*:/i;

const NON_COMBAT_UNIT_RE =
  /^\s+(?:usos?|rondas?|acciones?|turnos?|casillas?|metros?|segundos?)\b/i;

const FORMULA_EXPRESSION_RE =
  /(?:\(\s*(?:[A-Z]{2,8}|ESTAMINA)\s*[×*\/+\-][^)]+\)|(?:[A-Z]{2,8}|ESTAMINA)\s*[×*\/+\-]\s*(?:\d+(?:[.,]\d+)?|\([^)]+\)|[A-Z]{2,8}|ESTAMINA))(?:\s*[×*\/+\-]\s*(?:\(\s*(?:[A-Z]{2,8}|ESTAMINA|\d+(?:[.,]\d+)?)(?:\s*[×*\/+\-]\s*(?:[A-Z]{2,8}|ESTAMINA|\d+(?:[.,]\d+)?))*\s*\)|(?:[A-Z]{2,8}|ESTAMINA)\s*[×*\/+\-]\s*\d+(?:[.,]\d+)?|[A-Z]{2,8}|ESTAMINA|\d+(?:[.,]\d+)?))*/g;

const USAGE_TYPE_KEYWORDS_RE =
  /(?:Ofensivo|Defensivo|Contraataque|Anticipaci[oó]n|Suplementario|Combo|Ataque|Defensa|Pasiv[ao]|Arma\s+\S+|M[aá]scara|Objeto|Consumible)/i;

const CANONICAL_USAGE_MAP: Readonly<Record<string, string>> = {
  ofensivo: 'Ofensivo',
  defensivo: 'Defensivo',
  contraataque: 'Contraataque',
  anticipacion: 'Anticipación',
  suplementario: 'Suplementario',
  combo: 'Combo',
  ataque: 'Ataque',
  defensa: 'Defensa',
  pasivo: 'Pasivo',
  pasiva: 'Pasiva',
  objeto: 'Objeto',
  consumible: 'Consumible',
};

export interface DocumentParseResult {
  readonly techniques: readonly CatalogTechnique[];
  readonly warnings: readonly CatalogParseWarning[];
}

interface RawTechniqueBlock {
  readonly headerLines: readonly string[];
  readonly titleLines: readonly string[];
  readonly tagsLine: string | null;
  readonly bodyText: string;
}

interface TableSegment {
  readonly lineIdx: number;
  readonly startCol: number;
  readonly endCol: number;
  readonly text: string;
}

interface HeaderCluster {
  minCol: number;
  maxCol: number;
  readonly parts: TableSegment[];
}

function normalizeAscii(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/** Converts text to a deterministic lowercase ASCII slug safe for catalog IDs. */
export function slugifyCatalogSegment(raw: string): string {
  const slug = normalizeAscii(raw)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'item';
}

/** Normalizes raw pdftotext -layout output: strips zero-width chars, isolates form feeds, trims line ends. */
export function normalizePdfText(rawText: string): string {
  const unified = rawText
    .replace(/\r\n?/g, '\n')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/\f/g, '\n\f\n');

  return unified
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n');
}

function countLeadingSpaces(line: string): number {
  let count = 0;
  while (count < line.length && line[count] === ' ') {
    count += 1;
  }
  return count;
}

function hasInternalColumnGap(line: string): boolean {
  return /\s{3,}/.test(line.trim());
}

function isPredominantlyUppercase(text: string): boolean {
  let upper = 0;
  let lower = 0;
  for (const ch of text) {
    if (ch !== ch.toLowerCase() && ch === ch.toUpperCase()) {
      upper += 1;
    } else if (ch !== ch.toUpperCase() && ch === ch.toLowerCase()) {
      lower += 1;
    }
  }
  const total = upper + lower;
  if (total === 0) return false;
  return upper / total >= 0.6;
}

function filenameToTitle(sourceFile: string): string {
  const basename = sourceFile.split('/').pop() ?? sourceFile;
  return basename.replace(/(?:\.docx)?\.pdf$/i, '').trim() || 'Untitled Technique';
}

function splitTitleParts(fullName: string): {
  readonly romajiName: string;
  readonly spanishName: string | null;
} {
  const match = fullName.match(/^(.+?)\s+[-–]\s+(.+)$/);
  if (match && match[1]!.trim() !== '' && match[2]!.trim() !== '') {
    return {
      romajiName: match[1]!.trim(),
      spanishName: match[2]!.trim(),
    };
  }
  return {
    romajiName: fullName.trim(),
    spanishName: null,
  };
}

function isRankAnchorLine(lines: readonly string[], idx: number): boolean {
  const line = lines[idx]!;
  const match = line.match(HEADER_RANK_ANCHOR_RE);
  if (!match) return false;

  const hasRestColumns = match[2] !== undefined && match[2].trim() !== '';
  if (hasRestColumns) return true;

  const prev = idx > 0 ? lines[idx - 1]! : '';
  const next = idx + 1 < lines.length ? lines[idx + 1]! : '';
  const neighborHasStructure = (neighbor: string): boolean => {
    if (neighbor === '\f' || neighbor.trim() === '') return false;
    return hasInternalColumnGap(neighbor) || PROSE_GUARD_KEYWORDS_RE.test(neighbor);
  };

  return neighborHasStructure(prev) || neighborHasStructure(next);
}

function isTagsCandidateLine(line: string): boolean {
  const trimmed = line.trim();
  if (trimmed === '' || trimmed === '\f') return false;
  if (trimmed.length > 65) return false;
  if (countLeadingSpaces(line) < 4) return false;
  if (/^[-●•*]\s/.test(trimmed)) return false;
  if (NON_HEADER_BODY_START_RE.test(trimmed)) return false;
  if (/[!?]$/.test(trimmed)) return false;
  if (trimmed.endsWith('.')) {
    const withoutDot = trimmed.slice(0, -1);
    if (
      withoutDot.includes('.') ||
      /\b(?:es|son|fue|tiene|posee|permite|puede|cuando|para|como|donde|mediante)\b/i.test(
        withoutDot,
      )
    ) {
      return false;
    }
  }
  if (hasInternalColumnGap(line)) return false;
  return !isPredominantlyUppercase(trimmed);
}

function isTitleCandidateLine(line: string): boolean {
  const trimmed = line.trim();
  if (trimmed === '' || trimmed === '\f') return false;
  if (trimmed.length > 110) return false;
  if (/^[-●•*]\s/.test(trimmed)) return false;
  if (/^Requisitos?:/i.test(trimmed)) return false;
  if (hasInternalColumnGap(line)) return false;

  const upper = isPredominantlyUppercase(trimmed);
  if (!upper && NON_HEADER_BODY_START_RE.test(trimmed)) return false;
  if (!upper && /[.!?]$/.test(trimmed) && !/\b(?:etc|vs)\.$/i.test(trimmed)) return false;

  return upper || (countLeadingSpaces(line) >= 4 && trimmed.length <= 90);
}

function splitDocumentIntoBlocks(normalizedText: string): {
  readonly introText: string;
  readonly blocks: readonly RawTechniqueBlock[];
} {
  const lines = normalizedText.split('\n');
  const anchorIndices: number[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    if (isRankAnchorLine(lines, i)) {
      anchorIndices.push(i);
    }
  }

  if (anchorIndices.length === 0) {
    return { introText: normalizedText, blocks: [] };
  }

  interface PendingBlock {
    headerStartIdx: number;
    headerEndIdx: number;
    blockStartIdx: number;
    titleLines: string[];
    tagsLine: string | null;
  }

  const pending: PendingBlock[] = [];

  for (let a = 0; a < anchorIndices.length; a += 1) {
    const anchorIdx = anchorIndices[a]!;
    const prevHeaderEnd = a > 0 ? pending[a - 1]!.headerEndIdx : -1;
    const nextAnchorIdx = a + 1 < anchorIndices.length ? anchorIndices[a + 1]! : lines.length;

    let headerEndIdx = anchorIdx;
    for (
      let i = anchorIdx + 1;
      i < Math.min(nextAnchorIdx, anchorIdx + 5);
      i += 1
    ) {
      const line = lines[i]!;
      const trimmed = line.trim();
      if (trimmed === '' || trimmed === '\f') break;
      if (NON_HEADER_BODY_START_RE.test(trimmed)) break;

      const isContinuation =
        hasInternalColumnGap(line) ||
        (countLeadingSpaces(line) >= 4 && trimmed.length <= 80 && !/[.!?]$/.test(trimmed)) ||
        DOWNWARD_HEADER_CONTINUATION_RE.test(trimmed);

      if (!isContinuation) break;
      headerEndIdx = i;
    }

    let headerStartIdx = anchorIdx;
    for (
      let i = anchorIdx - 1;
      i >= Math.max(prevHeaderEnd + 1, anchorIdx - 4);
      i -= 1
    ) {
      const line = lines[i]!;
      const trimmed = line.trim();
      if (trimmed === '' || trimmed === '\f') break;

      const isUpperTableHalf =
        hasInternalColumnGap(line) || UPWARD_HEADER_LABEL_RE.test(trimmed);
      if (!isUpperTableHalf) break;
      headerStartIdx = i;
    }

    let cursor = headerStartIdx - 1;
    let blankSkip = 0;
    while (cursor > prevHeaderEnd && lines[cursor]!.trim() === '' && blankSkip < 3) {
      cursor -= 1;
      blankSkip += 1;
    }

    let tagsLine: string | null = null;
    if (cursor > prevHeaderEnd && lines[cursor] !== '\f' && isTagsCandidateLine(lines[cursor]!)) {
      tagsLine = lines[cursor]!.trim();
      cursor -= 1;
      blankSkip = 0;
      while (cursor > prevHeaderEnd && lines[cursor]!.trim() === '' && blankSkip < 3) {
        cursor -= 1;
        blankSkip += 1;
      }
    }

    const titleLines: string[] = [];
    if (cursor > prevHeaderEnd && lines[cursor] !== '\f' && isTitleCandidateLine(lines[cursor]!)) {
      titleLines.unshift(lines[cursor]!.trim());
      cursor -= 1;
      if (
        cursor > prevHeaderEnd &&
        lines[cursor] !== '\f' &&
        lines[cursor]!.trim() !== '' &&
        isTitleCandidateLine(lines[cursor]!)
      ) {
        titleLines.unshift(lines[cursor]!.trim());
        cursor -= 1;
      }
    }

    const blockStartIdx =
      titleLines.length > 0
        ? cursor + 1
        : tagsLine !== null
          ? Math.max(prevHeaderEnd + 1, headerStartIdx - 1)
          : headerStartIdx;

    pending.push({
      headerStartIdx,
      headerEndIdx,
      blockStartIdx,
      titleLines,
      tagsLine,
    });
  }

  const introEndIdx = pending[0]!.blockStartIdx;
  const introText = cleanBodyText(lines.slice(0, introEndIdx));

  const blocks: RawTechniqueBlock[] = pending.map((item, idx) => {
    const bodyStart = item.headerEndIdx + 1;
    const bodyEnd = idx + 1 < pending.length ? pending[idx + 1]!.blockStartIdx : lines.length;
    return {
      headerLines: lines.slice(item.headerStartIdx, item.headerEndIdx + 1),
      titleLines: item.titleLines,
      tagsLine: item.tagsLine,
      bodyText: cleanBodyText(lines.slice(bodyStart, bodyEnd)),
    };
  });

  return { introText, blocks };
}

function cleanBodyText(rawLines: readonly string[]): string {
  const withoutFormFeeds = rawLines
    .filter((line) => line !== '\f')
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return withoutFormFeeds;
}

function mergeHeaderColumns(headerLines: readonly string[]): string[] {
  const segments: TableSegment[] = [];
  const tokenRe = /\S+(?: \S+)*/g;

  for (let lineIdx = 0; lineIdx < headerLines.length; lineIdx += 1) {
    const line = headerLines[lineIdx]!;
    tokenRe.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = tokenRe.exec(line)) !== null) {
      segments.push({
        lineIdx,
        startCol: match.index,
        endCol: match.index + match[0].length,
        text: match[0],
      });
    }
  }

  const clusters: HeaderCluster[] = [];

  for (const seg of segments) {
    let bestCluster: HeaderCluster | null = null;
    let bestScore = -1;

    for (const cluster of clusters) {
      if (seg.startCol <= cluster.maxCol + 2 && seg.endCol >= cluster.minCol - 2) {
        const overlap = Math.min(seg.endCol, cluster.maxCol) - Math.max(seg.startCol, cluster.minCol);
        const score = overlap + 10;
        if (score > bestScore) {
          bestScore = score;
          bestCluster = cluster;
        }
      }
    }

    if (bestCluster !== null) {
      bestCluster.minCol = Math.min(bestCluster.minCol, seg.startCol);
      bestCluster.maxCol = Math.max(bestCluster.maxCol, seg.endCol);
      bestCluster.parts.push(seg);
    } else {
      clusters.push({
        minCol: seg.startCol,
        maxCol: seg.endCol,
        parts: [seg],
      });
    }
  }

  clusters.sort((a, b) => a.minCol - b.minCol);

  return clusters.map((cluster) => {
    cluster.parts.sort((a, b) => (a.lineIdx !== b.lineIdx ? a.lineIdx - b.lineIdx : a.startCol - b.startCol));
    return cluster.parts
      .map((p) => p.text)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
  });
}

interface ParsedHeaderFields {
  readonly rank: TechniqueRank;
  readonly rankRaw: string;
  readonly requiresSeals: boolean | null;
  readonly chakraCost: string;
  readonly chakraCostNumber: number | null;
  readonly baseDamage: number | null;
  readonly weaponSize: string | null;
  readonly range: string;
  readonly types: readonly string[];
  readonly tags: readonly string[];
  readonly requirementsRaw: string;
  readonly requirements: readonly CatalogRequirement[];
  readonly expCost: number | null;
}

function mapRankToken(
  token: string,
  sourceFile: string,
  techniqueName: string,
  warnings: CatalogParseWarning[],
): { readonly rank: TechniqueRank; readonly rankRaw: string } {
  const cleaned = token.trim();
  const upper = cleaned.toUpperCase();

  if (upper === 'E' || upper === 'D' || upper === 'C' || upper === 'B' || upper === 'A' || upper === 'S') {
    return { rank: upper as TechniqueRank, rankRaw: upper };
  }
  if (upper === 'S+' || upper === 'C/B/A' || upper === 'B/A') {
    return { rank: 'SPECIAL', rankRaw: upper };
  }
  if (normalizeAscii(cleaned) === 'especial' || normalizeAscii(cleaned) === 'unico') {
    return { rank: 'SPECIAL', rankRaw: cleaned };
  }

  warnings.push({
    code: 'UNKNOWN_RANK_TOKEN',
    sourceFile,
    techniqueName,
    detail: `Unrecognized rank token "${cleaned}", mapped to SPECIAL.`,
  });
  return { rank: 'SPECIAL', rankRaw: cleaned };
}

function normalizeUsageTypeToken(rawToken: string): string {
  const cleaned = rawToken.trim();
  const norm = normalizeAscii(cleaned);
  if (Object.hasOwn(CANONICAL_USAGE_MAP, norm)) {
    return CANONICAL_USAGE_MAP[norm]!;
  }
  if (/^arma\s+/i.test(cleaned) || /^m[aá]scara/i.test(cleaned)) {
    return cleaned.replace(/\s+/g, ' ');
  }
  return cleaned;
}

function parseRequirementsCell(
  rawCellBody: string,
  sourceFile: string,
  techniqueName: string,
  warnings: CatalogParseWarning[],
): {
  readonly requirementsRaw: string;
  readonly requirements: readonly CatalogRequirement[];
  readonly expCost: number | null;
} {
  const trimmed = rawCellBody.trim();
  if (trimmed === '' || trimmed === '-') {
    return { requirementsRaw: '', requirements: [], expCost: null };
  }

  let expCost: number | null = null;
  const expMatch = trimmed.match(/(\d+(?:[.,]\d{3})?)\s*EXP\b/i);
  if (expMatch) {
    const digitsOnly = expMatch[1]!.replace(/[.,]/g, '');
    const parsedExp = Number(digitsOnly);
    if (Number.isFinite(parsedExp)) {
      expCost = parsedExp;
    }
  }

  const requirements: CatalogRequirement[] = [];
  const seenStats = new Set<StatKey>();

  const addReq = (rawValue: string, rawStat: string) => {
    const num = Number(rawValue.replace(',', '.'));
    const upperStat = rawStat.toUpperCase();
    const stat: StatKey = upperStat === 'EST' ? 'ESTAMINA' : (upperStat as StatKey);
    if (!STAT_KEY_SET.has(stat)) return;
    if (!Number.isFinite(num) || num < 0.5 || num > 5.0) {
      warnings.push({
        code: 'MALFORMED_REQUIREMENT',
        sourceFile,
        techniqueName,
        detail: `Out-of-range STAT requirement "${rawValue} ${rawStat}" in "${trimmed}".`,
      });
      return;
    }
    if (!seenStats.has(stat)) {
      seenStats.add(stat);
      requirements.push({ stat, value: num });
    }
  };

  const forwardRe = /(\d+(?:[.,]\d+)?)\s*(NIN|TAI|GEN|INT|FUE|AGI|SM|ESTAMINA|EST)\b/gi;
  let match: RegExpExecArray | null;
  while ((match = forwardRe.exec(trimmed)) !== null) {
    addReq(match[1]!, match[2]!);
  }

  if (requirements.length === 0) {
    const reversedRe = /\b(NIN|TAI|GEN|INT|FUE|AGI|SM|ESTAMINA|EST)\s+(\d+(?:[.,]\d+)?)\b/gi;
    while ((match = reversedRe.exec(trimmed)) !== null) {
      addReq(match[2]!, match[1]!);
    }
  }

  return {
    requirementsRaw: trimmed,
    requirements,
    expCost,
  };
}

function parseHeaderTable(
  headerLines: readonly string[],
  subtitleTags: readonly string[],
  sourceFile: string,
  techniqueName: string,
  warnings: CatalogParseWarning[],
): ParsedHeaderFields {
  const cells = mergeHeaderColumns(headerLines);

  let rank: TechniqueRank = 'D';
  let rankRaw = 'D';
  let requiresSeals: boolean | null = null;
  let chakraCost = '';
  let chakraCostNumber: number | null = null;
  let baseDamage: number | null = null;
  let weaponSize: string | null = null;
  let range = '';
  const types: string[] = [];
  const tags: string[] = [...subtitleTags];
  let requirementsRaw = '';
  let requirements: readonly CatalogRequirement[] = [];
  let expCost: number | null = null;

  const pushTagUnique = (tag: string) => {
    const clean = tag.trim();
    if (clean !== '' && !tags.includes(clean)) {
      tags.push(clean);
    }
  };

  for (const cell of cells) {
    const rankMatch = cell.match(/^Rango\s+(.+)$/i);
    if (rankMatch) {
      const mapped = mapRankToken(rankMatch[1]!, sourceFile, techniqueName, warnings);
      rank = mapped.rank;
      rankRaw = mapped.rankRaw;
      continue;
    }

    if (/^No\s+requiere\s+sellos$/i.test(cell)) {
      requiresSeals = false;
      continue;
    }
    if (/^Requiere\s+sellos$/i.test(cell)) {
      requiresSeals = true;
      continue;
    }

    const baseDamageMatch = cell.match(/^Daño\s+Base:\s*(\d+)/i);
    if (baseDamageMatch) {
      baseDamage = Number(baseDamageMatch[1]!);
      continue;
    }

    const weaponSizeMatch = cell.match(/^Tamaño:\s*(.+)$/i);
    if (weaponSizeMatch) {
      const sizeVal = weaponSizeMatch[1]!.trim();
      weaponSize = sizeVal === '-' ? null : sizeVal;
      continue;
    }

    const reqMatch =
      cell.match(/^(?:Requisitos?|Requiere):\s*(.*)$/i) ?? cell.match(/^Requisitos\s+(.*)$/i);
    if (reqMatch) {
      const parsedReq = parseRequirementsCell(reqMatch[1]!, sourceFile, techniqueName, warnings);
      requirementsRaw = parsedReq.requirementsRaw;
      requirements = parsedReq.requirements;
      expCost = parsedReq.expCost;
      continue;
    }

    const strictChMatch = cell.match(/^(\d+)\s*CH$/i);
    if (strictChMatch) {
      chakraCost = `${strictChMatch[1]!} CH`;
      chakraCostNumber = Number(strictChMatch[1]!);
      continue;
    }

    if (/^(?:Coste\s+Variable|Sin\s+coste|Variable|\d+\s*CH\b.*)$/i.test(cell)) {
      chakraCost = cell;
      chakraCostNumber = null;
      continue;
    }

    if (
      /^(?:Alcance|Área|Area|Propio|Contacto|Cónico|Conico|Línea|Linea|Campo)\b/i.test(cell) ||
      /^(?:Objetivo|Radio|Frontal|Lineal)\b/i.test(cell)
    ) {
      range = range === '' ? cell : `${range} / ${cell}`;
      continue;
    }

    if (cell === '-') {
      continue;
    }

    if (USAGE_TYPE_KEYWORDS_RE.test(cell)) {
      const splitTypes = cell.split('/').map((part) => normalizeUsageTypeToken(part));
      for (const t of splitTypes) {
        if (t !== '' && !types.includes(t)) {
          types.push(t);
        }
      }
      continue;
    }

    pushTagUnique(cell);
  }

  return {
    rank,
    rankRaw,
    requiresSeals,
    chakraCost,
    chakraCostNumber,
    baseDamage,
    weaponSize,
    range,
    types,
    tags,
    requirementsRaw,
    requirements,
    expCost,
  };
}

function inferCategory(
  header: ParsedHeaderFields,
  branch: string,
  sourceFile: string,
): TechniqueCategory {
  const normTagsAndBranch = normalizeAscii([...header.tags, branch, sourceFile].join(' '));
  const normTypes = header.types.map((t) => normalizeAscii(t));

  if (
    header.baseDamage !== null ||
    normTypes.some((t) => t.startsWith('arma')) ||
    /\b(?:armas|bukijutsu|kenjutsu|iaido|tachi|tantojutsu|kusarigamajutsu|shinobigatana)\b/.test(
      normTagsAndBranch,
    )
  ) {
    return 'WEAPONS';
  }

  if (/\bgenjutsu\b/.test(normTagsAndBranch)) {
    return 'GENJUTSU';
  }

  if (
    /\b(?:taijutsu|jujutsu|koppojutsu|gyokko|shinden|gouken|nintaijutsu)\b/.test(
      normTagsAndBranch,
    )
  ) {
    return 'TAIJUTSU';
  }

  if (normTypes.length > 0 && normTypes.every((t) => /^pasiv[ao]$/.test(t))) {
    return 'PASSIVE';
  }

  if (
    /\b(?:ninjutsu|suiton|katon|fuuton|doton|raiton|hyouton|youton|futton|jiton|ranton|shouton|iryou|fuuinjutsu|bunshinjutsu|kinjutsu|kaifuu|kuchiyose|sensor|kekkei genkai|clan)\b/.test(
      normTagsAndBranch,
    )
  ) {
    return 'NINJUTSU';
  }

  return 'OTHER';
}

function inferEffectType(header: ParsedHeaderFields, bodyText: string): TechniqueEffectType {
  const normTypes = header.types.map((t) => normalizeAscii(t)).join(' ');
  if (
    /\b(?:ofensiv[ao]?|ataque|combo|arma ofensiva|arma de filo|arma arrojadiza)\b/.test(
      normTypes,
    ) ||
    /\bDaña\b/.test(bodyText)
  ) {
    return 'DAMAGE';
  }

  if (
    /\b(?:defensiv[ao]?|defensa|arma defensiva)\b/.test(normTypes) ||
    /\bDefiende\b|defensa (?:interna|externa)/i.test(bodyText)
  ) {
    return 'DEFENSE';
  }

  return 'UTILITY';
}

function hasUnclosedParen(line: string): boolean {
  let depth = 0;
  for (const ch of line) {
    if (ch === '(') depth += 1;
    else if (ch === ')') depth -= 1;
  }
  return depth > 0;
}

function isValidEvaluableExpression(expr: string): boolean {
  if (expr === '' || !/^[A-Z0-9.+\-*/()\s]+$/.test(expr)) return false;

  const idents = expr.match(/[A-Z]+/g) ?? [];
  if (idents.length === 0) return false;
  for (const ident of idents) {
    if (!STAT_KEY_SET.has(ident)) return false;
  }

  let depth = 0;
  for (const ch of expr) {
    if (ch === '(') depth += 1;
    else if (ch === ')') {
      depth -= 1;
      if (depth < 0) return false;
    }
  }
  if (depth !== 0) return false;

  if (/\(\s*\)/.test(expr)) return false;
  if (/^[*/]|[+\-*/]$/.test(expr)) return false;
  if (/\/\s*0(?![.\d])/.test(expr)) return false;
  return true;
}

function normalizeFormulaExpression(rawMatch: string): string {
  let normalized = rawMatch
    .replace(/×/g, '*')
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/\bEST\b/g, 'ESTAMINA')
    .replace(/\s+/g, ' ')
    .replace(/\s*([+\-*/])\s*/g, ' $1 ')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .trim();

  // Strip balanced outer wrapping parens if a single group was matched
  while (normalized.startsWith('(') && normalized.endsWith(')')) {
    let depth = 0;
    let wrapsWhole = true;
    for (let i = 0; i < normalized.length; i += 1) {
      if (normalized[i] === '(') depth += 1;
      else if (normalized[i] === ')') depth -= 1;
      if (depth === 0 && i < normalized.length - 1) {
        wrapsWhole = false;
        break;
      }
    }
    if (wrapsWhole) {
      normalized = normalized.slice(1, -1).trim();
    } else {
      break;
    }
  }

  return normalized;
}

/** Extracts combat scaling formulas from technique prose while skipping non-combat unit scales. */
export function extractFormulas(bodyText: string): readonly CatalogFormula[] {
  if (bodyText.trim() === '') return [];

  const rawLines = bodyText.split('\n');
  const joinedLines: string[] = [];

  for (let i = 0; i < rawLines.length; i += 1) {
    let current = rawLines[i]!.trim();
    while (
      i + 1 < rawLines.length &&
      current !== '' &&
      (/[+\-*/]$/.test(current) || hasUnclosedParen(current))
    ) {
      const next = rawLines[i + 1]!.trim();
      if (next === '') break;
      current = `${current} ${next}`;
      i += 1;
    }
    joinedLines.push(current);
  }

  const formulas: CatalogFormula[] = [];
  const seen = new Set<string>();
  let currentLabel: string | null = null;

  for (const line of joinedLines) {
    if (line === '' || /^Aclaraciones?:/i.test(line)) {
      currentLabel = null;
      continue;
    }

    const labelMatch = line.match(FORMULA_LABEL_RE);
    if (labelMatch) {
      currentLabel = labelMatch[1]!.replace(/\s+/g, ' ').trim();
    }

    FORMULA_EXPRESSION_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = FORMULA_EXPRESSION_RE.exec(line)) !== null) {
      const rawExpr = match[0].trim();
      const after = line.slice(match.index + match[0].length);
      if (NON_COMBAT_UNIT_RE.test(after)) {
        continue;
      }

      const idents = rawExpr.match(/\b[A-Z]+\b/g) ?? [];
      if (!idents.some((id) => ALL_FORMULA_VARIABLES.has(id))) {
        continue;
      }

      const expression = normalizeFormulaExpression(rawExpr);
      const evaluable = isValidEvaluableExpression(expression);
      const dedupKey = `${currentLabel ?? ''}::${expression}`;
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);

      formulas.push({
        label: currentLabel,
        expression,
        raw: rawExpr,
        evaluable,
      });
    }
  }

  return formulas;
}

/** Resolves Village display name and normalized Branch taxonomy from a POSIX relative PDF path. */
export function resolveVillageAndBranch(sourceFile: string): {
  readonly village: string;
  readonly branch: string;
} {
  const parts = sourceFile.split('/').filter((p) => p !== '');
  const rawVillage = (parts[0] ?? 'GENERAL').toUpperCase();
  const village =
    VILLAGE_DISPLAY_MAP[rawVillage] ??
    rawVillage.charAt(0) + rawVillage.slice(1).toLowerCase();

  const dirSegments = parts.slice(1, -1);
  if (dirSegments.length === 0) {
    const fileStem = filenameToTitle(sourceFile);
    const normKey = normalizeAscii(fileStem).replace(/[^a-z0-9]+/g, ' ').trim();
    const branch = BRANCH_SEGMENT_NORMALIZATION_MAP[normKey] ?? fileStem;
    return { village, branch };
  }

  const normalizedSegments: string[] = [];
  for (const seg of dirSegments) {
    const normKey = normalizeAscii(seg).replace(/[^a-z0-9]+/g, ' ').trim();
    const mapped = BRANCH_SEGMENT_NORMALIZATION_MAP[normKey] ?? seg.trim();
    if (
      mapped === 'Limitadas / Exclusivas' &&
      normalizedSegments.length > 0
    ) {
      continue;
    }
    normalizedSegments.push(mapped);
  }

  return {
    village,
    branch: normalizedSegments.join(' / '),
  };
}

/** Resolves technique availability ('GENERAL' | 'LIMITED' | 'EXCLUSIVE') from folder path, intro, and body. */
export function resolveAvailability(
  sourceFile: string,
  introText: string,
  fullNormalizedText: string,
): CatalogAvailability {
  const upperPath = sourceFile.toUpperCase();

  if (
    upperPath.includes('CONTENIDO EXCLUSIVO') ||
    upperPath.includes('CONTENIDO SUPERIOR')
  ) {
    return 'EXCLUSIVE';
  }

  if (
    upperPath.includes('ARMAS LIMITADAS') ||
    upperPath.includes('ARMAS _ OBJETOS LIMITADOS')
  ) {
    return 'LIMITED';
  }

  if (
    /LIMITAD[AO]?S?\s*[_Y/]*\s*EXCLUSIV/i.test(upperPath) ||
    upperPath.includes('LIMITADAS _ EXCLUSIVAS')
  ) {
    const mentionsExclusive = /\bexclusiv[ao]s?\b/i.test(fullNormalizedText);
    const mentionsLimited = /\blimitad[ao]s?\b/i.test(fullNormalizedText);
    return mentionsExclusive && !mentionsLimited ? 'EXCLUSIVE' : 'LIMITED';
  }

  const introTipoMatch = introText.match(/TIPO:\s*(Limitad[ao]|Exclusiv[ao])/i);
  if (introTipoMatch) {
    return /^exclusiv/i.test(introTipoMatch[1]!) ? 'EXCLUSIVE' : 'LIMITED';
  }

  return 'GENERAL';
}

function buildBaseCatalogId(village: string, branch: string, romajiName: string): string {
  const raw = `${slugifyCatalogSegment(village)}/${slugifyCatalogSegment(branch)}/${slugifyCatalogSegment(romajiName)}`;
  if (raw.length <= MAX_CATALOG_ID_SLUG_LENGTH) return raw;
  return raw.slice(0, MAX_CATALOG_ID_SLUG_LENGTH).replace(/-+$/g, '');
}

/** Parses one normalized pdftotext document into CatalogTechnique records and structured warnings. */
export function parseCatalogDocument(
  rawText: string,
  sourceFile: string,
): DocumentParseResult {
  const warnings: CatalogParseWarning[] = [];
  const normalizedText = normalizePdfText(rawText);

  if (normalizedText.trim() === '') {
    warnings.push({
      code: 'PDF_EMPTY_TEXT',
      sourceFile,
      techniqueName: null,
      detail: 'pdftotext produced empty output.',
    });
    return { techniques: [], warnings };
  }

  const { introText, blocks } = splitDocumentIntoBlocks(normalizedText);

  if (blocks.length === 0) {
    warnings.push({
      code: 'NO_TECHNIQUES_FOUND',
      sourceFile,
      techniqueName: null,
      detail: 'No valid Rango header tables found in document.',
    });
    return { techniques: [], warnings };
  }

  const { village, branch } = resolveVillageAndBranch(sourceFile);
  const availability = resolveAvailability(sourceFile, introText, normalizedText);
  const techniques: CatalogTechnique[] = [];

  for (const block of blocks) {
    let fullName = block.titleLines
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (fullName === '') {
      fullName = filenameToTitle(sourceFile);
      warnings.push({
        code: 'TITLE_FALLBACK_FILENAME',
        sourceFile,
        techniqueName: fullName,
        detail: 'Missing technique title above header table; fell back to filename.',
      });
    }

    const { romajiName, spanishName } = splitTitleParts(fullName);
    const subtitleTags = block.tagsLine
      ? block.tagsLine
          .replace(/\.$/, '')
          .split(',')
          .map((t) => t.trim())
          .filter((t) => t !== '')
      : [];

    const header = parseHeaderTable(
      block.headerLines,
      subtitleTags,
      sourceFile,
      fullName,
      warnings,
    );

    if (block.bodyText === '') {
      warnings.push({
        code: 'EMPTY_DESCRIPTION',
        sourceFile,
        techniqueName: fullName,
        detail: 'Technique body text is empty.',
      });
    }

    const category = inferCategory(header, branch, sourceFile);
    const effectType = inferEffectType(header, block.bodyText);
    const formulas = extractFormulas(block.bodyText);
    const id = buildBaseCatalogId(village, branch, romajiName);

    techniques.push({
      id,
      name: fullName,
      romajiName,
      spanishName,
      village,
      branch,
      availability,
      rank: header.rank,
      rankRaw: header.rankRaw,
      category,
      effectType,
      tags: header.tags,
      types: header.types,
      requiresSeals: header.requiresSeals,
      range: header.range,
      chakraCost: header.chakraCost,
      chakraCostNumber: header.chakraCostNumber,
      baseDamage: header.baseDamage,
      weaponSize: header.weaponSize,
      requirements: header.requirements,
      requirementsRaw: header.requirementsRaw,
      expCost: header.expCost,
      formulas,
      description: block.bodyText,
      sourceFile,
    });
  }

  return { techniques, warnings };
}

/** Deduplicates technique IDs deterministically across the full corpus and sorts by ID. */
export function finalizeCatalogTechniques(
  rawTechniques: readonly CatalogTechnique[],
  warnings: CatalogParseWarning[],
): readonly CatalogTechnique[] {
  const usedIds = new Map<string, number>();
  const resolved: CatalogTechnique[] = [];

  for (const tech of rawTechniques) {
    const count = usedIds.get(tech.id) ?? 0;
    if (count === 0) {
      usedIds.set(tech.id, 1);
      resolved.push(tech);
    } else {
      let suffix = count + 1;
      let candidate = `${tech.id.slice(0, MAX_CATALOG_ID_SLUG_LENGTH - 4)}-${suffix}`;
      while (usedIds.has(candidate)) {
        suffix += 1;
        candidate = `${tech.id.slice(0, MAX_CATALOG_ID_SLUG_LENGTH - 4)}-${suffix}`;
      }
      usedIds.set(tech.id, suffix);
      usedIds.set(candidate, 1);
      warnings.push({
        code: 'DUPLICATE_ID_RESOLVED',
        sourceFile: tech.sourceFile,
        techniqueName: tech.name,
        detail: `Duplicate ID "${tech.id}" resolved to "${candidate}".`,
      });
      resolved.push({
        ...tech,
        id: candidate,
      });
    }
  }

  resolved.sort((a, b) => a.id.localeCompare(b.id, 'en'));
  return resolved;
}
