import { useEffect, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { ApiError, refreshSession } from '../../lib/api';
import { useAuth } from './authStore';

/** On load, trade the refresh cookie for an access token. Offline → open with the cached profile. */
export function useBootstrapSession(): void {
  useEffect(() => {
    refreshSession().catch((err) => {
      if (err instanceof ApiError && err.isNetwork) useAuth.getState().goOffline();
      else useAuth.getState().clear();
    });
  }, []);
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const status = useAuth((s) => s.status);
  const location = useLocation();
  if (status === 'loading') return <FullScreenLoader />;
  if (status === 'anonymous') {
    return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  }
  return <>{children}</>;
}

export function FullScreenLoader() {
  return (
    <div className="flex h-full items-center justify-center" role="status" aria-label="Loading">
      <div className="h-6 w-6 animate-spin rounded-full border-2 border-hairline border-t-accent" />
    </div>
  );
}
