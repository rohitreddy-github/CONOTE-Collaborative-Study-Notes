import clsx from 'clsx';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { flashcardSchema, intervalDays, type Flashcard, type LeitnerGrade } from '@conote/shared';
import { Page, TopBar } from '../components/AppShell';
import { useApiMutation, useDueCards, useDueSummary, useFlashcards, useNotebooks } from '../features/queries';
import { api, ApiError } from '../lib/api';
import { qk } from '../lib/queryClient';
import { toast } from '../lib/uiStore';
import { Empty, Section } from './Home';

/** /flashcards: how many cards are due in each notebook. */
export function FlashcardsHub() {
  const due = useDueSummary();
  return (
    <>
      <TopBar>
        <h1 className="font-serif text-lg font-semibold">Flashcards</h1>
      </TopBar>
      <Page>
        <p className="mb-6 text-sm text-text-2">
          Select text on a page and choose “Flashcard” to make a card. Cards come back for review on a Leitner schedule: 1, 2, 4, 8 and 16 days.
        </p>
        {due.data?.length === 0 && <Empty>No notebooks yet.</Empty>}
        <ul className="grid gap-3 sm:grid-cols-2">
          {due.data?.map((d) => (
            <li key={d.notebookId}>
              <Link to={`/g/${d.groupId}/n/${d.notebookId}/review`} className="card flex items-center justify-between p-4 hover:border-accent">
                <div className="min-w-0">
                  <div className="truncate font-serif font-semibold">{d.notebookName}</div>
                  <div className="text-xs text-text-2">{d.groupName}</div>
                </div>
                <span className={clsx('chip', d.due > 0 && 'border-accent text-accent')}>{d.due} due</span>
              </Link>
            </li>
          ))}
        </ul>
      </Page>
    </>
  );
}

const GRADES: { grade: LeitnerGrade; label: string; key: string }[] = [
  { grade: 'again', label: 'Again', key: '1' },
  { grade: 'good', label: 'Good', key: '2' },
  { grade: 'easy', label: 'Easy', key: '3' },
];

