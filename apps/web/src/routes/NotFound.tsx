import { Link } from 'react-router';
import { Page, TopBar } from '../components/AppShell';

/** Shown for missing pages and for pages the user can't access (we don't reveal which). */
export function NotFound({ what = 'page' }: { what?: string }) {
  return (
    <>
      <TopBar />
      <Page>
        <div className="mx-auto max-w-md py-20 text-center">
          <p className="font-hand text-5xl text-muted" aria-hidden="true">?</p>
          <h1 className="mt-4 font-serif text-2xl font-semibold">This {what} isn’t here</h1>
          <p className="mt-2 text-sm text-text-2">It may have been deleted, or you may not have access to it.</p>
          <Link to="/" className="btn-primary mt-6 inline-flex">Go home</Link>
        </div>
      </Page>
    </>
  );
}

export function OfflineNoCache() {
  return (
    <>
      <TopBar />
      <Page>
        <div className="mx-auto max-w-md py-20 text-center">
          <h1 className="font-serif text-2xl font-semibold">You’re offline</h1>
          <p className="mt-2 text-sm text-text-2">
            This page hasn’t been opened on this device yet, so there’s no copy here. Pages you have opened before work offline.
          </p>
          <Link to="/" className="btn-outline mt-6 inline-flex">Go home</Link>
        </div>
      </Page>
    </>
  );
}

/** Standalone 404 for unknown URLs, usable outside the app shell. */
export function NotFoundStandalone() {
  return (
    <div className="flex h-full flex-col items-center justify-center p-6 text-center">
      <h1 className="font-serif text-2xl font-semibold">Page not found</h1>
      <Link to="/" className="btn-primary mt-6">Go home</Link>
    </div>
  );
}
