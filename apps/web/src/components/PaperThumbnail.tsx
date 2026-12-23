import { IconPin } from '@tabler/icons-react';
import { Link } from 'react-router';
import type { PageSummary } from '@conote/shared';
import { timeAgo } from '../lib/format';

/** A tiny version of the real paper: black frame, beige grid, the title and first lines of text. */
export function PaperThumbnail({ page, subtitle }: { page: PageSummary; subtitle?: string }) {
  const lines = page.previewText.split('\n').filter(Boolean).slice(0, 7).join('\n');
  return (
    <Link
      to={`/g/${page.groupId}/p/${page.id}`}
      className="group block rounded-xl focus-visible:outline-offset-4"
      data-testid="page-thumb"
    >
      <div className="paper-thumb transition-transform duration-200 group-hover:-translate-y-0.5">
        <div className="paper" data-paper={page.paperStyle} aria-hidden="true">
          <div className="thumb-title truncate">{page.title || 'Untitled page'}</div>
          {lines}
        </div>
      </div>
      <div className="mt-2 flex items-start justify-between gap-2 px-0.5">
        <div className="min-w-0">
          <div className="truncate text-sm font-medium text-text">{page.title || 'Untitled page'}</div>
          <div className="truncate text-xs text-text-2">
            {subtitle ?? (page.subject || 'No subject')} · {timeAgo(page.updatedAt)}
          </div>
        </div>
        {page.pinned && <IconPin size={15} className="mt-0.5 shrink-0 text-accent" aria-label="Pinned" />}
      </div>
    </Link>
  );
}
