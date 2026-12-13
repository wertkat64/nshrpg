import type { CombatToolItem } from '../types';

export const WEAPON_SIZE_SLOTS = {
  SMALL: 0,
  MEDIUM: 1,
  LARGE: 2,
} as const;

export interface ToolKitPreset {
  readonly key: string;
  readonly name: string;
  readonly sizeSlots: 0 | 1 | 2;
  readonly chakraCost: number;
  readonly consumesAction: boolean;
  readonly consumesIntPool: boolean;
  readonly maxUses: number | null;
  readonly isChakraBooster: boolean;
}

export const DEFAULT_TOOL_KIT_PRESETS: readonly ToolKitPreset[] = [
  {
    key: 'kunai',
    name: 'Kunai',
    sizeSlots: WEAPON_SIZE_SLOTS.SMALL,
    chakraCost: 0,
    consumesAction: true,
    consumesIntPool: false,
    maxUses: null,
    isChakraBooster: false,
  },
  {
    key: 'shuriken',
    name: 'Shuriken',
    sizeSlots: WEAPON_SIZE_SLOTS.SMALL,
    chakraCost: 0,
    consumesAction: true,
    consumesIntPool: false,
    maxUses: null,
    isChakraBooster: false,
  },
  {
    key: 'senbon',
    name: 'Senbon',
    sizeSlots: WEAPON_SIZE_SLOTS.SMALL,
    chakraCost: 0,
    consumesAction: true,
    consumesIntPool: false,
    maxUses: null,
    isChakraBooster: false,
  },
  {
    key: 'kibaku-fuuda',
    name: 'Kibaku Fūda',
    sizeSlots: WEAPON_SIZE_SLOTS.SMALL,
    chakraCost: 1,
    consumesAction: false,
    consumesIntPool: true,
    maxUses: null,
    isChakraBooster: false,
  },
  {
    key: 'kemuridama',
    name: 'Kemuridama',
    sizeSlots: WEAPON_SIZE_SLOTS.SMALL,
    chakraCost: 0,
    consumesAction: true,
    consumesIntPool: true,
    maxUses: null,
    isChakraBooster: false,
  },
  {
    key: 'hikaridama',
    name: 'Hikaridama',
    sizeSlots: WEAPON_SIZE_SLOTS.SMALL,
    chakraCost: 0,
    consumesAction: true,
    consumesIntPool: true,
    maxUses: null,
    isChakraBooster: false,
  },
  {
    key: 'kemuri-senkodama',
    name: 'Kemuri Senkōdama',
    sizeSlots: WEAPON_SIZE_SLOTS.SMALL,
    chakraCost: 0,
    consumesAction: true,
    consumesIntPool: true,
    maxUses: 2,
    isChakraBooster: false,
  },
  {
    key: 'fuuma-shuriken',
    name: 'Fūma Shuriken',
    sizeSlots: WEAPON_SIZE_SLOTS.MEDIUM,
    chakraCost: 0,
    consumesAction: true,
    consumesIntPool: false,
    maxUses: 1,
    isChakraBooster: false,
  },
] as const;

export function createDefaultCombatTools(): CombatToolItem[] {
  return DEFAULT_TOOL_KIT_PRESETS.map((preset) => ({
    id: `tool-${preset.key}`,
    name: preset.name,
    sizeSlots: preset.sizeSlots,
    equipped: true,
    chakraCost: preset.chakraCost,
    consumesAction: preset.consumesAction,
    consumesIntPool: preset.consumesIntPool,
    usesRemaining: preset.maxUses,
    maxUses: preset.maxUses,
    isChakraBooster: preset.isChakraBooster,
  }));
}
