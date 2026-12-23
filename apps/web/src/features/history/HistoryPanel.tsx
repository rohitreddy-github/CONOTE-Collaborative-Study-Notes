import { IconX } from '@tabler/icons-react';
import { useEffect, useMemo, useState } from 'react';
import * as Y from 'yjs';
import { fromBase64, versionStateSchema, type NoteFont, type PaperStyle, type Version } from '@conote/shared';
import { Modal } from '../../components/Modal';
import { PaperFrame } from '../../components/PaperFrame';
import { Editor } from '../../editor/Editor';
import { api } from '../../lib/api';
import { dateTime } from '../../lib/format';
import { qk } from '../../lib/queryClient';
import { toast } from '../../lib/uiStore';
import { useApiMutation, useVersions } from '../queries';
import { useMeta } from '../pages/usePageDoc';

const KIND_LABEL = { auto: 'Auto-saved', manual: 'Saved', restore: 'Restored' } as const;

export function HistoryPanel(props: {
  pageId: string;
  canEdit: boolean;
  paperStyle: PaperStyle;
  font: NoteFont;
  onClose(): void;
  resolveAttachment(id: string): Promise<string>;
}) {
  const versions = useVersions(props.pageId, true);
  const [preview, setPreview] = useState<Version | null>(null);
  const save = useApiMutation(
    (name: string) => api(`/pages/${props.pageId}/versions`, { method: 'POST', body: { name } }),
    () => [qk.versions(props.pageId)],
  );
  return (
    <aside className="slide-in no-print flex h-full w-full flex-col border-l border-hairline bg-panel sm:w-80" aria-label="Version history">
      <div className="flex items-center justify-between border-b border-hairline px-4 py-3">
        <h2 className="font-serif text-lg font-semibold">History</h2>
        <button type="button" className="icon-btn" onClick={props.onClose} aria-label="Close history"><IconX size={18} /></button>
      </div>
      {props.canEdit && (
        <div className="border-b border-hairline p-3">
          <button
            type="button"
            className="btn-outline w-full"
            data-testid="save-version"
            onClick={() => {
              const name = prompt('Name this version (optional)', '');
              if (name !== null) save.mutate(name, { onSuccess: () => toast('Version saved', 'success') });
            }}
          >
            Save version
          </button>
        </div>
      )}
      <ul className="flex-1 overflow-y-auto p-2" data-testid="version-list">
        {(versions.data ?? []).map((v) => (
          <li key={v.id}>
            <button type="button" className="w-full rounded-lg px-3 py-2.5 text-left hover:bg-panel-2" onClick={() => setPreview(v)}>
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-sm font-medium">{v.name || KIND_LABEL[v.kind]}</span>
                <span className="chip shrink-0">{v.kind}</span>
              </div>
              <div className="mt-0.5 text-xs text-text-2">
                {dateTime(v.createdAt)}
                {v.authors.length > 0 && ` · ${v.authors.map((a) => a.name).join(', ')}`}
              </div>
            </button>
          </li>
        ))}
        {versions.data?.length === 0 && <li className="px-3 py-6 text-center text-sm text-text-2">No versions yet. They are saved automatically while you edit.</li>}
      </ul>
      {preview && <VersionPreview {...props} version={preview} onClose={() => setPreview(null)} />}
    </aside>
  );
}

function VersionPreview(props: {
  pageId: string;
  version: Version;
  canEdit: boolean;
  paperStyle: PaperStyle;
  font: NoteFont;
  onClose(): void;
  resolveAttachment(id: string): Promise<string>;
}) {
  const [state, setState] = useState<Uint8Array | null>(null);
  useEffect(() => {
    void api(`/pages/${props.pageId}/versions/${props.version.id}`, { schema: versionStateSchema }).then((v) => setState(fromBase64(v.state)));
  }, [props.pageId, props.version.id]);
  const doc = useMemo(() => {
    if (!state) return null;
    const d = new Y.Doc();
    Y.applyUpdate(d, state);
    return d;
  }, [state]);
  const meta = useMeta(doc ?? undefined);
  const restore = useApiMutation(
    () => api(`/pages/${props.pageId}/versions/${props.version.id}/restore`, { method: 'POST', body: {} }),
    () => [qk.versions(props.pageId)],
  );
  return (
    <Modal title={`${props.version.name || KIND_LABEL[props.version.kind]} · ${dateTime(props.version.createdAt)}`} onClose={props.onClose} wide>
      {doc ? (
        <div className="max-h-[60vh] overflow-y-auto">
          <PaperFrame subject={meta.subject} date={meta.pageDate} paperStyle={props.paperStyle} font={props.font} readOnly>
            <Editor doc={doc} provider={null} user={{ name: '', color: '' }} editable={false} canComment={false} resolveAttachment={props.resolveAttachment} />
          </PaperFrame>
        </div>
      ) : (
        <p className="py-10 text-center text-sm text-text-2">Loading…</p>
      )}
      {props.canEdit && (
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="btn-outline" onClick={props.onClose}>Close</button>
          <button
            type="button"
            className="btn-primary"
            data-testid="restore-version"
            disabled={restore.isPending}
            onClick={() =>
              restore.mutate(undefined, {
                onSuccess: () => {
                  toast('Version restored. History keeps every version.', 'success');
                  props.onClose();
                },
              })
            }
          >
            Restore this version
          </button>
        </div>
      )}
    </Modal>
  );
}
