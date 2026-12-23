import { QueryClientProvider } from '@tanstack/react-query';
import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router';
import { AppShell } from './components/AppShell';
import { Toasts } from './components/Toasts';
import { ForgotPage, LoginPage, ResetPage, SignupPage } from './features/auth/AuthPages';
import { useAuth } from './features/auth/authStore';
import { FullScreenLoader, RequireAuth, useBootstrapSession } from './features/auth/session';
import { queryClient } from './lib/queryClient';
import { FlashcardsHub, ReviewRoute } from './routes/Flashcards';
import { GroupPage } from './routes/GroupPage';
import { Home } from './routes/Home';
import { InviteRoute } from './routes/Invite';
import { Landing } from './routes/Landing';
import { NotFound, NotFoundStandalone } from './routes/NotFound';
import { NotificationsRoute } from './routes/Notifications';
import { SearchRoute } from './routes/Search';
import { SettingsRoute } from './routes/Settings';
import { TrashRoute } from './routes/Trash';

// The editor (Tiptap, KaTeX, code highlighting) is the heavy part, so it loads only when a page opens.
const PageEditorRoute = lazy(() => import('./routes/PageEditorRoute').then((m) => ({ default: m.PageEditorRoute })));
const PublicPageRoute = lazy(() => import('./routes/PublicPage').then((m) => ({ default: m.PublicPageRoute })));

/** "/" is the landing page for visitors and the home screen for signed-in users. */
function Root() {
  const status = useAuth((s) => s.status);
  if (status === 'loading') return <FullScreenLoader />;
  if (status === 'anonymous') return <Landing />;
  return <AppShell />;
}

function Shell() {
  return (
    <RequireAuth>
      <AppShell />
    </RequireAuth>
  );
}

export function App() {
  useBootstrapSession();
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Root />}>
            <Route index element={<Home />} />
          </Route>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/signup" element={<SignupPage />} />
          <Route path="/forgot-password" element={<ForgotPage />} />
          <Route path="/reset-password" element={<ResetPage />} />
          <Route path="/invite/:token" element={<InviteRoute />} />
          <Route path="/p/:token" element={<Suspense fallback={<FullScreenLoader />}><PublicPageRoute /></Suspense>} />
          <Route element={<Shell />}>
            <Route path="/g/:groupId" element={<GroupPage />} />
            <Route path="/g/:groupId/p/:pageId" element={<Suspense fallback={<FullScreenLoader />}><PageEditorRoute /></Suspense>} />
            <Route path="/g/:groupId/n/:notebookId/review" element={<ReviewRoute />} />
            <Route path="/search" element={<SearchRoute />} />
            <Route path="/notifications" element={<NotificationsRoute />} />
            <Route path="/flashcards" element={<FlashcardsHub />} />
            <Route path="/trash" element={<TrashRoute />} />
            <Route path="/settings" element={<SettingsRoute />} />
            <Route path="/g/*" element={<NotFound what="group" />} />
          </Route>
          <Route path="*" element={<NotFoundStandalone />} />
        </Routes>
        <Toasts />
      </BrowserRouter>
    </QueryClientProvider>
  );
}
