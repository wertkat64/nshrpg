import { useEffect, useMemo, useRef, useState } from 'react';
import { normalizeSearchText, type CatalogIndex } from '../../catalog';
import { m, useI18n } from '../../i18n';
import { COOLDOWN_PRESET_KEYS, COOLDOWN_PRESETS } from '../constants/rules';
import { COMBAT_TEST_IDS } from '../constants/ui';
import { formatCooldownSpecShort, specToPresetKey } from '../engine/cooldowns';
import {
  searchSkillSuggestions,
  type InferredSkillDefaults,
  type SkillSuggestion,
  type SkillSuggestionSource,
} from '../engine/skillInference';
import type {
  CombatLogToken,
  CooldownPresetKey,
  DerivedCombatantState,
} from '../types';

let tokenUiSequence = 0;

export function createUiTokenId(): string {
  tokenUiSequence += 1;
  return `tok-${Date.now()}-${tokenUiSequence}`;
}

export function defaultsToToken(defaults: InferredSkillDefaults): CombatLogToken {
  return {
    id: createUiTokenId(),
    skillKey: defaults.skillKey,
    label: defaults.skillName,
    kind: defaults.tokenKind,
    chCost: defaults.chCost,
    cooldownSpec: COOLDOWN_PRESETS[defaults.cooldownPresetKey],
    endedAtRound: null,
    consumesAction: defaults.consumesAction,
    consumesNca: defaults.consumesNca,
    consumesIntTool: defaults.consumesIntTool,
    isFleeAction: defaults.isFleeAction,
  };
}

export function createCustomToken(rawText: string): CombatLogToken {
  const cleaned = rawText.replace(/^[\s*+]+/, '').trim();
  return {
    id: createUiTokenId(),
    skillKey: cleaned.toLowerCase().replace(/\s+/g, ' '),
    label: cleaned,
    kind: 'custom',
    chCost: 0,
    cooldownSpec: COOLDOWN_PRESETS.NONE,
    endedAtRound: null,
    consumesAction: true,
    consumesNca: false,
    consumesIntTool: false,
    isFleeAction: false,
  };
}

function getSourceLabel(source: SkillSuggestionSource): string {
  switch (source) {
    case 'sheet':
      return m.combat_source_sheet();
    case 'essential':
      return m.combat_source_essential();
    case 'tool':
      return m.combat_source_tool();
    case 'glossary':
      return m.combat_source_glossary();
  }
}

function getPresetShortLabel(key: CooldownPresetKey): string {
  if (key === 'NONE') return '—';
  return formatCooldownSpecShort(COOLDOWN_PRESETS[key]);
}

export interface SkillTokenComposerProps {
  readonly combatant: DerivedCombatantState;
  readonly catalogIndex: CatalogIndex | null;
  readonly tokens: readonly CombatLogToken[];
  readonly query: string;
  readonly placeholder?: string;
  readonly autoFocus?: boolean;
  readonly inputTestId?: string;
  readonly onQueryChange: (next: string) => void;
  readonly onAddToken: (
    token: CombatLogToken,
    defaults?: InferredSkillDefaults,
  ) => void;
  readonly onRemoveToken: (tokenId: string) => void;
  readonly onChangeTokenCooldown: (tokenId: string, presetKey: CooldownPresetKey) => void;
  readonly onSubmitImmediate: (pendingToken: CombatLogToken | null) => void;
  readonly onFocusCatalog?: () => void;
  readonly onEscape?: () => void;
}

