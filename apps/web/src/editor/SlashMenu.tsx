import { Extension, type Editor, type Range } from '@tiptap/core';
import { ReactRenderer } from '@tiptap/react';
import Suggestion from '@tiptap/suggestion';
import clsx from 'clsx';
import { forwardRef, useEffect, useImperativeHandle, useState } from 'react';

export interface SlashItem {
  title: string;
  hint: string;
  keywords: string;
  run(editor: Editor, range: Range): void;
}

export function slashItems(opts: { pickImage(): void }): SlashItem[] {
  const chain = (e: Editor, r: Range) => e.chain().focus().deleteRange(r);
  return [
    { title: 'Text', hint: 'Plain paragraph', keywords: 'paragraph p', run: (e, r) => chain(e, r).setParagraph().run() },
    { title: 'Heading 1', hint: 'Big section title', keywords: 'h1 title', run: (e, r) => chain(e, r).setHeading({ level: 1 }).run() },
    { title: 'Heading 2', hint: 'Medium heading', keywords: 'h2 subtitle', run: (e, r) => chain(e, r).setHeading({ level: 2 }).run() },
    { title: 'Heading 3', hint: 'Small heading', keywords: 'h3', run: (e, r) => chain(e, r).setHeading({ level: 3 }).run() },
    { title: 'Bullet list', hint: '• item', keywords: 'ul unordered', run: (e, r) => chain(e, r).toggleBulletList().run() },
    { title: 'Numbered list', hint: '1. item', keywords: 'ol ordered', run: (e, r) => chain(e, r).toggleOrderedList().run() },
    { title: 'Checklist', hint: '[ ] to-do', keywords: 'todo task check', run: (e, r) => chain(e, r).toggleTaskList().run() },
    { title: 'Quote', hint: 'Indented quote', keywords: 'blockquote', run: (e, r) => chain(e, r).toggleBlockquote().run() },
    { title: 'Divider', hint: 'Horizontal line', keywords: 'hr rule line', run: (e, r) => chain(e, r).setHorizontalRule().run() },
    { title: 'Code block', hint: 'With syntax highlighting', keywords: 'code pre', run: (e, r) => chain(e, r).toggleCodeBlock().run() },
    {
      title: 'Math (inline)',
      hint: 'KaTeX formula, or type $x^2$',
      keywords: 'math latex formula katex',
      run: (e, r) => {
        const latex = prompt('LaTeX formula', 'x^2');
        if (latex) chain(e, r).insertInlineMath({ latex }).run();
      },
    },
    {
      title: 'Math (block)',
      hint: 'Centred formula',
      keywords: 'math latex equation',
      run: (e, r) => {
        const latex = prompt('LaTeX formula', '\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}');
        if (latex) chain(e, r).insertBlockMath({ latex }).run();
      },
    },
    {
      title: 'Table',
      hint: '3 × 3 table',
      keywords: 'table grid',
      run: (e, r) => chain(e, r).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
    },
    {
      title: 'Image',
      hint: 'Upload (max 5 MB)',
      keywords: 'image picture photo upload',
      run: (e, r) => {
        chain(e, r).run();
        opts.pickImage();
      },
    },
  ];
}

interface ListHandle {
  onKeyDown(e: KeyboardEvent): boolean;
}

const SlashList = forwardRef<ListHandle, { items: SlashItem[]; command(item: SlashItem): void }>(function SlashList({ items, command }, ref) {
  const [index, setIndex] = useState(0);
  useEffect(() => setIndex(0), [items]);
  useImperativeHandle(ref, () => ({
    onKeyDown(e) {
      if (e.key === 'ArrowDown') return setIndex((i) => (i + 1) % Math.max(1, items.length)), true;
      if (e.key === 'ArrowUp') return setIndex((i) => (i - 1 + items.length) % Math.max(1, items.length)), true;
      if (e.key === 'Enter') {
        const item = items[index];
        if (item) command(item);
        return true;
      }
      return false;
    },
  }));
  if (!items.length) return null;
  return (
    <div className="menu max-h-72 w-64 overflow-y-auto font-ui" role="listbox" aria-label="Insert block" data-testid="slash-menu">
      {items.map((item, i) => (
        <button
          type="button"
          key={item.title}
          role="option"
          aria-selected={i === index}
          className={clsx('menu-item flex-col items-start gap-0', i === index && 'bg-panel-2')}
          onMouseEnter={() => setIndex(i)}
          onMouseDown={(e) => {
            e.preventDefault();
            command(item);
          }}
        >
          <span className="text-sm">{item.title}</span>
          <span className="text-xs text-text-2">{item.hint}</span>
        </button>
      ))}
    </div>
  );
});

/** Typing "/" opens the block menu (built on @tiptap/suggestion). */
export const SlashCommand = Extension.create<{ getItems(): SlashItem[] }>({
  name: 'slashCommand',
  addOptions() {
    return { getItems: () => [] };
  },
  addProseMirrorPlugins() {
    const getItems = this.options.getItems;
    return [
      Suggestion<SlashItem>({
        editor: this.editor,
        char: '/',
        startOfLine: false,
        allowSpaces: false,
        items: ({ query }) => {
          const q = query.toLowerCase();
          return getItems().filter((i) => `${i.title} ${i.keywords}`.toLowerCase().includes(q)).slice(0, 14);
        },
        command: ({ editor, range, props }) => props.run(editor, range),
        render: () => {
          let renderer: ReactRenderer<ListHandle> | null = null;
          let el: HTMLDivElement | null = null;
          const place = (rect: DOMRect | null | undefined) => {
            if (!el || !rect) return;
            const below = rect.bottom + 6;
            const fitsBelow = below + 290 < window.innerHeight;
            el.style.left = `${Math.min(rect.left, window.innerWidth - 270)}px`;
            el.style.top = fitsBelow ? `${below}px` : `${Math.max(8, rect.top - 296)}px`;
          };
          return {
            onStart: (props) => {
              renderer = new ReactRenderer(SlashList, { props, editor: props.editor });
              el = document.createElement('div');
              el.style.position = 'fixed';
              el.style.zIndex = '60';
              el.appendChild(renderer.element);
              document.body.appendChild(el);
              place(props.clientRect?.());
            },
            onUpdate: (props) => {
              renderer?.updateProps(props);
              place(props.clientRect?.());
            },
            onKeyDown: ({ event }) => {
              if (event.key === 'Escape') {
                el?.remove();
                return true;
              }
              return renderer?.ref?.onKeyDown(event) ?? false;
            },
            onExit: () => {
              el?.remove();
              renderer?.destroy();
              el = null;
              renderer = null;
            },
          };
        },
      }),
    ];
  },
});
