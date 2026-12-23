# Load test: profiling

Run at 2026-12-23T18:11:55.656Z with `pnpm test:load` (tests/load/run.ts).

## Setup
| | |
|---|---|
| API | http://localhost:4300 |
| WebSockets | ws://localhost:4300 (clients assigned round robin) |
| Simulated editors (N) | 50, on one page |
| Typing duration | 30 s |
| Typing rate per editor | 1 character every 200–500 ms |
| Load generator | 5 worker threads × ≤10 editors; Node v24.18.0, Windows_NT 10.0.26300, Intel(R) Core(TM) Ultra 7 155H × 22 |

## Results
| Metric | Value |
|---|---|
| Edits sent | 4194 (139.8 per second) |
| Remote updates applied by clients | 94862 (3162 per second) |
| Latency samples | 205506 |
| **p50 sync latency** | **15 ms** |
| **p95 sync latency** | **78 ms** |
| **p99 sync latency** | **187 ms** |
| Max sync latency | 380 ms |
| Clients disconnected during run | 0 |
| Characters typed (all clients) | 4194 |
| Final document size | 5607 characters of XML |
| **Final consistency check (50 clients + 1 late joiner identical)** | **PASS** |

Load generator health (worst worker): event-loop delay p50 13 ms, p99 26 ms, max 44 ms; CPU per worker 188, 188, 188, 188, 188%.
Measured latency includes this delay, so it is an upper bound for the server's part.

## Server
CPU is the average over the run (100% = one core); memory and connections are the peak sampled values.

| Instance | CPU | Peak RSS | Peak heap | Sockets | Samples |
|---|---|---|---|---|---|
| 7f281ab3-750b-4f64-87f3-64f846cf4708 | 66.4% | 163.1 MB | 41.7 MB | 50 | 32 |

Latency is measured from the moment an editor makes an edit to the moment another editor applies it, through the server.
