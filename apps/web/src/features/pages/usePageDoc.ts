import { useEffect, useState, useSyncExternalStore } from 'react';
import { IndexeddbPersistence } from 'y-indexeddb';
import * as Y from 'yjs';
import { Y_META_MAP, ticketResponseSchema, type ControlMessage } from '@conote/shared';
import { api, wsBase } from '../../lib/api';
import { SyncProvider, type ProviderState } from '../../sync/SyncProvider';
import { useSyncStatus } from '../../sync/statusStore';

export interface PageDoc {
  doc: Y.Doc;
  provider: SyncProvider;
  /** True once the local IndexedDB copy has been loaded (the page can be shown). */
  localReady: boolean;
}

/**
 * One Y.Doc per open page. IndexedDB persistence is attached first so the page renders instantly from
 * this device's copy (and works offline); then the SyncProvider connects and merges with the server.
 */
export function usePageDoc(pageId: string, user: { name: string; color: string } | null, onControl: (m: ControlMessage) => void): PageDoc | null {
  const [state, setState] = useState<PageDoc | null>(null);
  // Keep the latest callback without reconnecting.
  const onControlRef = useLatest(onControl);
  useEffect(() => {
    const doc = new Y.Doc();
    const local = new IndexeddbPersistence(`conote-page-${pageId}`, doc);
    const provider = new SyncProvider(doc, {
      pageId,
      wsUrl: wsBase(),
      getTicket: async (id) => (await api('/sync-ticket', { method: 'POST', body: { pageId: id }, schema: ticketResponseSchema })).ticket,
      onControl: (m) => onControlRef.current(m),
    });
    const unsub = provider.subscribe((s) => useSyncStatus.getState().set(s));
    useSyncStatus.getState().set(provider.getState());
    setState({ doc, provider, localReady: false });
    let cancelled = false;
    void local.whenSynced.then(() => {
      if (cancelled) return;
      setState({ doc, provider, localReady: true });
      void provider.connect();
    });
    return () => {
      cancelled = true;
      unsub();
      provider.destroy();
      void local.destroy();
      doc.destroy();
      useSyncStatus.getState().reset();
    };
  }, [pageId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (state && user) state.provider.awareness.setLocalStateField('user', user);
  }, [state, user?.name, user?.color]); // eslint-disable-line react-hooks/exhaustive-deps

  return state;
}

function useLatest<T>(value: T) {
  const [ref] = useState(() => ({ current: value }));
  ref.current = value;
  return ref;
}

/** Live title/subject/date from the doc's meta map. */
export function useMeta(doc: Y.Doc | undefined) {
  const subscribe = (cb: () => void) => {
    if (!doc) return () => undefined;
    const map = doc.getMap(Y_META_MAP);
    map.observe(cb);
    return () => map.unobserve(cb);
  };
  const snapshot = () => {
    const map = doc?.getMap<string>(Y_META_MAP);
    return `${map?.get('title') ?? ''}\u0000${map?.get('subject') ?? ''}\u0000${map?.get('pageDate') ?? ''}`;
  };
  const raw = useSyncExternalStore(subscribe, snapshot);
  const [title, subject, pageDate] = raw.split('\u0000') as [string, string, string];
  const set = (key: 'title' | 'subject' | 'pageDate', value: string) => doc?.getMap<string>(Y_META_MAP).set(key, value);
  return { title, subject, pageDate, set };
}

export type { ProviderState };
