import type { CombatRoundRecord, CooldownSpec, TrackedCooldown } from '../types';

export interface CooldownEvaluation {
  readonly isAvailable: boolean;
  readonly isSustainedActive: boolean;
  readonly isExhausted: boolean;
  readonly roundsRemaining: number;
  readonly availableAtRound: number | null;
}

export interface ExtractedCooldownPreset {
  readonly label: string;
  readonly spec: CooldownSpec;
}

const SPANISH_NUMBERS: Readonly<Record<string, number>> = {
  un: 1,
  una: 1,
  uno: 1,
  dos: 2,
  tres: 3,
  cuatro: 4,
  cinco: 5,
  seis: 6,
};

function parseSpanishCount(token: string): number | null {
  const normalized = token.trim().toLowerCase();
  if (/^\d+$/.test(normalized)) {
    const parsed = Number.parseInt(normalized, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }
  return SPANISH_NUMBERS[normalized] ?? null;
}

function countQualifyingRoundsSince(
  completedRounds: readonly CombatRoundRecord[],
  sinceRound: number,
): number {
  let count = 0;
  for (const record of completedRounds) {
    if (record.round >= sinceRound && record.countedForCooldown) {
      count += 1;
    }
  }
  return count;
}

/**
 * Evaluates a tracked cooldown under NSHRPG Rules 2.6, 3.1.3, and 3.3.3.
 */
export function evaluateCooldownStatus(
  cd: TrackedCooldown,
  currentRound: number,
  completedRounds: readonly CombatRoundRecord[],
): CooldownEvaluation {
  switch (cd.spec.kind) {
    case 'NONE':
      return {
        isAvailable: true,
        isSustainedActive: false,
        isExhausted: false,
        roundsRemaining: 0,
        availableAtRound: currentRound,
      };

    case 'PER_COMBAT': {
      const maxUses = cd.spec.maxUsesPerCombat ?? 1;
      if (cd.usesCount >= maxUses) {
        return {
          isAvailable: false,
          isSustainedActive: false,
          isExhausted: true,
          roundsRemaining: 0,
          availableAtRound: null,
        };
      }
      if (cd.usedAtRound >= currentRound) {
        return {
          isAvailable: false,
          isSustainedActive: false,
          isExhausted: false,
          roundsRemaining: 1,
          availableAtRound: currentRound + 1,
        };
      }
      return {
        isAvailable: true,
        isSustainedActive: false,
        isExhausted: false,
        roundsRemaining: 0,
        availableAtRound: currentRound,
      };
    }

    case 'PER_ROUND': {
      if (cd.usedAtRound < currentRound) {
        return {
          isAvailable: true,
          isSustainedActive: false,
          isExhausted: false,
          roundsRemaining: 0,
          availableAtRound: currentRound,
        };
      }
      return {
        isAvailable: false,
        isSustainedActive: false,
        isExhausted: false,
        roundsRemaining: 1,
        availableAtRound: currentRound + 1,
      };
    }

    case 'INTERVAL_ROUNDS': {
      const interval = Math.max(1, cd.spec.intervalRounds);
      const elapsed = countQualifyingRoundsSince(completedRounds, cd.usedAtRound);
      if (elapsed >= interval) {
        return {
          isAvailable: true,
          isSustainedActive: false,
          isExhausted: false,
          roundsRemaining: 0,
          availableAtRound: currentRound,
        };
      }
      const remaining = interval - elapsed;
      return {
        isAvailable: false,
        isSustainedActive: false,
        isExhausted: false,
        roundsRemaining: remaining,
        availableAtRound: currentRound + remaining,
      };
    }

    case 'POST_EFFECT_ROUNDS': {
      const interval = Math.max(1, cd.spec.intervalRounds);
      if (cd.endedAtRound === null) {
        return {
          isAvailable: false,
          isSustainedActive: true,
          isExhausted: false,
          roundsRemaining: interval,
          availableAtRound: null,
        };
      }
      const elapsed = countQualifyingRoundsSince(completedRounds, cd.endedAtRound);
      if (elapsed >= interval) {
        return {
          isAvailable: true,
          isSustainedActive: false,
          isExhausted: false,
          roundsRemaining: 0,
          availableAtRound: currentRound,
        };
      }
      const remaining = interval - elapsed;
      return {
        isAvailable: false,
        isSustainedActive: false,
        isExhausted: false,
        roundsRemaining: remaining,
        availableAtRound: currentRound + remaining,
      };
    }
  }
}

export function formatCooldownSpecShort(spec: CooldownSpec): string {
  switch (spec.kind) {
    case 'NONE':
      return '0R';
    case 'PER_ROUND':
      return '1R';
    case 'INTERVAL_ROUNDS':
      return `${spec.intervalRounds}R`;
    case 'POST_EFFECT_ROUNDS':
      return `${spec.intervalRounds}R+`;
    case 'PER_COMBAT':
      return `${spec.maxUsesPerCombat ?? 1}xC`;
  }
}

/**
 * Extracts structured cooldown specs from Spanish technique descriptions
 * (including multi-line PDF text from techniques.json).
 */
export function extractCatalogCooldownPresets(
  description: string,
): readonly ExtractedCooldownPreset[] {
  const normalized = description.replace(/\s+/g, ' ').trim();
  if (normalized === '') {
    return [];
  }

  const results: ExtractedCooldownPreset[] = [];
  const seen = new Set<string>();

  const addUnique = (label: string, spec: CooldownSpec) => {
    const key = `${spec.kind}:${spec.intervalRounds}:${spec.maxUsesPerCombat ?? 'null'}`;
    if (!seen.has(key)) {
      seen.add(key);
      results.push({ label, spec });
    }
  };

  // 1. Post-effect round cooldowns: "cada N rondas al/tras/una vez finaliza(n)/desde que finaliza"
  const postEffectRegex =
    /cada\s+(\d+|un|una|uno|dos|tres|cuatro|cinco|seis)\s+rondas?\b\s+(?:al finalizar|tras finalizar|una vez finalizan?|desde que finalizan?|despu[eé]s de finalizar)/gi;
  for (const match of normalized.matchAll(postEffectRegex)) {
    const count = parseSpanishCount(match[1] ?? '');
    if (count !== null) {
      addUnique(`${count}R+`, {
        kind: 'POST_EFFECT_ROUNDS',
        intervalRounds: count,
        maxUsesPerCombat: null,
      });
    }
  }

  // 2. Standard interval round cooldowns: "cada N rondas"
  const intervalRegex =
    /cada\s+(\d+|un|una|uno|dos|tres|cuatro|cinco|seis)\s+rondas?\b(?!\s+(?:al finalizar|tras finalizar|una vez finalizan?|desde que finalizan?|despu[eé]s de finalizar))/gi;
  for (const match of normalized.matchAll(intervalRegex)) {
    const count = parseSpanishCount(match[1] ?? '');
    if (count !== null && count >= 2) {
      addUnique(`${count}R`, {
        kind: 'INTERVAL_ROUNDS',
        intervalRounds: count,
        maxUsesPerCombat: null,
      });
    }
  }

  // 3. Per-combat limits: "Un uso por combate", "2 veces por combate", etc.
  const perCombatRegex =
    /\b(\d+|un|una|uno|dos|tres|cuatro|cinco|seis)\s+(?:uso|usos|vez|veces)\s+(?:adicional(?:es)?\s+)?por\s+combate/gi;
  for (const match of normalized.matchAll(perCombatRegex)) {
    const count = parseSpanishCount(match[1] ?? '');
    if (count !== null) {
      addUnique(`${count}xC`, {
        kind: 'PER_COMBAT',
        intervalRounds: 0,
        maxUsesPerCombat: count,
      });
    }
  }

  // 4. Long out-of-combat cooldowns (hours/days) map to 1xC in combat
  const longCdRegex = /\bcada\s+\d+\s+(?:horas?|d[ií]as?)\b/gi;
  if (longCdRegex.test(normalized)) {
    addUnique('1xC', {
      kind: 'PER_COMBAT',
      intervalRounds: 0,
      maxUsesPerCombat: 1,
    });
  }

  // 5. Explicit multi-use per round
  const multiPerRoundRegex =
    /\b(?:dos|tres|cuatro|\d+)\s+(?:usos|veces)\s+por\s+ronda\b|sin\s+l[ií]mite\s+de\s+usos/i;
  if (multiPerRoundRegex.test(normalized)) {
    addUnique('0R', {
      kind: 'NONE',
      intervalRounds: 0,
      maxUsesPerCombat: null,
    });
  }

  return results;
}
