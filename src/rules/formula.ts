import type { FormulaErrorCode, FormulaEvaluationResult } from './characterTypes';
import { HALF_POINT_MULTIPLIER, MIN_STAT_HALF, STAT_KEYS } from './constants/stats';
import {
  MAX_FORMULA_DEPTH,
  MAX_FORMULA_LENGTH,
  STAT_FORMULA_MULTIPLIER,
} from './constants/techniques';
import { isValidStatValue, toHalfPoints } from './halfPoints';
import type { StatKey, StatsMap } from './types';

type Token =
  | { readonly type: 'NUMBER'; readonly value: number }
  | { readonly type: 'STAT'; readonly key: StatKey }
  | { readonly type: 'OP'; readonly op: '+' | '-' | '*' | '/' }
  | { readonly type: 'LPAREN' }
  | { readonly type: 'RPAREN' }
  | { readonly type: 'EOF' };

class FormulaParseError extends Error {
  readonly code: FormulaErrorCode;
  readonly token: string | null;

  constructor(code: FormulaErrorCode, token: string | null = null) {
    super(code);
    this.code = code;
    this.token = token;
  }
}

const STAT_KEY_SET: ReadonlySet<string> = new Set<string>(STAT_KEYS);
const VALID_NUMBER_PATTERN = /^(?:\d+(?:[.,]\d+)?|[.,]\d+)$/;
const HALF_POINT_FORMULA_FACTOR = STAT_FORMULA_MULTIPLIER / HALF_POINT_MULTIPLIER;

function isDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9';
}

function isIdentStart(ch: string): boolean {
  return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_';
}

function isIdentChar(ch: string): boolean {
  return isIdentStart(ch) || isDigit(ch);
}

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  while (i < input.length) {
    const ch = input[i]!;

    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    if (ch === '+' || ch === '-' || ch === '*' || ch === '/') {
      tokens.push({ type: 'OP', op: ch });
      i += 1;
      continue;
    }

    if (ch === '(') {
      tokens.push({ type: 'LPAREN' });
      i += 1;
      continue;
    }

    if (ch === ')') {
      tokens.push({ type: 'RPAREN' });
      i += 1;
      continue;
    }

    if (isDigit(ch) || ch === '.' || ch === ',') {
      const start = i;
      while (i < input.length) {
        const cur = input[i]!;
        if (isDigit(cur) || cur === '.' || cur === ',') {
          i += 1;
        } else {
          break;
        }
      }
      const rawNumber = input.slice(start, i);
      if (!VALID_NUMBER_PATTERN.test(rawNumber)) {
        throw new FormulaParseError('INVALID_NUMBER', rawNumber);
      }
      const value = Number(rawNumber.replace(',', '.'));
      if (!Number.isFinite(value)) {
        throw new FormulaParseError('INVALID_NUMBER', rawNumber);
      }
      tokens.push({ type: 'NUMBER', value });
      continue;
    }

    if (isIdentStart(ch)) {
      const start = i;
      while (i < input.length && isIdentChar(input[i]!)) {
        i += 1;
      }
      const ident = input.slice(start, i).toUpperCase();
      if (!STAT_KEY_SET.has(ident)) {
        throw new FormulaParseError('UNKNOWN_STAT', ident);
      }
      tokens.push({ type: 'STAT', key: ident as StatKey });
      continue;
    }

    throw new FormulaParseError('INVALID_CHARACTER', ch);
  }

  tokens.push({ type: 'EOF' });
  return tokens;
}

class FormulaParser {
  private readonly tokens: readonly Token[];
  private readonly stats: StatsMap;
  private index = 0;

  constructor(tokens: readonly Token[], stats: StatsMap) {
    this.tokens = tokens;
    this.stats = stats;
  }

  private peek(): Token {
    return this.tokens[this.index] ?? { type: 'EOF' };
  }

  private advance(): Token {
    const tok = this.peek();
    if (this.index < this.tokens.length - 1) {
      this.index += 1;
    }
    return tok;
  }

  parse(): number {
    const result = this.parseExpr(0);
    const trailing = this.peek();
    if (trailing.type === 'RPAREN') {
      throw new FormulaParseError('UNMATCHED_PAREN');
    }
    if (trailing.type !== 'EOF') {
      throw new FormulaParseError('SYNTAX_ERROR');
    }
    return result;
  }

