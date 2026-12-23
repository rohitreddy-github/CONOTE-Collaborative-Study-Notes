import { describe, expect, it } from 'vitest';
import type { PmNode } from '@conote/shared';
import { toMarkdown } from './markdown';

const t = (text: string, marks?: string[]): PmNode => ({ type: 'text', text, marks: marks?.map((type) => ({ type })) });
const p = (...content: PmNode[]): PmNode => ({ type: 'paragraph', content });

describe('toMarkdown', () => {
  it('exports headings, marks, lists and the page header', () => {
    const doc: PmNode = {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [t('Raft')] },
        p(t('Leaders send '), t('heartbeats', ['bold']), t(' and '), t('logs', ['italic'])),
        { type: 'bulletList', content: [{ type: 'listItem', content: [p(t('one'))] }, { type: 'listItem', content: [p(t('two'))] }] },
        { type: 'orderedList', attrs: { start: 1 }, content: [{ type: 'listItem', content: [p(t('first'))] }] },
      ],
    };
    expect(toMarkdown(doc, { title: 'Notes', subject: 'DS', date: '23 Dec 2026' })).toBe(
      '# Notes\n\n**Subject:** DS  \n**Date:** 23 Dec 2026\n\n## Raft\n\nLeaders send **heartbeats** and *logs*\n\n- one\n- two\n\n1. first\n',
    );
  });

  it('keeps math as $…$, images as links and checklists as boxes', () => {
    const doc: PmNode = {
      type: 'doc',
      content: [
        p(t('Energy '), { type: 'inlineMath', attrs: { latex: 'E=mc^2' } }),
        { type: 'blockMath', attrs: { latex: '\\sum_i x_i' } },
        { type: 'image', attrs: { src: 'https://x/y.png', alt: 'diagram' } },
        {
          type: 'taskList',
          content: [
            { type: 'taskItem', attrs: { checked: true }, content: [p(t('done'))] },
            { type: 'taskItem', attrs: { checked: false }, content: [p(t('todo'))] },
          ],
        },
        { type: 'codeBlock', attrs: { language: 'ts' }, content: [t('const x = 1;')] },
      ],
    };
    const md = toMarkdown(doc);
    expect(md).toContain('Energy $E=mc^2$');
    expect(md).toContain('$$\n\\sum_i x_i\n$$');
    expect(md).toContain('[diagram](https://x/y.png)');
    expect(md).toContain('- [x] done\n- [ ] todo');
    expect(md).toContain('```ts\nconst x = 1;\n```');
  });

  it('exports tables', () => {
    const cell = (s: string): PmNode => ({ type: 'tableCell', content: [p(t(s))] });
    const doc: PmNode = {
      type: 'doc',
      content: [{ type: 'table', content: [{ type: 'tableRow', content: [cell('Cues'), cell('Notes')] }, { type: 'tableRow', content: [cell('a|b'), cell('c')] }] }],
    };
    expect(toMarkdown(doc)).toBe('| Cues | Notes |\n| --- | --- |\n| a\\|b | c |\n');
  });
});
