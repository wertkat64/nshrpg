import { useEffect, useState } from 'react';
import type { MarkdownCatalogResolver } from '../rules/characterTypes.ts';
import { buildCatalogIndex, toCatalogTechniqueSummary } from './requirements.ts';
import type { CatalogDataset, CatalogIndex } from './types.ts';

let cachedIndex: CatalogIndex | null = null;
let cachedPromise: Promise<CatalogIndex> | null = null;

/** Lazily loads and indexes the bundled official technique catalog once per session. */
export function loadCatalog(): Promise<CatalogIndex> {
  if (cachedIndex !== null) {
    return Promise.resolve(cachedIndex);
  }
  if (cachedPromise === null) {
    cachedPromise = import('./data/techniques.json')
      .then((mod) => {
        const dataset = mod.default as unknown as CatalogDataset;
        const index = buildCatalogIndex(dataset.techniques);
        cachedIndex = index;
        return index;
      })
      .catch((error) => {
        cachedPromise = null;
        throw error;
      });
  }
  return cachedPromise;
}

/** Returns the cached CatalogIndex synchronously if already loaded, else null. */
export function getLoadedCatalogSync(): CatalogIndex | null {
  return cachedIndex;
}

/** Creates a MarkdownCatalogResolver backed by a loaded CatalogIndex. */
export function createMarkdownCatalogResolver(index: CatalogIndex): MarkdownCatalogResolver {
  return {
    getById: (id: string) => {
      const tech = index.byId.get(id);
      return tech ? toCatalogTechniqueSummary(tech) : undefined;
    },
    findByExactName: (normalizedName: string) => {
      const tech = index.byNormalizedName.get(normalizedName);
      return tech ? toCatalogTechniqueSummary(tech) : undefined;
    },
  };
}

export interface UseCatalogState {
  readonly status: 'idle' | 'loading' | 'ready' | 'error';
  readonly index: CatalogIndex | null;
}

/** React hook that lazily loads the catalog when `enabled` becomes true. */
export function useCatalog(enabled = true): UseCatalogState {
  const [state, setState] = useState<UseCatalogState>(() =>
    cachedIndex !== null
      ? { status: 'ready', index: cachedIndex }
      : { status: enabled ? 'loading' : 'idle', index: null },
  );

  useEffect(() => {
    if (!enabled) return;
    if (cachedIndex !== null) {
      setState({ status: 'ready', index: cachedIndex });
      return;
    }

    let cancelled = false;
    setState({ status: 'loading', index: null });

    loadCatalog()
      .then((index) => {
        if (!cancelled) {
          setState({ status: 'ready', index });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setState({ status: 'error', index: null });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [enabled]);

  return state;
}
