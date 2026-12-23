/**
 * Development seed: 3 users, 1 group, 2 notebooks, 5 pages, a comment thread and 10 flashcards.
 * The passwords are for local development only. Refuses to run in production.
 */
import { PrismaClient } from '@prisma/client';
import * as Y from 'yjs';
import { CURSOR_COLORS, Y_CONTENT_FIELD, type PmNode } from '@conote/shared';
import { hashPassword } from '../src/auth/password';
import { persistDoc } from '../src/sync/persistence';
import { appendPmNodes, setMeta } from '../src/sync/ydoc';

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to seed a production database.');
  process.exit(1);
}

const db = new PrismaClient();
const DEV_PASSWORD = 'password123';

const t = (text: string, marks?: string[]): PmNode =>
  marks ? { type: 'text', text, marks: marks.map((type) => ({ type })) } : { type: 'text', text };
const p = (...content: PmNode[]): PmNode => ({ type: 'paragraph', content });
const h = (level: number, text: string): PmNode => ({ type: 'heading', attrs: { level }, content: [t(text)] });
const ul = (...items: string[]): PmNode => ({
  type: 'bulletList',
  content: items.map((i) => ({ type: 'listItem', content: [p(t(i))] })),
});
const tasks = (...items: [string, boolean][]): PmNode => ({
  type: 'taskList',
  content: items.map(([text, checked]) => ({ type: 'taskItem', attrs: { checked }, content: [p(t(text))] })),
});

interface SeedPage {
  notebook: 0 | 1;
  title: string;
  subject: string;
  date: string;
  tags: string[];
  content: PmNode[];
}

const PAGES: SeedPage[] = [
  {
    notebook: 0,
    title: 'Raft consensus',
    subject: 'Distributed Systems',
    date: '2026-12-01',
    tags: ['consensus', 'exam'],
    content: [
      h(2, 'Leader election'),
      p(t('Each server is a '), t('follower', ['bold']), t(', '), t('candidate', ['bold']), t(' or '), t('leader', ['bold']), t('.')),
      p(t('A follower that hears no heartbeat before its election timeout starts an election for a new term.')),
      ul('Terms act as a logical clock', 'A candidate needs votes from a majority', 'At most one leader per term'),
      h(2, 'Log replication'),
      p(t('The leader appends entries and sends AppendEntries RPCs; an entry is committed once a majority stores it.')),
    ],
  },
  {
    notebook: 0,
    title: 'CAP theorem',
    subject: 'Distributed Systems',
    date: '2026-12-03',
    tags: ['theory'],
    content: [
      h(2, 'Statement'),
      p(t('During a network partition a system must choose between consistency and availability.')),
      ul('C: every read sees the latest write', 'A: every request gets a response', 'P: the system keeps working despite dropped messages'),
    ],
  },
  {
    notebook: 0,
    title: 'Vector clocks',
    subject: 'Distributed Systems',
    date: '2026-12-08',
    tags: ['clocks'],
    content: [
      p(t('A vector clock has one counter per process. Increment your own counter on each event; take the element-wise max on receive.')),
      p(t('Event a happened before b if every entry of V(a) is at most V(b) and at least one is smaller.')),
    ],
  },
  {
    notebook: 1,
    title: 'Lexical analysis',
    subject: 'Compiler Design',
    date: '2026-12-02',
    tags: ['lexer', 'exam'],
    content: [
      h(2, 'Tokens'),
      p(t('A lexer turns a character stream into tokens using regular expressions compiled into a DFA.')),
      { type: 'codeBlock', attrs: { language: 'c' }, content: [t('int x = 42; // keyword, identifier, op, number, punct')] },
    ],
  },
  {
    notebook: 1,
    title: 'Exam prep checklist',
    subject: 'Compiler Design',
    date: '2026-12-20',
    tags: ['todo'],
    content: [
      h(2, 'Before the exam'),
      tasks(['Revise LL(1) parsing tables', true], ['Practise LR(0) item sets', false], ['Redo the past paper from 2025', false]),
    ],
  },
];

const FLASHCARDS: [0 | 1, string, string][] = [
  [0, 'What triggers a Raft election?', 'A follower times out without hearing a heartbeat.'],
  [0, 'When is a Raft log entry committed?', 'When the leader has replicated it on a majority of servers.'],
  [0, 'What does the C in CAP mean?', 'Every read receives the most recent write or an error.'],
  [0, 'What does P in CAP mean?', 'The system keeps operating despite network partitions.'],
  [0, 'How do you merge two vector clocks?', 'Element-wise maximum.'],
  [0, 'What is a term in Raft?', 'A logical clock period with at most one leader.'],
  [1, 'What does a lexer produce?', 'A stream of tokens.'],
  [1, 'What automaton implements a lexer?', 'A DFA built from regular expressions.'],
  [1, 'LL(1) stands for?', 'Left-to-right scan, Leftmost derivation, 1 token of lookahead.'],
  [1, 'What is an LR(0) item?', 'A production with a dot marking how much has been parsed.'],
];

