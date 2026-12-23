import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { Link, useParams } from 'react-router';
import * as Y from 'yjs';
import { attachmentUrlSchema, fromBase64, publicPageSchema } from '@conote/shared';
import { PaperFrame } from '../components/PaperFrame';
import { Editor } from '../editor/Editor';
import { api } from '../lib/api';
import { NotFoundStandalone } from './NotFound';

/** Read-only page behind a public link: no login, no comments, no names or cursors. */
export function PublicPageRoute() {
  const { token = '' } = useParams();
  const page = useQuery({ queryKey: ['public', token], queryFn: () => api(`/public/${token}`, { schema: publicPageSchema }), retry: false });
  const doc = useMemo(() => {
    if (!page.data) return null;
    const d = new Y.Doc();
    Y.applyUpdate(d, fromBase64(page.data.state));
    return d;
  }, [page.data]);
  const resolve = useMemo(
    () => async (id: string) => (await api(`/public/${token}/attachments/${id}`, { schema: attachmentUrlSchema })).url,
    [token],
  );
  if (page.error) return <NotFoundStandalone />;
  return (
    <div className="h-full overflow-y-auto">
      <header className="no-print flex items-center justify-between px-4 py-3 sm:px-8">
        <Link to="/" className="font-hand text-2xl text-accent">CoNote</Link>
        <span className="chip">Read only</span>
      </header>
      <main className="print-area mx-auto w-full max-w-[860px] px-2 pb-10 sm:px-6">
        {page.data && doc ? (
          <>
            <h1 className="no-print mb-4 px-2 font-serif text-2xl font-semibold">{page.data.title || 'Untitled page'}</h1>
            <PaperFrame subject={page.data.subject} date={page.data.pageDate ?? ''} paperStyle={page.data.paperStyle} font={page.data.font} readOnly>
              <Editor doc={doc} provider={null} user={{ name: '', color: '' }} editable={false} canComment={false} resolveAttachment={resolve} />
            </PaperFrame>
          </>
        ) : (
          <div className="paper-frame animate-pulse"><div className="paper h-[600px]" data-paper="grid" /></div>
        )}
      </main>
    </div>
  );
}
