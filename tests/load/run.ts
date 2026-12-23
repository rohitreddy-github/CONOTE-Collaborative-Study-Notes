/**
 * Load test (spec 11.4): N headless Yjs editors on one page, each typing a random character every
 * 200–500 ms. Measures end-to-end sync latency, message rate, server CPU/memory, and checks that every
 * client ends with identical content.
 *
 *   pnpm test:load -- --base http://localhost:8080 --ws http://localhost:8081,http://localhost:8082 \
 *     --n 50 --duration 60 --label "local multi-instance"
 *
 * --base   API origin (tickets, setup, /api/debug/metrics)
 * --ws     WebSocket origins, comma separated; clients are assigned round robin (default: --base)
 * --n      editors (default 50), --duration seconds of typing (default 60)
 * --per-worker  editors per worker thread (default 10)
 *
 * Latency: each edit also writes "<seq>:<Date.now()>" under the client's key in a side map, in the same
 * Yjs transaction. Receivers compute now - stamp. All clients run on this machine, so they share a
 * clock. Clients are spread over worker threads so the load generator's own event loop doesn't turn
 * into the bottleneck; its event-loop delay is reported so this can be checked.
 * Server metrics need ENABLE_DEBUG_METRICS=1 on the target; without it they are reported as unavailable.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { dirname, resolve } from 'node:path';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import * as Y from 'yjs';
import { HeadlessClient } from '../../apps/server/test/headlessClient';

const STAMPS = 'loadtest';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const hash = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 16);

/* ---------------- worker: runs a slice of the editors ---------------- */

interface WorkerInput {
  clients: { index: number; ticket: string; wsBase: string }[];
}
type ToWorker = { type: 'start'; stopAt: number } | { type: 'report' } | { type: 'close' };
type FromWorker =
  | { type: 'connected' }
  | { type: 'done'; sent: number; received: number; latencies: number[]; loopP50: number; loopP99: number; loopMax: number; cpuMs: number }
  | { type: 'contents'; hashes: string[]; typedChars: number; disconnected: number }
  | { type: 'closed' };

async function runWorker(input: WorkerInput): Promise<void> {
  const port = parentPort!;
  const post = (m: FromWorker) => port.postMessage(m);
  const clients: HeadlessClient[] = [];
  const texts: Y.XmlText[] = [];
  const latencies: number[] = [];
  let received = 0;
  let sent = 0;

  for (const { index, ticket, wsBase } of input.clients) {
    const c = await HeadlessClient.connect(wsBase, ticket);
    const own = `c${index}`;
    // Each client types into its own paragraph.
    c.doc.transact(() => {
      const p = new Y.XmlElement('paragraph');
      const t = new Y.XmlText(`${own}: `);
      p.insert(0, [t]);
      const frag = c.doc.getXmlFragment('content');
      frag.insert(frag.length, [p]);
      texts.push(t);
    });
    c.doc.getMap<string>(STAMPS).observe((event, tr) => {
      if (tr.local) return;
      const now = Date.now();
      for (const key of event.keysChanged) {
        if (key === own) continue;
        const ts = Number(c.doc.getMap<string>(STAMPS).get(key)?.split(':')[1]);
        if (Number.isFinite(ts)) latencies.push(now - ts);
      }
    });
    c.onRemoteUpdate = () => (received += 1);
    clients.push(c);
  }
  post({ type: 'connected' });

  port.on('message', async (msg: ToWorker) => {
    if (msg.type === 'start') {
      latencies.length = 0;
      received = 0;
      const loop = monitorEventLoopDelay({ resolution: 10 });
      loop.enable();
      const cpu = process.cpuUsage();
      const alphabet = 'abcdefghijklmnopqrstuvwxyz ';
      await Promise.all(
        clients.map(async (c, i) => {
          let seq = 0;
          const own = `c${input.clients[i]!.index}`;
          while (Date.now() < msg.stopAt) {
            await sleep(200 + Math.random() * 300);
            if (!c.isOpen || Date.now() >= msg.stopAt) return;
            c.doc.transact(() => {
              const t = texts[i]!;
              t.insert(t.length, alphabet[Math.floor(Math.random() * alphabet.length)]!);
              seq += 1;
              c.doc.getMap<string>(STAMPS).set(own, `${seq}:${Date.now()}`);
            });
            sent += 1;
          }
        }),
      );
      loop.disable();
      const used = process.cpuUsage(cpu);
      // Let in-flight updates arrive before reporting latencies.
      await sleep(3000);
      post({
        type: 'done',
        sent,
        received,
        latencies,
        loopP50: loop.percentile(50) / 1e6,
        loopP99: loop.percentile(99) / 1e6,
        loopMax: loop.max / 1e6,
        cpuMs: (used.user + used.system) / 1000,
      });
    } else if (msg.type === 'report') {
      const typedChars = texts.reduce((sum, t, i) => sum + t.length - `c${input.clients[i]!.index}: `.length, 0);
      post({ type: 'contents', hashes: clients.map((c) => hash(c.text())), typedChars, disconnected: clients.filter((c) => !c.isOpen).length });
    } else if (msg.type === 'close') {
      await Promise.all(clients.map((c) => c.close()));
      post({ type: 'closed' });
    }
  });
}

