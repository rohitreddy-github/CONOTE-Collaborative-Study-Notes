import * as Y from 'yjs';
import { LIMITS, Y_CONTENT_FIELD } from '@conote/shared';

/**
 * Textblocks: each one ends with a newline in the extracted text. Containers (lists, quotes, tables)
 * are not listed because their children are already textblocks.
 */
const BLOCKS = new Set(['paragraph', 'heading', 'codeBlock', 'blockMath', 'horizontalRule']);

function walk(node: Y.XmlElement | Y.XmlText | Y.XmlHook, out: string[]): void {
  if (node instanceof Y.XmlText) {
    // toDelta keeps the characters plus their formatting; we only need the characters.
    for (const op of node.toDelta() as { insert?: unknown }[]) {
      if (typeof op.insert === 'string') out.push(op.insert);
    }
    return;
  }
  if (!(node instanceof Y.XmlElement)) return;
  const name = node.nodeName;
  if (name === 'inlineMath' || name === 'blockMath') {
    const latex = node.getAttribute('latex');
    if (typeof latex === 'string') out.push(name === 'inlineMath' ? `$${latex}$` : latex);
  }
  if (name === 'hardBreak') out.push('\n');
  for (const child of node.toArray()) walk(child, out);
  if (BLOCKS.has(name)) out.push('\n');
}

/** Extracts plain text (one line per block) from a page's Yjs document. */
export function extractText(doc: Y.Doc): string {
  const out: string[] = [];
  for (const node of doc.getXmlFragment(Y_CONTENT_FIELD).toArray()) walk(node, out);
  return out
    .join('')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function previewOf(text: string): string {
  return text.slice(0, LIMITS.previewChars);
}

export function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}
