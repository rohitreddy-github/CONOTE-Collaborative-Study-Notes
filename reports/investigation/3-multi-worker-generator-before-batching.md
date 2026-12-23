# Load test: diagnostic

Run at 2026-12-23T18:04:43.467Z with `pnpm test:load` (tests/load/run.ts).

## Setup
| | |
|---|---|
| API | http://localhost:8080 |
| WebSockets | ws://localhost:8081, ws://localhost:8082 (clients assigned round robin) |
| Simulated editors (N) | 50, on one page |
| Typing duration | 30 s |
| Typing rate per editor | 1 character every 200–500 ms |
| Load generator | 5 worker threads × ≤10 editors; Node v24.18.0, Windows_NT 10.0.26300, Intel(R) Core(TM) Ultra 7 155H × 22 |

## Results
| Metric | Value |
|---|---|
| Edits sent | 3937 (131.2 per second) |
| Remote updates applied by clients | 176521 (5884 per second) |
| Latency samples | 176521 |
| **p50 sync latency** | **2366 ms** |
| **p95 sync latency** | **8725 ms** |
| **p99 sync latency** | **10203 ms** |
| Max sync latency | 14153 ms |
| Clients disconnected during run | 0 |
| Characters typed (all clients) | 3937 |
| Final document size | 5350 characters of XML |
| **Final consistency check (50 clients + 1 late joiner identical)** | **PASS** |

Load generator health (worst worker): event-loop delay p50 16 ms, p99 109 ms, max 1482 ms; CPU per worker 299, 299, 299, 299, 299%.
Measured latency includes this delay, so it is an upper bound for the server's part.

## Server
CPU is the average over the run (100% = one core); memory and connections are the peak sampled values.

| Instance | CPU | Peak RSS | Peak heap | Sockets | Samples |
|---|---|---|---|---|---|
| server2 | 82.9% | 158.0 MB | 33.9 MB | 25 | 16 |
| server1 | 93.6% | 144.5 MB | 35.4 MB | 25 | 16 |

Latency is measured from the moment an editor makes an edit to the moment another editor applies it, through the servers and Redis.
