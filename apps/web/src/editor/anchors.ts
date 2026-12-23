import type { EditorState } from '@tiptap/pm/state';
import { absolutePositionToRelativePosition, relativePositionToAbsolutePosition, ySyncPluginKey } from '@tiptap/y-tiptap';
import * as Y from 'yjs';
import { fromBase64, toBase64 } from '@conote/shared';

/**
 * Converting between ProseMirror positions and Yjs relative positions. A relative position points at
 * a Yjs item rather than an index, so comment anchors (and followed cursors) stay attached to their
 * text while people insert or delete around it.
 */

function binding(state: EditorState) {
  const s = ySyncPluginKey.getState(state) as { binding?: { type: Y.XmlFragment; doc: Y.Doc; mapping: Map<unknown, unknown> } } | undefined;
  return s?.binding ?? null;
}

export function toAnchor(state: EditorState, pos: number): string | null {
  const b = binding(state);
  if (!b) return null;
  const rel = absolutePositionToRelativePosition(pos, b.type, b.mapping as never);
  return toBase64(Y.encodeRelativePosition(rel));
}

export function fromAnchor(state: EditorState, anchor: string): number | null {
  const b = binding(state);
  if (!b) return null;
  try {
    const rel = Y.decodeRelativePosition(fromBase64(anchor));
    return relativePositionToAbsolutePosition(b.doc, b.type, rel, b.mapping as never);
  } catch {
    return null;
  }
}

/** Resolves a relative position stored as JSON in awareness (the collaboration caret format). */
export function fromRelativeJson(state: EditorState, json: unknown): number | null {
  const b = binding(state);
  if (!b || !json) return null;
  try {
    return relativePositionToAbsolutePosition(b.doc, b.type, Y.createRelativePositionFromJSON(json), b.mapping as never);
  } catch {
    return null;
  }
}
