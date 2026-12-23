import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { templateContent } from '@conote/shared';
import { appendPmNodes, createPageState, docFromState } from './ydoc';
import { extractText, previewOf, wordCount } from './textExtract';

describe('extractText', () => {
  it('extracts one line per block from a Yjs page document', () => {
    const doc = new Y.Doc();
    appendPmNodes(doc.getXmlFragment('content'), [
      { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Raft' }] },
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Leaders send ' },
          { type: 'text', text: 'heartbeats', marks: [{ type: 'bold' }] },
          { type: 'text', text: '.' },
        ],
      },
      {
        type: 'bulletList',
        content: [
          { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'term' }] }] },
          { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'log' }] }] },
        ],
      },
    ]);
    const text = extractText(doc);
    expect(text.startsWith('Raft\nLeaders send heartbeats.\n')).toBe(true);
    expect(text).toContain('term');
    expect(text).toContain('log');
  });

  it('includes inline math as $latex$', () => {
    const doc = new Y.Doc();
    appendPmNodes(doc.getXmlFragment('content'), [
      {
        type: 'paragraph',
        content: [{ type: 'text', text: 'Energy ' }, { type: 'inlineMath', attrs: { latex: 'E=mc^2' } }],
      },
    ]);
    expect(extractText(doc)).toBe('Energy $E=mc^2$');
  });

  it('works on template states and on an empty document', () => {
    const doc = docFromState(createPageState({ title: 'x' }, templateContent('lecture')));
    expect(extractText(doc)).toContain('Key points');
    expect(extractText(new Y.Doc())).toBe('');
  });

  it('builds previews and word counts', () => {
    expect(previewOf('a'.repeat(500))).toHaveLength(300);
    expect(wordCount('  one two\nthree ')).toBe(3);
    expect(wordCount('')).toBe(0);
  });
});
