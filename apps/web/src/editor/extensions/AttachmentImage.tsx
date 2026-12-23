import Image from '@tiptap/extension-image';
import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react';
import { useEffect, useState } from 'react';

export type AttachmentResolver = (attachmentId: string) => Promise<string>;

interface Options {
  resolve: AttachmentResolver;
}

/**
 * Images uploaded to storage are referenced by attachment id, not by URL: signed URLs expire after an
 * hour, so the node view asks the API for a fresh one whenever the image is shown.
 */
export const AttachmentImage = Image.extend({
  addOptions() {
    // `resolve` is set by Editor.tsx through configure(); the node view reads it back.
    return { ...this.parent!(), resolve: (async () => '') as AttachmentResolver } as ReturnType<NonNullable<typeof this.parent>>;
  },
  addAttributes() {
    return {
      ...this.parent?.(),
      attachmentId: { default: null },
    };
  },
  addNodeView() {
    return ReactNodeViewRenderer(ImageView);
  },
});

function ImageView({ node, extension, selected }: ReactNodeViewProps) {
  const attachmentId = node.attrs.attachmentId as string | null;
  const src = node.attrs.src as string | null;
  const [url, setUrl] = useState<string | null>(attachmentId ? null : src);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!attachmentId) return;
    let cancelled = false;
    (extension.options as Options)
      .resolve(attachmentId)
      .then((u) => !cancelled && setUrl(u))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [attachmentId, extension.options]);
  return (
    <NodeViewWrapper as="div" data-drag-handle="">
      {url ? (
        <img src={url} alt={(node.attrs.alt as string) ?? ''} className={selected ? 'ProseMirror-selectednode' : undefined} draggable={false} />
      ) : (
        <div className="my-3 flex h-24 items-center justify-center rounded border border-dashed text-sm opacity-60" style={{ borderColor: 'var(--grid-dot)' }}>
          {failed ? 'Image unavailable offline' : 'Loading image…'}
        </div>
      )}
    </NodeViewWrapper>
  );
}
