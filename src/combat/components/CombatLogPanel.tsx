import { useEffect, useMemo, useRef, useState } from 'react';
import { normalizeSearchText, useCatalog } from '../../catalog';
import { m, useI18n } from '../../i18n';
import { COOLDOWN_PRESETS } from '../constants/rules';
import { COMBAT_TEST_IDS } from '../constants/ui';
import type { CombatLogEntryDraft } from '../engine/combatReducer';
import { formatCooldownSpecShort } from '../engine/cooldowns';
import { getSkillCooldownWarning } from '../engine/deriveCombatState';
import {
  ESSENTIAL_ACTIONS,
  inferFromEssentialAction,
  searchSkillSuggestions,
} from '../engine/skillInference';
import type {
  CombatLogEntry,
  CombatLogToken,
  CooldownPresetKey,
  DerivedCombatSnapshot,
  DerivedCombatantState,
} from '../types';
import {
  SkillTokenComposer,
  createCustomToken,
  createUiTokenId,
  defaultsToToken,
} from './SkillTokenComposer';

export interface CombatLogPanelProps {
  readonly currentRound: number;
  readonly entries: readonly CombatLogEntry[];
  readonly snapshot: DerivedCombatSnapshot;
  readonly onAddEntry: (entry: CombatLogEntryDraft) => void;
  readonly onUpdateEntry: (entryId: string, entry: CombatLogEntryDraft) => void;
  readonly onDeleteEntry: (entryId: string) => void;
  readonly onReorderEntry: (
    entryId: string,
    targetRound: number,
    targetIndexInRound: number,
  ) => void;
}

interface DraftState {
  readonly combatantId: string | null;
  readonly round: number | null;
  readonly tokens: readonly CombatLogToken[];
  readonly query: string;
  readonly chManualOverride: string | null;
  readonly damageInput: string;
  readonly healInput: string;
  readonly consumesActionOverride: boolean | null;
  readonly consumesNcaOverride: boolean | null;
  readonly consumesIntToolOverride: boolean | null;
  readonly useExtraCh: boolean | null;
  readonly showDetails: boolean;
}

interface EditRowState {
  readonly entryId: string;
  readonly combatantId: string;
  readonly round: number;
  readonly tokens: readonly CombatLogToken[];
  readonly query: string;
  readonly chInput: string;
  readonly damageInput: string;
  readonly healInput: string;
  readonly consumesAction: boolean;
  readonly consumesNca: boolean;
  readonly consumesIntTool: boolean;
  readonly useExtraCh: boolean;
  readonly priorExtraChCost: number;
  readonly focusField: 'skill' | 'ch' | 'damage' | 'heal';
}

interface DragIndicator {
  readonly targetRound: number;
  readonly targetEntryId: string | null;
  readonly position: 'before' | 'after' | 'end';
}

const EMPTY_DRAFT: DraftState = {
  combatantId: null,
  round: null,
  tokens: [],
  query: '',
  chManualOverride: null,
  damageInput: '',
  healInput: '',
  consumesActionOverride: null,
  consumesNcaOverride: null,
  consumesIntToolOverride: null,
  useExtraCh: null,
  showDetails: false,
};

function entryToTokens(entry: CombatLogEntry): readonly CombatLogToken[] {
  if (entry.tokens && entry.tokens.length > 0) {
    return entry.tokens;
  }
  return [
    {
      id: createUiTokenId(),
      skillKey: entry.skillKey,
      label: entry.skillName,
      kind: entry.consumesIntTool ? 'tool' : 'skill',
      chCost: entry.chCost + entry.extraChCost,
      cooldownSpec: entry.cooldownSpec,
      endedAtRound: entry.endedAtRound,
      consumesAction: entry.consumesAction,
      consumesNca: Boolean(entry.consumesNca),
      consumesIntTool: entry.consumesIntTool,
      isFleeAction: entry.isFleeAction,
    },
  ];
}

function summarizeTokens(tokens: readonly CombatLogToken[]) {
  let chSum = 0;
  let consumesAction = false;
  let consumesNca = false;
  let consumesIntTool = false;
  let isFleeAction = false;

  for (const tok of tokens) {
    chSum += tok.chCost;
    if (tok.consumesAction) consumesAction = true;
    if (tok.consumesNca) consumesNca = true;
    if (tok.consumesIntTool) consumesIntTool = true;
    if (tok.isFleeAction) isFleeAction = true;
  }

  return { chSum, consumesAction, consumesNca, consumesIntTool, isFleeAction };
}

function buildPayloadFromTokens(params: {
  readonly round: number;
  readonly combatant: DerivedCombatantState;
  readonly tokens: readonly CombatLogToken[];
  readonly totalCh: number;
  readonly damageTaken: number;
  readonly healAmount: number;
  readonly consumesAction: boolean;
  readonly consumesNca: boolean;
  readonly consumesIntTool: boolean;
  readonly useExtraCh: boolean;
  readonly priorExtraChCost: number;
}): CombatLogEntryDraft {
  const {
    round,
    combatant,
    tokens,
    totalCh,
    damageTaken,
    healAmount,
    consumesAction,
    consumesNca,
    consumesIntTool,
    useExtraCh,
    priorExtraChCost,
  } = params;

  const availableExtra = combatant.extraChRemaining + priorExtraChCost;
  const extraChCost =
    useExtraCh && combatant.extraChMax > 0 ? Math.min(totalCh, availableExtra) : 0;
  const chCost = Math.max(0, totalCh - extraChCost);
  const primary = tokens[0]!;
  const primaryCd =
    tokens.find((t) => t.cooldownSpec.kind !== 'NONE')?.cooldownSpec ??
    COOLDOWN_PRESETS.NONE;

  return {
    round,
    combatantId: combatant.id,
    skillKey: primary.skillKey,
    skillName: tokens.map((t) => t.label).join(' + '),
    tokens,
    chCost,
    extraChCost,
    damageTaken,
    ...(healAmount > 0 ? { healAmount } : {}),
    cooldownSpec: primaryCd,
    consumesAction,
    consumesNca,
    consumesIntTool,
    isFleeAction: tokens.some((t) => t.isFleeAction),
  };
}

