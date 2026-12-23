import type { PageTemplate } from './constants';

/** A minimal ProseMirror JSON node (what Tiptap's editor.getJSON() returns). */
export interface PmMark {
  type: string;
  attrs?: Record<string, unknown>;
}
export interface PmNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: PmNode[];
  text?: string;
  marks?: PmMark[];
}

const text = (value: string): PmNode => ({ type: 'text', text: value });
const p = (value?: string): PmNode =>
  value ? { type: 'paragraph', content: [text(value)] } : { type: 'paragraph' };
const h = (level: 1 | 2 | 3, value: string): PmNode => ({
  type: 'heading',
  attrs: { level },
  content: [text(value)],
});
const task = (value: string): PmNode => ({
  type: 'taskItem',
  attrs: { checked: false },
  content: [p(value)],
});
const cell = (type: 'tableCell' | 'tableHeader', content: PmNode[], colspan = 1): PmNode => ({
  type,
  attrs: { colspan, rowspan: 1, colwidth: null },
  content,
});

export const TEMPLATE_TITLES: Record<PageTemplate, string> = {
  blank: 'Untitled page',
  lecture: 'Lecture notes',
  cornell: 'Cornell notes',
  lab: 'Lab record',
  todo: 'To-do',
};

/** Starting content for each page template, as ProseMirror JSON. */
export function templateContent(template: PageTemplate): PmNode[] {
  switch (template) {
    case 'blank':
      return [p()];
    case 'lecture':
      return [h(2, 'Topic'), p(), h(2, 'Key points'), p(), h(2, 'Questions'), p(), h(2, 'Summary'), p()];
    case 'cornell':
      return [
        {
          type: 'table',
          content: [
            { type: 'tableRow', content: [cell('tableHeader', [p('Cues')]), cell('tableHeader', [p('Notes')])] },
            { type: 'tableRow', content: [cell('tableCell', [p()]), cell('tableCell', [p()])] },
            { type: 'tableRow', content: [cell('tableHeader', [p('Summary')], 2)] },
            { type: 'tableRow', content: [cell('tableCell', [p()], 2)] },
          ],
        },
        p(),
      ];
    case 'lab':
      return [
        h(2, 'Aim'),
        p(),
        h(2, 'Apparatus'),
        { type: 'bulletList', content: [{ type: 'listItem', content: [p()] }] },
        h(2, 'Procedure'),
        { type: 'orderedList', attrs: { start: 1 }, content: [{ type: 'listItem', content: [p()] }] },
        h(2, 'Observations'),
        p(),
        h(2, 'Result'),
        p(),
      ];
    case 'todo':
      return [{ type: 'taskList', content: [task(''), task(''), task('')] }];
  }
}
