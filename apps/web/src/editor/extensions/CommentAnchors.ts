import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { fromAnchor } from '../anchors';

export interface AnchoredThread {
  id: string;
  anchorStart: string;
  anchorEnd: string;
}

interface Options {
  getThreads(): AnchoredThread[];
  getActiveId(): string | null;
  onClickThread(id: string): void;
}

export const commentAnchorsKey = new PluginKey('commentAnchors');

/**
 * Highlights the text each open comment thread is attached to. Positions are recomputed from the
 * stored Yjs relative positions on every render, so they follow edits made by anyone.
 */
export const CommentAnchors = Extension.create<Options>({
  name: 'commentAnchors',
  addOptions() {
    return { getThreads: () => [], getActiveId: () => null, onClickThread: () => undefined };
  },
  addProseMirrorPlugins() {
    const opts = this.options;
    return [
      new Plugin({
        key: commentAnchorsKey,
        props: {
          decorations(state) {
            const decos: Decoration[] = [];
            const active = opts.getActiveId();
            for (const t of opts.getThreads()) {
              const from = fromAnchor(state, t.anchorStart);
              const to = fromAnchor(state, t.anchorEnd);
              if (from === null || to === null || to <= from || to > state.doc.content.size) continue;
              decos.push(
                Decoration.inline(from, to, {
                  class: `comment-anchor${t.id === active ? ' is-active' : ''}`,
                  'data-thread-id': t.id,
                }),
              );
            }
            return DecorationSet.create(state.doc, decos);
          },
          handleClick(view, _pos, event) {
            const el = (event.target as HTMLElement).closest('[data-thread-id]');
            const id = el?.getAttribute('data-thread-id');
            if (id) opts.onClickThread(id);
            return false;
          },
        },
      }),
    ];
  },
});

/** Forces the anchor decorations to recompute (after the thread list changes). */
export function refreshAnchors(view: { dispatch(tr: unknown): void; state: { tr: { setMeta(k: unknown, v: unknown): unknown } } }) {
  view.dispatch(view.state.tr.setMeta(commentAnchorsKey, Date.now()));
}
