import { useState } from 'react';
import { flashcardSchema } from '@conote/shared';
import { Modal } from '../../components/Modal';
import { api, ApiError } from '../../lib/api';
import { qk } from '../../lib/queryClient';
import { toast } from '../../lib/uiStore';
import { useApiMutation } from '../queries';

/** "Make flashcard": Front is prefilled with the selection; saved to the page's notebook. */
export function FlashcardPopover(props: { front: string; notebookId: string; pageId: string; onClose(): void }) {
  const [front, setFront] = useState(props.front);
  const [back, setBack] = useState('');
  const create = useApiMutation(
    () => api('/flashcards', { method: 'POST', body: { notebookId: props.notebookId, pageId: props.pageId, front, back }, schema: flashcardSchema }),
    () => [qk.flashcards(props.notebookId), qk.due(props.notebookId), qk.dueSummary],
  );
  return (
    <Modal title="Make flashcard" onClose={props.onClose}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate(undefined, {
            onSuccess: () => {
              toast('Flashcard saved', 'success');
              props.onClose();
            },
            onError: (err) => toast(err instanceof ApiError ? err.message : 'Could not save', 'error'),
          });
        }}
      >
        <div>
          <label className="label" htmlFor="fc-front">Front</label>
          <textarea id="fc-front" className="input" rows={2} value={front} onChange={(e) => setFront(e.target.value)} maxLength={1000} />
        </div>
        <div>
          <label className="label" htmlFor="fc-back">Back</label>
          <textarea id="fc-back" className="input" rows={3} value={back} onChange={(e) => setBack(e.target.value)} maxLength={2000} autoFocus data-testid="flashcard-back" />
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-outline" onClick={props.onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={!front.trim() || create.isPending}>Save card</button>
        </div>
      </form>
    </Modal>
  );
}
