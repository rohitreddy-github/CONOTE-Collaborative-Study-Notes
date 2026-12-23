# Load test: profiling

Run at 2026-12-23T18:07:30.725Z with `pnpm test:load` (tests/load/run.ts).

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
| Edits sent | 4193 (139.8 per second) |
| Remote updates applied by clients | 198586 (6620 per second) |
| Latency samples | 198586 |
| **p50 sync latency** | **2110 ms** |
| **p95 sync latency** | **7659 ms** |
| **p99 sync latency** | **10095 ms** |
| Max sync latency | 11284 ms |
| Clients disconnected during run | 0 |
| Characters typed (all clients) | 4193 |
| Final document size | 5606 characters of XML |
| **Final consistency check (50 clients + 1 late joiner identical)** | **PASS** |

Load generator health (worst worker): event-loop delay p50 11 ms, p99 24 ms, max 217 ms; CPU per worker 240, 240, 240, 240, 240%.
Measured latency includes this delay, so it is an upper bound for the server's part.

## Server
CPU is the average over the run (100% = one core); memory and connections are the peak sampled values.

| Instance | CPU | Peak RSS | Peak heap | Sockets | Samples |
|---|---|---|---|---|---|
| 44531bbf-f7bf-4021-a578-92d8b6c1ed04 | 83.0% | 182.2 MB | 50.2 MB | 50 | 32 |

Latency is measured from the moment an editor makes an edit to the moment another editor applies it, through the server.