/* ---------------- main thread: setup, coordination, report ---------------- */

interface Metrics {
  instanceId: string;
  memory: { rss: number; heapUsed: number };
  cpu: { user: number; system: number };
  uptimeSeconds: number;
  docs?: number;
  connections?: number;
}

function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return NaN;
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]!;
}
const mb = (bytes: number) => (bytes / 1024 / 1024).toFixed(1);

async function runMain(): Promise<void> {
  const args = new Map<string, string>();
  for (let i = 2; i < process.argv.length; i++) {
    const a = process.argv[i]!;
    if (a.startsWith('--')) args.set(a.slice(2), process.argv[i + 1] ?? '');
  }
  const BASE = (args.get('base') ?? process.env.LOAD_BASE ?? 'http://localhost:8080').replace(/\/$/, '');
  const WS_BASES = (args.get('ws') ?? BASE).split(',').map((b) => b.trim().replace(/\/$/, '').replace(/^http/, 'ws'));
  const N = Number(args.get('n') ?? 50);
  const DURATION_S = Number(args.get('duration') ?? 60);
  const PER_WORKER = Number(args.get('per-worker') ?? 10);
  const LABEL = args.get('label') ?? BASE;

  const api = async <T>(path: string, init: { method?: string; body?: unknown; token?: string } = {}): Promise<T> => {
    const res = await fetch(`${BASE}/api${path}`, {
      method: init.method ?? 'GET',
      headers: { 'content-type': 'application/json', ...(init.token ? { authorization: `Bearer ${init.token}` } : {}) },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
    if (!res.ok) throw new Error(`${init.method ?? 'GET'} ${path} → ${res.status} ${await res.text()}`);
    return (await res.json()) as T;
  };
  /** Behind a round-robin balancer, repeated calls reach every instance. */
  const metrics = new Map<string, Metrics[]>();
  const sampleMetrics = async (): Promise<boolean> => {
    try {
      for (let i = 0; i < 4; i++) {
        const m = await api<Metrics>('/debug/metrics');
        metrics.set(m.instanceId, [...(metrics.get(m.instanceId) ?? []), m]);
      }
      return true;
    } catch {
      return false;
    }
  };

  console.log(`Load test: ${N} editors, ${DURATION_S}s, API ${BASE}, WebSockets ${WS_BASES.join(', ')}`);
  const email = `load-${Date.now()}@load.test`;
  const { accessToken: token } = await api<{ accessToken: string }>('/auth/signup', {
    method: 'POST',
    body: { name: 'Load Test', email, password: 'load-test-password-123' },
  });
  const group = await api<{ id: string }>('/groups', { method: 'POST', token, body: { name: `Load test ${new Date().toISOString()}` } });
  const [notebook] = await api<{ id: string }[]>(`/groups/${group.id}/notebooks`, { token });
  const page = await api<{ id: string }>(`/notebooks/${notebook!.id}/pages`, { method: 'POST', token, body: { template: 'blank' } });
  const ticket = async () => (await api<{ ticket: string }>('/sync-ticket', { method: 'POST', token, body: { pageId: page.id } })).ticket;

  // Spread editors over worker threads. Tickets last 30 s, so each worker gets its tickets just before starting.
  const workerCount = Math.ceil(N / PER_WORKER);
  const workers: Worker[] = [];
  const inbox = new Map<Worker, FromWorker[]>();
  const waitAll = async (type: FromWorker['type']): Promise<FromWorker[]> => {
    for (;;) {
      const got = workers.map((w) => inbox.get(w)!.find((m) => m.type === type));
      if (got.every(Boolean)) {
        workers.forEach((w) => inbox.set(w, inbox.get(w)!.filter((m) => m.type !== type)));
        return got as FromWorker[];
      }
      await sleep(50);
    }
  };
  for (let w = 0; w < workerCount; w++) {
    const clients: WorkerInput['clients'] = [];
    for (let i = w * PER_WORKER; i < Math.min(N, (w + 1) * PER_WORKER); i++) {
      clients.push({ index: i, ticket: await ticket(), wsBase: WS_BASES[i % WS_BASES.length]! });
    }
    const worker = new Worker(fileURLToPath(import.meta.url), { workerData: { clients } satisfies WorkerInput, execArgv: ['--import', 'tsx'] });
    inbox.set(worker, []);
    worker.on('message', (m: FromWorker) => inbox.get(worker)!.push(m));
    worker.on('error', (err) => {
      console.error('worker failed', err);
      process.exit(1);
    });
    workers.push(worker);
  }
  await waitAll('connected');
  console.log(`Connected ${N} clients in ${workerCount} worker threads`);
  await sleep(1500);

  const metricsAvailable = await sampleMetrics();
  const sampler = setInterval(() => void sampleMetrics(), 5000);
  const started = Date.now();
  const stopAt = started + DURATION_S * 1000;
  workers.forEach((w) => w.postMessage({ type: 'start', stopAt } satisfies ToWorker));
  const done = (await waitAll('done')) as Extract<FromWorker, { type: 'done' }>[];
  const typingSeconds = (stopAt - started) / 1000;
  clearInterval(sampler);
  await sampleMetrics();

  // Consistency: every client (and a fresh late joiner) must end with the same content.
  const late = await HeadlessClient.connect(WS_BASES[0]!, await ticket());
  let distinct = 0;
  let contents: Extract<FromWorker, { type: 'contents' }>[] = [];
  const deadline = Date.now() + 20_000;
  do {
    await sleep(500);
    workers.forEach((w) => w.postMessage({ type: 'report' } satisfies ToWorker));
    contents = (await waitAll('contents')) as Extract<FromWorker, { type: 'contents' }>[];
    distinct = new Set([...contents.flatMap((c) => c.hashes), hash(late.text())]).size;
  } while (distinct > 1 && Date.now() < deadline);
  const consistent = distinct === 1;
  const finalLength = late.text().length;
  await late.close();
  workers.forEach((w) => w.postMessage({ type: 'close' } satisfies ToWorker));
  await waitAll('closed');
  await Promise.all(workers.map((w) => w.terminate()));

  // Report.
  const latencies = done.flatMap((d) => d.latencies).sort((a, b) => a - b);
  const sent = done.reduce((s, d) => s + d.sent, 0);
  const received = done.reduce((s, d) => s + d.received, 0);
  const typedChars = contents.reduce((s, c) => s + c.typedChars, 0);
  const disconnected = contents.reduce((s, c) => s + c.disconnected, 0);
  const loopP99 = Math.max(...done.map((d) => d.loopP99));
  const loopMax = Math.max(...done.map((d) => d.loopMax));
  const loopP50 = Math.max(...done.map((d) => d.loopP50));
  // process.cpuUsage() covers the whole process even inside a worker, so one value is enough.
  const genCpu = ((Math.max(...done.map((d) => d.cpuMs)) / 1000 / typingSeconds) * 100).toFixed(0);
  const serverRows = [...metrics.entries()].map(([id, samples]) => {
    const first = samples[0]!;
    const last = samples[samples.length - 1]!;
    const wallUs = (last.uptimeSeconds - first.uptimeSeconds) * 1e6;
    const cpuUs = last.cpu.user + last.cpu.system - (first.cpu.user + first.cpu.system);
    const cpuPct = wallUs > 0 ? `${((cpuUs / wallUs) * 100).toFixed(1)}%` : 'n/a';
    const peakRss = Math.max(...samples.map((s) => s.memory.rss));
    const peakHeap = Math.max(...samples.map((s) => s.memory.heapUsed));
    const conns = Math.max(...samples.map((s) => s.connections ?? 0));
    return `| ${id} | ${cpuPct} | ${mb(peakRss)} MB | ${mb(peakHeap)} MB | ${conns || 'n/a'} | ${samples.length} |`;
  });

  const md = `# Load test: ${LABEL}

Run at ${new Date().toISOString()} with \`pnpm test:load\` (tests/load/run.ts).

## Setup
| | |
|---|---|
| API | ${BASE} |
| WebSockets | ${WS_BASES.join(', ')} (clients assigned round robin) |
| Simulated editors (N) | ${N}, on one page |
| Typing duration | ${typingSeconds.toFixed(0)} s |
| Typing rate per editor | 1 character every 200–500 ms |
| Load generator | ${workerCount} worker threads × ≤${PER_WORKER} editors; Node ${process.version}, ${os.type()} ${os.release()}, ${os.cpus()[0]?.model ?? 'unknown CPU'} × ${os.cpus().length} |

## Results
| Metric | Value |
|---|---|
| Edits sent | ${sent} (${(sent / typingSeconds).toFixed(1)} per second) |
| Remote updates applied by clients | ${received} (${(received / typingSeconds).toFixed(0)} per second) |
| Latency samples | ${latencies.length} |
| **p50 sync latency** | **${percentile(latencies, 50)} ms** |
| **p95 sync latency** | **${percentile(latencies, 95)} ms** |
| **p99 sync latency** | **${percentile(latencies, 99)} ms** |
| Max sync latency | ${latencies[latencies.length - 1] ?? 'n/a'} ms |
| Clients disconnected during run | ${disconnected} |
| Characters typed (all clients) | ${typedChars} |
| Final document size | ${finalLength} characters of XML |
| **Final consistency check (${N} clients + 1 late joiner identical)** | **${consistent ? 'PASS' : `FAIL (${distinct} different versions)`}** |

Load generator health (worst worker): event-loop delay p50 ${loopP50.toFixed(0)} ms, p99 ${loopP99.toFixed(0)} ms, max ${loopMax.toFixed(0)} ms; generator process CPU ${genCpu}% (100% = one core).
Measured latency includes this delay, so it is an upper bound for the server's part.

## Server
${metricsAvailable && serverRows.length ? `CPU is the average over the run (100% = one core); memory and connections are the peak sampled values.\n\n| Instance | CPU | Peak RSS | Peak heap | Sockets | Samples |\n|---|---|---|---|---|---|\n${serverRows.join('\n')}` : 'Server metrics unavailable (ENABLE_DEBUG_METRICS is not set on the target).'}

Latency is measured from the moment an editor makes an edit to the moment another editor applies it${metrics.size > 1 ? ', through the servers and Redis' : ', through the server'}.
`;
  const here = dirname(fileURLToPath(import.meta.url));
  const out = resolve(here, '../../reports', `load-${new Date().toISOString().replace(/[:.]/g, '-')}.md`);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, md);
  console.log(md);
  console.log(`Report written to ${out}`);
  process.exit(consistent ? 0 : 1);
}

if (isMainThread) {
  runMain().catch((err: unknown) => {
    console.error(err);
    process.exit(1);
  });
} else {
  void runWorker(workerData as WorkerInput);
}
