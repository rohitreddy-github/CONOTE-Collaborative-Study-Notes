import { useState } from 'react';
import { NOTE_FONTS, PAPER_STYLES, publicLinkSchema, type PageDetail } from '@conote/shared';
import { Modal } from '../../components/Modal';
import { api } from '../../lib/api';
import { qk } from '../../lib/queryClient';
import { toast } from '../../lib/uiStore';
import { useApiMutation, useNotebooks } from '../queries';

const PAPER_LABEL = { grid: 'Grid', dotted: 'Dotted', ruled: 'Ruled', blank: 'Blank' } as const;
const FONT_LABEL = { serif: 'Serif (Lora)', handwriting: 'Handwriting (Patrick Hand)', sans: 'Sans (Inter)' } as const;

export function ShareDialog({ page, onClose }: { page: PageDetail; onClose(): void }) {
  const [token, setToken] = useState(page.publicToken);
  const enable = useApiMutation(() => api(`/pages/${page.id}/public-link`, { method: 'POST', body: {}, schema: publicLinkSchema }), () => [qk.page(page.id)]);
  const disable = useApiMutation(() => api(`/pages/${page.id}/public-link`, { method: 'DELETE' }), () => [qk.page(page.id)]);
  const url = token ? `${location.origin}/p/${token}` : null;
  return (
    <Modal title="Share" onClose={onClose}>
      <p className="mb-4 text-sm text-text-2">
        Group members already have access. A public link lets anyone read this page without logging in: no comments, no names.
      </p>
      {url ? (
        <>
          <div className="flex gap-2">
            <input className="input font-mono text-xs" readOnly value={url} aria-label="Public link" onFocus={(e) => e.target.select()} />
            <button type="button" className="btn-outline" onClick={() => void navigator.clipboard.writeText(url).then(() => toast('Link copied', 'success'))}>Copy</button>
          </div>
          <button type="button" className="btn-danger mt-4 w-full" onClick={() => disable.mutate(undefined, { onSuccess: () => setToken(null) })}>
            Turn off public link
          </button>
        </>
      ) : (
        <button type="button" className="btn-primary w-full" onClick={() => enable.mutate(undefined, { onSuccess: (r) => setToken(r.publicToken) })}>
          Create public read-only link
        </button>
      )}
    </Modal>
  );
}

export function PageSettingsDialog({ page, onClose }: { page: PageDetail; onClose(): void }) {
  const [tags, setTags] = useState(page.tags.join(', '));
  const update = useApiMutation((body: object) => api(`/pages/${page.id}`, { method: 'PATCH', body }), () => [qk.page(page.id), ['pages']]);
  return (
    <Modal title="Page settings" onClose={onClose}>
      <div className="space-y-4">
        <div>
          <span className="label">Paper</span>
          <div className="grid grid-cols-4 gap-2">
            {PAPER_STYLES.map((s) => (
              <button
                type="button"
                key={s}
                aria-pressed={page.paperStyle === s}
                className={`rounded-lg border p-1 text-xs ${page.paperStyle === s ? 'border-accent' : 'border-hairline'}`}
                onClick={() => update.mutate({ paperStyle: s })}
              >
                <span className="paper-thumb block p-1">
                  <span className="paper block h-10" data-paper={s} />
                </span>
                <span className="mt-1 block">{PAPER_LABEL[s]}</span>
              </button>
            ))}
          </div>
        </div>
        <div>
          <label className="label" htmlFor="ps-font">Font</label>
          <select id="ps-font" className="input" value={page.font} onChange={(e) => update.mutate({ font: e.target.value })}>
            {NOTE_FONTS.map((f) => <option key={f} value={f}>{FONT_LABEL[f]}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="ps-tags">Tags (comma separated)</label>
          <input
            id="ps-tags"
            className="input"
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            onBlur={() => update.mutate({ tags: tags.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean).slice(0, 20) })}
            placeholder="exam, week-3"
          />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={page.pinned} onChange={(e) => update.mutate({ pinned: e.target.checked })} /> Pin to the top of the notebook
        </label>
      </div>
    </Modal>
  );
}

export function MoveDialog({ page, onClose }: { page: PageDetail; onClose(): void }) {
  const notebooks = useNotebooks(page.groupId);
  const move = useApiMutation((notebookId: string) => api(`/pages/${page.id}/move`, { method: 'POST', body: { notebookId } }), () => [qk.page(page.id), ['pages'], qk.notebooks(page.groupId)]);
  return (
    <Modal title="Move to notebook" onClose={onClose}>
      <ul className="space-y-1">
        {(notebooks.data ?? []).map((n) => (
          <li key={n.id}>
            <button
              type="button"
              className="menu-item"
              disabled={n.id === page.notebookId}
              onClick={() => move.mutate(n.id, { onSuccess: () => (toast(`Moved to ${n.name}`, 'success'), onClose()) })}
            >
              {n.name} {n.id === page.notebookId && <span className="text-xs text-text-2">(current)</span>}
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
