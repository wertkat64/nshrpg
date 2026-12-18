export interface ToolKitPreset {
  readonly key: string;
  readonly name: string;
  readonly chakraCost: number;
  readonly consumesAction: boolean;
  readonly consumesNca: boolean;
  readonly consumesIntTool: boolean;
}

export const DEFAULT_TOOL_KIT_PRESETS: readonly ToolKitPreset[] = [
  {
    key: 'kunai',
    name: 'Kunai',
    chakraCost: 0,
    consumesAction: true,
    consumesNca: false,
    consumesIntTool: false,
  },
  {
    key: 'shuriken',
    name: 'Shuriken',
    chakraCost: 0,
    consumesAction: true,
    consumesNca: false,
    consumesIntTool: false,
  },
  {
    key: 'senbon',
    name: 'Senbon',
    chakraCost: 0,
    consumesAction: true,
    consumesNca: false,
    consumesIntTool: false,
  },
  {
    key: 'kibaku-fuuda',
    name: 'Kibaku Fūda',
    chakraCost: 1,
    consumesAction: false,
    consumesNca: true,
    consumesIntTool: true,
  },
  {
    key: 'kemuridama',
    name: 'Kemuridama',
    chakraCost: 0,
    consumesAction: true,
    consumesNca: false,
    consumesIntTool: true,
  },
  {
    key: 'hikaridama',
    name: 'Hikaridama',
    chakraCost: 0,
    consumesAction: true,
    consumesNca: false,
    consumesIntTool: true,
  },
  {
    key: 'kemuri-senkodama',
    name: 'Kemuri Senkōdama',
    chakraCost: 0,
    consumesAction: true,
    consumesNca: false,
    consumesIntTool: true,
  },
  {
    key: 'fuuma-shuriken',
    name: 'Fūma Shuriken',
    chakraCost: 0,
    consumesAction: true,
    consumesNca: false,
    consumesIntTool: false,
  },
] as const;
