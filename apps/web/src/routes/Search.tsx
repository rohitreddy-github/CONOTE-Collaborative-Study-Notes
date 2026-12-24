import { IconSearch } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Page, TopBar } from '../components/AppShell';
import { useGroups, useSearch } from '../features/queries';
import { timeAgo } from '../lib/format';

/** Turns a «marked» snippet into text with <mark> spans. Never uses innerHTML. */
export function Snippet({ text }: { text: string }) {
  const parts = text.split(/(«[^»]*»)/);
  return (
    <p className="mt-1 line-clamp-2 text-sm text-text-2">
      {parts.map((p, i) =>
        p.startsWith('«') && p.endsWith('»') ? (
          <mark key={i} className="rounded-sm bg-hl-yellow px-0.5 text-text">{p.slice(1, -1)}</mark>
        ) : (
          p
        ),
      )}
    </p>
  );
}

export function SearchRoute() {
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  const groups = useGroups();
  const search = useSearch(params);
  useEffect(() => setQ(params.get('q') ?? ''), [params]);

  const update = (changes: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    next.delete('page');
    setParams(next);
  };

  return (
    <>
      <TopBar>
        <h1 className="font-serif text-lg font-semibold">Search</h1>
      </TopBar>
      <Page>
        <form
          role="search"
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            const field = (name: string) => String(form.get(name) ?? '').trim();
            update({ q: q.trim(), tag: field('tag').toLowerCase(), subject: field('subject') });
          }}
        >
          <div className="relative min-w-[220px] flex-1">
            <IconSearch size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-2" aria-hidden="true" />
            <input className="input pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your notes" aria-label="Search your notes" autoFocus data-testid="search-input" />
          </div>
          <select className="input w-auto" value={params.get('groupId') ?? ''} onChange={(e) => update({ groupId: e.target.value })} aria-label="Group">
            <option value="">All groups</option>
            {(groups.data ?? []).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
          <input className="input w-36" name="tag" placeholder="Tag" defaultValue={params.get('tag') ?? ''} aria-label="Tag" />
          <input className="input w-36" name="subject" placeholder="Subject" defaultValue={params.get('subject') ?? ''} aria-label="Subject" />
          <button type="submit" className="btn-primary">Search</button>
        </form>

        <div className="mt-6" aria-live="polite">
          {!params.get('q') && <p className="text-sm text-text-2">Search finds words in titles, subjects, tags and page text across your groups.</p>}
          {search.isLoading && <p className="text-sm text-text-2">Searching…</p>}
          {search.data && search.data.results.length === 0 && <p className="text-sm text-text-2">No pages match “{params.get('q')}”.</p>}
          <ul className="space-y-2" data-testid="search-results">
            {search.data?.results.map((r) => (
              <li key={r.pageId}>
                <Link to={`/g/${r.groupId}/p/${r.pageId}`} className="card block p-4 hover:border-accent">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-serif font-semibold">{r.title || 'Untitled page'}</span>
                    <span className="shrink-0 text-xs text-text-2">{timeAgo(r.updatedAt)}</span>
                  </div>
                  <div className="text-xs text-text-2">
                    {r.groupName} · {r.notebookName}
                    {r.subject && ` · ${r.subject}`}
                  </div>
                  <Snippet text={r.snippet} />
                </Link>
              </li>
            ))}
          </ul>
          {search.data?.hasMore && (
            <button type="button" className="btn-outline mt-4" onClick={() => setParams((p) => { const next = new URLSearchParams(p); next.set('page', String((search.data?.page ?? 1) + 1)); return next; })}>
              Next page
            </button>
          )}
        </div>
      </Page>
    </>
  );
}
