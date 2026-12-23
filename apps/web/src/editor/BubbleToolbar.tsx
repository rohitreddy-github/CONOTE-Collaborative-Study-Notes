import {
  IconBold,
  IconCards,
  IconHighlight,
  IconItalic,
  IconLink,
  IconMessagePlus,
  IconStrikethrough,
  IconUnderline,
} from '@tabler/icons-react';
import type { Editor } from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
import clsx from 'clsx';
import { useState, type ReactNode } from 'react';
import { HIGHLIGHT_COLORS, type HighlightColor } from '@conote/shared';

function Btn({ label, active, onClick, children }: { label: string; active?: boolean; onClick(): void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={clsx('inline-flex h-8 w-8 items-center justify-center rounded-md hover:bg-panel-2', active ? 'text-accent' : 'text-text')}
    >
      {children}
    </button>
  );
}

/** Formatting toolbar that appears when text is selected. */
export function BubbleToolbar({
  editor,
  canEdit,
  canComment,
  onComment,
  onFlashcard,
}: {
  editor: Editor;
  canEdit: boolean;
  canComment: boolean;
  onComment(): void;
  onFlashcard(): void;
}) {
  const [colors, setColors] = useState(false);
  return (
    <BubbleMenu
      editor={editor}
      shouldShow={({ state }) => !state.selection.empty && state.selection.from !== state.selection.to && (canEdit || canComment)}
      className="no-print flex items-center gap-0.5 rounded-lg border border-hairline bg-panel p-1 font-ui shadow-xl"
      data-testid="bubble-menu"
    >
      {canEdit && (
        <>
          <Btn label="Bold" active={editor.isActive('bold')} onClick={() => editor.chain().focus().toggleBold().run()}><IconBold size={16} /></Btn>
          <Btn label="Italic" active={editor.isActive('italic')} onClick={() => editor.chain().focus().toggleItalic().run()}><IconItalic size={16} /></Btn>
          <Btn label="Underline" active={editor.isActive('underline')} onClick={() => editor.chain().focus().toggleUnderline().run()}><IconUnderline size={16} /></Btn>
          <Btn label="Strikethrough" active={editor.isActive('strike')} onClick={() => editor.chain().focus().toggleStrike().run()}><IconStrikethrough size={16} /></Btn>
          <div className="relative">
            <Btn label="Highlight" active={editor.isActive('highlight')} onClick={() => setColors(!colors)}><IconHighlight size={16} /></Btn>
            {colors && (
              <div className="absolute left-0 top-9 flex gap-1 rounded-md border border-hairline bg-panel p-1 shadow-lg">
                {(Object.keys(HIGHLIGHT_COLORS) as HighlightColor[]).map((c) => (
                  <button
                    type="button"
                    key={c}
                    aria-label={`Highlight ${c}`}
                    className="h-6 w-6 rounded border border-hairline"
                    style={{ background: `var(--hl-${c})` }}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      editor.chain().focus().toggleHighlight({ color: `var(--hl-${c})` }).run();
                      setColors(false);
                    }}
                  />
                ))}
                <button
                  type="button"
                  className="h-6 rounded border border-hairline px-1 text-xs text-text-2"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => (editor.chain().focus().unsetHighlight().run(), setColors(false))}
                >
                  None
                </button>
              </div>
            )}
          </div>
          <Btn
            label="Link"
            active={editor.isActive('link')}
            onClick={() => {
              const prev = editor.getAttributes('link').href as string | undefined;
              const href = prompt('Link URL', prev ?? 'https://');
              if (href === null) return;
              if (!href) editor.chain().focus().unsetLink().run();
              else if (/^(https?:|mailto:)/i.test(href)) editor.chain().focus().setLink({ href }).run();
            }}
          >
            <IconLink size={16} />
          </Btn>
          <span className="mx-0.5 h-5 w-px bg-hairline" aria-hidden="true" />
        </>
      )}
      {canComment && <Btn label="Comment" onClick={onComment}><IconMessagePlus size={16} /></Btn>}
      {canEdit && <Btn label="Make flashcard" onClick={onFlashcard}><IconCards size={16} /></Btn>}
    </BubbleMenu>
  );
}
