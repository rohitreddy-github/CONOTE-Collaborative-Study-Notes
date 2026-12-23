import clsx from 'clsx';
import type { ConnectionStatus } from '../sync/SyncProvider';

const LABELS: Record<ConnectionStatus | 'readonly', { text: string; dot: string }> = {
  live: { text: 'Live', dot: 'bg-success' },
  connecting: { text: 'Connecting…', dot: 'bg-muted animate-pulse' },
  offline: { text: 'Offline, changes saved on this device', dot: 'bg-warning' },
  readonly: { text: 'Read only', dot: 'bg-text-2' },
  forbidden: { text: 'No access', dot: 'bg-danger' },
  deleted: { text: 'Page deleted', dot: 'bg-danger' },
};

export function ConnectionBadge({ status, readOnly }: { status: ConnectionStatus; readOnly: boolean }) {
  const key = readOnly && (status === 'live' || status === 'connecting') ? 'readonly' : status;
  const { text, dot } = LABELS[key];
  return (
    <span
      role="status"
      data-testid="connection-badge"
      data-status={key}
      className="inline-flex max-w-[16rem] items-center gap-1.5 rounded-full border border-hairline px-2.5 py-1 text-xs text-text-2"
    >
      <span className={clsx('h-2 w-2 shrink-0 rounded-full', dot)} aria-hidden="true" />
      <span className="truncate">{text}</span>
    </span>
  );
}
