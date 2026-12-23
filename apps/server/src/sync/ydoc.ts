import * as Y from 'yjs';
import { Y_CONTENT_FIELD, Y_META_MAP, type PmNode } from '@conote/shared';

/**
 * Helpers that build and read page documents in the same shape the Tiptap Collaboration extension
 * (y-prosemirror binding) uses: each block node is a Y.XmlElement named after the node type, with its
 * attrs as XML attributes; each run of text is a Y.XmlText whose formatting attributes are the marks.
 */

export interface PageMeta {
  title?: string;
  subject?: string;
  /** YYYY-MM-DD or empty string. */
  pageDate?: string;
}

function textToDelta(nodes: PmNode[]): { insert: string; attributes?: Record<string, unknown> }[] {
  return nodes.map((node) => {
    const attributes: Record<string, unknown> = {};
    for (const mark of node.marks ?? []) attributes[mark.type] = mark.attrs ?? {};
    return Object.keys(attributes).length
      ? { insert: node.text ?? '', attributes }
      : { insert: node.text ?? '' };
  });
}

function pmNodeToY(node: PmNode): Y.XmlElement {
  const el = new Y.XmlElement(node.type);
  for (const [key, value] of Object.entries(node.attrs ?? {})) {
    if (value !== null && value !== undefined) el.setAttribute(key, value as string);
  }
  const children: (Y.XmlElement | Y.XmlText)[] = [];
  let textRun: PmNode[] = [];
  const flushText = () => {
    if (!textRun.length) return;
    const t = new Y.XmlText();
    t.applyDelta(textToDelta(textRun));
    children.push(t);
    textRun = [];
  };
  for (const child of node.content ?? []) {
    if (child.type === 'text') textRun.push(child);
    else {
      flushText();
      children.push(pmNodeToY(child));
    }
  }
  flushText();
  if (children.length) el.insert(0, children);
  return el;
}

/** Appends ProseMirror JSON blocks to a Yjs XML fragment. */
export function appendPmNodes(fragment: Y.XmlFragment, nodes: PmNode[]): void {
  fragment.insert(fragment.length, nodes.map(pmNodeToY));
}

export function setMeta(doc: Y.Doc, meta: PageMeta): void {
  const map = doc.getMap<string>(Y_META_MAP);
  doc.transact(() => {
    if (meta.title !== undefined) map.set('title', meta.title);
    if (meta.subject !== undefined) map.set('subject', meta.subject);
    if (meta.pageDate !== undefined) map.set('pageDate', meta.pageDate);
  });
}

export function readMeta(doc: Y.Doc): PageMeta {
  const map = doc.getMap<string>(Y_META_MAP);
  return { title: map.get('title'), subject: map.get('subject'), pageDate: map.get('pageDate') };
}

/** Builds the initial Yjs state for a new page. */
export function createPageState(meta: PageMeta, content: PmNode[]): Uint8Array {
  const doc = new Y.Doc();
  doc.transact(() => {
    setMeta(doc, meta);
    appendPmNodes(doc.getXmlFragment(Y_CONTENT_FIELD), content);
  });
  const state = Y.encodeStateAsUpdate(doc);
  doc.destroy();
  return state;
}

export function docFromState(state: Uint8Array | null | undefined): Y.Doc {
  const doc = new Y.Doc();
  if (state && state.length) Y.applyUpdate(doc, state);
  return doc;
}