function collectWarnings(params: {
  readonly mode: 'add' | 'edit';
  readonly editingEntryId: string | null;
  readonly combatant: DerivedCombatantState;
  readonly round: number;
  readonly tokens: readonly CombatLogToken[];
  readonly chNumber: number;
  readonly consumesAction: boolean;
  readonly consumesNca: boolean;
  readonly consumesIntTool: boolean;
  readonly entries: readonly CombatLogEntry[];
  readonly snapshot: DerivedCombatSnapshot;
}): string[] {
  const {
    mode,
    editingEntryId,
    combatant,
    round,
    tokens,
    chNumber,
    consumesAction,
    consumesNca,
    consumesIntTool,
    entries,
    snapshot,
  } = params;

  const list: string[] = [];
  const seen = new Set<string>();
  const addWarn = (msg: string) => {
    if (!seen.has(msg)) {
      seen.add(msg);
      list.push(msg);
    }
  };

  const filteredEntries = editingEntryId
    ? entries.filter((e) => e.id !== editingEntryId)
    : entries;

  for (const tok of tokens) {
    const cdWarn = getSkillCooldownWarning(
      combatant,
      tok.skillKey,
      tok.label,
      filteredEntries,
      round,
    );
    if (cdWarn) {
      if (cdWarn.code === 'SUSTAINED_ACTIVE') {
        addWarn(`${tok.label}: ${m.combat_warn_sustained_active()}`);
      } else if (cdWarn.code === 'EXHAUSTED') {
        addWarn(`${tok.label}: ${m.combat_warn_exhausted()}`);
      } else if (cdWarn.code === 'ON_COOLDOWN') {
        addWarn(
          `${tok.label}: ${m.combat_warn_on_cooldown({
            avail: cdWarn.cooldown?.availableAtRound ?? round,
          })}`,
        );
      } else if (cdWarn.code === 'ALREADY_USED_THIS_ROUND') {
        addWarn(`${tok.label}: ${m.combat_warn_already_used_round({ round })}`);
      }
    }
  }

  if (mode === 'add' && consumesAction) {
    if (snapshot.teams[combatant.team].actionsRemaining <= 0) {
      addWarn(m.combat_warn_no_team_actions());
    }
    if (chNumber <= 1 && combatant.zeroOneChRemaining <= 0) {
      addWarn(m.combat_warn_no_zero_one_ch());
    }
  }
  if (mode === 'add' && consumesNca && combatant.ncaRemaining <= 0) {
    addWarn(m.combat_warn_no_nca_quota());
  }
  if (mode === 'add' && consumesIntTool && combatant.intToolUsesRemaining <= 0) {
    addWarn(m.combat_warn_no_int_uses());
  }

  return list;
}

