import clsx from 'clsx';
import { initials } from '../lib/format';

interface AvatarUser {
  id?: string;
  name: string;
  cursorColor?: string;
  color?: string;
}

export function Avatar({
  user,
  size = 28,
  online,
  onClick,
  active,
}: {
  user: AvatarUser;
  size?: number;
  online?: boolean;
  onClick?(): void;
  active?: boolean;
}) {
  const color = user.cursorColor ?? user.color ?? 'var(--muted)';
  const content = (
    <span
      className={clsx(
        'relative inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white ring-2 ring-sidebar',
        active && 'ring-text',
      )}
      style={{ width: size, height: size, backgroundColor: color, fontSize: size * 0.4 }}
      title={user.name}
    >
      {initials(user.name)}
      {online !== undefined && (
        <span
          className={clsx('absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-panel', online ? 'bg-success' : 'bg-muted')}
          aria-label={online ? 'Online now' : 'Offline'}
        />
      )}
    </span>
  );
  if (!onClick) return content;
  return (
    <button type="button" onClick={onClick} className="rounded-full" aria-label={`Follow ${user.name}`} aria-pressed={active}>
      {content}
    </button>
  );
}

export function AvatarStack({ users, max = 4, size = 24 }: { users: AvatarUser[]; max?: number; size?: number }) {
  const shown = users.slice(0, max);
  const rest = users.length - shown.length;
  return (
    <div className="flex -space-x-1.5" aria-label={users.map((u) => u.name).join(', ')}>
      {shown.map((u, i) => (
        <Avatar key={u.id ?? i} user={u} size={size} />
      ))}
      {rest > 0 && (
        <span
          className="inline-flex items-center justify-center rounded-full bg-panel-2 text-[10px] font-semibold text-text-2 ring-2 ring-sidebar"
          style={{ width: size, height: size }}
        >
          +{rest}
        </span>
      )}
    </div>
  );
}

/** Small coloured initial badge for groups (no emoji). */
export function GroupBadge({ name, size = 28 }: { name: string; size?: number }) {
  const palette = ['var(--accent)', 'var(--success)', 'var(--warning)', 'var(--muted)'];
  const index = [...name].reduce((a, c) => a + c.charCodeAt(0), 0) % palette.length;
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-md font-serif font-bold text-white"
      style={{ width: size, height: size, backgroundColor: palette[index], fontSize: size * 0.45 }}
      aria-hidden="true"
    >
      {initials(name).slice(0, 2)}
    </span>
  );
}
