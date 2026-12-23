import type { PageDetail } from '@conote/shared';

/**
 * Remembers metadata of pages opened on this device. The document itself lives in IndexedDB
 * (y-indexeddb); this lets the editor open those pages when the API can't be reached.
 */
const KEY = 'conote:offline-pages';

type Cache = Record<string, PageDetail>;

function read(): Cache {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Cache;
  } catch {
    return {};
  }
}

export function rememberPage(page: PageDetail): void {
  const cache = read();
  cache[page.id] = page;
  localStorage.setItem(KEY, JSON.stringify(cache));
}

export function cachedPage(pageId: string): PageDetail | null {
  return read()[pageId] ?? null;
}

export function forgetAllPages(): void {
  localStorage.removeItem(KEY);
}