export function CombatLogPanel({
  currentRound,
  entries,
  snapshot,
  onAddEntry,
  onUpdateEntry,
  onDeleteEntry,
  onReorderEntry,
}: CombatLogPanelProps) {
  const { locale } = useI18n();
  const [draft, setDraft] = useState<DraftState>(EMPTY_DRAFT);
  const [editRow, setEditRow] = useState<EditRowState | null>(null);
  const [draggingEntryId, setDraggingEntryId] = useState<string | null>(null);
  const [dragIndicator, setDragIndicator] = useState<DragIndicator | null>(null);

  const draftDamageRef = useRef<HTMLInputElement | null>(null);
  const draftHealRef = useRef<HTMLInputElement | null>(null);
  const editChRef = useRef<HTMLInputElement | null>(null);
  const editDamageRef = useRef<HTMLInputElement | null>(null);
  const editHealRef = useRef<HTMLInputElement | null>(null);

  const catalogState = useCatalog(true);

  useEffect(() => {
    if (!editRow) return;
    if (editRow.focusField === 'damage') {
      editDamageRef.current?.focus();
      editDamageRef.current?.select();
    } else if (editRow.focusField === 'heal') {
      editHealRef.current?.focus();
      editHealRef.current?.select();
    } else if (editRow.focusField === 'ch') {
      editChRef.current?.focus();
      editChRef.current?.select();
    }
  }, [editRow?.entryId, editRow?.focusField]);

  const draftCombatant = useMemo(() => {
    if (draft.combatantId && snapshot.combatantsById[draft.combatantId]) {
      return snapshot.combatantsById[draft.combatantId]!;
    }
    return (
      snapshot.combatantsById[snapshot.activeTurnCombatantId] ??
      snapshot.combatants[0] ??
      null
    );
  }, [draft.combatantId, snapshot]);

  const draftRound = useMemo(() => {
    const raw = draft.round ?? currentRound;
    return Math.max(1, Math.min(currentRound, raw));
  }, [draft.round, currentRound]);

  const draftTokenSummary = useMemo(
    () => summarizeTokens(draft.tokens),
    [draft.tokens],
  );

  const draftChNumber = useMemo(() => {
    if (draft.chManualOverride !== null) {
      return Math.max(0, Math.round(Number(draft.chManualOverride) || 0));
    }
    return draftTokenSummary.chSum;
  }, [draft.chManualOverride, draftTokenSummary.chSum]);

  const draftConsumesAction =
    draft.consumesActionOverride !== null
      ? draft.consumesActionOverride
      : draft.tokens.length > 0
        ? draftTokenSummary.consumesAction
        : true;

  const draftConsumesNca =
    draft.consumesNcaOverride !== null
      ? draft.consumesNcaOverride
      : draftTokenSummary.consumesNca;

  const draftConsumesIntTool =
    draft.consumesIntToolOverride !== null
      ? draft.consumesIntToolOverride
      : draftTokenSummary.consumesIntTool;

  const draftUseExtraCh =
    draft.useExtraCh !== null
      ? draft.useExtraCh
      : (draftCombatant?.extraChRemaining ?? 0) > 0;

  const draftWarnings = useMemo(() => {
    if (!draftCombatant || draft.tokens.length === 0) return [];
    return collectWarnings({
      mode: 'add',
      editingEntryId: null,
      combatant: draftCombatant,
      round: draftRound,
      tokens: draft.tokens,
      chNumber: draftChNumber,
      consumesAction: draftConsumesAction,
      consumesNca: draftConsumesNca,
      consumesIntTool: draftConsumesIntTool,
      entries,
      snapshot,
    });
  }, [
    draftCombatant,
    draftRound,
    draft.tokens,
    draftChNumber,
    draftConsumesAction,
    draftConsumesNca,
    draftConsumesIntTool,
    entries,
    snapshot,
  ]);

  const editCombatant = useMemo(() => {
    if (!editRow) return null;
    return (
      snapshot.combatantsById[editRow.combatantId] ?? snapshot.combatants[0] ?? null
    );
  }, [editRow, snapshot]);

  const editWarnings = useMemo(() => {
    if (!editRow || !editCombatant || editRow.tokens.length === 0) return [];
    return collectWarnings({
      mode: 'edit',
      editingEntryId: editRow.entryId,
      combatant: editCombatant,
      round: editRow.round,
      tokens: editRow.tokens,
      chNumber: Math.max(0, Math.round(Number(editRow.chInput) || 0)),
      consumesAction: editRow.consumesAction,
      consumesNca: editRow.consumesNca,
      consumesIntTool: editRow.consumesIntTool,
      entries,
      snapshot,
    });
  }, [editRow, editCombatant, entries, snapshot]);

  const roundGroups = useMemo(() => {
    const groups = new Map<number, CombatLogEntry[]>();
    for (const entry of entries) {
      const list = groups.get(entry.round);
      if (list) {
        list.push(entry);
      } else {
        groups.set(entry.round, [entry]);
      }
    }
    if (entries.length > 0 && !groups.has(currentRound)) {
      groups.set(currentRound, []);
    }
    if (draggingEntryId !== null) {
      for (let r = 1; r <= currentRound; r += 1) {
        if (!groups.has(r)) {
          groups.set(r, []);
        }
      }
    }
    return [...groups.entries()]
      .sort((a, b) => b[0] - a[0])
      .map(([roundNum, list]) => [roundNum, [...list].reverse()] as const);
  }, [entries, draggingEntryId, currentRound]);

  const resolvePendingTextToToken = (
    rawText: string,
    combatant: DerivedCombatantState,
  ): CombatLogToken | null => {
    const cleaned = rawText.replace(/^[\s*+]+/, '').trim();
    if (!cleaned) return null;
    const norm = normalizeSearchText(cleaned);
    const matches = searchSkillSuggestions({
      query: cleaned,
      combatant,
      catalogIndex: catalogState.index,
      locale,
      limit: 6,
    });
    const exactMatch = matches.find((item) => normalizeSearchText(item.label) === norm);
    return exactMatch
      ? defaultsToToken(exactMatch.defaults)
      : createCustomToken(cleaned);
  };

  const submitDraft = (pendingToken?: CombatLogToken | null) => {
    if (!draftCombatant) return;
    const extraToken =
      pendingToken !== undefined
        ? pendingToken
        : resolvePendingTextToToken(draft.query, draftCombatant);
    const finalTokens = extraToken
      ? [...draft.tokens, extraToken]
      : [...draft.tokens];

    if (finalTokens.length === 0) return;

    const finalSummary = summarizeTokens(finalTokens);
    const totalCh =
      draft.chManualOverride !== null
        ? Math.max(0, Math.round(Number(draft.chManualOverride) || 0))
        : finalSummary.chSum;
    const damageTaken = Math.max(0, Math.round(Number(draft.damageInput) || 0));
    const healAmount = Math.max(0, Math.round(Number(draft.healInput) || 0));
    const consumesAction =
      draft.consumesActionOverride !== null
        ? draft.consumesActionOverride
        : finalSummary.consumesAction;
    const consumesNca =
      draft.consumesNcaOverride !== null
        ? draft.consumesNcaOverride
        : finalSummary.consumesNca;
    const consumesIntTool =
      draft.consumesIntToolOverride !== null
        ? draft.consumesIntToolOverride
        : finalSummary.consumesIntTool;

    const payload = buildPayloadFromTokens({
      round: draftRound,
      combatant: draftCombatant,
      tokens: finalTokens,
      totalCh,
      damageTaken,
      healAmount,
      consumesAction,
      consumesNca,
      consumesIntTool,
      useExtraCh: draftUseExtraCh,
      priorExtraChCost: 0,
    });

    onAddEntry(payload);
    setDraft(EMPTY_DRAFT);
  };

  const openInlineEdit = (
    entry: CombatLogEntry,
    focusField: 'skill' | 'ch' | 'damage' | 'heal' = 'skill',
  ) => {
    const fighter = snapshot.combatantsById[entry.combatantId];
    const totalCh = entry.chCost + entry.extraChCost;
    const availableExtra = (fighter?.extraChRemaining ?? 0) + entry.extraChCost;
    setEditRow({
      entryId: entry.id,
      combatantId: entry.combatantId,
      round: entry.round,
      tokens: entryToTokens(entry),
      query: '',
      chInput: String(totalCh),
      damageInput: String(entry.damageTaken),
      healInput: String(entry.healAmount ?? 0),
      consumesAction: entry.consumesAction,
      consumesNca: Boolean(entry.consumesNca),
      consumesIntTool: entry.consumesIntTool,
      useExtraCh: entry.extraChCost > 0 || availableExtra > 0,
      priorExtraChCost: entry.extraChCost,
      focusField,
    });
  };

  const submitEditRow = (pendingToken?: CombatLogToken | null) => {
    if (!editRow || !editCombatant) return;
    const extraToken =
      pendingToken !== undefined
        ? pendingToken
        : resolvePendingTextToToken(editRow.query, editCombatant);
    const finalTokens = extraToken
      ? [...editRow.tokens, extraToken]
      : [...editRow.tokens];

    if (finalTokens.length === 0) return;

    const totalCh = Math.max(0, Math.round(Number(editRow.chInput) || 0));
    const damageTaken = Math.max(0, Math.round(Number(editRow.damageInput) || 0));
    const healAmount = Math.max(0, Math.round(Number(editRow.healInput) || 0));
    const originalEntry = entries.find((e) => e.id === editRow.entryId);
    const priorExtra =
      originalEntry?.combatantId === editCombatant.id ? editRow.priorExtraChCost : 0;

    const payload = buildPayloadFromTokens({
      round: Math.max(1, Math.min(currentRound, editRow.round)),
      combatant: editCombatant,
      tokens: finalTokens,
      totalCh,
      damageTaken,
      healAmount,
      consumesAction: editRow.consumesAction,
      consumesNca: editRow.consumesNca,
      consumesIntTool: editRow.consumesIntTool,
      useExtraCh: editRow.useExtraCh,
      priorExtraChCost: priorExtra,
    });

    onUpdateEntry(editRow.entryId, payload);
    setEditRow(null);
  };

  const handleToggleRowNca = (entry: CombatLogEntry) => {
    onUpdateEntry(entry.id, {
      round: entry.round,
      combatantId: entry.combatantId,
      skillKey: entry.skillKey,
      skillName: entry.skillName,
      ...(entry.tokens ? { tokens: entry.tokens } : {}),
      chCost: entry.chCost,
      extraChCost: entry.extraChCost,
      damageTaken: entry.damageTaken,
      ...(entry.healAmount ? { healAmount: entry.healAmount } : {}),
      cooldownSpec: entry.cooldownSpec,
      consumesAction: entry.consumesAction,
      consumesNca: !entry.consumesNca,
      consumesIntTool: entry.consumesIntTool,
      isFleeAction: entry.isFleeAction,
    });
  };

  const handleQuickChipClick = (presetKey: (typeof ESSENTIAL_ACTIONS)[number]['key']) => {
    if (!draftCombatant) return;
    const preset = ESSENTIAL_ACTIONS.find((p) => p.key === presetKey);
    if (!preset) return;
    const defaults = inferFromEssentialAction(
      preset,
      locale,
      draftCombatant.isSaigoLowCh,
    );
    const token = defaultsToToken(defaults);
    const isTakeDamage = preset.key === 'take-damage';
    const isHeal = preset.key === 'heal';

    setDraft((prev) => ({
      ...prev,
      tokens: [...prev.tokens, token],
      showDetails: isTakeDamage || isHeal ? true : prev.showDetails,
    }));

    if (isTakeDamage) {
      setTimeout(() => {
        draftDamageRef.current?.focus();
        draftDamageRef.current?.select();
      }, 0);
    } else if (isHeal) {
      setTimeout(() => {
        draftHealRef.current?.focus();
        draftHealRef.current?.select();
      }, 0);
    }
  };

  const handleDragStart = (
    e: React.DragEvent<HTMLLIElement>,
    entryId: string,
  ) => {
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', entryId);
    setDraggingEntryId(entryId);
  };

  const handleDragEnd = () => {
    setDraggingEntryId(null);
    setDragIndicator(null);
  };

  const handleRowDragOver = (
    e: React.DragEvent<HTMLLIElement>,
    roundNum: number,
    targetEntryId: string,
  ) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const rect = e.currentTarget.getBoundingClientRect();
    const midpoint = rect.top + rect.height / 2;
    const position: 'before' | 'after' = e.clientY < midpoint ? 'before' : 'after';
    setDragIndicator({ targetRound: roundNum, targetEntryId, position });
  };

  const handleRowDrop = (
    e: React.DragEvent<HTMLLIElement>,
    roundNum: number,
    targetEntryId: string,
    groupEntries: readonly CombatLogEntry[],
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const draggedId = draggingEntryId || e.dataTransfer.getData('text/plain');
    if (!draggedId || draggedId === targetEntryId) {
      handleDragEnd();
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const position: 'before' | 'after' =
      e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
    const withoutDragged = groupEntries.filter((item) => item.id !== draggedId);
    const targetVisualIdx = withoutDragged.findIndex((item) => item.id === targetEntryId);
    const insertVisualIdx =
      targetVisualIdx === -1
        ? 0
        : position === 'before'
          ? targetVisualIdx
          : targetVisualIdx + 1;
    // groupEntries is displayed newest-first, while canonical state is oldest-first
    const canonicalIdx = Math.max(0, withoutDragged.length - insertVisualIdx);

    onReorderEntry(draggedId, roundNum, canonicalIdx);
    handleDragEnd();
  };

  const handleRoundDragOver = (
    e: React.DragEvent<HTMLDivElement>,
    roundNum: number,
  ) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (
      !dragIndicator ||
      dragIndicator.targetRound !== roundNum ||
      dragIndicator.targetEntryId !== null
    ) {
      setDragIndicator({ targetRound: roundNum, targetEntryId: null, position: 'end' });
    }
  };

  const handleRoundDrop = (
    e: React.DragEvent<HTMLDivElement>,
    roundNum: number,
    groupEntries: readonly CombatLogEntry[],
  ) => {
    e.preventDefault();
    const draggedId = draggingEntryId || e.dataTransfer.getData('text/plain');
    if (!draggedId) {
      handleDragEnd();
      return;
    }
    const withoutDragged = groupEntries.filter((item) => item.id !== draggedId);
    onReorderEntry(draggedId, roundNum, withoutDragged.length);
    handleDragEnd();
  };

  const draftCanSubmit = draft.tokens.length > 0 || draft.query.trim().length > 0;
  const draftSummaryParts: string[] = [];
  if (draftChNumber > 0) draftSummaryParts.push(`-${draftChNumber} CH`);
  const draftDamageNum = Math.max(0, Math.round(Number(draft.damageInput) || 0));
  if (draftDamageNum > 0) draftSummaryParts.push(`-${draftDamageNum} VIT`);
  const draftHealNum = Math.max(0, Math.round(Number(draft.healInput) || 0));
  if (draftHealNum > 0) draftSummaryParts.push(`+${draftHealNum} VIT`);
  if (draftConsumesIntTool) {
    draftSummaryParts.push(m.combat_log_int_tag());
  }

  const draftActionMode: 'action' | 'nca' | 'free' = draftConsumesAction
    ? 'action'
    : draftConsumesNca
      ? 'nca'
      : 'free';

  const setDraftActionMode = (mode: 'action' | 'nca' | 'free') => {
    if (mode === 'action') {
      setDraft((prev) => ({
        ...prev,
        consumesActionOverride: true,
        consumesNcaOverride: false,
      }));
    } else if (mode === 'nca') {
      setDraft((prev) => ({
        ...prev,
        consumesActionOverride: false,
        consumesNcaOverride: true,
      }));
    } else {
      setDraft((prev) => ({
        ...prev,
        consumesActionOverride: false,
        consumesNcaOverride: false,
      }));
    }
  };

  return (
    <section className="panel combat-log-panel" data-testid={COMBAT_TEST_IDS.logPanel}>
      <div className="combat-log-head">
        <h3>{m.combat_log_heading({ count: entries.length })}</h3>
        <span className="combat-composer-kbd-tip">{m.combat_composer_hint()}</span>
      </div>

      {draftCombatant && (
        <div
          className="combat-quick-composer"
          data-testid={COMBAT_TEST_IDS.logComposer}
        >
          <div className="combat-form-top">
            <div
              className="combat-player-pills"
              role="group"
              aria-label={m.combat_form_player_label()}
            >
              {snapshot.combatants.map((c) => {
                const isSelected = c.id === draftCombatant.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    className={`combat-player-pill${
                      isSelected ? ' combat-player-pill--active' : ''
                    }`}
                    data-testid={COMBAT_TEST_IDS.formPlayerPill(c.id)}
                    aria-pressed={isSelected}
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        combatantId: c.id,
                        useExtraCh: null,
                      }))
                    }
                  >
                    <span
                      className={`combat-team-dot combat-team-dot--${c.team}`}
                      aria-hidden="true"
                    />
                    <span>{c.name}</span>
                  </button>
                );
              })}
            </div>

            <label className="combat-round-field">
              <span>R</span>
              <input
                type="number"
                min={1}
                max={currentRound}
                aria-label={m.combat_form_round_label()}
                className="combat-input combat-input--round"
                data-testid={COMBAT_TEST_IDS.formRoundInput}
                value={draftRound}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    round: Math.max(
                      1,
                      Math.min(currentRound, Number(e.target.value) || 1),
                    ),
                  }))
                }
              />
            </label>
          </div>

          <SkillTokenComposer
            combatant={draftCombatant}
            catalogIndex={catalogState.index}
            tokens={draft.tokens}
            query={draft.query}
            onQueryChange={(next) => setDraft((prev) => ({ ...prev, query: next }))}
            onAddToken={(token, defaults) => {
              setDraft((prev) => ({
                ...prev,
                tokens: [...prev.tokens, token],
                showDetails: defaults?.isHealingSkill ? true : prev.showDetails,
                healInput:
                  prev.healInput === '' &&
                  defaults?.suggestedHealAmount !== undefined &&
                  defaults.suggestedHealAmount > 0
                    ? String(defaults.suggestedHealAmount)
                    : prev.healInput,
              }));
            }}
            onRemoveToken={(tokenId) =>
              setDraft((prev) => ({
                ...prev,
                tokens: prev.tokens.filter((t) => t.id !== tokenId),
              }))
            }
            onChangeTokenCooldown={(tokenId, presetKey) =>
              setDraft((prev) => ({
                ...prev,
                tokens: prev.tokens.map((t) =>
                  t.id === tokenId
                    ? { ...t, cooldownSpec: COOLDOWN_PRESETS[presetKey] }
                    : t,
                ),
              }))
            }
            onSubmitImmediate={(pendingToken) => submitDraft(pendingToken)}
          />

          <div className="combat-composer-bar">
            <div className="combat-quick-chips">
              {ESSENTIAL_ACTIONS.map((preset) => {
                const defaults = inferFromEssentialAction(
                  preset,
                  locale,
                  draftCombatant.isSaigoLowCh,
                );
                return (
                  <button
                    key={preset.key}
                    type="button"
                    className="combat-quick-chip"
                    data-testid={COMBAT_TEST_IDS.formQuickChip(preset.key)}
                    onClick={() => handleQuickChipClick(preset.key)}
                  >
                    + {defaults.skillName}
                  </button>
                );
              })}
            </div>

            <div className="combat-composer-actions">
              <div
                className="combat-mode-group"
                role="group"
                aria-label={m.combat_action_mode_aria()}
              >
                <button
                  type="button"
                  className={`combat-mode-btn${
                    draftActionMode === 'action' ? ' combat-mode-btn--active' : ''
                  }`}
                  aria-pressed={draftActionMode === 'action'}
                  data-testid={COMBAT_TEST_IDS.formActionModeBtn('action')}
                  onClick={() => setDraftActionMode('action')}
                >
                  {m.combat_mode_action()}
                </button>
                <button
                  type="button"
                  className={`combat-mode-btn${
                    draftActionMode === 'nca'
                      ? ' combat-mode-btn--active combat-mode-btn--nca'
                      : ''
                  }`}
                  aria-pressed={draftActionMode === 'nca'}
                  data-testid={COMBAT_TEST_IDS.formActionModeBtn('nca')}
                  onClick={() => setDraftActionMode('nca')}
                >
                  {m.combat_mode_nca()}
                </button>
                <button
                  type="button"
                  className={`combat-mode-btn${
                    draftActionMode === 'free'
                      ? ' combat-mode-btn--active combat-mode-btn--free'
                      : ''
                  }`}
                  aria-pressed={draftActionMode === 'free'}
                  data-testid={COMBAT_TEST_IDS.formActionModeBtn('free')}
                  onClick={() => setDraftActionMode('free')}
                >
                  {m.combat_mode_free()}
                </button>
              </div>

              {draftSummaryParts.length > 0 && (
                <span className="combat-composer-summary">
                  {draftSummaryParts.join(' · ')}
                </span>
              )}
              <button
                type="button"
                className={`btn btn--secondary btn--xs${
                  draft.showDetails ? ' combat-details-btn--open' : ''
                }`}
                aria-expanded={draft.showDetails}
                data-testid={COMBAT_TEST_IDS.formDetailsToggle}
                onClick={() =>
                  setDraft((prev) => ({ ...prev, showDetails: !prev.showDetails }))
                }
              >
                {m.combat_composer_details_btn()}
              </button>
              <button
                type="button"
                className="btn btn--primary btn--sm"
                data-testid={COMBAT_TEST_IDS.formSubmitBtn}
                disabled={!draftCanSubmit}
                onClick={() => submitDraft()}
              >
                {m.combat_form_submit_add()}
              </button>
            </div>
          </div>

          {draft.showDetails && (
            <div className="combat-composer-details">
              <div className="combat-form-metrics combat-form-metrics--compact">
                <label className="combat-field">
                  <span>{m.combat_form_ch_label()}</span>
                  <input
                    type="number"
                    min={0}
                    className="combat-input"
                    data-testid={COMBAT_TEST_IDS.formChInput}
                    value={
                      draft.chManualOverride !== null
                        ? draft.chManualOverride
                        : String(draftTokenSummary.chSum)
                    }
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        chManualOverride: e.target.value,
                      }))
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        submitDraft();
                      }
                    }}
                  />
                </label>

                <label className="combat-field">
                  <span>{m.combat_form_damage_label()}</span>
                  <input
                    ref={draftDamageRef}
                    type="number"
                    min={0}
                    className="combat-input"
                    data-testid={COMBAT_TEST_IDS.formDamageInput}
                    value={draft.damageInput}
                    placeholder="0"
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, damageInput: e.target.value }))
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        submitDraft();
                      }
                    }}
                  />
                </label>

                <label className="combat-field">
                  <span>{m.combat_form_heal_label()}</span>
                  <input
                    ref={draftHealRef}
                    type="number"
                    min={0}
                    className="combat-input"
                    data-testid={COMBAT_TEST_IDS.formHealInput}
                    value={draft.healInput}
                    placeholder="0"
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, healInput: e.target.value }))
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        submitDraft();
                      }
                    }}
                  />
                </label>
              </div>

              <div className="combat-form-toggles">
                <label className="combat-checkbox">
                  <input
                    type="checkbox"
                    data-testid={COMBAT_TEST_IDS.formNoActionToggle}
                    checked={!draftConsumesAction}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        consumesActionOverride: !e.target.checked,
                      }))
                    }
                  />
                  <span>{m.combat_form_no_action_toggle()}</span>
                </label>

                <label className="combat-checkbox">
                  <input
                    type="checkbox"
                    data-testid={COMBAT_TEST_IDS.formNcaCountedToggle}
                    checked={draftConsumesNca}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        consumesNcaOverride: e.target.checked,
                      }))
                    }
                  />
                  <span>{m.combat_form_nca_counted_toggle()}</span>
                </label>

                <label className="combat-checkbox">
                  <input
                    type="checkbox"
                    data-testid={COMBAT_TEST_IDS.formIntToolToggle}
                    checked={draftConsumesIntTool}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        consumesIntToolOverride: e.target.checked,
                      }))
                    }
                  />
                  <span>{m.combat_form_int_tool_toggle()}</span>
                </label>

                {draftCombatant.extraChMax > 0 && (
                  <label className="combat-checkbox">
                    <input
                      type="checkbox"
                      data-testid={COMBAT_TEST_IDS.formExtraChToggle}
                      checked={draftUseExtraCh}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          useExtraCh: e.target.checked,
                        }))
                      }
                    />
                    <span>
                      {m.combat_form_extra_ch_toggle({
                        remaining: draftCombatant.extraChRemaining,
                      })}
                    </span>
                  </label>
                )}
              </div>
            </div>
          )}

          {draftWarnings.length > 0 && (
            <div
              className="combat-form-warnings"
              data-testid={COMBAT_TEST_IDS.formWarningBadge}
            >
              {draftWarnings.map((w) => (
                <span key={w} className="combat-badge combat-badge--warn">
                  {w}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {entries.length === 0 ? (
        <p className="muted combat-log-empty">{m.combat_log_empty()}</p>
      ) : (
        <div className="combat-log-rounds">
          {roundGroups.map(([roundNum, groupEntries]) => {
            const isRoundDropTarget =
              draggingEntryId !== null &&
              dragIndicator?.targetRound === roundNum &&
              dragIndicator.targetEntryId === null;

            return (
              <div
                key={roundNum}
                className={`combat-log-round-group${
                  isRoundDropTarget ? ' combat-log-round-group--drop-target' : ''
                }`}
                data-testid={COMBAT_TEST_IDS.logRoundGroup(roundNum)}
                onDragOver={(e) => handleRoundDragOver(e, roundNum)}
                onDrop={(e) => handleRoundDrop(e, roundNum, groupEntries)}
              >
                <h4 className="combat-log-round-title">
                  {m.combat_log_round_group({ round: roundNum })}
                </h4>

                {groupEntries.length === 0 ? (
                  <div className="combat-log-drop-placeholder">
                    {m.combat_log_drop_here({ round: roundNum })}
                  </div>
                ) : (
                  <ul className="combat-log-list">
                    {groupEntries.map((entry, idxInRound) => {
                      const fighter = snapshot.combatantsById[entry.combatantId];
                      const isEditing = editRow?.entryId === entry.id;
                      const isDragging = draggingEntryId === entry.id;
                      const isDropBefore =
                        draggingEntryId !== null &&
                        draggingEntryId !== entry.id &&
                        dragIndicator?.targetEntryId === entry.id &&
                        dragIndicator.position === 'before';
                      const isDropAfter =
                        draggingEntryId !== null &&
                        draggingEntryId !== entry.id &&
                        dragIndicator?.targetEntryId === entry.id &&
                        dragIndicator.position === 'after';

                      if (isEditing && editRow && editCombatant) {
                        const availableExtra =
                          editCombatant.extraChRemaining +
                          (entries.find((item) => item.id === editRow.entryId)
                            ?.combatantId === editCombatant.id
                            ? editRow.priorExtraChCost
                            : 0);

                        return (
                          <li
                            key={entry.id}
                            className="combat-log-row combat-log-row--editing"
                            data-testid={COMBAT_TEST_IDS.logEntry(entry.id)}
                          >
                            <div
                              className="combat-row-editor"
                              data-testid={COMBAT_TEST_IDS.logEntryInlineEditor(entry.id)}
                            >
                              <div className="combat-form-top">
                                <div
                                  className="combat-player-pills"
                                  role="group"
                                  aria-label={m.combat_form_player_label()}
                                >
                                  {snapshot.combatants.map((c) => {
                                    const isSelected = c.id === editCombatant.id;
                                    return (
                                      <button
                                        key={c.id}
                                        type="button"
                                        className={`combat-player-pill${
                                          isSelected ? ' combat-player-pill--active' : ''
                                        }`}
                                        aria-pressed={isSelected}
                                        onClick={() =>
                                          setEditRow((prev) =>
                                            prev
                                              ? {
                                                  ...prev,
                                                  combatantId: c.id,
                                                  useExtraCh: c.extraChRemaining > 0,
                                                }
                                              : prev,
                                          )
                                        }
                                      >
                                        <span
                                          className={`combat-team-dot combat-team-dot--${c.team}`}
                                          aria-hidden="true"
                                        />
                                        <span>{c.name}</span>
                                      </button>
                                    );
                                  })}
                                </div>

                                <div className="combat-editor-top-right">
                                  <label className="combat-round-field">
                                    <span>R</span>
                                    <input
                                      type="number"
                                      min={1}
                                      max={currentRound}
                                      aria-label={m.combat_form_round_label()}
                                      className="combat-input combat-input--round"
                                      value={editRow.round}
                                      onChange={(e) =>
                                        setEditRow((prev) =>
                                          prev
                                            ? {
                                                ...prev,
                                                round: Math.max(
                                                  1,
                                                  Math.min(
                                                    currentRound,
                                                    Number(e.target.value) || 1,
                                                  ),
                                                ),
                                              }
                                            : prev,
                                        )
                                      }
                                    />
                                  </label>

                                  <button
                                    type="button"
                                    className="combat-icon-btn"
                                    aria-label={m.combat_log_move_up_aria()}
                                    data-testid={COMBAT_TEST_IDS.logEntryMoveUpBtn(entry.id)}
                                    disabled={idxInRound === 0}
                                    onClick={() => {
                                      const targetVisualIdx = Math.max(0, idxInRound - 1);
                                      const remainingCount = groupEntries.length - 1;
                                      onReorderEntry(
                                        entry.id,
                                        entry.round,
                                        Math.max(0, remainingCount - targetVisualIdx),
                                      );
                                    }}
                                  >
                                    ↑
                                  </button>
                                  <button
                                    type="button"
                                    className="combat-icon-btn"
                                    aria-label={m.combat_log_move_down_aria()}
                                    data-testid={COMBAT_TEST_IDS.logEntryMoveDownBtn(entry.id)}
                                    disabled={idxInRound >= groupEntries.length - 1}
                                    onClick={() => {
                                      const remainingCount = groupEntries.length - 1;
                                      const targetVisualIdx = Math.min(
                                        remainingCount,
                                        idxInRound + 1,
                                      );
                                      onReorderEntry(
                                        entry.id,
                                        entry.round,
                                        Math.max(0, remainingCount - targetVisualIdx),
                                      );
                                    }}
                                  >
                                    ↓
                                  </button>
                                </div>
                              </div>

                              <SkillTokenComposer
                                combatant={editCombatant}
                                catalogIndex={catalogState.index}
                                tokens={editRow.tokens}
                                query={editRow.query}
                                autoFocus={editRow.focusField === 'skill'}
                                inputTestId={`combat-edit-skill-${entry.id}`}
                                onQueryChange={(next) =>
                                  setEditRow((prev) =>
                                    prev ? { ...prev, query: next } : prev,
                                  )
                                }
                                onAddToken={(token) =>
                                  setEditRow((prev) => {
                                    if (!prev) return prev;
                                    const nextTokens = [...prev.tokens, token];
                                    const currentCh = Math.max(
                                      0,
                                      Math.round(Number(prev.chInput) || 0),
                                    );
                                    return {
                                      ...prev,
                                      tokens: nextTokens,
                                      chInput: String(currentCh + token.chCost),
                                      consumesAction:
                                        prev.consumesAction || token.consumesAction,
                                      consumesNca:
                                        prev.consumesNca || Boolean(token.consumesNca),
                                      consumesIntTool:
                                        prev.consumesIntTool || token.consumesIntTool,
                                    };
                                  })
                                }
                                onRemoveToken={(tokenId) =>
                                  setEditRow((prev) => {
                                    if (!prev) return prev;
                                    const removed = prev.tokens.find(
                                      (t) => t.id === tokenId,
                                    );
                                    const nextTokens = prev.tokens.filter(
                                      (t) => t.id !== tokenId,
                                    );
                                    const currentCh = Math.max(
                                      0,
                                      Math.round(Number(prev.chInput) || 0),
                                    );
                                    return {
                                      ...prev,
                                      tokens: nextTokens,
                                      chInput: String(
                                        Math.max(0, currentCh - (removed?.chCost ?? 0)),
                                      ),
                                    };
                                  })
                                }
                                onChangeTokenCooldown={(
                                  tokenId: string,
                                  presetKey: CooldownPresetKey,
                                ) =>
                                  setEditRow((prev) =>
                                    prev
                                      ? {
                                          ...prev,
                                          tokens: prev.tokens.map((t) =>
                                            t.id === tokenId
                                              ? {
                                                  ...t,
                                                  cooldownSpec: COOLDOWN_PRESETS[presetKey],
                                                }
                                              : t,
                                          ),
                                        }
                                      : prev,
                                  )
                                }
                                onSubmitImmediate={(pendingToken) =>
                                  submitEditRow(pendingToken)
                                }
                                onEscape={() => setEditRow(null)}
                              />

                              <div className="combat-form-metrics combat-form-metrics--compact">
                                <label className="combat-field">
                                  <span>{m.combat_form_ch_label()}</span>
                                  <input
                                    ref={editChRef}
                                    type="number"
                                    min={0}
                                    className="combat-input"
                                    data-testid={`combat-edit-ch-${entry.id}`}
                                    value={editRow.chInput}
                                    onChange={(e) =>
                                      setEditRow((prev) =>
                                        prev ? { ...prev, chInput: e.target.value } : prev,
                                      )
                                    }
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        submitEditRow();
                                      } else if (e.key === 'Escape') {
                                        e.preventDefault();
                                        setEditRow(null);
                                      }
                                    }}
                                  />
                                </label>

                                <label className="combat-field">
                                  <span>{m.combat_form_damage_label()}</span>
                                  <input
                                    ref={editDamageRef}
                                    type="number"
                                    min={0}
                                    className="combat-input"
                                    data-testid={`combat-edit-damage-${entry.id}`}
                                    value={editRow.damageInput}
                                    onChange={(e) =>
                                      setEditRow((prev) =>
                                        prev
                                          ? { ...prev, damageInput: e.target.value }
                                          : prev,
                                      )
                                    }
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        submitEditRow();
                                      } else if (e.key === 'Escape') {
                                        e.preventDefault();
                                        setEditRow(null);
                                      }
                                    }}
                                  />
                                </label>

                                <label className="combat-field">
                                  <span>{m.combat_form_heal_label()}</span>
                                  <input
                                    ref={editHealRef}
                                    type="number"
                                    min={0}
                                    className="combat-input"
                                    data-testid={`combat-edit-heal-${entry.id}`}
                                    value={editRow.healInput}
                                    onChange={(e) =>
                                      setEditRow((prev) =>
                                        prev
                                          ? { ...prev, healInput: e.target.value }
                                          : prev,
                                      )
                                    }
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        submitEditRow();
                                      } else if (e.key === 'Escape') {
                                        e.preventDefault();
                                        setEditRow(null);
                                      }
                                    }}
                                  />
                                </label>
                              </div>

                              <div className="combat-form-toggles">
                                <label className="combat-checkbox">
                                  <input
                                    type="checkbox"
                                    checked={!editRow.consumesAction}
                                    onChange={(e) =>
                                      setEditRow((prev) =>
                                        prev
                                          ? { ...prev, consumesAction: !e.target.checked }
                                          : prev,
                                      )
                                    }
                                  />
                                  <span>{m.combat_form_no_action_toggle()}</span>
                                </label>

                                <label className="combat-checkbox">
                                  <input
                                    type="checkbox"
                                    checked={editRow.consumesNca}
                                    onChange={(e) =>
                                      setEditRow((prev) =>
                                        prev
                                          ? { ...prev, consumesNca: e.target.checked }
                                          : prev,
                                      )
                                    }
                                  />
                                  <span>{m.combat_form_nca_counted_toggle()}</span>
                                </label>

                                <label className="combat-checkbox">
                                  <input
                                    type="checkbox"
                                    checked={editRow.consumesIntTool}
                                    onChange={(e) =>
                                      setEditRow((prev) =>
                                        prev
                                          ? { ...prev, consumesIntTool: e.target.checked }
                                          : prev,
                                      )
                                    }
                                  />
                                  <span>{m.combat_form_int_tool_toggle()}</span>
                                </label>

                                {editCombatant.extraChMax > 0 && (
                                  <label className="combat-checkbox">
                                    <input
                                      type="checkbox"
                                      checked={editRow.useExtraCh}
                                      onChange={(e) =>
                                        setEditRow((prev) =>
                                          prev
                                            ? { ...prev, useExtraCh: e.target.checked }
                                            : prev,
                                        )
                                      }
                                    />
                                    <span>
                                      {m.combat_form_extra_ch_toggle({
                                        remaining: availableExtra,
                                      })}
                                    </span>
                                  </label>
                                )}
                              </div>

                              {editWarnings.length > 0 && (
                                <div className="combat-form-warnings">
                                  {editWarnings.map((w) => (
                                    <span key={w} className="combat-badge combat-badge--warn">
                                      {w}
                                    </span>
                                  ))}
                                </div>
                              )}

                              <div className="combat-form-actions">
                                <button
                                  type="button"
                                  className="btn btn--primary btn--sm"
                                  data-testid={`combat-edit-save-${entry.id}`}
                                  disabled={
                                    editRow.tokens.length === 0 &&
                                    editRow.query.trim() === ''
                                  }
                                  onClick={() => submitEditRow()}
                                >
                                  {m.combat_form_submit_edit()}
                                </button>
                                <button
                                  type="button"
                                  className="btn btn--secondary btn--sm"
                                  data-testid={`combat-edit-cancel-${entry.id}`}
                                  onClick={() => setEditRow(null)}
                                >
                                  {m.combat_form_cancel()}
                                </button>
                              </div>
                            </div>
                          </li>
                        );
                      }

                      const rowTokens = entry.tokens && entry.tokens.length > 0
                        ? entry.tokens
                        : null;
                      const fallbackCd =
                        !rowTokens && entry.cooldownSpec.kind !== 'NONE'
                          ? formatCooldownSpecShort(entry.cooldownSpec)
                          : null;

                      return (
                        <li
                          key={entry.id}
                          draggable
                          className={`combat-log-row${
                            isDragging ? ' combat-log-row--dragging' : ''
                          }${isDropBefore ? ' combat-log-row--drop-before' : ''}${
                            isDropAfter ? ' combat-log-row--drop-after' : ''
                          }`}
                          data-testid={COMBAT_TEST_IDS.logEntry(entry.id)}
                          onDragStart={(e) => handleDragStart(e, entry.id)}
                          onDragEnd={handleDragEnd}
                          onDragOver={(e) => handleRowDragOver(e, roundNum, entry.id)}
                          onDrop={(e) =>
                            handleRowDrop(e, roundNum, entry.id, groupEntries)
                          }
                        >
                          <div className="combat-log-row-main">
                            <span
                              className="combat-drag-handle"
                              title={m.combat_log_drag_aria()}
                              aria-hidden="true"
                              data-testid={COMBAT_TEST_IDS.logEntryDragHandle(entry.id)}
                            >
                              ⋮⋮
                            </span>
                            <span className="combat-log-round-tag">R{entry.round}</span>
                            {fighter && (
                              <span
                                className={`combat-team-dot combat-team-dot--${fighter.team}`}
                                aria-hidden="true"
                              />
                            )}
                            <strong className="combat-log-actor">
                              {fighter?.name ?? entry.combatantId}
                            </strong>

                            <div
                              className="combat-log-tokens"
                              onClick={() => openInlineEdit(entry, 'skill')}
                            >
                              {rowTokens ? (
                                rowTokens.map((tok, tIdx) => (
                                  <span key={tok.id} className="combat-log-token-wrap">
                                    {tIdx > 0 && (
                                      <span className="combat-log-token-plus" aria-hidden="true">
                                        +
                                      </span>
                                    )}
                                    <span
                                      className={`combat-log-token combat-log-token--${tok.kind}`}
                                      data-testid={COMBAT_TEST_IDS.logEntryTokenBadge(
                                        entry.id,
                                        tok.id,
                                      )}
                                    >
                                      <span>{tok.label}</span>
                                      {tok.cooldownSpec.kind !== 'NONE' && (
                                        <span className="combat-log-token-cd">
                                          {formatCooldownSpecShort(tok.cooldownSpec)}
                                        </span>
                                      )}
                                    </span>
                                  </span>
                                ))
                              ) : (
                                <span className="combat-log-skill">{entry.skillName}</span>
                              )}
                            </div>
                          </div>

                          <div className="combat-log-row-meta">
                            {(entry.chCost > 0 || entry.extraChCost > 0) && (
                              <button
                                type="button"
                                className="combat-log-pill combat-log-pill--ch combat-log-pill--clickable"
                                onClick={() => openInlineEdit(entry, 'ch')}
                              >
                                -{entry.chCost + entry.extraChCost} CH
                              </button>
                            )}
                            {entry.damageTaken > 0 && (
                              <button
                                type="button"
                                className="combat-log-pill combat-log-pill--dmg combat-log-pill--clickable"
                                onClick={() => openInlineEdit(entry, 'damage')}
                              >
                                -{entry.damageTaken} VIT
                              </button>
                            )}
                            {(entry.healAmount ?? 0) > 0 && (
                              <button
                                type="button"
                                className="combat-log-pill combat-log-pill--heal combat-log-pill--clickable"
                                onClick={() => openInlineEdit(entry, 'heal')}
                              >
                                +{entry.healAmount} VIT
                              </button>
                            )}
                            {fallbackCd && (
                              <span className="combat-log-pill combat-log-pill--cd">
                                {fallbackCd}
                              </span>
                            )}
                            {entry.consumesNca ? (
                              <button
                                type="button"
                                className="combat-log-pill combat-log-pill--nca combat-log-pill--clickable"
                                title={m.combat_log_nca_toggle_to_free_hint()}
                                data-testid={COMBAT_TEST_IDS.logEntryNcaToggleBtn(entry.id)}
                                onClick={() => handleToggleRowNca(entry)}
                              >
                                {m.combat_mode_nca()}
                              </button>
                            ) : (
                              !entry.consumesAction && (
                                <button
                                  type="button"
                                  className="combat-log-pill combat-log-pill--free combat-log-pill--clickable"
                                  title={m.combat_log_nca_toggle_to_counted_hint()}
                                  data-testid={COMBAT_TEST_IDS.logEntryNcaToggleBtn(entry.id)}
                                  onClick={() => handleToggleRowNca(entry)}
                                >
                                  {m.combat_mode_free()}
                                </button>
                              )
                            )}
                            {entry.consumesIntTool && (
                              <span className="combat-log-pill">
                                {m.combat_log_int_tag()}
                              </span>
                            )}
                            {entry.isFleeAction && (
                              <span className="combat-log-pill combat-log-pill--dmg">
                                {m.combat_log_flee_tag()}
                              </span>
                            )}

                            <div className="combat-log-row-actions">
                              <button
                                type="button"
                                className="combat-icon-btn"
                                aria-label={m.combat_log_edit_aria()}
                                data-testid={COMBAT_TEST_IDS.logEditBtn(entry.id)}
                                onClick={() => openInlineEdit(entry, 'skill')}
                              >
                                ✎
                              </button>
                              <button
                                type="button"
                                className="combat-icon-btn combat-icon-btn--danger"
                                aria-label={m.combat_log_delete_aria()}
                                data-testid={COMBAT_TEST_IDS.logDeleteBtn(entry.id)}
                                onClick={() => onDeleteEntry(entry.id)}
                              >
                                ✕
                              </button>
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