  private parseExpr(depth: number): number {
    let left = this.parseTerm(depth);
    while (true) {
      const tok = this.peek();
      if (tok.type === 'OP' && (tok.op === '+' || tok.op === '-')) {
        this.advance();
        const right = this.parseTerm(depth);
        left = tok.op === '+' ? left + right : left - right;
        if (!Number.isFinite(left)) {
          throw new FormulaParseError('NON_FINITE_RESULT');
        }
      } else {
        break;
      }
    }
    return left;
  }

  private parseTerm(depth: number): number {
    let left = this.parseUnary(depth);
    while (true) {
      const tok = this.peek();
      if (tok.type === 'OP' && (tok.op === '*' || tok.op === '/')) {
        this.advance();
        const right = this.parseUnary(depth);
        if (tok.op === '/') {
          if (right === 0) {
            throw new FormulaParseError('DIVISION_BY_ZERO');
          }
          left = left / right;
        } else {
          left = left * right;
        }
        if (!Number.isFinite(left)) {
          throw new FormulaParseError('NON_FINITE_RESULT');
        }
      } else {
        break;
      }
    }
    return left;
  }

  private parseUnary(depth: number): number {
    let sign = 1;
    while (true) {
      const tok = this.peek();
      if (tok.type === 'OP' && (tok.op === '+' || tok.op === '-')) {
        this.advance();
        if (tok.op === '-') {
          sign = -sign;
        }
      } else {
        break;
      }
    }
    const value = sign * this.parsePrimary(depth);
    if (!Number.isFinite(value)) {
      throw new FormulaParseError('NON_FINITE_RESULT');
    }
    return value;
  }

  private parsePrimary(depth: number): number {
    const tok = this.peek();

    if (tok.type === 'NUMBER') {
      this.advance();
      return tok.value;
    }

    if (tok.type === 'STAT') {
      this.advance();
      const rawStat = this.stats[tok.key];
      const half = isValidStatValue(rawStat) ? toHalfPoints(rawStat) : MIN_STAT_HALF;
      return half * HALF_POINT_FORMULA_FACTOR;
    }

    if (tok.type === 'LPAREN') {
      const nextDepth = depth + 1;
      if (nextDepth > MAX_FORMULA_DEPTH) {
        throw new FormulaParseError('MAX_DEPTH_EXCEEDED');
      }
      this.advance();
      if (this.peek().type === 'RPAREN') {
        throw new FormulaParseError('SYNTAX_ERROR');
      }
      const inner = this.parseExpr(nextDepth);
      if (this.peek().type !== 'RPAREN') {
        throw new FormulaParseError('UNMATCHED_PAREN');
      }
      this.advance();
      return inner;
    }

    throw new FormulaParseError('SYNTAX_ERROR');
  }
}

function normalizeComputedValue(raw: number): number {
  const rounded = Math.round((raw + Number.EPSILON) * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/** Formats a finite numeric formula output to at most 2 decimals without trailing zeroes. */
export function formatFormulaValue(value: number): string {
  const normalized = normalizeComputedValue(value);
  return String(normalized);
}

/** Safely parses and evaluates an NSHRPG technique formula using STAT × 100 scale without eval. */
export function evaluateTechniqueFormula(
  formula: string,
  stats: StatsMap,
): FormulaEvaluationResult {
  if (formula.trim() === '') {
    return {
      status: 'empty',
      value: null,
      formattedValue: null,
      errorCode: null,
      token: null,
    };
  }

  if (formula.length > MAX_FORMULA_LENGTH) {
    return {
      status: 'error',
      value: null,
      formattedValue: null,
      errorCode: 'FORMULA_TOO_LONG',
      token: null,
    };
  }

  try {
    const tokens = tokenize(formula);
    const parser = new FormulaParser(tokens, stats);
    const rawResult = parser.parse();
    const value = normalizeComputedValue(rawResult);
    if (!Number.isFinite(value)) {
      throw new FormulaParseError('NON_FINITE_RESULT');
    }
    return {
      status: 'ok',
      value,
      formattedValue: formatFormulaValue(value),
      errorCode: null,
      token: null,
    };
  } catch (err) {
    if (err instanceof FormulaParseError) {
      return {
        status: 'error',
        value: null,
        formattedValue: null,
        errorCode: err.code,
        token: err.token,
      };
    }
    return {
      status: 'error',
      value: null,
      formattedValue: null,
      errorCode: 'SYNTAX_ERROR',
      token: null,
    };
  }
}
