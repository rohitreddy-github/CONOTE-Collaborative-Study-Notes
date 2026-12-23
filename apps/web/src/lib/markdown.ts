import type { PmMark, PmNode } from '@conote/shared';

/**
 * Converts the editor's ProseMirror JSON into Markdown for "Export Markdown".
 * Math stays as $…$ / $$…$$, images become links, checklists become - [ ] / - [x].
 */

function wrapMarks(text: string, marks: PmMark[] = []): string {
  let out = text;
  const has = (t: string) => marks.some((m) => m.type === t);
  if (has('code')) return '`' + out + '`';
  if (has('bold')) out = `**${out}**`;
  if (has('italic')) out = `*${out}*`;
  if (has('strike')) out = `~~${out}~~`;
  if (has('highlight')) out = `==${out}==`;
  const link = marks.find((m) => m.type === 'link');
  if (link) out = `[${out}](${String(link.attrs?.href ?? '')})`;
  return out;
}

function inline(nodes: PmNode[] = []): string {
  return nodes
    .map((n) => {
      if (n.type === 'text') return wrapMarks(n.text ?? '', n.marks);
      if (n.type === 'hardBreak') return '  \n';
      if (n.type === 'inlineMath') return `$${String(n.attrs?.latex ?? '')}$`;
      if (n.type === 'image') return imageLink(n);
      return inline(n.content);
    })
    .join('');
}

function imageLink(n: PmNode): string {
  const alt = String(n.attrs?.alt ?? 'image');
  const src = String(n.attrs?.src ?? (n.attrs?.attachmentId ? `attachment:${String(n.attrs.attachmentId)}` : ''));
  return `[${alt}](${src})`;
}

function indent(text: string, prefix: string): string {
  return text
    .split('\n')
    .map((line, i) => (i === 0 ? line : line ? ' '.repeat(prefix.length) + line : line))
    .join('\n');
}

function list(node: PmNode, ordered: boolean): string {
  const start = Number(node.attrs?.start ?? 1);
  return (node.content ?? [])
    .map((item, i) => {
      const prefix = ordered ? `${start + i}. ` : node.type === 'taskList' ? '- ' : '- ';
      const box = node.type === 'taskList' ? (item.attrs?.checked ? '[x] ' : '[ ] ') : '';
      return prefix + box + indent(blocks(item.content).trim(), prefix + box);
    })
    .join('\n');
}

function table(node: PmNode): string {
  const rows = (node.content ?? []).map((row) =>
    (row.content ?? []).map((cell) => blocks(cell.content).trim().replace(/\n+/g, ' ').replace(/\|/g, '\\|')),
  );
  if (!rows.length) return '';
  const width = Math.max(...rows.map((r) => r.length));
  const pad = (r: string[]) => [...r, ...Array<string>(width - r.length).fill('')];
  const [head, ...body] = rows.map(pad);
  return [`| ${head!.join(' | ')} |`, `| ${Array(width).fill('---').join(' | ')} |`, ...body.map((r) => `| ${r.join(' | ')} |`)].join('\n');
}

function block(node: PmNode): string {
  switch (node.type) {
    case 'heading':
      return `${'#'.repeat(Number(node.attrs?.level ?? 1))} ${inline(node.content)}`;
    case 'paragraph':
      return inline(node.content);
    case 'bulletList':
      return list(node, false);
    case 'orderedList':
      return list(node, true);
    case 'taskList':
      return list(node, false);
    case 'blockquote':
      return blocks(node.content)
        .trim()
        .split('\n')
        .map((l) => `> ${l}`)
        .join('\n');
    case 'codeBlock':
      return '```' + String(node.attrs?.language ?? '') + '\n' + inline(node.content) + '\n```';
    case 'horizontalRule':
      return '---';
    case 'blockMath':
      return `$$\n${String(node.attrs?.latex ?? '')}\n$$`;
    case 'image':
      return imageLink(node);
    case 'table':
      return table(node);
    default:
      return blocks(node.content);
  }
}

function blocks(nodes: PmNode[] = []): string {
  return nodes.map(block).join('\n\n');
}

export function toMarkdown(doc: PmNode, meta: { title?: string; subject?: string; date?: string } = {}): string {
  const header: string[] = [];
  if (meta.title) header.push(`# ${meta.title}`);
  const details = [meta.subject && `**Subject:** ${meta.subject}`, meta.date && `**Date:** ${meta.date}`].filter(Boolean);
  if (details.length) header.push(details.join('  \n'));
  const body = blocks(doc.content).replace(/\n{3,}/g, '\n\n').trim();
  return [...header, body].filter(Boolean).join('\n\n') + '\n';
}
