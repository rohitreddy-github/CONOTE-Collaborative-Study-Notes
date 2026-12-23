import { IconMoon } from '@tabler/icons-react';
import { useEffect, useState, type ReactNode } from 'react';
import type { NoteFont, PaperStyle } from '@conote/shared';
import { formatDay } from '../lib/format';

interface PaperFrameProps {
  subject: string;
  /** YYYY-MM-DD */
  date: string;
  paperStyle: PaperStyle;
  font: NoteFont;
  readOnly?: boolean;
  onSubjectChange?(value: string): void;
  onDateChange?(value: string): void;
  footerRight?: ReactNode;
  children: ReactNode;
}

/**
 * The paper page (spec 6.1, approved): black frame, crescent moon and Subject/Date boxes in the
 * header, beige grid paper, small "CoNote" footer with the word count on the right.
 */
export function PaperFrame(props: PaperFrameProps) {
  const { readOnly } = props;
  return (
    <div className="paper-frame" data-testid="paper-frame">
      <div className="paper-header">
        <IconMoon size={30} stroke={1.6} aria-hidden="true" className="shrink-0 text-frame-text" />
        <table className="paper-boxes">
          <tbody>
            <tr>
              <th scope="row">Subject</th>
              <td>
                <InlineText
                  value={props.subject}
                  readOnly={readOnly || !props.onSubjectChange}
                  onCommit={props.onSubjectChange}
                  label="Subject"
                />
              </td>
            </tr>
            <tr>
              <th scope="row">Date</th>
              <td>
                <InlineDate value={props.date} readOnly={readOnly || !props.onDateChange} onCommit={props.onDateChange} />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div className="paper" data-paper={props.paperStyle} data-font={props.font}>
        {props.children}
      </div>
      <div className="paper-footer">
        <span>CoNote</span>
        {props.footerRight && <span className="word-count">{props.footerRight}</span>}
      </div>
    </div>
  );
}

function InlineText(props: { value: string; readOnly: boolean; onCommit?(v: string): void; label: string }) {
  const [draft, setDraft] = useState(props.value);
  useEffect(() => setDraft(props.value), [props.value]);
  if (props.readOnly) return <span data-testid="subject-value">{props.value || '—'}</span>;
  return (
    <input
      aria-label={props.label}
      data-testid="subject-input"
      value={draft}
      maxLength={100}
      placeholder="Add subject"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== props.value && props.onCommit?.(draft.trim())}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') setDraft(props.value);
      }}
    />
  );
}

/** Shows "23 Dec 2026"; click to edit with the native date picker. */
function InlineDate(props: { value: string; readOnly: boolean; onCommit?(v: string): void }) {
  const [editing, setEditing] = useState(false);
  if (props.readOnly || !editing) {
    return (
      <button
        type="button"
        className="w-full text-left disabled:cursor-default"
        disabled={props.readOnly}
        onClick={() => setEditing(true)}
        aria-label={`Date: ${formatDay(props.value) || 'not set'}${props.readOnly ? '' : ', click to change'}`}
      >
        {formatDay(props.value) || (props.readOnly ? '—' : <span className="text-frame-line">Add date</span>)}
      </button>
    );
  }
  return (
    <input
      type="date"
      aria-label="Date"
      autoFocus
      defaultValue={props.value}
      onBlur={(e) => {
        setEditing(false);
        if (e.target.value !== props.value) props.onCommit?.(e.target.value);
      }}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}