export function SkillTokenComposer({
  combatant,
  catalogIndex,
  tokens,
  query,
  placeholder,
  autoFocus = false,
  inputTestId = COMBAT_TEST_IDS.formSkillInput,
  onQueryChange,
  onAddToken,
  onRemoveToken,
  onChangeTokenCooldown,
  onSubmitImmediate,
  onFocusCatalog,
  onEscape,
}: SkillTokenComposerProps) {
  const { locale } = useI18n();
  const [isFocused, setIsFocused] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState(0);
  const [openCdTokenId, setOpenCdTokenId] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (autoFocus) {
      inputRef.current?.focus();
    }
  }, [autoFocus]);

  const suggestions = useMemo<readonly SkillSuggestion[]>(() => {
    if (!isFocused && query.trim() === '') {
      return [];
    }
    return searchSkillSuggestions({
      query,
      combatant,
      catalogIndex,
      locale,
      limit: 8,
    });
  }, [isFocused, query, combatant, catalogIndex, locale]);

  const safeHighlightIdx =
    suggestions.length > 0 ? Math.min(highlightedIdx, suggestions.length - 1) : 0;

  const commitSuggestion = (suggestion: SkillSuggestion) => {
    onAddToken(defaultsToToken(suggestion.defaults), suggestion.defaults);
    onQueryChange('');
    setHighlightedIdx(0);
    setOpenCdTokenId(null);
    inputRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' && suggestions.length > 0) {
      e.preventDefault();
      setHighlightedIdx((prev) => (prev + 1) % suggestions.length);
      return;
    }

    if (e.key === 'ArrowUp' && suggestions.length > 0) {
      e.preventDefault();
      setHighlightedIdx((prev) => (prev - 1 + suggestions.length) % suggestions.length);
      return;
    }

    if (e.key === 'Tab') {
      const topSuggestion = suggestions[safeHighlightIdx];
      if (topSuggestion && (query.trim().length > 0 || isFocused)) {
        // Only intercept Tab when there's active text to complete or an active suggestion
        if (query.trim().length > 0) {
          e.preventDefault();
          commitSuggestion(topSuggestion);
          return;
        }
      }
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      const cleaned = query.replace(/^[\s*+]+/, '').trim();
      let pendingToken: CombatLogToken | null = null;
      if (cleaned) {
        const norm = normalizeSearchText(cleaned);
        const exactMatch = suggestions.find(
          (s) => normalizeSearchText(s.label) === norm,
        );
        pendingToken = exactMatch
          ? defaultsToToken(exactMatch.defaults)
          : createCustomToken(cleaned);
      }
      onSubmitImmediate(pendingToken);
      setHighlightedIdx(0);
      setOpenCdTokenId(null);
      return;
    }

    if (e.key === 'Backspace' && query === '' && tokens.length > 0) {
      e.preventDefault();
      const lastToken = tokens[tokens.length - 1]!;
      onRemoveToken(lastToken.id);
      if (openCdTokenId === lastToken.id) {
        setOpenCdTokenId(null);
      }
      return;
    }

    if (e.key === 'Escape') {
      if (openCdTokenId) {
        e.preventDefault();
        setOpenCdTokenId(null);
        return;
      }
      if (isFocused && query !== '') {
        e.preventDefault();
        onQueryChange('');
        return;
      }
      setIsFocused(false);
      onEscape?.();
    }
  };

  const showTray = isFocused && suggestions.length > 0;

  return (
    <div className="combat-token-composer">
      {showTray && (
        <div
          className="combat-suggestions combat-suggestions--above"
          data-testid={COMBAT_TEST_IDS.formSuggestionList}
          role="listbox"
        >
          {suggestions.map((item, idx) => {
            const isHighlighted = idx === safeHighlightIdx;
            return (
              <button
                key={item.key}
                type="button"
                role="option"
                aria-selected={isHighlighted}
                className={`combat-suggestion-item${
                  isHighlighted ? ' combat-suggestion-item--active' : ''
                }`}
                data-testid={COMBAT_TEST_IDS.formSuggestionItem(item.key)}
                onMouseDown={(ev) => {
                  ev.preventDefault();
                  commitSuggestion(item);
                }}
              >
                <span className="combat-suggestion-name">{item.label}</span>
                <span className="combat-suggestion-meta">
                  <span className="combat-mini-tag">{getSourceLabel(item.source)}</span>
                  <span>{item.sublabel}</span>
                  {isHighlighted && (
                    <kbd className="combat-kbd-hint">Tab</kbd>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      )}

      <div
        className={`combat-token-box${isFocused ? ' combat-token-box--focused' : ''}`}
        onClick={() => inputRef.current?.focus()}
      >
        {tokens.map((tok) => {
          const presetKey = specToPresetKey(tok.cooldownSpec);
          const hasCd = tok.cooldownSpec.kind !== 'NONE';
          const isCdOpen = openCdTokenId === tok.id;

          return (
            <span
              key={tok.id}
              className={`combat-token-chip combat-token-chip--${tok.kind}`}
              data-testid={COMBAT_TEST_IDS.formTokenChip(tok.id)}
              onClick={(ev) => ev.stopPropagation()}
            >
              <span className="combat-token-label">{tok.label}</span>

              {!hasCd && tok.kind === 'passive' && (
                <button
                  type="button"
                  className="combat-token-mini-btn combat-token-mini-btn--quick"
                  title={m.combat_cd_preset_1xc()}
                  data-testid={COMBAT_TEST_IDS.formTokenQuick1xCBtn(tok.id)}
                  onClick={() => onChangeTokenCooldown(tok.id, 'ONCE_PER_COMBAT')}
                >
                  1xC
                </button>
              )}

              <button
                type="button"
                className={`combat-token-mini-btn${hasCd ? ' combat-token-mini-btn--cd' : ''}`}
                title={m.combat_token_cd_aria()}
                aria-expanded={isCdOpen}
                data-testid={COMBAT_TEST_IDS.formTokenCdBtn(tok.id)}
                onClick={() =>
                  setOpenCdTokenId((prev) => (prev === tok.id ? null : tok.id))
                }
              >
                {hasCd ? formatCooldownSpecShort(tok.cooldownSpec) : 'CD'}
              </button>

              <button
                type="button"
                className="combat-token-remove"
                aria-label={m.combat_token_remove_aria({ name: tok.label })}
                data-testid={COMBAT_TEST_IDS.formTokenRemoveBtn(tok.id)}
                onClick={() => {
                  onRemoveToken(tok.id);
                  if (openCdTokenId === tok.id) {
                    setOpenCdTokenId(null);
                  }
                }}
              >
                ×
              </button>

              {isCdOpen && (
                <div className="combat-token-cd-popover" role="menu">
                  {COOLDOWN_PRESET_KEYS.map((key) => (
                    <button
                      key={key}
                      type="button"
                      className={`combat-token-cd-option${
                        presetKey === key ? ' combat-token-cd-option--active' : ''
                      }`}
                      onClick={() => {
                        onChangeTokenCooldown(tok.id, key);
                        setOpenCdTokenId(null);
                      }}
                    >
                      {getPresetShortLabel(key)}
                    </button>
                  ))}
                </div>
              )}
            </span>
          );
        })}

        <input
          ref={inputRef}
          type="text"
          className="combat-token-input"
          data-testid={inputTestId}
          placeholder={
            tokens.length === 0
              ? (placeholder ?? m.combat_composer_placeholder())
              : m.combat_composer_add_more_placeholder()
          }
          value={query}
          onFocus={() => {
            setIsFocused(true);
            onFocusCatalog?.();
          }}
          onBlur={() => {
            setIsFocused(false);
          }}
          onChange={(e) => {
            onQueryChange(e.target.value);
            setHighlightedIdx(0);
          }}
          onKeyDown={handleKeyDown}
        />
      </div>
    </div>
  );
}
