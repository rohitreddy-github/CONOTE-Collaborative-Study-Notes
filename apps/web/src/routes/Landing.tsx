import { IconMoon } from '@tabler/icons-react';
import { Link } from 'react-router';
import { PaperFrame } from '../components/PaperFrame';

/** Logged-out landing: short pitch plus a large example paper page. */
export function Landing() {
  return (
    <main className="min-h-full overflow-y-auto">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
        <div className="flex items-center gap-2.5">
          <IconMoon size={26} stroke={1.7} className="text-frame-text" aria-hidden="true" />
          <span className="font-serif text-2xl font-bold">CoNote</span>
        </div>
        <nav className="flex items-center gap-2">
          <Link to="/login" className="btn-ghost">Log in</Link>
          <Link to="/signup" className="btn-primary">Sign up</Link>
        </nav>
      </header>
      <section className="mx-auto grid max-w-6xl items-center gap-10 px-5 pb-16 pt-6 lg:grid-cols-[1fr_1.15fr] lg:pt-12">
        <div>
          <h1 className="font-serif text-4xl font-bold leading-tight sm:text-5xl">Study notes on real grid paper, written together.</h1>
          <p className="mt-5 max-w-md text-lg text-text-2">
            Edit the same page with your study group in real time, keep writing offline, and never lose a line:
            every page has version history, comments and flashcards.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to="/signup" className="btn-primary px-5 py-2.5 text-base">Create a free account</Link>
            <Link to="/login" className="btn-outline px-5 py-2.5 text-base">Log in</Link>
          </div>
          <ul className="mt-8 grid max-w-md grid-cols-2 gap-x-6 gap-y-2 text-sm text-text-2">
            <li>• Live cursors with names</li>
            <li>• Works offline</li>
            <li>• Version history</li>
            <li>• Comments and @mentions</li>
            <li>• Math, code and checklists</li>
            <li>• Flashcards from your notes</li>
          </ul>
        </div>
        <div aria-label="Example page" className="pointer-events-none select-none">
          <PaperFrame subject="Distributed Systems" date="2026-12-23" paperStyle="grid" font="serif" readOnly footerRight="64 words">
            <div className="paper-text" style={{ minHeight: 'calc(var(--grid-size) * 15)' }}>
              <h2>Raft: leader election</h2>
              <p>
                Each server is a <strong>follower</strong>, <strong>candidate</strong> or <strong>leader</strong>.
              </p>
              <p>
                A follower that hears no heartbeat before its{' '}
                <span style={{ background: 'var(--hl-yellow)' }}>election timeout</span>
                <span className="collaboration-carets__caret" style={{ borderColor: 'var(--success)' }}>
                  <span className="collaboration-carets__label" style={{ backgroundColor: 'var(--success)' }}>Bob</span>
                </span>{' '}
                starts a new term.
              </p>
              <ul>
                <li><p>Terms act as a logical clock</p></li>
                <li><p>A candidate needs votes from a majority</p></li>
              </ul>
              <ul data-type="taskList">
                <li data-checked="true"><label><input type="checkbox" checked readOnly /></label><div><p>Read the Raft paper</p></div></li>
                <li data-checked="false"><label><input type="checkbox" readOnly /></label><div><p>Solve past exam Q3</p></div></li>
              </ul>
            </div>
          </PaperFrame>
        </div>
      </section>
    </main>
  );
}