/** /g/:groupId/n/:notebookId/review: review due cards, then manage all cards. */
export function ReviewRoute() {
  const { groupId = '', notebookId = '' } = useParams();
  const notebooks = useNotebooks(groupId);
  const notebook = notebooks.data?.find((n) => n.id === notebookId);
  const due = useDueCards(notebookId);
  const all = useFlashcards(notebookId);
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [reviewed, setReviewed] = useState(0);
  const queue = due.data ?? [];
  const card = queue[index];

  const review = useApiMutation(
    (v: { id: string; grade: LeitnerGrade }) => api(`/flashcards/${v.id}/review`, { method: 'POST', body: { grade: v.grade }, schema: flashcardSchema }),
    () => [qk.flashcards(notebookId), qk.dueSummary],
  );
  const grade = (g: LeitnerGrade) => {
    if (!card || review.isPending) return;
    review.mutate(
      { id: card.id, grade: g },
      {
        onSuccess: () => {
          setReviewed((n) => n + 1);
          setFlipped(false);
          setIndex((i) => i + 1);
        },
        onError: (err) => toast(err instanceof ApiError ? err.message : 'Could not save review', 'error'),
      },
    );
  };

  // Space flips, 1/2/3 grade.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (['INPUT', 'TEXTAREA'].includes(t.tagName) || t.isContentEditable || !card) return;
      if (e.key === ' ') {
        e.preventDefault();
        setFlipped((f) => !f);
      } else if (flipped) {
        const g = GRADES.find((x) => x.key === e.key);
        if (g) grade(g.grade);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  return (
    <>
      <TopBar>
        <nav className="flex min-w-0 items-center gap-1 text-sm" aria-label="Breadcrumb">
          <Link to={`/g/${groupId}?notebook=${notebookId}`} className="truncate text-text-2 hover:text-text">{notebook?.name ?? 'Notebook'}</Link>
          <span className="text-text-2">/</span>
          <h1 className="font-serif text-base font-semibold">Review</h1>
        </nav>
      </TopBar>
      <Page>
        <div className="mx-auto max-w-xl">
          {due.isLoading ? (
            <p className="text-sm text-text-2">Loading…</p>
          ) : card ? (
            <>
              <p className="mb-2 text-xs text-text-2">
                Card {index + 1} of {queue.length} · box {card.box}
              </p>
              <button
                type="button"
                data-testid="flashcard"
                className="paper-frame block w-full text-left"
                onClick={() => setFlipped(!flipped)}
                aria-label={flipped ? 'Card back. Click to show the front' : 'Card front. Click to show the answer'}
              >
                <div className="paper flex min-h-[220px] flex-col justify-center p-8 font-serif text-lg" data-paper="ruled">
                  <p className="whitespace-pre-wrap">{card.front}</p>
                  {flipped && <p className="mt-6 whitespace-pre-wrap border-t border-frame-line pt-6 text-base">{card.back || '(no answer written)'}</p>}
                </div>
              </button>
              {flipped ? (
                <div className="mt-4 grid grid-cols-3 gap-2">
                  {GRADES.map((g) => (
                    <button key={g.grade} type="button" className={g.grade === 'again' ? 'btn-outline' : 'btn-primary'} onClick={() => grade(g.grade)} data-testid={`grade-${g.grade}`}>
                      {g.label} <kbd className="ml-1 text-xs opacity-70">{g.key}</kbd>
                    </button>
                  ))}
                </div>
              ) : (
                <button type="button" className="btn-outline mt-4 w-full" onClick={() => setFlipped(true)} data-testid="show-answer">
                  Show answer <kbd className="ml-1 text-xs opacity-70">Space</kbd>
                </button>
              )}
            </>
          ) : (
            <div className="card p-8 text-center" data-testid="review-done">
              <p className="font-serif text-xl font-semibold">{reviewed ? `Done: ${reviewed} card${reviewed === 1 ? '' : 's'} reviewed` : 'Nothing due right now'}</p>
              <p className="mt-2 text-sm text-text-2">Come back later; cards return when they are due.</p>
            </div>
          )}
        </div>

        <div className="mt-10">
          <Section title={`All cards (${all.data?.length ?? 0})`}>
            {all.data?.length === 0 && <Empty>No cards in this notebook yet.</Empty>}
            <ul className="space-y-2">{all.data?.map((c) => <CardRow key={c.id} card={c} notebookId={notebookId} />)}</ul>
          </Section>
        </div>
      </Page>
    </>
  );
}

function CardRow({ card, notebookId }: { card: Flashcard; notebookId: string }) {
  const [editing, setEditing] = useState(false);
  const [front, setFront] = useState(card.front);
  const [back, setBack] = useState(card.back);
  const inv = () => [qk.flashcards(notebookId), qk.due(notebookId), qk.dueSummary];
  const onError = (err: unknown) => toast(err instanceof ApiError ? err.message : 'Something went wrong', 'error');
  const update = useApiMutation(() => api(`/flashcards/${card.id}`, { method: 'PATCH', body: { front, back } }), inv);
  const remove = useApiMutation(() => api(`/flashcards/${card.id}`, { method: 'DELETE' }), inv);
  const days = Math.max(0, Math.ceil((new Date(card.dueAt).getTime() - Date.now()) / 86_400_000));
  if (editing) {
    return (
      <li className="card space-y-2 p-3">
        <textarea className="input" rows={2} value={front} onChange={(e) => setFront(e.target.value)} aria-label="Front" />
        <textarea className="input" rows={2} value={back} onChange={(e) => setBack(e.target.value)} aria-label="Back" />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={() => setEditing(false)}>Cancel</button>
          <button type="button" className="btn-primary" onClick={() => update.mutate(undefined, { onSuccess: () => setEditing(false), onError })}>Save</button>
        </div>
      </li>
    );
  }
  return (
    <li className="card flex items-start gap-3 p-3">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{card.front}</p>
        <p className="text-sm text-text-2">{card.back}</p>
      </div>
      <span className="chip shrink-0" title={`Box ${card.box}: every ${intervalDays(card.box)} day(s)`}>
        {days === 0 ? 'due' : `in ${days}d`}
      </span>
      <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={() => setEditing(true)}>Edit</button>
      <button type="button" className="btn-ghost px-2 py-1 text-xs text-danger" onClick={() => confirm('Delete this card?') && remove.mutate(undefined, { onError })}>
        Delete
      </button>
    </li>
  );
}
