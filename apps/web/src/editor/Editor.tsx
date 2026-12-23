import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCaret from '@tiptap/extension-collaboration-caret';
import Highlight from '@tiptap/extension-highlight';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import Mathematics from '@tiptap/extension-mathematics';
import { TableKit } from '@tiptap/extension-table';
import { Placeholder } from '@tiptap/extensions';
import { EditorContent, useEditor, type Editor as TiptapEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import bash from 'highlight.js/lib/languages/bash';
import c from 'highlight.js/lib/languages/c';
import cpp from 'highlight.js/lib/languages/cpp';
import css from 'highlight.js/lib/languages/css';
import java from 'highlight.js/lib/languages/java';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import python from 'highlight.js/lib/languages/python';
import sql from 'highlight.js/lib/languages/sql';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import { createLowlight } from 'lowlight';
import { useEffect, useRef } from 'react';
import type * as Y from 'yjs';
import { LIMITS, Y_CONTENT_FIELD } from '@conote/shared';
import type { SyncProvider } from '../sync/SyncProvider';
import { BubbleToolbar } from './BubbleToolbar';
import { AttachmentImage, type AttachmentResolver } from './extensions/AttachmentImage';
import { CommentAnchors, refreshAnchors, type AnchoredThread } from './extensions/CommentAnchors';
import { InlineMathShortcut } from './extensions/InlineMathShortcut';
import { SlashCommand, slashItems } from './SlashMenu';

// A short list of languages students use most; the full set would add ~0.5 MB to the editor.
const lowlight = createLowlight({ bash, c, cpp, css, java, javascript, json, python, sql, typescript, xml });

export interface EditorProps {
  doc: Y.Doc;
  provider: SyncProvider | null;
  user: { name: string; color: string };
  editable: boolean;
  canComment: boolean;
  threads?: AnchoredThread[];
  activeThreadId?: string | null;
  resolveAttachment: AttachmentResolver;
  uploadImage?(file: File): Promise<string>;
  onReady?(editor: TiptapEditor): void;
  onComment?(): void;
  onFlashcard?(): void;
  onThreadClick?(id: string): void;
  onWordCount?(words: number): void;
}

export function Editor(props: EditorProps) {
  // Callbacks and thread data read through a ref so the editor is created only once per doc.
  const live = useRef(props);
  live.current = props;
  const fileInput = useRef<HTMLInputElement>(null);

  const insertFile = async (editor: TiptapEditor, file: File, pos?: number) => {
    const upload = live.current.uploadImage;
    if (!upload || !file.type.startsWith('image/')) return;
    if (file.size > LIMITS.uploadMaxBytes) return alert('Images can be at most 5 MB.');
    try {
      const attachmentId = await upload(file);
      const node = { type: 'image', attrs: { attachmentId, alt: file.name } };
      if (pos !== undefined) editor.chain().insertContentAt(pos, node).run();
      else editor.chain().focus().insertContent(node).run();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Upload failed');
    }
  };

  const editor = useEditor(
    {
      editable: props.editable,
      extensions: [
        StarterKit.configure({
          undoRedo: false, // Yjs has its own undo manager (per user) via the Collaboration extension
          codeBlock: false,
          heading: { levels: [1, 2, 3] },
          link: { openOnClick: false, autolink: true, protocols: ['http', 'https', 'mailto'] },
        }),
        Collaboration.configure({ document: props.doc, field: Y_CONTENT_FIELD }),
        ...(props.provider
          ? [
              CollaborationCaret.configure({
                provider: props.provider,
                user: props.user,
                render: (user: Record<string, string>) => {
                  const caret = document.createElement('span');
                  caret.className = 'collaboration-carets__caret';
                  caret.style.borderColor = user.color ?? 'var(--accent)';
                  const label = document.createElement('span');
                  label.className = 'collaboration-carets__label';
                  label.style.backgroundColor = user.color ?? 'var(--accent)';
                  label.textContent = user.name ?? '';
                  caret.append(label);
                  return caret;
                },
                // Selection = 20% tint of the user's colour.
                selectionRender: (user: Record<string, string>) => ({
                  nodeName: 'span',
                  class: 'collaboration-carets__selection',
                  style: `background-color: ${user.color}33`,
                  'data-user': user.name ?? '',
                }),
              }),
            ]
          : []),
        Placeholder.configure({ placeholder: ({ pos }) => (pos === 0 ? 'Start writing, or type “/” for blocks…' : '') }),
        TaskList,
        TaskItem.configure({ nested: true }),
        Highlight.configure({ multicolor: true }),
        CodeBlockLowlight.configure({ lowlight, defaultLanguage: 'plaintext' }),
        Mathematics.configure({
          katexOptions: { throwOnError: false },
          inlineOptions: {
            onClick: (node, pos) => {
              if (!live.current.editable) return;
              const latex = prompt('Edit formula', node.attrs.latex as string);
              if (latex !== null) editor?.chain().setNodeSelection(pos).updateInlineMath({ latex }).focus().run();
            },
          },
          blockOptions: {
            onClick: (node, pos) => {
              if (!live.current.editable) return;
              const latex = prompt('Edit formula', node.attrs.latex as string);
              if (latex !== null) editor?.chain().setNodeSelection(pos).updateBlockMath({ latex }).focus().run();
            },
          },
        }),
        InlineMathShortcut,
        AttachmentImage.configure({ resolve: (id: string) => live.current.resolveAttachment(id) } as never),
        TableKit.configure({ table: { resizable: false } }),
        SlashCommand.configure({ getItems: () => slashItems({ pickImage: () => fileInput.current?.click() }) }),
        CommentAnchors.configure({
          getThreads: () => live.current.threads ?? [],
          getActiveId: () => live.current.activeThreadId ?? null,
          onClickThread: (id) => live.current.onThreadClick?.(id),
        }),
      ],
      editorProps: {
        attributes: { 'aria-label': 'Page content', 'data-testid': 'editor', spellcheck: 'true' },
        handlePaste: (_view, event) => {
          const file = [...(event.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'));
          if (!file || !editor) return false;
          void insertFile(editor, file);
          return true;
        },
        handleDrop: (view, event) => {
          const file = [...(event.dataTransfer?.files ?? [])].find((f) => f.type.startsWith('image/'));
          if (!file || !editor) return false;
          const pos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
          void insertFile(editor, file, pos);
          return true;
        },
        handleKeyDown: (_view, event) => {
          const mod = event.ctrlKey || event.metaKey;
          if (mod && event.altKey && event.key.toLowerCase() === 'm') {
            event.preventDefault();
            live.current.onComment?.();
            return true;
          }
          if (mod && event.shiftKey && event.key.toLowerCase() === 'f') {
            event.preventDefault();
            live.current.onFlashcard?.();
            return true;
          }
          return false;
        },
      },
      onUpdate: ({ editor: e }) => live.current.onWordCount?.(countWords(e.getText())),
      onCreate: ({ editor: e }) => {
        live.current.onWordCount?.(countWords(e.getText()));
        live.current.onReady?.(e);
      },
    },
    [props.doc, props.provider],
  );

  useEffect(() => {
    if (editor && editor.isEditable !== props.editable) editor.setEditable(props.editable);
  }, [editor, props.editable]);

  // Recompute comment highlights when the thread list or the active thread changes.
  useEffect(() => {
    if (editor && !editor.isDestroyed) refreshAnchors(editor.view as never);
  }, [editor, props.threads, props.activeThreadId]);

  if (!editor) return null;
  return (
    <>
      <EditorContent editor={editor} className="paper-text" />
      <BubbleToolbar
        editor={editor}
        canEdit={props.editable}
        canComment={props.canComment}
        onComment={() => live.current.onComment?.()}
        onFlashcard={() => live.current.onFlashcard?.()}
      />
      <input
        ref={fileInput}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp"
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void insertFile(editor, file);
          e.target.value = '';
        }}
      />
    </>
  );
}

export function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}
