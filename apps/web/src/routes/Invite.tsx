import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router';
import { invitePreviewSchema } from '@conote/shared';
import { FullScreenLoader } from '../features/auth/session';
import { useAuth } from '../features/auth/authStore';
import { useApiMutation } from '../features/queries';
import { api, ApiError } from '../lib/api';
import { qk } from '../lib/queryClient';

export function InviteRoute() {
  const { token = '' } = useParams();
  const status = useAuth((s) => s.status);
  const navigate = useNavigate();
  const preview = useQuery({
    queryKey: ['invite', token],
    enabled: status === 'authenticated',
    queryFn: () => api(`/invites/${token}`, { schema: invitePreviewSchema }),
    retry: false,
  });
  const accept = useApiMutation(() => api(`/invites/${token}/accept`, { method: 'POST', body: {} }), () => [qk.groups]);

  if (status === 'loading') return <FullScreenLoader />;
  const next = encodeURIComponent(`/invite/${token}`);
  return (
    <div className="flex h-full items-center justify-center p-4">
      <div className="card w-full max-w-sm p-6 text-center">
        <p className="font-hand text-2xl text-accent">CoNote</p>
        {status !== 'authenticated' ? (
          <>
            <h1 className="mt-3 font-serif text-xl font-semibold">You’ve been invited to a study group</h1>
            <p className="mt-2 text-sm text-text-2">Log in or create an account to join.</p>
            <div className="mt-6 flex justify-center gap-2">
              <Link to={`/login?next=${next}`} className="btn-outline">Log in</Link>
              <Link to={`/signup?next=${next}`} className="btn-primary">Sign up</Link>
            </div>
          </>
        ) : preview.isLoading ? (
          <p className="mt-4 text-sm text-text-2">Checking invite…</p>
        ) : preview.error ? (
          <>
            <h1 className="mt-3 font-serif text-xl font-semibold">This invite doesn’t work</h1>
            <p className="mt-2 text-sm text-text-2">
              {preview.error instanceof ApiError ? preview.error.message : 'It may have expired or been revoked.'} Ask for a new link.
            </p>
            <Link to="/" className="btn-outline mt-6 inline-flex">Go home</Link>
          </>
        ) : preview.data ? (
          <>
            <h1 className="mt-3 font-serif text-xl font-semibold">Join {preview.data.groupName}</h1>
            <p className="mt-2 text-sm text-text-2">
              {preview.data.invitedBy} invited you as {preview.data.role === 'editor' ? 'an editor' : 'a viewer'}.
            </p>
            {preview.data.alreadyMember ? (
              <Link to={`/g/${preview.data.groupId}`} className="btn-primary mt-6 inline-flex">You’re already a member: open the group</Link>
            ) : (
              <button
                type="button"
                className="btn-primary mt-6 w-full"
                data-testid="accept-invite"
                disabled={accept.isPending}
                onClick={() => accept.mutate(undefined, { onSuccess: () => navigate(`/g/${preview.data.groupId}`) })}
              >
                Join group
              </button>
            )}
          </>
        ) : null}
      </div>
    </div>
  );
}