async function main() {
  console.log('Clearing existing data…');
  await db.$transaction([
    db.notification.deleteMany(),
    db.comment.deleteMany(),
    db.commentThread.deleteMany(),
    db.flashcard.deleteMany(),
    db.pageView.deleteMany(),
    db.attachment.deleteMany(),
    db.pageVersion.deleteMany(),
    db.page.deleteMany(),
    db.notebook.deleteMany(),
    db.invite.deleteMany(),
    db.groupMember.deleteMany(),
    db.group.deleteMany(),
    db.refreshToken.deleteMany(),
    db.passwordReset.deleteMany(),
    db.user.deleteMany(),
  ]);

  const passwordHash = await hashPassword(DEV_PASSWORD);
  const [alice, bob, carol] = await Promise.all(
    [
      ['alice@example.com', 'Alice', CURSOR_COLORS[0]],
      ['bob@example.com', 'Bob', CURSOR_COLORS[1]],
      ['carol@example.com', 'Carol', CURSOR_COLORS[3]],
    ].map(([email, name, cursorColor]) =>
      db.user.create({ data: { email: email!, name: name!, cursorColor: cursorColor!, passwordHash } }),
    ),
  );
  if (!alice || !bob || !carol) throw new Error('Failed to create users');

  const group = await db.group.create({
    data: {
      name: 'CS Study Group',
      description: 'Semester 5 notes: distributed systems and compilers',
      ownerId: alice.id,
      members: {
        create: [
          { userId: alice.id, role: 'owner' },
          { userId: bob.id, role: 'editor' },
          { userId: carol.id, role: 'viewer' },
        ],
      },
    },
  });

  const notebooks = await Promise.all(
    ['Distributed Systems', 'Compiler Design'].map((name, position) =>
      db.notebook.create({ data: { groupId: group.id, name, position } }),
    ),
  );

  let firstPageId = '';
  let firstDoc: Y.Doc | null = null;
  for (const [i, sp] of PAGES.entries()) {
    const notebook = notebooks[sp.notebook]!;
    const author = i % 2 === 0 ? alice : bob;
    const page = await db.page.create({
      data: {
        groupId: group.id,
        notebookId: notebook.id,
        title: sp.title,
        subject: sp.subject,
        tags: sp.tags,
        createdBy: author.id,
        pinned: i === 0,
      },
    });
    const doc = new Y.Doc();
    doc.transact(() => {
      setMeta(doc, { title: sp.title, subject: sp.subject, pageDate: sp.date });
      appendPmNodes(doc.getXmlFragment(Y_CONTENT_FIELD), sp.content);
    });
    await persistDoc(db, page.id, doc, author.id);
    await db.pageVersion.create({
      data: { pageId: page.id, yjsState: Buffer.from(Y.encodeStateAsUpdate(doc)), kind: 'auto', authorIds: [author.id] },
    });
    if (i === 0) {
      firstPageId = page.id;
      firstDoc = doc;
    }
  }

  // A comment thread anchored to "election timeout" in the first page's second block.
  if (firstDoc) {
    const block = firstDoc.getXmlFragment(Y_CONTENT_FIELD).get(2) as Y.XmlElement;
    const text = block.get(0) as Y.XmlText;
    const quote = 'election timeout';
    const start = text.toString().indexOf(quote);
    const anchorStart = Y.encodeRelativePosition(Y.createRelativePositionFromTypeIndex(text, start));
    const anchorEnd = Y.encodeRelativePosition(Y.createRelativePositionFromTypeIndex(text, start + quote.length));
    await db.commentThread.create({
      data: {
        pageId: firstPageId,
        anchorStart: Buffer.from(anchorStart),
        anchorEnd: Buffer.from(anchorEnd),
        quote,
        createdBy: bob.id,
        comments: {
          create: [
            { authorId: bob.id, body: 'Is the timeout randomised? @Alice' },
            { authorId: alice.id, body: 'Yes, 150–300 ms so that split votes are rare.' },
          ],
        },
      },
    });
  }

  await db.flashcard.createMany({
    data: FLASHCARDS.map(([nb, front, back]) => ({
      notebookId: notebooks[nb]!.id,
      front,
      back,
      createdBy: alice.id,
    })),
  });

  console.log(`Seeded: 3 users (password "${DEV_PASSWORD}", dev only), 1 group, 2 notebooks, ${PAGES.length} pages, 1 thread, ${FLASHCARDS.length} flashcards.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
